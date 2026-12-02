import { GPU } from './gpu.js';
import { PrintSession } from './session.js';
import { Fluid } from './fluid.js';
import { FLUID, PRINT, SAFELIGHTS, SAFELIGHT_PRESET, SHEET, SORT_BY_TONE, VIEW } from './config.js';
import { Print } from './print.js';
import { bindTray } from './gestures.js';
import { getCatalog } from './catalog.js';
import { prepareFrames, layoutSheet, makeAtlas } from './sheet.js';
import { makeViewer } from './viewer.js';

function position(element, rect) {
  Object.assign(element.style, {
    left: rect.x * 100 + '%', top: rect.y * 100 + '%',
    width: rect.width * 100 + '%', height: rect.height * 100 + '%'
  });
}

// Keep the real buttons mounted so keyboard focus survives reflow and thumbnail updates.
function createLabels(paper, sheet) {
  const headings = [], buttons = [], numbers = [];
  for (const frame of sheet.frames) {
    const group = sheet.groups[headings.length];
    if (group && group.series === frame.group) {
      const heading = document.createElement('h2');
      heading.className = 'series-label';
      heading.textContent = group.title;
      if (group.series?.meta) {
        const meta = document.createElement('span');
        meta.textContent = group.series.meta;
        heading.append(meta);
      }
      headings.push(heading);
      paper.append(heading);
    }
    const number = document.createElement('span');
    number.className = 'frame-number';
    number.textContent = String(frame.number).padStart(2, '0');
    number.setAttribute('aria-hidden', 'true');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'frame';
    button.dataset.index = String(buttons.length);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', [frame.series.title, 'frame ' + number.textContent, frame.item.alt]
      .filter(Boolean).join(' · '));
    buttons.push(button);
    numbers.push(number);
    paper.append(button, number);
  }
  return updated => {
    updated.groups.forEach((group, i) => position(headings[i], group.rect));
    updated.frames.forEach((frame, i) => {
      position(buttons[i], frame.cell);
      position(numbers[i], frame.numberRect);
      buttons[i].disabled = !frame.ready;
    });
  };
}

export async function startDarkroom() {
  const canvas = document.querySelector('canvas');
  const windowPane = document.getElementById('scroll-window');
  const paper = document.getElementById('sheet');
  const announcement = document.getElementById('announcement');
  const lightSwitch = /** @type {HTMLAnchorElement} */ (document.getElementById('light-switch'));
  const gpu = new GPU(canvas);
  const fluid = new Fluid(gpu, canvas.clientWidth, canvas.clientHeight);
  const print = new Print(gpu);
  const session = new PrintSession(gpu, VIEW.orphanMaxAgeMs);
  const params = new URLSearchParams(location.search);
  const byTone = params.get('sort') === 'tone' || SORT_BY_TONE;
  let preset, sheet, entries, updateLabels;
  let atlas = null, lastUpload = -Infinity;
  let previous = null, request = 0, time = 0;
  let pouredAt = -Infinity, flashedAt = -Infinity;
  let checkpointed = false;

  function fallback(page = 'photo.html') {
    location.replace(page + location.search);
  }

  function setLamp(name) {
    preset = name === 'red' ? 'red' : 'amber';
    const lamp = SAFELIGHTS[preset];
    const rgb = levels => 'rgb(' + levels.map(value => Math.round(value * 255)).join(',') + ')';
    const style = document.documentElement.style;
    style.setProperty('--ui', lamp.ui);
    style.setProperty('--ink', rgb(lamp.ink));
    style.setProperty('--tray', rgb(lamp.tray));
    for (const key of Object.keys(SAFELIGHTS)) {
      document.getElementById(key).setAttribute('aria-pressed', String(key === preset));
    }
  }
  setLamp(params.get('safelight') || SAFELIGHT_PRESET);
  for (const name of Object.keys(SAFELIGHTS)) {
    document.getElementById(name).addEventListener('click', () => {
      setLamp(name);
      const url = new URL(location.href);
      url.searchParams.set('safelight', name);
      history.replaceState(history.state, '', url);
    });
  }

  function layout() {
    return {
      width: canvas.clientWidth, height: canvas.clientHeight,
      paper: paper.getBoundingClientRect(), clip: windowPane.getBoundingClientRect()
    };
  }

  // An anchor on the first visible row also works when the column count changes.
  function scrollPosition() {
    if (!sheet || windowPane.scrollTop === 0) return null;
    const y = windowPane.scrollTop / sheet.height;
    const frame = sheet.frames.find(({cell}) => cell.y + cell.height > y);
    return frame ? {id: frame.id, offset: (y - frame.cell.y) / frame.cell.height} : null;
  }

  function restoreScroll(anchor) {
    const frame = sheet.frames.find(frame => frame.id === anchor?.id);
    windowPane.scrollTop = frame ? (frame.cell.y + anchor.offset * frame.cell.height) * sheet.height : 0;
  }

  function updateGalleryLink() {
    if (!sheet) return;
    const mid = (windowPane.scrollTop + windowPane.clientHeight / 2) / sheet.height;
    const group = sheet.groups.filter(group => group.rect.y <= mid).pop();
    lightSwitch.href = (group?.series?.page || 'photo.html') + location.search;
  }

  const viewer = makeViewer({
    frames: () => sheet.frames,
    paperRect: () => paper.getBoundingClientRect(),
    finish(frame) {
      print.finish(frame);
      checkpointed = false;
      previous = null;
    },
    resume: wake, fallback
  });

  function pour() {
    fluid.beginPour();
    pouredAt = time;
  }

  function flash() {
    if (!sheet || viewer.active) return;
    print.flash(layout());
    flashedAt = time;
    checkpointed = false;
  }

  function reset() {
    print.reset();
    fluid.clear();
    flashedAt = pouredAt = -Infinity;
    session.remove();
    checkpointed = false;
    announcement.textContent = 'Fresh contact sheet';
  }

  function wake() {
    if (sheet && !request && !document.hidden && !viewer.active) request = requestAnimationFrame(frame);
  }

  function frame(now) {
    request = 0;
    if (viewer.active || document.hidden) return;
    const elapsed = previous === null ? 0 : (now - previous) / 1000;
    previous = now;
    time += elapsed;
    const geometry = layout();
    if (pouredAt !== -Infinity) {
      fluid.openingPour(time - pouredAt, geometry);
      if (time - pouredAt >= FLUID.pourDuration) pouredAt = -Infinity;
    }
    const dt = Math.min(elapsed, FLUID.maxTimeStep);
    fluid.step(dt);
    print.develop(fluid.dye.read.texture, dt, geometry);
    checkpointed = false;
    print.draw(fluid.dye.read.texture, geometry, {
      time, preset, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt))
    });
    wake();
  }

  const cancelPress = bindTray(windowPane, canvas, document.getElementById('hold-progress'), {
    pour: (x, y, dx, dy, dt) => { if (sheet) fluid.splat(x, y, dx, dy, dt); },
    flash, tap: viewer.open
  });
  // Buttons generate a click without pointer input for keyboard and assistive activation.
  paper.addEventListener('click', event => {
    if (event.detail === 0 && event.target instanceof HTMLButtonElement) {
      viewer.open(Number(event.target.dataset.index));
    }
  });
  windowPane.addEventListener('scroll', updateGalleryLink);
  window.addEventListener('keydown', event => {
    if (!sheet || viewer.active || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case 'p': pour(); break;
      case 'f': flash(); break;
      case 'r': reset(); break;
      default: return;
    }
    event.preventDefault();
  });

  function checkpoint() {
    if (sheet && !checkpointed) {
      checkpointed = true;
      return session.save(print.read, sheet.frames, scrollPosition());
    }
    return session.flush();
  }
  document.querySelector('.masthead nav').addEventListener('click', async event => {
    if (!(event instanceof MouseEvent) || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest('a');
    if (!link || !sheet) return;
    event.preventDefault();
    await checkpoint();
    location.assign(link.href);
  });
  window.addEventListener('pagehide', checkpoint);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(request);
    location.replace(lightSwitch.href);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelPress();
      checkpoint();
      cancelAnimationFrame(request);
      request = 0;
      previous = null;
    } else wake();
  });

  const [catalog, snapshot] = await Promise.all([getCatalog(), session.load()]);

  function arrange(upload) {
    const first = !sheet;
    const next = layoutSheet(entries, canvas.clientWidth);
    const anchor = first ? snapshot?.position : scrollPosition();
    if (upload || next.columns !== sheet?.columns) {
      atlas = makeAtlas(next, gpu.maxTextureSize, atlas);
      print.setAtlas(atlas, next.frames, first ? snapshot?.target : null, first ? snapshot?.frames : null);
      lastUpload = performance.now();
    }
    sheet = next;
    paper.style.width = next.width + 'px';
    paper.style.height = next.height + 'px';
    if (first) {
      updateLabels = createLabels(paper, next);
      if (!snapshot) pour();
    }
    updateLabels(next);
    restoreScroll(anchor);
    updateGalleryLink();
    wake();
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    fluid.resize(canvas.clientWidth, canvas.clientHeight);
    if (sheet) arrange(false);
    viewer.resize();
  }

  window.addEventListener('resize', () => {
    try { resize(); } catch { location.replace(lightSwitch.href); }
  });
  resize();
  entries = await prepareFrames(catalog, byTone, batch => {
    if (performance.now() - lastUpload < SHEET.uploadIntervalMs) return;
    entries = batch;
    arrange(true);
  });
  arrange(true);
  announcement.textContent = 'Contact sheet · ' + entries.length + ' photographs';
}
