import { FLUID } from './config.js';

// Velocities are in grid cells per second. Derivatives use one cell on either
// side, with reflected normal velocity at the solid walls of the tray.
const neighbors = `
  uniform vec2 cell;
  #define LEFT  (uv - vec2(cell.x, 0))
  #define RIGHT (uv + vec2(cell.x, 0))
  #define BELOW (uv - vec2(0, cell.y))
  #define ABOVE (uv + vec2(0, cell.y))
`;

const splat = `
  uniform sampler2D field;
  uniform vec2 center, aspect, impulse;
  uniform float radius;
  uniform bool concentration;
  void main() {
    vec2 offset = (uv - center) * aspect / radius;
    vec2 value = texture(field, uv).xy + impulse * exp(-dot(offset, offset));
    if (concentration) value.x = clamp(value.x, 0.0, 1.0);
    color = vec4(value, 0, 1);
  }
`;

const curl = neighbors + `
  uniform sampler2D velocity;
  void main() {
    float spin = texture(velocity, RIGHT).y - texture(velocity, LEFT).y
               - texture(velocity, ABOVE).x + texture(velocity, BELOW).x;
    color = vec4(0.5 * spin, 0, 0, 1);
  }
`;

const confine = neighbors + `
  uniform sampler2D velocity, spin;
  uniform float strength, dt;
  void main() {
    vec2 slope = vec2(abs(texture(spin, ABOVE).x) - abs(texture(spin, BELOW).x),
                      abs(texture(spin, LEFT).x) - abs(texture(spin, RIGHT).x));
    vec2 force = slope / max(length(slope), 0.00001) * texture(spin, uv).x;
    color = vec4(texture(velocity, uv).xy + strength * dt * force, 0, 1);
  }
`;

const divergence = neighbors + `
  uniform sampler2D velocity;
  void main() {
    vec2 v = texture(velocity, uv).xy;
    float l = LEFT.x < 0.0 ? -v.x : texture(velocity, LEFT).x;
    float r = RIGHT.x > 1.0 ? -v.x : texture(velocity, RIGHT).x;
    float b = BELOW.y < 0.0 ? -v.y : texture(velocity, BELOW).y;
    float t = ABOVE.y > 1.0 ? -v.y : texture(velocity, ABOVE).y;
    color = vec4(0.5 * (r - l + t - b), 0, 0, 1);
  }
`;

const dampPressure = `
  uniform sampler2D previous;
  uniform float retention;
  void main() { color = vec4(texture(previous, uv).x * retention, 0, 0, 1); }
`;

const jacobi = neighbors + `
  uniform sampler2D previous, divergenceField;
  void main() {
    float sum = texture(previous, LEFT).x + texture(previous, RIGHT).x
              + texture(previous, BELOW).x + texture(previous, ABOVE).x;
    color = vec4((sum - texture(divergenceField, uv).x) * 0.25, 0, 0, 1);
  }
`;

const project = neighbors + `
  uniform sampler2D pressure, velocity;
  void main() {
    vec2 gradient = 0.5 * vec2(texture(pressure, RIGHT).x - texture(pressure, LEFT).x,
                               texture(pressure, ABOVE).x - texture(pressure, BELOW).x);
    vec2 v = texture(velocity, uv).xy - gradient;
    if (LEFT.x < 0.0 || RIGHT.x > 1.0) v.x = 0.0;
    if (BELOW.y < 0.0 || ABOVE.y > 1.0) v.y = 0.0;
    color = vec4(v, 0, 1);
  }
`;

const advect = `
  uniform sampler2D velocity, source;
  uniform vec2 cell;
  uniform float dt, retention;
  void main() {
    vec2 origin = uv - dt * cell * texture(velocity, uv).xy;
    color = vec4(texture(source, origin).xy * retention, 0, 1);
  }
`;

const debug = `
  uniform sampler2D dye;
  void main() { color = vec4(texture(dye, uv).x, 0, 0, 1); }
`;

function gridSize(width, height, scale) {
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

export class Fluid {
  constructor(gpu, width, height) {
    this.gpu = gpu;
    this.fields = [];
    this.passes = {};
    const sources = { splat, curl, confine, divergence, dampPressure, jacobi, project, advect, debug };
    for (const [name, source] of Object.entries(sources)) this.passes[name] = gpu.program(source);
    this.resize(width, height);
  }

  resize(width, height) {
    const shortSide = Math.max(1, Math.min(width, height));
    const longSide = Math.max(1, width, height);
    const simScale = Math.min(FLUID.velocityShortSide / shortSide, this.gpu.maxTextureSize / longSide);
    const [w, h] = gridSize(width, height, simScale);
    const [dw, dh] = gridSize(width, height, FLUID.dyeLongSide / longSide);
    this.aspect = [width / shortSide, height / shortSide];
    if (this.velocity && this.velocity.read.width === w && this.velocity.read.height === h &&
        this.dye.read.width === dw && this.dye.read.height === dh) return;
    this.dispose();
    try {
      this.fields.push(this.velocity = this.gpu.pair(w, h));
      this.fields.push(this.pressure = this.gpu.pair(w, h));
      this.fields.push(this.spin = this.gpu.target(w, h));
      this.fields.push(this.divergence = this.gpu.target(w, h));
      this.fields.push(this.dye = this.gpu.pair(dw, dh));
    } catch (error) {
      this.dispose();
      throw error;
    }
    this.cell = [1 / w, 1 / h];
    this.poured = 0;
  }

  clear() {
    for (const target of [this.velocity.read, this.velocity.write, this.pressure.read,
                          this.pressure.write, this.dye.read, this.dye.write,
                          this.spin, this.divergence]) this.gpu.clear(target);
    this.poured = 0;
  }

  addSplat(center, impulse, amount, radius) {
    const pass = this.passes.splat;
    const shared = { center, aspect: this.aspect, radius };
    this.gpu.draw(pass, this.velocity.write, {
      ...shared, field: this.velocity.read.texture, impulse, concentration: false
    });
    this.velocity.swap();
    this.gpu.draw(pass, this.dye.write, {
      ...shared, field: this.dye.read.texture, impulse: [amount, 0], concentration: true
    });
    this.dye.swap();
  }

  splat(x, y, dx, dy, elapsed = FLUID.defaultInputInterval) {
    const delta = [dx * this.aspect[0], dy * this.aspect[1]];
    const speed = Math.hypot(...delta) / Math.max(elapsed, Number.EPSILON);
    const amount = Math.min(1, FLUID.baseDye + FLUID.speedToDye * speed);
    this.addSplat([x, y], delta.map(v => v * FLUID.splatForce), amount, FLUID.splatRadius);
  }

  // A broader opening pour wets a visible patch of the paper. It runs on the
  // same velocity, concentration and development fields as direct manipulation.
  beginPour() { this.poured = 0; }

  openingPour(elapsed) {
    const count = FLUID.pourCount;
    const point = i => {
      const t = i / (count - 1);
      return [
        FLUID.pourStart[0] + (FLUID.pourEnd[0] - FLUID.pourStart[0]) * t +
          Math.sin(t * 2 * Math.PI) * FLUID.pourBend / this.aspect[0],
        FLUID.pourStart[1] + (FLUID.pourEnd[1] - FLUID.pourStart[1]) * t
      ];
    };
    const due = Math.min(count, 1 + Math.floor(elapsed * (count - 1) / FLUID.pourDuration));
    while (this.poured < due) {
      const current = point(this.poured);
      const previous = point(Math.max(0, this.poured - 1));
      const impulse = current.map((v, i) => (v - previous[i]) * this.aspect[i] *
                                            FLUID.splatForce * FLUID.pourForceScale);
      this.addSplat(current, impulse, 1, FLUID.pourRadius);
      this.poured++;
    }
  }

  step(dt) {
    const { gpu, passes, velocity, pressure, dye, cell } = this;
    gpu.draw(passes.curl, this.spin, { cell, velocity: velocity.read.texture });
    gpu.draw(passes.confine, velocity.write, {
      cell, velocity: velocity.read.texture, spin: this.spin.texture,
      strength: FLUID.vorticity, dt
    });
    velocity.swap();
    gpu.draw(passes.divergence, this.divergence, { cell, velocity: velocity.read.texture });
    gpu.draw(passes.dampPressure, pressure.write, {
      previous: pressure.read.texture, retention: FLUID.pressureRetention
    });
    pressure.swap();
    for (let i = 0; i < FLUID.pressureIterations; i++) {
      gpu.draw(passes.jacobi, pressure.write, {
        cell, previous: pressure.read.texture, divergenceField: this.divergence.texture
      });
      pressure.swap();
    }
    gpu.draw(passes.project, velocity.write, {
      cell, pressure: pressure.read.texture, velocity: velocity.read.texture
    });
    velocity.swap();
    this.advect(velocity, dt, FLUID.velocityDissipation);
    this.advect(dye, dt, FLUID.dyeDissipation);
  }

  advect(field, dt, dissipation) {
    this.gpu.draw(this.passes.advect, field.write, {
      cell: this.cell, velocity: this.velocity.read.texture, source: field.read.texture,
      dt, retention: Math.exp(-dissipation * dt)
    });
    field.swap();
  }

  debugDraw() {
    this.gpu.draw(this.passes.debug, null, { dye: this.dye.read.texture });
  }

  dispose() {
    for (const field of this.fields) field.dispose();
    this.fields = [];
    this.velocity = null;
  }
}
