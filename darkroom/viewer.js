import { FIELD } from './camera.js';
import { INPUT, VIEW } from './config.js';
import { loadOriginal, loadPreview } from './catalog.js';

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
    image.after(video);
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
      adopt(original);
    } catch {
      if (!signal.aborted) fallback(print.series.page);
    }
  }

  // Resample the decoded original once at its final physical display size.
  // This avoids a second, different minification filter on fine detail during
  // the transition from WebGL to the unfiltered DOM original. The UV window
  // preserves fractional placement inside the enclosing device pixels.
  let raster = null, rasterSource = null, bufferWidth = 0, bufferHeight = 0;
  function prepare() {
    if (!selected || !image) return;
    const {gl, maxTextureSize} = renderer.gpu;
    const dw = gl.drawingBufferWidth, dh = gl.drawingBufferHeight;
    if (rasterSource === image && dw === bufferWidth && dh === bufferHeight) return;
    const cssHeight = selected.fitHeight * field.inspectLens / FIELD.approach;
    const width = cssHeight * selected.aspect * dw / field.width;
    const height = cssHeight * dh / field.height;
    const left = (dw-width)/2, top = (dh-height)/2;
    const limit = Math.min(maxTextureSize, VIEW.focusedSize);
    const scale = Math.min(1, (limit-2)/Math.max(width,height));
    const px = left*scale, py = top*scale;
    const dx = px-Math.floor(px), dy = py-Math.floor(py);
    const w = width*scale, h = height*scale;
    raster ??= document.createElement('canvas');
    raster.width = Math.max(1, Math.ceil(dx+w));
    raster.height = Math.max(1, Math.ceil(dy+h));
    try {
      // Request the CPU canvas path for consistent high-quality downsampling
      // across GPU drivers. This is a single upload per image and size.
      const ctx = raster.getContext('2d', {alpha: false, colorSpace: 'srgb', willReadFrequently: true});
      if (!ctx) throw new Error('The image canvas is unavailable.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, dx, dy, w, h);
      renderer.setFocused(selected.id, raster,
        [dx/raster.width, dy/raster.height, w/raster.width, h/raster.height]);
      rasterSource = image;
      bufferWidth = dw;
      bufferHeight = dh;
    } catch {
      fallback(selected.series.page);
    }
  }

  function change(print) {
    stopVideo();
    request?.abort();
    renderer.releaseFocused();
    rasterSource = null;
    if (!print) raster = null;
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

  // At the handoff the opaque panel is flat and faces the camera.
  function align() {
    if (light < 1 || !image || pending !== undefined) return;
    const tl = field.project(selected, 0, 0);
    const br = field.project(selected, 1, 1);
    const box = {left: tl.x + 'px', top: tl.y + 'px',
      width: (br.x - tl.x) + 'px', height: (br.y - tl.y) + 'px'};
    Object.assign(image.style, box);
    if (player) Object.assign(player.style, box);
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
    go, navigate, step, align, prepare,
    get selected() { return selected; },
    get lit() { return dialog.open; }
  };
}
