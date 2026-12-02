import { PHYSICS, PRINT, SAFELIGHTS, SAFELIGHT_PRESET } from './config.js';

const lamp = SAFELIGHTS[SAFELIGHT_PRESET];
const inset = 2 * PRINT.border;

// The image reaches the border on all four sides, in both portrait and landscape.
export function paperAspect(photoAspect) {
  return photoAspect <= 1 ?
    1 / ((1 - inset) / photoAspect + inset) :
    (1 - inset) * photoAspect + inset;
}

export function paperLayout(width, height, photoWidth, photoHeight) {
  const aspect = paperAspect(photoWidth / photoHeight);
  const w = Math.min(height * PRINT.paperHeight * aspect, width * PRINT.maxPaperWidth);
  const h = w / aspect;
  const border = Math.min(w, h) * PRINT.border;
  const x = (width - w) / 2;
  const y = (height - h) / 2;
  return {
    width, height,
    paper: {x, y, width: w, height: h},
    photo: {x: x + border, y: y + border, width: w - 2 * border, height: h - 2 * border}
  };
}

const floorShader = `
  uniform vec2 uTray;
  void main() {
    // The pressed ribs stay on the same physical axis in both camera poses.
    vec2 p = uTray.x > uTray.y ? uv : vec2(uv.y, 1.0 - uv.x);
    float phase = (p.x - 0.5) * (6.283185 / 0.06);
    float crest = 0.5 + 0.5 * cos(phase);
    float ends = 1.0 - smoothstep(0.41, 0.455, abs(p.y - 0.5));
    float ribs = ends * crest * (0.29 * crest - 0.58 * sin(phase));
    color = vec4(vec3(0.10, 0.02, 0.015) * (1.0 + ribs), 1);
  }
`;

// UV (0,0) in the intermediate target is the far left corner of the tray.
// The height-to-screen projection happens later, in the liquid pass.
const printVertex = `#version 300 es
  out vec2 uv, local;
  uniform vec2 uTray, uSize, uCenter, uRotation;
  uniform float uPad;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
    local = corner * (uSize + 2.0 * uPad);
    mat2 rotation = mat2(uRotation, -uRotation.y, uRotation.x);
    uv = (uCenter + rotation * local) / uTray;
    gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
  }
`;

const shadowShader = `
  in vec2 local;
  uniform vec2 uSize, uLampDir;
  uniform float uRadius, uOpacity;
  void main() {
    vec2 offset = local + uLampDir * uRadius;
    float d = length(max(abs(offset) - 0.5 * uSize, 0.0)) / uRadius;
    color = vec4(0, 0, 0, uOpacity * ${PRINT.shadowStrength} * exp(-d*d));
  }
`;

// The lifted corners are already in screen pixels. Recover the projective
// weights so a slanted photo stays continuous across the quad's diagonal.
const liftedVertex = `#version 300 es
  out vec2 uv, local;
  uniform vec4 uTop, uBottom;
  uniform vec2 uViewport, uSize, uTray, uCenter, uRotation;
  float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
  void main() {
    vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 a = uBottom.zw - uTop.zw;
    vec2 b = uBottom.zw - uBottom.xy;
    vec2 c = uTop.zw + uBottom.xy - uTop.xy - uBottom.zw;
    vec2 weights = vec2(cross2(c, b), cross2(a, c)) / cross2(a, b);
    float w = 1.0 + dot(q, weights);
    vec4 row = mix(uTop, uBottom, q.y);
    vec2 screen = mix(row.xy, row.zw, q.x) / uViewport;
    gl_Position = vec4((screen - 0.5) * vec2(2, -2) * w, 0, w);

    local = (q - 0.5) * uSize;
    mat2 rotation = mat2(uRotation, -uRotation.y, uRotation.x);
    uv = (uCenter + rotation * local) / uTray;
  }
`;

const printShader = `
  in vec2 local;
  uniform sampler2D uPhoto;
  uniform vec2 uSize, uTray, uPool, uLampDir, uOrigin;
  uniform float uDev, uSolar, uOpacity, uDepth, uLift, uLight;
  const vec3 lamp = vec3(${lamp.light});

  float hash(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * 0.1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(vec2(0), vec2(1), fract(p));
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float printTone(vec3 rgb) {
    float L = dot(rgb, vec3(${PRINT.luminance}));
    float lt = mix(L, 4.0 * L * (1.0 - L) * ${PRINT.solarCurve}, uSolar);
    float edge = (L - ${PRINT.mackieCenter}) / ${PRINT.mackieWidth};
    float mackie = uSolar * exp(-edge * edge) * ${PRINT.mackieStrength};
    return clamp(lt + mackie, 0.0, 1.0);
  }
  float exposure(float tone, vec2 paperUV) {
    if (uDev <= 0.0) return 0.0;
    if (uDev >= 1.0) return 1.0;
    float spread = uDev * ${PRINT.spread} - distance(paperUV, uOrigin)
      + (noise(paperUV * float(${PRINT.noiseFrequency})) - 0.5) * ${PRINT.noiseAmplitude};
    float t0 = tone * ${PRINT.thresholdRange};
    return smoothstep(0.0, 1.0, clamp((spread - t0) / ${PRINT.toneWidth}, 0.0, 1.0));
  }

  void main() {
    float shortSide = min(uSize.x, uSize.y);
    float border = shortSide * ${PRINT.border};
    vec2 edge = 0.5 * uSize - abs(local);
    float d = min(edge.x, edge.y);
    float aa = 0.5 * max(fwidth(local.x), fwidth(local.y));
    float mask = smoothstep(-aa, aa, d);
    float printed = smoothstep(border - aa, border + aa, d);

    // ImageBitmap's first row and the top of the inner rectangle both have v=0.
    vec2 paperUV = local / uSize + 0.5;
    vec2 photoUV = local / (uSize - 2.0 * border) + 0.5;
    vec3 rgb = texture(uPhoto, photoUV).rgb;
    float tone = printTone(rgb);
    float paperLum = mix(1.0, tone, printed * exposure(tone, paperUV));
    vec3 paper = mix(vec3(${lamp.ink}), vec3(${lamp.paper}), paperLum);

    // Anchor the fiber and curl to the paper.
    float fiber = (noise(local / shortSide * vec2(98, 190)) - 0.5) * 0.04;
    float curl = 0.06 * smoothstep(0.31, 0.5, abs(paperUV.x - 0.5));
    vec2 facing = max(vec2(0), sign(local) * uLampDir);
    float rim = (edge.x < edge.y ? facing.x : facing.y)
      * (1.0 - smoothstep(0.0, max(2.0 * aa, 0.014 * shortSide), d));
    paper *= 1.0 + fiber - curl + 0.28 * rim;

    float radius = min(uTray.x, uTray.y) * ${PRINT.poolRadius};
    float spot = 1.0 - smoothstep(0.0, radius, distance(uv * uTray, uPool));
    float amount = mix(${PRINT.ambient}, 1.0, mix(spot, 1.0, uLift));
    vec3 tint = vec3(0.045, 0.006, 0.004);
    vec3 dark = mix(paper * lamp * amount, tint, uDepth * 0.35 * (1.0 - uLift));
    vec3 lit = mix(vec3(1), rgb, printed);
    color = vec4(mix(dark, lit, uLight), mask * uOpacity);
  }
`;

function uniforms(print, scene) {
  const {x, y, width, height, angle, depth, dev, solar, origin, opacity = 1} = print;
  const {pool, trayWidth = PHYSICS.width, trayHeight = PHYSICS.height} = scene;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = trayWidth * (1.9 / 3) - x, dy = -y;
  const distance = Math.hypot(dx, dy) || 1;
  return {
    uTray: [trayWidth, trayHeight], uCenter: [x, y], uSize: [width, height],
    uRotation: [cos, sin], uPool: [pool.x, pool.y],
    uLampDir: [(dx * cos + dy * sin) / distance, (dy * cos - dx * sin) / distance],
    uOrigin: origin || [0.5, 0.5], uDev: dev, uSolar: solar, uDepth: depth, uOpacity: opacity
  };
}

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.floor = gpu.program(floorShader);
    this.shadow = gpu.program(shadowShader, printVertex);
    this.lifted = gpu.program(printShader, liftedVertex);
    this.display = gpu.program(printShader, printVertex);
    this.photos = new Map();
  }

  setPhoto(id, bitmap) {
    const gl = this.gpu.gl;
    const texture = this.photos.get(id) || gl.createTexture();
    if (!texture) throw new Error('Could not create a print texture.');
    this.photos.set(id, texture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not upload the print.');
  }

  draw(target, prints, scene) {
    const {gpu} = this;
    const gl = gpu.gl;
    const {trayWidth = PHYSICS.width, trayHeight = PHYSICS.height} = scene;
    const texel = Math.max(trayWidth / target.width, trayHeight / target.height);
    gpu.draw(this.floor, target, {uTray: [trayWidth, trayHeight]});

    gl.enable(gl.BLEND);
    for (const print of prints) {
      if (print.id === scene.selectedId) continue;
      const texture = this.photos.get(print.id);
      if (!texture) continue;
      const pose = uniforms(print, scene);
      const radius = PRINT.shadowRadius * (0.2 + 0.6 * (1 - print.depth));
      // Each shadow falls on all deeper prints and the floor. Leave depth intact.
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gpu.draw(this.shadow, target, {...pose, uPad: 4 * radius, uRadius: radius});

      // Source alpha is edge coverage. The constant alpha makes the stored
      // value mix(background depth, print depth, coverage) even at the edges.
      gl.blendColor(0, 0, 0, print.depth);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.CONSTANT_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gpu.draw(this.display, target, {...pose, uPad: texel, uPhoto: texture, uLift: 0, uLight: 0});
    }
    gl.disable(gl.BLEND);
  }

  drawLifted(print, scene, corners) {
    const texture = this.photos.get(print.id);
    if (!texture) return;
    const {gl} = this.gpu;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.gpu.draw(this.lifted, null, {
      ...uniforms(print, scene), uPhoto: texture,
      uViewport: [scene.width, scene.height], uDev: 1, uLift: scene.lift, uLight: scene.light,
      uTop: [...corners[0], ...corners[1]], uBottom: [...corners[2], ...corners[3]]
    });
    gl.disable(gl.BLEND);
  }

  dispose() {
    for (const texture of this.photos.values()) this.gpu.gl.deleteTexture(texture);
    this.photos.clear();
  }
}
