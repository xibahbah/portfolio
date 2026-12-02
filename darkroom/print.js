import { PRINT, SAFELIGHTS, SAFELIGHT_PRESET } from './config.js';

// Fit the full-resolution color print inside the viewport.
export function paperLayout(width, height, photoWidth, photoHeight) {
  const aspect = photoWidth / photoHeight;
  const inset = PRINT.border;
  const heightPerWidth = (1 - 2 * inset) / aspect + 2 * inset;
  const paperWidth = Math.min(height * PRINT.paperHeight / heightPerWidth, width * PRINT.maxPaperWidth);
  const paperHeight = paperWidth * heightPerWidth;
  const border = paperWidth * inset;
  const x = (width - paperWidth) / 2;
  const y = (height - paperHeight) / 2;
  return {
    width, height,
    paper: { x, y, width: paperWidth, height: paperHeight },
    photo: { x: x + border, y: y + border, width: paperWidth - 2 * border, height: paperHeight - 2 * border }
  };
}

// Atlas row zero, state row zero and DOM rectangles all start at the top.
// Only the viewport framebuffer and the fluid fields have a bottom-left origin.
function screenRect(rect, layout) {
  return [rect.x / layout.width, rect.y / layout.height,
    rect.width / layout.width, rect.height / layout.height];
}

function sheetUniforms(layout) {
  return { uSheet: screenRect(layout.paper, layout), uClip: screenRect(layout.clip, layout) };
}

const coordinates = `
  uniform vec4 uSheet, uClip;
  vec2 flipY(vec2 p) { return vec2(p.x, 1.0 - p.y); }
  bool inside(vec2 p, vec4 rect) {
    return all(greaterThanEqual(p, rect.xy)) && all(lessThan(p, rect.xy + rect.zw));
  }
  bool visible(vec2 screen) {
    return inside(screen, vec4(0, 0, 1, 1)) && inside(screen, uClip);
  }
`;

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
  uniform highp sampler2D uState, uDye;
  uniform float uDt;
  ${coordinates}
  void main() {
    // A direct fetch preserves off-screen pixels through every ping-pong swap.
    vec2 state = texelFetch(uState, ivec2(gl_FragCoord.xy), 0).rg;
    vec2 screen = uSheet.xy + uv * uSheet.zw;
    if (visible(screen)) {
      float dye = texture(uDye, flipY(screen)).r;
      state.r = min(1.0, state.r + dye * ${PRINT.developmentRate} * uDt);
    }
    color = vec4(state, 0, 1);
  }
`;

const flashShader = `
  uniform highp sampler2D uAtlas, uState;
  ${coordinates}
  ${tones}
  void main() {
    vec2 state = texelFetch(uState, ivec2(gl_FragCoord.xy), 0).rg;
    if (visible(uSheet.xy + uv * uSheet.zw)) {
      float tone = printTone(texture(uAtlas, uv).rgb, state.g);
      float p = exposure(tone, state.r, uv);
      state.g = min(1.0, state.g + (1.0 - p) * ${PRINT.solarIncrement});
      state.r = min(1.0, state.r + ${PRINT.flashDevelopment});
    }
    color = vec4(state, 0, 1);
  }
`;

const finishShader = `
  uniform highp sampler2D uState;
  uniform vec4 uFrame;
  ${coordinates}
  void main() {
    vec2 state = texelFetch(uState, ivec2(gl_FragCoord.xy), 0).rg;
    if (inside(uv, uFrame)) state.r = 1.0;
    color = vec4(state, 0, 1);
  }
`;

const displayShader = `
  uniform highp sampler2D uAtlas, uState, uDye;
  uniform float uTime, uFlash;
  uniform vec3 uInk, uPaper, uLight, uTray;
  ${coordinates}
  ${tones}
  void main() {
    vec2 screen = flipY(uv);
    if (!visible(screen) || !inside(screen, uSheet)) {
      color = vec4(mix(uTray, vec3(1), uFlash), 1);
      return;
    }
    vec2 p = (screen - uSheet.xy) / uSheet.zw;
    float dye = texture(uDye, uv).r;
    vec2 texel = 1.0 / vec2(textureSize(uDye, 0));
    float dx = texture(uDye, uv + vec2(texel.x, 0)).r - texture(uDye, uv - vec2(texel.x, 0)).r;
    float dy = texture(uDye, uv + vec2(0, texel.y)).r - texture(uDye, uv - vec2(0, texel.y)).r;
    vec3 n = normalize(vec3(-vec2(dx, dy) * float(${PRINT.normalStrength}), 1));
    float wet = smoothstep(${PRINT.wetLow}, ${PRINT.wetHigh}, dye);

    // Alpha masks out the gutters and the unprinted area around fitted photos.
    // Offset Y in sheet space and compensate for tall mobile layouts.
    vec4 source = texture(uAtlas, p);
    vec2 atlasSize = vec2(textureSize(uAtlas, 0));
    vec2 offset = vec2(n.x, -n.y * atlasSize.x / atlasSize.y) * ${PRINT.refraction} * wet;
    vec4 shifted = texture(uAtlas, p + offset);
    vec3 rgb = mix(source.rgb, shifted.rgb, shifted.a);
    vec2 state = texture(uState, p).rg;
    float tone = printTone(rgb, state.g);
    float paperLum = mix(1.0, tone, exposure(tone, state.r, p) * source.a);

    vec2 delta = uv - vec2(${PRINT.lightPosition});
    float falloff = 1.0 / (1.0 + float(${PRINT.falloff}) * dot(delta, delta));
    vec3 base = mix(uInk, uPaper, paperLum) * uLight * mix(${PRINT.ambient}, 1.0, falloff);
    vec3 lightDir = normalize(vec3(-delta, ${PRINT.lightHeight}));
    vec3 halfVector = normalize(lightDir + vec3(0, 0, 1));
    float specular = pow(max(dot(n, halfVector), 0.0), float(${PRINT.specularPower})) * ${PRINT.specularStrength} * wet;
    float edge = smoothstep(0.0, ${PRINT.wetLow}, dye) * (1.0 - smoothstep(${PRINT.wetLow}, ${PRINT.edgeEnd}, dye));
    float stain = min(${PRINT.wetDarkening}, wet * ${PRINT.wetDarkening} + edge * ${PRINT.stainStrength});
    base *= 1.0 - stain * (1.0 - paperLum);
    float grain = (hash(gl_FragCoord.xy + floor(uTime * float(${PRINT.grainRate}))) - 0.5) * ${PRINT.grainAmplitude};
    vec3 lit = mix(base, uLight, specular) + grain * uLight;
    color = vec4(mix(lit, vec3(1), uFlash), 1);
  }
`;

function equalFrames(a, b) {
  return a.length === b.length && a.every(({id, cell}, i) => {
    const other = b[i].cell;
    return id === b[i].id && cell.x === other.x && cell.y === other.y &&
      cell.width === other.width && cell.height === other.height;
  });
}

function bounds(cell, target) {
  return [
    Math.round(cell.x * target.width), Math.round(cell.y * target.height),
    Math.round((cell.x + cell.width) * target.width),
    Math.round((cell.y + cell.height) * target.height)
  ];
}

// Reprint each existing frame in its new position when the number of columns changes.
function remap(gl, source, oldFrames, target, frames) {
  const oldCells = new Map(oldFrames.map(frame => [frame.id, frame.cell]));
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source.fbo);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.fbo);
  for (const frame of frames) {
    const cell = oldCells.get(frame.id);
    if (!cell) continue;
    gl.blitFramebuffer(...bounds(cell, source), ...bounds(frame.cell, target), gl.COLOR_BUFFER_BIT, gl.LINEAR);
  }
  if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not remap the contact sheet.');
}

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.development = gpu.program(developShader);
    this.solarization = gpu.program(flashShader);
    this.completion = gpu.program(finishShader);
    this.display = gpu.program(displayShader);
    this.read = this.write = null;
    this.frames = [];
    this.atlasWidth = this.atlasHeight = 0;
    const gl = gpu.gl;
    this.atlas = gl.createTexture();
    if (!this.atlas) throw new Error('Could not create the contact sheet.');
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setAtlas(canvas, frames, savedTarget = null, savedFrames = null) {
    const gl = this.gpu.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (this.atlasWidth === canvas.width && this.atlasHeight === canvas.height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      this.atlasWidth = canvas.width;
      this.atlasHeight = canvas.height;
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not upload the contact sheet.');

    const scale = PRINT.stateLongSide / Math.max(canvas.width, canvas.height);
    const width = Math.max(1, Math.round(canvas.width * scale));
    const height = Math.max(1, Math.round(canvas.height * scale));
    const source = savedTarget || this.read;
    const previous = savedTarget ? savedFrames || frames : this.frames;
    const same = source && width === source.width && height === source.height && equalFrames(previous, frames);
    if (same && source === this.read) return;
    if (this.read !== source) this.read?.dispose();
    this.write?.dispose();
    this.read = same ? source : this.gpu.target(width, height);
    if (source && !same) {
      remap(gl, source, previous, this.read, frames);
      source.dispose();
    }
    this.write = this.gpu.target(width, height);
    this.frames = frames;
  }

  reset() {
    this.gpu.clear(this.read);
    this.gpu.clear(this.write);
  }

  update(program, uniforms) {
    this.gpu.draw(program, this.write, {uState: this.read.texture, ...uniforms});
    [this.read, this.write] = [this.write, this.read];
  }

  develop(dye, dt, layout) {
    this.update(this.development, {uDye: dye, uDt: dt, ...sheetUniforms(layout)});
  }

  flash(layout) {
    this.update(this.solarization, {uAtlas: this.atlas, ...sheetUniforms(layout)});
  }

  finish({cell}) {
    this.update(this.completion, {uFrame: [cell.x, cell.y, cell.width, cell.height]});
  }

  draw(dye, layout, {time = 0, flash = 0, preset = SAFELIGHT_PRESET} = {}) {
    const lamp = SAFELIGHTS[preset] || SAFELIGHTS.amber;
    this.gpu.draw(this.display, null, {
      uAtlas: this.atlas, uState: this.read.texture, uDye: dye,
      uTime: time, uFlash: flash, ...sheetUniforms(layout),
      uPaper: lamp.paper, uInk: lamp.ink, uLight: lamp.light, uTray: lamp.tray
    });
  }

  dispose() {
    this.read?.dispose();
    this.write?.dispose();
    this.gpu.gl.deleteTexture(this.atlas);
  }
}
