import { GPU } from './gpu.js';
import { Fluid } from './fluid.js';
import { FLUID, PRINT, VIEW } from './config.js';

import { bindTray } from './gestures.js';
import { Print, paperLayout } from './print.js';

const canvas = document.querySelector('#tray');
const gpu = new GPU(canvas);
const fluid = new Fluid(gpu, canvas.clientWidth, canvas.clientHeight);
const print = new Print(gpu);
const original = new Image();
original.src = 'website/1.png';
await original.decode();
original.id = 'original';
original.alt = '';
original.draggable = false;
original.hidden = true;
canvas.after(original);
const scale = Math.min(1, VIEW.maxPhotoSide / Math.max(original.naturalWidth, original.naturalHeight));
const bitmap = await createImageBitmap(original, {
  resizeWidth: Math.round(original.naturalWidth * scale),
  resizeHeight: Math.round(original.naturalHeight * scale),
  resizeQuality: 'high'
});
print.setPhoto(bitmap);
bitmap.close();
print.setSheet();
let previous = null;
let time = 0;
let flashedAt = -Infinity;
let light = 0;
let lit = false;

function toggleLight() {
  lit = !lit;
  original.hidden = true;
  document.body.classList.toggle('lights-on', lit);
}
function placeOriginal(rect) {
  Object.assign(original.style, {
    left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'
  });
}

function resize() {
  const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  fluid.resize(canvas.clientWidth, canvas.clientHeight);
}

function frame(now) {
  const elapsed = previous === null ? 0 : (now - previous) / 1000;
  previous = now;
  time += elapsed;
  if (light === 0) fluid.openingPour(time);
  const delta = elapsed / VIEW.lightSeconds;
  light = lit ? Math.min(1, light + delta) : Math.max(0, light - delta);
  fluid.step(Math.min(elapsed, FLUID.maxTimeStep));
  const layout = paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight);
  if (light === 0) print.develop(fluid.dye.read.texture, Math.min(elapsed, FLUID.maxTimeStep), layout);
  print.draw(fluid.dye.read.texture, layout, { time, light, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt)) });
  if (light === 1) {
    placeOriginal(layout.photo);
    original.hidden = false;
  }
  requestAnimationFrame(frame);
}

function flash() {
  if (lit || light) return;
  print.flash(paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight));
  flashedAt = time;
}
bindTray(canvas, document.querySelector('#hold-progress'), {
  pour: (...args) => { if (light === 0) fluid.splat(...args); }, flash, tap: toggleLight
});
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && lit) toggleLight();
  if (event.key === 'Enter' && event.target === canvas) toggleLight();
  if (event.key.toLowerCase() === 'f' && !event.repeat) flash();
});
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
