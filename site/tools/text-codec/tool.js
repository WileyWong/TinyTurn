import { formatBytes, debounce } from '/assets/js/format.js?v=1';
import { downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';
import { setOutputText } from '/assets/js/output.js?v=1';

const $ = (id) => document.getElementById(id);
const MAX_INPUT = 2 * 1024 * 1024;

const els = {
  tabs: Array.from(document.querySelectorAll('.tab[data-tab]')),
  direction: $('tcDirection'),
  algoField: $('tcAlgoField'),
  algo: $('tcAlgo'),
  error: $('tcError'),
  input: $('tcInput'),
  output: $('tcOutput'),
  inputCount: $('tcInputCount'),
  outputCount: $('tcOutputCount'),
  truncNote: $('tcTruncNote'),
  copyBtn: $('tcCopyBtn'),
  downloadBtn: $('tcDownloadBtn'),
  clearBtn: $('tcClearBtn'),
  sampleBtn: $('tcSampleBtn'),
  hint: $('tcHint'),
};

const CONFIG = {
  base64: {
    options: [
      ['encode', 'Text → Base64'],
      ['decode', 'Base64 → Text'],
    ],
    hint: 'UTF-8 safe: Chinese characters and emoji work in both directions.',
    sample: 'Hello, 世界! 🚀 Café & résumé — Base64 demo.',
  },
  url: {
    options: [
      ['encode', 'Encode text'],
      ['decode', 'Decode text'],
    ],
    hint: 'Use encodeURIComponent for query values and encodeURI for a complete URL.',
    sample: 'https://example.com/search?q=hello world&lang=中文&page=2',
  },
  html: {
    options: [
      ['encode', 'Encode to HTML entities'],
      ['decode', 'Decode HTML entities'],
    ],
    hint: 'Named entities for & < > " \' and decimal numeric references for other non-ASCII characters.',
    sample: '<p class="note">Tom & Jerry\'s "café" costs €5 &lt;— check it</p>',
  },
};

let activeTab = 'base64';
let lastOutput = '';

function showError(message) {
  els.error.textContent = message;
  els.error.classList.remove('hidden');
}
function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}

function updateDirectionOptions() {
  const cfg = CONFIG[activeTab];
  els.direction.textContent = '';
  for (const [value, label] of cfg.options) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = label;
    els.direction.appendChild(opt);
  }
  els.algoField.classList.toggle('hidden', activeTab !== 'url');
  els.hint.textContent = cfg.hint;
}

function utf8TextToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(binary);
}

function base64ToUtf8Text(input) {
  let s = input.replace(/\s+/g, '');
  if (!s) return '';
  const bad = /[^A-Za-z0-9+/=]/.exec(s);
  if (bad) {
    throw new Error(`Invalid Base64 character "${bad[0]}" at position ${bad.index}.`);
  }
  let pad = 0;
  while (s.endsWith('=')) {
    pad++;
    s = s.slice(0, -1);
  }
  if (pad > 2) throw new Error('Invalid Base64 padding: too many "=" characters.');
  if (s.includes('=')) throw new Error('Invalid Base64 padding: "=" may only appear at the end.');
  if (s.length === 0) return '';
  if (s.length % 4 === 1) throw new Error('Invalid Base64 length: the data looks truncated.');
  if (pad > 0 && ((4 - (s.length % 4)) % 4) !== pad) {
    throw new Error('Invalid Base64 length: padding does not match the data length.');
  }
  const normalized = s + '='.repeat(pad > 0 ? pad : (4 - (s.length % 4)) % 4);
  let binary;
  try {
    binary = atob(normalized);
  } catch {
    throw new Error('Base64 decoding failed.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Decoded bytes are not valid UTF-8 text. This does not look like UTF-8 encoded text.');
  }
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', euro: '€', pound: '£',
  yen: '¥', cent: '¢', deg: '°', times: '×', divide: '÷', plusmn: '±',
  laquo: '«', raquo: '»', bull: '•', middot: '·', sect: '§', para: '¶',
};

function htmlEncode(text) {
  const named = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  let out = '';
  for (const ch of text) {
    if (named[ch]) {
      out += named[ch];
      continue;
    }
    const cp = ch.codePointAt(0);
    if (cp > 126) {
      out += `&#${cp};`;
    } else {
      out += ch;
    }
  }
  return out;
}

function htmlDecode(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const digits = hex ? body.slice(2) : body.slice(1);
      const cp = parseInt(digits, hex ? 16 : 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return match;
      try {
        return String.fromCodePoint(cp);
      } catch {
        return match;
      }
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : match;
  });
}

function convert() {
  clearError();
  const input = els.input.value;
  if (new Blob([input]).size > MAX_INPUT) {
    showError('Input exceeds the 2 MB text limit. Please shorten it first.');
    lastOutput = '';
    setOutputText(els.output, '', { noteEl: els.truncNote });
    els.outputCount.textContent = '0 characters';
    return;
  }
  const dir = els.direction.value;
  let output = '';
  try {
    if (activeTab === 'base64') {
      output = dir === 'encode' ? utf8TextToBase64(input) : base64ToUtf8Text(input);
    } else if (activeTab === 'url') {
      const full = els.algo.value === 'full';
      if (dir === 'encode') {
        output = full ? encodeURI(input) : encodeURIComponent(input);
      } else {
        try {
          output = full ? decodeURI(input) : decodeURIComponent(input);
        } catch {
          throw new Error('Invalid percent-encoded sequence: a "%" must be followed by two hexadecimal digits.');
        }
      }
    } else {
      output = dir === 'encode' ? htmlEncode(input) : htmlDecode(input);
    }
  } catch (err) {
    lastOutput = '';
    setOutputText(els.output, '', { noteEl: els.truncNote });
    els.outputCount.textContent = '0 characters';
    showError((err && err.message) || 'Conversion failed.');
    return;
  }
  lastOutput = output;
  setOutputText(els.output, output, { noteEl: els.truncNote });
  els.outputCount.textContent = `${Array.from(output).length} characters`;
}

const debouncedConvert = debounce(convert, 120);

function updateCounts() {
  els.inputCount.textContent = `${Array.from(els.input.value).length} characters`;
}

function setTab(tab) {
  activeTab = tab;
  els.tabs.forEach((btn) => btn.setAttribute('aria-selected', String(btn.dataset.tab === tab)));
  updateDirectionOptions();
  clearError();
  convert();
}

els.tabs.forEach((btn) => {
  btn.addEventListener('click', () => setTab(btn.dataset.tab));
});

els.input.addEventListener('input', () => {
  updateCounts();
  debouncedConvert();
});

els.direction.addEventListener('change', convert);
els.algo.addEventListener('change', convert);

els.copyBtn.addEventListener('click', async () => {
  if (!lastOutput) {
    showToast('Nothing to copy yet.', 'info', 1800);
    return;
  }
  const res = await copyText(lastOutput);
  if (res.ok) showToast('Output copied to clipboard.', 'success');
  else if (res.reason === 'too-large') showToast(`Output is larger than ${formatBytes(res.limit)} — use Download .txt instead.`, 'warn', 5000);
  else showToast('Could not access the clipboard. Use Download .txt or select the output and copy manually.', 'error');
});

els.downloadBtn.addEventListener('click', () => {
  if (!lastOutput) {
    showToast('Nothing to download yet.', 'info', 1800);
    return;
  }
  const extName = activeTab === 'base64' ? 'base64' : activeTab === 'url' ? 'url-encoded' : 'html-entities';
  downloadText(lastOutput, `text-${extName}.txt`, 'text/plain;charset=utf-8');
});

els.clearBtn.addEventListener('click', () => {
  els.input.value = '';
  lastOutput = '';
  clearError();
  updateCounts();
  setOutputText(els.output, '', { noteEl: els.truncNote });
  els.outputCount.textContent = '0 characters';
});

els.sampleBtn.addEventListener('click', () => {
  els.input.value = CONFIG[activeTab].sample;
  els.direction.value = 'encode';
  updateCounts();
  convert();
});

updateDirectionOptions();
updateCounts();
convert();
