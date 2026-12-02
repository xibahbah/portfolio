import { INPUT, PRINT, VIEW } from './config.js';
import { loadOriginal, printTitle } from './catalog.js';
import { paperLayout } from './print.js';

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function makeViewer(tray, camera, { wake, lifted, landed, fallback }) {
  const dialog = document.querySelector('dialog');
  const caption = document.getElementById('view-caption');
  let selected = null, loading = null, original = null, layout = null;
  let lift = 0, light = 0, closing = false;
  let pressX = null, swiped = false;

  function fit() {
    if (!selected) return;
    const {width, height} = camera;
    const reserved = Math.max(caption.offsetHeight, document.getElementById('close-view').offsetHeight);
    const space = Math.min(height, Math.max(1, (height - 2 * reserved) / PRINT.paperHeight));
    const aspect = original ? original.naturalWidth / original.naturalHeight : selected.aspect;
    layout = paperLayout(width, space, aspect, 1);
    if (original) {
      const rect = layout.photo;
      Object.assign(original.style, {
        left: rect.x + 'px', top: rect.y + (height - space) / 2 + 'px',
        width: rect.width + 'px', height: rect.height + 'px'
      });
    }
  }

  async function open(print) {
    if (closing) return;
    loading?.abort();
    loading = new AbortController();
    const {signal} = loading;
    original?.remove();
    original = null;
    selected = print;
    print.dev = 1;
    tray.raise(print);
    if (!dialog.open) {
      lifted(print);
      pressX = null;
      swiped = false;
      document.body.classList.add('viewing');
      dialog.showModal();
    }
    document.getElementById('view-title').textContent = printTitle(print);
    document.getElementById('credits').textContent = print.series.credits;
    fit();
    wake();
    try {
      const image = await loadOriginal(print.item, signal);
      await image.decode();
      if (signal.aborted) return;
      image.id = 'original';
      image.draggable = false;
      image.hidden = true;
      original = image;
      dialog.prepend(image);
      fit();
      wake();
    } catch {
      if (!signal.aborted) fallback(print.series.page);
    }
  }

  function close() {
    if (!selected || closing) return;
    closing = true;
    loading?.abort();
    if (original) original.hidden = true;
    wake();
  }

  // Keep the physical print at its resting pose. Animate a copy in screen space.
  function draw(elapsed, scene) {
    if (closing) {
      const dimTime = Math.min(elapsed, light * VIEW.dimSeconds);
      light = Math.max(0, light - dimTime / VIEW.dimSeconds);
      lift = Math.max(0, lift - (elapsed - dimTime) / VIEW.dropSeconds);
    } else {
      const riseTime = Math.min(elapsed, (1 - lift) * VIEW.liftSeconds);
      lift = Math.min(1, lift + riseTime / VIEW.liftSeconds);
      light = Math.min(1, light + (elapsed - riseTime) / VIEW.lightSeconds);
    }
    scene.lift = smooth(lift);
    scene.light = smooth(light);
    scene.selectedId = selected.id;
    dialog.style.setProperty('--lit', String(scene.light));
    if (original) original.hidden = closing || light < 1;

    if (closing && lift === 0) {
      original?.remove();
      original = null;
      dialog.close();
      document.body.classList.remove('viewing');
      landed(selected);
      selected = null;
      closing = false;
      scene.selectedId = null;
      return null;
    }
    const corners = camera.corners(selected).map(([x,y], i) => {
      const tx = scene.width / 2 + ((i & 1) - 0.5) * layout.paper.width;
      const ty = scene.height / 2 + ((i >> 1) - 0.5) * layout.paper.height;
      return [x + (tx - x) * scene.lift, y + (ty - y) * scene.lift];
    });
    return {print: selected, corners};
  }

  function navigate(direction) {
    const index = tray.prints.indexOf(selected);
    open(tray.prints[(index + direction + tray.prints.length) % tray.prints.length]);
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') navigate(1);
    else if (event.key === 'ArrowLeft') navigate(-1);
    else return;
    event.preventDefault();
  });
  dialog.addEventListener('pointerdown', event => {
    swiped = false;
    pressX = event.clientX;
  });
  dialog.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch' && pressX !== null && Math.abs(event.clientX - pressX) >= INPUT.swipePx) {
      swiped = true;
      navigate(event.clientX < pressX ? 1 : -1);
    }
  });
  dialog.addEventListener('click', event => {
    // The opening touch can generate a click after showModal().
    if (event.detail === 0 || (pressX !== null && !swiped)) close();
    pressX = null;
    swiped = false;
  });
  return {
    open, draw, fit,
    get active() { return selected !== null; },
    get settled() { return !closing && light === 1; }
  };
}
