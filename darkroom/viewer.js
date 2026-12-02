import { INPUT, VIEW } from './config.js';
import { loadOriginal, loadPreview, photoBitmap } from './catalog.js';

// A critically damped step response, normalized to finish at the swap.
function exposure(t) {
  return (1 - (1 + 7*t) * Math.exp(-7*t)) / (1 - 8 * Math.exp(-7));
}

export function makeViewer(field, renderer, developer, {wake, fallback}) {
  const dialog = document.querySelector('dialog');
  let request, image, selected, pending;
  let elapsed = 0, light = 0, from = 0;

  const play = /** @type {HTMLButtonElement} */ (document.getElementById('play-film'));
  const link = /** @type {HTMLAnchorElement} */ (document.getElementById('film-link'));
  const exposureLayer = document.getElementById('image-flash');
  const channels = document.querySelectorAll('#local-reversal feComponentTransfer > *');
  let player = null;

  function stopVideo() {
    if (!player) return;
    player.pause();
    player.removeAttribute('src');
    player.load();
    player.remove();
    player = null;
    play.hidden = !selected?.item.video;
  }

  play.addEventListener('click', () => {
    if (!selected?.item.video || player) return;
    const video = document.createElement('video');
    player = video;
    video.id = 'original-film';
    video.controls = video.playsInline = true;
    video.poster = selected.item.src;
    video.src = selected.item.video;
    video.style.cssText = image.style.cssText;
    dialog.insertBefore(video, exposureLayer);
    play.hidden = true;
    video.play().catch(() => {
      if (player !== video) return;
      stopVideo();
      link.focus();
    });
  });

  async function load(print) {
    request = new AbortController();
    const {signal} = request;
    const adopt = next => {
      if (signal.aborted) return;
      next.draggable = false;
      next.id = 'original';
      if (image?.isConnected) {
        next.style.cssText = image.style.cssText;
        image.replaceWith(next);
      }
      image = next;
      wake();
    };
    // The preview can cover a slow high-resolution request. A late preview
    // must never replace the original or a subsequent selection.
    if (print.item.thumb !== print.item.src) {
      loadPreview(print.item, signal).then(preview => {
        if (!image) adopt(preview);
      }).catch(() => {}); // The original request and its fallback stay active.
    }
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
      adopt(original);
    } catch {
      if (!signal.aborted) fallback(print.series.page);
    }
  }

  function change(print) {
    stopVideo();
    request?.abort();
    renderer.releaseFocused();
    image?.remove();
    image = null;
    selected = print;
    pending = undefined;
    elapsed = 0;
    if (print) {
      developer.select(print);
      field.approach(print);
      load(print);
    } else {
      developer.select(null);
      field.back();
    }
  }

  // Keep the current image in place during the return transition. Rapid key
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
        stopVideo();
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
    } else if (selected && developer.completed && field.settled && image && light < 1) {
      elapsed = Math.min(VIEW.lightSeconds, elapsed + dt);
      light = exposure(elapsed / VIEW.lightSeconds);
    }
    if (old !== light) document.body.style.setProperty('--lit', String(light));
    return light;
  }

  // At the DOM swap the fabric is flat and aligned with the screen.
  function align(flash) {
    if (light < 1 || !image || pending !== undefined) return;
    const tl = field.project(selected, 0, 0);
    const br = field.project(selected, 1, 1);
    const box = {left: tl.x + 'px', top: tl.y + 'px',
      width: (br.x - tl.x) + 'px', height: (br.y - tl.y) + 'px'};
    Object.assign(image.style, box);
    if (player) Object.assign(player.style, box);
    if (selected.item.video) Object.assign(play.style, {
      left: (tl.x + br.x)/2 + 'px', top: (tl.y + br.y)/2 + 'px'
    });
    exposureLayer.hidden = flash < 0.002;
    if (exposureLayer.hidden) {
      image.style.removeProperty('filter');
    } else {
      const reversal = 2.4 * flash * (1-flash);
      const curve = '0 ' + (0.5+0.5*reversal) + ' ' + (1-reversal);
      for (const channel of channels) channel.setAttribute('tableValues', curve);
      image.style.filter = 'url(#local-reversal)';
      Object.assign(exposureLayer.style, box, {opacity: flash});
    }
    if (!dialog.open) {
      document.getElementById('view-title').textContent = document.getElementById('print-title').textContent;
      document.getElementById('credits').textContent = selected.item.credits || selected.series.credits;
      play.hidden = link.hidden = !selected.item.video;
      if (selected.item.video) link.href = selected.item.project;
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
    if (!press || !event.isPrimary || event.pointerType !== 'touch' ||
        (event.target instanceof Element && event.target.closest('a, video, #play-film'))) return;
    const dx = event.clientX - press.clientX, dy = event.clientY - press.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < INPUT.swipePx) return;
    press = null;
    if (Math.abs(dx) > Math.abs(dy)) navigate(dx < 0 ? 1 : -1);
    else go(null);
  });
  dialog.addEventListener('click', event => {
    if ((event.target instanceof Element && event.target.closest('a, video, #play-film')) || event.defaultPrevented) return;
    if (press || event.detail === 0) go(null);
    press = null;
  });
  return {
    go, navigate, step, align,
    get selected() { return selected; },
    get flashable() { return Boolean(selected && pending === undefined && !player); },
    get lit() { return dialog.open; }
  };
}
