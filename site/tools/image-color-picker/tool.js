import { formatBytes } from '/assets/js/format.js?v=1';
import { bindDropZone } from '/assets/js/file.js?v=1';
import { downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

const $ = (id) => document.getElementById(id);

const MAX_FILE = 20 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 40_000_000;
const MAX_PICK_PIXELS = 16_000_000;
const MAX_PICK_EDGE = 4096;
const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/gif'];
const MAG_SIZE = 128;
const MAG_SRC = 16;

const els = {
  dropZone: $('dropZone'),
  chooseBtn: $('chooseBtn'),
  fileInput: $('fileInput'),
  fileMeta: $('fileMeta'),
  downsampleNote: $('downsampleNote'),
  errorBox: $('errorBox'),
  pickerPanel: $('pickerPanel'),
  readoutSwatchSpan: $('readoutSwatchSpan'),
  readoutHex: $('readoutHex'),
  readoutRgb: $('readoutRgb'),
  readoutHsl: $('readoutHsl'),
  readoutAlpha: $('readoutAlpha'),
  pickModeBtn: $('pickModeBtn'),
  canvasShell: $('canvasShell'),
  pickerCanvas: $('pickerCanvas'),
  crosshair: $('crosshair'),
  magnifier: $('magnifier'),
  magCanvas: $('magCanvas'),
  autoExtractBtn: $('autoExtractBtn'),
  resetPaletteBtn: $('resetPaletteBtn'),
  paletteEmpty: $('paletteEmpty'),
  paletteList: $('paletteList'),
  exportSelect: $('exportSelect'),
  exportBtn: $('exportBtn'),
  resetAllBtn: $('resetAllBtn'),
  manualHex: $('manualHex'),
  addManualColorBtn: $('addManualColorBtn'),
};

let imgLoaded = false;
let picking = true;
let activePointerId = null;
let lastColor = null;
let palette = [];

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.classList.remove('hidden');
}
function clearError() {
  els.errorBox.textContent = '';
  els.errorBox.classList.add('hidden');
}

// ---------- Color utilities ----------
function toHex2(n) {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
}

function rgbToHsl(r, g, b) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  const d = max - min;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)); break;
      case gn: h = ((bn - rn) / d + 2); break;
      default: h = ((rn - gn) / d + 4); break;
    }
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function colorFromRGBA(r, g, b, a = 255) {
  const hex6 = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
  const hex = a < 255 ? `${hex6}${toHex2(a)}` : hex6;
  const rgb = a < 255 ? `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})` : `rgb(${r}, ${g}, ${b})`;
  const hslObj = rgbToHsl(r, g, b);
  const hsl = `hsl(${hslObj.h}, ${hslObj.s}%, ${hslObj.l}%)`;
  return { r, g, b, a, hex, hex6, rgb, hsl };
}

function parseHexInput(input) {
  let s = String(input || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(s) || ![3, 6, 8].includes(s.length)) return null;
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  const a = s.length === 8 ? parseInt(s.slice(6, 8), 16) : 255;
  return colorFromRGBA(r, g, b, a);
}

function cssBackgroundFor(color) {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${Number((color.a / 255).toFixed(3))})`;
}

// ---------- Readout & magnifier ----------
function updateReadout(color) {
  lastColor = color;
  els.readoutSwatchSpan.style.backgroundColor = cssBackgroundFor(color);
  els.readoutHex.textContent = `HEX ${color.hex}`;
  els.readoutRgb.textContent = `RGB ${color.rgb}`;
  els.readoutHsl.textContent = `HSL ${color.hsl}`;
  els.readoutAlpha.textContent = color.a < 255 ? `alpha ${color.a} (${Math.round((color.a / 255) * 100)}%)` : '';
}

function resetReadout() {
  lastColor = null;
  els.readoutSwatchSpan.style.backgroundColor = 'transparent';
  els.readoutHex.textContent = 'HEX —';
  els.readoutRgb.textContent = 'RGB —';
  els.readoutHsl.textContent = 'HSL —';
  els.readoutAlpha.textContent = '';
  hideOverlays();
}

function hideOverlays() {
  els.crosshair.classList.add('hidden');
  els.magnifier.classList.add('hidden');
}

function drawMagnifier(px, py) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const backing = Math.round(MAG_SIZE * dpr);
  if (els.magCanvas.width !== backing || els.magCanvas.height !== backing) {
    els.magCanvas.width = backing;
    els.magCanvas.height = backing;
  }
  const ctx = els.magCanvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  const cell = MAG_SIZE / MAG_SRC;
  // checkerboard background
  const cs = 8;
  for (let y = 0; y < MAG_SIZE; y += cs) {
    for (let x = 0; x < MAG_SIZE; x += cs) {
      ctx.fillStyle = ((x / cs + y / cs) % 2 === 0) ? '#ffffff' : '#dfe5ef';
      ctx.fillRect(x, y, cs, cs);
    }
  }
  const startX = px - 7;
  const startY = py - 7;
  ctx.drawImage(els.pickerCanvas, startX, startY, MAG_SRC, MAG_SRC, 0, 0, MAG_SIZE, MAG_SIZE);
  // pixel grid
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.lineWidth = 0.5;
  for (let i = 0; i <= MAG_SRC; i++) {
    const pos = i * cell;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, MAG_SIZE);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(MAG_SIZE, pos);
    ctx.stroke();
  }
  // highlight the picked pixel (index 7 in the 16-pixel window)
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2;
  ctx.strokeRect(7 * cell - 1, 7 * cell - 1, cell + 2, cell + 2);
}

function positionOverlays(clientX, clientY, pointerType) {
  const shellRect = els.canvasShell.getBoundingClientRect();
  const px = clientX - shellRect.left;
  const py = clientY - shellRect.top;
  els.crosshair.classList.remove('hidden');
  els.crosshair.style.left = `${px}px`;
  els.crosshair.style.top = `${py}px`;
  els.magnifier.classList.remove('hidden');
  const isTouch = pointerType && pointerType !== 'mouse';
  if (isTouch) {
    els.magnifier.classList.add('is-fixed');
    els.magnifier.style.left = '12px';
    els.magnifier.style.top = '12px';
  } else {
    els.magnifier.classList.remove('is-fixed');
    const mw = els.magnifier.offsetWidth || 130;
    const mh = els.magnifier.offsetHeight || 130;
    let mx = px + 18;
    let my = py + 18;
    const maxX = shellRect.width - mw - 6;
    const maxY = shellRect.height - mh - 6;
    if (mx > maxX) mx = px - mw - 18;
    if (mx < 6) mx = 6;
    if (my > maxY) my = py - mh - 18;
    if (my < 6) my = 6;
    els.magnifier.style.left = `${mx}px`;
    els.magnifier.style.top = `${my}px`;
  }
}

function pixelFromEvent(event) {
  const rect = els.pickerCanvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const relX = (event.clientX - rect.left) / rect.width;
  const relY = (event.clientY - rect.top) / rect.height;
  if (relX < 0 || relX >= 1 || relY < 0 || relY >= 1) return null;
  const x = Math.max(0, Math.min(els.pickerCanvas.width - 1, Math.floor(relX * els.pickerCanvas.width)));
  const y = Math.max(0, Math.min(els.pickerCanvas.height - 1, Math.floor(relY * els.pickerCanvas.height)));
  return { x, y };
}

function updateAtEvent(event) {
  const p = pixelFromEvent(event);
  if (!p) return null;
  const ctx = els.pickerCanvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(p.x, p.y, 1, 1).data;
  const color = colorFromRGBA(data[0], data[1], data[2], data[3]);
  updateReadout(color);
  positionOverlays(event.clientX, event.clientY, event.pointerType);
  drawMagnifier(p.x, p.y);
  return color;
}

function setPicking(value) {
  picking = value;
  els.pickModeBtn.textContent = picking ? 'Exit picking' : 'Start picking';
  els.pickerCanvas.classList.toggle('is-paused', !picking);
  if (!picking) hideOverlays();
}

els.pickModeBtn.addEventListener('click', () => setPicking(!picking));

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && picking && imgLoaded) setPicking(false);
});

els.pickerCanvas.addEventListener('pointerdown', (event) => {
  if (!picking || !imgLoaded) return;
  event.preventDefault();
  activePointerId = event.pointerId;
  try {
    els.pickerCanvas.setPointerCapture(event.pointerId);
  } catch { /* ignore */ }
  updateAtEvent(event);
});

els.pickerCanvas.addEventListener('pointermove', (event) => {
  if (!picking || !imgLoaded) return;
  if (event.pointerType === 'mouse' || activePointerId === event.pointerId) {
    updateAtEvent(event);
  }
});

els.pickerCanvas.addEventListener('pointerup', (event) => {
  if (!picking || !imgLoaded) return;
  const isActive = activePointerId === event.pointerId || event.pointerType === 'mouse';
  if (!isActive) return;
  const color = updateAtEvent(event);
  if (activePointerId === event.pointerId) {
    activePointerId = null;
    try {
      els.pickerCanvas.releasePointerCapture(event.pointerId);
    } catch { /* ignore */ }
  }
  if (color) addColor(color, true);
});

els.pickerCanvas.addEventListener('pointercancel', (event) => {
  if (activePointerId === event.pointerId) activePointerId = null;
});

els.pickerCanvas.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'mouse' && activePointerId === null) hideOverlays();
});

// ---------- Palette ----------
function addColor(color, notify = true) {
  if (!color) return false;
  if (palette.some((p) => p.hex === color.hex)) {
    if (notify) showToast(`${color.hex} is already in the palette.`, 'info', 2000);
    return false;
  }
  palette.push(color);
  renderPalette();
  if (notify) showToast(`Added ${color.hex} to the palette.`, 'success', 1800);
  return true;
}

async function copyColorText(text, label) {
  const res = await copyText(text);
  if (res.ok) showToast(`${label} copied.`, 'success');
  else if (res.reason === 'too-large') showToast(`Clipboard content is larger than ${formatBytes(res.limit)}.`, 'warn');
  else showToast('Could not access the clipboard.', 'error');
}

function renderPalette() {
  els.paletteList.textContent = '';
  const empty = palette.length === 0;
  els.paletteEmpty.classList.toggle('hidden', !empty);
  els.resetPaletteBtn.disabled = empty;
  els.exportBtn.disabled = empty;
  for (const color of palette) {
    const li = document.createElement('li');
    li.className = 'palette-item';

    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch-btn';
    swatch.setAttribute('aria-label', `Copy HEX ${color.hex}`);
    swatch.title = `Copy ${color.hex}`;
    const fill = document.createElement('span');
    fill.style.backgroundColor = cssBackgroundFor(color);
    swatch.appendChild(fill);
    swatch.addEventListener('click', () => copyColorText(color.hex, color.hex));
    li.appendChild(swatch);

    const code = document.createElement('div');
    code.className = 'swatch-code';
    code.textContent = color.hex;
    li.appendChild(code);

    const sub = document.createElement('div');
    sub.className = 'swatch-sub';
    sub.textContent = `${color.rgb}\n${color.hsl}`;
    li.appendChild(sub);

    const copyAll = document.createElement('button');
    copyAll.type = 'button';
    copyAll.className = 'swatch-copy-all';
    copyAll.textContent = 'Copy all formats';
    copyAll.addEventListener('click', () => copyColorText(`${color.hex}\n${color.rgb}\n${color.hsl}`, 'HEX, RGB and HSL values'));
    li.appendChild(copyAll);

    els.paletteList.appendChild(li);
  }
}

function extractMainColors(count = 6) {
  const { width, height } = els.pickerCanvas;
  if (!width || !height) return [];
  const ctx = els.pickerCanvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, width, height).data;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 40000)));
  const pixels = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 16) continue;
      pixels.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  if (!pixels.length) return [];
  let boxes = [pixels];
  while (boxes.length < count) {
    let bestIdx = -1;
    let bestRange = 0;
    let bestChannel = 0;
    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      if (box.length < 2) continue;
      const min = [255, 255, 255];
      const max = [0, 0, 0];
      for (const p of box) {
        for (let c = 0; c < 3; c++) {
          if (p[c] < min[c]) min[c] = p[c];
          if (p[c] > max[c]) max[c] = p[c];
        }
      }
      for (let c = 0; c < 3; c++) {
        const range = max[c] - min[c];
        if (range > bestRange) {
          bestRange = range;
          bestIdx = b;
          bestChannel = c;
        }
      }
    }
    if (bestIdx < 0 || bestRange === 0) break;
    const box = boxes[bestIdx].slice().sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = Math.floor(box.length / 2);
    boxes.splice(bestIdx, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.map((box) => {
    let r = 0, g = 0, b = 0;
    for (const p of box) {
      r += p[0];
      g += p[1];
      b += p[2];
    }
    const n = box.length;
    return colorFromRGBA(Math.round(r / n), Math.round(g / n), Math.round(b / n), 255);
  });
}

els.autoExtractBtn.addEventListener('click', () => {
  if (!imgLoaded) return;
  const colors = extractMainColors(6);
  if (!colors.length) {
    showToast('The image is fully transparent; no colors to extract.', 'warn');
    return;
  }
  let added = 0;
  for (const c of colors) {
    if (addColor(c, false)) added++;
  }
  showToast(added ? `Added ${added} main color${added > 1 ? 's' : ''}.` : 'Those colors are already in the palette.', added ? 'success' : 'info');
});

function paletteToJson() {
  return `${JSON.stringify({
    colors: palette.map((p, i) => ({
      name: `color-${i + 1}`,
      hex: p.hex,
      hex6: p.hex6,
      rgb: p.rgb,
      hsl: p.hsl,
      alpha: p.a,
    })),
  }, null, 2)}\n`;
}

function paletteToCss() {
  const lines = [':root {'];
  palette.forEach((p, i) => lines.push(`  --color-${i + 1}: ${p.hex};`));
  lines.push('}');
  return `${lines.join('\n')}\n`;
}

function paletteToTailwind() {
  const lines = [
    '// Tailwind CSS v3 color extension',
    'module.exports = {',
    '  theme: {',
    '    extend: {',
    '      colors: {',
  ];
  palette.forEach((p, i) => lines.push(`        'palette-${i + 1}': '${p.hex}',`));
  lines.push('      },', '    },', '  },', '};');
  return `${lines.join('\n')}\n`;
}

els.exportBtn.addEventListener('click', () => {
  if (!palette.length) {
    showToast('Add at least one color to the palette first.', 'warn');
    return;
  }
  const format = els.exportSelect.value;
  if (format === 'json') downloadText(paletteToJson(), 'palette.json', 'application/json;charset=utf-8');
  else if (format === 'css') downloadText(paletteToCss(), 'palette.css', 'text/css;charset=utf-8');
  else downloadText(paletteToTailwind(), 'tailwind-colors.js', 'text/javascript;charset=utf-8');
});

els.resetPaletteBtn.addEventListener('click', () => {
  palette = [];
  renderPalette();
});

els.addManualColorBtn.addEventListener('click', () => {
  const color = parseHexInput(els.manualHex.value);
  if (!color) {
    showToast('Enter a valid HEX color such as #1d4ed8, #fff or #1d4ed8ff.', 'error');
    return;
  }
  addColor(color, true);
  els.manualHex.value = '';
});
els.manualHex.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    els.addManualColorBtn.click();
  }
});

// ---------- File loading ----------
async function handleFile(file) {
  if (!file) return;
  clearError();
  const extOk = /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name || '');
  if (file.type ? !ALLOWED.includes(file.type) : !extOk) {
    showError('Unsupported image type. Please choose a PNG, JPG, WebP, BMP or GIF image.');
    return;
  }
  if (file.size > MAX_FILE) {
    showError(`This file is ${formatBytes(file.size)}. The maximum size is 20 MB — compress it first.`);
    return;
  }
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const origW = bitmap.width;
      const origH = bitmap.height;
      if (origW * origH > MAX_SOURCE_PIXELS) {
        showError(`This image is ${(origW * origH / 1e6).toFixed(1)} MP. The maximum is 40 MP — resize it first.`);
        return;
      }
      let scale = 1;
      const longEdge = Math.max(origW, origH);
      if (longEdge > MAX_PICK_EDGE) scale = Math.min(scale, MAX_PICK_EDGE / longEdge);
      if (origW * origH > MAX_PICK_PIXELS) scale = Math.min(scale, Math.sqrt(MAX_PICK_PIXELS / (origW * origH)));
      const w = Math.max(1, Math.round(origW * scale));
      const h = Math.max(1, Math.round(origH * scale));
      els.pickerCanvas.width = w;
      els.pickerCanvas.height = h;
      const ctx = els.pickerCanvas.getContext('2d', { willReadFrequently: true });
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, w, h);
      imgLoaded = true;
      els.pickerPanel.classList.remove('hidden');
      els.autoExtractBtn.disabled = false;
      els.fileMeta.textContent = `${file.name} · ${origW}×${origH} · ${formatBytes(file.size)}`;
      if (scale < 1) {
        els.downsampleNote.textContent = `This image was downsampled to ${w}×${h} for color picking (max 16 MP / 4096 px). Picked colors are accurate to the downsampled version.`;
        els.downsampleNote.classList.remove('hidden');
      } else {
        els.downsampleNote.textContent = '';
        els.downsampleNote.classList.add('hidden');
      }
      resetReadout();
      setPicking(true);
    } finally {
      bitmap.close?.();
    }
  } catch (err) {
    showError('Could not decode this image. Please try a different PNG, JPG or WebP file.');
  }
}

bindDropZone(els.dropZone, els.fileInput, (files) => handleFile(files[0]));
els.chooseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.fileInput.value = '';
  els.fileInput.click();
});

els.resetAllBtn.addEventListener('click', () => {
  imgLoaded = false;
  palette = [];
  els.fileInput.value = '';
  els.fileMeta.textContent = '';
  els.downsampleNote.classList.add('hidden');
  els.errorBox.classList.add('hidden');
  els.pickerPanel.classList.add('hidden');
  els.autoExtractBtn.disabled = true;
  els.pickerCanvas.width = 0;
  els.pickerCanvas.height = 0;
  if (els.magCanvas.width !== 128) {
    els.magCanvas.width = 128;
    els.magCanvas.height = 128;
  }
  resetReadout();
  renderPalette();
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
      handleFile(file);
    }
  }
});

renderPalette();
resetReadout();
