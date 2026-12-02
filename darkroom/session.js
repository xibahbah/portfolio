import { VIEW } from './config.js';

const key = 'keithgong.volume.v1';

export function restoreField(field) {
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch { /* Storage is optional. */ }
  const finished = saved?.finished || {};
  for (const p of field.prints) {
    p.finished = Object.hasOwn(finished, p.id);
    p.dev = p.finished ? 1 : 0;
    p.solar = finished[p.id] || 0;
  }
  if (saved && field.prints.some(p => p.finished)) {
    if (Number.isFinite(saved.travel)) field.seek(saved.travel);
    return;
  }

  // Sample different parts of the collection. Make sure the entry view
  // always includes an example print as well as paper to develop.
  const n = field.prints.length, k = Math.min(n, VIEW.initialPrints);
  for (let i = 0; i < k; i++) {
    const from = Math.floor(n * i / k);
    const to = i === 0 ? Math.min(2, Math.floor(n/k)) : Math.floor(n * (i+1) / k);
    const p = field.prints[from + Math.floor(Math.random() * (to - from))];
    p.finished = true;
    p.dev = 1;
  }
}

export function saveField(field) {
  const finished = Object.fromEntries(field.prints.filter(p => p.finished).map(p => [p.id, p.solar]));
  try {
    sessionStorage.setItem(key, JSON.stringify({finished, travel: field.travelZ}));
  } catch { /* The live field still remembers completed prints. */ }
}
