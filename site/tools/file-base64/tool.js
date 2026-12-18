import { formatBytes, splitFilename, sanitizeFilename } from '/assets/js/format.js?v=1';
import { bindDropZone, getBase64Limit } from '/assets/js/file.js?v=1';
import { downloadBlob, downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';
import { setOutputText } from '/assets/js/output.js?v=1';

const $ = (id) => document.getElementById(id);

const EXT_MIME = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  other: 'application/octet-stream',
};

const MIME_TYPE = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': '',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const IMAGE_EXTS = new Set(['png', 'jpg', 'webp', 'svg']);

const els = {
  tabEncode: $('tabEncode'),
  tabDecode: $('tabDecode'),
  panelEncode: $('panelEncode'),
  panelDecode: $('panelDecode'),
  // encode
  dropZone: $('b64DropZone'),
  chooseBtn: $('b64ChooseBtn'),
  fileInput: $('b64FileInput'),
  limitNote: $('b64LimitNote'),
  fileMeta: $('b64FileMeta'),
  encError: $('encError'),
  encProgressWrap: $('encProgressWrap'),
  encBar: $('encBar'),
  encPercent: $('encPercent'),
  encCancelBtn: $('encCancelBtn'),
  encResult: $('encResult'),
  mimeInput: $('mimeInput'),
  encStatOriginal: $('encStatOriginal'),
  encStatLength: $('encStatLength'),
  encStatIncrease: $('encStatIncrease'),
  encStatMime: $('encStatMime'),
  usageTab: $('usageTab'),
  encOutput: $('encOutput'),
  encTruncNote: $('encTruncNote'),
  encCopyBtn: $('encCopyBtn'),
  encDownloadBtn: $('encDownloadBtn'),
  encResetBtn: $('encResetBtn'),
  // decode
  b64Input: $('b64Input'),
  typeSelect: $('typeSelect'),
  typeHint: $('typeHint'),
  customExtField: $('customExtField'),
  customExt: $('customExt'),
  decFileName: $('decFileName'),
  decodeBtn: $('decodeBtn'),
  decClearBtn: $('decClearBtn'),
  decProgressWrap: $('decProgressWrap'),
  decBar: $('decBar'),
  decPercent: $('decPercent'),
  decCancelBtn: $('decCancelBtn'),
  decError: $('decError'),
  decResult: $('decResult'),
  decStatName: $('decStatName'),
  decStatType: $('decStatType'),
  decStatSize: $('decStatSize'),
  decPreview: $('decPreview'),
  decDownloadBtn: $('decDownloadBtn'),
  decSecurityNote: $('decSecurityNote'),
};

let activeEncodeCancel = null;
let activeDecodeCancel = null;

const enc = {
  base64: '',
  mime: 'application/octet-stream',
  origName: '',
  origSize: 0,
  view: 'plain',
  active: false,
};

const dec = {
  rawBlob: null,
  size: 0,
  detectedMime: '',
  detectedType: '',
  previewUrl: '',
  filenameDirty: false,
};

let currentLimit = getBase64Limit();
els.limitNote.textContent = `Maximum file size on this device: ${formatBytes(currentLimit)}. Base64 output is about 33% larger than the source file.`;

function setTab(mode) {
  const encode = mode === 'encode';
  els.tabEncode.setAttribute('aria-selected', String(encode));
  els.tabDecode.setAttribute('aria-selected', String(!encode));
  els.panelEncode.hidden = !encode;
  els.panelDecode.hidden = encode;
}

els.tabEncode.addEventListener('click', () => setTab('encode'));
els.tabDecode.addEventListener('click', () => setTab('decode'));

// ---------- Encode ----------
function showEncError(msg) {
  els.encError.textContent = msg;
  els.encError.classList.remove('hidden');
}
function clearEncError() {
  els.encError.textContent = '';
  els.encError.classList.add('hidden');
}

function setEncProgress(percent) {
  els.encProgressWrap.classList.remove('hidden');
  els.encBar.style.width = `${percent}%`;
  els.encProgressWrap.querySelector('.progress')?.setAttribute('aria-valuenow', String(percent));
  els.encPercent.textContent = `${percent}%`;
}

function supportsUsage(mime) {
  return /^image\//i.test(mime) || /^font\//i.test(mime) || /font|woff|ttf|otf|eot/i.test(mime);
}

function buildUsage(mime, dataUrl) {
  if (/^image\//i.test(mime)) {
    return [
      '<!-- HTML: embed the image -->',
      `<img src="${dataUrl}" alt="">`,
      '',
      '/* CSS: use as a background image */',
      '.embedded-image {',
      `  background-image: url("${dataUrl}");`,
      '  background-size: contain;',
      '  background-repeat: no-repeat;',
      '}',
      '',
    ].join('\n');
  }
  if (/^font\//i.test(mime) || /font|woff|ttf|otf|eot/i.test(mime)) {
    let format = '';
    if (/woff2/i.test(mime)) format = 'woff2';
    else if (/woff/i.test(mime)) format = 'woff';
    else if (/ttf|truetype/i.test(mime)) format = 'truetype';
    else if (/otf|opentype/i.test(mime)) format = 'opentype';
    else if (/eot/i.test(mime)) format = 'embedded-opentype';
    return [
      '/* CSS: embed the font */',
      '@font-face {',
      '  font-family: "MyEmbeddedFont";',
      `  src: url("${dataUrl}")${format ? ` format("${format}")` : ''};`,
      '}',
      '',
      'body {',
      '  font-family: "MyEmbeddedFont", sans-serif;',
      '}',
      '',
    ].join('\n');
  }
  return '';
}

function getEncOutput() {
  if (!enc.origName) return '';
  if (enc.view === 'plain') return enc.base64;
  const dataUrl = `data:${enc.mime};base64,${enc.base64}`;
  if (enc.view === 'dataurl') return dataUrl;
  return buildUsage(enc.mime, dataUrl);
}

function renderEncOutput() {
  const out = getEncOutput();
  setOutputText(els.encOutput, out, { noteEl: els.encTruncNote });
}

function updateUsageTab() {
  const ok = supportsUsage(enc.mime);
  els.usageTab.classList.toggle('hidden', !ok);
  els.usageTab.disabled = !ok;
  if (!ok && enc.view === 'usage') {
    enc.view = 'plain';
    updateOutTabs();
  }
}

function updateOutTabs() {
  document.querySelectorAll('.out-tab').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.out === enc.view));
  });
}

document.querySelectorAll('.out-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    enc.view = btn.dataset.out;
    updateOutTabs();
    renderEncOutput();
  });
});

function encodeWithWorker(file) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('./base64.worker.js?v=1');
    let settled = false;
    const cleanup = () => worker.terminate();
    const cancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (activeEncodeCancel === cancel) activeEncodeCancel = null;
      const err = new Error('Cancelled');
      err.cancelled = true;
      reject(err);
    };
    activeEncodeCancel = cancel;
    worker.onmessage = (event) => {
      const data = event.data;
      if (data.type === 'progress') {
        if (!settled) setEncProgress(data.percent);
        return;
      }
      if (settled) return;
      settled = true;
      if (activeEncodeCancel === cancel) activeEncodeCancel = null;
      cleanup();
      if (data.type === 'done') resolve(data.base64);
      else reject(new Error(data.error || 'Encoding failed'));
    };
    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (activeEncodeCancel === cancel) activeEncodeCancel = null;
      reject(new Error(event.message || 'Worker failed to start'));
    };
    worker.postMessage({ type: 'encode', jobId: 1, file });
  });
}

async function handleFile(file) {
  if (!file) return;
  clearEncError();
  currentLimit = getBase64Limit();
  if (file.size > currentLimit) {
    showEncError(`This file is ${formatBytes(file.size)}. The maximum on this device is ${formatBytes(currentLimit)}. Choose a smaller file or use a desktop computer for files up to 30 MB.`);
    return;
  }
  if (activeEncodeCancel) activeEncodeCancel();
  enc.active = true;
  enc.origName = file.name || 'file';
  enc.origSize = file.size;
  enc.mime = file.type || 'application/octet-stream';
  enc.base64 = '';
  enc.view = 'plain';
  els.mimeInput.value = enc.mime;
  els.encResult.classList.add('hidden');
  els.encOutput.value = '';
  els.encTruncNote.classList.add('hidden');
  els.fileMeta.textContent = `${enc.origName} · ${formatBytes(file.size)} · ${enc.mime}`;
  els.chooseBtn.disabled = true;
  setEncProgress(0);
  try {
    const base64 = await encodeWithWorker(file);
    enc.base64 = base64;
    enc.active = false;
    els.fileMeta.textContent = `${enc.origName} · ${formatBytes(file.size)} · ${enc.mime}`;
    els.encStatOriginal.textContent = formatBytes(enc.origSize);
    els.encStatLength.textContent = `${base64.length.toLocaleString('en-US')} chars`;
    const increase = enc.origSize > 0 ? ((base64.length / enc.origSize) * 100 - 100) : 0;
    els.encStatIncrease.textContent = `+${increase.toFixed(1)}%`;
    els.encStatMime.textContent = enc.mime;
    els.encResult.classList.remove('hidden');
    updateUsageTab();
    updateOutTabs();
    renderEncOutput();
  } catch (err) {
    enc.active = false;
    if (err && err.cancelled) {
      showToast('Encoding cancelled.', 'info');
      els.fileMeta.textContent = '';
    } else {
      showEncError(`Encoding failed: ${(err && err.message) || 'unknown error'}`);
    }
  } finally {
    els.chooseBtn.disabled = false;
    els.encProgressWrap.classList.add('hidden');
  }
}

bindDropZone(els.dropZone, els.fileInput, (files) => handleFile(files[0]));
els.chooseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.fileInput.value = '';
  els.fileInput.click();
});
els.encCancelBtn.addEventListener('click', () => {
  if (activeEncodeCancel) activeEncodeCancel();
});
els.mimeInput.addEventListener('change', () => {
  enc.mime = els.mimeInput.value.trim() || 'application/octet-stream';
  els.mimeInput.value = enc.mime;
  if (enc.origName) {
    els.encStatMime.textContent = enc.mime;
    etaUpdateMime();
  }
});
function etaUpdateMime() {
  updateUsageTab();
  renderEncOutput();
}
els.encCopyBtn.addEventListener('click', async () => {
  if (!enc.origName) return;
  const out = getEncOutput();
  if (!out) {
    showToast('Output is empty.', 'warn');
    return;
  }
  const res = await copyText(out);
  if (res.ok) showToast('Copied to clipboard.', 'success');
  else if (res.reason === 'too-large') showToast(`Content is larger than ${formatBytes(res.limit)} — use "Download .txt" instead.`, 'warn', 5000);
  else showToast('Could not copy automatically. Use "Download .txt" instead.', 'error');
});
els.encDownloadBtn.addEventListener('click', () => {
  if (!enc.origName) return;
  const base = splitFilename(enc.origName).base || 'file';
  downloadText(getEncOutput(), `${base}.base64.txt`, 'text/plain;charset=utf-8');
});
els.encResetBtn.addEventListener('click', () => {
  if (activeEncodeCancel) activeEncodeCancel();
  enc.origName = '';
  enc.base64 = '';
  enc.origSize = 0;
  enc.view = 'plain';
  els.fileInput.value = '';
  els.fileMeta.textContent = '';
  els.mimeInput.value = 'application/octet-stream';
  els.encOutput.value = '';
  els.encTruncNote.classList.add('hidden');
  els.encResult.classList.add('hidden');
  els.encError.classList.add('hidden');
  updateOutTabs();
});

// ---------- Decode ----------
function showDecError(msg) {
  els.decError.textContent = msg;
  els.decError.classList.remove('hidden');
}
function clearDecError() {
  els.decError.textContent = '';
  els.decError.classList.add('hidden');
}

function setDecProgress(percent) {
  els.decProgressWrap.classList.remove('hidden');
  els.decBar.style.width = `${percent}%`;
  els.decProgressWrap.querySelector('.progress')?.setAttribute('aria-valuenow', String(percent));
  els.decPercent.textContent = `${percent}%`;
}

function parseDataUrl(text) {
  if (!/^data:/i.test(text)) return null;
  const comma = text.indexOf(',');
  if (comma < 0) throw new Error('Invalid Data URL: missing comma before the payload.');
  const meta = text.slice(5, comma);
  const payload = text.slice(comma + 1);
  if (!/;base64(;|$)/i.test(meta)) {
    throw new Error('Only base64-encoded Data URLs are supported. The header must contain ";base64".');
  }
  const mimePart = meta.split(';')[0].trim();
  const mime = mimePart || 'application/octet-stream';
  return { mime, payload };
}

const TYPE_EXT = {
  pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', pptx: 'pptx', zip: 'zip',
  png: 'png', jpg: 'jpg', webp: 'webp', svg: 'svg',
};

function getSelectedExt() {
  const val = els.typeSelect.value;
  if (!val) return '';
  if (val === 'other') {
    const ext = els.customExt.value.trim().replace(/^\./, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    return ext || 'bin';
  }
  return TYPE_EXT[val] || 'bin';
}

function getSelectedMime() {
  const val = els.typeSelect.value;
  if (val === 'other') return dec.detectedMime || EXT_MIME.other;
  return EXT_MIME[val] || 'application/octet-stream';
}

function updateTypeUi(detectedMime = '') {
  els.customExtField.classList.toggle('hidden', els.typeSelect.value !== 'other');
  if (!els.typeSelect.value) {
    els.typeHint.textContent = 'Select the file type so the decoded file gets the right extension.';
  } else if (els.typeSelect.value === 'other') {
    els.typeHint.textContent = detectedMime && !MIME_TYPE[detectedMime.toLowerCase()]
      ? `MIME "${detectedMime}" is not in the preset list. Enter a file extension manually.`
      : 'Enter a file extension manually.';
  } else if (detectedMime) {
    els.typeHint.textContent = `Detected MIME: ${detectedMime}`;
  } else {
    els.typeHint.textContent = 'Selected manually (no MIME type in the input).';
  }
}

function detectTypeFromInput() {
  const raw = els.b64Input.value.trim();
  if (!raw) return { dataUrl: null, mime: '' };
  try {
    const parsed = parseDataUrl(raw);
    if (parsed) return { dataUrl: parsed, mime: parsed.mime };
  } catch {
    // error will be reported on decode; don't spam on typing
  }
  return { dataUrl: null, mime: '' };
}

els.b64Input.addEventListener('input', () => {
  const { mime } = detectTypeFromInput();
  clearDecError();
  if (!mime) {
    dec.detectedMime = '';
    dec.detectedType = '';
    updateTypeUi('');
    return;
  }
  dec.detectedMime = mime;
  const mapped = MIME_TYPE[mime.toLowerCase()] || '';
  if (mapped) {
    dec.detectedType = mapped;
    els.typeSelect.value = mapped;
    updateTypeUi(mime);
  } else {
    dec.detectedType = '';
    updateTypeUi(mime);
  }
});

els.typeSelect.addEventListener('change', () => {
  updateTypeUi(dec.detectedMime);
  refreshDecodedView();
});

els.customExt.addEventListener('input', () => {
  if (dec.rawBlob) refreshDecodedView();
});

els.decFileName.addEventListener('input', () => {
  dec.filenameDirty = true;
  if (dec.rawBlob) {
    els.decStatName.textContent = els.decFileName.value || '—';
  }
});

function decodeWithWorker(text, mime, limit) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('./base64.worker.js?v=1');
    let settled = false;
    const cleanup = () => worker.terminate();
    const cancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (activeDecodeCancel === cancel) activeDecodeCancel = null;
      const err = new Error('Cancelled');
      err.cancelled = true;
      reject(err);
    };
    activeDecodeCancel = cancel;
    worker.onmessage = (event) => {
      const data = event.data;
      if (data.type === 'progress') {
        if (!settled) setDecProgress(data.percent);
        return;
      }
      if (settled) return;
      settled = true;
      if (activeDecodeCancel === cancel) activeDecodeCancel = null;
      cleanup();
      if (data.type === 'done') resolve(data);
      else reject(new Error(data.error || 'Decoding failed'));
    };
    worker.onerror = (event) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (activeDecodeCancel === cancel) activeDecodeCancel = null;
      reject(new Error(event.message || 'Worker failed to start'));
    };
    worker.postMessage({ type: 'decode', jobId: 1, text, mime, limit });
  });
}

function revokePreview() {
  if (dec.previewUrl) {
    URL.revokeObjectURL(dec.previewUrl);
    dec.previewUrl = '';
  }
}

function defaultDecodeFilename() {
  const ext = getSelectedExt() || 'bin';
  return `decoded.${ext}`;
}

function refreshDecodedView() {
  if (!dec.rawBlob) return;
  const ext = getSelectedExt();
  const mime = getSelectedMime();
  if (!dec.filenameDirty) {
    els.decFileName.value = defaultDecodeFilename();
  }
  els.decStatName.textContent = els.decFileName.value || '—';
  els.decStatType.textContent = `${mime}${ext ? ` (.${ext})` : ''}`;
  els.decStatSize.textContent = formatBytes(dec.size);
  const previewType = ext || (mime.startsWith('image/') ? mime.split('/')[1] : '');
  const isImage = IMAGE_EXTS.has(previewType) && (!els.typeSelect.value || IMAGE_EXTS.has(previewType));
  revokePreview();
  els.decPreview.textContent = '';
  if (isImage) {
    const blob = new Blob([dec.rawBlob], { type: mime });
    dec.previewUrl = URL.createObjectURL(blob);
    const img = document.createElement('img');
    img.src = dec.previewUrl;
    img.alt = 'Decoded image preview';
    const note = document.createElement('p');
    note.textContent = 'Image preview only (rendered as an image, scripts are not executed).';
    els.decPreview.appendChild(img);
    els.decPreview.appendChild(note);
  } else {
    const p = document.createElement('p');
    p.textContent = 'No preview for this file type. Download it and open it with a trusted application.';
    els.decPreview.appendChild(p);
  }
  els.decResult.classList.remove('hidden');
}

async function handleDecode() {
  clearDecError();
  const raw = els.b64Input.value.trim();
  if (!raw) {
    showDecError('Paste Base64 text or a Data URL first.');
    return;
  }
  let dataUrl;
  try {
    dataUrl = parseDataUrl(raw);
  } catch (err) {
    showDecError(err.message);
    return;
  }
  let detectedMime = dataUrl ? dataUrl.mime : '';
  if (dataUrl && MIME_TYPE[detectedMime.toLowerCase()]) {
    els.typeSelect.value = MIME_TYPE[detectedMime.toLowerCase()];
    dec.detectedType = els.typeSelect.value;
  }
  dec.detectedMime = detectedMime;
  updateTypeUi(detectedMime);
  if (!els.typeSelect.value) {
    showDecError('Could not detect the file type (no Data URL MIME prefix). Choose a file type first, then click Decode to file.');
    els.typeSelect.focus();
    return;
  }
  const ext = getSelectedExt();
  if (!ext) {
    showDecError('Enter a file extension for the "Other" file type.');
    els.customExt.focus();
    return;
  }
  const mime = getSelectedMime();
  const payload = dataUrl ? dataUrl.payload : raw;
  currentLimit = getBase64Limit();
  if (activeDecodeCancel) activeDecodeCancel();
  els.decodeBtn.disabled = true;
  els.decResult.classList.add('hidden');
  revokePreview();
  dec.rawBlob = null;
  setDecProgress(0);
  try {
    const result = await decodeWithWorker(payload, mime, currentLimit);
    dec.rawBlob = result.blob;
    dec.size = result.size;
    dec.detectedMime = detectedMime;
    dec.filenameDirty = false;
    els.decFileName.value = defaultDecodeFilename();
    refreshDecodedView();
    showToast('File decoded successfully.', 'success');
  } catch (err) {
    if (err && err.cancelled) {
      showToast('Decoding cancelled.', 'info');
    } else {
      showDecError(`Decoding failed: ${(err && err.message) || 'unknown error'}`);
    }
  } finally {
    els.decodeBtn.disabled = false;
    els.decProgressWrap.classList.add('hidden');
  }
}

els.decodeBtn.addEventListener('click', handleDecode);
els.decCancelBtn.addEventListener('click', () => {
  if (activeDecodeCancel) activeDecodeCancel();
});
els.decDownloadBtn.addEventListener('click', () => {
  if (!dec.rawBlob) return;
  const ext = getSelectedExt() || 'bin';
  const mime = getSelectedMime();
  let name = sanitizeFilename(els.decFileName.value.trim() || defaultDecodeFilename(), `decoded.${ext}`);
  if (!/\.[A-Za-z0-9]+$/.test(name)) name = `${name}.${ext}`;
  const blob = new Blob([dec.rawBlob], { type: mime });
  downloadBlob(blob, name);
});
els.decClearBtn.addEventListener('click', () => {
  if (activeDecodeCancel) activeDecodeCancel();
  if (dec.rawBlob) revokePreview();
  dec.rawBlob = null;
  dec.size = 0;
  dec.detectedMime = '';
  dec.detectedType = '';
  dec.filenameDirty = false;
  els.b64Input.value = '';
  els.typeSelect.value = '';
  els.customExt.value = 'bin';
  els.decFileName.value = 'decoded.bin';
  els.decResult.classList.add('hidden');
  els.decError.classList.add('hidden');
  els.decPreview.textContent = '';
  updateTypeUi('');
});

updateTypeUi('');
