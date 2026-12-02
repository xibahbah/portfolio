import { paperAspect } from './print.js';
import { SPACE } from './config.js';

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

  to(target, rate, dt, snap) {
    const decay = Math.exp(-rate * dt);
    const offset = this.value - target;
    const k = (this.speed + rate * offset) * dt;
    this.speed = (this.speed - rate * k) * decay;
    this.value = target + (offset + k) * decay;
    if (snap || (Math.abs(this.value - target) < 0.0006 && Math.abs(this.speed) < 0.006)) {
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

// The two sine terms are separable. Interpolating each across its mesh
// interval reproduces the triangular surface, including near a bent edge.
function wave(uv, cells, frequency, phase) {
  const q = uv * cells, i = Math.floor(q), step = frequency / cells;
  return mix(Math.sin(i * step + phase), Math.sin((i + 1) * step + phase), q - i);
}

function bend(p, u, v, time) {
  return p.sway * (0.025 * wave(v, 20, 2.2, time * 0.6 + p.phase)
    + 0.012 * wave(u, 16, 3.1, time * 0.45 + p.phase2));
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
    this.eye[0] = x.to(p ? p.x : FIELD.parallax * px, this.rate, dt, snap);
    this.eye[1] = y.to(p ? p.y + bow : FIELD.parallax * py, this.rate, dt, snap);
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
    const free = 1 - p.focus;
    dx = p.pushX.to(dx, 5, dt, reduced) * free;
    dy = p.pushY.to(dy, 5, dt, reduced) * free;
    const bob = reduced ? 0 : Math.sin(this.time * 0.39 + p.phase);
    const tilt = reduced ? 0 : rad * 2 * Math.sin(this.time * 0.31 + p.phase2);
    const ratio = paperAspect(p.aspect);
    const fit = Math.min(this.height * 0.78, this.width * 0.92 / ratio) * FIELD.approach / this.focal;
    p.height = mix(FIELD.height, fit, p.focus);
    p.width = p.height * ratio;
    p.sway = reduced ? 0 : mix(1, 0.2 * (1 - light), p.focus);
    pose(p.model, p.x + dx, p.y + dy + 0.05 * bob * free, p.z,
      p.pitch * free - dy, (p.yaw + tilt) * free + dx, (p.roll + tilt) * free + dx * 0.5);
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
      for (let i = 0; i < 5; i++) {
        u = 0.5 + (x + t * dx) / p.width;
        v = 0.5 - (y + t * dy) / p.height;
        t = (bend(p, u, v, this.time) - z) / dz;
      }
      const fogDistance = t * Math.hypot(ray.x, ray.y, 1) * SPACE.fog;
      if (!this.focused && Math.exp(-(fogDistance ** 2)) < FIELD.pickTransmission) continue;
      if (t > FIELD.near && t < nearest && u >= 0 && u <= 1 && v >= 0 && v <= 1) {
        hit = {print: p, u, v};
        nearest = t;
      }
    }
    return hit;
  }
}
