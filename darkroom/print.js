import { Atmosphere, atmosphere } from './atmosphere.js';
import { EXPOSURE } from './developer.js';
import { PRINT, SAFELIGHTS, SAFELIGHT_PRESET, SPACE } from './config.js';

const material = SAFELIGHTS[SAFELIGHT_PRESET];
const inset = 2 * PRINT.border;

export function paperAspect(photoAspect) {
  return photoAspect <= 1 ?
    1 / ((1 - inset) / photoAspect + inset) :
    (1 - inset) * photoAspect + inset;
}

const columns = 16, rows = 20;

const vertex = `#version 300 es
  uniform mat4 uViewProjection, uModel;
  uniform vec2 uSize, uPhases;
  uniform float uTime, uSway;
  out vec2 uv;
  out vec3 world, normal;
  out float depth;
  void main() {
    int tri = gl_VertexID / 6, corner = gl_VertexID % 6;
    // Top-left UV with counterclockwise triangles when seen from the front.
    const vec2 corners[6] = vec2[6](vec2(0,0), vec2(0,1), vec2(1,0),
                                    vec2(1,0), vec2(0,1), vec2(1,1));
    uv = (vec2(tri % ${columns}, tri / ${columns}) + corners[corner]) / vec2(${columns}, ${rows});
    float w1 = uv.y * 2.2 + uTime * 0.60 + uPhases.x;
    float w2 = uv.x * 3.1 + uTime * 0.45 + uPhases.y;
    float swell = (sin(w1) * 0.025 + sin(w2) * 0.012) * uSway;
    vec2 local = (uv - 0.5) * uSize * vec2(1, -1);
    world = (uModel * vec4(local, swell, 1)).xyz;
    vec2 slope = vec2(0.0372 * cos(w2), -0.055 * cos(w1)) * uSway / uSize;
    normal = mat3(uModel) * normalize(vec3(-slope, 1));
    gl_Position = uViewProjection * vec4(world, 1);
    depth = gl_Position.w;
  }
`;

const faceShader = `
  ${atmosphere}
  ${EXPOSURE}
  in vec3 world, normal;
  in float depth;
  uniform vec3 uEye;
  uniform vec2 uSize, uLatent;
  uniform float uSelected, uVisible;
  uniform bool uHasState;
  uniform float uFixed;
  uniform sampler2D uPhoto, uState;

  void main() {
    vec2 screen = gl_FragCoord.xy / uScreen;
    float dist = length(world - uEye);
    float away = max(0.0, uFocus - uSelected);
    float b = clamp(abs(depth - uFocusDistance) / 3.0 + 0.75 * away, 0.0, 1.0);
    float shortSide = min(uSize.x, uSize.y);
    vec2 edge = min(uv, 1.0 - uv) * uSize;
    float d = min(edge.x, edge.y);
    float aa = max(fwidth(d), 0.00001);
    float blur = 0.095 * shortSide * b*b;
    float opacity = smoothstep(0.0, aa + blur, d) * uVisible;
    if (opacity < 0.004) discard;

    vec3 state = vec3(0, uLatent);
    vec2 gradient = vec2(0);
    if (uHasState) {
      state = texture(uState, uv).rgb;
      if (uFixed < 1.0) {
        vec2 h = 1.0 / vec2(textureSize(uState, 0));
        gradient = vec2(texture(uState, uv + vec2(h.x, 0)).r - texture(uState, uv - vec2(h.x, 0)).r,
                        texture(uState, uv + vec2(0, h.y)).r - texture(uState, uv - vec2(0, h.y)).r);
      }
    }
    gradient *= 1.0 - uFixed;
    float wet = state.r * (1.0 - uFixed);
    float border = shortSide * ${PRINT.border};
    vec2 photoUV = ((uv - 0.5) * uSize) / (uSize - 2.0 * border) + 0.5;
    vec2 texels = photoUV * vec2(textureSize(uPhoto, 0));
    float footprint = max(length(dFdx(texels)), length(dFdy(texels)));
    float lod = max(0.0, log2(max(footprint, 0.001))) + b * float(${SPACE.blur});
    vec3 rgb = textureLod(uPhoto, photoUV + gradient * 0.004, lod).rgb;
    float Lt = printTone(rgb, state.b);
    float p = mix(exposure(Lt, state.g, uv), 1.0, uFixed);
    float inner = gl_FrontFacing ? smoothstep(border - aa - blur, border + aa + blur, d) : 0.0;
    float ghost = mix(1.0, Lt, ${PRINT.ghost});
    float paperLum = mix(1.0, mix(ghost, Lt, p), inner);
    vec3 paper = mix(vec3(${material.ink}), vec3(${material.paper}), paperLum);

    // A moving caustic projected vertically from the surface. It stays in
    // the water's coordinate system as sheets tilt and flex through the light.
    vec2 projected = world.xz * vec2(0.43, 2.23) + uTime * vec2(0.014, -0.009);
    // Refract the downward projection slightly with depth. On upright,
    // focused sheets this keeps the light from forming straight stripes.
    projected += vec2(0.032, 0.057) *
      sin(world.y * vec2(4.2, 6.7) + 0.4*uTime + projected.yx * 5.0);
    float caustic = texture(uLightMap, fract(projected)).g;
    float height = smoothstep(-1.65, 1.65, world.y);
    vec3 n = normalize(gl_FrontFacing ? normal : -normal);
    float facing = max(0.0, dot(n, normalize(vec3(0.53, 1, 0.6))));
    float beam = texture(uLightMap, screen).r;
    float lighting = (1.10 + 0.37 * height + 0.40 * facing + 0.62 * beam)
                   * (1.0 + caustic * mix(0.10, 0.35, height));
    vec3 reflected = paper * lamp * lighting * (1.0 - 0.04 * wet);
    reflected += lamp * 0.5 * smoothstep(0.010, 0.062, length(gradient));
    reflected *= 1.0 - away * 0.65;

    float trans = transmission(dist);
    vec3 water = haze(screen, beam);
    vec3 fogged = mix(fogColor, reflected, trans)
                + (water - fogColor) * (1.0 - trans);
    vec3 lit = mix(vec3(1), rgb, inner);
    color = vec4(finish(fogged, lit, screen), opacity);
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.space = new Atmosphere(gpu);
    this.face = gpu.program(faceShader, vertex);
    this.photos = new Map();
    this.focused = null;
  }

  upload(bitmap, texture = null) {
    const gl = this.gpu.gl;
    texture = texture || gl.createTexture();
    if (!texture) throw new Error('Could not allocate a photograph.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Match the bitmap's first row to the top of the paper.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(texture);
      throw new Error('Could not upload the print.');
    }
    return texture;
  }

  setPhoto(id, bitmap) {
    this.photos.set(id, this.upload(bitmap, this.photos.get(id)));
  }

  setFocused(id, bitmap) {
    this.releaseFocused();
    this.focused = {id, texture: this.upload(bitmap)};
  }

  releaseFocused() {
    if (this.focused) this.gpu.gl.deleteTexture(this.focused.texture);
    this.focused = null;
  }

  draw(scene, prints, developer) {
    const {gl} = this.gpu;
    const {viewProjection: vp, eye, selectedId, focusDistance, focus, flash, light, fade} = scene;
    const shared = {
      uViewProjection: vp, uEye: eye, uTime: scene.reduced ? 0 : scene.time,
      uScreen: [gl.drawingBufferWidth, gl.drawingBufferHeight], uLightMap: this.space.map.texture,
      uFocusDistance: focusDistance, uFocus: focus, uFlash: flash, uFade: fade, uLight: light
    };
    this.space.draw(scene, shared);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    // Draw from far to near so soft, translucent edges reveal the next sheet.
    const visible = [];
    for (const p of prints) {
      const m = p.model;
      const z = vp[3] * m[12] + vp[7] * m[13] + vp[11] * m[14] + vp[15];
      const away = Math.max(0, focus - p.focus);
      const near = 1.76 + away * Math.max(0, focusDistance + 0.3 - 1.76);
      const x = Math.min(1, Math.max(0, (z - near) / 0.76));
      const visibility = p.focus + (1 - p.focus) * x*x*(3 - 2*x);
      if (z > 0 && z < 15 && visibility > 0.001) visible.push({p, z, visibility});
    }
    visible.sort((a, b) => b.z - a.z);
    for (const {p, visibility} of visible) {
      const focused = this.focused?.id === p.id && selectedId === p.id;
      const photo = focused ? this.focused.texture : this.photos.get(p.id);
      if (!photo) continue;
      const state = developer.texture(p);
      this.gpu.draw(this.face, null, {
        ...shared, uPhoto: photo, uState: state || photo, uHasState: Boolean(state),
        uSize: [p.width, p.height], uPhases: [p.phase, p.phase2], uSway: scene.reduced ? 0 : p.sway,
        uModel: p.model, uFixed: p.fixed, uLatent: [p.dev, p.solar], uSelected: p.focus,
        uVisible: visibility * (p.id === selectedId ? 1 : 1 - light)
      }, gl.TRIANGLES, 6 * columns * rows);
    }
    if (light < 0.999) this.space.drawParticles(scene, shared);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  dispose() {
    this.releaseFocused();
    for (const texture of this.photos.values()) this.gpu.gl.deleteTexture(texture);
    this.photos.clear();
    this.space.map.dispose();
  }
}
