import { Atmosphere, atmosphere } from './atmosphere.js';
import { CLOTH_MESH, DRAPE } from './camera.js';
import { ALPHA_FROM_LUMA, FABRIC, SPACE } from './config.js';

const {columns, rows} = CLOTH_MESH;

const vertex = `#version 300 es
  uniform mat4 uViewProjection, uModel;
  uniform vec2 uSize, uPhases, uLag;
  uniform float uTime, uSway;
  out vec2 uv;
  out vec3 world;
  out float depth;
  ${DRAPE}
  void main() {
    int tri = gl_VertexID / 6, corner = gl_VertexID % 6;
    const vec2 corners[6] = vec2[6](vec2(0,0), vec2(0,1), vec2(1,0),
                                    vec2(1,0), vec2(0,1), vec2(1,1));
    uv = (vec2(tri % ${columns}, tri / ${columns}) + corners[corner]) / vec2(${columns}, ${rows});
    vec2 local = (uv - 0.5) * uSize * vec2(1, -1);
    float z = drape(uv, uTime, uPhases.x, uPhases.y, uSway, uLag);
    world = (uModel * vec4(local, z, 1)).xyz;
    gl_Position = uViewProjection * vec4(world, 1);
    depth = gl_Position.w;
  }
`;

const faceShader = `
  ${atmosphere}
  in vec3 world;
  in float depth;
  uniform vec3 uEye;
  uniform float uSelected, uVisible, uFlash;
  uniform bool uHasState;
  uniform sampler2D uPhoto, uState;

  void main() {
    vec2 screen = gl_FragCoord.xy / uScreen;
    float dist = length(world - uEye);
    float away = max(0.0, uFocus - uSelected);
    float b = clamp(abs(depth - uFocusDistance) / 3.0 + 0.75*away, 0.0, 1.0);
    vec2 edge = min(uv, 1.0 - uv);
    float d = min(edge.x, edge.y);
    float feather = float(${FABRIC.edge}) + 0.07*b*b;
    float edgeAlpha = smoothstep(0.0, max(fwidth(d), feather), d);

    vec2 texels = uv * vec2(textureSize(uPhoto, 0));
    float footprint = max(length(dFdx(texels)), length(dFdy(texels)));
    float lod = max(0.0, log2(max(footprint, 0.001))) + b*float(${SPACE.blur});
    vec3 rgb = textureLod(uPhoto, uv, lod).rgb;
    const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
    float luminance = dot(rgb, luma);
    float coverage = ${ALPHA_FROM_LUMA ? 'smoothstep(0.02, 0.12, luminance)' : '1.0'};
    float opened = smoothstep(0.72, 1.0, uSelected);
    float alpha = mix(edgeAlpha*mix(coverage, 1.0, opened), 1.0, uLight) * uVisible;
    if (alpha < 0.001) discard;

    // The film itself emits its image. It blooms into its own colors in
    // the near field while the surrounding developer stays dark.
    float bloom = 1.0-smoothstep(2.1, 4.0, dist);
    // Intensity and attenuation act on light energy. Applying them to
    // gamma-encoded photo values would hide the darker fabric in the fog.
    vec3 linearPhoto = pow(rgb, vec3(2.2));
    vec3 emitted = mix(vec3(dot(linearPhoto, luma)), linearPhoto, mix(0.40, 1.0, bloom)) * mix(0.45, 1.0, bloom);
    float liquid = uHasState ? texture(uState, uv).g : 0.0;
    vec3 mono = vec3(mix(0.12, 0.80, luminance));
    emitted = mix(emitted, mix(pow(mono, vec3(2.2)), linearPhoto, liquid), opened);

    // A downward projection of moving light onto the draped fabric.
    vec2 projected = world.xz * vec2(0.43, 2.23) + uTime * vec2(0.014, -0.009);
    projected += vec2(0.032, 0.057)*sin(world.y * vec2(4.2, 6.7) + 0.4*uTime + projected.yx*5.0);
    float c = 0.72*texture(uLightMap, fract(projected)).a
            + 0.28*texture(uLightMap, fract(1.76*projected.yx + vec2(-0.012,0.017)*uTime)).a;
    float amplitude = 0.5*mix(0.10, 0.35, smoothstep(-1.65, 1.65, world.y));
    emitted *= (1.0 + c*amplitude) * (1.0 - 0.65*away);

    vec3 water = texture(uLightMap, screen).rgb;
    float trans = transmission(dist);
    vec3 film = (1.0-exp(-1.4*emitted*trans)) / (1.0-exp(-1.4));
    vec3 projectedLight = pow(max(film, vec3(0)), vec3(1.0/2.2));
    vec3 outRGB = finish(water*(1.0-trans), rgb, screen) +
      projectedLight*vignette(screen)*(1.0-uLight)*(1.0-uFade);
    // A brief photographic reversal follows the local white flash.
    // It never feeds back into the liquid mask or another fabric.
    float reversal = 2.4 * uFlash * (1.0-uFlash);
    vec3 solar = 1.0 - abs(2.0 * clamp(outRGB, 0.0, 1.0) - 1.0);
    color = vec4(mix(mix(outRGB, solar, reversal), vec3(1.0), uFlash), alpha);
  }
`;

const haloVertex = `#version 300 es
  uniform mat4 uViewProjection, uModel;
  uniform vec2 uSize;
  out vec2 uv;
  out float depth;
  void main() {
    uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 xy = (uv-0.5) * uSize * float(${FABRIC.haloScale});
    gl_Position = uViewProjection * uModel * vec4(xy, -0.08, 1);
    depth = gl_Position.w;
  }
`;

const haloShader = `
  ${atmosphere}
  uniform vec3 uDominant;
  uniform float uVisible;
  in float depth;
  void main() {
    vec2 q = (uv-0.5)*2.0;
    float r = dot(q,q);
    float gaussian = exp(-2.8*r) * (1.0-smoothstep(0.55, 1.0, r));
    float a = float(${FABRIC.haloAlpha}) * gaussian * uVisible *
      sqrt(transmission(depth)) * (1.0-uLight) * (1.0-uFade);
    color = vec4(uDominant * vignette(gl_FragCoord.xy/uScreen), a);
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.space = new Atmosphere(gpu);
    this.face = gpu.program(faceShader, vertex);
    this.halo = gpu.program(haloShader, haloVertex);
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
    // Match the bitmap's first row to the top of the fabric.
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
    this.space.sources(prints, scene, shared);
    this.space.draw(scene, shared);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    // Far-to-near blending lets deeper images, pools of color and particles
    // show through the unlit areas of the nearer fabric.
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
    let far = {plane:[0,0,1,-80], bounds:[80,80]};
    for (const {p, z, visibility} of visible) {
      const selected = p.id === selectedId;
      const focused = this.focused?.id === p.id && selected;
      const photo = focused ? this.focused.texture : this.photos.get(p.id);
      if (!photo) continue;
      const state = developer.texture(p);
      const m = p.model;
      const limit = 0.5 * (Math.abs(m[2]) * p.width + Math.abs(m[6]) * p.height);
      const plane = [m[8], m[9], m[10],
        m[8]*(m[12]-eye[0]) + m[9]*(m[13]-eye[1]) + m[10]*(m[14]-eye[2])];
      const section = {plane, bounds: [z-limit, z+limit]};
      this.space.drawParticles(scene, shared, section, far);
      far = section;
      const pose = {
        ...shared, uModel: m, uSize: [p.width,p.height], uPhases: [p.phase,p.phase2],
        uSway: scene.reduced ? 0 : p.sway, uLag: p.lag, uDominant: p.dominant,
        uVisible: visibility*(selected ? 1 : 1-light)
      };
      if (light < 1) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        this.gpu.draw(this.halo, null, pose);
      }
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.gpu.draw(this.face, null, {
        ...pose, uPhoto: photo, uState: state || photo, uHasState: Boolean(state),
        uSelected: p.focus, uFlash: selected ? flash : 0
      }, gl.TRIANGLES, 6 * columns * rows);
    }
    this.space.drawParticles(scene, shared, {plane:[0,0,1,0],bounds:[0,0]}, far);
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
