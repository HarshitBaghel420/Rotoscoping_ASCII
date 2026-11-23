/**
 * app.js — ASCII Rotoscope Studio
 * Wires input sources, controls, exporter and WebGL renderer.
 * Zero dependencies. Pure Vanilla JS (ES6+).
 */

(function (window) {
  'use strict';

  const DEFAULT_GLYPHS =
    ' @%#+=-.:*;!1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz|/\<>[](){}?&$';
  const DEFAULT_RAMP = '@%#+=-. ';
  const REQUIRED_CHARS = ' @%#+=-.|\\/';

  // ---------- DOM references ----------
  const glCanvas = document.getElementById('glCanvas');
  const viewport = document.getElementById('viewport');
  const sourceVideo = document.getElementById('sourceVideo');
  const fpsBadge = document.getElementById('fpsBadge');
  const toast = document.getElementById('toast');

  const elCols = document.getElementById('cols');
  const lblCols = document.getElementById('valCols');
  const elEdge = document.getElementById('edgeThreshold');
  const lblEdge = document.getElementById('valEdge');
  const elContrast = document.getElementById('contrast');
  const lblContrast = document.getElementById('valContrast');
  const elLuma = document.getElementById('lumaKey');
  const lblLuma = document.getElementById('valLuma');
  const elLumaInv = document.getElementById('lumaKeyInvert');

  const elModeEdges = document.querySelector('input[name="mode"][value="edges"]');
  const elModeFill = document.querySelector('input[name="mode"][value="fill"]');

  const elColorPreset = document.getElementById('colorPreset');
  const elEdgeColor = document.getElementById('edgeColor');
  const elFillColor = document.getElementById('fillColor');
  const elGradientOpts = document.getElementById('gradientOpts');
  const elGradStart = document.getElementById('gradStart');
  const elGradEnd = document.getElementById('gradEnd');
  const elGradBy = document.getElementById('gradBy');
  const elEdgeFillDiff = document.getElementById('edgeFillDiff');
  const elTint = document.getElementById('tintColor');

  const elChars = document.getElementById('glyphChars');
  const elRamp = document.getElementById('densityRamp');

  const elFile = document.getElementById('fileInput');
  const btnFile = document.getElementById('btnFile');
  const btnWebcam = document.getElementById('btnWebcam');
  const btnCopy = document.getElementById('btnCopy');
  const btnTxt = document.getElementById('btnTxt');
  const btnPng = document.getElementById('btnPng');
  const btnRecord = document.getElementById('btnRecord');

  // ---------- Renderer ----------
  const renderer = new WebGLAsciiRenderer(glCanvas);

  // ---------- State ----------
  const state = {
    cols: 80,
    edgeThreshold: 0.35,
    contrast: 1.6,
    lumaKey: 1.0,
    lumaKeyInvert: false,
    mode: 'edges',        // 'edges' | 'fill'
    colorPreset: 'green', // green | red | blue | cyan | magenta | yellow | orange | purple | white | tint | source | ink | rainbow | gradient
    tint: [0, 1, 0.35],
    edgeColor: [0, 1, 0.35],
    fillColor: [0, 1, 0.35],
    gradStart: [1, 0, 0.33],
    gradEnd: [0, 1, 0.66],
    gradBy: 0,            // 0 luminance, 1 x, 2 y
    edgeFillDiff: false,
    glyphChars: DEFAULT_GLYPHS,
    densityRamp: DEFAULT_RAMP,
    source: null,         // { el, type: 'image'|'video'|'webcam'|'procedural' }
    recording: false
  };

  let webcamStream = null;

  // ---------- Procedural demo source (animated, shows instantly on load) ----------
  const procCanvas = document.createElement('canvas');
  procCanvas.width = 1280;
  procCanvas.height = 720;
  const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

  function drawProcedural(ctx, w, h, t) {
    // Animated gradient background.
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#060a0e');
    g.addColorStop(0.4, '#0b121e');
    g.addColorStop(0.6, '#0a0e16');
    g.addColorStop(1, '#05080c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2;

    // Rotating radial sweep lines.
    ctx.lineWidth = 4;
    for (let i = 0; i < 5; i++) {
      const a = t * 0.5 + i * (Math.PI * 2 / 5);
      const r1 = 40 + Math.sin(t * 2 + i) * 20;
      const r2 = 300;
      ctx.strokeStyle = 'rgba(0, 255, 65, ' + (0.35 + 0.35 * Math.sin(t + i)) + ')';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }

    // Moving circles.
    ctx.fillStyle = 'rgba(0, 255, 65, 0.25)';
    for (let i = 0; i < 4; i++) {
      const x = cx + Math.cos(t * 0.4 + i) * 160 + Math.sin(t * 0.7) * 100;
      const y = cy + Math.sin(t * 0.5 + i) * 110 - Math.cos(t * 0.3) * 60;
      ctx.beginPath();
      ctx.arc(x, y, 35 + Math.sin(t + i) * 15, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#00ff41';
    ctx.font = 'bold 52px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ASCII ROTOSCOPE STUDIO', cx, cy - 26);

    ctx.fillStyle = '#8a8f98';
    ctx.font = '22px monospace';
    ctx.fillText('Drop an image or video • Live webcam • Export PNG / TXT / WebM', cx, cy + 14);
  }

  function startProcedural() {
    state.source = { el: procCanvas, type: 'procedural' };
  }

  // ---------- Helpers ----------
  function unionChars(a, b) {
    const seen = new Set();
    let out = '';
    const add = (ch) => { if (!seen.has(ch)) { seen.add(ch); out += ch; } };
    for (let i = 0; i < a.length; i++) add(a[i]);
    for (let i = 0; i < b.length; i++) add(b[i]);
    return out;
  }

  function presetToInt(preset) {
    switch (preset) {
      case 'green': return 0;
      case 'red': return 1;
      case 'blue': return 2;
      case 'cyan': return 3;
      case 'magenta': return 4;
      case 'yellow': return 5;
      case 'orange': return 6;
      case 'purple': return 7;
      case 'white': return 8;
      case 'tint': return 9;
      case 'source': return 10;
      case 'ink': return 13;
      case 'rainbow': return 11;
      case 'gradient': return 12;
      default: return 0;
    }
  }

  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) } : { r: 0, g: 255, b: 65 };
  }

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 1800);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---------- Computed render parameters ----------
  function params() {
    const rect = viewport.getBoundingClientRect();
    const rows = Math.max(1, Math.round(state.cols * ((rect.height || 1) / (rect.width || 1)) * 0.55));
    return {
      cols: state.cols,
      rows,
      edgeThreshold: state.edgeThreshold,
      contrast: state.contrast,
      lumaKey: state.lumaKey,
      lumaKeyInvert: state.lumaKeyInvert,
      mode: state.mode === 'fill' ? 1 : 0,
      colorMode: presetToInt(state.colorPreset),
      tint: state.tint,
      edgeColor: state.edgeColor,
      fillColor: state.fillColor,
      gradStart: state.gradStart,
      gradEnd: state.gradEnd,
      gradBy: state.gradBy,
      edgeFillDiff: state.edgeFillDiff,
      time: state.colorPreset === 'rainbow' ? performance.now() * 0.001 : 0,
      ramp: state.densityRamp
    };
  }

  function applyTypography() {
    // Union user glyphs, ramp chars and required rotoscope chars so the
    // atlas always contains every glyph the shader can request.
    const effective = unionChars(unionChars(state.glyphChars, state.densityRamp), REQUIRED_CHARS);
    renderer.setGlyphChars(effective);
    renderer.setRamp(state.densityRamp);
    elChars.value = state.glyphChars;
    elRamp.value = state.densityRamp;
  }

  function setSource(el, type) {
    state.source = { el, type };
    renderer.setSource(el, type === 'image');
  }

  function loadFile(file) {
    if (!file) return;
    if (file.type.startsWith('image/')) {
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(img.src);
        setSource(img, 'image');
      };
      img.onerror = function () {
        URL.revokeObjectURL(img.src);
        alert('Failed to load image.');
      };
      img.src = URL.createObjectURL(file);
    } else if (file.type.startsWith('video/')) {
      sourceVideo.src = URL.createObjectURL(file);
      sourceVideo.onloadedmetadata = function () {
        sourceVideo.play().catch(function () { /* autoplay blocked; user can press play */ });
      };
      setSource(sourceVideo, 'video');
    } else {
      alert('Unsupported file type: ' + file.type);
    }
  }

  async function toggleWebcam() {
    if (state.source && state.source.type === 'webcam') {
      stopWebcam();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720 },
        audio: false
      });
      sourceVideo.srcObject = stream;
      await sourceVideo.play();
      setSource(sourceVideo, 'webcam');
      webcamStream = stream;
      btnWebcam.classList.add('active');
      btnWebcam.textContent = 'Stop Webcam';
    } catch (err) {
      alert('Webcam access denied or unavailable: ' + err.message);
    }
  }

  function stopWebcam() {
    if (webcamStream) {
      webcamStream.getTracks().forEach(function (t) { t.stop(); });
      webcamStream = null;
    }
    sourceVideo.srcObject = null;
    btnWebcam.classList.remove('active');
    btnWebcam.textContent = 'Live Webcam';
    startProcedural();
  }

  // ---------- Export ----------
  function copyASCII() {
    const src = state.source;
    if (!src) return;
    const p = params();
    const text = TextExporter.exportASCII({
      el: src.el,
      cols: p.cols,
      rows: p.rows,
      edgeThreshold: p.edgeThreshold,
      contrast: p.contrast,
      lumaKey: p.lumaKey,
      lumaKeyInvert: p.lumaKeyInvert,
      mode: p.mode === 1 ? 'fill' : 'edges',
      densityRamp: p.ramp,
      glyphChars: renderer.getChars(),
      indices: renderer.getIndices()
    });
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('Copied ASCII text to clipboard');
      }, function () {
        showToast('Copy failed');
      });
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast('Copied ASCII text to clipboard');
      } catch (e) {
        showToast('Copy failed');
      }
      document.body.removeChild(ta);
    }
  }

  function downloadASCII() {
    const src = state.source;
    if (!src) return;
    const p = params();
    const text = TextExporter.exportASCII({
      el: src.el,
      cols: p.cols,
      rows: p.rows,
      edgeThreshold: p.edgeThreshold,
      contrast: p.contrast,
      lumaKey: p.lumaKey,
      lumaKeyInvert: p.lumaKeyInvert,
      mode: p.mode === 1 ? 'fill' : 'edges',
      densityRamp: p.ramp,
      glyphChars: renderer.getChars(),
      indices: renderer.getIndices()
    });
    const blob = new Blob([text], { type: 'text/plain; charset=utf-8' });
    downloadBlob(blob, 'ascii-rotoscope.txt');
    showToast('Downloaded ASCII .TXT');
  }

  function exportPNG() {
    glCanvas.toBlob(function (blob) {
      downloadBlob(blob, 'ascii-rotoscope.png');
      showToast('Exported PNG');
    }, 'image/png');
  }

  let mediaRecorder = null;
  let recordedChunks = [];

  function toggleRecord() {
    if (state.recording) {
      mediaRecorder.stop();
      state.recording = false;
      btnRecord.classList.remove('recording');
      btnRecord.textContent = 'Record WebM (60 FPS)';
      return;
    }
    const stream = glCanvas.captureStream(60);
    let mime = 'video/webm; codecs=vp9';
    if (!MediaRecorder.isTypeSupported(mime)) {
      mime = 'video/webm';
    }
    try {
      mediaRecorder = new MediaRecorder(stream, { mimeType: mime });
    } catch (e) {
      mediaRecorder = new MediaRecorder(stream);
    }
    recordedChunks = [];
    mediaRecorder.ondataavailable = function (e) {
      if (e.data && e.data.size) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = function () {
      const blob = new Blob(recordedChunks, { type: mime });
      downloadBlob(blob, 'ascii-rotoscope.webm');
      stream.getTracks().forEach(function (t) { t.stop(); });
      mediaRecorder = null;
      showToast('Recorded WebM video');
    };
    mediaRecorder.start(1000);
    state.recording = true;
    btnRecord.classList.add('recording');
    btnRecord.textContent = 'Stop Recording';
  }

  // ---------- Controls wiring ----------
  elCols.addEventListener('input', function (e) {
    state.cols = parseInt(e.target.value, 10) || 20;
    lblCols.textContent = state.cols;
  });
  elEdge.addEventListener('input', function (e) {
    state.edgeThreshold = parseFloat(e.target.value);
    lblEdge.textContent = state.edgeThreshold;
  });
  elContrast.addEventListener('input', function (e) {
    state.contrast = parseFloat(e.target.value);
    lblContrast.textContent = state.contrast;
  });
  elLuma.addEventListener('input', function (e) {
    state.lumaKey = parseFloat(e.target.value);
    lblLuma.textContent = state.lumaKey.toFixed(2);
  });
  elLumaInv.addEventListener('change', function (e) {
    state.lumaKeyInvert = e.target.checked;
  });

  [elModeEdges, elModeFill].forEach(function (rb) {
    rb.addEventListener('change', function () {
      state.mode = document.querySelector('input[name="mode"]:checked').value;
    });
  });
  elColorPreset.addEventListener('change', function (e) {
    state.colorPreset = e.target.value;
    const isGradient = state.colorPreset === 'gradient';
    elGradientOpts.style.display = isGradient ? '' : 'none';
    const isTint = state.colorPreset === 'tint';
    elTint.disabled = !isTint;
    document.getElementById('tintControl').style.display = isTint ? '' : 'none';
  });
  elTint.addEventListener('input', function (e) {
    const rgb = hexToRgb(e.target.value);
    state.tint = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  });
  elEdgeColor.addEventListener('input', function (e) {
    const rgb = hexToRgb(e.target.value);
    state.edgeColor = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  });
  elFillColor.addEventListener('input', function (e) {
    const rgb = hexToRgb(e.target.value);
    state.fillColor = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  });
  elGradStart.addEventListener('input', function (e) {
    const rgb = hexToRgb(e.target.value);
    state.gradStart = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  });
  elGradEnd.addEventListener('input', function (e) {
    const rgb = hexToRgb(e.target.value);
    state.gradEnd = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  });
  elGradBy.addEventListener('change', function (e) {
    state.gradBy = e.target.value === 'x' ? 1 : e.target.value === 'y' ? 2 : 0;
  });
  elEdgeFillDiff.addEventListener('change', function (e) {
    state.edgeFillDiff = e.target.checked;
  });

  elChars.addEventListener('input', function (e) {
    state.glyphChars = e.target.value || DEFAULT_GLYPHS;
    applyTypography();
  });
  elRamp.addEventListener('input', function (e) {
    state.densityRamp = e.target.value || DEFAULT_RAMP;
    applyTypography();
  });

  btnFile.addEventListener('click', function () { elFile.click(); });
  elFile.addEventListener('change', function (e) { loadFile(e.target.files[0]); });
  btnWebcam.addEventListener('click', toggleWebcam);
  btnCopy.addEventListener('click', copyASCII);
  btnTxt.addEventListener('click', downloadASCII);
  btnPng.addEventListener('click', exportPNG);
  btnRecord.addEventListener('click', toggleRecord);

  // Drag & drop on the viewport.
  ['dragenter', 'dragover'].forEach(function (ev) {
    viewport.addEventListener(ev, function (e) { e.preventDefault(); }, false);
  });
  viewport.addEventListener('drop', function (e) {
    e.preventDefault();
    loadFile(e.dataTransfer.files[0]);
  }, false);

  window.addEventListener('resize', function () {
    renderer.resize(viewport.clientWidth, viewport.clientHeight);
  });

  // ---------- Initialise ----------
  lblCols.textContent = elCols.value;
  lblEdge.textContent = elEdge.value;
  lblContrast.textContent = elContrast.value;
  lblLuma.textContent = parseFloat(elLuma.value).toFixed(2);
  elTint.disabled = state.colorPreset !== 'tint';
  document.getElementById('tintControl').style.display = state.colorPreset === 'tint' ? '' : 'none';
  applyTypography();
  renderer.resize(viewport.clientWidth, viewport.clientHeight);
  startProcedural();

  // ---------- Render loop ----------
  let last = performance.now();
  const frameTimes = [];

  function loop(now) {
    last = now;

    // Rolling FPS / frame-time telemetry.
    frameTimes.push(now);
    while (frameTimes[0] < now - 1000) frameTimes.shift();
    const fps = frameTimes.length;
    const frameMs = fps ? (1000 / fps).toFixed(1) : '--';
    fpsBadge.textContent = 'FPS: ' + fps + '   ' + frameMs + ' ms';

    const src = state.source;
    if (src) {
      if (src.type === 'procedural') {
        drawProcedural(procCtx, procCanvas.width, procCanvas.height, now * 0.001);
      }
      if (src.type !== 'image') {
        renderer.updateSource();
      }
    }

    renderer.draw(params());
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

})(window);