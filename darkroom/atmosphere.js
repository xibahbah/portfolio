import { FABRIC, PRINT, SPACE } from './config.js';

const sourceCount = 10;
const lights = `
  uniform vec4 uSource[${sourceCount}];
  uniform vec3 uColor[${sourceCount}];
  const float radius = float(${FABRIC.tintRadius});
`;

// RGB stores light scattered along each view ray. A holds a tile of caustics.
const lightShader = `
  uniform float uTime, uShafts;
  uniform vec3 uEye;
  uniform vec2 uLens;
  ${lights}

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
    float billow = 0.65 * noise(uv.y * 2.4 + q*4.0 + t*0.35)
                 + 0.35 * noise(uv.y * 5.5 - q * 9.0 - t*0.51);
    return uShafts * light * streaks * attenuation * (0.65 + 0.70 * billow);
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
    vec3 ray = normalize(vec3((uv * 2.0 - 1.0) / uLens, -1.0));
    float shaft = beams();
    vec3 fog = vec3(0.025, 0.006, 0.004);
    float higher = 0.19 + 1.65 * uv.y * uv.y;
    float aboveRight = 0.64 * smoothstep(0.24, 1.0, uv.x) * uv.y;
    vec3 scatter = fog * (higher + aboveRight) + vec3(0.50, 0.15, 0.105) * shaft;
    // Integrate the colored medium inside each two-unit influence sphere.
    // The density falls quadratically from its center and is zero outside.
    for (int i = 0; i < ${sourceCount}; i++) {
      vec3 to = uSource[i].xyz - uEye;
      float along = dot(ray, to);
      vec3 offset = to - ray*along;
      float halfChord = sqrt(max(0.0, radius*radius - dot(offset, offset)));
      float begin = clamp(-along, -halfChord, halfChord);
      float chord = (halfChord*halfChord*(halfChord-begin)
                    - (halfChord*halfChord*halfChord-begin*begin*begin)/3.0) / (radius*radius);
      float falloff = exp(-0.12 * max(along, 0.0));
      float layers = 0.72 + 0.28 * noise(ray.x*4.3 + ray.y*6.1 + uEye.z*0.3 + uTime*0.17);
      scatter += uColor[i] * chord * layers * falloff * uSource[i].w * 0.039;
    }
    float c = caustic();
    color = vec4(scatter, c);
  }
`;

export const atmosphere = `
  uniform sampler2D uLightMap;
  uniform vec2 uScreen;
  uniform float uTime, uFocus, uFocusDistance, uLight, uFade;
  float transmission(float dist) {
    float d = dist * float(${SPACE.fog});
    return exp(-d*d);
  }
  float vignette(vec2 screen) {
    return 1.0 - 0.36 * smoothstep(0.23, 0.72, length(screen - 0.5));
  }
  vec3 finish(vec3 radiance, vec3 lit, vec2 screen) {
    vec3 rgb = (1.0 - exp(-1.4 * radiance)) * vignette(screen);
    float peak = max(max(rgb.r, rgb.g), rgb.b);
    rgb = mix(rgb, sqrt(max(rgb, vec3(0.0))), 0.78 * smoothstep(0.04, 0.68, peak));
    vec3 g = fract(vec3(gl_FragCoord.xy, floor(uTime * 24.0)) * 0.1031);
    g += dot(g, g.yzx + 33.33);
    rgb += (fract((g.x + g.y) * g.z) - 0.5) * float(${SPACE.grain}) * (0.32 + 0.68 * peak);
    return mix(rgb, lit, uLight) * (1.0 - uFade);
  }
`;

const backgroundShader = `
  ${atmosphere}
  void main() {
    color = vec4(finish(texture(uLightMap, uv).rgb, vec3(${PRINT.litBackground}), uv), 1);
  }
`;

const particleVertex = `#version 300 es
  uniform mat4 uViewProjection;
  uniform vec3 uEye;
  uniform vec2 uScreen;
  uniform float uTime, uFocusDistance;
  ${lights}
  uniform vec4 uFarPlane, uNearPlane;
  uniform vec4 uBounds;
  out vec3 dye;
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
    vec3 ray = relative / depth;
    // Composite particles in the intervals between tilted, translucent panels.
    float zNear = clamp(uNearPlane.w / min(-0.01, dot(ray, uNearPlane.xyz)), uBounds.x, uBounds.y);
    float zFar = clamp(uFarPlane.w / min(-0.01, dot(ray, uFarPlane.xyz)), uBounds.z, uBounds.w);
    if (gl_Position.w <= zNear || gl_Position.w > zFar) {
      gl_Position = vec4(2, 2, 2, 1);
      gl_PointSize = 1.0;
      return;
    }
    vec3 position = relative + uEye;
    dye = vec3(0.28, 0.10, 0.085);
    for (int i=0; i<${sourceCount}; i++) {
      float amt = 1.0 - smoothstep(0.0, radius, length(position-uSource[i].xyz));
      dye += 2.0 * uColor[i] * (amt * uSource[i].w);
    }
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
  in vec3 dye;
  void main() {
    float r = 2.0 * length(gl_PointCoord - 0.5);
    float disc = 1.0 - smoothstep(0.28, 0.93, r);
    float core = exp(-4.8 * r*r);
    float scatter = 0.68 + 0.25 * uv.y + 4.5 * texture(uLightMap, uv).r;
    float amount = mix(core, disc, blur) * intensity * scatter * transmission(dist)
                 * vignette(uv) * (1.0 - 0.68 * uFocus) * (1.0 - uLight) * (1.0 - uFade);
    color = vec4(dye * amount, 1);
  }
`;

export class Atmosphere {
  constructor(gpu) {
    this.gpu = gpu;
    this.map = gpu.target(320, 320);
    this.positions = new Float32Array(4 * sourceCount);
    this.colors = new Float32Array(3 * sourceCount);
    this.mapTime = -Infinity;
    this.mapEye = [Infinity, Infinity, Infinity];
    this.lastQuality = null;
    this.light = gpu.program(lightShader);
    this.water = gpu.program(backgroundShader);
    this.particles = gpu.program(particleShader, particleVertex);
  }

  // Send only nearby sources. Out-of-view items can still illuminate the water nearby.
  sources(prints, scene, shared) {
    const z = scene.eye[2], items = prints.filter(p => p.model[14] < z + FABRIC.tintRadius);
    items.sort((a,b) => b.model[14] - a.model[14]);
    this.positions.fill(0);
    this.colors.fill(0);
    items.slice(0, sourceCount).forEach((p, i) => {
      this.positions.set([p.model[12], p.model[13], p.model[14], 1 - 0.65 * (scene.focus - p.focus)], i*4);
      this.colors.set(p.dominant, i*3);
    });
    shared['uSource[0]'] = this.positions;
    shared['uColor[0]'] = this.colors;
    shared.uLens = [scene.viewProjection[0], scene.viewProjection[5]];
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

  drawParticles(scene, shared, near, far) {
    if (scene.light >= 0.999 || near.bounds[0] > 8.1) return;
    const {gl} = this.gpu;
    const count = scene.lowQuality ? Math.floor(SPACE.particles / 2) : SPACE.particles;

    gl.blendFunc(gl.ONE, gl.ONE);
    this.gpu.draw(this.particles, null, {
      ...shared, uNearPlane: near.plane, uFarPlane: far.plane, uBounds: [...near.bounds, ...far.bounds]
    }, gl.POINTS, 1, count);
  }
}
