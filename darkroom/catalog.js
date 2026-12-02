import '../gallery-data.js';

const source = globalThis.portfolioGallery;
const root = new URL('../', import.meta.url);
const photoSeries = {
  id: 'photo',
  title: 'Photo',
  credits: 'Keith Gong',
  page: 'photo.html',
  images: source.photos.map(photo => ({
    id: 'photo/' + photo.full,
    src: new URL(photo.full, root).href,
    thumb: new URL(photo.thumb, root).href,
    alt: photo.alt || ''
  }))
};

export function getPhotoSeries() {
  return photoSeries;
}

async function readEditorial(project) {
  const credits = [project.meta];
  if (project.models.length) credits.push('Model · ' + project.models.join(', '));
  if (project.makeup.length) credits.push('MUA · ' + project.makeup.join(', '));
  const series = {
    id: project.id,
    title: project.name,
    page: 'editorial.html',
    credits: credits.join(' · '),
    images: []
  };

  // Keep the gallery link reachable if its image manifest is unavailable.
  try {
    const url = new URL(project.imagesUrl, root);
    const response = await fetch(url);
    if (!response.ok) throw new Error('Could not load ' + url.pathname);
    const entries = await response.json();
    series.images = entries.map((entry, index) => {
      const item = typeof entry === 'string' ? {src: entry} : entry;
      const src = new URL(item.src, url).href;
      return {
        id: project.id + '/' + index,
        src,
        thumb: item.thumb ? new URL(item.thumb, url).href : src,
        alt: item.alt || ''
      };
    });
  } catch {
    // A failed series stays on the strip and selection opens the original page.
  }
  return series;
}

export async function getCatalog() {
  const editorials = await Promise.all(source.editorials.map(readEditorial));
  return [photoSeries, ...editorials];
}

function openImage(src, alt, priority) {
  const url = new URL(src, root);
  const image = new Image();
  if (url.protocol !== 'data:' && url.origin !== location.origin) {
    image.crossOrigin = 'anonymous';
  }
  image.alt = alt;
  image.decoding = 'async';
  image.fetchPriority = priority;
  return new Promise((resolve, reject) => {
    image.onload = () => {
      image.onload = null;
      image.onerror = null;
      resolve(image);
    };
    image.onerror = () => {
      image.onload = null;
      image.onerror = null;
      reject(new Error('The gallery image could not be opened.'));
    };
    image.src = url.href;
  });
}

function fit(width, height, longSide) {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

// The caller owns bitmap.close() after upload. The unchanged original is ready for the lit view.
export async function loadPhoto(photo, maxSide) {
  const original = await openImage(photo.src, photo.alt, 'high');
  const {width, height} = fit(original.naturalWidth, original.naturalHeight, maxSide);
  const bitmap = await createImageBitmap(original, {
    resizeWidth: width, resizeHeight: height, resizeQuality: 'high'
  });
  return {bitmap, original};
}

async function meanOfImage(photo, sampleSize, ctx) {
  let original;
  try {
    original = await openImage(photo.thumb, photo.alt, 'low');
  } catch (error) {
    if (photo.thumb === photo.src) throw error;
    original = await openImage(photo.src, photo.alt, 'low');
  }
  const {width, height} = fit(original.naturalWidth, original.naturalHeight, sampleSize);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(original, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    sum += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722;
  }
  return sum / (width * height);
}

async function seriesMean(series, sampleSize, ctx) {
  let sum = 0;
  let count = 0;
  for (const photo of series.images) {
    try {
      sum += await meanOfImage(photo, sampleSize, ctx);
      count++;
    } catch {
      // Unreadable images still retain their original gallery fallback on selection.
    }
  }
  return count ? sum / count : Infinity;
}

export async function rankZones(series, sampleSize, zoneCount) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = sampleSize;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  const ranked = [];
  // Decode one thumbnail at a time to bound memory and leave the current sheet responsive.
  for (const entry of series) {
    ranked.push({entry, mean: await seriesMean(entry, sampleSize, ctx)});
  }
  ranked.sort((a, b) => a.mean - b.mean);
  const zones = Array.from({length: zoneCount}, () => []);
  ranked.forEach(({entry}, index) => {
    const zone = Math.round(index * (zoneCount - 1) / Math.max(1, ranked.length - 1));
    zones[zone].push(entry);
  });
  return zones;
}
