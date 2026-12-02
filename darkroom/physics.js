import { PHYSICS, PRINT } from './config.js';
import { paperAspect } from './print.js';

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const ease = t => t * t * (3 - 2 * t);

// Keep a repeatable scatter across reloads while giving each print its own drift phase.
function randomSource(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

// Invert the clockwise rotation. Clamping UV gives the nearest point on the print.
function contact(print, x, y) {
  const dx = x - print.x;
  const dy = y - print.y;
  const c = Math.cos(print.angle);
  const s = Math.sin(print.angle);
  const u = (dx * c + dy * s) / print.width + 0.5;
  const v = (dy * c - dx * s) / print.height + 0.5;
  const origin = [clamp(u), clamp(v)];
  const distance = Math.hypot((u - origin[0]) * print.width, (v - origin[1]) * print.height);
  return {origin, distance};
}

// Distance from a print's center to its edge along the given unit vector.
function reach(p, x, y) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  return 0.5 / Math.max(Math.abs(x * c + y * s) / p.width, Math.abs(y * c - x * s) / p.height);
}

export class Tray {
  constructor(frames, width = PHYSICS.width, height = PHYSICS.height) {
    this.width = width;
    this.height = height;
    this.radius = Math.min(width, height) * PRINT.poolRadius;
    const random = randomSource(PHYSICS.seed);
    this.prints = frames.map(frame => ({
      ...frame, dev: 0, solar: 0, origin: [0.5, 0.5], x: 0, y: 0, vx: 0, vy: 0,
      angle: (2 * random() - 1) * PHYSICS.maxAngle, spin: 0, phase: 2 * Math.PI * random()
    }));
    this.layers = [...this.prints];
    this.orderDepths();
    this.held = null;
    this.time = 0;
    this.size();
    this.scatter(random);
    this.relax();
    this.wave = null;
  }

  size() {
    let area = 0;
    this.prints.forEach((p, i) => {
      const size = PHYSICS.sizes[i % PHYSICS.sizes.length];
      const aspect = paperAspect(p.aspect);
      p.width = size * Math.min(aspect, 1);
      p.height = size * Math.min(1 / aspect, 1);
      area += p.width * p.height;
    });
    const side = Math.sqrt(PHYSICS.coverage * this.width * this.height / area);
    for (const p of this.prints) {
      p.width *= side;
      p.height *= side;
      p.bound = Math.hypot(p.width, p.height) / 2;
    }
  }

  scatter(random) {
    const piles = PHYSICS.pileCenters;
    this.prints.forEach((p, i) => {
      const [x, y] = piles[i % piles.length];
      // Box-Muller sampling gives an isotropic Gaussian offset in tray space.
      const r = PHYSICS.pileDeviation * Math.sqrt(-2 * Math.log(1 - random()));
      const angle = 2 * Math.PI * random();
      p.x = x * PHYSICS.width + r * Math.cos(angle);
      p.y = y * PHYSICS.height + r * Math.sin(angle);
      if (this.height > this.width) [p.x, p.y] = [p.y, p.x];
      this.walls(p, 1);
    });
  }

  // Portrait views transpose the same tray. Keep the print orientation and area.
  resize(width, height) {
    if (this.width === width && this.height === height) return;
    this.release();
    this.width = width;
    this.height = height;
    this.radius = Math.min(width, height) * PRINT.poolRadius;
    for (const p of this.prints) {
      [p.x, p.y] = [p.y, p.x];
      [p.vx, p.vy] = [p.vy, p.vx];
    }
    this.relax();
  }

  walls(p, strength) {
    const c = Math.abs(Math.cos(p.angle)), s = Math.abs(Math.sin(p.angle));
    const x = (p.width * c + p.height * s) / 2 + PHYSICS.edgePadding;
    const y = (p.height * c + p.width * s) / 2 + PHYSICS.edgePadding;
    const edge = PHYSICS.wallCushion;
    p.x += strength * (clamp(p.x, x + edge, this.width - x - edge) - p.x);
    p.y += strength * (clamp(p.y, y + edge, this.height - y - edge) - p.y);
    p.x = clamp(p.x, x, this.width - x);
    p.y = clamp(p.y, y, this.height - y);
  }

  separate(strength) {
    for (let i = 0; i < this.prints.length; i++) {
      const a = this.prints[i];
      for (let j = 0; j < i; j++) {
        const b = this.prints[j];
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap >= a.bound + b.bound) continue;
        const x = gap ? (a.x - b.x) / gap : 1;
        const y = gap ? (a.y - b.y) / gap : 0;
        const r = reach(a, x, y), s = reach(b, x, y);
        // Edges can overlap. Keep both centers clear regardless of draw order.
        const target = Math.max(r, s) + PHYSICS.centerClearance * Math.min(r, s);
        if (gap >= target) continue;
        const shift = (target - gap) * strength / 2;
        const dx = x * shift, dy = y * shift;
        if (a !== this.held) { a.x += dx; a.y += dy; }
        if (b !== this.held) { b.x -= dx; b.y -= dy; }
      }
    }
  }

  relax() {
    for (let i = 0; i < PHYSICS.relaxationSteps; i++) {
      this.separate(1);
      this.prints.forEach(p => this.walls(p, 1));
    }
  }

  hit(x, y) {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const p = this.layers[i];
      if (contact(p, x, y).distance === 0) return p;
    }
    return null;
  }

  raise(print) {
    this.layers.splice(this.layers.indexOf(print), 1);
    this.layers.push(print);
    this.orderDepths();
  }

  orderDepths() {
    const last = this.layers.length - 1;
    this.layers.forEach((p, i) => {
      p.depth = PHYSICS.minDepth + (1 - PHYSICS.minDepth) * (last - i) / Math.max(1, last);
    });
  }

  grab(print, x, y) {
    this.held = print;
    this.offsetX = print.x - x;
    this.offsetY = print.y - y;
    print.vx = print.vy = print.spin = 0;
    this.raise(print);
  }

  drag(x, y) {
    const p = this.held;
    if (!p) return;
    p.x = x + this.offsetX;
    p.y = y + this.offsetY;
    this.walls(p, 0);
  }

  release() { this.held = null; }

  stir(x, y, dx, dy) {
    const maxSpeed = Math.min(this.width, this.height) * PHYSICS.maxSpeed;
    for (const p of this.prints) {
      if (p === this.held) continue;
      const rx = x - p.x, ry = y - p.y;
      const influence = ease(clamp(1 - Math.hypot(rx, ry) / this.radius));
      p.vx = clamp(p.vx + dx * influence * PHYSICS.impulse, -maxSpeed, maxSpeed);
      p.vy = clamp(p.vy + dy * influence * PHYSICS.impulse, -maxSpeed, maxSpeed);
      p.spin += (rx * dy - ry * dx) * PHYSICS.torque * influence / this.radius ** 2;
    }
  }

  step(dt, pool = null) {
    this.time += dt;
    const damping = Math.exp(-PHYSICS.dragDamping * dt);
    const angular = Math.exp(-PHYSICS.angularDamping * dt);
    const speed = Math.min(this.width, this.height) * PHYSICS.driftSpeed;
    for (const p of this.prints) {
      if (p === this.held) continue;
      const phase = this.time * PHYSICS.driftRate + p.phase;
      p.vx *= damping;
      p.vy *= damping;
      p.spin *= angular;
      p.x += dt * (p.vx + speed * Math.cos(phase));
      p.y += dt * (p.vy + speed * Math.sin(phase));
      p.angle = clamp(p.angle + dt * (p.spin + PHYSICS.idleSpin * Math.sin(phase)),
        -PHYSICS.maxAngle, PHYSICS.maxAngle);
    }
    this.separate(1 - Math.exp(-PHYSICS.separationRate * dt));
    const wallStrength = 1 - Math.exp(-PHYSICS.wallRate * dt);
    for (const p of this.prints) {
      if (p !== this.held) this.walls(p, wallStrength);
      if (!pool || p.dev === 1) continue;
      const {origin, distance} = contact(p, pool.x, pool.y);
      if (distance >= this.radius) continue;
      if (!p.dev) p.origin = origin;
      p.dev = Math.min(1, p.dev + dt * PRINT.developmentRate * ease(1 - distance / this.radius));
    }
  }

  // Select the nearest half of the prints to the diagonal, independent of screen aspect.
  planWave() {
    const x = PHYSICS.introStart[0] * this.width, y = PHYSICS.introStart[1] * this.height;
    const dx = PHYSICS.introEnd[0] * this.width - x, dy = PHYSICS.introEnd[1] * this.height - y;
    const wave = this.prints.map(p => {
      const t = clamp(((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy));
      const px = x + dx * t, py = y + dy * t;
      return {p, t, distance: Math.hypot(px - p.x, py - p.y), origin: contact(p, px, py).origin};
    });
    wave.sort((a, b) => a.distance - b.distance);
    const band = wave.slice(0, Math.ceil(this.prints.length * PHYSICS.introShare));
    const distanceToEnd = ({p}) => Math.hypot(p.x - x - dx, p.y - y - dy);
    this.restingPrint = band.reduce((a, b) => distanceToEnd(a) < distanceToEnd(b) ? a : b).p;
    return band;
  }

  intro(elapsed) {
    if (!this.wave || elapsed === 0) this.wave = this.planWave();
    const progress = clamp(elapsed / PHYSICS.introDuration);
    const travel = PHYSICS.introTravel;
    const edge = this.wave[this.wave.length - 1]?.distance || 1;
    for (const {p, t, distance, origin} of this.wave) {
      const dose = clamp((progress - t * travel) / (1 - travel));
      const peak = 1 - (1 - PHYSICS.introEdgeDev) * (distance / edge) ** 2;
      if (dose && !p.dev) p.origin = origin;
      p.dev = Math.max(p.dev, ease(dose) * peak);
    }
    const t = Math.min(1, progress / travel);
    const settle = ease(clamp((progress - travel) / (1 - travel)));
    const [startX, startY] = PHYSICS.introStart;
    const x = this.width * (startX + (PHYSICS.introEnd[0] - startX) * t);
    const y = this.height * (startY + (PHYSICS.introEnd[1] - startY) * t);
    return {
      x: x + (this.restingPrint.x - x) * settle,
      y: y + (this.restingPrint.y - y) * settle
    };
  }

  flash() {
    for (const p of this.prints) p.solar = Math.min(1, p.solar + (1 - p.dev));
  }

  reset() {
    this.wave = null;
    for (const p of this.prints) {
      p.dev = p.solar = 0;
      p.origin = [0.5, 0.5];
    }
  }
}
