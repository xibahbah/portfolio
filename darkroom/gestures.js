import { INPUT } from './config.js';

// Measure the greatest excursion from the press, including a drag back to its origin.
export function bindTray(canvas, progress, { pour, flash, tap }) {
  let press = null;
  let last = null;
  let timer = 0;
  progress.style.setProperty('--hold-time', INPUT.holdMs + 'ms');

  function end() {
    clearTimeout(timer);
    progress.classList.remove('filling');
    press = null;
    last = null;
  }

  function expose() {
    if (!press || press.dragged || press.fired) return;
    press.fired = true;
    progress.classList.remove('filling');
    flash();
  }

  function track(event) {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= INPUT.travelPx) {
      press.dragged = true;
      clearTimeout(timer);
      progress.classList.remove('filling');
    }
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    end();
    canvas.setPointerCapture(event.pointerId);
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, start: event.timeStamp, dragged: false, fired: false };
    last = event;
    // Force the empty line to paint even when a second press follows immediately.
    progress.getBoundingClientRect();
    progress.classList.add('filling');
    timer = window.setTimeout(expose, INPUT.holdMs);
  });
  canvas.addEventListener('pointermove', event => {
    if (!event.isPrimary) return;
    track(event);
    if (last && (!event.buttons || (event.pointerType !== 'mouse' && press?.dragged))) {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const dx = (event.clientX - last.clientX) / width;
      const dy = (last.clientY - event.clientY) / height;
      if (dx || dy) pour(event.clientX / width, 1 - event.clientY / height, dx, dy,
        (event.timeStamp - last.timeStamp) / 1000);
    }
    last = event;
  });
  canvas.addEventListener('pointerup', event => {
    if (press?.id !== event.pointerId) return;
    track(event);
    const duration = event.timeStamp - press.start;
    if (duration >= INPUT.holdMs) expose();
    const wasTap = !press.dragged && !press.fired && duration < INPUT.tapMs;
    end();
    if (wasTap) tap();
  });
  canvas.addEventListener('lostpointercapture', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!press) last = null; });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  window.addEventListener('blur', end);
  return end;
}
