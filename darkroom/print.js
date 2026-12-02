import { Lettering } from './lettering.js';
import { Atmosphere } from './atmosphere.js';
import { Reflection } from './reflection.js';
import { CLOTH_MESH, DRAPE, FIELD, panelNear } from './camera.js';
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
  uniform float uDistance, uFocusDistance, uSaturation, uGain;
  uniform bool uHasState, uMirror;
  uniform vec4 uPhotoRect;
  uniform vec2 uSize;
  uniform sampler2D uPhoto, uState;
  void main() {
    float b = clamp((abs(uDistance-uFocusDistance)-2.0)/6.0, 0.0, 1.0);
    vec2 photoUV = uPhotoRect.xy + uv*uPhotoRect.zw;
    // At grazing angles, anisotropy can still mix sub-pixel stripes
    // from mip 0 into mip 1. Account for the skewed pixel footprint
    // without touching the LOD of a face-on or magnified photograph.
    vec2 texels = vec2(textureSize(uPhoto,0));
    vec2 dx = dFdx(photoUV)*texels, dy = dFdy(photoUV)*texels;
    float area = abs(dx.x*dy.y-dx.y*dy.x);
    float skew = (dot(dx,dx)+dot(dy,dy))/max(area,1e-8);
    float oblique = 0.5*smoothstep(2.08,2.46,skew)*smoothstep(1.0,2.0,area);
    vec3 rgb = texture(uPhoto, photoUV, max(oblique,b*float(${SPACE.blur}))).rgb;
    // No arrival threshold. The empty developer mask is neutral from
    // the first frame of the flight. Wet areas recover the original RGB.
    float saturation = uHasState ? texture(uState,uv).g : uSaturation;
    vec3 mono = vec3(dot(rgb,vec3(0.2126,0.7152,0.0722)));
    vec3 photo = mix(mono,rgb,saturation);
    // A single scalar preserves channel ratios across the whole photograph.
    float gain = (1.0-0.75*smoothstep(3.0,9.0,uDistance))
               * (1.0-smoothstep(9.0,14.0,uDistance));
    // The premultiplied edge spans 1.5 physical pixels, independent
    // of distance, rotation and DPR. Nothing modulates interior coverage.
    vec2 edge = min(uv,1.0-uv)/max(fwidth(uv),vec2(1e-6));
    float coverage = smoothstep(-0.35,1.15,min(edge.x,edge.y));
    // In the mirror only, store distance above the panel base for blur.
    float a = uMirror ? clamp((1.0-uv.y)*uSize.y/3.0,0.0,1.0) : coverage;
    color = vec4(photo*gain*uGain*coverage,a);
  }
`;

export class Print {
  constructor(gpu) {
    this.gpu = gpu;
    this.space = new Atmosphere(gpu);
    this.face = gpu.program(faceShader, vertex);
    this.reflection = REFLECTION ? new Reflection(gpu) : null;
    this.letters = new Lettering(gpu,bitmap => this.upload(bitmap));
    this.positions = new Float32Array(4*(FIELD.ahead+1));
    this.colors = new Float32Array(this.positions.length);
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
    const {anisotropy, maxAnisotropy} = this.gpu;
    if (anisotropy) {
      gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,maxAnisotropy);
    }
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
    const visible = [], items = [];
    this.positions.fill(0);
    this.colors.fill(0);
    for (const p of prints) {
      if (p.visible === false) continue;
      const m = p.model;
      const depth = vp[3]*m[12] + vp[7]*m[13] + vp[11]*m[14] + vp[15];
      const distance = Math.hypot(m[12]-eye[0], m[13]-eye[1], m[14]-eye[2]);
      const selected = p.id === selectedId;
      const recede = Math.max(0,focus-p.focus);
      if (!panelNear(p,depth,focusDistance,focus) || (recede >= 1 && !selected)) continue;
      const focused = selected && this.focused?.id === p.id ? this.focused : null;
      const photo = focused?.texture || this.photos.get(p.id);
      if (!photo) continue;
      const state = selected ? developer.texture(p) : null;
      const leak = p.opened ? 1 : p.leak || 0;
      const far = Math.min(1,Math.max(0,(FIELD.ahead-(p.slot ?? 0))*2));
      const gain = selected ? 1 : far*far*(3-2*far)*(1-recede*recede*(3-2*recede));
      // A separate set of light sources is used by the water and particles.
      const at = items.length*4;
      if (at < this.positions.length) {
        this.positions.set([m[12],m[13],m[14],p.width],at);
        const tint = state ? Number(developer.completed) : leak;
        const hue = p.dominant || [1,1,1];
        for (let k = 0; k < 3; k++) this.colors[at+k] = 1 + tint*(hue[k]-1);
        this.colors[at+3] = gain;
      }
      items.push(p);
      visible.push({
        depth, uGain:gain, uSaturation:leak,
        uModel:m, uSize:[p.width,p.height], uPhases:[p.phase,p.phase2], uSway:scene.reduced ? 0 : p.sway,
        uPhotoRect:focused?.region || fullPhoto, uLag:p.lag, uDistance:distance, uFocusDistance:focusDistance, uTime:scene.reduced ? 0 : scene.time,
        uPhoto:photo, uState:state || photo, uHasState:Boolean(state)
      });
    }

    const sources = {'uPanel[0]':this.positions,'uColor[0]':this.colors};
    const marks = this.letters.place(scene,items);
    visible.sort((a,b) => b.depth-a.depth);
    const drawPanels = (target, viewProjection, mirror) => {
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      if (!mirror) {
        this.letters.draw(target,viewProjection,marks,false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.depthMask(true);
      for (const panel of visible) {
        if (mirror && panel.uDistance >= 14) continue;
        this.gpu.draw(this.face, target, {...panel, uViewProjection:viewProjection, uMirror:mirror},
          gl.TRIANGLES, 6*columns*rows);
      }
      if (mirror) this.letters.draw(target,viewProjection,marks,true);
    };

    this.space.draw(scene,sources);
    if (this.reflection && light < 1) this.reflection.draw(scene,drawPanels,sources);
    drawPanels(null, vp, false);
    // Developer updates are fullscreen draws into color-only textures.
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  dispose() {
    this.releaseFocused();
    for (const texture of this.photos.values()) this.gpu.gl.deleteTexture(texture);
    this.photos.clear();
    this.letters.dispose();
    this.reflection?.dispose();
  }
}
