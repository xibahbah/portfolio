import { KEEP_COLOR_AFTER_OPEN } from './config.js';

// Position and developed IDs belong to this tab. Never persist a liquid mask.
const key = 'keithgong.gallery.v2';
export function restoreField(field) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (Number.isFinite(saved?.travel)) field.seek(saved.travel);
    if (KEEP_COLOR_AFTER_OPEN && Array.isArray(saved?.opened)) {
      const opened = new Set(saved.opened);
      for (const print of field.prints) print.opened = opened.has(print.id);
    }
  } catch { /* Private browsing or old state. */ }
}

export function saveField(field) {
  try {
    const opened = field.prints.filter(p => p.opened).map(p => p.id);
    sessionStorage.setItem(key, JSON.stringify({travel:field.travelZ, opened}));
  } catch { /* The in-memory field still works. */ }
}
