import { ALPHA_FROM_LUMA, FABRIC, SPACE } from './config.js';

export const FIELD = {
  spacing: 1.8, jitter: 0.4, height: 1.5, seed: 342,
  fov: 38, focus: 3.2, approach: 2.1, parallax: 0.25,
  travelRate: 6, flightRate: 9, nextRate: 11, rackRate: 11,
  currentRadius: 1.2, pickDepth: 2, pickTransmission: 0.045, near: 0.08, far: 80
};
const rad = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => (1 - t) * a + t * b;

// Exact critically damped step, including velocity on a change of target.
class Spring {
  constructor(value = 0) { this.value = value; this.speed = 0; }

  to(target, rate, dt, snap, settle = true) {
    const decay = Math.exp(-rate * dt);
    const offset = this.value - target;
    const k = (this.speed + rate * offset) * dt;
    this.speed = (this.speed - rate * k) * decay;
    this.value = target + (offset + k) * decay;
    if (snap || (settle && Math.abs(this.value - target) < 0.0006 && Math.abs(this.speed) < 0.006)) {
      this.value = target;
      this.speed = 0;
    }
    return this.value;
  }
}

function sheets(frames) {
  let seed = FIELD.seed;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const signed = () => random() * 2 - 1;
  return frames.map((frame, index) => {
    const side = index % 2 ? 1 : -1;
    // Separate the three opening sheets in perspective. Farther down the
    // path the same alternating weave is looser. Adjacent z gaps are >= 1.
    return {
      ...frame, index, side,
      z: -(index * FIELD.spacing + (index ? FIELD.jitter * signed() : 0)),
      across: [0.76, 0.92, 0.15][index] ?? 0.35 + 0.65 * random(),
      rise: [0.17, 0.55, -0.94][index] ?? signed(),
      yaw: -side * (8 + 17 * random()) * rad,
      pitch: signed() * 8 * rad, roll: signed() * 6 * rad,
      phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2,
      model: new Float32Array(16), focus: 0, sway: 1,
      // Larger sheets take longer to push through the water. Two separate
      // springs let the loose lower corners trail the moving body.
      mass: Math.sqrt(clamp(frame.aspect, 0.55, 1.9)),
      hemL: new Spring(), hemR: new Spring(), lag: [0, 0],
      turn: new Spring(), pushX: new Spring(), pushY: new Spring()
    };
  });
}

// Column-major Rz * Ry * Rx, with local +Z facing the viewer.
function pose(m, x, y, z, pitch, yaw, roll) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  const a = Math.cos(yaw), b = Math.sin(yaw);
  const u = Math.cos(roll), v = Math.sin(roll);
  m[0] = u * a; m[1] = v * a; m[2] = -b;
  m[4] = u * b * s - v * c; m[5] = v * b * s + u * c; m[6] = a * s;
  m[8] = u * b * c + v * s; m[9] = v * b * c - u * s; m[10] = a * c;
  m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
}

// Share the exact vertex shape and mesh resolution with the rendering pass.
export const CLOTH_MESH = {columns: 16, rows: 20};
export const DRAPE = `
  float drape(vec2 uv, float time, float phase, float phase2, float sway, vec2 lag) {
    vec2 q = 2.0*uv - 1.0;
    float fold = 0.043*sin(3.6*uv.y + q.x*0.7 + 0.64*time + phase)
               + 0.020*sin(4.4*uv.x - uv.y + 0.44*time + phase2);
    float twist = q.x*q.y * 0.086*sin(0.49*time + phase2);
    float hem = uv.y*uv.y * (lag.x*pow(1.0-uv.x, 2.0) + lag.y*uv.x*uv.x);
    return sway * (fold + twist + hem);
  }
`;

function vertexBend(p, u, v, time) {
  const x = u*2 - 1, y = v*2 - 1;
  const fold = 0.043*Math.sin(3.6*v + x*0.7 + 0.64*time + p.phase)
             + 0.020*Math.sin(4.4*u - v + 0.44*time + p.phase2);
  const twist = x*y * 0.086*Math.sin(0.49*time + p.phase2);
  const hem = v*v * (p.lag[0]*(1-u)**2 + p.lag[1]*u*u);
  return p.sway * (fold + twist + hem);
}

// Intersect the tessellated triangles, including the corner lag and twist.
function bend(p, u, v, time) {
  if (p.sway === 0) return 0;
  const {columns: w, rows: h} = CLOTH_MESH;
  u = clamp(u)*w; v = clamp(v)*h;
  const x = Math.min(Math.floor(u),w-1), y = Math.min(Math.floor(v),h-1);
  const dx = u-x, dy = v-y;
  const left = (x/w), right = (x+1)/w, top = y/h, bottom = (y+1)/h;
  if (dx+dy <= 1) {
    return vertexBend(p,left,top,time)*(1-dx-dy)
         + vertexBend(p,right,top,time)*dx + vertexBend(p,left,bottom,time)*dy;
  }
  return vertexBend(p,right,bottom,time)*(dx+dy-1)
       + vertexBend(p,left,bottom,time)*(1-dx) + vertexBend(p,right,top,time)*(1-dy);
}

function transparentAt(p, u, v) {
  if (Math.min(u, 1-u, v, 1-v) < FABRIC.edge*0.24) return true;
  if (!ALPHA_FROM_LUMA || !p.alphaMap) return false;
  // The field uses a bilinear thumbnail of source luminance. Discard pixels
  // with almost no coverage, so picking passes through a black backdrop.
  const n = 64, x = clamp(u*n-0.5,0,n-1), y = clamp(v*n-0.5,0,n-1);
  const i = Math.floor(x), j = Math.floor(y), r = Math.min(i+1,n-1), b = Math.min(j+1,n-1);
  const lum = mix(mix(p.alphaMap[j*n+i],p.alphaMap[j*n+r],x-i),
                  mix(p.alphaMap[b*n+i],p.alphaMap[b*n+r],x-i),y-j);
  return lum < 0.041 * 255;
}

export class Field {
  constructor(frames, width, height, reduced = false) {
    this.prints = sheets(frames);
    this.focused = this.subject = null;
    this.nearest = this.prints[0];
    this.travelZ = 0;
    this.shownTravel = 0;
    this.revealing = false;
    this.eye = [0, 0, FIELD.focus];
    this.camera = this.eye.map(x => new Spring(x));
    this.matrix = new Float32Array(16);
    this.rack = new Spring();
    this.veil = new Spring();
    this.rate = FIELD.flightRate;
    this.arc = 0;
    this.reduced = reduced;
    this.resize(width, height);
    this.step(0, {time: 0, light: 0, reduced});
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    // Use 38 degrees across the shorter edge to keep both sides of the
    // path reachable on phones. Weave vertically on narrow windows.
    this.focal = Math.min(width, height) / (2 * Math.tan(FIELD.fov * rad / 2));
    const tall = clamp((1.25 - width / height) / 0.75);
    const rangeX = Math.min(2.36, 0.69 * width / Math.min(width, height));
    const rangeY = Math.min(1.04, 0.65 * height / Math.min(width, height));
    for (const p of this.prints) {
      const x = [0.48, 0.85, 0.95][p.index] ?? p.across;
      const y = [0.99, -1, -0.52, 0.90][p.index] ?? -p.side * p.across;
      p.x = rangeX * p.side * mix(p.across, x, tall);
      p.y = rangeY * mix(p.rise, y, tall);
    }
  }

  travel(delta) {
    this.travelZ = clamp(this.travelZ + delta, 0, (this.prints.length - 1) * FIELD.spacing);
  }

  seek(position) {
    this.travel(position - this.travelZ);
    this.shownTravel = this.travelZ;
    this.camera[2].value = this.eye[2] = FIELD.focus - this.travelZ;
    this.camera[2].speed = 0;
  }

  approach(print) {
    if (print === this.focused) return;
    const previous = this.focused;
    this.rate = previous ? FIELD.nextRate : FIELD.flightRate;
    this.arc = previous ? 0.28 * Math.sign(print.index - previous.index) : 0;
    if (previous) this.travelZ = print.index * FIELD.spacing;
    this.focused = print;
    this.settled = false;
  }

  back() {
    this.focused = null;
    this.rate = FIELD.flightRate;
    this.arc = 0;
    this.settled = false;
  }

  step(dt, scene) {
    const reduced = scene.reduced ?? this.reduced;
    const pointer = reduced ? null : scene.pointer;
    this.time = scene.time;
    // With motion disabled, change the pose only under a nearly opaque veil.
    const stop = reduced ? Math.round(this.travelZ / FIELD.spacing) * FIELD.spacing : this.travelZ;
    if (this.veil.value < 0.01) this.revealing = false;
    const switching = reduced && !this.revealing &&
      (this.subject !== this.focused || (!this.focused && Math.abs(this.shownTravel - stop) > 0.001));
    scene.fade = clamp(this.veil.to(Number(switching), 42, dt, !reduced));
    if (!reduced || switching && scene.fade > 0.99) {
      this.subject = this.focused;
      this.shownTravel = stop;
      this.revealing = reduced;
    }
    const p = this.subject;
    const snap = reduced || scene.light === 1;
    for (const print of this.prints) {
      print.focus = clamp(print.turn.to(Number(print === p), this.rate, dt, snap));
    }
    scene.focus = clamp(this.rack.to(Number(!!p), FIELD.rackRate, dt, snap));
    scene.focusDistance = mix(FIELD.focus, FIELD.approach, scene.focus);
    const px = pointer ? clamp(pointer.x / this.width * 2 - 1, -1, 1) : 0;
    const py = pointer ? clamp(1 - pointer.y / this.height * 2, -1, 1) : 0;
    const [x, y, z] = this.camera;
    if (p || scene.focus) {
      z.to(p ? p.z + FIELD.approach : FIELD.focus - this.shownTravel, this.rate, dt, snap);
    } else {
      const target = FIELD.focus - this.shownTravel;
      z.value = mix(target, z.value, snap ? 0 : Math.exp(-FIELD.travelRate * dt));
      z.speed = FIELD.travelRate * (target - z.value);
    }
    // Bend the path perpendicular to lateral travel on keyboard moves.
    const bow = p ? this.arc * Math.sin(Math.PI * p.focus) ** 2 : 0;
    this.eye[0] = x.to(p ? p.x : FIELD.parallax * px, this.rate, dt, snap, !!p || !pointer);
    this.eye[1] = y.to(p ? p.y + bow : FIELD.parallax * py, this.rate, dt, snap, !!p || !pointer);
    this.eye[2] = z.value;
    this.settled = !!p && p === this.focused && p.focus === 1 && scene.fade < 0.01
      && x.value === p.x && y.value === p.y && z.value === p.z + FIELD.approach;
    scene.eye = this.eye;
    scene.viewProjection = this.projectMatrix();
    const ray = pointer && !p ? this.ray(pointer.x, pointer.y) : null;
    let closest = Infinity;
    for (const print of this.prints) {
      this.move(print, ray, dt, reduced, scene.light);
      const gap = Math.abs(print.z - z.value + FIELD.focus);
      if (gap < closest) { this.nearest = print; closest = gap; }
    }
    if (this.focused) this.nearest = this.focused;
  }

  move(p, ray, dt, reduced, light) {
    const [x, y, z] = this.eye;
    let dx = 0, dy = 0;
    if (ray && z > p.z) {
      const t = ((p.x - x) * ray.x + (p.y - y) * ray.y + z - p.z) / (1 + ray.x ** 2 + ray.y ** 2);
      dx = p.x - x - t * ray.x;
      dy = p.y - y - t * ray.y;
      const distance = Math.hypot(dx, dy, p.z - z + t);
      const force = 0.42 * clamp(1 - distance / FIELD.currentRadius) ** 2;
      dx *= force;
      dy *= force;
    }
    const free = 1 - p.focus, t = this.time, mass = p.mass;
    const drift = reduced ? 0 : Math.sin(t*0.31 + p.phase);
    const cross = reduced ? 0 : Math.sin(t*0.25 + p.phase2);
    const turn = reduced ? 0 : rad*2 * Math.sin(t*0.36 + p.phase2);
    // A slow current displaces the center. A passing camera or pointer also
    // pushes a short wake into each corner, which relaxes on its own timescale.
    const cx = p.pushX.to(dx + 0.034 * drift, 4.2/mass, dt, reduced, false);
    const cy = p.pushY.to(dy + 0.048 * cross, 3.6/mass, dt, reduced, false);
    const proximity = clamp(1 - Math.abs(z-p.z-FIELD.focus)/4);
    const wash = clamp(-this.camera[2].speed * 0.045,-0.1,0.1) * proximity;
    const trailing = clamp(p.pushX.speed*0.54 + p.pushY.speed*0.27, -0.12,0.12);
    p.lag[0] = p.hemL.to(0.052*drift + wash + trailing, 1.75/mass, dt, reduced, false);
    p.lag[1] = p.hemR.to(0.059*cross + wash - trailing, 2.15/mass, dt, reduced, false);
    const ratio = p.aspect;
    const fit = Math.min(this.height * 0.78, this.width * 0.92 / ratio) * FIELD.approach / this.focal;
    p.height = mix(FIELD.height, fit, p.focus);
    p.width = p.height * ratio;
    p.sway = reduced ? 0 : mix(1, 0.2 * (1 - light), p.focus);
    pose(p.model, p.x + cx*free, p.y + cy*free, p.z + 0.021*drift*free,
      (p.pitch - cy)*free, (p.yaw + turn + cx)*free, (p.roll + turn + 0.5*cx)*free);
  }

  projectMatrix() {
    const m = this.matrix, [x, y, z] = this.eye;
    const {near, far} = FIELD;
    m[0] = 2 * this.focal / this.width;
    m[5] = 2 * this.focal / this.height;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[12] = -x * m[0]; m[13] = -y * m[5];
    m[14] = 2 * far * near / (near - far) - z * m[10];
    m[15] = z;
    return m;
  }

  ray(x, y) {
    return {x: (x - this.width / 2) / this.focal, y: (this.height / 2 - y) / this.focal};
  }

  project(p, u = 0.5, v = 0.5) {
    const m = p.model, x = (u - 0.5) * p.width, y = (0.5 - v) * p.height;
    const z = bend(p, u, v, this.time);
    const coord = i => m[i] * x + m[i+4] * y + m[i+8] * z + m[i+12] - this.eye[i];
    const scale = -this.focal / coord(2);
    return {x: this.width / 2 + coord(0) * scale, y: this.height / 2 - coord(1) * scale};
  }

  pick(px, py) {
    if (this.veil.value > 0.8) return null;
    const ray = this.ray(px, py);
    let hit = null, nearest = Infinity;
    for (const p of this.prints) {
      if (this.focused && p !== this.focused) continue;
      if (!p.focus && this.eye[2] - p.z < FIELD.pickDepth) continue;
      if (p.z >= this.eye[2]) continue;
      const m = p.model;
      const local = i => m[i] * (this.eye[0] - m[12]) + m[i+1] * (this.eye[1] - m[13])
        + m[i+2] * (this.eye[2] - m[14]);
      const direction = i => m[i] * ray.x + m[i+1] * ray.y - m[i+2];
      const dx = direction(0), dy = direction(4), dz = direction(8);
      if (Math.abs(dz) < 0.01) continue;
      const x = local(0), y = local(4), z = local(8);
      // Start on the local XY plane, then refine against the bent mesh.
      let t = -z / dz, u, v;
      for (let i = 0; i < 7; i++) {
        u = 0.5 + (x + t * dx) / p.width;
        v = 0.5 - (y + t * dy) / p.height;
        t = (bend(p, u, v, this.time) - z) / dz;
      }
      const fogDistance = t * Math.hypot(ray.x, ray.y, 1) * SPACE.fog;
      if (!this.focused && Math.exp(-(fogDistance ** 2)) < FIELD.pickTransmission) continue;
      if (t > FIELD.near && t < nearest && u >= 0 && u <= 1 && v >= 0 && v <= 1) {
        if (!this.focused && transparentAt(p,u,v)) continue;
        hit = {print: p, u, v};
        nearest = t;
      }
    }
    return hit;
  }
}
