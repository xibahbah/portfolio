// SessionStorage owns the tab's key. IndexedDB has space for full-resolution prints.
function tabKey() {
  try {
    const name = 'keith-darkroom-tab';
    let key = sessionStorage.getItem(name);
    if (!key) {
      const random = crypto.getRandomValues(new Uint32Array(4));
      key = Array.from(random, word => word.toString(16).padStart(8, '0')).join('');
      sessionStorage.setItem(name, key);
    }
    return key;
  } catch {
    return null;
  }
}

function complete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(undefined);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

function openDatabase(session, maxAge) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('keith-darkroom-prints', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('prints', {keyPath: ['session', 'id']});
      store.createIndex('recent', ['session', 'used']);
      store.createIndex('age', 'used');
    };
    request.onblocked = () => reject(new Error('Print storage is busy.'));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      const store = db.transaction('prints', 'readwrite').objectStore('prints');
      const stale = IDBKeyRange.upperBound(Date.now() - maxAge);
      const scan = store.index('age').openKeyCursor(stale);
      scan.onsuccess = () => {
        const cursor = scan.result;
        if (!cursor) return;
        if (cursor.primaryKey[0] !== session) store.delete(cursor.primaryKey);
        cursor.continue();
      };
      resolve(db);
    };
  });
}

// Both supported color-buffer extensions guarantee RGBA/FLOAT readPixels. R and G
// are already half floats in [0,1], so this conversion only repacks existing bits.
function halfWord(value, bits) {
  if (value < 2 ** -14) return value * 2 ** 24;
  return (bits >>> 13) - 0x1c000;
}

function capture(gl, target) {
  const {width, height} = target;
  const pixels = new Float32Array(width * height * 4);
  const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
  try {
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
    if (gl.getError() !== gl.NO_ERROR) return null;
  } finally {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
  }
  const bits = new Uint32Array(pixels.buffer);
  const rg = new Uint16Array(width * height * 2);
  for (let src = 0, dst = 0; src < pixels.length; src += 4, dst += 2) {
    rg[dst] = halfWord(pixels[src], bits[src]);
    rg[dst + 1] = halfWord(pixels[src + 1], bits[src + 1]);
  }
  return {width, height, rg};
}

function upload(gpu, record) {
  const {width, height, rg} = record;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      Math.max(width, height) > gpu.maxTextureSize ||
      !(rg instanceof Uint16Array) || rg.length !== width * height * 2) return null;
  const rgba = new Uint16Array(width * height * 4);
  for (let src = 0, dst = 0; src < rg.length; src += 2, dst += 4) {
    rgba[dst] = rg[src];
    rgba[dst + 1] = rg[src + 1];
    rgba[dst + 3] = 0x3c00; // half-float 1
  }
  const target = gpu.target(width, height);
  const gl = gpu.gl;
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.HALF_FLOAT, rgba);
  if (gl.getError() === gl.NO_ERROR) return target;
  target.dispose();
  return null;
}

export class PrintSession {
  constructor(gpu, maxEntries, orphanMaxAgeMs) {
    this.gpu = gpu;
    this.maxEntries = maxEntries;
    this.maxAge = orphanMaxAgeMs;
    this.session = tabKey();
    this.opening = null;
    this.pending = Promise.resolve();
    this.used = 0;
  }

  database() {
    if (!this.session) return Promise.resolve(null);
    if (!this.opening) {
      this.opening = openDatabase(this.session, this.maxAge).catch(() => {
        this.session = null;
        return null;
      });
    }
    return this.opening;
  }

  modify(action) {
    this.pending = this.pending.then(async () => {
      const db = await this.database();
      if (!db) return;
      const tx = db.transaction('prints', 'readwrite');
      const done = complete(tx);
      try {
        action(tx.objectStore('prints'));
      } catch {
        tx.abort();
      }
      await done;
    }).catch(() => {});
    return this.pending;
  }

  timestamp() {
    this.used = Math.max(this.used + 1, Date.now());
    return this.used;
  }

  // Capture now: the caller may recycle or dispose of this texture immediately.
  save(id, target) {
    if (!this.session || !target || this.gpu.gl.isContextLost()) return this.pending;
    let image;
    try {
      image = capture(this.gpu.gl, target);
    } catch {
      return this.pending;
    }
    if (!image) return this.pending;
    const record = {...image, session: this.session, id, used: this.timestamp()};
    return this.modify(store => {
      store.put(record);
      const range = IDBKeyRange.bound([this.session, 0], [this.session, Infinity]);
      const lookup = store.index('recent').getAllKeys(range);
      lookup.onsuccess = () => {
        const oldest = lookup.result.slice(0, -this.maxEntries);
        for (const key of oldest) store.delete(key);
      };
    });
  }

  async load(id) {
    try {
      await this.pending;
      const db = await this.database();
      if (!db) return null;
      const tx = db.transaction('prints', 'readwrite');
      const store = tx.objectStore('prints');
      const request = store.get([this.session, id]);
      request.onsuccess = () => {
        if (request.result) {
          request.result.used = this.timestamp();
          store.put(request.result);
        }
      };
      await complete(tx);
      return request.result ? upload(this.gpu, request.result) : null;
    } catch {
      return null;
    }
  }

  remove(id) {
    return this.modify(store => store.delete([this.session, id]));
  }

  flush() {
    return this.pending;
  }
}
