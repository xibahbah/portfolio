import '../gallery-data.js';
import { VIEW } from './config.js';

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
    aspect: photo.width / photo.height,
    title: photo.title || '',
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
        aspect: item.width / item.height,
        title: item.title || '',
        alt: item.alt || ''
      };
    });
  } catch {
    // The loader redirects to this gallery if the manifest is unavailable.
  }
  return series;
}

// Resolve poster and film URLs against the Commercial route, including on
// project sites mounted below the origin root. No video bytes load in the field.
function readCommercial(page, url) {
  const series = {
    id: 'commercial', title: 'Commercial', page: 'commercial.html',
    credits: 'Keith Gong', images: []
  };
  series.images = Array.from(page.querySelectorAll('.project-row'), row => {
    const player = row.querySelector('[data-video]');
    const poster = row.querySelector('.video-thumb img');
    const video = new URL(player.getAttribute('data-video'), url).href;
    const src = new URL(poster.getAttribute('src'), url).href;
    return {
      id: 'commercial/' + player.getAttribute('data-video'), src, video,
      thumb: new URL(poster.getAttribute('data-field-thumb') || src, url).href,
      aspect: Number(poster.getAttribute('width')) / Number(poster.getAttribute('height')),
      project: new URL('#' + row.id, url).href,
      alt: poster.getAttribute('alt') || '',
      title: row.querySelector('.project-name').textContent.trim() + ' · ' +
        row.querySelector('.project-num').textContent.trim(),
      credits: row.querySelector('.project-meta').textContent.trim()
    };
  });
  return series;
}

async function galleryPage(name) {
  try {
    const url = new URL(name, root);
    const response = await fetch(url);
    if (!response.ok) throw new Error('Unavailable gallery');
    return {doc: new DOMParser().parseFromString(await response.text(), 'text/html'), url};
  } catch (error) {
    throw Object.assign(error, {page: name});
  }
}

export async function getCatalog() {
  const [editorial, commercial] = await Promise.all([
    galleryPage('editorial.html'), galleryPage('commercial.html')
  ]);
  return [photoSeries,
    ...source.editorials.map(project => readEditorial(project, editorial.doc, editorial.url)),
    readCommercial(commercial.doc, commercial.url)];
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

// The field has already fetched this source, so a slow original cannot
// delay the clean DOM handoff. Replace it as soon as the original decodes.
export function loadPreview(item, signal) {
  return openImage(item.thumb, item.alt, 'auto', signal);
}

export function photoBitmap(source, longSide) {
  const {width, height} = fit(source.naturalWidth, source.naturalHeight, longSide);
  return createImageBitmap(source, {
    imageOrientation: 'from-image',
    resizeWidth: width, resizeHeight: height, resizeQuality: 'high'
  });
}

async function loadThumbnail(item, longSide) {
  let source;
  try {
    source = await openImage(item.thumb, item.alt, 'auto');
  } catch (error) {
    if (item.thumb === item.src) throw error;
    source = await loadOriginal(item);
  }
  const bitmap = await photoBitmap(source, longSide);
  // The gallery thumbnails have rounded dimensions. Use the full photograph's
  // proportions when known, and the decoded source for inline editorial images.
  const aspect = Number.isFinite(item.aspect) && item.aspect > 0
    ? item.aspect : source.naturalWidth / source.naturalHeight;
  return {bitmap, aspect};
}

// Upload each thumbnail once. Release its decoded bitmap before requesting another.
export async function loadPrints(renderer) {
  const catalog = await getCatalog();
  const frames = catalog.flatMap(series => {
    if (!series.images.length) throw Object.assign(new Error('Empty gallery'), {page: series.page});
    return series.images.map(item => ({id: item.id, item, series, aspect: 1}));
  });
  let next = 0;
  async function load() {
    while (next < frames.length) {
      const frame = frames[next++];
      try {
        const {bitmap, aspect} = await loadThumbnail(frame.item, VIEW.thumbnailSize);
        try {
          renderer.setPhoto(frame.id, bitmap);
          frame.aspect = aspect;
        } finally {
          bitmap.close();
        }
      } catch (error) {
        next = frames.length;
        throw Object.assign(error, {page: frame.series.page});
      }
    }
  }
  await Promise.all(Array.from({length: VIEW.concurrency}, load));
  return frames;
}

export function printTitle({series, item}) {
  return [series.page === 'editorial.html' ? 'Editorial' : '', series.title, item.title, item.video ? 'Video' : '']
    .filter(Boolean).join(' · ');
}
