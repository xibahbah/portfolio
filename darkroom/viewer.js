import { INPUT, PRINT, VIEW } from './config.js';
import { loadOriginal } from './catalog.js';
import { paperLayout } from './print.js';

function place(element, {x, y, width, height}) {
  Object.assign(element.style, {
    left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px'
  });
}

export function makeViewer({frames, paperRect, finish, resume, fallback}) {
  const dialog = document.querySelector('dialog');
  const mount = document.getElementById('light-paper');
  const caption = document.getElementById('view-caption');
  const title = document.getElementById('view-title');
  const credits = document.getElementById('credits');
  let selection = 0;
  let loading = null;
  let aspect = 1;
  let pressX = null;
  let swiped = false;

  function fit() {
    const {clientWidth, clientHeight} = dialog;
    const reserved = Math.max(caption.offsetHeight, document.getElementById('close-view').offsetHeight);
    const height = Math.min(clientHeight, Math.max(1, (clientHeight - 2 * reserved) / PRINT.paperHeight));
    const {paper, photo} = paperLayout(clientWidth, height, aspect, 1);
    place(mount, {...paper, y: paper.y + (clientHeight - height) / 2});
    place(mount.firstElementChild, {...photo, x: photo.x - paper.x, y: photo.y - paper.y});
    return photo.width;
  }

  function stopAnimation() {
    dialog.getAnimations({subtree: true}).forEach(animation => animation.cancel());
  }

  function expand(frame, fullWidth) {
    const rect = paperRect();
    const {photo} = frame;
    const x = rect.x + (photo.x + photo.width / 2) * rect.width - dialog.clientWidth / 2;
    const y = rect.y + (photo.y + photo.height / 2) * rect.height - dialog.clientHeight / 2;
    const scale = photo.width * rect.width / fullWidth;
    const timing = {duration: VIEW.lightSeconds * 1000, easing: 'cubic-bezier(.2, .65, .25, 1)'};
    mount.animate([
      {transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')'},
      {transform: 'none'}
    ], timing);
    dialog.animate([{opacity: 0}, {opacity: 1}], timing);
  }

  async function open(index) {
    const frame = frames()[index];
    if (!frame) return;
    loading?.abort();
    loading = new AbortController();
    const {signal} = loading;
    const opening = !dialog.open;
    selection = index;
    stopAnimation();
    if (opening) {
      pressX = null;
      swiped = false;
      dialog.showModal();
    }
    finish(frame);
    title.textContent = frame.series.title + ' · ' + String(frame.number).padStart(2, '0');
    credits.textContent = frame.series.credits;

    // Use the gallery thumbnail during the zoom until the original decodes.
    const preview = new Image();
    preview.alt = frame.item.alt;
    preview.draggable = false;
    preview.src = frame.item.thumb;
    mount.replaceChildren(preview);
    aspect = frame.aspect;
    const width = fit();
    if (opening) expand(frame, width);
    try {
      const image = await loadOriginal(frame.item, signal);
      await image.decode();
      if (signal.aborted) return;
      image.id = 'original';
      image.draggable = false;
      aspect = image.naturalWidth / image.naturalHeight;
      mount.replaceChildren(image);
      fit();
    } catch {
      if (!signal.aborted) fallback(frame.series.page);
    }
  }

  function navigate(direction) {
    const count = frames().length;
    open((selection + direction + count) % count);
  }

  function close() {
    loading?.abort();
    stopAnimation();
    dialog.close();
    mount.replaceChildren();
    resume();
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
    // A touch click from the opening tap can arrive after showModal().
    if (event.detail === 0 || (pressX !== null && !swiped)) close();
    pressX = null;
    swiped = false;
  });
  return {
    open,
    get active() { return dialog.open; },
    resize() { if (dialog.open) { stopAnimation(); fit(); } }
  };
}
