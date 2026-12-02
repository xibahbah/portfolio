// Only pose and exposure travel between pages. Never serialize the photograph.
const key = 'keithgong.tray.v1';

export function saveTray(tray, pool, introDone) {
  const prints = tray.layers.map(({id, x, y, angle, dev, solar, origin}) =>
    ({id, x, y, angle, dev, solar, origin}));
  const saved = { width: tray.width, height: tray.height, prints, pool, introDone };
  try { sessionStorage.setItem(key, JSON.stringify(saved)); } catch { /* Storage is optional. */ }
}

export function restoreTray(tray) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    if (!Array.isArray(saved?.prints) || !(saved.width > 0 && saved.height > 0)) return null;
    const byId = new Map(tray.prints.map(print => [print.id, print]));
    const sameSize = saved.width === tray.width && saved.height === tray.height;
    for (const state of saved.prints) {
      const print = byId.get(state.id);
      if (!print || ![state.dev, state.solar, ...state.origin].every(Number.isFinite)) continue;
      print.dev = state.dev;
      print.solar = state.solar;
      print.origin = state.origin;
      if (sameSize) {
        print.x = state.x;
        print.y = state.y;
        print.angle = state.angle;
      }
      tray.raise(print);
    }
    return {
      introDone: saved.introDone,
      pool: { x: saved.pool.x * tray.width / saved.width, y: saved.pool.y * tray.height / saved.height }
    };
  } catch {
    return null;
  }
}
