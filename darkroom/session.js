// The field always shows the complete collection in color. Only the visitor's
// travel position survives a reload. Each opening starts its own color wash.
const key = 'keithgong.fabric.travel.v1';
export function restoreField(field) {
  try {
    const z = Number(sessionStorage.getItem(key));
    if (Number.isFinite(z)) field.seek(z);
  } catch { /* Storage is optional. */ }
}

export function saveField(field) {
  try { sessionStorage.setItem(key, String(field.travelZ)); } catch { /* Private browsing. */ }
}
