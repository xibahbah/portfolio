import { INPUT } from './config.js';

// Pointer capture keeps a drag attached to the print even over the navigation.
export function bindTray(surface, tray, { pick, move, leave, open, flash }) {
  const progress = document.getElementById('hold-progress');
  progress.style.setProperty('--hold-time', INPUT.holdMs + 'ms');
  let press = null, last = null, timer = 0;

  function stopHold() {
    clearTimeout(timer);
    progress.classList.remove('filling');
  }

  function end() {
    stopHold();
    if (press?.dragged && press.print) tray.release();
    surface.classList.remove('dragging');
    press = last = null;
  }

  function expose() {
    if (!press || press.print || press.dragged || press.fired) return;
    press.fired = true;
    stopHold();
    flash();
  }

  function track(event) {
    const {clientX: x, clientY: y} = event;
    if (press && !press.dragged && Math.hypot(x - press.x, y - press.y) > INPUT.travelPx) {
      press.dragged = true;
      stopHold();
      if (press.print) {
        tray.grab(press.print, press.startPoint.x, press.startPoint.y);
        surface.classList.add('dragging');
      }
    }
    const point = pick(x, y);
    if (press?.dragged && press.print) tray.drag(point.x, point.y);
    const samePointer = last?.pointerId === event.pointerId;
    const from = samePointer ? pick(last.clientX, last.clientY) : point;
    const dt = samePointer ? (event.timeStamp - last.timeStamp) / 1000 : 0;
    move(event, point, from, dt);
    last = event;
  }

  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || press) return;
    const {clientX: x, clientY: y} = event;
    const startPoint = pick(x, y);
    if (!startPoint.inside) return;
    surface.setPointerCapture(event.pointerId);
    press = {id: event.pointerId, print: startPoint.print, startPoint, x, y, start: event.timeStamp, dragged: false, fired: false};
    last = event;
    move(event, startPoint, startPoint, 0);
    if (!press.print) {
      progress.getBoundingClientRect();
      progress.classList.add('filling');
      timer = window.setTimeout(expose, INPUT.holdMs);
    }
  });
  surface.addEventListener('pointermove', event => {
    if (event.isPrimary && (!press || event.pointerId === press.id)) track(event);
  });
  surface.addEventListener('pointerup', event => {
    if (press?.id !== event.pointerId) return;
    if (event.clientX !== last.clientX || event.clientY !== last.clientY) track(event);
    const elapsed = event.timeStamp - press.start;
    if (elapsed >= INPUT.holdMs) expose();
    const print = !press.dragged && elapsed < INPUT.tapMs ? press.print : null;
    end();
    if (print) open(print);
  });
  surface.addEventListener('lostpointercapture', event => {
    if (event.target === surface) end();
  });
  surface.addEventListener('pointercancel', end);
  surface.addEventListener('pointerleave', event => {
    if (press) return;
    last = null;
    if (event.pointerType === 'mouse') leave();
  });
  surface.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', end);
  return end;
}
