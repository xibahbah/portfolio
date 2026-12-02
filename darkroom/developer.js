// Time in seconds, distances in fractions of the panel's shorter side.
export const DEVELOPER = Object.freeze({
  pixels: 512, idle: 0.60, travel: 0.90,
  lagMin: 0.32, lagMax: 0.50, develop: 0.23, feather: 0.070,
  radius: 0.065, inertia: 0.14
});

// Make a fixed flow map for each opening. Using fabric UVs lets the front
// stay attached to the cloth while it bends or the camera moves.
const material = `
  uniform vec2 uScale;
  uniform float uSeed;
  float hash(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * 0.1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(vec2(0), vec2(1), fract(p));
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0, gain = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += gain * noise(p);
      p = mat2(1.76, 1.11, -1.11, 1.76)*p + vec2(9.2, 6.5);
      gain *= 0.5;
    }
    return sum / 0.9375;
  }
  void main() {
    vec2 p = 3.3 * uv * uScale + uSeed * vec2(1.73, 3.28);
    vec2 displacement = vec2(fbm(p), fbm(p + vec2(21.5, 8.2)));
    color = vec4(displacement, fbm(p * 0.73 + 2.8 * displacement), fbm(p * 1.81 - 0.24));
  }
`;

// Deposit a travel-time field for a full brush segment. MAX blending of
// (4 - arrival time) keeps the earliest contact from any drop or stroke.
// Advected fluid travels farther along the direction of the last impulse.
const stamp = `
  uniform highp sampler2D uMaterial;
  uniform vec4 uStroke;
  uniform vec2 uScale, uFlow;
  uniform float uStart, uDistance, uStrength;
  void main() {
    vec4 fabric = texture(uMaterial, uv);
    vec2 p = (uv - uStroke.xy) * uScale;
    vec2 span = (uStroke.zw - uStroke.xy) * uScale;
    float t = clamp(dot(p, span) / max(dot(span, span), 1e-8), 0.0, 1.0);
    vec2 d = p - span * t;
    // Noise distorts the expanding contour, but cannot move its source.
    d += 0.25 * (fabric.rg - 0.5) * smoothstep(0.0, 0.44, length(d));
    float distanceToStroke = length(d);
    float advect = dot(d, uFlow) / max(distanceToStroke, 1e-6);
    distanceToStroke *= (0.94 + 0.15 * fabric.b) * (1.0 - 0.22 * advect);
    float radius = ${DEVELOPER.radius} * (0.70 + 0.55 * uStrength);
    float q = clamp((distanceToStroke - radius) / uDistance, 0.0, 1.0);
    // The front starts gently, then gains speed as liquid wicks outward.
    float travel = ${DEVELOPER.travel} * mix(q, sqrt(q), 0.22);
    color = vec4(4.0 - (uStart + travel), 0, 0, 1);
  }
`;

const resolve = `
  uniform highp sampler2D uArrival, uMaterial;
  uniform float uAge;
  void main() {
    float contact = 4.0 - texture(uArrival, uv).r;
    vec4 fabric = texture(uMaterial, uv);
    float localAge = uAge - contact;
    float wet = smoothstep(0.0, ${DEVELOPER.feather} * (0.55 + fabric.a), localAge);
    float delay = mix(${DEVELOPER.lagMin}, ${DEVELOPER.lagMax}, fabric.b);
    float chroma = smoothstep(delay, delay + ${DEVELOPER.develop}, localAge);
    color = vec4(wet, chroma, 0, 1);
  }
`;

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export class Developer {
  constructor(gpu) {
    this.gpu = gpu;
    this.grid = gpu.target(256, 256);
    this.arrival = gpu.target(DEVELOPER.pixels, DEVELOPER.pixels);
    this.output = gpu.target(DEVELOPER.pixels, DEVELOPER.pixels);
    this.makeMaterial = gpu.program(material);
    this.stamp = gpu.program(stamp);
    this.resolve = gpu.program(resolve);
    this.select(null);
  }

  select(print) {
    this.active = print;
    this.completed = false;
    this.clock = 0;
    this.start = null;
    this.tail = null;
    if (!print) return;
    const aspect = print.aspect;
    this.scale = [Math.max(1, aspect), Math.max(1, 1 / aspect)];
    this.gpu.clear(this.arrival);
    this.gpu.clear(this.output);
    this.gpu.draw(this.makeMaterial, this.grid, {uScale: this.scale, uSeed: print.index || 0});
  }

  texture(print) {
    return print && print === this.active ? this.output.texture : null;
  }

  deposit(u, v, prevU, prevV, flow, strength, when) {
    if (this.start === null) {
      this.start = when;
      // Size the first wave to reach the farthest corner, including in
      // a panorama. Later strokes can reduce local contact times.
      this.distance = Math.hypot(Math.max(prevU, 1-prevU) * this.scale[0],
                                 Math.max(prevV, 1-prevV) * this.scale[1]);
    }
    const gl = this.gpu.gl;
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    this.gpu.draw(this.stamp, this.arrival, {
      uMaterial: this.grid.texture, uScale: this.scale, uStroke: [prevU, prevV, u, v],
      uFlow: flow, uStrength: strength, uDistance: this.distance, uStart: when - this.start
    });
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }

  paint(u, v, speed = 0, prevU = u, prevV = v) {
    if (!this.active || this.completed) return;
    const [sx, sy] = this.scale;
    const dx = u - prevU, dy = v - prevV;
    const d = Math.hypot(dx * sx, dy * sy);
    if (d < 1e-6) {
      this.tail = null;
      this.deposit(u, v, u, v, [0, 0], 1, this.clock);
      return;
    }

    const speedWorld = Math.max(0.01, speed * sx);
    const kick = 1 - Math.exp(-1.12 * speedWorld);
    const follow = 1 - Math.exp(-d / (speedWorld * 0.035));
    const old = this.tail || {vx: 0, vy: 0};
    const vx = old.vx + (dx * sx / d * kick - old.vx) * follow;
    const vy = old.vy + (dy * sy / d * kick - old.vy) * follow;
    this.tail = {u, v, vx, vy};
    this.deposit(u, v, prevU, prevV, [vx, vy], kick, this.clock);
  }

  step(dt, _time, arrived) {
    if (!this.active || this.completed || !arrived) return;
    this.clock += Math.max(dt, 0);
    if (this.start === null) {
      if (this.clock < DEVELOPER.idle) return;
      this.deposit(0.5, 0.5, 0.5, 0.5, [0, 0], 1, DEVELOPER.idle);
    }

    if (this.tail) {
      const {u, v, vx, vy} = this.tail;
      const decay = Math.exp(-dt / DEVELOPER.inertia);
      const travel = DEVELOPER.inertia * (1 - decay);
      const x = clamp(u + vx * travel / this.scale[0]);
      const y = clamp(v + vy * travel / this.scale[1]);
      if (Math.hypot(vx, vy)*decay > 0.08 && (x !== u || y !== v)) {
        this.deposit(x, y, u, v, [vx, vy], 0.5, this.clock);
        this.tail = {u: x, v: y, vx: vx*decay, vy: vy*decay};
      } else this.tail = null;
    }

    const age = this.clock - this.start;
    this.gpu.draw(this.resolve, this.output, {
      uArrival: this.arrival.texture, uMaterial: this.grid.texture, uAge: age
    });
    // Include half-float quantization in the bound before handing over to the DOM.
    this.completed = age >= DEVELOPER.travel + DEVELOPER.lagMax + DEVELOPER.develop + 0.004;
  }

  dispose() {
    this.grid.dispose();
    this.arrival.dispose();
    this.output.dispose();
  }
}
