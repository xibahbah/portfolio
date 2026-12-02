import { PRINT, SAFELIGHTS, SAFELIGHT_PRESET, SPACE } from './config.js';

const lamp = SAFELIGHTS[SAFELIGHT_PRESET];

// One small texture holds the light scattered along the view ray in R and a
// tile of projected caustic light in G. Both vary slowly compared with pixels.
const lightShader = `
  uniform float uTime, uShafts;
  uniform vec3 uEye;

  float hash(float x) {
    return fract(sin(x * 14.21 + 7.41) * 12383.2);
  }
  float noise(float x) {
    return mix(hash(floor(x)), hash(floor(x) + 1.0), smoothstep(0.0, 1.0, fract(x)));
  }
  float beams() {
    if (uShafts <= 0.0) return 0.0;
    // A fan of six bundles. Surface ripples continually split each bundle
    // into finer rays. Their apparent angle changes as the eye passes below.
    vec2 delta = vec2(0.99, 1.64) - uv - 0.043 * uEye.xy;
    float q = delta.x / delta.y;
    float t = uTime * 0.19;
    q += 0.022 * sin(t * 0.53 + uEye.z * 0.35 + q * 7.0);
    float axis[6] = float[6](0.074, 0.183, 0.30, 0.497, 0.666, 0.908);
    float width[6] = float[6](0.060, 0.027, 0.081, 0.068, 0.035, 0.123);
    float light = 0.0;
    for (int i = 0; i < 6; i++) {
      float d = (q - axis[i]) / width[i];
      light += exp(-d*d) * (0.96 + 0.25 * sin(t + 37.0 * axis[i]));
    }
    float streaks = 0.42 + 0.68 * noise(q * 63.0 + t)
                         + 0.38 * noise(q * 175.0 - t * 0.6);
    float attenuation = exp(1.82 * (uv.y - 1.0) - q * q * 0.44);
    return uShafts * light * streaks * attenuation;
  }

  // Distort a periodic Voronoi lattice. Bands of converging light follow
  // the curved boundaries between its two closest, independently moving sites.
  float caustic() {
    float t = uTime * 0.33;
    vec2 p = 6.0 * uv + 0.22 * sin(uv.yx * 18.84956 + vec2(t, -t))
                      + 0.12 * sin((uv.yx + uv) * 31.41593 + t);
    vec2 grid = floor(p);
    float nearest = 8.0, second = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 cell = grid + vec2(x, y);
        vec2 seed = mod(cell, 6.0);
        vec2 phase = mat2(17.53, 1.93, 8.378, 43.99) * seed;
        vec2 delta = cell + 0.5 + 0.37 * sin(phase + t * vec2(0.8, -1.1)) - p;
        float d = dot(delta, delta);
        second = min(second, max(nearest, d));
        nearest = min(nearest, d);
      }
    }
    float gap = sqrt(second) - sqrt(nearest);
    return 1.0 / (1.0 + 210.0 * gap*gap);
  }
  void main() {
    color = vec4(beams(), caustic(), 0, 1);
  }
`;

// Background and distant paper converge to the same illuminated fog.
export const atmosphere = `
  uniform sampler2D uLightMap;
  uniform vec2 uScreen;
  uniform float uTime, uFocus, uFocusDistance, uLight, uFade, uFlash;
  const vec3 lamp = vec3(${lamp.light});
  const vec3 fogColor = vec3(0.05, 0.006, 0.004);

  float transmission(float dist) {
    float d = dist * float(${SPACE.fog});
    return exp(-d*d);
  }
  vec3 haze(vec2 screen, float shaft) {
    float gradient = 0.19 + 1.65 * screen.y * screen.y;
    float glow = 0.64 * smoothstep(0.24, 1.0, screen.x) * screen.y;
    return fogColor * (gradient + glow) + lamp * shaft;
  }
  float vignette(vec2 screen) {
    return 1.0 - 0.36 * smoothstep(0.23, 0.72, length(screen - 0.5));
  }
  vec3 finish(vec3 radiance, vec3 lit, vec2 screen) {
    vec3 rgb = (1.0 - exp(-1.4 * radiance)) * vignette(screen);
    // Raise the display response only in the light, keeping the deep
    // developer and the darkest ink black while paper approaches pale pink.
    rgb = mix(rgb, sqrt(max(rgb, vec3(0.0))), 0.78 * smoothstep(0.04, 0.68, rgb.r));
    vec3 g = fract(vec3(gl_FragCoord.xy, floor(uTime * 24.0)) * 0.1031);
    g += dot(g, g.yzx + 33.33);
    float n = fract((g.x + g.y) * g.z) - 0.5;
    rgb += n * float(${SPACE.grain}) * (0.32 + 0.68 * rgb.r);
    rgb = mix(rgb, vec3(1), uFlash);
    return mix(rgb, lit, uLight) * (1.0 - uFade);
  }
`;

const backgroundShader = `
  ${atmosphere}
  void main() {
    vec3 water = haze(uv, texture(uLightMap, uv).r);
    color = vec4(finish(water, vec3(${PRINT.litBackground}), uv), 1);
  }
`;

const particleVertex = `#version 300 es
  uniform mat4 uViewProjection;
  uniform vec3 uEye;
  uniform vec2 uScreen;
  uniform float uTime, uFocusDistance;
  out vec2 uv;
  out float intensity, blur, dist;

  vec3 hash3(float seed) {
    vec3 p = fract(seed * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yzz) * p.zyx);
  }
  void main() {
    float id = float(gl_InstanceID) + 1.0;
    vec3 seed = hash3(id);
    vec3 rnd = hash3(id + 2917.0);
    vec3 volume = vec3(max(4.0, 4.2 * uScreen.x / uScreen.y), 4.4, 8.0);
    vec3 pos = seed * volume;
    // Curl of a periodic vector potential. Each velocity component depends
    // on the other axes only. Integrate the sinusoids analytically in time.
    vec3 p = seed * 12.56637;
    vec3 rate = vec3(.19, .26, .21);
    vec3 drift = cos(p.yzx + rate * uTime) / rate
               + sin(p.zxy * 1.5 - rate * uTime) / rate;
    pos += drift * 0.018 + vec3(0, uTime * 0.023, 0);
    vec3 offset = vec3(volume.xy * 0.5, 7.6);
    vec3 wrap = mod(pos - uEye + offset, volume);
    vec3 relative = wrap - offset;
    dist = length(relative);
    gl_Position = uViewProjection * vec4(uEye + relative, 1);
    float depth = max(0.4, gl_Position.w);
    blur = clamp(abs(depth - uFocusDistance) / 3.0, 0.0, 1.0);
    float size = (0.010 + 0.014 * rnd.x*rnd.x + 0.025 * blur*blur) / depth;
    gl_PointSize = clamp(size * uScreen.y, 2.0, 0.038 * uScreen.y);
    vec3 edge = min(wrap, volume - wrap);
    float envelope = smoothstep(0.0, 0.48, min(edge.x, min(edge.y, edge.z)));
    intensity = envelope * smoothstep(0.4, 1.0, depth)
      * (0.22 + 0.78 * rnd.y * rnd.y) / (1.0 + 4.8 * blur*blur);
    uv = gl_Position.xy / depth * 0.5 + 0.5;
  }
`;

const particleShader = `
  ${atmosphere}
  in float intensity, blur, dist;
  void main() {
    float r = 2.0 * length(gl_PointCoord - 0.5);
    float disc = 1.0 - smoothstep(0.28, 0.93, r);
    float core = exp(-4.8 * r*r);
    float scatter = 0.68 + 0.25 * uv.y + 4.5 * texture(uLightMap, uv).r;
    float amount = mix(core, disc, blur) * intensity * scatter * transmission(dist)
                 * vignette(uv) * (1.0 - 0.68 * uFocus) * (1.0 - uLight) * (1.0 - uFade);
    color = vec4(lamp * amount, 1);
  }
`;

export class Atmosphere {
  constructor(gpu) {
    this.gpu = gpu;
    this.map = gpu.target(320, 320);
    this.mapTime = -Infinity;
    this.mapEye = [Infinity, Infinity, Infinity];
    this.lastQuality = null;
    this.light = gpu.program(lightShader);
    this.water = gpu.program(backgroundShader);
    this.particles = gpu.program(particleShader, particleVertex);
  }

  draw(scene, shared) {
    // The light field changes far more slowly than the camera and particles.
    // Refresh it on camera travel or at 30 Hz, once for a still reduced-motion view.
    const moved = Math.abs(this.mapEye[0] - scene.eye[0]) + Math.abs(this.mapEye[1] - scene.eye[1])
      + Math.abs(this.mapEye[2] - scene.eye[2]);
    if (Math.abs(shared.uTime - this.mapTime) >= 1/30 || moved > 0.06 || this.lastQuality !== scene.lowQuality) {
      this.gpu.draw(this.light, this.map, {...shared, uShafts: scene.lowQuality ? 0 : SPACE.shafts});
      this.mapTime = shared.uTime;
      this.lastQuality = scene.lowQuality;
      this.mapEye = [...scene.eye];
    }
    this.gpu.draw(this.water, null, shared);
  }

  // Keep the sheets' depth buffer so suspended particles can pass behind them.
  drawParticles(scene, shared) {
    const {gl} = this.gpu;
    const count = scene.lowQuality ? Math.floor(SPACE.particles / 2) : SPACE.particles;
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.gpu.draw(this.particles, null, shared, gl.POINTS, 1, count);
    gl.depthMask(true);
  }
}
