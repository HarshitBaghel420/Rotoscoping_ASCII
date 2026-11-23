/**
 * renderertextExporter.js
 * Fast CPU ASCII text extractor.
 *
 * Runs a lightweight Uint8Array luminance + Sobel pass on a tiny downscaled
 * offscreen canvas to produce an exact copy-pasteable / downloadable ASCII
 * string that mirrors the WebGL preview (same Sobel kernels, same thresholds).
 * Zero dependencies.
 */

(function (window) {
  'use strict';

  const LUMA_R = 0.2126;
  const LUMA_G = 0.7152;
  const LUMA_B = 0.0722;
  const PI = Math.PI;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  window.TextExporter = {
    /**
     * @param {Object} opts
     * @param {HTMLImageElement|HTMLVideoElement|HTMLCanvasElement} opts.el - source frame
     * @param {number} opts.cols - grid columns
     * @param {number} opts.rows - grid rows
     * @param {number} opts.edgeThreshold - 0..1 (normalised Sobel magnitude)
     * @param {number} opts.contrast - contrast applied around 0.5 mid-point
     * @param {number} opts.lumaKey - luma-key threshold 0..1
     * @param {boolean} opts.lumaKeyInvert - invert luma-key sense
     * @param {string} opts.mode - 'edges' | 'fill'
     * @param {string} opts.densityRamp - dark->light character ramp
     * @param {string} opts.glyphChars - atlas character string (same order as WebGL)
     * @param {Object} opts.indices - {vert, horiz, diag1, diag2} atlas indices
     * @returns {string} multiline ASCII art
     */
    exportASCII(opts) {
      const {
        el, cols, rows,
        edgeThreshold, contrast, lumaKey, lumaKeyInvert,
        mode, densityRamp, glyphChars, indices
      } = opts;

      // 1. Rasterise the source frame onto a tiny cols x rows canvas.
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.floor(cols));
      tmp.height = Math.max(1, Math.floor(rows));
      const ctx = tmp.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(el, 0, 0, tmp.width, tmp.height);

      // 2. Unpack luminance into a flat Float32Array.
      const img = ctx.getImageData(0, 0, tmp.width, tmp.height).data;
      const n = tmp.width * tmp.height;
      const lum = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        lum[i] = (LUMA_R * img[o] + LUMA_G * img[o + 1] + LUMA_B * img[o + 2]) / 255;
      }

      const sample = (c, r) => {
        const cc = clamp(c, 0, cols - 1);
        const rr = clamp(r, 0, rows - 1);
        return lum[rr * cols + cc];
      };

      const rampLen = densityRamp.length;
      const vertCh = glyphChars[indices.vert] || '|';
      const horizCh = glyphChars[indices.horiz] || '-';
      const diag1Ch = glyphChars[indices.diag1] || '/';
      const diag2Ch = glyphChars[indices.diag2] || '\\';

      // 3. Grid pass — Sobel + edge direction + density ramp mapping.
      const lines = [];
      for (let row = 0; row < rows; row++) {
        let line = '';
        for (let col = 0; col < cols; col++) {
          const i = row * cols + col;
          let c = lum[i];
          c = clamp((c - 0.5) * contrast + 0.5, 0, 1);

          // Luma-key background removal (mirrors the fragment shader).
          const removed = lumaKeyInvert ? c < lumaKey : c > lumaKey;
          let ch = ' ';

          if (!removed) {
            const cr = sample(col + 1, row);
            const cl = sample(col - 1, row);
            const cu = sample(col, row - 1);
            const cd = sample(col, row + 1);
            const cur = sample(col + 1, row - 1);
            const cul = sample(col - 1, row - 1);
            const cdr = sample(col + 1, row + 1);
            const cdl = sample(col - 1, row + 1);

            const Gx = (cr + 2 * cur + cdr) - (cl + 2 * cul + cdl);
            const Gy = (cu + 2 * cur + cul) - (cd + 2 * cdr + cdl);
            const mag = Math.hypot(Gx, Gy) / 4;

            if (mag > edgeThreshold) {
              const angle = Math.atan2(Gy, Gx);
              const a = Math.abs(angle);
              if (a > PI * 3 / 8) {
                ch = vertCh;          // | vertical
              } else if (a < PI / 8) {
                ch = horizCh;         // - horizontal
              } else if (angle > 0) {
                ch = diag1Ch;         // / diagonal
              } else {
                ch = diag2Ch;         // \ diagonal
              }
            } else if (mode === 'fill') {
              const rampIdx = Math.floor((1 - c) * (rampLen - 1) + 0.5);
              ch = densityRamp[clamp(rampIdx, 0, rampLen - 1)] || ' ';
            }
          }
          line += ch;
        }
        lines.push(line);
      }
      return lines.join('\n');
    }
  };
})(window);