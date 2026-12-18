import qrcode from '/assets/vendor/qrcode-2.0.4/qrcode.mjs';
import { debounce } from '/assets/js/format.js?v=1';
import { downloadBlob, downloadText } from '/assets/js/download.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

// qrcode-generator's default encoder truncates characters to 8 bits; use UTF-8 instead.
qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));

const $ = (id) => document.getElementById(id);

const els = {
  text: $('qrText'),
  ecLevel: $('ecLevel'),
  fgColor: $('fgColor'),
  bgColor: $('bgColor'),
  margin: $('margin'),
  pngSize: $('pngSize'),
  logoInput: $('logoInput'),
  logoChooseBtn: $('logoChooseBtn'),
  logoRemoveBtn: $('logoRemoveBtn'),
  logoThumb: $('logoThumb'),
  logoPreviewImg: $('logoPreviewImg'),
  logoHint: $('logoHint'),
  resetBtn: $('resetBtn'),
  placeholder: $('qrPlaceholder'),
  canvas: $('qrCanvas'),
  error: $('qrError'),
  warning: $('qrWarning'),
  status: $('statusText'),
  statVersion: $('statVersion'),
  statModules: $('statModules'),
  statBytes: $('statBytes'),
  statEc: $('statEc'),
  downloadPngBtn: $('downloadPngBtn'),
  downloadSvgBtn: $('downloadSvgBtn'),
};

let state = null;
let currentSvg = '';
let logo = null;
let previousEc = null;

function showError(message) {
  els.error.textContent = message;
  els.error.classList.remove('hidden');
}
function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}
function setWarning(messages) {
  if (!messages.length) {
    els.warning.textContent = '';
    els.warning.classList.add('hidden');
  } else {
    els.warning.textContent = messages.join(' ');
    els.warning.classList.remove('hidden');
  }
}

function sanitizeColor(value, fallback) {
  return /^#[0-9a-fA-F]{6}$/.test(value || '') ? value.toLowerCase() : fallback;
}

function parseHex(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function luminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function getMargin() {
  const n = parseInt(els.margin.value, 10);
  if (!Number.isFinite(n)) return 4;
  return Math.max(0, Math.min(16, n));
}

function resetStats() {
  els.statVersion.textContent = '—';
  els.statModules.textContent = '—';
  els.statBytes.textContent = '—';
  els.statEc.textContent = '—';
}

function showEmpty() {
  state = null;
  currentSvg = '';
  els.canvas.classList.add('hidden');
  els.placeholder.classList.remove('hidden');
  els.downloadPngBtn.disabled = true;
  els.downloadSvgBtn.disabled = true;
  resetStats();
  setWarning([]);
  clearError();
  els.status.textContent = 'Enter content to begin.';
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageContain(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const ratio = Math.min(w / iw, h / ih);
  const dw = iw * ratio;
  const dh = ih * ratio;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawQr(canvas, size, st) {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = st.bg;
  ctx.fillRect(0, 0, size, size);
  const n = st.qr.getModuleCount();
  const total = n + 2 * st.margin;
  const scale = size / total;
  ctx.fillStyle = st.fg;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!st.qr.isDark(r, c)) continue;
      const x0 = Math.round((c + st.margin) * scale);
      const x1 = Math.round((c + st.margin + 1) * scale);
      const y0 = Math.round((r + st.margin) * scale);
      const y1 = Math.round((r + st.margin + 1) * scale);
      ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
    }
  }
  if (st.logo) {
    const logoSize = size * 0.27; // area ~7.3%, well below the 20% limit
    const pad = logoSize * 0.14;
    const box = logoSize + pad * 2;
    const bx = (size - box) / 2;
    const by = (size - box) / 2;
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx, by, box, box, box * 0.14);
    ctx.fill();
    drawImageContain(ctx, st.logo.img, (size - logoSize) / 2, (size - logoSize) / 2, logoSize, logoSize);
  }
}

function buildSvg(st) {
  const n = st.qr.getModuleCount();
  const total = n + 2 * st.margin;
  const parts = [];
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (st.qr.isDark(r, c)) {
        const start = c;
        while (c < n && st.qr.isDark(r, c)) c++;
        const len = c - start;
        parts.push(`M${start + st.margin} ${r + st.margin}h${len}v1h-${len}z`);
      } else {
        c++;
      }
    }
  }
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="512" height="512" shape-rendering="crispEdges">`,
    `<rect width="${total}" height="${total}" fill="${st.bg}"/>`,
    `<path fill="${st.fg}" d="${parts.join('')}"/>`,
  ];
  if (st.logo) {
    const logoUnits = total * 0.27;
    const padUnits = logoUnits * 0.14;
    const box = logoUnits + padUnits * 2;
    const b = (total - box) / 2;
    const p = (total - logoUnits) / 2;
    lines.push(`<rect x="${b.toFixed(2)}" y="${b.toFixed(2)}" width="${box.toFixed(2)}" height="${box.toFixed(2)}" rx="${(box * 0.14).toFixed(2)}" fill="#ffffff"/>`);
    lines.push(`<image href="${st.logo.dataUrl}" x="${p.toFixed(2)}" y="${p.toFixed(2)}" width="${logoUnits.toFixed(2)}" height="${logoUnits.toFixed(2)}" preserveAspectRatio="xMidYMid meet"/>`);
  }
  lines.push('</svg>');
  return `${lines.join('\n')}\n`;
}

function generate() {
  clearError();
  const text = els.text.value;
  if (!text.trim()) {
    showEmpty();
    return;
  }
  const margin = getMargin();
  const fg = sanitizeColor(els.fgColor.value, '#000000');
  const bg = sanitizeColor(els.bgColor.value, '#ffffff');
  const ec = logo ? 'H' : els.ecLevel.value;
  let qr;
  try {
    qr = qrcode(0, ec);
    qr.addData(text);
    qr.make();
  } catch (err) {
    const raw = String((err && err.message) || err);
    showEmpty();
    if (/overflow|too long|code length/i.test(raw)) {
      showError(`This content is too long for a QR code at error correction level ${ec}. Shorten it or choose a lower error correction level.`);
    } else {
      showError('Could not generate a QR code from this content. Try shorter text or plain UTF-8 text.');
    }
    els.status.textContent = 'Could not generate a QR code.';
    return;
  }
  const n = qr.getModuleCount();
  const version = (n - 17) / 4;
  const bytes = new TextEncoder().encode(text).length;
  state = { qr, margin, fg, bg, logo, ec, n, total: n + 2 * margin };
  currentSvg = buildSvg(state);

  drawQr(els.canvas, 512, state);
  els.canvas.classList.remove('hidden');
  els.placeholder.classList.add('hidden');

  els.statVersion.textContent = `Version ${version}`;
  els.statModules.textContent = `${n} × ${n}`;
  els.statBytes.textContent = `${bytes.toLocaleString('en-US')} B`;
  els.statEc.textContent = ec;

  els.downloadPngBtn.disabled = false;
  els.downloadSvgBtn.disabled = false;
  els.status.textContent = `QR code generated (version ${version}, ${n}×${n} modules).`;

  const warnings = [];
  const ratio = contrastRatio(fg, bg);
  if (luminance(fg) > luminance(bg)) {
    warnings.push('Inverted colors (light foreground on dark background) may fail to scan on some devices.');
  } else if (ratio < 3) {
    warnings.push('Low contrast between foreground and background may make the QR code hard to scan.');
  }
  if (margin === 0) {
    warnings.push('A quiet-zone margin of 0 can prevent scanners from recognizing the code; 4 modules is recommended.');
  }
  if (logo) {
    warnings.push('Logo overlay enabled at error correction level H — test the final code with phones before printing or publishing.');
  }
  setWarning(warnings);
}

const debouncedGenerate = debounce(generate, 160);

els.text.addEventListener('input', debouncedGenerate);
for (const el of [els.ecLevel, els.fgColor, els.bgColor, els.pngSize]) {
  el.addEventListener('change', () => {
    debouncedGenerate.cancel();
    generate();
  });
}
els.margin.addEventListener('input', debouncedGenerate);
els.margin.addEventListener('change', () => {
  debouncedGenerate.cancel();
  generate();
});

els.logoChooseBtn.addEventListener('click', () => {
  els.logoInput.value = '';
  els.logoInput.click();
});

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read logo'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode logo image'));
    img.src = src;
  });
}

els.logoInput.addEventListener('change', async () => {
  const file = els.logoInput.files && els.logoInput.files[0];
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showError('Logo must be a PNG, JPG or WebP image.');
    return;
  }
  if (file.size > 1024 * 1024) {
    showError('Logo is larger than 1 MB. Please choose a smaller image.');
    return;
  }
  try {
    const dataUrl = await readFileAsDataURL(file);
    const img = await loadImage(dataUrl);
    logo = { dataUrl, img, name: file.name };
    els.logoPreviewImg.src = dataUrl;
    els.logoThumb.classList.remove('hidden');
    els.logoRemoveBtn.classList.remove('hidden');
    els.logoHint.textContent = 'Logo overlay forces error correction level H to keep the QR code scannable. The logo covers about 7% of the QR area (limit: 20%) with a white border. Test scanning before publishing.';
    if (ecLevelWasH() === false) previousEc = els.ecLevel.value;
    els.ecLevel.value = 'H';
    els.ecLevel.disabled = true;
    clearError();
    generate();
  } catch (err) {
    showError('Could not use this image as a logo. Try a PNG or JPG file.');
  }
});

function ecLevelWasH() {
  return els.ecLevel.value === 'H';
}

els.logoRemoveBtn.addEventListener('click', () => {
  logo = null;
  els.logoInput.value = '';
  els.logoPreviewImg.removeAttribute('src');
  els.logoThumb.classList.add('hidden');
  els.logoRemoveBtn.classList.add('hidden');
  els.ecLevel.disabled = false;
  if (previousEc) els.ecLevel.value = previousEc === 'H' ? 'M' : previousEc;
  previousEc = null;
  els.logoHint.textContent = 'PNG, JPG or WebP up to 1 MB. A logo forces error correction level H and keeps the logo below 20% of the QR area with a white border; always test scanning before publishing.';
  generate();
});

els.downloadPngBtn.addEventListener('click', () => {
  if (!state) return;
  const size = Number(els.pngSize.value) || 512;
  const canvas = document.createElement('canvas');
  drawQr(canvas, size, state);
  canvas.toBlob((blob) => {
    if (!blob) {
      showToast('PNG export failed in this browser.', 'error');
      return;
    }
    downloadBlob(blob, `qr-code-${size}.png`);
  }, 'image/png');
});

els.downloadSvgBtn.addEventListener('click', () => {
  if (!state || !currentSvg) return;
  downloadText(currentSvg, 'qr-code.svg', 'image/svg+xml;charset=utf-8');
});

els.resetBtn.addEventListener('click', () => {
  debouncedGenerate.cancel();
  els.text.value = '';
  logo = null;
  previousEc = null;
  els.logoInput.value = '';
  els.logoPreviewImg.removeAttribute('src');
  els.logoThumb.classList.add('hidden');
  els.logoRemoveBtn.classList.add('hidden');
  els.ecLevel.disabled = false;
  els.ecLevel.value = 'M';
  els.fgColor.value = '#000000';
  els.bgColor.value = '#ffffff';
  els.margin.value = '4';
  els.pngSize.value = '512';
  els.logoHint.textContent = 'PNG, JPG or WebP up to 1 MB. A logo forces error correction level H and keeps the logo below 20% of the QR area with a white border; always test scanning before publishing.';
  showEmpty();
});

showEmpty();
