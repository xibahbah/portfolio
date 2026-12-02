const vertexSource = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentHeader = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
out vec4 color;
`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not allocate a darkroom shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message || 'Could not compile a darkroom shader.');
  }
  return shader;
}

export class GPU {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: true, depth: true, stencil: false,
      premultipliedAlpha: true
    });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') ||
                 gl.getExtension('EXT_color_buffer_half_float'))) {
      throw new Error('Floating-point WebGL2 framebuffers are unavailable.');
    }
    this.gl = gl;
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
    this.maxAnisotropy = this.anisotropy
      ? Math.min(8, gl.getParameter(this.anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;
    this.targets = new Set();
    this.programs = new Set();
    this.quad = gl.createVertexArray();
    this.vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  program(body, customVertex = null) {
    const gl = this.gl;
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentHeader + body);
    const handle = gl.createProgram();
    if (!handle) {
      gl.deleteShader(fragment);
      throw new Error('Could not allocate a darkroom pass.');
    }
    if (customVertex) {
      const vertex = compile(gl, gl.VERTEX_SHADER, customVertex);
      gl.attachShader(handle, vertex);
      gl.deleteShader(vertex);
    } else {
      gl.attachShader(handle, this.vertex);
    }
    gl.attachShader(handle, fragment);
    gl.linkProgram(handle);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(handle);
      gl.deleteProgram(handle);
      throw new Error(message || 'Could not link a darkroom pass.');
    }
    const uniforms = [];
    const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name, type } = gl.getActiveUniform(handle, i);
      uniforms.push({ name, type, location: gl.getUniformLocation(handle, name) });
    }
    this.programs.add(handle);
    return { handle, uniforms };
  }

  // RGBA16F is linearly filterable in core WebGL2. Only renderability needs
  // an extension. The reflection can use 8-bit color and a 24-bit depth buffer.
  target(width, height, {depth = false, bytes = false} = {}) {
    const gl = this.gl;
    const texture = gl.createTexture();
    const fbo = gl.createFramebuffer();
    const depthBuffer = depth ? gl.createRenderbuffer() : null;
    const target = { texture, fbo, depthBuffer, width, height, dispose: () => {
      if (depthBuffer) gl.deleteRenderbuffer(depthBuffer);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      this.targets.delete(target);
    }};
    if (!texture || !fbo || (depth && !depthBuffer) || width < 1 || height < 1 ||
        Math.max(width, height) > this.maxTextureSize) {
      target.dispose();
      throw new Error('Could not allocate a darkroom render target.');
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, bytes ? gl.RGBA8 : gl.RGBA16F, width, height, 0,
                  gl.RGBA, bytes ? gl.UNSIGNED_BYTE : gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
                            gl.TEXTURE_2D, texture, 0);
    if (depthBuffer) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      target.dispose();
      throw new Error('Could not allocate a complete darkroom framebuffer.');
    }
    this.targets.add(target);
    this.clear(target);
    return target;
  }

  clear(target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.clearColor(0, 0, 0, 0);
    if (target.depthBuffer) gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | (target.depthBuffer ? gl.DEPTH_BUFFER_BIT : 0));
  }

  draw(program, target, values = {}, mode = this.gl.TRIANGLE_STRIP, count = 4, instances = 1) {
    const gl = this.gl;
    gl.bindVertexArray(this.quad);
    gl.useProgram(program.handle);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.width : gl.drawingBufferWidth,
                      target ? target.height : gl.drawingBufferHeight);
    let unit = 0;
    for (const { name, type, location } of program.uniforms) {
      const value = values[name];
      if (value === undefined) continue;
      switch (type) {
        case gl.SAMPLER_2D:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, value);
          gl.uniform1i(location, unit++);
          break;
        case gl.FLOAT: gl.uniform1f(location, value); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(location, value); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(location, value); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(location, false, value); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(location, value); break;
        case gl.BOOL:
        case gl.INT: gl.uniform1i(location, value); break;
        default: throw new Error('Unsupported darkroom shader uniform: ' + name);
      }
    }
    if (instances === 1) gl.drawArrays(mode, 0, count);
    else gl.drawArraysInstanced(mode, 0, count, instances);
  }

  dispose() {
    for (const target of this.targets) target.dispose();
    for (const program of this.programs) this.gl.deleteProgram(program);
    this.programs.clear();
    this.gl.deleteShader(this.vertex);
    this.gl.deleteVertexArray(this.quad);
  }
}
