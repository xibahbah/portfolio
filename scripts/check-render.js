/* global document, Image, createImageBitmap, URL */
import { GPU } from '../darkroom/gpu.js';
import { Print } from '../darkroom/print.js';
import { Developer } from '../darkroom/developer.js';
import { photoBitmap } from '../darkroom/catalog.js';

const status = document.querySelector('#status');
const canvas = document.querySelector('canvas');
let passed = 0, total = 0;
function result(label, ok, evidence) {
  total++;
  if (ok) passed++;
  const details = document.createElement('details');
  details.open = !ok;
  const summary = document.createElement('summary');
  summary.textContent = (ok ? 'PASS' : 'FAIL') + ' · ' + label;
  const pre = document.createElement('pre');
  pre.textContent = evidence;
  details.append(summary, pre);
  document.querySelector('#results').append(details);
}

function identity() {
  return new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
}

async function run() {
  let gpu;
  try { gpu = new GPU(canvas); }
  catch (error) {
    if (!/framebuffers are unavailable/i.test(error.message)) throw error;
    status.textContent = 'NOT VERIFIED · WebGL2 with renderable floating-point targets is unavailable.';
    return;
  }
  const gl = gpu.gl, renderer = new Print(gpu), developer = new Developer(gpu);
  let panel = {id:'photo', index:0, phase:0, phase2:0, lag:[0,0], sway:0, model:identity(),
    focus:1, width:1.5, height:1.5, aspect:1};
  const scene = {eye:[0,0,2.1], focus:1, focusDistance:2.1, time:0, reduced:false,
    light:0, selectedId:panel.id, width:0, height:0};

  function size(w,h) {
    canvas.width = scene.width = w;
    canvas.height = scene.height = h;
  }
  function draw(items) {
    // Fill the viewport from edge to edge so every texel center has a known pixel.
    const vp = identity(), z = scene.eye[2], near = 0.08, far = 80;
    vp[0] = 2*z/panel.width; vp[5] = 2*z/panel.height;
    vp[10] = (far+near)/(near-far); vp[11] = -1;
    vp[14] = 2*far*near/(near-far)-vp[10]*z; vp[15] = z;
    scene.viewProjection = vp;
    renderer.draw(scene,items,developer);
  }
  function sample(x,y) {
    const rgba = new Uint8Array(4);
    gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    return Array.from(rgba.slice(0,3));
  }
  const delta = (a,b) => Math.max(...a.map((v,i) => Math.abs(v-b[i])));
  async function solid(id,cssColor) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = cssColor;
    ctx.fillRect(0,0,64,64);
    const bitmap = await createImageBitmap(c);
    try { renderer.setPhoto(id,bitmap); } finally { bitmap.close(); }
  }

  try {
    // One of the two source PNGs includes an ICC profile.
    for (const file of ['14.png','really.png']) {
      const img = new Image();
      img.src = new URL('../website/'+file,import.meta.url).href;
      await img.decode();
      const w = img.naturalWidth, h = img.naturalHeight;
      size(w,h);
      const ref = document.createElement('canvas');
      ref.width = w; ref.height = h;
      const ctx = ref.getContext('2d',{colorSpace:'srgb',willReadFrequently:true});
      ctx.drawImage(img,0,0);
      panel.width = panel.height*(panel.aspect=w/h);
      const bitmap = await photoBitmap(img,4096);
      try { renderer.setFocused(panel.id,bitmap); } finally { bitmap.close(); }
      developer.select(panel);
      draw([panel]);
      const points = [];
      for (let row=0;row<4;row++) for (let col=0;col<5;col++) {
        const x = Math.floor((col+.5)*w/5), y = Math.floor((row+.5)*h/4);
        points.push({x,y,mono:sample(x,y)});
      }
      // Exercise the production automatic wash up to its 2.5-second deadline.
      for (let i=1;i<=150;i++) developer.step(1/60,i/60,true);
      draw([panel]);
      let colorError = 0, monoError = 0;
      const rows = ['Source pixel    Original RGB    GPU RGB    Initial gray RGB'];
      for (const {x,y,mono} of points) {
        const original = Array.from(ctx.getImageData(x,y,1,1).data.slice(0,3));
        const actual = sample(x,y);
        const lum = Math.round(.2126*original[0]+.7152*original[1]+.0722*original[2]);
        colorError = Math.max(colorError,delta(original,actual));
        monoError = Math.max(monoError,delta(mono,[lum,lum,lum]));
        rows.push([x+','+y, original.join(','), actual.join(','), mono.join(',')].join('    '));
      }
      result(file+' · 20 color and 20 grayscale probes', developer.completed && colorError<=3 && monoError<=3,
        'Maximum RGB error '+colorError+'/255. Maximum grayscale error '+monoError+'/255.\n'+rows.join('\n'));
    }

    await solid('green','#00ff41'); await solid('orange','#c34011'); await solid('black','#000000');
    size(640,640); scene.selectedId = null; scene.focus = 0; developer.select(null);
    panel = {...panel,id:'orange',width:1.5,height:1.5,aspect:1,focus:0,opened:true};
    const green = {...panel,id:'green',width:12,height:12,model:identity()};
    green.model[14] = -2;
    const black = {...panel,id:'black'};
    // Submit the farther green panel last so draw order cannot hide a broken depth test.
    scene.time = 51; draw([black,green]);
    const rgba = new Uint8Array(640*640*4);
    gl.readPixels(0,0,640,640,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    let leaks = 0;
    // Exclude the two-pixel antialias transition at the outer border.
    for (let y=2;y<638;y++) for (let x=2;x<638;x++) {
      const i=4*(640*y+x);
      if (rgba[i]||rgba[i+1]||rgba[i+2]) leaks++;
    }
    result('Opaque front panel · 404,496 interior pixels', leaks===0,
      leaks+' nonblack pixels with a green panel and moving specks behind black.');

    const original = [195,64,17];
    const luma = .2126*195 + .7152*64 + .0722*17;
    const field = [];
    for (const mix of [0,.3,1]) {
      panel.opened = mix === 1;
      panel.leak = panel.opened ? 0 : mix;
      draw([panel]);
      const value = sample(320,320);
      const expected = original.map(channel => Math.round(luma + (channel-luma)*mix));
      field.push({mix, value, expected, error:delta(value,expected)});
    }
    result('Neutral, hover and remembered color', field.every(p => p.error <= 1),
      JSON.stringify(field,null,2));

    const distances = [[2.1,1],[3,1],[6,.625],[9,.25],[11.5,.125],[14,0],[15,0]];
    const rows = ['Distance    Expected RGB    GPU RGB'];
    let error = 0;
    for (const [distance,gain] of distances) {
      scene.eye[2] = distance;
      draw([panel]);
      const actual = sample(320,320), expected = [195,64,17].map(v=>Math.round(v*gain));
      error = Math.max(error,delta(actual,expected));
      rows.push([distance,expected.join(','),actual.join(',')].join('    '));
    }
    result('Distance gain · 7 distances',error<=1,rows.join('\n'));
    // A one-pixel alternating texture should average to mid-gray during
    // oblique minification. Look for unstable patterns and hard silhouettes.
    const checker = document.createElement('canvas');
    checker.width = checker.height = 1024;
    const ctx = checker.getContext('2d'), pixels = ctx.createImageData(1024,1024);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const texel = i/4;
      const tone = ((texel ^ (texel >> 10)) & 1) * 255;
      pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = tone;
      pixels.data[i+3] = 255;
    }
    ctx.putImageData(pixels,0,0);
    await solid('white','#fff');
    renderer.setPhoto('checks',checker);
    scene.eye[2] = 2.1;
    for (const dpr of [1,2]) {
      const n = 320*dpr, m = panel.model;
      size(n,n);
      scene.width = scene.height = 320;
      const edge = new Uint8Array(n*4), patch = new Uint8Array(16*16*4);
      let shaded = 0, lowest = 255, highest = 0;
      for (let i=0; i<24; i++) {
        const yaw = (61+i/4)*Math.PI/180, roll = .10+i*.008;
        m[0]=Math.cos(yaw)*Math.cos(roll); m[1]=Math.cos(yaw)*Math.sin(roll);
        m[2]=-Math.sin(yaw); m[4]=-Math.sin(roll); m[5]=Math.cos(roll);
        m[12]=i*.0006;
        panel.id = 'white';
        draw([panel]);
        gl.readPixels(0,n/2,n,1,gl.RGBA,gl.UNSIGNED_BYTE,edge);
        for (let x=1; x<n-1; x++) {
          const v = edge[4*x];
          if (v>15 && v<245 && Math.abs(edge[4*x-4]-edge[4*x+4])>80) shaded++;
        }
        panel.id = 'checks';
        draw([panel]);
        gl.readPixels(n/2-8,n/2-8,16,16,gl.RGBA,gl.UNSIGNED_BYTE,patch);
        for (let j=0; j<patch.length; j+=4) {
          lowest = Math.min(lowest,patch[j]); highest = Math.max(highest,patch[j]);
        }
      }
      const aa = gl.getParameter(gl.SAMPLES);
      result('Rotating edges and minified checks · DPR '+dpr,
        aa>1 && shaded>=24 && lowest>=124 && highest<=131,
        'MSAA '+aa+' samples. Anisotropy '+gpu.maxAnisotropy+'×. '+
        shaded+' intermediate edge pixels over 24 poses. '+
        'Checker luminance '+lowest+'–'+highest+'/255.');
    }
    const err = gl.getError();
    result('WebGL error state',err===gl.NO_ERROR,'WebGL error code '+err);
    status.textContent = (passed===total?'PASS':'FAIL')+' · '+passed+' of '+total+' checks passed.';
  } finally {
    developer.dispose(); renderer.dispose(); gpu.dispose();
  }
}

run().catch(error => { status.textContent = 'FAIL · '+error.message; });
