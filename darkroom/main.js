import { GPU } from './gpu.js';
import { Fluid } from './fluid.js';
import { Print } from './print.js';
import { Tray } from './physics.js';
import { FLUID, PHYSICS, PRINT, SAFELIGHTS, SAFELIGHT_PRESET, VIEW } from './config.js';
import { loadPrints, printTitle } from './catalog.js';
import { bindTray } from './gestures.js';
import { restoreTray, saveTray } from './session.js';
import { makeViewer } from './viewer.js';

// The buttons follow the quads, but their keyboard order always follows the galleries.
function mountPrints(surface, tray, open, focus) {
  const buttons = new Map();
  tray.prints.forEach((print, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'print';
    button.dataset.index = String(index);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', [printTitle(print), 'photograph ' + (index + 1), print.item.alt]
      .filter(Boolean).join(' · '));
    button.addEventListener('click', event => {
      if (event.detail === 0) open(print);
    });
    button.addEventListener('focus', () => {
      if (button.matches(':focus-visible')) focus(print);
    });
    buttons.set(print, button);
    surface.append(button);
  });
  return () => {
    tray.layers.forEach((print, z) => {
      const {x, y, width, height, angle} = print;
      const style = buttons.get(print).style;
      style.width = width + 'px';
      style.height = height + 'px';
      style.zIndex = String(z);
      style.transform = 'translate(' + (x - width / 2) + 'px,' + (y - height / 2) + 'px) rotate(' + angle + 'rad)';
    });
  };
}

export async function startDarkroom() {
  const canvas = document.querySelector('canvas');
  const surface = document.getElementById('surface');
  const hint = document.getElementById('hint');
  const caption = document.getElementById('caption');
  const announcement = document.getElementById('announcement');
  const lightSwitch = /** @type {HTMLAnchorElement} */ (document.getElementById('light-switch'));
  const gpu = new GPU(canvas);
  const fluid = new Fluid(gpu, canvas.clientWidth, canvas.clientHeight);
  const renderer = new Print(gpu);
  document.documentElement.style.setProperty('--ui', SAFELIGHTS[SAFELIGHT_PRESET].ui);

  let tray, viewer, alignButtons, cancelPress;
  let pool = {x: canvas.clientWidth / 2, y: canvas.clientHeight / 2};
  let pointerActive = false, focused = null, shown = null;
  let time = 0, previous = null, request = 0;
  let intro = null, flashedAt = -Infinity, ripple = null;

  function fallback(page = 'photo.html') {
    location.replace(page + location.search);
  }

  function describe(print) {
    if (shown === print) return;
    shown = print;
    hint.hidden = Boolean(print);
    caption.hidden = !print;
    if (print) {
      document.getElementById('print-title').textContent = printTitle(print);
      document.getElementById('print-credits').textContent = print.series.credits;
      lightSwitch.href = print.series.page + location.search;
    }
  }

  function move(x, y, dx, dy, dt) {
    focused = null;
    pointerActive = true;
    pool = {x, y};
    if (!dx && !dy) return;
    tray.stir(x, y, dx, dy);
    fluid.splat(x / tray.width, 1 - y / tray.height, dx / tray.width, -dy / tray.height, dt);
  }

  function flash() {
    if (viewer.active) return;
    tray.flash();
    flashedAt = time;
    announcement.textContent = 'Flash';
  }

  function reset() {
    intro = null;
    pointerActive = false;
    focused = ripple = null;
    flashedAt = -Infinity;
    tray.reset();
    fluid.clear();
    announcement.textContent = 'Fresh prints';
  }

  function wake() {
    if (!request && !document.hidden) request = requestAnimationFrame(frame);
  }

  function float(elapsed) {
    if (intro !== null) {
      intro = Math.min(PHYSICS.introDuration, intro + elapsed);
      const point = tray.intro(intro);
      fluid.openingPour(intro / PHYSICS.introDuration, point.x / tray.width, 1 - point.y / tray.height);
      if (!pointerActive && !focused) pool = point;
      if (intro === PHYSICS.introDuration) intro = null;
    }
    if (focused) pool = {x: focused.x, y: focused.y};
    tray.step(elapsed, pointerActive || focused ? pool : null);
    fluid.step(Math.min(elapsed, FLUID.maxTimeStep));
    alignButtons();
    describe(focused || (pointerActive ? tray.hit(pool.x, pool.y) : null));
  }

  function frame(now) {
    request = 0;
    if (document.hidden) return;
    const elapsed = previous === null ? 0 : (now - previous) / 1000;
    previous = now;
    time += elapsed;
    if (tray && !viewer.active) float(elapsed);
    const scene = {
      width: canvas.clientWidth, height: canvas.clientHeight, time, pool,
      flash: Math.exp(-PRINT.flashDecay * (time - flashedAt)),
      ripple: ripple && {...ripple, age: time - ripple.start},
      lift: 0, light: 0, selectedId: null
    };
    const layers = viewer?.active ? viewer.draw(elapsed, scene) : tray?.layers || [];
    renderer.draw(fluid.dye.read.texture, layers, scene);
    if (viewer?.settled) previous = null;
    else wake();
  }

  function checkpoint() {
    if (tray) saveTray(tray, pool, intro === null);
  }

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    fluid.resize(width, height);
    if (tray && (tray.width !== width || tray.height !== height)) {
      cancelPress();
      pool = {x: pool.x * width / tray.width, y: pool.y * height / tray.height};
      tray.resize(width, height);
      viewer.fit();
      alignButtons();
    }
    wake();
  }

  window.addEventListener('pagehide', checkpoint);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelPress?.();
      checkpoint();
      cancelAnimationFrame(request);
      request = 0;
      previous = null;
    } else wake();
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(request);
    location.replace(lightSwitch.href);
  });
  window.addEventListener('resize', () => {
    try { resize(); } catch { location.replace(lightSwitch.href); }
  });
  resize();

  const frames = await loadPrints(renderer);
  tray = new Tray(frames, canvas.clientWidth, canvas.clientHeight);
  const saved = restoreTray(tray);
  if (saved?.introDone) pool = saved.pool;
  else intro = 0;
  previous = null;
  viewer = makeViewer(tray, {
    wake, fallback,
    landed(print) {
      ripple = {x: print.x, y: print.y, start: time};
      alignButtons();
    }
  });
  alignButtons = mountPrints(surface, tray, viewer.open, print => {
    if (viewer.active) return;
    focused = print;
    pointerActive = false;
    tray.raise(print);
  });
  surface.addEventListener('focusout', () => { focused = null; });
  cancelPress = bindTray(surface, tray, {
    move, open: viewer.open, flash,
    leave() { pointerActive = false; }
  });
  window.addEventListener('keydown', event => {
    if (viewer.active || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case 'f': flash(); break;
      case 'p':
        fluid.clear();
        previous = null;
        intro = 0;
        focused = null;
        pointerActive = false;
        break;
      case 'r': reset(); break;
      default: return;
    }
    event.preventDefault();
  });
  alignButtons();
  announcement.textContent = frames.length + ' prints in the developing tray';
}
