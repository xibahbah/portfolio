import { GPU } from './gpu.js';
import { Camera } from './camera.js';
import { Water } from './water.js';
import { Print } from './print.js';
import { Tray } from './physics.js';
import { PHYSICS, PRINT, SAFELIGHTS, SAFELIGHT_PRESET, VIEW } from './config.js';
import { loadPrints, printTitle } from './catalog.js';
import { bindTray } from './gestures.js';
import { restoreTray, saveTray } from './session.js';
import { makeViewer } from './viewer.js';

// The buttons follow the quads, but their keyboard order always follows the galleries.
function mountPrints(surface, tray, camera, open, focus) {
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
      const [[x,y], [r,t], [l,b]] = camera.corners(print);
      const style = buttons.get(print).style;
      style.zIndex = String(z);
      style.transform = 'matrix(' + [(r-x)/100, (t-y)/100, (l-x)/100, (b-y)/100, x, y].join(',') + ')';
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
  const camera = new Camera();
  const water = new Water(gpu, camera);
  const renderer = new Print(gpu);
  document.documentElement.style.setProperty('--ui', SAFELIGHTS[SAFELIGHT_PRESET].ui);

  let tray, viewer, alignButtons, cancelPress;
  let pool = {x: 1.5, y: 1}, pointer = {x: 0, y: 0};
  let pointerActive = false, focused = null, shown = null;
  let time = 0, previous = null, request = 0;
  let intro = null, flashedAt = -Infinity;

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

  function pick(x, y) {
    return water.pick(tray, x, y);
  }

  function move(event, point, from, dt) {
    focused = null;
    pointerActive = point.inside;
    if (!point.inside) return;
    const {x, y} = point;
    pointer = {x: event.clientX, y: event.clientY};
    pool = {x, y};
    if (!from.inside) return;
    const dx = x - from.x, dy = y - from.y;
    const distance = Math.hypot(dx, dy);
    if (!distance) return;
    tray.stir(x, y, dx, dy);
    const speed = distance / Math.max(dt, 1/240);
    // Spread rapid swipes along the path. Drop volume scales with distance
    // so high polling rates do not multiply the force.
    const count = Math.min(24, Math.ceil(distance / 0.032));
    const force = Math.min(0.12, 2.4 * distance / count) * Math.min(1, 0.35 + speed);
    for (let i = 0; i < count; i++) {
      water.waves.drop(x - dx*i/count, y - dy*i/count, force);
    }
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
    focused = null;
    flashedAt = -Infinity;
    tray.reset();
    water.waves.clear();
    announcement.textContent = 'Fresh prints';
  }

  function wake() {
    if (!request && !document.hidden) request = requestAnimationFrame(frame);
  }

  function float(elapsed) {
    if (intro !== null) {
      intro = Math.min(PHYSICS.introDuration, intro + elapsed);
      const point = tray.intro(intro);
      water.waves.drop(point.x, point.y, Math.min(0.09, elapsed*2.5), 0.09);
      if (!pointerActive && !focused) pool = point;
      if (intro === PHYSICS.introDuration) intro = null;
    }
    if (focused) pool = {x: focused.x, y: focused.y};
    tray.step(elapsed, pointerActive || focused ? pool : null);
    for (const p of tray.layers) {
      const speed = Math.hypot(p.vx, p.vy);
      if (speed < 0.025) continue;
      const tail = 0.42 * Math.min(p.width,p.height) / speed;
      water.waves.drop(p.x - p.vx*tail, p.y - p.vy*tail,
        speed * Math.min(elapsed, 0.04) * (1.1-p.depth), 0.07);
    }
    alignButtons();
  }

  function frame(now) {
    request = 0;
    if (document.hidden) return;
    const elapsed = previous === null ? 0 : (now - previous) / 1000;
    previous = now;
    time += elapsed;
    if (tray && !viewer.active) {
      water.measure(elapsed);
      float(elapsed);
    }
    const scene = {
      width: camera.width, height: camera.height, trayWidth: camera.w, trayHeight: camera.h,
      time, pool, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt)),
      lift: 0, light: 0, selectedId: null
    };
    const raised = viewer?.active ? viewer.draw(elapsed, scene) : null;
    if (scene.lift < 1) {
      renderer.draw(water.floor, tray?.layers || [], scene);
      water.waves.update(elapsed, time);
      if (!raised) {
        const hover = pointerActive ? pick(pointer.x, pointer.y) : null;
        describe(focused || hover?.print || null);
        surface.style.cursor = hover?.print ? 'grab' : '';
        if (hover?.inside) pool = {x: hover.x, y: hover.y};
      }
    }
    water.draw(scene);
    if (raised) renderer.drawLifted(raised.print, scene, raised.corners);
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
    camera.resize(width, height);
    water.resize();
    if (tray) {
      cancelPress();
      pointerActive = false;
      if (tray.width !== camera.w) pool = {x: pool.y, y: pool.x};
      tray.resize(camera.w, camera.h);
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
  tray = new Tray(frames, camera.w, camera.h);
  const saved = restoreTray(tray);
  if (saved?.introDone) pool = saved.pool;
  else intro = 0;
  previous = null;
  viewer = makeViewer(tray, camera, {
    wake, fallback,
    lifted(print) {
      water.waves.ripple(print, -0.38);
    },
    landed(print) {
      water.waves.ripple(print, 0.45);
      alignButtons();
    }
  });
  alignButtons = mountPrints(surface, tray, camera, viewer.open, print => {
    if (viewer.active) return;
    focused = print;
    pointerActive = false;
    tray.raise(print);
  });
  surface.addEventListener('focusout', () => { focused = null; });
  cancelPress = bindTray(surface, tray, {
    pick, move, open: viewer.open, flash,
    leave() { pointerActive = false; }
  });
  window.addEventListener('keydown', event => {
    if (viewer.active || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case 'f': flash(); break;
      case 'p':
        water.waves.clear();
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
