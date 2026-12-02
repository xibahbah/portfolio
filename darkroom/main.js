import { GPU } from './gpu.js';
import { PrintSession } from './session.js';
import { Fluid } from './fluid.js';
import { FLUID, PRINT, VIEW } from './config.js';
import { Print, paperLayout } from './print.js';
import { bindTray } from './gestures.js';
import { makeStrip } from './strip.js';
import { getPhotoSeries, getCatalog, rankZones, loadPhoto } from './catalog.js';

export async function startDarkroom() {
  const canvas = document.querySelector('canvas');
  const gpu = new GPU(canvas);
  const fluid = new Fluid(gpu, canvas.clientWidth, canvas.clientHeight);
  const print = new Print(gpu);
  const cache = new Map();
  const session = new PrintSession(gpu, VIEW.cachedImages, VIEW.orphanMaxAgeMs);
  const strip = makeStrip(document.querySelector('#zones'), series => show(series, 0, true));
  const lightSwitch = /** @type {HTMLAnchorElement} */ (document.querySelector('#light-switch'));
  const caption = document.querySelector('#series-name');
  const credits = document.querySelector('#credits');
  const counter = document.querySelector('#counter');
  const hint = document.querySelector('#hint');
  const darkHint = hint.textContent;
  const announcement = document.querySelector('#announcement');
  let wanted = getPhotoSeries(), wantedIndex = 0;
  let loading = null;
  let current = null;
  let checkpointed = false;
  const selectionKey = 'keith-darkroom-selection';
  let original = null;
  let light = 0, lit = false;
  let time = 0, pouredAt = -Infinity, flashedAt = -Infinity, insertedAt = -Infinity;
  let previous = null, request = 0;

  function geometry(slide = 0) {
    return paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight, slide);
  }

  function toggleLight() {
    if (!current) return;
    lit = !lit;
    canvas.setAttribute('aria-pressed', String(lit));
    original.hidden = true;
    document.body.classList.toggle('lights-on', lit);
    hint.textContent = lit ? 'click or Esc = safelight' : darkHint;
    wake();
  }

  function flash() {
    if (!current || lit || light) return;
    print.flash();
    checkpointed = false;
    flashedAt = time;
    wake();
  }

  function reset() {
    if (!current) return;
    print.setSheet();
    checkpointed = false;
    session.remove(current.item.id);
    fluid.clear();
    flashedAt = pouredAt = -Infinity;
    announcement.textContent = 'Fresh sheet · ' + current.series.title;
    wake();
  }

  async function show(series, index, fromStrip = false) {
    wanted = series;
    wantedIndex = index;
    loading?.abort();
    loading = new AbortController();
    const { signal } = loading;
    const item = series.images[index];
    try {
      const {bitmap, original: nextImage} = await loadPhoto(item, VIEW.maxPhotoSide, signal);
      let stored = null;
      try {
        if (signal.aborted) return;
        if (!cache.has(item.id) && current?.item.id !== item.id) stored = await session.load(item.id);
        if (signal.aborted) {
          print.dropSheet(stored);
          return;
        }
        print.setPhoto(bitmap);
      } finally {
        bitmap.close();
      }
      if (current) {
        checkpoint();
        cache.set(current.item.id, print.takeSheet());
      }
      const saved = cache.get(item.id) || stored;
      cache.delete(item.id);
      while (cache.size >= VIEW.cachedImages) {
        const oldest = cache.keys().next().value;
        print.dropSheet(cache.get(oldest));
        cache.delete(oldest);
        session.remove(oldest);
      }
      print.setSheet(saved);
      const first = current === null;
      current = { series, index, item };
      checkpointed = false;
      try { sessionStorage.setItem(selectionKey, JSON.stringify([series.id, index])); } catch { /* Optional. */ }
      cancelPress();
      fluid.clear();
      flashedAt = -Infinity;
      insertedAt = first ? -Infinity : time;
      pouredAt = first && !saved ? time : -Infinity;
      if (fromStrip) {
        light = 0;
        lit = false;
        canvas.setAttribute('aria-pressed', 'false');
        document.body.classList.remove('lights-on');
        hint.textContent = darkHint;
      }
      original?.remove();
      original = nextImage;
      original.id = 'original';
      original.draggable = false;
      original.hidden = true;
      canvas.after(original);
      caption.textContent = series.title;
      credits.textContent = series.credits;
      lightSwitch.href = series.page + location.search;
      counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(series.images.length).padStart(2, '0');
      announcement.textContent = series.title + ' · photograph ' + (index + 1) + ' of ' + series.images.length;
      strip.highlight(series.id);
      wake();
    } catch {
      if (!signal.aborted) location.replace(series.page + location.search);
    }
  }

  function navigate(direction) {
    if (!wanted.images.length) return;
    const index = (wantedIndex + direction + wanted.images.length) % wanted.images.length;
    return show(wanted, index);
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    fluid.resize(canvas.clientWidth, canvas.clientHeight);
    wake();
  }
  function wake() {
    if (!request && current && !document.hidden) request = requestAnimationFrame(frame);
  }

  function frame(now) {
    request = 0;
    const elapsed = previous === null ? 0 : (now - previous) / 1000;
    previous = now;
    time += elapsed;
    const dt = Math.min(elapsed, FLUID.maxTimeStep);
    const change = elapsed / VIEW.lightSeconds;
    light = lit ? Math.min(1, light + change) : Math.max(0, light - change);
    const slide = Math.max(0, 1 - (time - insertedAt) / VIEW.slideSeconds);
    const layout = geometry(slide * slide);
    if (!lit && light === 0) {
      if (pouredAt !== -Infinity) {
        fluid.openingPour(time - pouredAt);
        if (time - pouredAt >= FLUID.pourDuration) pouredAt = -Infinity;
      }
      fluid.step(dt);
      print.develop(fluid.dye.read.texture, dt, layout);
      checkpointed = false;
    }
    print.draw(fluid.dye.read.texture, layout, {
      time, light, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt))
    });
    if (lit && light === 1 && slide === 0) {
      const rect = layout.photo;
      Object.assign(original.style, {
        left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'
      });
      original.hidden = false;
      previous = null;
      return;
    }
    wake();
  }

  const cancelPress = bindTray(canvas, document.querySelector('#hold-progress'), {
    pour: (x, y, dx, dy, dt) => {
      if (current && !lit && !light) fluid.splat(x, y, dx, dy, dt);
    },
    flash, tap: toggleLight
  });
  canvas.addEventListener('click', event => {
    // Assistive technology can activate the tray without a pointer sequence.
    if (event.detail === 0) toggleLight();
  });
  document.querySelector('#prev').addEventListener('click', () => navigate(-1));
  document.querySelector('#next').addEventListener('click', () => navigate(1));
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case 'arrowleft': navigate(-1); break;
      case 'arrowright': navigate(1); break;
      case 'arrowup': strip.move(-1); break;
      case 'arrowdown': strip.move(1); break;
      case 'escape': if (lit) toggleLight(); break;
      case 'p':
        if (!event.repeat && current && !lit && !light) {
          fluid.beginPour();
          pouredAt = time;
        }
        break;
      case 'f': if (!event.repeat) flash(); break;
      case 'r': if (!event.repeat) reset(); break;
      case 'enter':
      case ' ':
        if (event.target !== canvas) return;
        if (!event.repeat) toggleLight();
        break;
      default: return;
    }
    event.preventDefault();
  });
  function checkpoint() {
    if (current && !checkpointed) {
      checkpointed = true;
      return session.save(current.item.id, print.read);
    }
    return session.flush();
  }

  // Finish writing the active print before following an ordinary same-tab link.
  document.querySelector('.masthead nav').addEventListener('click', async event => {
    if (!(event instanceof MouseEvent) || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest('a');
    if (!link || !current) return;
    event.preventDefault();
    await checkpoint();
    location.assign(link.href);
  });
  window.addEventListener('pagehide', checkpoint);
  function fallback() {
    location.replace((current?.series.page || wanted.page) + location.search);
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(request);
    fallback();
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
  window.addEventListener('resize', resize);
  resize();
  let last = [];
  try { last = JSON.parse(sessionStorage.getItem(selectionKey) || '[]') || []; } catch { /* Optional. */ }
  const catalogReady = getCatalog();
  const first = last[0] && last[0] !== wanted.id ?
    (await catalogReady).find(series => series.id === last[0]) || wanted : wanted;
  const firstIndex = Number.isInteger(last[1]) && first.images[last[1]] ? last[1] : 0;
  await show(first, firstIndex);
  const catalog = await catalogReady;
  strip.populate(await rankZones(catalog, VIEW.sampleSize, VIEW.zones.length));
}
