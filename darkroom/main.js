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
  fluid.openingPour(time);
  fluid.step(Math.min(elapsed, FLUID.maxTimeStep));
  const layout = paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight);
  print.develop(fluid.dye.read.texture, Math.min(elapsed, FLUID.maxTimeStep), layout);
  print.draw(fluid.dye.read.texture, layout, { time, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt)) });
  requestAnimationFrame(frame);
}

function flash() {
  print.flash(paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight));
  flashedAt = time;
}
bindTray(canvas, document.querySelector('#hold-progress'), {
  pour: (...args) => fluid.splat(...args), flash, tap: () => {}
});
window.addEventListener('keydown', event => {
  if (event.key.toLowerCase() === 'f' && !event.repeat) flash();
});
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
