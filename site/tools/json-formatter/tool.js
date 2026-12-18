import { formatBytes, debounce } from '/assets/js/format.js?v=1';
import { downloadText } from '/assets/js/download.js?v=1';
import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';
import { setOutputText } from '/assets/js/output.js?v=1';

const $ = (id) => document.getElementById(id);
const MAX_INPUT = 2 * 1024 * 1024;
const LIVE_MAX = 512 * 1024;
const MAX_DEPTH = 500;

const els = {
  indent: $('indentSelect'),
  sortKeys: $('sortKeys'),
  formatBtn: $('formatBtn'),
  minifyBtn: $('minifyBtn'),
  validateBtn: $('validateBtn'),
  editor: $('jsonEditor'),
  highlight: $('jsonHighlight'),
  input: $('jsonInput'),
  inputCount: $('inputCount'),
  escapeBtn: $('escapeBtn'),
  unescapeBtn: $('unescapeBtn'),
  sampleBtn: $('sampleBtn'),
  clearBtn: $('clearBtn'),
  output: $('jsonOutput'),
  outputPanel: $('outputPanel'),
  viewer: $('jsonViewer'),
  outputCount: $('outputCount'),
  outputNote: $('outputNote'),
  maximizeBtn: $('maximizeBtn'),
  expandAllBtn: $('expandAllBtn'),
  collapseAllBtn: $('collapseAllBtn'),
  copyBtn: $('copyBtn'),
  downloadBtn: $('downloadBtn'),
  error: $('jsonError'),
  status: $('statusText'),
};

const SAMPLE = `{
  "id": 12345678901234567890,
  "name": "TinyTurn Café 工具",
  "price": 19.90,
  "ratio": 1e3,
  "active": true,
  "tags": ["json", "tools", "本地"],
  "meta": {"b": 1, "a": 2, "a": 3}
}`;

class JsonParseError extends Error {
  constructor(type, description, pos, text) {
    super(`${type}: ${description}`);
    this.name = 'JsonParseError';
    this.type = type;
    this.description = description;
    this.pos = Math.max(0, Math.min(pos, text.length));
    const lc = lineColAt(text, this.pos);
    this.line = lc.line;
    this.column = lc.column;
  }
}

function lineColAt(text, pos) {
  let line = 1;
  let col = 1;
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const end = Math.min(pos, text.length);
  for (let i = start; i < end; i++) {
    if (text.charCodeAt(i) === 0x0a) {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, column: col };
}

function parseJson(text) {
  const p = { text, pos: 0, len: text.length };
  if (p.len && text.charCodeAt(0) === 0xfeff) p.pos = 1;

  const fail = (type, description, pos = p.pos) => {
    throw new JsonParseError(type, description, pos, text);
  };

  const skipWs = () => {
    while (p.pos < p.len) {
      const c = text.charCodeAt(p.pos);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) p.pos++;
      else break;
    }
  };

  const parseString = () => {
    p.pos++;
    let out = '';
    while (true) {
      if (p.pos >= p.len) fail('Unterminated string', 'String is missing a closing double quote.');
      const code = text.charCodeAt(p.pos);
      const ch = text[p.pos];
      if (ch === '"') {
        p.pos++;
        return out;
      }
      if (ch === '\\') {
        const escPos = p.pos;
        p.pos++;
        if (p.pos >= p.len) fail('Unterminated string', 'String ends with an incomplete escape sequence.', escPos);
        const esc = text[p.pos++];
        switch (esc) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            const hex = text.slice(p.pos, p.pos + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
              fail('Invalid escape', 'Unicode escapes must use four hexadecimal digits after "\\u".', escPos);
            }
            out += String.fromCharCode(parseInt(hex, 16));
            p.pos += 4;
            break;
          }
          default:
            fail('Invalid escape', `Invalid escape sequence "\\${esc}".`, escPos);
        }
        continue;
      }
      if (code < 0x20) {
        fail('Unescaped control character', 'Control characters inside strings must be escaped (for example \\n or \\u0000).');
      }
      out += ch;
      p.pos++;
    }
  };

  const parseNumber = () => {
    const start = p.pos;
    if (text[p.pos] === '-') p.pos++;
    if (p.pos >= p.len) fail('Invalid number', 'Number is incomplete.', start);
    const c = text[p.pos];
    if (c === '0') {
      p.pos++;
    } else if (c >= '1' && c <= '9') {
      p.pos++;
      while (p.pos < p.len && text[p.pos] >= '0' && text[p.pos] <= '9') p.pos++;
    } else {
      fail('Invalid number', 'A number must start with a digit.', p.pos);
    }
    if (text[p.pos] === '.') {
      p.pos++;
      const digitsStart = p.pos;
      while (p.pos < p.len && text[p.pos] >= '0' && text[p.pos] <= '9') p.pos++;
      if (p.pos === digitsStart) fail('Invalid number', 'At least one digit is required after the decimal point.');
    }
    if (text[p.pos] === 'e' || text[p.pos] === 'E') {
      p.pos++;
      if (text[p.pos] === '+' || text[p.pos] === '-') p.pos++;
      const digitsStart = p.pos;
      while (p.pos < p.len && text[p.pos] >= '0' && text[p.pos] <= '9') p.pos++;
      if (p.pos === digitsStart) fail('Invalid number', 'At least one digit is required in the exponent.');
    }
    if (p.pos < p.len && /[0-9A-Za-z._+-]/.test(text[p.pos])) {
      fail('Invalid number', `Unexpected character "${text[p.pos]}" after number.`, p.pos);
    }
    return { type: 'number', raw: text.slice(start, p.pos) };
  };

  const parseValue = (depth) => {
    skipWs();
    if (p.pos >= p.len) fail('Unexpected end of input', 'A JSON value was expected.');
    const ch = text[p.pos];
    if (ch === '{') return parseObject(depth);
    if (ch === '[') return parseArray(depth);
    if (ch === '"') return { type: 'string', value: parseString() };
    if (ch === '-' || (ch >= '0' && ch <= '9')) return parseNumber();
    if (ch === 't') {
      if (text.startsWith('true', p.pos)) {
        p.pos += 4;
        return { type: 'literal', raw: 'true' };
      }
      fail('Invalid literal', 'Expected "true".');
    }
    if (ch === 'f') {
      if (text.startsWith('false', p.pos)) {
        p.pos += 5;
        return { type: 'literal', raw: 'false' };
      }
      fail('Invalid literal', 'Expected "false".');
    }
    if (ch === 'n') {
      if (text.startsWith('null', p.pos)) {
        p.pos += 4;
        return { type: 'literal', raw: 'null' };
      }
      fail('Invalid literal', 'Expected "null".');
    }
    if (ch === '/') fail('Comments not allowed', 'Comments are not allowed in strict JSON.');
    fail('Unexpected character', `Unexpected character "${ch}".`);
  };

  const parseArray = (depth) => {
    if (depth + 1 > MAX_DEPTH) fail('Maximum depth exceeded', `Nesting is deeper than ${MAX_DEPTH} levels.`);
    p.pos++;
    skipWs();
    const items = [];
    if (text[p.pos] === ']') {
      p.pos++;
      return { type: 'array', items };
    }
    while (true) {
      skipWs();
      if (p.pos >= p.len) fail('Unexpected end of input', 'Array is not closed.');
      if (text[p.pos] === ']') fail('Trailing comma', 'Trailing commas are not allowed in arrays.');
      items.push(parseValue(depth + 1));
      skipWs();
      if (p.pos >= p.len) fail('Unexpected end of input', 'Array is not closed.');
      const ch = text[p.pos];
      if (ch === ',') {
        p.pos++;
        skipWs();
        if (text[p.pos] === ']') fail('Trailing comma', 'Trailing commas are not allowed in arrays.');
        continue;
      }
      if (ch === ']') {
        p.pos++;
        return { type: 'array', items };
      }
      fail('Expected separator', 'Expected "," or "]" after an array element.');
    }
  };

  const parseObject = (depth) => {
    if (depth + 1 > MAX_DEPTH) fail('Maximum depth exceeded', `Nesting is deeper than ${MAX_DEPTH} levels.`);
    p.pos++;
    skipWs();
    const entries = [];
    if (text[p.pos] === '}') {
      p.pos++;
      return { type: 'object', entries };
    }
    while (true) {
      skipWs();
      if (p.pos >= p.len) fail('Unexpected end of input', 'Object is not closed.');
      if (text[p.pos] === '}') fail('Trailing comma', 'Trailing commas are not allowed in objects.');
      if (text[p.pos] !== '"') fail('Expected property name', 'Object keys must be double-quoted strings.');
      const key = parseString();
      skipWs();
      if (text[p.pos] !== ':') fail('Expected colon', 'Expected ":" after an object key.');
      p.pos++;
      const value = parseValue(depth + 1);
      entries.push({ key, value });
      skipWs();
      if (p.pos >= p.len) fail('Unexpected end of input', 'Object is not closed.');
      const ch = text[p.pos];
      if (ch === ',') {
        p.pos++;
        skipWs();
        if (text[p.pos] === '}') fail('Trailing comma', 'Trailing commas are not allowed in objects.');
        continue;
      }
      if (ch === '}') {
        p.pos++;
        return { type: 'object', entries };
      }
      fail('Expected separator', 'Expected "," or "}" after an object member.');
    }
  };

  const root = parseValue(0);
  skipWs();
  if (p.pos < p.len) {
    fail('Unexpected extra content', 'Unexpected content after the JSON value.');
  }
  return root;
}

function quoteString(value) {
  let out = '"';
  for (const ch of value) {
    const cp = ch.codePointAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (cp < 0x20) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return `${out}"`;
}

function serialize(node, { indent, sortKeys }, level = 0) {
  const pretty = indent !== null;
  const pad = (lv) => indent.repeat(lv);
  switch (node.type) {
    case 'string':
      return quoteString(node.value);
    case 'number':
    case 'literal':
      return node.raw;
    case 'array': {
      if (!node.items.length) return '[]';
      if (!pretty) return `[${node.items.map((item) => serialize(item, { indent, sortKeys }, 0)).join(',')}]`;
      const inner = node.items.map((item) => `${pad(level + 1)}${serialize(item, { indent, sortKeys }, level + 1)}`).join(',\n');
      return `[\n${inner}\n${pad(level)}]`;
    }
    case 'object': {
      let entries = node.entries;
      if (sortKeys) {
        entries = entries
          .map((entry, index) => ({ entry, index }))
          .sort((a, b) => {
            if (a.entry.key < b.entry.key) return -1;
            if (a.entry.key > b.entry.key) return 1;
            return a.index - b.index;
          })
          .map((x) => x.entry);
      }
      if (!entries.length) return '{}';
      if (!pretty) {
        return `{${entries.map((e) => `${quoteString(e.key)}:${serialize(e.value, { indent, sortKeys }, 0)}`).join(',')}}`;
      }
      const inner = entries.map((e) => `${pad(level + 1)}${quoteString(e.key)}: ${serialize(e.value, { indent, sortKeys }, level + 1)}`).join(',\n');
      return `{\n${inner}\n${pad(level)}}`;
    }
    default:
      throw new Error('Unknown JSON node');
  }
}

function indentString() {
  const v = els.indent.value;
  return v === 'tab' ? '\t' : ' '.repeat(Number(v));
}

// ---------- Highlighted, collapsible output view ----------
const INTERACTIVE_MAX_BYTES = 200 * 1024; // matches the global truncated-preview threshold
const INTERACTIVE_MAX_NODES = 6000;

function orderedEntries(entries, sortKeys) {
  if (!sortKeys) return entries;
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      if (a.entry.key < b.entry.key) return -1;
      if (a.entry.key > b.entry.key) return 1;
      return a.index - b.index;
    })
    .map((x) => x.entry);
}

function countAstNodes(node, limit = INTERACTIVE_MAX_NODES) {
  let count = 0;
  const stack = [node];
  while (stack.length) {
    const n = stack.pop();
    count++;
    if (count > limit) return count;
    if (n.type === 'array') {
      for (let i = n.items.length - 1; i >= 0; i--) stack.push(n.items[i]);
    } else if (n.type === 'object') {
      for (let i = n.entries.length - 1; i >= 0; i--) stack.push(n.entries[i].value);
    }
  }
  return count;
}

function span(cls, text) {
  const el = document.createElement('span');
  el.className = cls;
  el.textContent = text;
  return el;
}

function primitiveSpan(node) {
  if (node.type === 'string') return span('j-string', quoteString(node.value));
  if (node.type === 'number') return span('j-number', node.raw);
  if (node.type === 'literal') return span(node.raw === 'null' ? 'j-null' : 'j-boolean', node.raw);
  return span('j-punct', '');
}

function makeLine(depth, parts, extraClass = '') {
  const line = document.createElement('div');
  line.className = extraClass ? `j-line ${extraClass}` : 'j-line';
  line.style.setProperty('--depth', String(depth));
  for (const part of parts) {
    if (typeof part === 'string') line.appendChild(document.createTextNode(part));
    else if (part) line.appendChild(part);
  }
  return line;
}

function setBlockCollapsed(block, collapsed) {
  block.classList.toggle('is-collapsed', collapsed);
  const btn = block.firstElementChild && block.firstElementChild.querySelector('.j-toggle');
  if (btn) {
    btn.textContent = collapsed ? '▸' : '▾';
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.setAttribute('aria-label', collapsed ? 'Expand section' : 'Collapse section');
  }
}

function buildTree(ast, { sortKeys }) {
  const tree = document.createElement('div');
  tree.className = 'j-tree';

  function renderPrimitiveLine(depth, key, node, comma) {
    const parts = [];
    if (key !== null) parts.push(span('j-key', quoteString(key)), span('j-punct', ': '));
    parts.push(primitiveSpan(node));
    if (comma) parts.push(span('j-comma', ','));
    return makeLine(depth, parts);
  }

  function renderEmptyLine(depth, key, open, close, comma) {
    const parts = [];
    if (key !== null) parts.push(span('j-key', quoteString(key)), span('j-punct', ': '));
    parts.push(span('j-punct', open + close));
    if (comma) parts.push(span('j-comma', ','));
    return makeLine(depth, parts);
  }

  function renderContainer(node, depth, key, comma) {
    const isObj = node.type === 'object';
    const entries = isObj ? orderedEntries(node.entries, sortKeys) : node.items;
    const count = entries.length;
    const open = isObj ? '{' : '[';
    const close = isObj ? '}' : ']';
    const unit = isObj ? (count === 1 ? 'key' : 'keys') : (count === 1 ? 'item' : 'items');

    const block = document.createElement('div');
    block.className = 'j-block';

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'j-toggle';
    toggle.textContent = '▾';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', 'Collapse section');
    toggle.title = 'Collapse / expand';
    toggle.addEventListener('click', () => {
      setBlockCollapsed(block, !block.classList.contains('is-collapsed'));
    });

    const firstParts = [toggle];
    if (key !== null) firstParts.push(span('j-key', quoteString(key)), span('j-punct', ': '));
    firstParts.push(span('j-punct', open));
    firstParts.push(span('j-collapsed', ` … ${count} ${unit} ${close}${comma ? ',' : ''}`));
    const firstLine = makeLine(depth, firstParts, 'j-first');
    block.appendChild(firstLine);

    const children = document.createElement('div');
    children.className = 'j-children';
    if (isObj) {
      entries.forEach((entry, idx) => {
        children.appendChild(renderValue(entry.value, depth + 1, entry.key, idx < entries.length - 1));
      });
    } else {
      entries.forEach((item, idx) => {
        children.appendChild(renderValue(item, depth + 1, null, idx < entries.length - 1));
      });
    }
    block.appendChild(children);

    const closeParts = [span('j-punct', close)];
    if (comma) closeParts.push(span('j-comma', ','));
    block.appendChild(makeLine(depth, closeParts, 'j-close'));
    return block;
  }

  function renderValue(node, depth, key, comma) {
    if (node.type === 'object' || node.type === 'array') {
      const empty = node.type === 'object' ? node.entries.length === 0 : node.items.length === 0;
      if (empty) {
        return renderEmptyLine(depth, key, node.type === 'object' ? '{' : '[', node.type === 'object' ? '}' : ']', comma);
      }
      return renderContainer(node, depth, key, comma);
    }
    return renderPrimitiveLine(depth, key, node, comma);
  }

  tree.appendChild(renderValue(ast, 0, null, false));
  return tree;
}

function inlineParts(node, sortKeys) {
  if (node.type === 'object' || node.type === 'array') {
    const isObj = node.type === 'object';
    const parts = [];
    parts.push(span('j-punct', isObj ? '{' : '['));
    if (isObj) {
      const entries = orderedEntries(node.entries, sortKeys);
      entries.forEach((entry, idx) => {
        if (idx > 0) parts.push(span('j-comma', ','));
        parts.push(span('j-key', quoteString(entry.key)), span('j-punct', ':'));
        parts.push(...inlineParts(entry.value, sortKeys));
      });
    } else {
      node.items.forEach((item, idx) => {
        if (idx > 0) parts.push(span('j-comma', ','));
        parts.push(...inlineParts(item, sortKeys));
      });
    }
    parts.push(span('j-punct', isObj ? '}' : ']'));
    return parts;
  }
  return [primitiveSpan(node)];
}

function buildInline(ast, { sortKeys }) {
  const tree = document.createElement('div');
  tree.className = 'j-tree';
  const line = makeLine(0, inlineParts(ast, sortKeys), 'j-inline-value');
  tree.appendChild(line);
  return tree;
}

let lastOutput = '';
let isMaximized = false;

function updateFoldButtons(foldable) {
  const canFold = Boolean(foldable) && !els.viewer.classList.contains('hidden');
  els.expandAllBtn.disabled = !canFold;
  els.collapseAllBtn.disabled = !canFold;
}

function showOutput(ast, result, action) {
  lastOutput = result;
  const bytes = new Blob([result]).size;
  const nodeCount = countAstNodes(ast);
  const sortKeys = els.sortKeys.checked;
  const interactive = bytes <= INTERACTIVE_MAX_BYTES && nodeCount <= INTERACTIVE_MAX_NODES;

  els.outputNote.classList.add('hidden');
  els.outputNote.textContent = '';
  els.viewer.textContent = '';
  els.viewer.dataset.mode = '';

  if (interactive) {
    if (action === 'format') {
      els.viewer.appendChild(buildTree(ast, { sortKeys }));
      els.viewer.dataset.mode = 'tree';
    } else {
      els.viewer.appendChild(buildInline(ast, { sortKeys }));
      els.viewer.dataset.mode = 'inline';
    }
    els.viewer.classList.remove('hidden');
    els.output.classList.add('hidden');
    // Keep the raw string in the hidden textarea too (<= 200 KB, safe) for consistency.
    els.output.value = result;
  } else {
    els.viewer.classList.add('hidden');
    els.output.classList.remove('hidden');
    setOutputText(els.output, result, { noteEl: els.outputNote });
    if (bytes <= INTERACTIVE_MAX_BYTES && nodeCount > INTERACTIVE_MAX_NODES) {
      els.outputNote.textContent = 'This JSON contains many small values; highlighted folding view is disabled to keep the page responsive. The full output is shown as plain text.';
      els.outputNote.classList.remove('hidden');
    }
  }

  els.copyBtn.disabled = false;
  els.downloadBtn.disabled = false;
  els.maximizeBtn.disabled = false;
  updateFoldButtons(els.viewer.dataset.mode === 'tree' && els.viewer.querySelector('.j-block'));
  updateCounts();
}

function setAllCollapsed(collapsed) {
  if (els.viewer.classList.contains('hidden')) return;
  els.viewer.querySelectorAll('.j-block').forEach((block) => setBlockCollapsed(block, collapsed));
}

function setMaximized(value) {
  const next = Boolean(value) && Boolean(lastOutput);
  if (next === isMaximized) return;
  isMaximized = next;
  els.outputPanel.classList.toggle('maximized', next);
  document.body.classList.toggle('json-max-open', next);
  els.maximizeBtn.setAttribute('aria-pressed', String(next));
  els.maximizeBtn.textContent = next ? 'Restore' : 'Maximize';
  if (next) {
    if (!els.viewer.classList.contains('hidden')) els.viewer.focus();
    else els.output.focus();
  } else {
    els.maximizeBtn.focus();
  }
}

function getInputSize(text) {
  return new Blob([text]).size;
}

function showError(message) {
  els.error.textContent = message;
  els.error.classList.remove('hidden');
}
function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}

function renderOverlay(highlightPos = -1) {
  const text = els.input.value;
  if (highlightPos < 0) {
    els.highlight.textContent = text;
    return;
  }
  els.highlight.textContent = '';
  const frag = document.createDocumentFragment();
  if (highlightPos > 0) frag.appendChild(document.createTextNode(text.slice(0, highlightPos)));
  const mark = document.createElement('mark');
  mark.className = 'json-mark';
  mark.textContent = highlightPos < text.length ? text[highlightPos] : ' ';
  frag.appendChild(mark);
  if (highlightPos < text.length) frag.appendChild(document.createTextNode(text.slice(highlightPos + 1)));
  els.highlight.appendChild(frag);
}

function syncScroll() {
  els.highlight.scrollTop = els.input.scrollTop;
  els.highlight.scrollLeft = els.input.scrollLeft;
}

function setOverlayMode(live) {
  els.editor.classList.toggle('plain', !live);
}

function formatError(err) {
  return `Line ${err.line}, Column ${err.column} — ${err.type}: ${err.description}`;
}

function updateCounts() {
  const inLen = els.input.value.length;
  els.inputCount.textContent = `${inLen.toLocaleString('en-US')} characters`;
  els.outputCount.textContent = `${lastOutput.length.toLocaleString('en-US')} characters`;
}

let lastAction = 'formatted';

function clearOutput() {
  if (isMaximized) setMaximized(false);
  lastOutput = '';
  els.output.value = '';
  els.viewer.textContent = '';
  els.viewer.dataset.mode = '';
  els.viewer.classList.add('hidden');
  els.output.classList.remove('hidden');
  els.outputNote.classList.add('hidden');
  els.outputNote.textContent = '';
  els.copyBtn.disabled = true;
  els.downloadBtn.disabled = true;
  els.maximizeBtn.disabled = true;
  updateFoldButtons(false);
  updateCounts();
}

function processInputLive() {
  const text = els.input.value;
  clearError();
  if (!text.trim()) {
    setOverlayMode(true);
    renderOverlay();
    setStatus('Paste or type JSON to validate it.');
    return;
  }
  const size = getInputSize(text);
  if (size > MAX_INPUT) {
    setOverlayMode(false);
    showError(`Input is ${formatBytes(size)}. The maximum supported size is 2 MB.`);
    setStatus('Input too large.');
    return;
  }
  if (size > LIVE_MAX) {
    setOverlayMode(false);
    clearError();
    setStatus('Large input (over 512 KB): live validation and highlighting are off. Click Format, Minify or Validate.');
    return;
  }
  setOverlayMode(true);
  try {
    parseJson(text);
    renderOverlay();
    setStatus('Valid JSON.');
  } catch (err) {
    if (err instanceof JsonParseError) {
      showError(formatError(err));
      renderOverlay(err.pos);
      setStatus('Invalid JSON.');
    } else {
      showError('Unexpected error while parsing JSON.');
    }
  }
}

function setStatus(text) {
  els.status.textContent = text;
}

function parseOrReport(text) {
  const size = getInputSize(text);
  if (!text.trim()) {
    showError('Paste or type JSON first.');
    return null;
  }
  if (size > MAX_INPUT) {
    showError(`Input is ${formatBytes(size)}. The maximum supported size is 2 MB.`);
    return null;
  }
  try {
    return parseJson(text);
  } catch (err) {
    if (err instanceof JsonParseError) {
      showError(formatError(err));
      if (size <= LIVE_MAX) {
        setOverlayMode(true);
        renderOverlay(err.pos);
      }
    } else {
      showError(`JSON error: ${(err && err.message) || 'unknown error'}`);
    }
    setStatus('Invalid JSON.');
    return null;
  }
}

function runAction(action) {
  clearError();
  const text = els.input.value;
  const started = performance.now();
  const ast = parseOrReport(text);
  if (!ast) return;
  if (action === 'validate') {
    if (getInputSize(text) <= LIVE_MAX) {
      setOverlayMode(true);
      renderOverlay();
    }
    setStatus(`Valid JSON · ${formatBytes(getInputSize(text))}`);
    return;
  }
  let result;
  if (action === 'format') {
    result = serialize(ast, { indent: indentString(), sortKeys: els.sortKeys.checked });
    lastAction = 'formatted';
  } else {
    result = serialize(ast, { indent: null, sortKeys: els.sortKeys.checked });
    lastAction = 'minified';
  }
  showOutput(ast, result, action);
  const elapsed = performance.now() - started;
  setStatus(`${action === 'format' ? 'Formatted' : 'Minified'} in ${elapsed < 1000 ? `${Math.round(elapsed)} ms` : `${(elapsed / 1000).toFixed(1)} s`}.`);
}

const liveDebounced = debounce(processInputLive, 220);

els.input.addEventListener('input', () => {
  updateCounts();
  renderOverlay();
  syncScroll();
  liveDebounced();
});
els.input.addEventListener('scroll', syncScroll);
els.input.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') {
    event.preventDefault();
    const start = els.input.selectionStart;
    const end = els.input.selectionEnd;
    els.input.value = `${els.input.value.slice(0, start)}  ${els.input.value.slice(end)}`;
    els.input.selectionStart = els.input.selectionEnd = start + 2;
    els.input.dispatchEvent(new Event('input'));
  }
});

els.formatBtn.addEventListener('click', () => runAction('format'));
els.minifyBtn.addEventListener('click', () => runAction('minify'));
els.validateBtn.addEventListener('click', () => runAction('validate'));

function transformSelection(kind) {
  const start = els.input.selectionStart;
  const end = els.input.selectionEnd;
  const value = els.input.value;
  const hasSelection = end > start;
  const target = hasSelection ? value.slice(start, end) : value;
  let transformed;
  if (kind === 'escape') {
    transformed = target.replace(/[\\"\u0000-\u001f]/g, (ch) => {
      if (ch === '\\') return '\\\\';
      if (ch === '"') return '\\"';
      if (ch === '\n') return '\\n';
      if (ch === '\r') return '\\r';
      if (ch === '\t') return '\\t';
      if (ch === '\b') return '\\b';
      if (ch === '\f') return '\\f';
      return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
    });
  } else {
    transformed = target.replace(/\\u([0-9a-fA-F]{4})|\\(["\\/bfnrt])/g, (m, hex, simple) => {
      if (hex) return String.fromCharCode(parseInt(hex, 16));
      const map = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
      return map[simple] ?? m;
    });
  }
  if (hasSelection) {
    els.input.value = value.slice(0, start) + transformed + value.slice(end);
    els.input.selectionStart = start;
    els.input.selectionEnd = start + transformed.length;
  } else {
    els.input.value = transformed;
  }
  els.input.focus();
  els.input.dispatchEvent(new Event('input'));
}

els.escapeBtn.addEventListener('click', () => transformSelection('escape'));
els.unescapeBtn.addEventListener('click', () => transformSelection('unescape'));

els.copyBtn.addEventListener('click', async () => {
  if (!lastOutput) return;
  const res = await copyText(lastOutput);
  if (res.ok) showToast('Output copied to clipboard.', 'success');
  else if (res.reason === 'too-large') showToast(`Output is larger than ${formatBytes(res.limit)} — download the .json file instead.`, 'warn', 5000);
  else showToast('Could not access the clipboard. Download the file instead.', 'error');
});

els.downloadBtn.addEventListener('click', () => {
  if (!lastOutput) return;
  downloadText(lastOutput, lastAction === 'minified' ? 'minified.json' : 'formatted.json', 'application/json;charset=utf-8');
});

els.maximizeBtn.addEventListener('click', () => setMaximized(!isMaximized));
els.expandAllBtn.addEventListener('click', () => setAllCollapsed(false));
els.collapseAllBtn.addEventListener('click', () => setAllCollapsed(true));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && isMaximized) {
    event.preventDefault();
    setMaximized(false);
  }
});

els.sampleBtn.addEventListener('click', () => {
  els.input.value = SAMPLE;
  clearOutput();
  updateCounts();
  liveDebounced.cancel();
  renderOverlay();
  runAction('format');
});

els.clearBtn.addEventListener('click', () => {
  liveDebounced.cancel();
  els.input.value = '';
  clearOutput();
  clearError();
  setOverlayMode(true);
  renderOverlay();
  updateCounts();
  setStatus('Paste or type JSON to validate it.');
});

updateCounts();
renderOverlay();
