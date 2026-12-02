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
    if (!press || press.hit || press.moved || press.fired) return;
    press.fired = true;
    stopHold();
    flash();
  }

  surface.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || press) return;
    surface.setPointerCapture(event.pointerId);
    const hit = field.pick(event.clientX, event.clientY);
    const paper = viewer.selected;
    press = {first: event, last: event, hit, prev: hit, paper, moved: false, fired: false};
    if (paper && hit?.print === paper && !paper.finished) {
      developer.paint(hit.u, hit.v, 0);
    } else if (!hit) {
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
    const {first, last, paper} = press;
    if (!press.moved && Math.hypot(x-first.clientX, y-first.clientY) > INPUT.travelPx) {
      press.moved = true;
      stopHold();
    }
    if (!press.moved || viewer.selected !== paper) return;
    if (!paper) {
      field.travel((last.clientY - y) * INPUT.swipeUnits);
    } else if (press.hit && !paper.finished) {
      const hit = field.pick(x, y);
      if (hit?.print === paper) {
        const prev = press.prev || hit;
        const distance = Math.hypot(hit.u-prev.u, (hit.v-prev.v)*paper.height/paper.width);
        const speed = distance * 1000 / Math.max(4, event.timeStamp-last.timeStamp);
        developer.paint(hit.u, hit.v, speed, prev.u, prev.v);
      }
      // Do not connect two separate strokes across a trip outside the paper.
      press.prev = hit;
    }
    press.last = event;
  }
  surface.addEventListener('pointermove', track);
  surface.addEventListener('pointerup', event => {
    if (press?.first.pointerId !== event.pointerId) return;
    if (event.clientX !== press.last.clientX || event.clientY !== press.last.clientY) track(event);
    if (event.timeStamp - press.first.timeStamp >= INPUT.holdMs) expose();
    const {paper, hit, moved, fired} = press;
    end();
    if (fired || viewer.selected !== paper) return;
    if (paper && !hit) viewer.go(null);
    else if (!paper && !moved && hit) viewer.go(hit.print);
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

  function inspect() {
    if (!viewer.selected) viewer.go(field.nearest);
    else if (!viewer.selected.finished) developer.paint(0.5, 0.5, 0);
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
    } else if (key === 'f' && !viewer.lit && !event.repeat) flash();
    else if ((key === 'enter' || key === ' ') && event.target === document.body) inspect();
    else return;
    event.preventDefault();
  });
  return end;
}
