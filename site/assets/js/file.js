import { showToast } from './toast.js?v=1';

export function isMobileDevice() {
  const ua = navigator.userAgent || '';
  const mobileUa = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  const iPadDesktopUa = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  return mobileUa || iPadDesktopUa;
}

export function isDesktopCapacity() {
  return !isMobileDevice() && typeof navigator.deviceMemory === 'number' && navigator.deviceMemory >= 4;
}

export function getBase64Limit() {
  return isDesktopCapacity() ? 30 * 1024 * 1024 : 15 * 1024 * 1024; // D3: desktop 30 MB / mobile 15 MB
}

export function getBatchLimit() {
  return isDesktopCapacity() ? 100 * 1024 * 1024 : 30 * 1024 * 1024; // D5: desktop 100 MB / mobile 30 MB
}

function transferHasFiles(dt) {
  if (!dt) return false;
  try {
    const types = Array.from(dt.types || []);
    if (types.includes('Files') || types.includes('application/x-moz-file')) return true;
  } catch {
    // ignore
  }
  if (dt.files && dt.files.length) return true;
  try {
    for (const item of Array.from(dt.items || [])) {
      if (item.kind === 'file') return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function collectTransferFiles(dt) {
  const out = [];
  if (!dt) return out;
  try {
    if (dt.files && dt.files.length) {
      for (const file of Array.from(dt.files)) out.push(file);
    }
  } catch {
    // ignore
  }
  if (!out.length) {
    try {
      for (const item of Array.from(dt.items || [])) {
        if (item.kind !== 'file') continue;
        const file = item.getAsFile();
        if (file) out.push(file);
      }
    } catch {
      // ignore
    }
  }
  return out;
}

export function bindDropZone(zoneEl, inputEl, onFiles) {
  const pick = () => {
    inputEl.value = '';
    inputEl.click();
  };
  zoneEl.addEventListener('click', (e) => {
    if (e.target.closest('button, a, input, label')) return;
    pick();
  });
  zoneEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target.closest('button, a, input, label')) return;
      e.preventDefault();
      pick();
    }
  });

  const isVisible = () => zoneEl.isConnected && zoneEl.offsetParent !== null;
  let dragDepth = 0;
  const clearHighlight = () => {
    dragDepth = 0;
    zoneEl.classList.remove('is-dragover');
  };

  // Accept file drops anywhere on the page while this upload area is visible,
  // so users do not have to hit the dashed box precisely.
  window.addEventListener('dragenter', (e) => {
    if (!transferHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (!isVisible()) return;
    dragDepth++;
    zoneEl.classList.add('is-dragover');
  });
  window.addEventListener('dragover', (e) => {
    if (!transferHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'copy';
    } catch {
      // ignore
    }
    if (isVisible()) zoneEl.classList.add('is-dragover');
  });
  window.addEventListener('dragleave', (e) => {
    if (!transferHasFiles(e.dataTransfer)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || e.relatedTarget === null) clearHighlight();
  });
  window.addEventListener('drop', (e) => {
    const hasFiles = transferHasFiles(e.dataTransfer);
    const files = collectTransferFiles(e.dataTransfer);
    if (!hasFiles && !files.length) return;
    e.preventDefault();
    clearHighlight();
    if (!isVisible()) {
      showToast('Use the upload area on this page to add a file.', 'info', 3000);
      return;
    }
    if (files.length) {
      onFiles(files);
    } else {
      showToast('No file was detected in the dropped item. Drag a file from your computer, or click to choose.', 'warn', 4200);
    }
  });
  window.addEventListener('dragend', clearHighlight);

  inputEl.addEventListener('change', () => {
    const files = Array.from(inputEl.files || []);
    if (files.length) onFiles(files);
  });
  return { pick };
}

export function readFileAsArrayBuffer(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.onprogress = (e) => {
      if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total);
    };
    reader.onload = () => resolve(reader.result);
    reader.readAsArrayBuffer(file);
  });
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });
}

export function fileFromDataURL(dataUrl, filename, mimeFallback = 'application/octet-stream') {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('Invalid Data URL');
  const meta = dataUrl.slice(0, comma);
  const isBase64 = /;base64(;|$)/i.test(meta);
  const mimeMatch = /^data:([^;,]+)/i.exec(meta);
  const mime = (mimeMatch && mimeMatch[1]) || mimeFallback;
  const payload = dataUrl.slice(comma + 1);
  let bytes;
  if (isBase64) {
    const bin = atob(payload);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(payload));
  }
  return new File([bytes], filename, { type: mime });
}
