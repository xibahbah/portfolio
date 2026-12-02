import { grain, lighting } from './atmosphere.js';
import { PRINT, REFLECTION, WATER } from './config.js';

// Reflect the scene in world space before projecting it through the real
// camera. This preserves the off-axis lens and the inspection camera tilt.
function reflectViewProjection(out, vp, height) {
  for (let i = 0; i < 4; i++) {
    out[i] = vp[i];
    out[4+i] = -vp[4+i];
    out[8+i] = vp[8+i];
    out[12+i] = vp[12+i] + 2*height*vp[4+i];
  }
  return out;
}

// The plane is real geometry. Rasterization supplies both the projected
// water coordinates and the correct depth without a fullscreen effect.
const waterVertex = `#version 300 es
  uniform mat4 uViewProjection;
  uniform vec3 uEye;
  uniform float uWidth;
  out vec2 uv;
  out vec2 surface;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    surface = uEye.xz + vec2((corner.x*2.0-1.0)*uWidth,
      mix(-float(${WATER.far}), 0.5, corner.y));
    vec4 clip = uViewProjection * vec4(surface.x, float(${WATER.height}), surface.y, 1);
    gl_Position = clip;
    uv = corner;
  }
`;

const waterFragment = `
  in vec2 surface;
  uniform vec2 uResolution, uPixel;
  uniform vec3 uEye, uLitBackground;
  uniform float uTime, uLight;
  uniform vec4 uWakes[6];
  uniform sampler2D uMirror;
  ${grain}
  ${lighting}

  vec2 hash2(vec2 p) {
    vec3 h = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    h += dot(h, h.yzx + 33.33);
    return fract((h.xx+h.yz)*h.zy);
  }
  vec2 noise(vec2 p) {
    vec2 c = floor(p), s = fract(p);
    s = s*s*(3.0-2.0*s);
    return mix(mix(hash2(c), hash2(c+vec2(1,0)), s.x),
               mix(hash2(c+vec2(0,1)), hash2(c+vec2(1,1)), s.x), s.y)*2.0-1.0;
  }
  vec2 waveOffset() {
    vec2 p = surface*vec2(1.54, 10.3);
    vec2 n = (2.0*noise(p+vec2(0.11,-0.26)*uTime) +
              noise(2.0*p.yx + vec2(-0.38,0.15)*uTime + 13.7))/3.0;
    for (int i=0; i<6; i++) {
      vec4 source = uWakes[i];
      float age = uTime-source.z;
      if (source.w <= 0.0 || age < 0.0 || age > 2.8) continue;
      vec2 delta = surface-source.xy;
      float r = length(delta);
      float front = r-1.45*age;
      float envelope = exp(-front*front*4.7-age*1.2);
      n += delta/max(r,0.015)*sin(front*14.0)*envelope*source.w;
    }
    return float(${WATER.ripple})*n*vec2(1.0,0.40);
  }
  void main() {
    vec3 toEye = uEye-vec3(surface.x,float(${WATER.height}),surface.y);
    float distanceToEye = length(toEye);
    float reach = 1.0-smoothstep(7.8,float(${WATER.far}),distanceToEye);
    float toHorizon = abs(toEye.z-float(${WATER.far}))/max(0.0001,fwidth(toEye.z));
    float line = float(${WATER.horizon}) *
      (1.0-smoothstep(0.0,1.75*uPixel.y*uResolution.y,toHorizon));
    vec3 base = vec3(0.012+grain(uTime)+line);
    if (reach <= 0.0) {
      color = vec4(mix(base,uLitBackground,uLight),1);
      return;
    }
    vec2 coord = gl_FragCoord.xy/uResolution + waveOffset();
    // Mirror alpha carries the original surface distance to the panel's
    // lower edge, in three-world-unit increments. Blur grows from its base.
    vec4 source = texture(uMirror, coord);
    float radius = 0.55 + min(2.4, source.a*3.0)*3.25;
    vec2 kernel = radius*uPixel*vec2(1.15,0.66);
    vec3 mirror = source.rgb * 0.28;
    const vec2 taps[3] = vec2[3](vec2(.90,.05),vec2(-.42,.82),vec2(-.46,-.78));
    for (int i = 0; i<3; i++) {
      vec2 offset = kernel*taps[i];
      mirror += .12*(texture(uMirror,coord+offset).rgb + texture(uMirror,coord-offset).rgb);
    }
    float cosTheta = clamp(toEye.y/distanceToEye,0.0,1.0);
    float fresnel = 0.70 + 0.30*pow(1.0-cosTheta,5.0);
    vec3 reflected = mirror*float(${WATER.brightness})*fresnel*reach;
    // Soft pools sit directly under and a little in front of each print.
    // They and the horizon are confined to this plane by the depth buffer.
    vec3 spill = vec3(0);
    for (int i=0; i<sources; i++) {
      float width = uPanel[i].w;
      if (width<=0.0) continue;
      vec2 delta = surface - uPanel[i].xz - vec2(0,0.20);
      vec2 q = delta / vec2(width*0.75,0.38+0.28*width);
      spill += uColor[i].rgb*uColor[i].a*exp(-1.9*dot(q,q));
    }
    // Reserve contrast under the footer without a DOM overlay on any photo.
    float footer = smoothstep(24.0,108.0,gl_FragCoord.y/(uResolution.y*uPixel.y));
    vec3 water = base + mix(0.22,1.0,footer)*(reflected + float(${WATER.spill})*spill*reach);
    color = vec4(mix(water,uLitBackground,uLight),1);
  }
`;

export class Reflection {
  constructor(gpu) {
    this.gpu = gpu;
    this.plane = REFLECTION ? gpu.program(waterFragment,waterVertex) : null;
    this.target = null;
    this.matrix = new Float32Array(16);
    this.lastCamera = new Float32Array(16);
    this.capturedAt = -Infinity;
    this.wakes = new Float32Array(24);
    this.slot = 0;
    this.lastTouch = null;
    this.touchTime = this.wakeTime = -Infinity;
  }

  disturb(x,z,time,strength) {
    this.wakes.set([x,z,time,strength],4*this.slot);
    this.slot = (this.slot+1)%6;
  }

  updateWakes(scene) {
    if (scene.reduced) {
      this.wakes.fill(0);
      this.lastTouch = null;
      return;
    }
    const {time, waterPointer: p, eye, cameraSpeed} = scene;
    if (p && Math.hypot(p[0]-eye[0],p[2]-eye[2]) < WATER.far) {
      const travel = this.lastTouch ? Math.hypot(p[0]-this.lastTouch[0],p[2]-this.lastTouch[1]) : 0.5;
      if (!this.lastTouch || time-this.touchTime > (travel>0.065 ? 0.18 : 0.70)) {
        this.disturb(p[0],p[2],time,Math.min(2.0,0.78+1.7*travel));
        this.lastTouch = [p[0],p[2]];
        this.touchTime = time;
      }
    } else this.lastTouch = null;
    // Emit at the leading edge of the wake in the visible water. Once
    // deposited, each wave stays fixed in the world as the camera passes.
    if (Math.abs(cameraSpeed)>0.12 && time-this.wakeTime>0.28) {
      this.disturb(eye[0],eye[2]-4.9,time,Math.min(1.85,Math.abs(cameraSpeed)*0.40));
      this.wakeTime = time;
    }
  }

  draw(scene, drawMirrors, sources) {
    if (!this.plane || scene.light>=1) return;
    const {gl} = this.gpu;
    const width = Math.max(1,Math.ceil(gl.drawingBufferWidth/2));
    const height = Math.max(1,Math.ceil(gl.drawingBufferHeight/2));
    if (!this.target || width!==this.target.width || height!==this.target.height) {
      this.target?.dispose();
      this.target = this.gpu.target(width,height,{depth:true, bytes:true});
      this.capturedAt = -Infinity;
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    // In low quality a stationary view may reuse the slow fabric movement
    // for up to 1/30 s. World-space ripples still update on every frame.
    const now = performance.now(), vp = scene.viewProjection;
    const reuse = scene.lowQuality && !scene.selectedId && !scene.focus && !scene.light
      && Math.abs(scene.cameraSpeed) < 0.01 && now-this.capturedAt < 1000/30
      && vp.every((value,i) => value===this.lastCamera[i]);
    if (!reuse) {
      this.gpu.clear(this.target);
      drawMirrors(this.target,reflectViewProjection(this.matrix,vp,WATER.height),true);
      this.lastCamera.set(vp);
      this.capturedAt = now;
    }
    this.updateWakes(scene);
    this.gpu.draw(this.plane,null,{
      ...sources, uMirror: this.target.texture, uEye: scene.eye, uViewProjection: scene.viewProjection,
      uWidth: 2*WATER.far*Math.max(1,1/scene.viewProjection[0]),
      uResolution: [gl.drawingBufferWidth,gl.drawingBufferHeight], uPixel: [1/scene.width,1/scene.height],
      uTime: scene.reduced ? 0 : scene.time, 'uWakes[0]': this.wakes,
      uLight: scene.light, uLitBackground: PRINT.litBackground
    });
  }

  dispose() {
    this.target?.dispose();
    this.target = null;
  }
}
