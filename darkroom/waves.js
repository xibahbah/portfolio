import { WATER } from './config.js';

// Periodic, band-limited height noise. Store analytic derivatives and curvature
// so the unforced waves also bend the reflection and concentrate light.
function noiseTile(size) {
  const data = new Float32Array(size * size * 4);
  const modes = [[1,3], [2,-5], [-4,3], [4,6], [1,8], [-3,6], [6,1], [2,-9], [-5,7]];
  modes.forEach(([x,y], k) => {
    const f = Math.hypot(x, y), a = WATER.roughness * 2 / Math.sqrt(modes.length);
    for (let j = 0, i = 0; j < size; j++) {
      for (let l = 0; l < size; l++, i += 4) {
        const p = (x*l + y*j) * 2*Math.PI / size + k*k;
        const slope = a * Math.cos(p) / f;
        data[i] += x * slope;
        data[i+1] += y * slope;
        data[i+2] -= a * Math.sin(p) * f * 2*Math.PI;
      }
    }
  });
  return data;
}

function texture(gl, w, h, repeating, data) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
  }
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, key, repeating ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, repeating ? gl.RGBA16F : gl.R16F, w, h, 0,
    repeating ? gl.RGBA : gl.RED, gl.FLOAT, data);
  return t;
}

const tileSize = 128;
const octaves = [
  { frequency: 0.88, weight: 1, vx: 0.021, vy: 0.041 },
  { frequency: 1.92, weight: 0.48, vx: -0.042, vy: -0.037 }
];
const derivatives = `
uniform highp sampler2D uHeight, uNoise;
uniform vec2 uSize;
uniform float uTime;
void main() {
  vec2 p = uv * uSize;
  float h = texture(uHeight, uv).r;
  float l = textureOffset(uHeight, uv, ivec2(-1, 0)).r;
  float r = textureOffset(uHeight, uv, ivec2( 1, 0)).r;
  float t = textureOffset(uHeight, uv, ivec2(0, -1)).r;
  float b = textureOffset(uHeight, uv, ivec2(0,  1)).r;
  float density = float(textureSize(uHeight, 0).x) / uSize.x;
  // Height is stored in grid units to preserve small gradients in R16F.
  vec3 d = vec3((r-l)*0.5, (b-t)*0.5, (l+r+t+b-4.0*h)*density);
  ${octaves.map(o => `d += texture(uNoise, p * ${o.frequency} +
    uTime * vec2(${o.vx}, ${o.vy})).xyz * vec3(${o.weight}, ${o.weight}, ${o.weight * o.frequency});`).join('\n')}
  color = vec4(d, h / density);
}`;

// CPU heights let picking follow the moving image without reading the GPU.
export class Waves {
  constructor(gpu) {
    this.gpu = gpu;
    this.program = gpu.program(derivatives);
    this.tile = noiseTile(tileSize);
    this.noise = texture(gpu.gl, tileSize, tileSize, true, this.tile);
    this.time = 0;
  }

  resize(w, h, pixels) {
    const gl = this.gpu.gl;
    const old = this.current, prev = this.previous, stride = this.w;
    this.field?.dispose();
    if (this.heights) gl.deleteTexture(this.heights);
    this.size = [w, h];
    this.density = pixels / Math.max(w, h);
    this.w = Math.round(w * this.density);
    this.h = Math.round(h * this.density);
    this.dt = WATER.wavePixels / pixels / 120;
    this.current = new Float32Array(this.w * this.h);
    this.previous = new Float32Array(this.w * this.h);
    if (old && stride === 2 * this.w && old.length === this.current.length * 4) {
      // Halving density doubles dt. Average each 2x2 patch, converting
      // both its height and its velocity into the new simulation units.
      const mean = (a, i) => (a[i] + a[i+1] + a[i+stride] + a[i+stride+1]) * 0.25;
      for (let y = 1; y < this.h-1; y++) {
        for (let x = 1; x < this.w-1; x++) {
          const i = 2*(y*stride + x), j = y*this.w + x;
          this.current[j] = mean(old, i) * 0.5;
          this.previous[j] = mean(prev, i) - this.current[j];
        }
      }
    }
    this.field = this.gpu.target(this.w, this.h);
    this.heights = texture(gl, this.w, this.h, false, this.current);
    this.elapsed = 0;
  }

  clear() {
    this.current.fill(0);
    this.previous.fill(0);
  }

  ripple(print, strength) {
    this.drop(print.x, print.y, strength, 0.16);
    // Start a ring at the perimeter, where it remains visible during lift.
    const radius = 0.54 * Math.max(print.width, print.height);
    for (let i = 0; i < 32; i++) {
      const a = i * 2 * Math.PI / 32;
      this.drop(print.x + radius * Math.cos(a), print.y + radius * Math.sin(a),
        strength * radius, 0.085);
    }
  }

  // A compact impulse in velocity. The negative outer lobe balances
  // the displaced volume and prevents a permanent change in water level.
  drop(x, y, strength, radius = 0.056) {
    const {w, h, density, previous} = this;
    const cx = x*density - 0.5, cy = y*density - 0.5;
    const r = radius*density;
    for (let j = Math.max(1, Math.ceil(cy-r)); j < Math.min(h-1, cy+r); j++) {
      for (let i = Math.max(1, Math.ceil(cx-r)); i < Math.min(w-1, cx+r); i++) {
        const t = ((i-cx)**2 + (j-cy)**2) / (r*r);
        if (t < 1) previous[j*w+i] -= strength * (1-t)**2 * (1-4*t);
      }
    }
  }

  step() {
    const {current: a, previous: b, w, h} = this;
    const c2 = WATER.waveSpeed ** 2;
    const damping = WATER.damping ** (this.dt * 120);
    for (let y = 1; y < h-1; y++) {
      for (let i = y*w+1, end = i+w-2; i < end; i++) {
        const lap = a[i-1] + a[i+1] + a[i-w] + a[i+w] - 4*a[i];
        b[i] = a[i] + damping * (a[i] - b[i] + c2 * lap);
      }
    }
    this.previous = a;
    this.current = b;
  }

  update(elapsed, time) {
    this.time = time;
    this.elapsed += Math.min(elapsed, 4*this.dt);
    while (this.elapsed >= this.dt) {
      this.step();
      this.elapsed -= this.dt;
    }
    const gl = this.gpu.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.heights);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.w, this.h, gl.RED, gl.FLOAT, this.current);
    this.gpu.draw(this.program, this.field, {
      uSize: this.size, uTime: time, uHeight: this.heights, uNoise: this.noise
    });
  }

  // Evaluate the same bilinear field as the shader at the pointer only.
  normal(x, y) {
    let dx = 0, dy = 0;
    const {w, h, density, current: a} = this;
    bilinear(x*density, y*density, (i, j, k) => {
      i = Math.max(1, Math.min(i, w-2));
      j = Math.max(1, Math.min(j, h-2));
      const m = j*w+i;
      dx += (a[m+1] - a[m-1]) * k/2;
      dy += (a[m+w] - a[m-w]) * k/2;
      for (const o of octaves) {
        const u = (i+0.5)/density * o.frequency + this.time * o.vx;
        const v = (j+0.5)/density * o.frequency + this.time * o.vy;
        bilinear(u*tileSize, v*tileSize, (tx, ty, f) => {
          const n = 4*((tx & (tileSize-1)) + (ty & (tileSize-1))*tileSize);
          dx += this.tile[n] * f*k*o.weight;
          dy += this.tile[n+1] * f*k*o.weight;
        });
      }
    });
    const scale = -1 / Math.hypot(dx, dy, 1);
    return {x: dx*scale, y: dy*scale};
  }
}

function bilinear(x, y, visit) {
  const i = Math.floor(x-0.5), j = Math.floor(y-0.5);
  const u = x-0.5-i, v = y-0.5-j;
  visit(i, j, (1-u)*(1-v));
  visit(i+1, j, u*(1-v));
  visit(i, j+1, (1-u)*v);
  visit(i+1, j+1, u*v);
}
