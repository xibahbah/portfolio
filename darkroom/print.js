import { PRINT } from './config.js';

// Coordinates for both the shader and the full-resolution DOM photograph.
export function paperLayout(width, height, photoWidth, photoHeight, slide = 0) {
  const aspect = photoWidth / photoHeight;
  const inset = PRINT.border;
  const heightPerWidth = (1 - 2 * inset) / aspect + 2 * inset;
  const paperWidth = Math.min(height * PRINT.paperHeight / heightPerWidth, width * PRINT.maxPaperWidth);
  const paperHeight = paperWidth * heightPerWidth;
  const border = paperWidth * inset;
  const x = (width - paperWidth) / 2 + slide * (width + paperWidth) / 2;
  const y = (height - paperHeight) / 2;
  return {
    width, height,
    paper: { x, y, width: paperWidth, height: paperHeight },
    photo: { x: x + border, y: y + border, width: paperWidth - 2 * border, height: paperHeight - 2 * border }
  };
}

// Convert top-left CSS rectangles to bottom-left WebGL UV rectangles.
function uvRect(rect, layout) {
  return [rect.x / layout.width, 1 - (rect.y + rect.height) / layout.height,
    rect.width / layout.width, rect.height / layout.height];
}

const tones = `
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
  vec3 samplePhoto(sampler2D photo, vec2 p) {
    return texture(photo, vec2(p.x, 1.0 - p.y)).rgb;
  }
  float printTone(vec3 rgb, float solar) {
    float L = dot(rgb, vec3(${PRINT.luminance}));
    float lt = mix(L, 4.0 * L * (1.0 - L) * ${PRINT.solarCurve}, solar);
    float edge = (L - ${PRINT.mackieCenter}) / ${PRINT.mackieWidth};
    float mackie = solar * exp(-edge * edge) * ${PRINT.mackieStrength};
    return clamp(lt + mackie, 0.0, 1.0);
  }
  float exposure(float tone, float dev, vec2 p) {
    if (dev <= 0.0) return 0.0;
    float density = 1.0 - tone;
    float t0 = (1.0 - density) * ${PRINT.thresholdRange}
      + (noise(p * float(${PRINT.noiseFrequency})) - 0.5) * ${PRINT.noiseAmplitude};
    return smoothstep(0.0, 1.0, clamp((dev - t0) / ${PRINT.toneWidth}, 0.0, 1.0));
  }
`;

const developShader = `
  uniform sampler2D uState, uDye;
  uniform vec4 uPhotoRect;
  uniform float uDt;
  void main() {
    vec2 screen = uPhotoRect.xy + uv * uPhotoRect.zw;
    float dye = 0.0;
    if (all(greaterThanEqual(screen, vec2(0))) && all(lessThanEqual(screen, vec2(1)))) {
      dye = texture(uDye, screen).r;
    }
    vec2 state = texture(uState, uv).rg;
    state.r = min(1.0, state.r + dye * ${PRINT.developmentRate} * uDt);
    color = vec4(state, 0, 1);
  }
`;

const flashShader = `
  uniform sampler2D uPhoto, uState;
  ${tones}
  void main() {
    vec2 state = texture(uState, uv).rg;
    float tone = printTone(samplePhoto(uPhoto, uv), state.g);
    float p = exposure(tone, state.r, uv);
    state.g = min(1.0, state.g + (1.0 - p) * ${PRINT.solarIncrement});
    state.r = min(1.0, state.r + ${PRINT.flashDevelopment});
    color = vec4(state, 0, 1);
  }
`;

const displayShader = `
  uniform sampler2D uPhoto, uState, uDye;
  uniform float uTime, uFlash, uLight;
  uniform vec4 uPaperRect, uPhotoRect;
  ${tones}
  bool inside(vec2 p) {
    return all(greaterThanEqual(p, vec2(0))) && all(lessThanEqual(p, vec2(1)));
  }
  void main() {
    vec2 paper = (uv - uPaperRect.xy) / uPaperRect.zw;
    vec2 p = (uv - uPhotoRect.xy) / uPhotoRect.zw;
    float dye = texture(uDye, uv).r;
    vec2 texel = 1.0 / vec2(textureSize(uDye, 0));
    float dx = texture(uDye, uv + vec2(texel.x, 0)).r - texture(uDye, uv - vec2(texel.x, 0)).r;
    float dy = texture(uDye, uv + vec2(0, texel.y)).r - texture(uDye, uv - vec2(0, texel.y)).r;
    vec3 n = normalize(vec3(-vec2(dx, dy) * float(${PRINT.normalStrength}), 1));
    float wet = smoothstep(${PRINT.wetLow}, ${PRINT.wetHigh}, dye);
    vec3 lit = inside(paper) ? vec3(1) : vec3(${PRINT.litBackground});
    float paperLum = 1.0;
    if (inside(p)) {
      lit = samplePhoto(uPhoto, p);
      vec3 rgb = samplePhoto(uPhoto, p + n.xy * ${PRINT.refraction} * wet);
      vec2 state = texture(uState, p).rg;
      float tone = printTone(rgb, state.g);
      paperLum = mix(1.0, tone, exposure(tone, state.r, p));
    }
    vec2 delta = uv - vec2(${PRINT.lightPosition});
    float falloff = 1.0 / (1.0 + float(${PRINT.falloff}) * dot(delta, delta));
    float lum = inside(paper) ? pow(paperLum * falloff, ${PRINT.paperGamma}) : ${PRINT.trayLuminance} * falloff;
    vec3 lightDir = normalize(vec3(-delta, ${PRINT.lightHeight}));
    vec3 halfVector = normalize(lightDir + vec3(0, 0, 1));
    float specular = pow(max(dot(n, halfVector), 0.0), float(${PRINT.specularPower})) * ${PRINT.specularStrength} * wet;
    float stain = smoothstep(0.0, ${PRINT.wetLow}, dye) * (1.0 - smoothstep(${PRINT.wetLow}, ${PRINT.edgeEnd}, dye));
    lum *= mix(1.0, ${PRINT.wetBrightness}, wet) * (1.0 - stain * ${PRINT.stainStrength});
    float grain = (hash(gl_FragCoord.xy + floor(uTime * float(${PRINT.grainRate}))) - 0.5) * ${PRINT.grainAmplitude};
    vec3 dark = vec3(${PRINT.safelight}) * max(0.0, lum + specular + grain);
    color = vec4(mix(mix(dark, vec3(1), uFlash), lit, uLight), 1);
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.development = gpu.program(developShader);
    this.display = gpu.program(displayShader);
    this.solarization = gpu.program(flashShader);
    this.photo = null;
    this.read = this.write = null;
  }

  setPhoto(bitmap) {
    const gl = this.gpu.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error('Could not create photograph texture.');
    try {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not upload photograph.');
    } catch (error) {
      gl.deleteTexture(texture);
      throw error;
    }
    gl.deleteTexture(this.photo);
    this.photo = texture;
    const scale = PRINT.stateLongSide / Math.max(bitmap.width, bitmap.height);
    this.width = Math.max(1, Math.round(bitmap.width * scale));
    this.height = Math.max(1, Math.round(bitmap.height * scale));
  }

  setSheet(saved = null) {
    if (!this.photo) throw new Error('Load a photograph before attaching a sheet.');
    this.read?.dispose();
    this.write?.dispose();
    this.read = saved || this.gpu.target(this.width, this.height);
    this.write = this.gpu.target(this.read.width, this.read.height);
    if (!saved) this.gpu.clear(this.read);
  }

  takeSheet() {
    const saved = this.read;
    this.write?.dispose();
    this.read = this.write = null;
    return saved;
  }

  dropSheet(saved) {
    saved?.dispose();
  }

  develop(dye, dt, layout) {
    this.gpu.draw(this.development, this.write, {
      uState: this.read.texture, uDye: dye, uDt: dt, uPhotoRect: uvRect(layout.photo, layout)
    });
    [this.read, this.write] = [this.write, this.read];
  }

  flash() {
    this.gpu.draw(this.solarization, this.write, { uPhoto: this.photo, uState: this.read.texture });
    [this.read, this.write] = [this.write, this.read];
  }

  draw(dye, layout, options = {}) {
    this.gpu.draw(this.display, null, {
      uPhoto: this.photo, uState: this.read.texture, uDye: dye, uTime: options.time ?? 0,
      uFlash: options.flash ?? 0, uLight: options.light ?? 0,
      uPaperRect: uvRect(layout.paper, layout), uPhotoRect: uvRect(layout.photo, layout)
    });
  }

  dispose() {
    this.read?.dispose();
    this.write?.dispose();
    this.gpu.gl.deleteTexture(this.photo);
  }
}
