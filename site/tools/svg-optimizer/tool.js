import { formatBytes, formatPercent, splitFilename } from '/assets/js/format.js?v=1';
import { bindDropZone, readFileAsText } from '/assets/js/file.js?v=1';
import { downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

const $ = (id) => document.getElementById(id);
const MAX_INPUT = 2 * 1024 * 1024;

const SAMPLE_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Example icon exported from a vector editor -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="120" height="120" viewBox="0 0 120.0000 120.0000" version="1.1">
  <metadata>Editor: ExampleVector 1.0</metadata>
  <title>Sample badge</title>
  <defs>
    <linearGradient id="unused-gradient"><stop offset="0" stop-color="#ff8a00"/></linearGradient>
  </defs>
  <g id="layer-1" fill="none">
    <circle cx="60.000000" cy="60.000000" r="52.000000" fill="#1d4ed8"/>
    <path d="M 35.000000 62.000000 L 52.000000 79.000000 L 86.000000 42.000000" stroke="#ffffff" stroke-width="10.000000" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  </g>
</svg>`;

const els = {
  dropZone: $('dropZone'),
  chooseBtn: $('chooseBtn'),
  fileInput: $('fileInput'),
  fileMeta: $('fileMeta'),
  errorBox: $('errorBox'),
  svgInput: $('svgInput'),
  precision: $('precision'),
  precisionVal: $('precisionVal'),
  removeDefaultAttrs: $('removeDefaultAttrs'),
  mergePaths: $('mergePaths'),
  optimizeBtn: $('optimizeBtn'),
  cancelBtn: $('cancelBtn'),
  resetBtn: $('resetBtn'),
  sampleBtn: $('sampleBtn'),
  clearInputBtn: $('clearInputBtn'),
  spinner: $('spinner'),
  statusText: $('statusText'),
  originalImg: $('originalImg'),
  originalPlaceholder: $('originalPlaceholder'),
  optimizedImg: $('optimizedImg'),
  optimizedPlaceholder: $('optimizedPlaceholder'),
  statBefore: $('statBefore'),
  statAfter: $('statAfter'),
  statSaved: $('statSaved'),
  filenameInput: $('filenameInput'),
  downloadBtn: $('downloadBtn'),
  copyBtn: $('copyBtn'),
};

let worker = null;
let pending = null;
let jobCounter = 0;
let optimized = '';
let originalUrl = '';
let optimizedUrl = '';
let baseName = 'svg';

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove('hidden');
}
function clearError() {
  els.errorBox.textContent = '';
  els.errorBox.classList.add('hidden');
}
function setStatus(text, busy = false) {
  els.statusText.textContent = text;
  els.spinner.classList.toggle('hidden', !busy);
  els.cancelBtn.classList.toggle('hidden', !busy);
}

function readOptions() {
  return {
    precision: Number(els.precision.value),
    mergePaths: els.mergePaths.checked,
    removeDefaultAttrs: els.removeDefaultAttrs.checked,
  };
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker('./svgo.worker.js?v=1', { type: 'module' });
  worker.onmessage = (event) => {
    const data = event.data;
    if (!pending || data.jobId !== pending.jobId) return;
    const { resolve, reject } = pending;
    pending = null;
    if (data.ok) resolve(data);
    else reject(new Error(data.error || 'SVG optimization failed'));
  };
  worker.onerror = (event) => {
    if (!pending) return;
    const { reject } = pending;
    pending = null;
    worker = null;
    reject(new Error(event.message || 'SVG optimizer worker failed to start'));
  };
  return worker;
}

function cancelJob() {
  if (pending) {
    const { reject } = pending;
    pending = null;
    const err = new Error('Cancelled');
    err.cancelled = true;
    reject(err);
  }
  if (worker) {
    worker.terminate();
    worker = null;
  }
}

function runWorker(svg, options) {
  return new Promise((resolve, reject) => {
    const jobId = ++jobCounter;
    pending = { jobId, resolve, reject };
    try {
      ensureWorker().postMessage({ type: 'optimize', jobId, svg, options });
    } catch (err) {
      pending = null;
      reject(err);
    }
  });
}

function revokeUrls() {
  if (originalUrl) {
    URL.revokeObjectURL(originalUrl);
    originalUrl = '';
  }
  if (optimizedUrl) {
    URL.revokeObjectURL(optimizedUrl);
    optimizedUrl = '';
  }
}

function showSvgPreview(imgEl, placeholderEl, svgText, kind) {
  if (kind === 'original' && originalUrl) {
    URL.revokeObjectURL(originalUrl);
    originalUrl = '';
  }
  if (kind === 'optimized' && optimizedUrl) {
    URL.revokeObjectURL(optimizedUrl);
    optimizedUrl = '';
  }
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  if (kind === 'original') originalUrl = url;
  else optimizedUrl = url;
  imgEl.src = url;
  imgEl.classList.remove('hidden');
  placeholderEl.classList.add('hidden');
}

function clearOptimizedResult() {
  optimized = '';
  if (optimizedUrl) {
    URL.revokeObjectURL(optimizedUrl);
    optimizedUrl = '';
  }
  els.optimizedImg.removeAttribute('src');
  els.optimizedImg.classList.add('hidden');
  els.optimizedPlaceholder.classList.remove('hidden');
  els.statBefore.textContent = '—';
  els.statAfter.textContent = '—';
  els.statSaved.textContent = '—';
  els.downloadBtn.disabled = true;
  els.copyBtn.disabled = true;
}

async function optimizeNow() {
  clearError();
  const svg = els.svgInput.value.trim();
  if (!svg) {
    showError('Paste SVG source or upload an .svg file first.');
    return;
  }
  const size = new Blob([svg]).size;
  if (size > MAX_INPUT) {
    showError(`The SVG source is ${formatBytes(size)}. The maximum is 2 MB — simplify or export a smaller SVG first.`);
    return;
  }
  cancelJob();
  els.optimizeBtn.disabled = true;
  setStatus('Optimizing SVG…', true);
  clearOptimizedResult();
  try {
    const result = await runWorker(svg, readOptions());
    if (size > 0) {
      showSvgPreview(els.originalImg, els.originalPlaceholder, svg, 'original');
    }
    optimized = result.data;
    showSvgPreview(els.optimizedImg, els.optimizedPlaceholder, optimized, 'optimized');
    const afterBytes = new Blob([optimized]).size;
    els.statBefore.textContent = formatBytes(size);
    els.statAfter.textContent = formatBytes(afterBytes);
    const saved = size - afterBytes;
    if (saved >= 0) {
      els.statSaved.textContent = `${formatBytes(saved)} (${formatPercent(size ? (saved / size) * 100 : 0)})`;
    } else {
      els.statSaved.textContent = `+${formatBytes(-saved)} larger`;
    }
    els.downloadBtn.disabled = false;
    els.copyBtn.disabled = false;
    const ms = result.ms < 1000 ? `${Math.round(result.ms)} ms` : `${(result.ms / 1000).toFixed(1)} s`;
    setStatus(`Optimized in ${ms} (SVGO ${result.version}).`);
  } catch (err) {
    if (err && err.cancelled) {
      setStatus('Optimization cancelled.');
    } else {
      showError(`Could not optimize this SVG: ${(err && err.message) || 'invalid SVG source'}`);
      setStatus('Ready.');
    }
  } finally {
    els.optimizeBtn.disabled = els.svgInput.value.trim().length === 0;
  }
}

async function handleFile(file) {
  if (!file) return;
  clearError();
  clearOptimizedResult();
  if (!/\.svg$/i.test(file.name || '') && file.type !== 'image/svg+xml') {
    showError('Please choose an .svg file.');
    return;
  }
  if (file.size > MAX_INPUT) {
    showError(`This file is ${formatBytes(file.size)}. The maximum SVG size is 2 MB.`);
    return;
  }
  try {
    const text = await readFileAsText(file);
    if (!text.trim()) {
      showError('This SVG file is empty.');
      return;
    }
    els.svgInput.value = text;
    els.optimizeBtn.disabled = false;
    baseName = splitFilename(file.name).base || 'svg';
    els.filenameInput.value = `${baseName}.optimized.svg`;
    els.fileMeta.textContent = `${file.name} · ${formatBytes(file.size)}`;
    showSvgPreview(els.originalImg, els.originalPlaceholder, text, 'original');
    await optimizeNow();
  } catch (err) {
    showError('Could not read this SVG file.');
  }
}

function clearInputOnly() {
  cancelJob();
  els.svgInput.value = '';
  els.fileInput.value = '';
  els.fileMeta.textContent = '';
  baseName = 'svg';
  els.filenameInput.value = 'optimized.svg';
  if (originalUrl) {
    URL.revokeObjectURL(originalUrl);
    originalUrl = '';
  }
  els.originalImg.removeAttribute('src');
  els.originalImg.classList.add('hidden');
  els.originalPlaceholder.classList.remove('hidden');
  clearOptimizedResult();
  clearError();
  setStatus('Upload or paste an SVG to begin.');
  els.optimizeBtn.disabled = true;
}

function resetAll() {
  clearInputOnly();
  els.precision.value = '3';
  els.precisionVal.textContent = '3';
  els.removeDefaultAttrs.checked = true;
  els.mergePaths.checked = false;
}

bindDropZone(els.dropZone, els.fileInput, (files) => handleFile(files[0]));
els.chooseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.fileInput.value = '';
  els.fileInput.click();
});

els.svgInput.addEventListener('input', () => {
  els.optimizeBtn.disabled = els.svgInput.value.trim().length === 0;
});

els.precision.addEventListener('input', () => {
  els.precisionVal.textContent = String(els.precision.value);
});

els.optimizeBtn.addEventListener('click', optimizeNow);
els.cancelBtn.addEventListener('click', () => {
  cancelJob();
  setStatus('Optimization cancelled.');
  els.optimizeBtn.disabled = els.svgInput.value.trim().length === 0;
});
els.sampleBtn.addEventListener('click', () => {
  els.svgInput.value = SAMPLE_SVG;
  els.filenameInput.value = 'sample.optimized.svg';
  els.fileMeta.textContent = 'Sample SVG';
  els.optimizeBtn.disabled = false;
  clearError();
  optimizeNow();
});
els.clearInputBtn.addEventListener('click', clearInputOnly);
els.resetBtn.addEventListener('click', resetAll);

els.downloadBtn.addEventListener('click', () => {
  if (!optimized) return;
  let name = els.filenameInput.value.trim() || 'optimized.svg';
  if (!name.toLowerCase().endsWith('.svg')) name += '.svg';
  downloadText(optimized, name, 'image/svg+xml;charset=utf-8');
});

els.copyBtn.addEventListener('click', async () => {
  if (!optimized) return;
  const res = await copyText(optimized);
  if (res.ok) showToast('SVG code copied to clipboard.', 'success');
  else if (res.reason === 'too-large') showToast(`SVG is larger than ${formatBytes(res.limit)} — download the SVG file instead.`, 'warn', 5000);
  else showToast('Could not access the clipboard. Please download the SVG instead.', 'error');
});

setStatus('Upload or paste an SVG to begin.');
