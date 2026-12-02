import { GPU } from './gpu.js';
import { Fluid } from './fluid.js';
import { FLUID, PRINT, VIEW } from './config.js';
import { Print, paperLayout } from './print.js';
import { bindTray } from './gestures.js';
import { makeStrip } from './strip.js';
import { getPhotoSeries, getCatalog, rankZones, loadPhoto } from './catalog.js';

export async function startDarkroom() {
  const canvas = document.querySelector('canvas');
  const gpu = new GPU(canvas);
  const fluid = new Fluid(gpu, canvas.clientWidth, canvas.clientHeight);
  const print = new Print(gpu);
  const cache = new Map();
  const strip = makeStrip(document.querySelector('#zones'), series => show(series, 0, true));
  const caption = document.querySelector('#series-name');
  const credits = document.querySelector('#credits');
  const counter = document.querySelector('#counter');
  const announcement = document.querySelector('#announcement');
  let wanted = getPhotoSeries(), wantedIndex = 0, generation = 0;
  let current = null;
  let original = null;
  let light = 0, lit = false;
  let time = 0, pouredAt = -Infinity, flashedAt = -Infinity, insertedAt = -Infinity;
  let previous = null, request = 0;

  function geometry(slide = 0) {
    return paperLayout(canvas.clientWidth, canvas.clientHeight, original.naturalWidth, original.naturalHeight, slide);
  }

  function toggleLight() {
    if (!current) return;
    lit = !lit;
    original.hidden = true;
    document.body.classList.toggle('lights-on', lit);
    wake();
  }

  function flash() {
    if (!current || lit || light) return;
    print.flash();
    flashedAt = time;
    wake();
  }

  function reset() {
    if (!current) return;
    print.setSheet();
    fluid.clear();
    flashedAt = pouredAt = -Infinity;
    announcement.textContent = 'Fresh sheet · ' + current.series.title;
    wake();
  }

  async function show(series, index, fromStrip = false) {
    wanted = series;
    wantedIndex = index;
    const token = ++generation;
    const item = series.images[index];
    try {
      const {bitmap, original: nextImage} = await loadPhoto(item, VIEW.maxPhotoSide);
      try {
        if (token !== generation) return;
        print.setPhoto(bitmap);
      } finally {
        bitmap.close();
      }
      if (current) cache.set(current.item.id, print.takeSheet());
      const saved = cache.get(item.id);
      cache.delete(item.id);
      while (cache.size >= VIEW.cachedImages) {
        const oldest = cache.keys().next().value;
        print.dropSheet(cache.get(oldest));
        cache.delete(oldest);
      }
      print.setSheet(saved);
      const first = current === null;
      current = { series, index, item };
      fluid.clear();
      flashedAt = -Infinity;
      insertedAt = first ? -Infinity : time;
      pouredAt = first && !saved ? time : -Infinity;
      if (fromStrip) {
        light = 0;
        lit = false;
        document.body.classList.remove('lights-on');
      }
      original?.remove();
      original = nextImage;
      original.id = 'original';
      original.draggable = false;
      original.hidden = true;
      canvas.after(original);
      caption.textContent = series.title;
      credits.textContent = series.credits;
      counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(series.images.length).padStart(2, '0');
      announcement.textContent = series.title + ' · photograph ' + (index + 1) + ' of ' + series.images.length;
      strip.highlight(series.id);
      wake();
    } catch {
      if (token === generation) location.replace(series.page + location.search);
    }
  }

  function navigate(direction) {
    if (!wanted.images.length) return;
    const index = (wantedIndex + direction + wanted.images.length) % wanted.images.length;
    return show(wanted, index);
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio, VIEW.maxDpr);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    fluid.resize(canvas.clientWidth, canvas.clientHeight);
    wake();
  }
  function wake() {
    if (!request && current && !document.hidden) request = requestAnimationFrame(frame);
  }

  function frame(now) {
    request = 0;
    const elapsed = previous === null ? 0 : (now - previous) / 1000;
    previous = now;
    time += elapsed;
    const dt = Math.min(elapsed, FLUID.maxTimeStep);
    const change = elapsed / VIEW.lightSeconds;
    light = lit ? Math.min(1, light + change) : Math.max(0, light - change);
    const slide = Math.max(0, 1 - (time - insertedAt) / VIEW.slideSeconds);
    const layout = geometry(slide * slide);
    if (!lit && light === 0) {
      if (pouredAt !== -Infinity) {
        fluid.openingPour(time - pouredAt);
        if (time - pouredAt >= FLUID.pourDuration) pouredAt = -Infinity;
      }
      fluid.step(dt);
      print.develop(fluid.dye.read.texture, dt, layout);
    }
    print.draw(fluid.dye.read.texture, layout, {
      time, light, flash: Math.exp(-PRINT.flashDecay * (time - flashedAt))
    });
    if (lit && light === 1 && slide === 0) {
      const rect = layout.photo;
      Object.assign(original.style, {
        left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'
      });
      original.hidden = false;
      previous = null;
      return;
    }
    wake();
  }

  bindTray(canvas, document.querySelector('#hold-progress'), {
    pour: (x, y, dx, dy, dt) => {
      if (current && !lit && !light) fluid.splat(x, y, dx, dy, dt);
    },
    flash, tap: toggleLight
  });
  document.querySelector('#prev').addEventListener('click', () => navigate(-1));
  document.querySelector('#next').addEventListener('click', () => navigate(1));
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case 'arrowleft': navigate(-1); break;
      case 'arrowright': navigate(1); break;
      case 'arrowup': strip.move(-1); break;
      case 'arrowdown': strip.move(1); break;
      case 'escape': if (lit) toggleLight(); break;
      case 'f': if (!event.repeat) flash(); break;
      case 'r': if (!event.repeat) reset(); break;
      case 'enter':
      case ' ':
        if (event.target !== canvas) return;
        if (!event.repeat) toggleLight();
        break;
      default: return;
    }
    event.preventDefault();
  });
  window.addEventListener('resize', resize);
  resize();
  await show(wanted, 0);
  const catalog = await getCatalog();
  strip.populate(await rankZones(catalog, VIEW.sampleSize, VIEW.zones.length));
}

startDarkroom();
