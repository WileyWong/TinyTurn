import { formatBytes, formatPercent, sanitizeFilename } from '/assets/js/format.js?v=1';
import { bindDropZone, getBatchLimit } from '/assets/js/file.js?v=1';
import { downloadBlob } from '/assets/js/download.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

const $ = (id) => document.getElementById(id);

const MAX_FILE = 20 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const ALLOWED = ['image/png', 'image/jpeg', 'image/webp'];
const MIME = { jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png' };
const EXT = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' };

const els = {
  dropZone: $('dropZone'),
  chooseBtn: $('chooseBtn'),
  fileInput: $('fileInput'),
  limitNote: $('limitNote'),
  errorBox: $('errorBox'),
  formatSelect: $('formatSelect'),
  webpHint: $('webpHint'),
  quality: $('quality'),
  qualityVal: $('qualityVal'),
  qualityField: $('qualityField'),
  qualityHint: $('qualityHint'),
  maxWidth: $('maxWidth'),
  maxHeight: $('maxHeight'),
  bgColor: $('bgColor'),
  bgField: $('bgField'),
  compressBtn: $('compressBtn'),
  clearBtn: $('clearBtn'),
  cancelBtn: $('cancelBtn'),
  statusText: $('statusText'),
  spinner: $('spinner'),
  summary: $('summary'),
  results: $('results'),
  downloadAllBtn: $('downloadAllBtn'),
};

let items = [];
let nextId = 1;
let processing = false;
let cancelRequested = false;
let webpSupported = false;

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove('hidden');
}
function clearError() {
  els.errorBox.textContent = '';
  els.errorBox.classList.add('hidden');
}

async function detectWebp() {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const type = await new Promise((resolve) => {
    try {
      c.toBlob((blob) => resolve(blob ? blob.type : ''), 'image/webp', 0.8);
    } catch {
      resolve('');
    }
  });
  webpSupported = type === 'image/webp';
  if (!webpSupported) {
    const opt = els.formatSelect.querySelector('option[value="webp"]');
    if (opt) {
      opt.disabled = true;
      opt.hidden = true;
    }
    if (els.formatSelect.value === 'webp') els.formatSelect.value = 'jpeg';
    els.webpHint.classList.remove('hidden');
  }
}

function updateControls() {
  const format = els.formatSelect.value;
  const qualityDisabled = format === 'png';
  els.quality.disabled = qualityDisabled;
  els.qualityVal.textContent = String(els.quality.value);
  els.qualityField.classList.toggle('is-disabled', qualityDisabled);
  els.qualityHint.textContent = qualityDisabled
    ? 'PNG is lossless, so the quality slider has no effect. Re-encoding may produce a larger file.'
    : 'Higher quality means larger files.';
  els.bgField.classList.toggle('hidden', format !== 'jpeg');
}

function batchLimit() {
  return getBatchLimit();
}

function updateLimitNote() {
  els.limitNote.textContent = `Per file: max 20 MB and 40 MP · batch total on this device: ${formatBytes(batchLimit())}`;
}

function setBusy(busy) {
  processing = busy;
  els.compressBtn.disabled = busy || items.length === 0;
  els.clearBtn.disabled = busy;
  els.cancelBtn.classList.toggle('hidden', !busy);
  els.dropZone.classList.toggle('is-busy', busy);
  els.spinner.classList.toggle('hidden', !busy);
}

function setStatus(text) {
  els.statusText.textContent = text;
}

function revokeItem(item) {
  if (item.resultUrl) {
    URL.revokeObjectURL(item.resultUrl);
    item.resultUrl = '';
  }
}

function clearResults() {
  for (const item of items) {
    revokeItem(item);
    item.result = null;
    item.status = item.error ? 'error' : 'pending';
  }
}

function addFiles(fileList) {
  clearError();
  const incoming = Array.from(fileList || []);
  if (!incoming.length) return;
  const valid = [];
  for (const file of incoming) {
    if (file.type ? !ALLOWED.includes(file.type) : !/\.(png|jpe?g|webp)$/i.test(file.name || '')) {
      showError(`"${file.name}" is not a PNG, JPG or WebP image and was skipped.`);
      continue;
    }
    if (file.size > MAX_FILE) {
      showError(`"${file.name}" is ${formatBytes(file.size)}; the per-file limit is 20 MB.`);
      continue;
    }
    valid.push(file);
  }
  if (!valid.length) return;
  const currentTotal = items.reduce((sum, it) => sum + it.file.size, 0);
  const incomingTotal = valid.reduce((sum, f) => sum + f.size, 0);
  const limit = batchLimit();
  if (currentTotal + incomingTotal > limit) {
    showError(`Adding these files would exceed the batch limit of ${formatBytes(limit)} on this device. Remove some files first or process them in smaller batches.`);
    return;
  }
  for (const file of valid) {
    items.push({ id: nextId++, file, status: 'pending', error: '', result: null, resultUrl: '' });
  }
  render();
  runBatch();
}

function formatSavings(orig, out) {
  if (!orig) return '—';
  const diff = ((orig - out) / orig) * 100;
  if (diff >= 0) return `-${formatPercent(diff)}`;
  return `+${formatPercent(Math.abs(diff))} larger`;
}

function render() {
  const totalOrig = items.reduce((s, it) => s + it.file.size, 0);
  const doneItems = items.filter((it) => it.status === 'done' && it.result);
  const totalOut = doneItems.reduce((s, it) => s + it.result.blob.size, 0);
  els.summary.textContent = '';
  if (items.length) {
    const parts = [];
    const strong = (label, value) => {
      const span = document.createElement('span');
      const b = document.createElement('strong');
      b.textContent = value;
      span.append(label, ' ', b);
      return span;
    };
    parts.push(strong('Files:', `${items.length}`));
    parts.push(strong('Original:', formatBytes(totalOrig)));
    if (doneItems.length) {
      parts.push(strong('Compressed:', formatBytes(totalOut)));
      parts.push(strong('Saved:', formatSavings(totalOrig, totalOut).replace(/^-/, '')));
    }
    parts.forEach((p) => els.summary.appendChild(p));
  }
  els.summary.classList.toggle('hidden', items.length === 0);

  els.results.textContent = '';
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No images yet. Add PNG, JPG or WebP files above to compress them.';
    els.results.appendChild(empty);
  }
  for (const item of items) {
    const row = document.createElement('article');
    row.className = 'result-row';
    row.dataset.id = String(item.id);

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (item.resultUrl) {
      const img = document.createElement('img');
      img.src = item.resultUrl;
      img.alt = `Preview of ${item.file.name}`;
      thumb.appendChild(img);
    } else if (item.status === 'error') {
      thumb.textContent = '!';
    } else if (item.status === 'working') {
      const sp = document.createElement('span');
      sp.className = 'spinner';
      sp.setAttribute('aria-hidden', 'true');
      thumb.appendChild(sp);
    } else {
      thumb.textContent = '…';
    }

    const info = document.createElement('div');
    info.className = 'result-info';
    const name = document.createElement('div');
    name.className = 'result-name';
    name.textContent = item.file.name;
    info.appendChild(name);

    const meta = document.createElement('div');
    meta.className = 'result-meta';
    if (item.result) {
      const dimLabel = item.result.w === item.result.origW && item.result.h === item.result.origH
        ? `${item.result.w}×${item.result.h}`
        : `${item.result.origW}×${item.result.origH} → ${item.result.w}×${item.result.h}`;
      meta.textContent = `${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)} · ${dimLabel}`;
    } else {
      meta.textContent = `${formatBytes(item.file.size)}`;
    }
    info.appendChild(meta);

    if (item.status === 'error' && item.error) {
      const err = document.createElement('div');
      err.className = 'result-error';
      err.textContent = item.error;
      info.appendChild(err);
    } else if (item.status === 'working') {
      const working = document.createElement('div');
      working.className = 'result-meta';
      working.textContent = 'Compressing…';
      info.appendChild(working);
    } else if (item.status === 'pending') {
      const pending = document.createElement('div');
      pending.className = 'result-meta';
      pending.textContent = 'Waiting…';
      info.appendChild(pending);
    } else if (item.result) {
      const saving = document.createElement('div');
      saving.className = 'saving';
      const diff = ((item.file.size - item.result.blob.size) / item.file.size) * 100;
      if (diff < 0) saving.classList.add('is-larger');
      saving.textContent = formatSavings(item.file.size, item.result.blob.size);
      info.appendChild(saving);
    }

    const actions = document.createElement('div');
    actions.className = 'result-actions';
    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'btn btn-sm';
    dl.textContent = 'Download';
    dl.disabled = !(item.status === 'done' && item.result);
    dl.addEventListener('click', () => {
      if (item.result) downloadBlob(item.result.blob, item.result.name);
    });
    actions.appendChild(dl);

    row.append(thumb, info, actions);
    els.results.appendChild(row);
  }

  els.compressBtn.disabled = processing || items.length === 0;
  els.downloadAllBtn.disabled = processing || !items.some((it) => it.status === 'done' && it.result);
  els.clearBtn.disabled = processing;
  if (!items.length) {
    els.summary.classList.add('hidden');
  }
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The browser could not encode this image.'));
        return;
      }
      resolve(blob);
    }, mime, quality);
  });
}

async function processItem(item) {
  const format = els.formatSelect.value;
  const targetMime = MIME[format] || MIME.jpeg;
  if (targetMime === MIME.webp && !webpSupported) {
    throw new Error('WebP encoding is not supported by this browser.');
  }
  if (item.resultUrl) {
    URL.revokeObjectURL(item.resultUrl);
    item.resultUrl = '';
  }
  item.result = null;
  item.error = '';
  item.status = 'working';
  let bitmap;
  try {
    bitmap = await createImageBitmap(item.file);
    const origW = bitmap.width;
    const origH = bitmap.height;
    if (origW * origH > MAX_PIXELS) {
      throw new Error(`Image is ${(origW * origH / 1e6).toFixed(1)} MP; the maximum is 40 MP.`);
    }
    const maxW = Math.max(0, parseInt(els.maxWidth.value, 10) || 0);
    const maxH = Math.max(0, parseInt(els.maxHeight.value, 10) || 0);
    let scale = 1;
    if (maxW > 0 && origW > maxW) scale = Math.min(scale, maxW / origW);
    if (maxH > 0 && origH > maxH) scale = Math.min(scale, maxH / origH);
    const w = Math.max(1, Math.round(origW * scale));
    const h = Math.max(1, Math.round(origH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (targetMime === MIME.jpeg) {
      ctx.fillStyle = els.bgColor.value || '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    const quality = Number(els.quality.value) / 100;
    const blob = await canvasToBlob(canvas, targetMime, targetMime === MIME.png ? undefined : quality);
    if (blob.type !== targetMime) {
      throw new Error(`The browser produced ${blob.type || 'an unknown format'} instead of ${targetMime}. The file was not saved to avoid a wrong extension.`);
    }
    const ext = EXT[targetMime];
    const baseName = item.file.name.replace(/\.[^.]+$/, '') || 'image';
    item.result = {
      blob,
      w,
      h,
      origW,
      origH,
      name: `${baseName}.${ext}`,
    };
    item.resultUrl = URL.createObjectURL(blob);
    item.status = 'done';
  } catch (err) {
    item.status = 'error';
    item.error = (err && err.message) || 'Compression failed.';
  } finally {
    bitmap?.close?.();
  }
}

async function runBatch() {
  if (processing) return;
  if (!items.length) {
    showToast('Add at least one image first.', 'warn');
    return;
  }
  clearError();
  for (const item of items) {
    revokeItem(item);
    item.result = null;
    item.status = 'pending';
  }
  cancelRequested = false;
  setBusy(true);
  const total = items.length;
  let doneCount = 0;
  render();
  for (let i = 0; i < items.length; i++) {
    if (cancelRequested) break;
    const item = items[i];
    setStatus(`Compressing ${i + 1} of ${total}: ${item.file.name}`);
    render();
    await processItem(item);
    doneCount++;
    render();
  }
  setBusy(false);
  if (cancelRequested) {
    setStatus(`Cancelled after ${doneCount} of ${total} files. Remaining files are pending — click "Compress images" to continue.`);
    for (const item of items) {
      if (item.status === 'working') item.status = 'pending';
    }
    cancelRequested = false;
    render();
  } else {
    const failed = items.filter((it) => it.status === 'error').length;
    setStatus(failed ? `Done with ${failed} error${failed > 1 ? 's' : ''}. Check the entries above.` : 'All images compressed.');
    render();
  }
}

function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/jszip-3.10.2/jszip.min.js';
    script.onload = () => (window.JSZip ? resolve(window.JSZip) : reject(new Error('ZIP library failed to initialize')));
    script.onerror = () => reject(new Error('Could not load the ZIP library'));
    document.head.appendChild(script);
  });
}

async function downloadAllZip() {
  const done = items.filter((it) => it.status === 'done' && it.result);
  if (!done.length) return;
  els.downloadAllBtn.disabled = true;
  const originalLabel = els.downloadAllBtn.textContent;
  els.downloadAllBtn.textContent = 'Building ZIP…';
  try {
    const JSZip = await loadJSZip();
    const zip = new JSZip();
    const usedNames = new Set();
    for (const item of done) {
      let name = sanitizeFilename(item.result.name, 'image');
      if (usedNames.has(name)) {
        const dot = name.lastIndexOf('.');
        const base = dot > 0 ? name.slice(0, dot) : name;
        const ext = dot > 0 ? name.slice(dot) : '';
        let n = 2;
        while (usedNames.has(`${base}-${n}${ext}`)) n++;
        name = `${base}-${n}${ext}`;
      }
      usedNames.add(name);
      zip.file(name, item.result.blob, { compression: 'STORE' });
    }
    const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    downloadBlob(zipBlob, 'compressed-images.zip');
  } catch (err) {
    showToast(`Could not build ZIP: ${(err && err.message) || 'unknown error'}`, 'error');
  } finally {
    els.downloadAllBtn.textContent = originalLabel || 'Download all (.zip)';
    els.downloadAllBtn.disabled = !items.some((it) => it.status === 'done' && it.result);
  }
}

function resetAll() {
  if (processing) {
    cancelRequested = true;
    return;
  }
  for (const item of items) revokeItem(item);
  items = [];
  clearError();
  els.fileInput.value = '';
  els.formatSelect.value = webpSupported ? 'webp' : 'jpeg';
  els.quality.value = '80';
  els.maxWidth.value = '';
  els.maxHeight.value = '';
  els.bgColor.value = '#ffffff';
  updateControls();
  setStatus('Add PNG, JPG or WebP images to get started.');
  render();
}

bindDropZone(els.dropZone, els.fileInput, addFiles);
els.chooseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.fileInput.value = '';
  els.fileInput.click();
});
els.compressBtn.addEventListener('click', runBatch);
els.cancelBtn.addEventListener('click', () => {
  cancelRequested = true;
  setStatus('Cancelling after the current file…');
});
els.clearBtn.addEventListener('click', resetAll);
els.downloadAllBtn.addEventListener('click', downloadAllZip);
els.formatSelect.addEventListener('change', updateControls);
els.quality.addEventListener('input', () => {
  els.qualityVal.textContent = String(els.quality.value);
});

els.compressBtn.textContent = 'Compress images';
els.fileInput.multiple = true;

setBusy(false);
updateLimitNote();
updateControls();
await detectWebp();
els.formatSelect.value = webpSupported ? 'webp' : 'jpeg';
updateControls();
render();
setStatus('Add PNG, JPG or WebP images to get started.');
