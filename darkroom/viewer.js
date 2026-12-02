import { INPUT, PRINT, VIEW } from './config.js';
import { loadOriginal, photoBitmap } from './catalog.js';

// A critically damped step response, normalized to finish at the swap.
function exposure(t) {
  return (1 - (1 + 7*t) * Math.exp(-7*t)) / (1 - 8 * Math.exp(-7));
}

export function makeViewer(field, renderer, developer, {wake, fallback}) {
  const dialog = document.querySelector('dialog');
  let request, image, selected, pending;
  let delay = 0, elapsed = 0, light = 0, from = 0;

  async function load(print) {
    request = new AbortController();
    const {signal} = request;
    try {
      const original = await loadOriginal(print.item, signal);
      await original.decode();
      if (signal.aborted) return;
      const bitmap = await photoBitmap(original, VIEW.focusedSize);
      try {
        if (signal.aborted) return;
        renderer.setFocused(print.id, bitmap);
      } finally {
        bitmap.close();
      }
      image = original;
      image.draggable = false;
      image.id = 'original';
      wake();
    } catch {
      if (!signal.aborted) fallback(print.series.page);
    }
  }

  function change(print) {
    request?.abort();
    renderer.releaseFocused();
    image?.remove();
    image = null;
    selected = print;
    pending = undefined;
    delay = elapsed = 0;
    if (print) {
      developer.select(print, renderer.photos.get(print.id));
      field.approach(print);
      load(print);
    } else {
      developer.select(null, null);
      field.back();
    }
  }

  // Keep the old print in place as the white light recedes. Rapid key
  // presses update the destination without restarting this transition.
  function go(print) {
    if (pending === undefined && (!print && !selected || print === selected)) return;
    if (light > 0) {
      if (pending === undefined) {
        from = light;
        elapsed = 0;
      }
      pending = print;
      if (dialog.open) {
        image.remove();
        dialog.close();
        document.body.classList.remove('viewing');
      }
    } else {
      change(print);
    }
    wake();
  }

  function step(dt) {
    const old = light;
    if (pending !== undefined) {
      elapsed = Math.min(VIEW.dimSeconds, elapsed + dt);
      light = from * (1 - exposure(elapsed / VIEW.dimSeconds));
      if (elapsed === VIEW.dimSeconds) change(pending);
    } else if (selected?.finished && field.settled && image && light < 1) {
      delay += dt;
      light = exposure(Math.min(1, Math.max(0, (delay - VIEW.finishDelay) / VIEW.lightSeconds)));
    }
    if (old !== light) document.body.style.setProperty('--lit', String(light));
    return light;
  }

  // Use projected inner corners after the last camera update. At white
  // light the shader has zero sway and the plane faces the screen exactly.
  function align() {
    if (light < 1 || !image || pending !== undefined) return;
    const {width, height} = selected;
    const border = PRINT.border * Math.min(width, height);
    const u = border/width, v = border/height;
    const tl = field.project(selected, u, v);
    const br = field.project(selected, 1-u, 1-v);
    Object.assign(image.style, {
      left: tl.x + 'px', top: tl.y + 'px',
      width: (br.x-tl.x) + 'px', height: (br.y-tl.y) + 'px'
    });
    if (!dialog.open) {
      document.getElementById('view-title').textContent = document.getElementById('print-title').textContent;
      document.getElementById('credits').textContent = selected.series.credits;
      dialog.prepend(image);
      document.body.classList.add('viewing');
      dialog.showModal();
    }
  }

  function navigate(direction) {
    const n = field.prints.length;
    const index = (pending || selected).index;
    go(field.prints[(index + direction + n) % n]);
  }

  let press = null;
  dialog.addEventListener('cancel', event => { event.preventDefault(); go(null); });
  dialog.addEventListener('pointerdown', event => {
    if (event.isPrimary) press = event;
  });
  dialog.addEventListener('pointerup', event => {
    if (!press || !event.isPrimary || event.pointerType !== 'touch') return;
    const dx = event.clientX - press.clientX, dy = event.clientY - press.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < INPUT.swipePx) return;
    press = null;
    if (Math.abs(dx) > Math.abs(dy)) navigate(dx < 0 ? 1 : -1);
    else go(null);
  });
  dialog.addEventListener('click', event => {
    if (press || event.detail === 0) go(null);
    press = null;
  });
  return {
    go, navigate, step, align,
    get selected() { return selected; },
    get lit() { return dialog.open; }
  };
}
