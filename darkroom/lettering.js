import { WATER } from './config.js';

// Render the site's system font locally. Trim to ink bounds so "height"
// measures capital letters instead of the font box and its empty descenders.
function lettering(text, title) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not draw the gallery titles.');
  const [name, date] = text.split(' — ');
  const rows = date ? [name, '— ' + date] : [name];
  function font(row) {
    const px = !title ? 92 : date ? (row ? 70 : 166) : 340;
    ctx.font = (title && !row ? '200 ' : '400 ') + px + 'px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.letterSpacing = (row ? 0.18 : title ? 0.043 : 0.09)*px + 'px';
  }
  const ink = rows.map((line,i) => {
    font(i);
    return ctx.measureText(line);
  });
  const gap = date ? 40 : 0, pad = 3;
  canvas.width = Math.ceil(2*pad + Math.max(...ink.map(m => m.actualBoundingBoxRight + m.actualBoundingBoxLeft)));
  canvas.height = Math.ceil(2*pad + gap + ink.reduce((y,m) => y+m.actualBoundingBoxAscent+m.actualBoundingBoxDescent,0));
  ctx.fillStyle = '#fff';
  let baseline = pad;
  rows.forEach((line,i) => {
    font(i);
    const m = ink[i];
    baseline += m.actualBoundingBoxAscent;
    ctx.fillText(line,(canvas.width + m.actualBoundingBoxLeft - m.actualBoundingBoxRight)/2,baseline);
    baseline += m.actualBoundingBoxDescent + gap;
  });
  return canvas;
}

const vertex = `#version 300 es
  uniform mat4 uViewProjection;
  uniform vec3 uBase, uUp;
  uniform vec2 uSize;
  out vec2 uv;
  void main() {
    uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec3 p = uBase + vec3((uv.x-0.5)*uSize.x,0,0) + uUp*(1.0-uv.y)*uSize.y;
    gl_Position = uViewProjection*vec4(p,1);
  }
`;
const fragment = `
  uniform sampler2D uText;
  uniform float uOpacity;
  uniform vec2 uSize;
  uniform bool uMirror;
  void main() {
    float a = texture(uText,uv).a*uOpacity;
    if (a<=0.0) discard;
    color = vec4(vec3(uMirror ? a : 0.7*a),uMirror ? (1.0-uv.y)*uSize.y/3.0 : a);
  }
`;
const clamp = x => Math.max(0,Math.min(1,x));
function ease(x) { const t = clamp(x); return t*t*(3-2*t); }

export class Lettering {
  constructor(gpu, upload) {
    this.gpu = gpu;
    this.upload = upload;
    this.program = gpu.program(fragment,vertex);
    this.cache = new Map();
  }

  get(text, title = false) {
    if (!this.cache.has(text)) {
      const bitmap = lettering(text,title);
      this.cache.set(text,{texture:this.upload(bitmap),ratio:bitmap.width/bitmap.height});
    }
    return this.cache.get(text);
  }

  prepare(items) {
    for (const p of items) {
      this.get(String(p.index+1).padStart(2,'0'));
      if (p.section) this.get(p.section,true);
    }
  }

  place(scene, items) {
    const marks = [];
    if (!scene.lens || scene.light || scene.focus >= 0.75) return marks;
    const fade = 1-ease(scene.focus/0.75);
    for (const p of items) {
      const m = p.model, number = this.get(String(p.index+1).padStart(2,'0'));
      // Center each small numeral just below the tilted lower edge.
      marks.push({
        uBase:[m[12] - m[4]*.5, m[13] - m[5]*.5 - .086, m[14] - m[6]*.5],
        uUp:scene.up, uSize:[.05*number.ratio,.05], uText:number.texture,
        uOpacity:fade*(1-ease((p.slot-2)/4))
      });
      if (!p.section || p.slot <= -.72 || p.slot >= .83) continue;
      const label = this.get(p.section,true);
      // Set the large words in the open foreground on the opposite side
      // from the leading image. Portrait screens have room below both rows.
      const portrait = ease((1.25-scene.width/scene.height)/.55);
      const depth = 2.84 - portrait*.45;
      const span = 2*depth/scene.lens[0];
      const width = span*(.60+portrait*.24);
      const ratio = label.ratio*(.72+.06*portrait);
      // Leave space for the next panel and its number. On a phone the
      // text is centered, so it must clear the first panel as well.
      const ceiling = (scene.eye[1]-WATER.height) - depth*(
        0.281 + 0.142*ease(portrait/0.34));
      const height = Math.min(.90,width/ratio,Math.max(.20,ceiling));
      const position = -p.side*span*.14*(1-portrait);
      const baseZ = scene.eye[2]-depth-.36*p.slot;
      const opacity = ease(1+Math.min(0,p.slot)/.72)*ease(1-Math.max(0,p.slot)/.83);
      marks.push({
        uBase:[position,WATER.height+.002,baseZ],uUp:[0,1,0],
        uSize:[height*ratio,height],uText:label.texture,uOpacity:fade*opacity
      });
    }
    return marks;
  }

  draw(target,vp,marks,mirror) {
    const {gl} = this.gpu;
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    if (mirror) {
      // Glyph coverage lives in RGB so mirror alpha can still encode
      // the distance above the water. Composite over the farther mirrors.
      gl.blendColor(.7,.7,.7,1);
      gl.blendFuncSeparate(gl.CONSTANT_COLOR,gl.ONE_MINUS_SRC_COLOR,gl.ONE,gl.ZERO);
    } else gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    for (const mark of marks) {
      this.gpu.draw(this.program,target,{...mark,uViewProjection:vp,uMirror:mirror});
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  dispose() {
    for (const {texture} of this.cache.values()) this.gpu.gl.deleteTexture(texture);
    this.cache.clear();
  }
}
