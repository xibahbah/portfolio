import { GPU } from './gpu.js';
import { Print } from './print.js';
import { Field } from './camera.js';
import { Developer } from './developer.js';
import { PRINT, SAFELIGHTS, SAFELIGHT_PRESET, SPACE, VIEW } from './config.js';
import { loadPrints, printTitle } from './catalog.js';
import { bindInput } from './gestures.js';
import { restoreField, saveField } from './session.js';
import { makeViewer } from './viewer.js';

// Use a rolling two-second average. Ignore time in hidden tabs and in
// the stationary color view. Change quality only once to avoid flicker.
function frameMeter(scene) {
  const samples = [];
  let seconds = 0;
  return dt => {
    if (!dt || scene.lowQuality) return;
    if (dt >= SPACE.slowSeconds) {
      seconds = samples.length = 0;
      return;
    }
    samples.push(dt);
    seconds += dt;
    while (seconds - samples[0] >= SPACE.slowSeconds) seconds -= samples.shift();
    if (seconds >= SPACE.slowSeconds && seconds * 1000 / samples.length > SPACE.slowFrameMs) {
      scene.lowQuality = true;
    }
  };
}

export async function startDarkroom() {
  const canvas = document.querySelector('canvas');
  const surface = document.getElementById('surface');
  const inspect = document.getElementById('inspect');
  const announcement = document.getElementById('announcement');
  const lightSwitch = /** @type {HTMLAnchorElement} */ (document.getElementById('light-switch'));
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  document.documentElement.style.setProperty('--ui', SAFELIGHTS[SAFELIGHT_PRESET].ui);

  const gpu = new GPU(canvas);
  const renderer = new Print(gpu);
  let previous = null, request = 0, elapsed = 0, flashedAt = -Infinity, shown = '';
  const scene = {
    width: canvas.clientWidth, height: canvas.clientHeight,
    time: 0, pointer: null, flash: 0, light: 0,
    selectedId: null, reduced: motion.matches, lowQuality: false
  };
  const measure = frameMeter(scene);

  function fallback(page = 'photo.html') {
    location.replace(page + location.search);
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(request);
    location.replace(lightSwitch.href);
  });

  const frames = await loadPrints(renderer);
  const field = new Field(frames, canvas.clientWidth, canvas.clientHeight, motion.matches);
  restoreField(field);
  const developer = new Developer(gpu);
  const viewer = makeViewer(field, renderer, developer, {wake, fallback});
  const cancel = bindInput(field, viewer, developer, scene, () => {
    if (!viewer.flashable || elapsed - flashedAt < 0.6) return;
    flashedAt = elapsed;
    announcement.textContent = 'Flash';
    wake();
  });

  function describe() {
    const print = viewer.selected || field.nearest;
    const title = printTitle(print);
    const position = String(print.index + 1).padStart(2, '0') + ' / ' + frames.length;
    const action = viewer.selected ? (viewer.lit ? 'Full color' : 'Reveal color') : 'Approach';
    const label = [action, title, position].join(' · ');
    if (label !== shown) {
      shown = label;
      document.getElementById('print-title').textContent = title;
      document.getElementById('position').textContent = position;
      inspect.textContent = label;
      announcement.textContent = label;
      lightSwitch.href = print.series.page + location.search;
    }
    if (scene.pointer) {
      const hit = field.pick(scene.pointer.x, scene.pointer.y);
      surface.style.cursor = viewer.selected ? (hit ? 'crosshair' : 'zoom-out') : (hit ? 'zoom-in' : '');
    }
  }

  function wake() {
    if (!request && !document.hidden) request = requestAnimationFrame(frame);
  }

  function frame(now) {
    request = 0;
    if (document.hidden) return;
    const interval = previous === null ? 0 : (now - previous) / 1000;
    measure(interval);
    previous = now;
    const dt = Math.min(interval, 0.12);
    elapsed += dt;
    scene.reduced = motion.matches;
    if (!scene.reduced) scene.time += dt;
    scene.flash = viewer.selected ? Math.exp(-PRINT.flashDecay * (elapsed - flashedAt)) : 0;
    if (!viewer.selected) flashedAt = -Infinity;
    // The reveal keeps wall time while the tab is visible, even if a
    // large decoded image costs a frame. Cap only the physical motion.
    developer.step(interval, elapsed, field.settled && Boolean(viewer.selected));
    scene.light = viewer.step(interval);
    scene.selectedId = viewer.selected?.id || null;
    field.step(dt, scene);
    renderer.draw(scene, field.prints, developer);
    describe();
    viewer.align(scene.flash);
    if (viewer.lit && scene.flash < 0.002) previous = null;
    else wake();
  }

  function resize() {
    cancel();
    scene.width = canvas.clientWidth;
    scene.height = canvas.clientHeight;
    const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
    canvas.width = Math.max(1, Math.round(scene.width * dpr));
    canvas.height = Math.max(1, Math.round(scene.height * dpr));
    field.resize(scene.width, scene.height);
    wake();
  }

  window.addEventListener('resize', resize);
  window.addEventListener('pagehide', () => saveField(field));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancel();
      saveField(field);
      cancelAnimationFrame(request);
      request = 0;
      previous = null;
    } else wake();
  });
  resize();
}
