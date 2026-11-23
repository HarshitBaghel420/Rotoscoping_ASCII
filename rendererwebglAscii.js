/**
 * rendererwebglAscii.js
 * WebGL 2 single-pass ASCII rotoscope renderer.
 * Zero dependencies. Pure Vanilla JS + GLSL ES 3.0 fragment shader.
 *
 * Pipeline:
 *   1. Glyph keyboard characters are rasterised once into a monospace
 *      OffscreenCanvas sprite strip and uploaded as a NEAREST TEXTURE_2D atlas.
 *   2. A single full-screen fragment shader down-samples the source into a
 *      cols x rows grid, runs Sobel Gx/Gy on the grid, selects directional
 *      rotoscope glyphs at edges, maps luminance to a density ramp elsewhere,
 *      and looks the resulting glyph up in the atlas — all in one draw call.
 */

(function (window) {
  'use strict';

  const VERT_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  gl_Position = vec4(a_position.x, a_position.y, 0.0, 1.0);
  v_uv = a_position * 0.5 + 0.5;
}
`;

  const FRAG_SHADER = `#version 300 es
precision highp float;

uniform sampler2D u_source;
uniform sampler2D u_glyphAtlas;
uniform sampler2D u_rampTex;

uniform vec2 u_resolution;
uniform vec2 u_sourceSize;
uniform vec2 u_glyphAtlasDim;   // (atlasCols, atlasRows) in cells
uniform int u_cols;
uniform int u_rows;
uniform float u_edgeThreshold;
uniform float u_contrast;
uniform float u_lumaKey;
uniform int u_lumaKeyInvert;
uniform int u_colorMode;        // 0 green, 1 tint, 2 source, 3 ink-on-paper
uniform vec3 u_tintColor;
uniform int u_mode;             // 0 edges-only, 1 edges + shading
uniform float u_rampLength;
uniform float u_idxVert;
uniform float u_idxHoriz;
uniform float u_idxDiag1;
uniform float u_idxDiag2;
uniform vec3 u_edgeColor;
uniform vec3 u_fillColor;
uniform vec3 u_gradStart;
uniform vec3 u_gradEnd;
uniform int u_gradBy;        // 0 luminance, 1 x position, 2 y position
uniform float u_time;
uniform int u_edgeFillDiff;  // 1 = edge/fill use separate colours

in vec2 v_uv;
out vec4 fragColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float PI = 3.141592653589793;

vec3 hsvToRgb(vec3 c) {
  float h = mod(c.x, 1.0);
  float s = clamp(c.y, 0.0, 1.0);
  float v = clamp(c.z, 0.0, 1.0);
  int i = int(floor(h * 6.0));
  float f = h * 6.0 - float(i);
  float p = v * (1.0 - s);
  float q = v * (1.0 - s * f);
  float t = v * (1.0 - s * (1.0 - f));
  if (i == 0) return vec3(v, t, p);
  if (i == 1) return vec3(q, v, p);
  if (i == 2) return vec3(p, v, t);
  if (i == 3) return vec3(p, q, v);
  if (i == 4) return vec3(t, p, v);
  return vec3(v, p, q);
}

// Luminance of a grid cell (row 0 = bottom of the source texture, matching
// the WebGL fragment coordinate origin).
float cellLum(int col, int row) {
  float c = clamp(float(col), 0.0, float(u_cols - 1));
  float r = clamp(float(row), 0.0, float(u_rows - 1));
  vec2 uv = vec2((c + 0.5) / float(u_cols), (r + 0.5) / float(u_rows));
  vec4 t = texture(u_source, uv);
  return dot(t.rgb, LUMA);
}

void main() {
  int col = int(floor(v_uv.x * float(u_cols)));
  int row = int(floor(v_uv.y * float(u_rows)));
  col = clamp(col, 0, u_cols - 1);
  row = clamp(row, 0, u_rows - 1);

  float c = cellLum(col, row);
  c = clamp((c - 0.5) * u_contrast + 0.5, 0.0, 1.0);

  // ---- Luma-key background removal -------------------------------------
  bool removed = (u_lumaKeyInvert == 1) ? (c < u_lumaKey) : (c > u_lumaKey);
  if (removed) {
    vec3 paper = (u_colorMode == 3) ? vec3(1.0) : vec3(0.0);
    fragColor = vec4(paper, 1.0);
    return;
  }

  // ---- Sobel gradients on the downsampled grid -------------------------
  float cr = cellLum(col + 1, row);
  float cl = cellLum(col - 1, row);
  float cu = cellLum(col, row - 1);
  float cd = cellLum(col, row + 1);
  float cur = cellLum(col + 1, row - 1);
  float cul = cellLum(col - 1, row - 1);
  float cdr = cellLum(col + 1, row + 1);
  float cdl = cellLum(col - 1, row + 1);

  float Gx = (cr + 2.0 * cur + cdr) - (cl + 2.0 * cul + cdl);
  float Gy = (cu + 2.0 * cur + cul) - (cd + 2.0 * cdr + cdl);
  float mag = sqrt(Gx * Gx + Gy * Gy);
  float edgeStrength = mag / 4.0;   // kernel normalises max magnitude to ~4
  bool isEdge = edgeStrength > u_edgeThreshold;

  // ---- Pick a glyph index into the atlas --------------------------------
  float idx = 0.0;
  if (isEdge) {
    float angle = atan(Gy, Gx);
    float a = abs(angle);
    if (a > PI * 3.0 / 8.0) {
      idx = u_idxVert;            // |  vertical
    } else if (a < PI / 8.0) {
      idx = u_idxHoriz;           // -  horizontal
    } else if (angle > 0.0) {
      idx = u_idxDiag1;           // /  diagonal
    } else {
      idx = u_idxDiag2;           // \  diagonal
    }
  } else if (u_mode == 1) {
    float rampIdx = floor((1.0 - c) * (u_rampLength - 1.0) + 0.5);
    rampIdx = clamp(rampIdx, 0.0, u_rampLength - 1.0);
    idx = texture(u_rampTex, vec2(rampIdx / max(u_rampLength - 1.0, 1.0), 0.5)).r;
  }

  // ---- Glyph atlas lookup (NEAREST = crisp, unfiltered edges) ---------
  vec2 cellOrigin = vec2(float(col), float(row)) / vec2(float(u_cols), float(u_rows));
  vec2 cellSize = vec2(1.0 / float(u_cols), 1.0 / float(u_rows));
  vec2 local = (v_uv - cellOrigin) / cellSize;
  local = clamp(local, 0.0, 1.0);

  float gCols = u_glyphAtlasDim.x;
  float gRows = u_glyphAtlasDim.y;
  float gTop = floor(idx / gCols);              // atlas row, 0 = top row
  float gx = mod(idx, gCols) / gCols;
  // Flip Y so the atlas (rastered top-down) matches WebGL's bottom-up texture V:
  // canvas row 0 (top) is uploaded to texture top (t=1) via UNPACK_FLIP_Y_WEBGL.
  float gy = (gRows - gTop - 1.0 + local.y) / gRows;
  vec2 gUV = vec2((gx + local.x) / gCols, gy);
  float alpha = texture(u_glyphAtlas, gUV).a;

  // ---- Colour -----------------------------------------------------------
  vec3 paper = vec3(0.0);

  // Single / preset colour
  vec3 singleCol = vec3(0.0, 1.0, 0.35);        // 0 terminal green
  if (u_colorMode == 1) singleCol = vec3(1.0, 0.0, 0.0);            // 1 neon red
  else if (u_colorMode == 2) singleCol = vec3(0.0, 0.0, 1.0);       // 2 electric blue
  else if (u_colorMode == 3) singleCol = vec3(0.0, 1.0, 1.0);       // 3 cyan
  else if (u_colorMode == 4) singleCol = vec3(1.0, 0.0, 1.0);       // 4 magenta
  else if (u_colorMode == 5) singleCol = vec3(1.0, 1.0, 0.0);       // 5 yellow
  else if (u_colorMode == 6) singleCol = vec3(1.0, 0.5, 0.0);       // 6 orange
  else if (u_colorMode == 7) singleCol = vec3(0.5, 0.0, 1.0);       // 7 purple
  else if (u_colorMode == 8) singleCol = vec3(1.0, 1.0, 1.0);       // 8 white
  else if (u_colorMode == 9) singleCol = u_tintColor;               // 9 custom tint
  else if (u_colorMode == 10) {                                     // 10 source colour
    vec2 centerUV = vec2((float(col) + 0.5) / float(u_cols),
                         (float(row) + 0.5) / float(u_rows));
    singleCol = texture(u_source, centerUV).rgb;
  }

  // Rainbow (animated, hue shifts with time + position)
  vec3 rainbowCol = vec3(0.0);
  if (u_colorMode == 11) {
    float hue = mod(u_time * 0.5 + v_uv.x + v_uv.y, 1.0);
    rainbowCol = hsvToRgb(vec3(hue, 1.0, 1.0));
  }

  // Gradient between two colours
  vec3 gradCol = vec3(0.0);
  if (u_colorMode == 12) {
    float t = 0.0;
    if (u_gradBy == 0) t = c;                                   // by luminance
    else if (u_gradBy == 1) t = v_uv.x;                         // by x position
    else t = v_uv.y;                                            // by y position
    gradCol = mix(u_gradStart, u_gradEnd, t);
  }

  // Base colour for this mode
  vec3 baseCol = singleCol;
  if (u_colorMode == 11) baseCol = rainbowCol;
  if (u_colorMode == 12) baseCol = gradCol;

  // Edge vs Fill can use different colours
  vec3 edgeCol = baseCol;
  vec3 fillCol = baseCol;
  if (u_edgeFillDiff == 1) {
    edgeCol = u_edgeColor;
    fillCol = u_fillColor;
  }

  // High-Contrast Ink on Paper
  if (u_colorMode == 13) {
    paper = vec3(1.0);
    edgeCol = vec3(0.0);
    fillCol = vec3(0.0);
  }

  vec3 charCol = isEdge ? edgeCol : fillCol;
  if (u_colorMode == 13) charCol = vec3(0.0);

  vec3 color = mix(paper, charCol, alpha);
  fragColor = vec4(color, 1.0);
}
`;

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('Shader compile error:\n' + info);
  }
  return shader;
}

function createProgram(gl, vSrc, fSrc) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vSrc));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fSrc));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error('Program link error:\n' + gl.getProgramInfoLog(program));
  }
  return program;
}

window.WebGLAsciiRenderer = class WebGLAsciiRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!this.gl) {
      throw new Error('WebGL 2 context could not be created.');
    }

    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);   // image top row -> texture top
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.clearColor(0, 0, 0, 1);

    this.program = createProgram(gl, VERT_SHADER, FRAG_SHADER);
    this.locs = {};
    const names = [
      'u_source', 'u_glyphAtlas', 'u_rampTex',
      'u_resolution', 'u_sourceSize', 'u_glyphAtlasDim',
      'u_cols', 'u_rows',
      'u_edgeThreshold', 'u_contrast', 'u_lumaKey', 'u_lumaKeyInvert',
      'u_colorMode', 'u_tintColor', 'u_mode',
      'u_rampLength',
      'u_idxVert', 'u_idxHoriz', 'u_idxDiag1', 'u_idxDiag2',
      'u_edgeColor', 'u_fillColor', 'u_gradStart', 'u_gradEnd',
      'u_gradBy', 'u_time', 'u_edgeFillDiff'
    ];
    names.forEach(name => {
      this.locs[name] = gl.getUniformLocation(this.program, name);
    });

    this._initBuffers();
    this._initTextures();

    // State
    this.chars = '';
    this.atlasCols = 1;
    this.atlasRows = 1;
    this.indices = { vert: 0, horiz: 0, diag1: 0, diag2: 0 };
    this.ramp = '@%#+=-. ';
    this.rampLength = this.ramp.length;
    this.sourceEl = null;
    this.sourceStatic = false;
  }

  _initBuffers() {
    const gl = this.gl;
    // Full-screen triangle covering clip space.
    const positions = new Float32Array([-1, -1, 3, -1, -1, 3]);
    this.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    this.locPos = gl.getAttribLocation(this.program, 'a_position');
    gl.enableVertexAttribArray(this.locPos);
    gl.vertexAttribPointer(this.locPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _initTextures() {
    const gl = this.gl;

    // Source texture (LINEAR — sampled at cell centres for the downsampled look).
    this.texSource = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texSource);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    // Glyph atlas (NEAREST = crisp glyph edges).
    this.texAtlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texAtlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    // Ramp texture (RED, NEAREST) — each texel holds a glyph atlas index.
    this.texRamp = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texRamp);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RED, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);

    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                         */
  /* ------------------------------------------------------------------ */

  resize(width, height) {
    const gl = this.gl;
    this.canvas.width = Math.max(1, Math.floor(width));
    this.canvas.height = Math.max(1, Math.floor(height));
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Rasterise the glyph set into an offscreen monospace atlas and upload it.
   * Characters are packed into a square-ish grid of cells.
   */
  setGlyphChars(chars) {
    const gl = this.gl;
    this.chars = chars || ' ';
    const required = ' @%#+=-.|\\/';
    // Guarantee every required glyph exists in the atlas.
    let effective = this.chars;
    for (let i = 0; i < required.length; i++) {
      if (effective.indexOf(required[i]) === -1) effective += required[i];
    }
    this.chars = effective;

    const off = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(1, 1)
      : document.createElement('canvas');
    const ctx = off.getContext('2d');
    const fontSize = 96;
    ctx.font = fontSize + 'px monospace';
    const cellW = Math.ceil(ctx.measureText('M').width) || Math.ceil(fontSize * 0.62);
    const cellH = fontSize;

    const n = this.chars.length;
    this.atlasCols = Math.ceil(Math.sqrt(n));
    this.atlasRows = Math.ceil(n / this.atlasCols);

    off.width = this.atlasCols * cellW;
    off.height = this.atlasRows * cellH;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = fontSize + 'px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < n; i++) {
      const cx = (i % this.atlasCols) * cellW + cellW / 2;
      const cy = Math.floor(i / this.atlasCols) * cellH + cellH / 2;
      ctx.fillText(this.chars[i], cx, cy);
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texAtlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);

    // Pre-compute indices of the directional rotoscope glyphs.
    const pick = (ch) => {
      const idx = this.chars.indexOf(ch);
      return idx < 0 ? 0 : idx;
    };
    this.indices = {
      vert: pick('|'),
      horiz: pick('-'),
      diag1: pick('/'),
      diag2: pick('\\')
    };
  }

  /**
   * Upload the density ramp as a 1D RED texture; texel i holds the atlas
   * index of ramp character i.
   */
  setRamp(ramp) {
    const gl = this.gl;
    this.ramp = ramp || '@%#+=-. ';
    // Ensure every ramp character exists in the atlas.
    let effective = this.ramp;
    for (let i = 0; i < effective.length; i++) {
      if (this.chars.indexOf(effective[i]) === -1) {
        this.chars += effective[i];
        // Rebuild atlas when the glyph set grows.
        this.setGlyphChars(this.chars);
      }
    }
    this.ramp = effective;
    this.rampLength = this.ramp.length;

    const data = new Uint8Array(this.rampLength);
    for (let i = 0; i < this.rampLength; i++) {
      data[i] = this.chars.indexOf(this.ramp[i]);
      if (data[i] < 0) data[i] = 0;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texRamp);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RED, this.rampLength, 1, 0,
                  gl.RED, gl.UNSIGNED_BYTE, data);
  }

  /**
   * Bind a source element. If static is true the texture is uploaded once
   * (images). Otherwise it is refreshed every frame (video / canvas).
   */
  setSource(el, isStatic) {
    this.sourceEl = el;
    this.sourceStatic = !!isStatic;
    if (isStatic && el) {
      this._uploadSource(el);
    }
  }

  /** Re-upload the current frame of a video / canvas / webcam source. */
  updateSource() {
    const el = this.sourceEl;
    if (!el || this.sourceStatic) return;
    // Skip video frames that have no data yet.
    if (el.readyState !== undefined && el.readyState < 1) return;
    this._uploadSource(el);
  }

  _uploadSource(el) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texSource);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  _sourceSize() {
    const el = this.sourceEl;
    if (!el) return { w: 1, h: 1 };
    const w = el.videoWidth || el.naturalWidth || el.width || 1;
    const h = el.videoHeight || el.naturalHeight || el.height || 1;
    return { w, h };
  }

  getChars() {
    return this.chars;
  }

  getIndices() {
    return this.indices;
  }

  /**
   * Single-pass draw.
   * params: cols, rows, edgeThreshold, contrast, lumaKey, lumaKeyInvert,
   *         mode (0|1), colorMode (0..3), tint [r,g,b] 0..1, ramp string.
   */
  draw(params) {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const size = this._sourceSize();

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(this.locPos);
    gl.vertexAttribPointer(this.locPos, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texSource);
    gl.uniform1i(this.locs.u_source, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texAtlas);
    gl.uniform1i(this.locs.u_glyphAtlas, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texRamp);
    gl.uniform1i(this.locs.u_rampTex, 2);

    gl.uniform2f(this.locs.u_resolution, w, h);
    gl.uniform2f(this.locs.u_sourceSize, size.w, size.h);
    gl.uniform2f(this.locs.u_glyphAtlasDim, this.atlasCols, this.atlasRows);

    gl.uniform1i(this.locs.u_cols, params.cols);
    gl.uniform1i(this.locs.u_rows, params.rows);
    gl.uniform1f(this.locs.u_edgeThreshold, params.edgeThreshold);
    gl.uniform1f(this.locs.u_contrast, params.contrast);
    gl.uniform1f(this.locs.u_lumaKey, params.lumaKey);
    gl.uniform1i(this.locs.u_lumaKeyInvert, params.lumaKeyInvert ? 1 : 0);
    gl.uniform1i(this.locs.u_colorMode, params.colorMode);
    gl.uniform3fv(this.locs.u_tintColor, params.tint);
    gl.uniform1i(this.locs.u_mode, params.mode);
    gl.uniform1f(this.locs.u_rampLength, this.rampLength);
    gl.uniform1f(this.locs.u_idxVert, this.indices.vert);
    gl.uniform1f(this.locs.u_idxHoriz, this.indices.horiz);
    gl.uniform1f(this.locs.u_idxDiag1, this.indices.diag1);
    gl.uniform1f(this.locs.u_idxDiag2, this.indices.diag2);
    gl.uniform3fv(this.locs.u_edgeColor, params.edgeColor);
    gl.uniform3fv(this.locs.u_fillColor, params.fillColor);
    gl.uniform3fv(this.locs.u_gradStart, params.gradStart);
    gl.uniform3fv(this.locs.u_gradEnd, params.gradEnd);
    gl.uniform1i(this.locs.u_gradBy, params.gradBy);
    gl.uniform1f(this.locs.u_time, params.time);
    gl.uniform1i(this.locs.u_edgeFillDiff, params.edgeFillDiff ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  destroy() {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.texSource);
    gl.deleteTexture(this.texAtlas);
    gl.deleteTexture(this.texRamp);
    gl.deleteBuffer(this.buf);
  }
};
})(window);
