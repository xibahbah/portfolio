import { GPU } from './gpu.js';
import { Fluid } from './fluid.js';
import { FLUID, VIEW } from './config.js';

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
let pointer = null;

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
  print.draw(fluid.dye.read.texture, layout, { time });
  requestAnimationFrame(frame);
}

canvas.addEventListener('pointermove', event => {
  if (pointer && (!event.buttons || event.pointerType === 'touch')) {
    const dx = (event.clientX - pointer.clientX) / canvas.clientWidth;
    const dy = (pointer.clientY - event.clientY) / canvas.clientHeight;
    fluid.splat(event.clientX / canvas.clientWidth, 1 - event.clientY / canvas.clientHeight,
      dx, dy, (event.timeStamp - pointer.timeStamp) / 1000);
  }
  pointer = event;
});
canvas.addEventListener('pointerleave', () => { pointer = null; });
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);
