import { PRINT, REFLECTION, WATER } from './config.js';

const horizon = 14, rings = 8;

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
  out vec3 ray;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 surface = uEye.xz + vec2((corner.x*2.0-1.0)*uWidth,
      mix(-float(${horizon}), 0.5, corner.y));
    vec4 clip = uViewProjection * vec4(surface.x, float(${WATER.height}), surface.y, 1);
    ray = vec3(surface.x,float(${WATER.height}),surface.y)-uEye;
    gl_Position = clip;
    uv = corner;
  }
`;

const waterFragment = `
  in vec3 ray;
  uniform vec2 uResolution, uPixel;
  uniform vec3 uEye, uLitBackground;
  uniform float uTime, uLight, uSpillLod;
  uniform vec4 uWakes[${rings}];
  uniform highp sampler2D uMirror;
  const float TAU = 6.2831853;

  vec2 gradient(vec2 cell) {
    vec3 h = fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
    h += dot(h,h.yzx+33.33);
    return 2.0*fract((h.xx+h.yz)*h.zy)-1.0;
  }

  // Gradient noise and its analytic derivatives, with quintic interpolation.
  vec3 noiseSlope(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 s = f*f*f*(f*(6.0*f-15.0)+10.0);
    vec2 ds = 30.0*f*f*(1.0-f)*(1.0-f);
    vec2 a = gradient(i), b = gradient(i+vec2(1,0));
    vec2 c = gradient(i+vec2(0,1)), d = gradient(i+1.0);
    float x = dot(a,f), y = dot(b,f-vec2(1,0));
    float z = dot(c,f-vec2(0,1)), w = dot(d,f-1.0);
    vec2 g = mix(mix(a,b,s.x),mix(c,d,s.x),s.y);
    g += ds * vec2(mix(y-x,w-z,s.y),mix(z-x,w-y,s.x));
    return vec3(g,mix(mix(x,y,s.x),mix(z,w,s.x),s.y));
  }

  vec2 wave(vec2 p, float degrees, float wavelength, float slope, float speed) {
    vec2 dir = vec2(sin(radians(degrees)),cos(radians(degrees)));
    float cycles = (dot(p,dir)-speed*uTime)/wavelength;
    // Suppress unresolved crests before they alias at the far edge.
    float resolved = 1.0-smoothstep(.25,.50,fwidth(cycles));
    return dir*(slope*resolved*sin(TAU*cycles));
  }

  vec3 normalAt(vec2 p) {
    vec3 wind = noiseSlope(p*.25-vec2(.009,.018)*uTime);
    float strength = mix(.25,1.1,smoothstep(-.24,.24,wind.z));
    vec2 q = p + .075*wind.xy;
    vec2 slope = wave(p,-12.,1.8,.015,.058) + wave(p,18.,2.9,.015,.062);
    slope += strength*(wave(q,-39.,.45,.050,.22) + wave(q,6.,.31,.043,.17)
                     + wave(q,33.,.23,.037,.13) + wave(q,-24.,.16,.030,.10)
                     + .021*noiseSlope(p*3.7-vec2(.04,.28)*uTime).xy);
    for (int i=0; i<${rings}; i++) {
      vec4 wake = uWakes[i];
      float age = uTime-wake.z;
      if (wake.w<=0.0 || age<0.0 || age>=3.0) continue;
      vec2 delta = p-wake.xy;
      float r = length(delta), front = r-.6*age;
      if (abs(front)>.32) continue;
      float envelope = exp(-48.0*front*front)*(1.0-smoothstep(0.0,3.0,age));
      slope += delta/max(r,.02)*(.115*wake.w*envelope*sin(front*34.0));
    }
    return normalize(vec3(-slope.x,1.0,-slope.y));
  }

  void main() {
    vec3 V = normalize(ray);
    float distance = (float(${WATER.height})-uEye.y)/V.y;
    vec3 P = uEye + distance*V;
    float depth = uEye.z-P.z;
    float farEdge = float(${horizon});
    float reach = 1.0-smoothstep(11.5,farEdge,distance);
    float edgePx = abs(depth-farEdge)/max(fwidth(depth),.0001);
    float line = float(${WATER.horizon})*(1.0-smoothstep(0.0,2.5*uPixel.y*uResolution.y,edgePx));

    vec3 N = normalAt(P.xz);
    float F = .02+.98*pow(1.0-clamp(dot(N,-V),0.0,1.0),5.0);
    float ambient = mix(.035,.012,clamp(reflect(V,N).y,0.0,1.0));

    // The target is already mirrored about the water. Only this lookup
    // uses screen UV. Alpha encodes height above the reflected object's base.
    vec2 offset = N.xz*vec2(.03,.20);
    vec2 at = gl_FragCoord.xy/uResolution + offset;
    float height = textureLod(uMirror,at,1.0).a*3.0;
    float near = 1.0-smoothstep(1.5,farEdge,depth);
    float roughness = mix(.10,1.0,near*smoothstep(.0,.65,height));
    float spread = .07*roughness;
    // Filter each stratum to avoid eight visible replicas of thin strokes.
    float lod = max(0.0,log2(spread*uResolution.y*.055));
    vec3 light = vec3(0);
    float weights = 0.0;
    for (int i=0; i<8; i++) {
      float jitter = clamp(dot(N.xz,vec2(float(i%3)-1.0,float(i%2)*2.0-1.0))*2.0,-.38,.38);
      float t = (float(i)-3.5+jitter)*.25;
      float weight = exp(-2.8*t*t);
      vec2 tap = at + vec2(offset.x*t*roughness,t*spread);
      vec4 src = textureLod(uMirror,tap,lod);
      // Gaps in the mirror see the sky, including rays beyond its bounds.
      bool empty = dot(src,vec4(1))==0.0 || any(lessThan(tap,vec2(0))) || any(greaterThan(tap,vec2(1)));
      vec3 rgb = empty ? vec3(ambient) : src.rgb;
      light += weight*rgb*rgb;
      weights += weight;
    }
    // Convert display RGB to approximate linear light (gamma 2)
    // for the weighted average and Fresnel mix, then encode once.
    vec3 body = vec3(.006);
    vec3 water = sqrt(mix(body*body,light/weights,F));
    water += .25*textureLod(uMirror,at,uSpillLod).rgb;
    float footer = smoothstep(24.0,108.0,gl_FragCoord.y/(uResolution.y*uPixel.y));
    water = water*reach*mix(.22,1.0,footer) + line;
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
    this.wakes = new Float32Array(4*rings);
    this.slot = 0;
    this.lastTouch = null;
    this.touchTime = this.wakeTime = -Infinity;
  }

  disturb(x,z,time,strength) {
    this.wakes.set([x,z,time,strength],4*this.slot);
    this.slot = (this.slot+1)%rings;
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
    void sources; // Keep the renderer interface. Spill now comes from the mirror.
    if (!this.plane || scene.light>=1) return;
    const {gl} = this.gpu;
    const width = Math.max(1,Math.ceil(gl.drawingBufferWidth/2));
    const height = Math.max(1,Math.ceil(gl.drawingBufferHeight/2));
    if (!this.target || width!==this.target.width || height!==this.target.height) {
      this.target?.dispose();
      this.target = this.gpu.target(width,height,{depth:true, bytes:true});
      gl.bindTexture(gl.TEXTURE_2D,this.target.texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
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
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.bindTexture(gl.TEXTURE_2D,this.target.texture);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.lastCamera.set(vp);
      this.capturedAt = now;
    }
    this.updateWakes(scene);
    this.gpu.draw(this.plane,null,{
      uSpillLod: Math.max(0,Math.log2(height*.055)), uMirror: this.target.texture, uEye: scene.eye, uViewProjection: scene.viewProjection,
      uWidth: 2*horizon*Math.max(1,1/scene.viewProjection[0]),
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
