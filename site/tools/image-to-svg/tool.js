import { formatBytes, debounce, splitFilename } from '/assets/js/format.js?v=1';
import { bindDropZone } from '/assets/js/file.js?v=1';
import { downloadBlob, downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';
import { createVTracer } from './vendor/vtracer-0.0.3/index.js';

const $ = (id) => document.getElementById(id);
const MAX_FILE = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const AUTO_TRACE_MAX_PIXELS = 4_000_000;
const MAX_EDGE = 1500;
const MAX_EXPORT_EDGE = 4096;
const MAX_EXPORT_PIXELS = 16_000_000;
const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/gif'];

const els = {
  dropZone: $('dropZone'),
  chooseBtn: $('chooseBtn'),
  fileInput: $('fileInput'),
  fileMeta: $('fileMeta'),
  smallImageHint: $('smallImageHint'),
  errorBox: $('errorBox'),
  iosWarning: $('iosWarning'),
  modeSelect: $('modeSelect'),
  curveMode: $('curveMode'),
  bwFields: $('bwFields'),
  colorFields: $('colorFields'),
  regenerateBtn: $('regenerateBtn'),
  resetBtn: $('resetBtn'),
  largeHint: $('largeHint'),
  previewSplit: $('previewSplit'),
  originalImg: $('originalImg'),
  originalPlaceholder: $('originalPlaceholder'),
  svgImg: $('svgImg'),
  svgPlaceholder: $('svgPlaceholder'),
  zoomSelect: $('zoomSelect'),
  spinner: $('spinner'),
  statusText: $('statusText'),
  cancelBtn: $('cancelBtn'),
  statPaths: $('statPaths'),
  statSize: $('statSize'),
  statNodes: $('statNodes'),
  statDims: $('statDims'),
  filenameInput: $('filenameInput'),
  downloadSvgBtn: $('downloadSvgBtn'),
  copySvgBtn: $('copySvgBtn'),
  exportHint: $('exportHint'),
};

const RANGE_LABELS = [
  ['threshold', 'thresholdVal', (v) => String(v)],
  ['denoise', 'denoiseVal', (v) => String(v)],
  ['alphamax', 'alphamaxVal', (v) => Number(v).toFixed(2)],
  ['opttolerance', 'opttoleranceVal', (v) => Number(v).toFixed(2)],
  ['minArea', 'minAreaVal', (v) => String(v)],
  ['maxColors', 'maxColorsVal', (v) => String(v)],
  ['filterSpeckle', 'filterSpeckleVal', (v) => String(v)],
  ['pathPrecision', 'pathPrecisionVal', (v) => String(v)],
  ['simplify', 'simplifyVal', (v) => (Number(v) === 0 ? '0' : Number(v).toFixed(2))],
];

const PRESETS = {
  logo: { mode: 'color', maxColors: 8, filterSpeckle: 4, pathPrecision: 3, simplify: 0, curveMode: 'spline' },
  lineart: { mode: 'bw', threshold: 128, denoise: 0, alphamax: 1, opttolerance: 0.2, minArea: 2 },
  illustration: { mode: 'color', maxColors: 16, filterSpeckle: 4, pathPrecision: 3, simplify: 0, curveMode: 'spline' },
  scan: { mode: 'bw', threshold: 150, denoise: 1, alphamax: 1, opttolerance: 0.2, minArea: 4 },
};

const DEFAULTS = {
  threshold: 128, denoise: 0, alphamax: 1, opttolerance: 0.2, minArea: 2,
  maxColors: 16, filterSpeckle: 4, pathPrecision: 3, simplify: 0, curveMode: 'spline',
};

let source = null;
let lastSvg = '';
let svgUrl = '';
let origUrl = '';
let vtracer = null;
let currentJob = 0;
let activeCancel = null;
let applyingPreset = false;
let viewMode = 'both';

function iosVersion() {
  const ua = navigator.userAgent || '';
  if (!/iP(hone|ad|od)/.test(ua)) return null;
  const m = /OS (\d+)[_.](\d+)/.exec(ua);
  if (!m) return null;
  return Number(m[1]) + Number(m[2]) / 10;
}

const isOldIos = (() => {
  const v = iosVersion();
  return v !== null && v < 16.4;
})();

if (isOldIos) els.iosWarning.classList.remove('hidden');

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove('hidden');
}

function clearError() {
  els.errorBox.textContent = '';
  els.errorBox.classList.add('hidden');
}

function setStatus(text, showSpinner = false) {
  els.statusText.textContent = text;
  els.spinner.classList.toggle('hidden', !showSpinner);
}

function setBusy(busy) {
  els.regenerateBtn.disabled = busy || !source;
  els.cancelBtn.classList.toggle('hidden', !busy);
  els.modeSelect.disabled = busy;
}

function updateVisibility() {
  const isBw = els.modeSelect.value === 'bw';
  els.bwFields.classList.toggle('hidden', !isBw);
  els.colorFields.classList.toggle('hidden', isBw);
}

function syncLabels() {
  for (const [inputId, outputId, fmt] of RANGE_LABELS) {
    const input = $(inputId);
    const output = $(outputId);
    if (input && output) output.textContent = fmt(input.value);
  }
}

function readParams() {
  if (els.modeSelect.value === 'bw') {
    return {
      mode: 'bw',
      threshold: Number($('threshold').value),
      denoise: Number($('denoise').value),
      alphamax: Number($('alphamax').value),
      opttolerance: Number($('opttolerance').value),
      minArea: Number($('minArea').value),
    };
  }
  return {
    mode: 'color',
    maxColors: Number($('maxColors').value),
    filterSpeckle: Number($('filterSpeckle').value),
    pathPrecision: Number($('pathPrecision').value),
    simplify: Number($('simplify').value),
    curveMode: $('curveMode').value,
  };
}

function clearPresetActive() {
  document.querySelectorAll('.preset-btn').forEach((btn) => btn.classList.remove('is-active'));
}

function applyPreset(name) {
  const preset = PRESETS[name];
  if (!preset) return;
  applyingPreset = true;
  clearPresetActive();
  document.querySelector(`.preset-btn[data-preset="${name}"]`)?.classList.add('is-active');
  els.modeSelect.value = preset.mode;
  for (const [key, value] of Object.entries(preset)) {
    if (key === 'mode') continue;
    const input = $(key);
    if (input) input.value = String(value);
  }
  updateVisibility();
  syncLabels();
  applyingPreset = false;
}

const scheduleRetrace = debounce(() => {
  if (source && source.area <= AUTO_TRACE_MAX_PIXELS && !applyingPreset) runTrace();
}, 300);

function onControlsChanged() {
  syncLabels();
  if (!applyingPreset) clearPresetActive();
  updateVisibility();
}

function terminateVTracer() {
  if (vtracer) {
    try { vtracer.terminate(); } catch { /* ignore */ }
    vtracer = null;
  }
}

function cancelActive() {
  if (activeCancel) {
    const cancel = activeCancel;
    activeCancel = null;
    cancel();
  }
  terminateVTracer();
}

function traceBw(jobId, params) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('./trace.worker.js?v=1', { type: 'module' });
    let settled = false;
    const cleanup = () => {
      worker.terminate();
      if (activeCancel === cancel) activeCancel = null;
    };
    const cancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const err = new Error('Cancelled');
      err.cancelled = true;
      reject(err);
    };
    activeCancel = cancel;
    worker.onmessage = (event) => {
      if (settled || event.data.jobId !== jobId) return;
      settled = true;
      cleanup();
      if (event.data.ok) resolve(event.data.svg);
      else reject(new Error(event.data.error || 'Tracing failed'));
    };
    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(event.message || 'Worker failed to start'));
    };
    const copy = source.pixels.slice();
    worker.postMessage({
      type: 'trace-bw',
      jobId,
      width: source.w,
      height: source.h,
      buffer: copy.buffer,
      params,
    }, [copy.buffer]);
  });
}

function traceColor(params) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cancel = () => {
      if (settled) return;
      settled = true;
      terminateVTracer();
      const err = new Error('Cancelled');
      err.cancelled = true;
      reject(err);
    };
    activeCancel = cancel;
    if (!vtracer) vtracer = createVTracer();
    const longEdge = Math.max(source.w, source.h);
    const effectiveSpeckle = longEdge >= 1000
      ? params.filterSpeckle
      : Math.floor(params.filterSpeckle * (longEdge / 1000));
    const options = {
      preset: 'poster',
      maxColors: params.maxColors,
      filterSpeckle: effectiveSpeckle,
      pathPrecision: params.pathPrecision,
      mode: params.curveMode,
      optimize: 2,
      colorPrecision: 6,
      layerDifference: 16,
      cornerThreshold: 60,
      lengthThreshold: 4,
      spliceThreshold: 45,
    };
    if (params.simplify > 0) options.simplify = params.simplify;
    vtracer.convertPixels(source.pixels.slice(), source.w, source.h, options).then((svg) => {
      if (settled) return;
      settled = true;
      activeCancel = null;
      resolve(svg);
    }).catch((err) => {
      if (settled) return;
      settled = true;
      activeCancel = null;
      terminateVTracer();
      reject(err);
    });
  });
}

function countNodes(svg) {
  let nodes = 0;
  const re = /\sd="([^"]*)"/g;
  let m;
  while ((m = re.exec(svg)) !== null) {
    const matches = m[1].match(/[MmLlHhVvCcSsQqTtAa]/g);
    if (matches) nodes += matches.length;
  }
  if (!nodes) {
    const any = svg.match(/[MmLlHhVvCcSsQqTtAa]/g);
    if (any) nodes = any.length;
  }
  return nodes;
}

function updateExportButtons() {
  document.querySelectorAll('.export-png').forEach((btn) => {
    const scale = Number(btn.dataset.scale);
    if (!lastSvg || !source) {
      btn.disabled = true;
      btn.title = '';
      return;
    }
    const w = source.w * scale;
    const h = source.h * scale;
    const ok = w <= MAX_EXPORT_EDGE && h <= MAX_EXPORT_EDGE && w * h <= MAX_EXPORT_PIXELS;
    btn.disabled = !ok;
    btn.title = ok ? `Export ${w}×${h} PNG` : 'Disabled: output exceeds 4096 px per side or 16 MP';
  });
}

function finishTrace(svg, elapsedMs) {
  lastSvg = svg;
  if (svgUrl) URL.revokeObjectURL(svgUrl);
  svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  els.svgImg.src = svgUrl;
  els.svgImg.classList.remove('hidden');
  els.svgPlaceholder.classList.add('hidden');

  const bytes = new Blob([svg]).size;
  const paths = (svg.match(/<path\b/g) || []).length;
  els.statPaths.textContent = String(paths);
  els.statSize.textContent = formatBytes(bytes);
  els.statNodes.textContent = String(countNodes(svg));
  els.statDims.textContent = `${source.w}×${source.h}`;
  els.filenameInput.value = `${source.base}.svg`;
  els.downloadSvgBtn.disabled = false;
  els.copySvgBtn.disabled = false;
  updateExportButtons();
  applyZoom();
  const display = elapsedMs < 1000 ? `${Math.round(elapsedMs)} ms` : `${(elapsedMs / 1000).toFixed(1)} s`;
  setStatus(`Done in ${display}.`);
}

async function runTrace() {
  if (!source) return;
  const params = readParams();
  if (params.mode === 'color' && isOldIos) {
    showError('Color tracing requires iOS Safari 16.4 or later. Please update iOS, or use black-and-white mode.');
    return;
  }
  cancelActive();
  clearError();
  const jobId = ++currentJob;
  const started = performance.now();
  setBusy(true);
  setStatus(params.mode === 'bw' ? 'Tracing with Potrace (black & white)…' : 'Tracing with VTracer (color)…', true);
  try {
    const svg = params.mode === 'bw' ? await traceBw(jobId, params) : await traceColor(params);
    if (jobId !== currentJob) return;
    finishTrace(svg, performance.now() - started);
  } catch (err) {
    if (jobId !== currentJob) return;
    if (err && err.cancelled) {
      setStatus('Cancelled.');
    } else {
      showError(`Tracing failed: ${(err && err.message) || 'unknown error'}. Try a simpler image or adjust the settings.`);
      setStatus('Ready.');
    }
  } finally {
    if (jobId === currentJob) setBusy(false);
  }
}

function resetResult() {
  lastSvg = '';
  if (svgUrl) {
    URL.revokeObjectURL(svgUrl);
    svgUrl = '';
  }
  els.svgImg.removeAttribute('src');
  els.svgImg.classList.add('hidden');
  els.svgPlaceholder.classList.remove('hidden');
  els.statPaths.textContent = '—';
  els.statSize.textContent = '—';
  els.statNodes.textContent = '—';
  els.statDims.textContent = '—';
  els.downloadSvgBtn.disabled = true;
  els.copySvgBtn.disabled = true;
  updateExportButtons();
}

function applyZoom() {
  const zoom = Number(els.zoomSelect.value) / 100;
  const targets = [els.originalImg, els.svgImg];
  for (const img of targets) {
    if (img.classList.contains('hidden') || !source) continue;
    if (zoom === 1) {
      img.style.width = '';
      img.style.maxWidth = '100%';
    } else {
      img.style.maxWidth = 'none';
      img.style.width = `${Math.round(source.w * zoom)}px`;
    }
  }
}

function setView(next) {
  viewMode = viewMode === next ? 'both' : next;
  els.previewSplit.classList.toggle('single-original', viewMode === 'original');
  els.previewSplit.classList.toggle('single-result', viewMode === 'result');
  document.querySelectorAll('.compare-toggle [data-view]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(viewMode === btn.dataset.view));
  });
}

async function handleFiles(files) {
  const file = files && files[0];
  if (!file) return;
  clearError();
  const extOk = /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name || '');
  if (file.type ? !ALLOWED.includes(file.type) : !extOk) {
    showError('Unsupported image type. Please choose a PNG, JPG, WebP, BMP or GIF image.');
    return;
  }
  if (file.size > MAX_FILE) {
    showError(`This file is ${formatBytes(file.size)}. The maximum size for image tracing is 10 MB — compress or resize it first.`);
    return;
  }
  currentJob++;
  cancelActive();
  clearError();
  setBusy(false);
  setStatus('Decoding image…', true);
  try {
    const bitmap = await createImageBitmap(file);
    let imgData;
    let w;
    let h;
    try {
      const origW = bitmap.width;
      const origH = bitmap.height;
      if (origW * origH > MAX_PIXELS) {
        showError(`This image is ${(origW * origH / 1e6).toFixed(1)} megapixels. The maximum is 40 MP — resize it first.`);
        setStatus('Ready.');
        return;
      }
      const longEdge = Math.max(origW, origH);
      const scale = longEdge > MAX_EDGE ? MAX_EDGE / longEdge : 1;
      w = Math.max(1, Math.round(origW * scale));
      h = Math.max(1, Math.round(origH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      imgData = ctx.getImageData(0, 0, w, h);
      source = {
        name: file.name,
        base: splitFilename(file.name).base || 'image',
        origW, origH, w, h,
        pixels: imgData.data,
        scaled: scale < 1,
        area: origW * origH,
      };
    } finally {
      bitmap.close?.();
    }

    if (origUrl) URL.revokeObjectURL(origUrl);
    origUrl = URL.createObjectURL(file);
    els.originalImg.src = origUrl;
    els.originalImg.classList.remove('hidden');
    els.originalPlaceholder.classList.add('hidden');
    resetResult();
    els.filenameInput.value = `${source.base}.svg`;
    els.fileMeta.textContent = `${file.name} · ${source.origW}×${source.origH} · ${formatBytes(file.size)}${source.scaled ? ` · scaled to ${source.w}×${source.h} for tracing` : ''}`;
    if (Math.max(source.origW, source.origH) < 250) {
      els.smallImageHint.textContent = `This image is only ${source.origW}×${source.origH}px. Text and fine curves at this size cannot be traced smoothly — a larger source image (2–4× bigger) gives much cleaner SVG. For single-color logos, text or stamps, try Black & white mode.`;
      els.smallImageHint.classList.remove('hidden');
    } else {
      els.smallImageHint.textContent = '';
      els.smallImageHint.classList.add('hidden');
    }
    els.largeHint.hidden = source.area <= AUTO_TRACE_MAX_PIXELS;
    els.regenerateBtn.disabled = false;
    applyZoom();

    if (source.area <= AUTO_TRACE_MAX_PIXELS) {
      await runTrace();
    } else {
      setStatus(`Image loaded (${(source.area / 1e6).toFixed(1)} MP). Click "Generate SVG" to trace.`);
    }
  } catch (err) {
    source = null;
    els.regenerateBtn.disabled = true;
    showError('Could not decode this image. Please try a different PNG, JPG or WebP file.');
    setStatus('Ready.');
  }
}

function resetAll() {
  cancelActive();
  currentJob++;
  source = null;
  if (origUrl) {
    URL.revokeObjectURL(origUrl);
    origUrl = '';
  }
  els.originalImg.removeAttribute('src');
  els.originalImg.classList.add('hidden');
  els.originalPlaceholder.classList.remove('hidden');
  resetResult();
  els.fileInput.value = '';
  els.fileMeta.textContent = '';
  els.smallImageHint.textContent = '';
  els.smallImageHint.classList.add('hidden');
  els.largeHint.hidden = true;
  els.regenerateBtn.disabled = true;
  els.filenameInput.value = 'converted.svg';
  clearError();
  clearPresetActive();
  els.modeSelect.value = 'color';
  for (const [key, value] of Object.entries(DEFAULTS)) {
    const input = $(key);
    if (input) input.value = String(value);
  }
  updateVisibility();
  syncLabels();
  setBusy(false);
  setStatus('Select an image to begin.');
  viewMode = 'both';
  els.previewSplit.classList.remove('single-original', 'single-result');
  document.querySelectorAll('.compare-toggle [data-view]').forEach((btn) => btn.setAttribute('aria-pressed', 'false'));
  els.zoomSelect.value = '100';
}

async function exportPng(scale) {
  if (!lastSvg || !source) return;
  const w = source.w * scale;
  const h = source.h * scale;
  if (w > MAX_EXPORT_EDGE || h > MAX_EXPORT_EDGE || w * h > MAX_EXPORT_PIXELS) {
    showToast('This export size exceeds the 4096 px / 16 MP limit.', 'warn');
    return;
  }
  const url = URL.createObjectURL(new Blob([lastSvg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Could not render SVG'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
    });
    const base = splitFilename(els.filenameInput.value || `${source.base}.svg`).base || source.base;
    downloadBlob(blob, scale === 1 ? `${base}.png` : `${base}@${scale}x.png`);
  } catch (err) {
    showToast('PNG export failed in this browser.', 'error');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Wire up events
els.originalImg.alt = 'Original uploaded image';
els.svgImg.alt = 'Traced SVG preview';

bindDropZone(els.dropZone, els.fileInput, handleFiles);
els.chooseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.fileInput.value = '';
  els.fileInput.click();
});

document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyPreset(btn.dataset.preset);
    if (source && source.area <= AUTO_TRACE_MAX_PIXELS) runTrace();
  });
});

for (const [inputId] of RANGE_LABELS) {
  const input = $(inputId);
  if (input) {
    input.addEventListener('input', () => {
      if (!applyingPreset) {
        clearPresetActive();
        syncLabels();
        scheduleRetrace();
      }
    });
  }
}
els.modeSelect.addEventListener('change', onControlsChanged);
els.curveMode.addEventListener('change', () => {
  if (!applyingPreset) {
    clearPresetActive();
    scheduleRetrace();
  }
});

// Any parameter change inside fields should debounce-retrace (excluding preset apply)
['bwFields', 'colorFields'].forEach((id) => {
  $(id).addEventListener('change', () => {
    if (!applyingPreset) scheduleRetrace();
  });
});

els.regenerateBtn.addEventListener('click', () => runTrace());
els.cancelBtn.addEventListener('click', () => {
  currentJob++;
  cancelActive();
  setBusy(false);
  setStatus('Cancelled.');
});
els.resetBtn.addEventListener('click', resetAll);
els.zoomSelect.addEventListener('change', applyZoom);

document.querySelectorAll('.compare-toggle [data-view]').forEach((btn) => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});

els.downloadSvgBtn.addEventListener('click', () => {
  if (!lastSvg) return;
  const name = els.filenameInput.value.trim() || `${source.base}.svg`;
  downloadText(lastSvg, name.endsWith('.svg') ? name : `${name}.svg`, 'image/svg+xml;charset=utf-8');
});

els.copySvgBtn.addEventListener('click', async () => {
  if (!lastSvg) return;
  const res = await copyText(lastSvg);
  if (res.ok) showToast('SVG code copied to clipboard.', 'success');
  else if (res.reason === 'too-large') showToast(`SVG is larger than ${formatBytes(res.limit)} — download the SVG file instead.`, 'warn', 5000);
  else showToast('Could not access the clipboard. Please download the SVG instead.', 'error');
});

document.querySelectorAll('.export-png').forEach((btn) => {
  btn.addEventListener('click', () => exportPng(Number(btn.dataset.scale)));
});

document.addEventListener('paste', (event) => {
  const target = event.target;
  if (target && target.tagName && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
  const items = Array.from(event.clipboardData?.items || []);
  const imageItem = items.find((it) => it.type && it.type.startsWith('image/'));
  if (imageItem) {
    const file = imageItem.getAsFile();
    if (file) {
      event.preventDefault();
      handleFiles([file]);
    }
  }
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    // no-op placeholder for future mobile resumption handling
  }
});

updateVisibility();
syncLabels();
