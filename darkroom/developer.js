import { PRINT } from './config.js';

export const DEVELOPER = {
  pixels: 512,
  capacity: 12,
  radius: 0.07,
  spread: 0.06,
  accelerateAt: 0.6,
  acceleration: 4,
  finishAt: 0.95,
  sampleInterval: 0.10
};

// Shared by the visible print and the exposure meter. All UVs begin at top left.
export const EXPOSURE = `
  float printHash(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * 0.1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float printNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(vec2(0), vec2(1), fract(p));
    return mix(mix(printHash(i), printHash(i + vec2(1, 0)), f.x),
               mix(printHash(i + vec2(0, 1)), printHash(i + vec2(1)), f.x), f.y);
  }
  float printTone(vec3 rgb, float solar) {
    float l = dot(rgb, vec3(${PRINT.luminance}));
    float tone = mix(l, 4.0 * l * (1.0 - l) * float(${PRINT.solarCurve}), solar);
    float edge = (l - float(${PRINT.mackieCenter})) / float(${PRINT.mackieWidth});
    return clamp(tone + solar * exp(-edge * edge) * float(${PRINT.mackieStrength}), 0.0, 1.0);
  }
  float exposure(float tone, float dev, vec2 paperUV) {
    if (dev <= 0.0) return 0.0;
    if (dev >= 1.0) return 1.0;
    float t0 = tone * float(${PRINT.thresholdRange})
      + (printNoise(paperUV * float(${PRINT.noiseFrequency})) - 0.5) * float(${PRINT.noiseAmplitude});
    return smoothstep(0.0, float(${PRINT.toneWidth}), dev - t0);
  }
`;

// Distance to a segment gives one continuous stroke even with sparse events.
const brush = `
  uniform vec4 uStroke;
  uniform float uAspect, uStrength;
  void main() {
    vec2 scale = vec2(1, 1.0 / uAspect);
    vec2 a = (uv - uStroke.xy) * scale;
    vec2 b = (uStroke.zw - uStroke.xy) * scale;
    float t = clamp(dot(a, b) / max(dot(b, b), 1e-10), 0.0, 1.0);
    vec2 d = (a - t*b) / float(${DEVELOPER.radius});
    color = vec4(uStrength * exp(-2.0 * dot(d, d)), 0, 0, 0);
  }
`;

// R is wetness, G development, B solarization, A the fraction of image revealed.
const chemistry = `
  ${EXPOSURE}
  uniform highp sampler2D uState, uPhoto;
  uniform float uAspect, uDt, uSpeed, uTime;
  uniform bool uFlash;

  // Curl of a moving stream function. Both directions use units of paper width.
  vec2 curl(vec2 p) {
    return vec2(sin(p.x) * cos(p.y), -cos(p.x) * sin(p.y));
  }
  float spread(float m) {
    vec2 units = vec2(1, uAspect);
    float travel = uDt * uSpeed;
    vec2 d = units * max(travel, 1.0 / float(${DEVELOPER.pixels}));
    float l = texture(uState, uv - vec2(d.x, 0)).r;
    float r = texture(uState, uv + vec2(d.x, 0)).r;
    float t = texture(uState, uv - vec2(0, d.y)).r;
    float b = texture(uState, uv + vec2(0, d.y)).r;
    vec2 gradient = vec2(r - l, b - t);
    vec2 p = uv / units;
    vec2 flow = 0.28 * curl(p * 17.0 + vec2(uTime, 0)) +
                0.15 * curl(p * 39.0 - vec2(0, uTime));
    vec2 inward = gradient / max(length(gradient), 1e-6);
    float advected = texture(uState, uv + (inward + flow) * travel * units).r;
    float blur = 0.25 * (l+r+t+b) - m;
    return clamp(max(m, advected + blur * min(0.2, 6.0 * uDt)), 0.0, 1.0);
  }
  void main() {
    vec3 s = texture(uState, uv).rgb;
    if (uDt > 0.0) {
      s.r = spread(s.r);
      s.g = min(1.0, s.g + s.r * uDt * float(${PRINT.developmentRate}));
    }
    if (uFlash) {
      s.b = min(1.0, s.b + (1.0 - s.g) * 0.8);
      s.g = min(1.0, s.g + 0.15);
    }
    vec2 border = float(${PRINT.border}) * min(1.0, uAspect) / vec2(uAspect, 1);
    vec2 photoUV = (uv - border) / (1.0 - 2.0 * border);
    float tone = printTone(texture(uPhoto, photoUV).rgb, s.b);
    color = vec4(s, exposure(tone, s.g, uv));
  }
`;

// Each bilinear fetch averages four adjacent values. Three passes reduce
// 512×512 to 64×64, 8×8 and finally one pixel without sampling bias.
const reduce = `
  uniform highp sampler2D uState;
  void main() {
    vec2 texel = 1.0 / vec2(textureSize(uState, 0));
    vec4 sum = vec4(0);
    for (int y = -3; y <= 3; y += 2)
      for (int x = -3; x <= 3; x += 2)
        sum += texture(uState, uv + texel * vec2(x, y));
    color = sum * 0.0625;
  }
`;

export class Developer {
  constructor(gpu, prints) {
    this.gpu = gpu;
    this.prints = prints;
    this.cache = new Map();
    this.active = null;
    this.brush = gpu.program(brush);
    this.chemistry = gpu.program(chemistry);
    this.reduce = gpu.program(reduce);
    this.scratch = gpu.target(DEVELOPER.pixels, DEVELOPER.pixels);
    this.levels = [64, 8, 1].map(n => gpu.target(n, n));

    const gl = gpu.gl;
    this.pending = null;
    this.means = new Float32Array(4);
    this.buffer = gl.createBuffer();
    if (!this.buffer) throw new Error('Could not allocate the exposure meter.');
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.means.byteLength, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  select(print, texture) {
    let state = this.cache.get(print);
    if (state) this.cache.delete(print);
    else if (print && !print.finished) {
      if (this.cache.size === DEVELOPER.capacity) {
        const oldest = this.cache.keys().next().value;
        if (!oldest.finished) oldest.dev = oldest.solar = 0;
        this.cache.get(oldest).target.dispose();
        this.cache.delete(oldest);
      }
      const target = this.gpu.target(DEVELOPER.pixels, DEVELOPER.pixels);
      state = {print, texture, target, wet: false, mask: 0, due: Infinity};
      if (print.dev || print.solar) {
        const gl = this.gpu.gl;
        gl.clearBufferfv(gl.COLOR, 0, [0, print.dev, print.solar, 0]);
        this.update(state, 0, 0);
        state.due = 0;
      }
    }
    if (state) this.cache.set(print, state);
    this.active = state || null;
  }

  texture(print) {
    return this.cache.get(print)?.target.texture || null;
  }

  paint(u, v, speed, prevU = u, prevV = v) {
    const state = this.active;
    if (!state || state.print.finished) return;
    const gl = this.gpu.gl;
    // MAX leaves the other channels untouched, with no dependence on event rate.
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    this.gpu.draw(this.brush, state.target, {
      uStroke: [prevU, prevV, u, v], uAspect: state.print.width / state.print.height,
      uStrength: speed > 0 ? 1 - 0.25 * Math.exp(-speed) : 1
    });
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    if (!state.wet) state.due = 0;
    state.wet = true;
  }

  update(state, dt, time, flash = false) {
    const speed = state.mask > DEVELOPER.accelerateAt ? DEVELOPER.acceleration : 1;
    this.gpu.draw(this.chemistry, this.scratch, {
      uState: state.target.texture, uPhoto: state.texture, uDt: dt, uTime: time,
      uSpeed: DEVELOPER.spread * speed, uFlash: flash,
      uAspect: state.print.width / state.print.height
    });
    const previous = state.target;
    state.target = this.scratch;
    this.scratch = previous;
  }

  flash() {
    if (this.pending) this.gpu.gl.deleteSync(this.pending.sync);
    this.pending = null;
    for (const print of this.prints) {
      if (print.finished) continue;
      const state = this.cache.get(print);
      if (state) {
        this.update(state, 0, 0, true);
        state.due = 0;
      }
      print.solar = Math.min(1, print.solar + (1 - print.dev) * 0.8);
      print.dev = Math.min(1, print.dev + 0.15);
      if (!state && print.dev === 1) print.finished = true;
    }
  }

  step(dt, time) {
    this.poll();
    const state = this.active;
    if (!state || state.print.finished) return;
    if (state.wet && dt > 0) this.update(state, dt, time);
    if (!this.pending && time >= state.due) {
      this.sample(state);
      state.due = state.wet ? time + DEVELOPER.sampleInterval : Infinity;
    }
  }

  sample(state) {
    let input = state.target;
    for (const level of this.levels) {
      this.gpu.draw(this.reduce, level, {uState: input.texture});
      input = level;
    }
    const gl = this.gpu.gl;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending = {state, sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)};
  }

  poll() {
    if (!this.pending) return;
    const {state, sync} = this.pending;
    const gl = this.gpu.gl;
    if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(sync);
    this.pending = null;
    const {print} = state;
    if (this.cache.get(print) !== state) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.means);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const [mask, dev, solar, progress] = this.means;
    state.mask = mask;
    print.solar = solar;
    print.finished = progress > DEVELOPER.finishAt;
    print.dev = print.finished ? 1 : dev;
  }

  dispose() {
    const gl = this.gpu.gl;
    if (this.pending) gl.deleteSync(this.pending.sync);
    gl.deleteBuffer(this.buffer);
    for (const state of this.cache.values()) state.target.dispose();
    this.cache.clear();
    this.scratch.dispose();
    this.levels.forEach(target => target.dispose());
  }
}
