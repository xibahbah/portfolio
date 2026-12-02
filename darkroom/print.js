import { PRINT, SAFELIGHTS, SAFELIGHT_PRESET } from './config.js';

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

const surface = `
  uniform highp sampler2D uDye;
  uniform vec2 uViewport, uPool;
  uniform float uTime, uFlash, uLift, uLight;
  const vec3 lamp = vec3(${lamp.light});

  // Only the fluid and screen UVs use a bottom-left origin.
  vec2 screenPixels() {
    return vec2(uv.x, 1.0 - uv.y) * uViewport;
  }
  float pool() {
    return 1.0 - smoothstep(0.0, uViewport.y * ${PRINT.poolRadius}, distance(screenPixels(), uPool));
  }
  vec2 dyeSlope() {
    vec2 texel = 1.0 / vec2(textureSize(uDye, 0));
    float dx = texture(uDye, uv + vec2(texel.x, 0)).r - texture(uDye, uv - vec2(texel.x, 0)).r;
    float dy = texture(uDye, uv + vec2(0, texel.y)).r - texture(uDye, uv - vec2(0, texel.y)).r;
    return -vec2(dx, dy) * float(${PRINT.normalStrength});
  }
  float hash(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * 0.1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float grain() {
    return (hash(gl_FragCoord.xy + floor(uTime * float(${PRINT.grainRate}))) - 0.5) * ${PRINT.grainAmplitude};
  }
`;

const trayShader = `
  ${surface}
  uniform vec3 uRipple;

  // Capillary waves share a distorted domain. Broad waves bend the shorter
  // crests so the reflected lamp breaks into moving glints even at rest.
  vec2 waves(vec2 p, float dye) {
    vec2 bend = sin(vec2(dot(p, vec2(9, 7)), dot(p, vec2(-8, 13))) + uTime * vec2(0.36, -0.57));
    p += bend * 0.026 + vec2(dye * 0.04);
    vec4 phase = p.x * vec4(24, -38, 67, 35) + p.y * vec4(19, 53, 37, -146);
    vec4 wave = cos(phase + vec4(0.78, -1.06, 1.34, 1.83) * uTime);
    return vec2(dot(wave, vec4(0.105, -0.06, 0.052, 0.016)),
                dot(wave, vec4(0.09, 0.108, 0.035, -0.074))) + 0.035 * bend;
  }

  float ring(vec2 delta) {
    float age = uRipple.z;
    if (age < 0.0) return 0.0;
    float r = (length(delta) - age * ${PRINT.rippleSpeed}) / ${PRINT.rippleWidth};
    return cos(r * 8.0) * exp(-r*r - age * ${PRINT.rippleDecay}) * ${PRINT.rippleStrength};
  }

  void main() {
    vec2 p = uv * uViewport / uViewport.y;
    vec2 delta = (screenPixels() - uRipple.xy) / uViewport.y;
    delta.y = -delta.y;
    float drop = ring(delta);
    float dye = texture(uDye, uv).r;
    vec2 stirred = dyeSlope();
    vec2 slope = waves(p, dye) + stirred + drop * delta / max(length(delta), 0.0001);
    vec3 n = normalize(vec3(slope, 1));

    vec2 toLamp = (vec2(${PRINT.lightPosition}) - uv) * uViewport / uViewport.y;
    vec3 L = normalize(vec3(toLamp, ${PRINT.lightHeight}));
    vec3 H = normalize(L + vec3(0, 0, 1));
    float facing = max(dot(n, H), 0.0);
    float glint = pow(facing, float(${PRINT.specularPower})) * ${PRINT.specularStrength};
    float sheen = pow(facing, 22.0) * 0.09;
    float ridge = min(1.0, length(stirred) + abs(drop)) * max(dot(n, L), 0.0);
    float reflection = glint + sheen + ridge * 0.28;
    float spot = pool();
    vec3 water = vec3(${lamp.tray}) + lamp * (reflection * (1.0 + 0.18 * spot) + 0.042 * spot);
    water += lamp * grain() * (0.22 + reflection);
    water *= 1.0 - ${PRINT.vignette} * smoothstep(0.35, 0.72, length(uv - 0.5));
    water = mix(water, vec3(1), uFlash) * (1.0 - uLift);
    color = vec4(mix(water, vec3(${PRINT.litBackground}), uLight), 1);
  }
`;

// Extend the quad slightly beyond the paper to draw its shadow in stack order.
const printVertex = `#version 300 es
  out vec2 uv, local;
  uniform vec2 uViewport, uSize, uCenter, uRotation;
  uniform float uShadow;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
    local = corner * (uSize + 6.0 * uShadow);
    mat2 rotation = mat2(uRotation, -uRotation.y, uRotation.x);
    vec2 screen = (uCenter + rotation * local) / uViewport;
    uv = vec2(screen.x, 1.0 - screen.y);
    gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
  }
`;

const printShader = `
  ${surface}
  in vec2 local;
  uniform sampler2D uPhoto;
  uniform vec2 uSize, uRotation, uOrigin;
  uniform float uDev, uSolar, uOpacity, uShadow;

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
    vec2 halfSize = 0.5 * uSize;
    float border = min(uSize.x, uSize.y) * ${PRINT.border};
    vec2 edge = halfSize - abs(local);
    float d = min(edge.x, edge.y);
    float aa = 0.5 * fwidth(local.x);
    float mask = smoothstep(-aa, aa, d);
    float printed = smoothstep(border - aa, border + aa, d);

    mat2 inverseRotation = mat2(uRotation.x, -uRotation.y, uRotation.y, uRotation.x);
    float wet = smoothstep(${PRINT.wetLow}, ${PRINT.wetHigh}, texture(uDye, uv).r);
    vec3 n = normalize(vec3(dyeSlope(), 1));
    vec2 photoUV = local / (uSize - 2.0 * border) + 0.5;
    vec2 offset = inverseRotation * vec2(n.x, -n.y) * ${PRINT.refraction} * wet * (1.0 - uLift);
    vec3 rgb = texture(uPhoto, photoUV + offset).rgb;
    float tone = printTone(rgb);
    float p = exposure(tone, local / uSize + 0.5);
    float paperLum = mix(1.0, tone, printed * p);
    float amount = mix(${PRINT.ambient}, 1.0, mix(pool(), 1.0, uLift));
    vec3 paper = mix(vec3(${lamp.ink}), vec3(${lamp.paper}), paperLum);
    vec3 dark = (paper + grain()) * lamp * amount;
    vec3 lit = mix(vec3(1), rgb, printed);
    vec3 face = mix(mix(dark, vec3(1), uFlash), lit, uLight);

    vec2 shadowOffset = inverseRotation * ((uv - vec2(${PRINT.lightPosition})) * vec2(1, -1));
    float outer = length(max(abs(local - shadowOffset * uShadow) - halfSize, 0.0)) / uShadow;
    float shadow = exp(-outer * outer) * ${PRINT.shadowStrength} * (1.0 - uLight) * (1.0 - uFlash);
    color = vec4(face * mask, mask + shadow * (1.0 - mask)) * uOpacity;
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.tray = gpu.program(trayShader);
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

  draw(dye, prints, {width, height, pool, time, flash, ripple, lift, selectedId, light}) {
    const gl = this.gpu.gl;
    const shared = {
      uViewport: [width, height], uPool: [pool.x, pool.y],
      uTime: time, uFlash: flash, uDye: dye, uLift: lift, uLight: light
    };
    this.gpu.draw(this.tray, null, {
      ...shared, uRipple: ripple ? [ripple.x, ripple.y, ripple.age] : [0, 0, -1]
    });

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let selected;
    for (const print of prints) {
      if (print.id === selectedId) selected = print;
      else if (lift < 1) this.drawPrint(print, shared, false);
    }
    if (selected) this.drawPrint(selected, shared, true);
    gl.disable(gl.BLEND);
  }

  drawPrint(print, shared, selected) {
    const texture = this.photos.get(print.id);
    if (!texture) return;
    const {x, y, width, height, angle, dev, solar, origin, opacity = 1} = print;
    this.gpu.draw(this.display, null, {
      ...shared, uPhoto: texture, uSize: [width, height], uCenter: [x, y],
      uRotation: [Math.cos(angle), Math.sin(angle)], uOrigin: origin || [0.5, 0.5],
      uDev: dev, uSolar: solar, uShadow: Math.min(width, height) * PRINT.shadowRadius,
      uOpacity: selected ? opacity : (1 - shared.uLift) * opacity,
      uLift: selected ? shared.uLift : 0, uLight: selected ? shared.uLight : 0
    });
  }

  dispose() {
    for (const texture of this.photos.values()) this.gpu.gl.deleteTexture(texture);
    this.photos.clear();
  }
}
