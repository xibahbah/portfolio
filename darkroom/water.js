import { CAMERA, PRINT, SAFELIGHTS, SAFELIGHT_PRESET, WATER } from './config.js';
import { Waves } from './waves.js';

const lamp = SAFELIGHTS[SAFELIGHT_PRESET];
const surface = `
  uniform highp sampler2D uFloor, uField;
  uniform vec2 uSize, uViewport;
  uniform vec4 uLens;
  uniform vec3 uEye;
  uniform float uTime, uFlash, uLift, uLight;

  const vec3 lamp = vec3(${lamp.light});
  const float lip = ${CAMERA.lip}, bottom = ${CAMERA.floor};
  const float slope = ${CAMERA.slope}, rim = ${CAMERA.rim};
  const float corner = ${CAMERA.corner};

  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  // Signed distance to a rounded rectangle. Offsets form parallel molded
  // profiles along the wall, including the corners.
  float box(vec2 p) {
    vec2 q = abs(p - uSize * 0.5) - uSize * 0.5 + corner;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
  }
  float peak(float x, float width) {
    x /= width;
    return 1.0 / (1.0 + x*x);
  }

  vec3 water(vec2 p, vec3 ray, float wall) {
    vec3 field = texture(uField, p/uSize).rgb;
    // Surface tension near the walls bends the reflection into a waterline.
    vec2 meniscus = 0.14 * (exp((p-uSize)*90.0) - exp(-p*90.0));
    vec3 n = normalize(vec3(-field.xy - meniscus, 1.0));
    float depth = texture(uFloor, p/uSize).a;
    vec2 q = p + n.xy * float(${WATER.refract}) * (0.3 + 0.7 * depth);
    vec3 under = texture(uFloor, q/uSize).rgb;
    // The exposed bevel continues below the water, shading the edges.
    under *= mix(0.28, 1.0, smoothstep(0.018, 0.13, -wall));
    float caustic = clamp(1.0 + float(${WATER.caustic}) * field.z, 0.6, 1.8);
    under *= caustic * vec3(0.90, 0.80, 0.80);

    // A single luminous diffuser in the ceiling. Aim its mirror image
    // across the far prints. The ray meets the same panel over every material.
    vec3 R = reflect(ray, n);
    vec2 anchor = vec2(uSize.x * 0.633, uSize.y * 0.15);
    float height = 2.6;
    vec2 panel = anchor + (anchor - uEye.xy) * (height / uEye.z);
    vec2 hit = (p + R.xy * height / max(R.z, 0.08) - panel);
    vec2 blur = vec2(0.18, 0.045);
    vec2 halfSize = vec2(uSize.x * 0.37, 0.093);
    vec2 shape = 1.0 - smoothstep(halfSize-blur, halfSize+blur, abs(hit));
    vec3 env = lamp * vec3(1.0, 0.54, 0.46) * (0.08 + 0.16 * max(R.z, 0.0) +
      float(${WATER.reflection}) * shape.x * shape.y);
    vec3 Ldir = normalize(vec3(panel - p, height));
    float cosTheta = max(dot(n, -ray), 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);
    float glint = pow(max(dot(R, Ldir), 0.0), 200.0);
    return mix(under, env, F) + lamp * float(${WATER.glint}) * glint;
  }

  // Intersect the ray at three elevations. The distances at the lip and
  // water level locate the sloping interior, and the base closes the apron.
  vec3 scene(vec3 ray) {
    vec2 dz = ray.xy / ray.z;
    vec2 p = uEye.xy - dz * uEye.z;
    vec2 top = p + dz * lip;
    float wall = box(p);
    float a = box(top) - lip*slope;
    float b = box(p + dz * bottom) - bottom*slope;
    float aa = max(fwidth(a), 0.001);
    float aw = max(fwidth(wall), 0.001);
    float bench = max(b-rim, 0.0);
    vec3 base = vec3(0.003, 0.001, 0.001) + lamp * 0.008 *
      exp(-bench*2.2) * smoothstep(0.0, 0.19, bench);
    if (min(a, b) > rim + aa) return base;
    if (a < -aa && wall < -0.022) return water(p, ray, wall);

    // Broad rolled lip, fine seam, and two narrow grazing highlights.
    float light = 0.51 + 0.95 * peak(top.x - 0.633*uSize.x, 0.9);
    float back = 1.0 - smoothstep(0.0, uSize.y, top.y);
    float brushed = 1.0 + 0.06 * sin(a * 2200.0);
    float profile = 0.030 + 0.095 * peak(a - 0.015, 0.021)
      + 0.23 * peak(a - 0.011, 0.0035)
      + 0.078 * peak(a - rim + 0.007, 0.003) - 0.015 * peak(a - 0.046, 0.004);
    vec3 roll = lamp * vec3(1,0.65,0.62) * profile * light * (0.72 + 0.28*back) * brushed;
    vec3 front = lamp * light * (0.027 + 0.038*peak(a-rim, 0.014));
    front *= smoothstep(-aa, 0.014, rim-b);
    vec3 outside = mix(front, base, smoothstep(rim-aa, rim+aa, b));
    vec3 body = mix(roll, outside, smoothstep(rim-aa, rim+aa, a));
    if (a > aa) return body;

    float side = clamp(wall/max(wall-a, 0.001), 0.0, 1.0);
    vec3 inside = lamp * light * (0.030 + 0.034 * (1.0-side) + 0.025*peak(a,0.012));
    if (wall < aw) inside = mix(water(p, ray, wall), inside, smoothstep(-aw, aw, wall));
    inside += lamp * (0.11 + 0.14*back) * light *
      peak(wall + 0.004, max(0.0022, 0.5*aw));
    return mix(inside, body, smoothstep(-aa, aa, a));
  }

  void main() {
    if (uLift >= 1.0) {
      color = vec4(vec3(${PRINT.litBackground}) * uLight, 1);
      return;
    }
    vec2 screen = vec2(uv.x, 1.0-uv.y) * uViewport;
    vec2 q = (screen - vec2(uViewport.x * 0.5, uLens.y)) / uLens.x;
    vec3 ray = normalize(vec3(q.x, q.y*uLens.z - uLens.w, -uLens.z - uLens.w*q.y));
    vec3 radiance = max(scene(ray), vec3(0));
    vec3 rgb = 1.0 - exp(-radiance * 1.4);
    // Display response with a soft toe to hold the bench and ink near black.
    rgb = pow(rgb, vec3(0.57)) * mix(0.35, 1.12, smoothstep(0.025, 0.43, rgb.r));
    rgb *= 1.0 - float(${WATER.vignette}) * smoothstep(0.25, 0.72, length(uv-0.5));
    rgb += float(${WATER.grain}) * (hash(vec3(gl_FragCoord.xy, floor(uTime*24.0))) - 0.5);
    color = vec4(mix(rgb, vec3(1), uFlash) * (1.0 - uLift), 1.0);
  }`;

export class Water {
  constructor(gpu, camera) {
    this.gpu = gpu;
    this.camera = camera;
    this.program = gpu.program(surface);
    this.waves = new Waves(gpu);
    this.scale = 1;
    this.samples = [];
    this.windowTime = 0;
  }

  resize() {
    const {w, h} = this.camera;
    const density = WATER.floorPixels * this.scale / Math.max(w, h);
    const width = Math.round(w*density), height = Math.round(h*density);
    if (this.floor?.width === width && this.floor?.height === height) return;
    this.floor?.dispose();
    this.floor = this.gpu.target(width, height);
    this.waves.resize(w, h, WATER.wavePixels * this.scale);
  }

  // Count visible tray frames only. Averaging avoids missing alternating
  // 16/33ms frames on a vsynced display. Don't oscillate between resolutions.
  measure(elapsed) {
    if (!elapsed || this.scale < 1) return;
    // Ignore gaps such as system sleep. Require a full rolling window.
    if (elapsed >= WATER.slowSeconds) {
      this.samples.length = this.windowTime = 0;
      return;
    }
    this.samples.push(elapsed);
    this.windowTime += elapsed;
    while (this.windowTime - this.samples[0] >= WATER.slowSeconds) {
      this.windowTime -= this.samples.shift();
    }
    if (this.windowTime >= WATER.slowSeconds &&
        this.windowTime * 1000 / this.samples.length > WATER.slowFrameMs) {
      this.scale = 0.5;
      this.resize();
    }
  }

  pick(tray, px, py) {
    const p = this.camera.intersect(px, py);
    const top = this.camera.intersect(px, py, CAMERA.lip);
    if (!this.camera.inside(p) || !this.camera.inside(top, CAMERA.lip*CAMERA.slope)) {
      return {...p, inside: false, print: null};
    }
    const depth = tray.hit(p.x, p.y)?.depth ?? 1;
    const n = this.waves.normal(p.x, p.y);
    const offset = WATER.refract * (0.3 + 0.7 * depth);
    const x = p.x + n.x * offset, y = p.y + n.y * offset;
    return {x, y, inside: true, print: tray.hit(x, y)};
  }

  draw(scene) {
    const {width, height, eye, lens} = this.camera;
    this.gpu.draw(this.program, null, {
      uViewport: [width, height], uSize: this.waves.size, uEye: eye, uLens: lens,
      uFloor: this.floor.texture, uField: this.waves.field.texture,
      uTime: scene.time, uFlash: scene.flash, uLift: scene.lift, uLight: scene.light
    });
  }
}
