import '../gallery-data.js';

const source = globalThis.portfolioGallery;
const root = new URL('../', import.meta.url);
const photoSeries = {
  id: 'photo',
  title: 'Photo',
  meta: '',
  credits: 'Keith Gong',
  page: 'photo.html',
  images: source.photos.map(photo => ({
    id: 'photo/' + photo.full,
    src: new URL(photo.full, root).href,
    thumb: new URL(photo.thumb, root).href,
    alt: photo.alt || ''
  }))
};

function readEditorial(project, page, url) {
  const credits = [project.meta];
  if (project.models.length) credits.push('Model · ' + project.models.join(', '));
  if (project.makeup.length) credits.push('MUA · ' + project.makeup.join(', '));
  const series = {
    id: project.id,
    title: project.name,
    page: 'editorial.html',
    meta: project.meta,
    credits: credits.join(' · '),
    images: []
  };

  // Keep the gallery link reachable if its image manifest is unavailable.
  try {
    const entries = JSON.parse(page.getElementById(project.imagesElement).textContent);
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
    // The sheet loader redirects to this gallery if the manifest is unavailable.
  }
  return series;
}

export async function getCatalog() {
  // The existing gallery carries its original photographs in inert JSON.
  const url = new URL('editorial.html', root);
  let page = null;
  try {
    const response = await fetch(url);
    if (response.ok) page = new DOMParser().parseFromString(await response.text(), 'text/html');
  } catch { /* The series keeps its original gallery link when unavailable. */ }
  return [photoSeries, ...source.editorials.map(project => readEditorial(project, page, url))];
}

function openImage(src, alt, priority, signal = null) {
  const url = new URL(src, root);
  const image = new Image();
  if (url.protocol !== 'data:' && url.origin !== location.origin) {
    image.crossOrigin = 'anonymous';
  }
  image.alt = alt;
  image.decoding = 'async';
  image.fetchPriority = priority;
  return new Promise((resolve, reject) => {
    function finish() {
      image.onload = image.onerror = null;
      signal?.removeEventListener('abort', abort);
    }
    function abort() {
      finish();
      image.removeAttribute('src');
      reject(new DOMException('Another frame was selected.', 'AbortError'));
    }
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, {once: true});
    image.onload = () => { finish(); resolve(image); };
    image.onerror = () => { finish(); reject(new Error('The gallery image could not be opened.')); };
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

// Only the selected frame requests a full-size color photograph.
export function loadOriginal(item, signal = null) {
  return openImage(item.src, item.alt, 'high', signal);
}

export async function loadThumbnail(item, longSide) {
  let source;
  try {
    source = await openImage(item.thumb, item.alt, 'auto');
  } catch (error) {
    if (item.thumb === item.src) throw error;
    source = await loadOriginal(item);
  }
  const {width, height} = fit(source.naturalWidth, source.naturalHeight, longSide);
  const bitmap = await createImageBitmap(source, {
    imageOrientation: 'from-image',
    resizeWidth: width, resizeHeight: height, resizeQuality: 'high'
  });
  return {bitmap, aspect: source.naturalWidth / source.naturalHeight};
}
