import { FIELD } from './camera.js';
import { INPUT } from './config.js';

export function bindInput(field, viewer, developer, scene, flash) {
  const surface = document.getElementById('surface');
  const progress = document.getElementById('hold-progress');
  progress.style.setProperty('--hold-time', INPUT.holdMs + 'ms');
  let press = null, timer = 0, wheelEnd = -Infinity;

  function stopHold() {
    clearTimeout(timer);
    progress.classList.remove('filling');
  }

  function end() {
    stopHold();
    press = null;
  }

  function expose() {
    if (!press?.panel || viewer.selected !== press.panel || press.hit?.print !== press.panel || press.moved || press.fired) return;
    press.fired = true;
    stopHold();
    flash();
  }

  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || press) return;
    surface.setPointerCapture(event.pointerId);
    const hit = field.pick(event.clientX, event.clientY);
    const panel = viewer.selected;
    press = {first: event, last: event, hit, prev: hit, panel, moved: false, fired: false};
    if (panel && hit?.print === panel) {
      developer.paint(hit.u, hit.v, 0);
      progress.getBoundingClientRect();
      progress.classList.add('filling');
      timer = window.setTimeout(expose, INPUT.holdMs);
    }
  });

  function track(event) {
    const {clientX: x, clientY: y} = event;
    if (!event.isPrimary) return;
    if (event.pointerType === 'mouse') scene.pointer = {x, y};
    if (press?.first.pointerId !== event.pointerId) return;
    const {first, last, panel} = press;
    if (!press.moved && Math.hypot(x-first.clientX, y-first.clientY) > INPUT.travelPx) {
      press.moved = true;
      stopHold();
    }
    if (!press.moved || viewer.selected !== panel) return;
    if (!panel) {
      field.travel((last.clientY - y) * INPUT.swipeUnits);
    } else if (press.hit && !developer.completed) {
      const hit = field.pick(x, y);
      if (hit?.print === panel) {
        const prev = press.prev || hit;
        const distance = Math.hypot(hit.u-prev.u, (hit.v-prev.v)*panel.height/panel.width);
        const speed = distance * 1000 / Math.max(4, event.timeStamp-last.timeStamp);
        developer.paint(hit.u, hit.v, speed, prev.u, prev.v);
      }
      // Do not connect two separate strokes across a trip outside the panel.
      press.prev = hit;
    }
    press.last = event;
  }
  surface.addEventListener('pointermove', track);
  surface.addEventListener('pointerup', event => {
    if (press?.first.pointerId !== event.pointerId) return;
    if (event.clientX !== press.last.clientX || event.clientY !== press.last.clientY) track(event);
    if (event.timeStamp - press.first.timeStamp >= INPUT.holdMs) expose();
    const {panel, hit, moved, fired} = press;
    end();
    if (fired || viewer.selected !== panel) return;
    if (panel && hit?.print !== panel && !moved) viewer.go(null);
    else if (!panel && !moved && hit) viewer.go(hit.print);
  });
  surface.addEventListener('pointercancel', end);
  surface.addEventListener('lostpointercapture', end);
  surface.addEventListener('pointerleave', () => { scene.pointer = null; });
  surface.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('blur', end);

  window.addEventListener('wheel', event => {
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    // One scrolling gesture leaves focus. Ignore its inertial tail.
    if (viewer.selected || event.timeStamp < wheelEnd) {
      if (viewer.selected) viewer.go(null);
      wheelEnd = event.timeStamp + 160;
      return;
    }
    const unit = [1, 16, scene.height][event.deltaMode];
    field.travel(event.deltaY * unit * INPUT.wheelUnits);
  }, {passive: false});

  // Keep flash local to the open image, even after its DOM handoff.
  // Suppress the release click after a flash so the image remains open.
  const dialog = document.querySelector('dialog');
  let litPress = null, suppressClick = false;
  const cancelLit = () => { clearTimeout(timer); litPress = null; };
  dialog.addEventListener('pointerdown', event => {
    cancelLit();
    suppressClick = false;
    if (!event.isPrimary || event.button !== 0 || event.target !== document.getElementById('original')) return;
    litPress = event;
    timer = window.setTimeout(() => {
      if (!litPress || !viewer.lit) return;
      suppressClick = true;
      flash();
    }, INPUT.holdMs);
  });
  dialog.addEventListener('pointermove', event => {
    if (litPress && Math.hypot(event.clientX-litPress.clientX, event.clientY-litPress.clientY) > INPUT.travelPx) cancelLit();
  });
  for (const name of ['pointerup','pointercancel','close']) dialog.addEventListener(name, cancelLit);
  dialog.addEventListener('contextmenu', e => { if (litPress) e.preventDefault(); });
  dialog.addEventListener('click', e => {
    if (suppressClick) {
      suppressClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  function inspect() {
    if (!viewer.selected) viewer.go(field.nearest);
    else if (!developer.completed) developer.paint(0.5, 0.5, 0);
  }
  document.getElementById('inspect').addEventListener('click', inspect);
  window.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === 'arrowleft' || key === 'arrowright') {
      const direction = key === 'arrowright' ? 1 : -1;
      if (viewer.selected) viewer.navigate(direction);
      else field.travel(direction * FIELD.spacing);
    } else if (key === 'escape') viewer.go(null);
    else if (['arrowdown','arrowup','pagedown','pageup','home','end'].includes(key)) {
      if (viewer.selected) viewer.go(null);
      else if (key === 'home' || key === 'end') field.travel((key === 'end' ? 1 : -1) * field.prints.length * FIELD.spacing);
      else field.travel((key.endsWith('down') ? 1 : -1) * FIELD.spacing);
    } else if (key === 'f' && viewer.selected && !event.repeat) flash();
    else if ((key === 'enter' || key === ' ') && event.target === document.body) inspect();
    else return;
    event.preventDefault();
  });
  return end;
}
