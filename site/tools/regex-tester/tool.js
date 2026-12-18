import { debounce } from '/assets/js/format.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

const $ = (id) => document.getElementById(id);
const MAX_TEXT = 200 * 1024;
const TIMEOUT_MS = 1000;
const MAX_LIST_ITEMS = 200;
const MAX_HIGHLIGHT_CHARS = 30000;
const HIGHLIGHT_LIMIT = 60000;

const els = {
  pattern: $('regexPattern'),
  flags: Array.from(document.querySelectorAll('.flag')),
  text: $('regexText'),
  error: $('regexError'),
  status: $('statusText'),
  stats: $('statsLine'),
  highlight: $('highlightBox'),
  listNote: $('listNote'),
  matchList: $('matchList'),
  cheatBtns: Array.from(document.querySelectorAll('.cheat-btn')),
  clearBtn: $('clearBtn'),
  sampleBtn: $('sampleBtn'),
};

let worker = null;
let timeoutTimer = 0;
let jobId = 0;
let running = false;

const SAMPLE_PATTERN = '([A-Za-z0-9._%+-]+)@(?<domain>[A-Za-z0-9.-]+\\.[A-Za-z]{2,})';
const SAMPLE_TEXT = `Contact us:
- support@example.com (primary)
- billing@shop.example.org
- not-an-email@@example
- hello@localhost
- dev-team+test@sub.example.co.uk`;

function showError(message) {
  els.error.textContent = message;
  els.error.classList.remove('hidden');
}
function clearError() {
  els.error.textContent = '';
  els.error.classList.add('hidden');
}

function selectedFlags() {
  return els.flags.filter((cb) => cb.checked).map((cb) => cb.value).join('');
}

function setFlags(flagsStr) {
  for (const cb of els.flags) cb.checked = flagsStr.includes(cb.value);
}

function cancelWorker() {
  clearTimeout(timeoutTimer);
  timeoutTimer = 0;
  if (worker) {
    worker.terminate();
    worker = null;
  }
  running = false;
}

function resetResults(message = 'Enter a pattern and test text to begin.') {
  els.status.textContent = message;
  els.stats.textContent = '';
  els.highlight.textContent = '';
  const ph = document.createElement('span');
  ph.className = 'placeholder';
  ph.textContent = 'Matches will be highlighted here.';
  els.highlight.appendChild(ph);
  els.matchList.textContent = '';
  els.listNote.classList.add('hidden');
  els.listNote.textContent = '';
}

function buildHighlight(text, matches) {
  els.highlight.textContent = '';
  if (!text) {
    const ph = document.createElement('span');
    ph.className = 'placeholder';
    ph.textContent = 'Enter test text to see highlighted matches.';
    els.highlight.appendChild(ph);
    return;
  }
  const limit = text.length > HIGHLIGHT_LIMIT ? MAX_HIGHLIGHT_CHARS : text.length;
  const frag = document.createDocumentFragment();
  let cursor = 0;
  for (const m of matches) {
    if (m.length === 0) continue;
    if (m.index >= limit) break;
    const start = Math.max(0, m.index);
    const end = Math.min(limit, m.index + m.length);
    if (start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, start)));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    frag.appendChild(mark);
    cursor = end;
  }
  if (cursor < limit) frag.appendChild(document.createTextNode(text.slice(cursor, limit)));
  els.highlight.appendChild(frag);
  if (text.length > limit) {
    els.listNote.textContent = `Highlight preview is limited to the first ${MAX_HIGHLIGHT_CHARS.toLocaleString('en-US')} characters of a large test text.`;
    els.listNote.classList.remove('hidden');
  }
}

function buildMatchList(matches) {
  els.matchList.textContent = '';
  const shown = matches.slice(0, MAX_LIST_ITEMS);
  shown.forEach((m, i) => {
    const li = document.createElement('li');
    li.className = 'match-item';

    const head = document.createElement('div');
    head.className = 'match-head';
    const idx = document.createElement('span');
    idx.className = 'match-index';
    idx.textContent = `#${i + 1}`;
    const pos = document.createElement('span');
    pos.className = 'match-pos';
    pos.textContent = `index ${m.index} · length ${m.length}`;
    head.append(idx, pos);
    li.appendChild(head);

    const val = document.createElement('code');
    val.className = 'match-value';
    val.textContent = m.length === 0 ? '(zero-width match)' : m.value;
    li.appendChild(val);

    const groupEntries = [];
    if (m.groups && m.groups.length) {
      m.groups.forEach((g, gi) => groupEntries.push([`Group ${gi + 1}`, g]));
    }
    if (m.namedGroups) {
      for (const [name, g] of Object.entries(m.namedGroups)) {
        groupEntries.push([`Group "${name}"`, g]);
      }
    }
    if (groupEntries.length) {
      const ul = document.createElement('ul');
      ul.className = 'group-list';
      for (const [label, value] of groupEntries) {
        const item = document.createElement('li');
        const nameSpan = document.createElement('span');
        nameSpan.className = 'group-name';
        nameSpan.textContent = `${label}: `;
        const valueText = value === null ? '(not matched)' : value === undefined ? '(undefined)' : value === '' ? '(empty)' : value;
        item.append(nameSpan, document.createTextNode(valueText));
        ul.appendChild(item);
      }
      li.appendChild(ul);
    }
    els.matchList.appendChild(li);
  });

  const notes = [];
  if (matches.length > MAX_LIST_ITEMS) {
    notes.push(`Showing the first ${MAX_LIST_ITEMS} matches in this list; all matches are highlighted.`);
  }
  if (els.listNote.textContent && !notes.length) {
    // keep large-highlight note from buildHighlight
  } else if (notes.length) {
    els.listNote.textContent = notes.join(' ');
    els.listNote.classList.remove('hidden');
  }
}

function runTest() {
  cancelWorker();
  clearError();
  const pattern = els.pattern.value;
  const text = els.text.value;
  const flags = selectedFlags();
  if (!pattern) {
    resetResults(text ? 'Enter a regular expression pattern.' : 'Enter a pattern and test text to begin.');
    return;
  }
  if (new Blob([text]).size > MAX_TEXT) {
    resetResults('Test text is too large.');
    showError('Test text exceeds the 200 KB limit. Please shorten it before testing.');
    return;
  }
  const id = ++jobId;
  running = true;
  els.status.textContent = 'Matching…';
  els.stats.textContent = '';
  worker = new Worker('./regex.worker.js?v=1');
  const started = performance.now();
  timeoutTimer = setTimeout(() => {
    if (!running) return;
    cancelWorker();
    showError('Expression took too long (1 second timeout) and was stopped. It may cause catastrophic backtracking — try simplifying the pattern.');
    els.status.textContent = 'Timed out.';
    els.stats.textContent = '';
    els.highlight.textContent = '';
    els.matchList.textContent = '';
    els.listNote.classList.add('hidden');
  }, TIMEOUT_MS);

  worker.onmessage = (event) => {
    const data = event.data;
    if (!running || data.jobId !== id) return;
    cancelWorker();
    if (!data.ok) {
      showError(`Invalid regular expression: ${data.error}`);
      els.status.textContent = 'Invalid pattern.';
      els.stats.textContent = '';
      els.highlight.textContent = '';
      els.matchList.textContent = '';
      return;
    }
    const elapsed = performance.now() - started;
    const count = data.matches.length;
    els.highlight.scrollTop = 0;
    els.stats.textContent = `${count} match${count === 1 ? '' : 'es'}${data.truncated ? ' (capped at 1,000)' : ''} · ${elapsed < 1000 ? `${Math.round(elapsed)} ms` : `${(elapsed / 1000).toFixed(1)} s`}`;
    els.status.textContent = count ? 'Done.' : 'No matches found.';
    buildHighlight(text, data.matches);
    if (data.matches.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'match-item';
      empty.textContent = 'No matches.';
      els.matchList.appendChild(empty);
    } else {
      buildMatchList(data.matches);
    }
  };
  worker.onerror = (event) => {
    if (!running) return;
    cancelWorker();
    showError(`Regex worker failed: ${event.message || 'unknown error'}`);
    els.status.textContent = 'Error.';
  };
  worker.postMessage({ type: 'run', jobId: id, pattern, flags, text });
}

const debouncedRun = debounce(runTest, 200);

els.pattern.addEventListener('input', debouncedRun);
els.text.addEventListener('input', debouncedRun);
for (const cb of els.flags) {
  cb.addEventListener('change', () => {
    debouncedRun.cancel();
    runTest();
  });
}

for (const btn of els.cheatBtns) {
  btn.addEventListener('click', () => {
    els.pattern.value = btn.dataset.pattern;
    setFlags(btn.dataset.flags || '');
    if (!els.text.value.trim()) {
      els.text.value = SAMPLE_TEXT;
    }
    debouncedRun.cancel();
    runTest();
  });
}

els.sampleBtn.addEventListener('click', () => {
  els.pattern.value = SAMPLE_PATTERN;
  setFlags('g');
  els.text.value = SAMPLE_TEXT;
  debouncedRun.cancel();
  runTest();
});

els.clearBtn.addEventListener('click', () => {
  debouncedRun.cancel();
  cancelWorker();
  jobId++;
  els.pattern.value = '';
  els.text.value = '';
  setFlags('g');
  clearError();
  resetResults();
});

resetResults();
