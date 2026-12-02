import { Atmosphere } from './atmosphere.js';
import { Reflection } from './reflection.js';
import { CLOTH_MESH, DRAPE, panelNear } from './camera.js';
import { REFLECTION, SPACE } from './config.js';

const {columns, rows} = CLOTH_MESH;
const fullPhoto = [0, 0, 1, 1];

const vertex = `#version 300 es
  uniform mat4 uViewProjection, uModel;
  uniform vec2 uSize, uPhases, uLag;
  uniform float uTime, uSway;
  out vec2 uv;
  ${DRAPE}
  void main() {
    int tri = gl_VertexID / 6, corner = gl_VertexID % 6;
    const vec2 corners[6] = vec2[6](vec2(0,0), vec2(0,1), vec2(1,0),
                                    vec2(1,0), vec2(0,1), vec2(1,1));
    uv = (vec2(tri % ${columns}, tri / ${columns}) + corners[corner]) / vec2(${columns}, ${rows});
    vec2 local = (uv - 0.5) * uSize * vec2(1, -1);
    float z = drape(uv, uTime, uPhases.x, uPhases.y, uSway, uLag, uSize.x);
    vec3 world = (uModel * vec4(local, z, 1)).xyz;
    gl_Position = uViewProjection * vec4(world, 1);
  }
`;

const faceShader = `
  uniform float uDistance, uFocusDistance, uSelected;
  uniform bool uHasState, uMirror;
  uniform vec4 uPhotoRect;
  uniform vec2 uSize;
  uniform sampler2D uPhoto, uState;
  void main() {
    if (uDistance >= 14.0) { color = vec4(0.0,0.0,0.0,1.0); return; }
    float b = clamp((abs(uDistance-uFocusDistance)-2.0)/6.0, 0.0, 1.0);
    vec2 photoUV = uPhotoRect.xy + uv*uPhotoRect.zw;
    vec3 rgb = texture(uPhoto, photoUV, b*float(${SPACE.blur})).rgb;
    float developed = uHasState ? texture(uState,uv).g : 1.0;
    float monochrome = smoothstep(0.72,1.0,uSelected)*(1.0-developed);
    vec3 photo = mix(rgb, vec3(dot(rgb,vec3(0.2126,0.7152,0.0722))), monochrome);
    // A single scalar preserves channel ratios across the whole photograph.
    float gain = (1.0-0.75*smoothstep(3.0,9.0,uDistance))
               * (1.0-smoothstep(9.0,14.0,uDistance));
    // In the mirror attachment only, alpha records distance to the foot
    // of the reflected photograph. The real photograph is always opaque.
    color = vec4(photo*gain, uMirror ? clamp((1.0-uv.y)*uSize.y/3.0,0.0,1.0) : 1.0);
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.space = new Atmosphere(gpu);
    this.face = gpu.program(faceShader, vertex);
    this.reflection = REFLECTION ? new Reflection(gpu) : null;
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

  setFocused(id, bitmap, region = fullPhoto) {
    this.releaseFocused();
    this.focused = {id, texture: this.upload(bitmap), region};
  }

  releaseFocused() {
    if (this.focused) this.gpu.gl.deleteTexture(this.focused.texture);
    this.focused = null;
  }

  draw(scene, prints, developer) {
    const {gl} = this.gpu;
    const {viewProjection: vp, eye, selectedId, focusDistance, focus, light} = scene;
    const visible = [];
    for (const p of prints) {
      const m = p.model;
      const depth = vp[3]*m[12] + vp[7]*m[13] + vp[11]*m[14] + vp[15];
      const distance = Math.hypot(m[12]-eye[0], m[13]-eye[1], m[14]-eye[2]);
      const selected = p.id === selectedId;
      if (!panelNear(p,depth,focusDistance,focus) || (light >= 1 && !selected)) continue;
      const focused = selected && this.focused?.id === p.id ? this.focused : null;
      const photo = focused?.texture || this.photos.get(p.id);
      if (!photo) continue;
      const state = selected ? developer.texture(p) : null;
      visible.push({
        uModel:m, uSize:[p.width,p.height], uPhases:[p.phase,p.phase2], uSway:scene.reduced ? 0 : p.sway,
        uPhotoRect:focused?.region || fullPhoto, uLag:p.lag, uDistance:distance, uFocusDistance:focusDistance, uTime:scene.reduced ? 0 : scene.time,
        uSelected:selected ? p.focus : 0, uPhoto:photo, uState:state || photo, uHasState:Boolean(state)
      });
    }

    const drawPanels = (target, viewProjection, mirror) => {
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      for (const panel of visible) {
        if (mirror && panel.uDistance >= 14) continue;
        this.gpu.draw(this.face, target, {...panel, uViewProjection:viewProjection, uMirror:mirror},
          gl.TRIANGLES, 6*columns*rows);
      }
    };

    this.space.draw(scene);
    if (this.reflection && light < 1) this.reflection.draw(scene, drawPanels);
    drawPanels(null, vp, false);
    // Developer updates are fullscreen draws into color-only textures.
    gl.disable(gl.DEPTH_TEST);
  }

  dispose() {
    this.releaseFocused();
    for (const texture of this.photos.values()) this.gpu.gl.deleteTexture(texture);
    this.photos.clear();
    this.reflection?.dispose();
  }
}
