import { WATER } from './config.js';

export const FIELD = {
  spacing: 1.3, height: 1, ahead: 6, seed: 342,
  fov: 38, focus: 3.65, approach: 2.1, parallax: 0.10,
  travelRate: 6, flightRate: 9, nextRate: 11, rackRate: 11,
  currentRadius: 1.2, near: 0.08, far: 80, tilt: 4, eyeHeight: 0.2,
  low: WATER.height + 0.15, high: 1.1, twist: 3
};
const rad = Math.PI / 180;
const tilt = FIELD.tilt * rad, c = Math.cos(tilt), s = Math.sin(tilt);
const right = [1,0,0], up = [0,c,-s], forward = [0,-s,-c];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => (1 - t) * a + t * b;

// Camera-space near culling shared with the draw pass. Keep the selected
// artwork's line of sight clear during approach, including on a curved flight.
export function panelNear(p, depth, focusDistance, focus) {
  return p.visible !== false && depth > Math.max(FIELD.near, (focusDistance + 0.35) * Math.max(0,focus - p.focus));
}

// Exact critically damped step, including velocity on a change of target.
class Spring {
  constructor(value = 0) { this.value = value; this.speed = 0; }

  to(target, rate, dt, snap, settle = true) {
    const decay = Math.exp(-rate * dt);
    const offset = this.value - target;
    const k = (this.speed + rate * offset) * dt;
    this.speed = (this.speed - rate * k) * decay;
    this.value = target + (offset + k) * decay;
    if (snap || (settle && Math.abs(this.value - target) < 0.0006 && Math.abs(this.speed) < 0.006)) {
      this.value = target;
      this.speed = 0;
    }
    return this.value;
  }
}

function sheets(frames) {
  let seed = FIELD.seed;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  }
  const signed = () => random() * 2 - 1;
  return frames.map((frame, index) => {
    const side = index % 2 ? 1 : -1;
    // Give each section heading a little extra headroom under its neighbor.
    const lift = frames[index-1]?.section ? 0.365 : 0;
    const gap = Math.max(lift,0.27 + 0.065*signed());
    return {
      ...frame, index, side, slot: index, opened: false, leak: 0, visible: false,
      z: -index * FIELD.spacing, gap, across: signed(),
      yaw: -side * (5 + 10 * random()) * rad,
      pitch: signed() * 4 * rad, roll: signed() * 3 * rad,
      phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2,
      model: new Float32Array(16), focus: 0, sway: 1,
      // Larger sheets take longer to push through the water. Two separate
      // springs let the loose lower corners trail the moving body.
      mass: Math.sqrt(clamp(frame.aspect, 0.55, 1.9)),
      hemL: new Spring(), hemR: new Spring(), lag: [0, 0],
      turn: new Spring(), pushX: new Spring(), pushY: new Spring()
    };
  });
}

// Column-major Rz * Ry * Rx, with local +Z facing the viewer.
function pose(m, x, y, z, pitch, yaw, roll) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  const a = Math.cos(yaw), b = Math.sin(yaw);
  const u = Math.cos(roll), v = Math.sin(roll);
  m[0] = u * a; m[1] = v * a; m[2] = -b;
  m[4] = u * b * s - v * c; m[5] = v * b * s + u * c; m[6] = a * s;
  m[8] = u * b * c + v * s; m[9] = v * b * c - u * s; m[10] = a * c;
  m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
}

// Share the exact vertex shape and mesh resolution with the rendering pass.
export const CLOTH_MESH = {columns: 16, rows: 20};
export const DRAPE = `
  float drape(vec2 uv, float time, float phase, float phase2, float sway, vec2 lag, float panelWidth) {
    vec2 q = 2.0*uv - 1.0;
    float fold = 0.043*sin(3.6*uv.y + q.x*0.7 + 0.64*time + phase)
               + 0.020*sin(4.4*uv.x - uv.y + 0.44*time + phase2);
    float twist = q.x*q.y * min(0.043, 0.5*panelWidth*${Math.tan(rad*FIELD.twist)})*sin(0.49*time + phase2);
    float hem = uv.y*uv.y * (lag.x*pow(1.0-uv.x, 2.0) + lag.y*uv.x*uv.x);
    return sway * (0.5 * (fold + hem) + twist);
  }
`;

function vertexBend(p, u, v, time) {
  const x = u*2 - 1, y = v*2 - 1;
  const fold = 0.043*Math.sin(3.6*v + x*0.7 + 0.64*time + p.phase)
             + 0.020*Math.sin(4.4*u - v + 0.44*time + p.phase2);
  const twist = x*y * Math.min(0.043, 0.5*p.width*Math.tan(rad*FIELD.twist))*Math.sin(0.49*time + p.phase2);
  const hem = v*v * (p.lag[0]*(1-u)**2 + p.lag[1]*u*u);
  return p.sway * (0.5 * (fold + hem) + twist);
}

// Intersect the tessellated triangles, including the corner lag and twist.
function bend(p, u, v, time) {
  if (p.sway === 0) return 0;
  const {columns: w, rows: h} = CLOTH_MESH;
  u = clamp(u)*w; v = clamp(v)*h;
  const x = Math.min(Math.floor(u),w-1), y = Math.min(Math.floor(v),h-1);
  const dx = u-x, dy = v-y;
  const left = (x/w), right = (x+1)/w, top = y/h, bottom = (y+1)/h;
  if (dx+dy <= 1) {
    return vertexBend(p,left,top,time)*(1-dx-dy)
         + vertexBend(p,right,top,time)*dx + vertexBend(p,left,bottom,time)*dy;
  }
  return vertexBend(p,right,bottom,time)*(dx+dy-1)
       + vertexBend(p,left,bottom,time)*(1-dx) + vertexBend(p,right,top,time)*(1-dy);
}

export class Field {
  constructor(frames, width, height, reduced = false) {
    this.prints = sheets(frames);
    this.focused = null;
    this.nearest = this.prints[0];
    this.travelZ = 0;
    this.lane = 0;
    this.eye = [0, FIELD.eyeHeight, FIELD.focus];
    this.camera = this.eye.map(x => new Spring(x));
    this.matrix = new Float32Array(16);
    this.rack = new Spring();
    this.rate = FIELD.flightRate;
    this.arc = 0;
    this.reduced = reduced;
    this.resize(width, height);
    this.step(0, {time: 0, light: 0, reduced});
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    // An off-axis field lens sets the horizon without tilting the panel
    // tops into the header. Leave the lower part of the frame for water.
    const portrait = clamp((1.05 - width/height) / 0.55);
    this.inspectLens = Math.min(width,height)/(2*Math.tan(FIELD.fov*rad/2));
    const horizon = Math.max(90, height*(0.19 + 0.15*portrait));
    this.fieldLens = Math.min(1.13*height, 1.22*width, Math.max(1,(height-70-horizon)*1.94));
    this.tier = .15*clamp((this.fieldLens/width - .84)/.20);
    this.fieldShift = 1 - 2*(horizon + this.fieldLens*Math.tan(tilt))/height;
    this.lens = [0,0];
    for (const p of this.prints) {
      p.y = WATER.height + p.gap + FIELD.height/2;
      // Leave room for stacked mobile credits and controls under a film.
      const margin = width > 700 ? 80 : p.item?.video ? 116 : 88;
      const fit = Math.min(height*0.78,Math.max(height*0.36,height-2*margin));
      p.fitHeight = Math.min(1.99, Math.min(fit, width*0.92/p.aspect)
                             * FIELD.approach / this.inspectLens);
      p.inspectY = Math.max(p.y, FIELD.low + 0.5*c*p.fitHeight);
    }
  }

  // Each panel occupies one place in the collection. As it leaves the
  // foreground it slides outside the frustum, then re-enters at the far
  // end of the lane. The last stop therefore has a background too.
  layout() {
    const n = this.prints.length;
    const front = FIELD.focus - this.lane;
    for (const p of this.prints) {
      const t = (p.index - this.lane/FIELD.spacing + 1 + n) % n - 1;
      p.slot = t;
      p.visible = t > -1 && t < FIELD.ahead;
      const exit = clamp(-t);
      const depth = FIELD.focus + (t < 0 ? -0.52*(1-Math.exp(2.5*t)) : FIELD.spacing*t);
      const span = this.width*depth/this.fieldLens;
      const spread = 0.213*clamp(1-t/6)**1.4 + 0.005 + 0.012*p.across;
      const gap = Math.min(spread,0.45 - p.aspect/span);
      const clear = exit*exit*(3-2*exit);
      p.x = p.side*(0.5*p.aspect + span * mix(gap,0.64,clear));
      p.z = front - depth;
    }
  }

  travel(delta) {
    this.travelZ = clamp(this.travelZ + delta, 0, (this.prints.length - 1) * FIELD.spacing);
  }

  seek(position) {
    this.travel(position - this.travelZ);
    this.lane = this.travelZ;
    this.camera[2].value = this.eye[2] = FIELD.focus - this.travelZ;
    this.camera[2].speed = 0;
  }

  approach(print) {
    if (print === this.focused) return;
    const previous = this.focused;
    this.rate = previous ? FIELD.nextRate : FIELD.flightRate;
    this.arc = previous ? 0.28 * Math.sign(print.index - previous.index) : 0;
    if (previous) {
      // A wrap between first and last should be a one-station flight.
      const period = this.prints.length*FIELD.spacing;
      const stop = print.index*FIELD.spacing;
      const cycles = Math.round((this.camera[2].value - FIELD.approach + stop)/period);
      this.camera[2].value -= cycles*period;
      this.travelZ = this.lane = stop;
    }
    this.focused = print;
    this.settled = false;
  }

  back() {
    this.focused = null;
    this.rate = FIELD.flightRate;
    this.arc = 0;
    this.settled = false;
  }

  step(dt, scene) {
    const reduced = scene.reduced ?? this.reduced;
    const pointer = reduced ? null : scene.pointer;
    this.time = scene.time;
    // Explicit reduced motion cuts directly between stationary camera stops.
    const p = this.focused;
    const snap = reduced || scene.light === 1;
    for (const print of this.prints) {
      print.focus = clamp(print.turn.to(Number(print === p), this.rate, dt, snap));
    }
    scene.focus = clamp(this.rack.to(Number(!!p), FIELD.rackRate, dt, snap));
    scene.focusDistance = mix(FIELD.focus, FIELD.approach, scene.focus);
    const px = pointer ? clamp(pointer.x / this.width * 2 - 1, -1, 1) : 0;
    const [x, y, z] = this.camera;
    if (!p) {
      this.lane = reduced ? Math.round(this.travelZ/FIELD.spacing)*FIELD.spacing :
        mix(this.travelZ,this.lane,Math.exp(-FIELD.travelRate*dt));
      if (Math.abs(this.travelZ-this.lane) < 1e-5) this.lane = this.travelZ;
    }
    this.layout();
    if (p || scene.focus) {
      z.to(p ? p.z + c*FIELD.approach : FIELD.focus-this.lane,this.rate,dt,snap);
    } else {
      z.value = FIELD.focus-this.lane;
      z.speed = FIELD.travelRate*(this.lane-this.travelZ);
    }
    // Bend the path perpendicular to lateral travel on keyboard moves.
    const bow = p ? this.arc * Math.sin(Math.PI * p.focus) ** 2 : 0;
    this.eye[0] = x.to(p ? p.x : FIELD.parallax * px, this.rate, dt, snap, !!p || !pointer);
    this.eye[1] = y.to(p ? p.inspectY + s*FIELD.approach + bow : FIELD.eyeHeight, this.rate, dt, snap, !!p || !pointer);
    this.eye[2] = z.value;
    this.settled = !!p && p.focus === 1
      && x.value === p.x && y.value === p.inspectY + s*FIELD.approach && z.value === p.z + c*FIELD.approach;
    this.shift = this.fieldShift * (1-scene.focus);
    this.focal = mix(this.fieldLens,this.inspectLens,scene.focus);
    this.lens[0] = 2*this.focal/this.width;
    this.lens[1] = 2*this.focal/this.height;
    scene.eye = this.eye;
    scene.right = right;
    scene.up = up;
    scene.forward = forward;
    scene.lens = this.lens;
    scene.lensShift = [0,this.shift];
    scene.cameraSpeed = -z.speed;
    this.focusDistance = scene.focusDistance;
    scene.viewProjection = this.projectMatrix();
    const ray = pointer && !p ? this.ray(pointer.x, pointer.y) : null;
    scene.waterPointer = this.intersectWater(ray);
    for (const print of this.prints) this.move(print, ray, dt, reduced);
    this.nearest = p || this.prints[Math.round(this.lane/FIELD.spacing)];
    scene.hit = scene.pointer ? this.pick(scene.pointer.x,scene.pointer.y) : null;
    for (const print of this.prints) {
      let color = 0;
      if (!p && scene.pointer && print.visible) {
        // Favor the frontmost work in an overlap. In open space proximity
        // fades continuously to zero over a short distance from each edge.
        if (scene.hit) color = scene.hit.print === print ? 0.30 : 0;
        else {
          const at = this.project(print);
          const scale = this.focal / Math.max(2.8,this.eye[2]-print.z);
          const dx = Math.max(0,Math.abs(at.x-scene.pointer.x)/scale - print.width/2);
          const dy = Math.max(0,Math.abs(at.y-scene.pointer.y)/scale - print.height/2);
          const k = clamp(1-Math.hypot(dx,dy)/0.42);
          color = 0.30*k*k*(3-2*k);
        }
      }
      print.leak = reduced ? color : mix(color,print.leak,Math.exp(-9*dt));
    }
  }

  move(p, ray, dt, reduced) {
    const [x, y, z] = this.eye;
    let dx = 0, dy = 0;
    if (ray && z > p.z) {
      const t = ((p.x - x) * ray.x + (p.y - y) * ray.y + z - p.z) / (1 + ray.x ** 2 + ray.y ** 2);
      dx = p.x - x - t * ray.x;
      dy = p.y - y - t * ray.y;
      const distance = Math.hypot(dx, dy, p.z - z + t);
      const force = 0.21 * clamp(1 - distance / FIELD.currentRadius) ** 2;
      dx *= force;
      dy *= force;
    }
    const free = 1 - p.focus, t = this.time, mass = p.mass;
    const drift = reduced ? 0 : Math.sin(t*0.31 + p.phase);
    const cross = reduced ? 0 : Math.sin(t*0.25 + p.phase2);
    const turn = reduced ? 0 : rad * Math.sin(t*0.36 + p.phase2);
    // A slow current displaces the center. A passing camera or pointer also
    // pushes a short wake into each corner, which relaxes on its own timescale.
    const cx = p.pushX.to(dx + 0.017 * drift, 4.2/mass, dt, reduced, false);
    const cy = p.pushY.to(dy + 0.024 * cross, 3.6/mass, dt, reduced, false);
    const proximity = clamp(1 - Math.abs(z-p.z-FIELD.focus)/4);
    const wash = clamp(-this.camera[2].speed * 0.045,-0.1,0.1) * proximity;
    const trailing = clamp(p.pushX.speed*0.54 + p.pushY.speed*0.27, -0.12,0.12);
    p.lag[0] = p.hemL.to(0.052*drift + wash + trailing, 1.75/mass, dt, reduced, false);
    p.lag[1] = p.hemR.to(0.059*cross + wash - trailing, 2.15/mass, dt, reduced, false);
    p.height = mix(FIELD.height, p.fitHeight, p.focus);
    p.width = p.height * p.aspect;
    p.sway = reduced ? 0 : free;
    const m = p.model;
    // On narrow screens set the two nearest prints a little lower and
    // the distant ones higher. Wide works can then pass without hiding
    // the ones behind them. The bounds below still apply to every edge.
    const tier = this.tier*clamp(p.slot-2,-1,1);
    pose(m, p.x + cx*free, mix(p.y+cy+tier, p.inspectY, p.focus), p.z + 0.0105*drift*free,
      mix(p.pitch - cy,-tilt,p.focus), (p.yaw + turn + cx)*free, clamp(p.roll + turn + 0.5*cx,-0.11/p.width,0.11/p.width)*free);
    // Bound all four corners, the tilted local axes, and the maximum flex.
    const bendMax = p.sway * (0.032 + Math.max(Math.abs(p.lag[0]),Math.abs(p.lag[1]))*0.5
                  + 0.5*p.width*Math.tan(FIELD.twist*rad));
    const span = 0.5*(Math.abs(m[1])*p.width + Math.abs(m[5])*p.height) + Math.abs(m[9])*bendMax;
    const upper = WATER.height + 0.40 + Math.abs(m[5])*p.height - span;
    m[13] = clamp(m[13], FIELD.low+span, mix(upper,FIELD.high-span,p.focus));
  }

  projectMatrix() {
    const m = this.matrix, [x,y,z] = this.eye;
    const {near,far} = FIELD, a = (far+near)/(far-near);
    const [sx,sy] = this.lens, k = this.shift;
    m[0] = sx;
    m[5] = sy*c-k*s; m[9] = -sy*s-k*c;
    m[6] = -a*s; m[10] = -a*c;
    m[7] = -s; m[11] = -c;
    m[12] = -sx*x; m[13] = -m[5]*y - m[9]*z;
    m[14] = -2*far*near/(far-near) - m[6]*y - m[10]*z;
    m[15] = s*y + c*z;
    return m;
  }

  ray(x, y) {
    const a = (x-this.width/2)/this.focal;
    const b = (this.height/2-y)/this.focal - this.shift/this.lens[1];
    // Normalize to world Z = -1 for cloth intersection and local currents.
    const k = 1/(c+s*b);
    return {x: a*k, y: (c*b-s)*k};
  }

  intersectWater(ray) {
    if (!ray || ray.y >= -1e-5) return null;
    const t = (WATER.height-this.eye[1])/ray.y;
    if (t <= 0 || t*Math.hypot(ray.x,ray.y,1) > WATER.far) return null;
    return [this.eye[0]+t*ray.x, WATER.height, this.eye[2]-t];
  }

  project(p, u = 0.5, v = 0.5) {
    const m = p.model, x = (u-0.5)*p.width, y = (0.5-v)*p.height;
    const z = bend(p,u,v,this.time);
    const coord = i => m[i]*x + m[i+4]*y + m[i+8]*z + m[i+12] - this.eye[i];
    const dy = coord(1), dz = coord(2);
    const k = this.focal / (-s*dy-c*dz);
    return {x: this.width/2 + coord(0)*k, y: this.height*0.5*(1-this.shift) - (c*dy-s*dz)*k};
  }

  pick(px, py) {
    const ray = this.ray(px, py);
    let hit = null, nearest = Infinity;
    for (const p of this.prints) {
      if (this.focused && p !== this.focused) continue;
      const m = p.model;
      const localY = this.eye[1]-m[13], localZ = this.eye[2]-m[14];
      if (!panelNear(p,s*localY+c*localZ,this.focusDistance,this.rack.value)) continue;
      const local = i => m[i] * (this.eye[0] - m[12]) + m[i+1] * (this.eye[1] - m[13])
        + m[i+2] * (this.eye[2] - m[14]);
      const direction = i => m[i] * ray.x + m[i+1] * ray.y - m[i+2];
      const dx = direction(0), dy = direction(4), dz = direction(8);
      if (Math.abs(dz) < 0.01) continue;
      const x = local(0), y = local(4), z = local(8);
      // Start on the local XY plane, then refine against the bent mesh.
      let t = -z / dz, u, v;
      for (let i = 0; i < 7; i++) {
        u = 0.5 + (x + t * dx) / p.width;
        v = 0.5 - (y + t * dy) / p.height;
        t = (bend(p, u, v, this.time) - z) / dz;
      }
      // Include the full closed rectangle. Float32 poses introduce tiny
      // errors at an exact corner or edge on the inverse transform.
      const eps = 2e-6, depth = t * (c-s*ray.y);
      if (depth > FIELD.near && depth < FIELD.far && t < nearest && u >= -eps && u <= 1+eps && v >= -eps && v <= 1+eps) {
        hit = {print: p, u: clamp(u), v: clamp(v)};
        nearest = t;
      }
    }
    return hit;
  }
}
