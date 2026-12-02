import { loadThumbnail } from './catalog.js';
import { PRINT, SHEET, SORT_BY_TONE } from './config.js';

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function meanLuminance(bitmap, ctx) {
  const scale = SHEET.sampleSize / Math.max(bitmap.width, bitmap.height);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const [r, g, b] = PRINT.luminance;
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    sum += r * pixels[i] + g * pixels[i + 1] + b * pixels[i + 2];
  }
  return sum / (w * h);
}

// Keep the reduced bitmaps for reflow without retaining full-size decoded images.
export async function prepareFrames(catalog, sortByTone = SORT_BY_TONE, onProgress = null) {
  const entries = [];
  for (const series of catalog) {
    if (!series.images.length) {
      throw Object.assign(new Error('Empty gallery: ' + series.title), {page: series.page});
    }
    for (const item of series.images) {
      entries.push({id: item.id, item, series, group: sortByTone ? null : series,
        bitmap: null, aspect: SHEET.cellAspect, tone: 0});
    }
  }
  const sample = sortByTone ? makeCanvas(SHEET.sampleSize, SHEET.sampleSize)
    .getContext('2d', {willReadFrequently: true}) : null;
  let next = 0;
  let loaded = 0;
  async function load() {
    while (next < entries.length) {
      const frame = entries[next++];
      try {
        const {bitmap, aspect} = await loadThumbnail(frame.item, SHEET.thumbnailSize);
        frame.bitmap = bitmap;
        frame.aspect = aspect;
        if (sample) frame.tone = meanLuminance(bitmap, sample);
      } catch (error) {
        next = entries.length;
        throw Object.assign(error, {page: frame.series.page});
      }
      loaded++;
      if (!sortByTone && loaded < entries.length && loaded % SHEET.readyBatch === 0) {
        onProgress?.(entries);
      }
    }
  }
  await Promise.all(Array.from({length: SHEET.concurrency}, load));
  if (sortByTone) entries.sort((a, b) => a.tone - b.tone);
  return entries;
}

function contain(cell, aspect) {
  const width = Math.min(cell.width, cell.height * aspect);
  const height = width / aspect;
  return {
    x: cell.x + (cell.width - width) / 2,
    y: cell.y + (cell.height - height) / 2,
    width, height
  };
}

// Work in units of sheet width until the final row is known. This keeps atlas
// and print UVs unchanged when the viewport resizes within a column count.
export function layoutSheet(entries, viewportWidth) {
  const width = Math.min(viewportWidth * SHEET.width, SHEET.maxWidth);
  const columns = viewportWidth <= SHEET.mobileWidth ? SHEET.mobileColumns : SHEET.desktopColumns;
  const {margin, gutter} = SHEET;
  const innerWidth = 1 - 2 * margin;
  const cellWidth = (innerWidth - (columns - 1) * gutter) / columns;
  const cellHeight = cellWidth / SHEET.cellAspect;
  const headingHeight = cellWidth * SHEET.headingHeight;
  const numberHeight = cellWidth * SHEET.numberHeight;
  const frames = [];
  const groups = [];
  let y = margin;
  let column = 0;
  let group;
  for (const entry of entries) {
    if (!group || group.series !== entry.group) {
      if (group) y += cellHeight + numberHeight + SHEET.groupGap;
      column = 0;
      group = {
        title: entry.group?.title || 'By tone',
        series: entry.group,
        rect: {x: margin, y, width: innerWidth, height: headingHeight}
      };
      groups.push(group);
      y += headingHeight;
    } else if (column === columns) {
      y += cellHeight + numberHeight + gutter;
      column = 0;
    }
    const x = margin + column * (cellWidth + gutter);
    const cell = {x, y, width: cellWidth, height: cellHeight};
    frames.push({
      ...entry, number: frames.length + 1, ready: Boolean(entry.bitmap),
      cell, photo: contain(cell, entry.aspect),
      numberRect: {x, y: y + cellHeight, width: cellWidth, height: numberHeight}
    });
    column++;
  }
  const relativeHeight = y + cellHeight + numberHeight + margin;
  // The canvas, DOM and print shaders share a top-left origin and normalized rectangles.
  function normalize(rect) {
    rect.y /= relativeHeight;
    rect.height /= relativeHeight;
  }
  for (const frame of frames) {
    normalize(frame.cell);
    normalize(frame.photo);
    normalize(frame.numberRect);
  }
  for (const group of groups) normalize(group.rect);
  return {width, height: width * relativeHeight, columns, frames, groups};
}

export function makeAtlas(sheet, maxTextureSize, canvas = null) {
  const limit = Math.min(SHEET.atlasMaxSide, maxTextureSize);
  const scale = Math.min(SHEET.thumbnailSize / (sheet.frames[0].cell.height * sheet.height),
    limit / sheet.height, limit / sheet.width);
  const width = Math.round(sheet.width * scale);
  const height = Math.round(sheet.height * scale);
  if (!canvas) canvas = makeCanvas(width, height);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  // Alpha separates the photographs from blank paper, including letterbox space.
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  for (const {photo, bitmap} of sheet.frames) {
    if (!bitmap) continue;
    const x = Math.round(photo.x * width);
    const y = Math.round(photo.y * height);
    ctx.drawImage(bitmap, x, y,
      Math.round((photo.x + photo.width) * width) - x,
      Math.round((photo.y + photo.height) * height) - y);
  }
  return canvas;
}
