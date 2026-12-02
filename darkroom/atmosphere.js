import { FIELD } from './camera.js';
import { PRINT, SPACE } from './config.js';

// These functions are included in the space and water programs only.
export const grain = `
  float grain(float t) {
    vec3 p = fract(vec3(gl_FragCoord.xy, floor(t*18.0))*vec3(.1031,.1030,.0973));
    p += dot(p, p.yzx + 33.33);
    return float(${SPACE.grain})*(2.0*fract((p.x+p.y)*p.z)-1.0);
  }
`;
export const lighting = `
  const int sources = ${FIELD.ahead+1};
  uniform vec4 uPanel[sources], uColor[sources];
`;
const background = `
  uniform float uLight, uTime;
  ${grain}
  void main() {
    float corner = smoothstep(0.0, 0.707107, length(uv - 0.5));
    vec3 dark = vec3((5.0/255.0) * (1.0 - 0.03 * corner));
    color = vec4(mix(dark + grain(uTime), vec3(${PRINT.litBackground}), uLight), 1.0);
  }
`;

const points = `#version 300 es
  uniform mat4 uViewProjection;
  uniform vec3 uEye;
  uniform vec2 uScreen;
  uniform float uTime, uLight;
  out vec2 uv;
  out float alpha;
  ${lighting}
  vec3 hash3(float seed) {
    vec3 p = fract(seed * vec3(.1031, .1030, .0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yzz) * p.zyx);
  }
  void main() {
    vec3 jitter = hash3(float(gl_InstanceID) + 1.0);
    vec3 rnd = hash3(float(gl_InstanceID) + 38.0);
    vec3 span = vec3(5.6*max(1.0, uScreen.x/uScreen.y),
                     6.4*max(1.0, uScreen.y/uScreen.x), 12.0);
    vec3 drift = 0.04*sin(jitter.yzx*9.0 + uTime*0.2) + vec3(0.0,uTime*0.022,0.0);
    vec3 box = mod(jitter*span + drift - uEye, span);
    vec3 world = box + uEye - span*vec3(0.5,0.5,1.0);
    gl_Position = uViewProjection * vec4(world,1);
    gl_PointSize = mix(1.0, 2.0, rnd.x);
    vec3 edge = min(box, span-box);
    float proximity = 0.0;
    for (int i=0; i<sources; i++) {
      vec3 delta = abs(world - uPanel[i].xyz);
      delta.xy = max(vec2(0),delta.xy-vec2(uPanel[i].w,1.0)*0.5);
      proximity = max(proximity,uColor[i].a*(1.0-smoothstep(0.0,1.0,length(delta))));
    }
    alpha = mix(0.06 + 0.07*rnd.y,0.25,proximity) * (1.0-uLight)
      * smoothstep(0.0,0.35,min(edge.x,min(edge.y,edge.z)));
    uv = vec2(0);
  }
`;

const speck = `
  in float alpha;
  void main() {
    vec2 q = gl_PointCoord*2.0-1.0;
    float coverage = 1.0 - smoothstep(0.35,1.0,dot(q,q));
    color = vec4(vec3(0.84), alpha*coverage);
  }
`;

export class Atmosphere {
  constructor(gpu) {
    this.gpu = gpu;
    this.background = gpu.program(background);
    this.particles = gpu.program(speck,points);
  }

  draw(scene,sources) {
    const {gl} = this.gpu;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.gpu.draw(this.background, null, {uLight: scene.light, uTime:scene.reduced ? 0 : scene.time});
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    if (scene.light >= 1) return;
    // Draw specks before the opaque water and photographs. Test depth but
    // leave the depth buffer clear so even a near speck cannot mark an image.
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.gpu.draw(this.particles, null, {
      ...sources, uViewProjection:scene.viewProjection, uEye:scene.eye, uLight:scene.light,
      uTime:scene.reduced ? 0 : scene.time, uScreen:[gl.drawingBufferWidth,gl.drawingBufferHeight]
    }, gl.POINTS, 1, SPACE.particles);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }
}
