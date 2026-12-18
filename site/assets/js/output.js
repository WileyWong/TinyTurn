import { formatBytes } from './format.js';

const PREVIEW_MAX_BYTES = 200 * 1024; // >200 KB: truncated preview only (requirements 5.0)
const PREVIEW_CHARS = 50 * 1024;

export function setOutputText(el, text, { noteEl = null } = {}) {
  const size = new Blob([text]).size;
  if (size > PREVIEW_MAX_BYTES) {
    el.value = `${text.slice(0, PREVIEW_CHARS)}\n\n[Preview truncated — showing first ${formatBytes(PREVIEW_CHARS)} of ${formatBytes(size)} to keep the page responsive. Copy and Download always use the complete content.]`;
    el.dataset.truncated = 'true';
    if (noteEl) {
      noteEl.textContent = `Full output is ${formatBytes(size)}; only the first ${formatBytes(PREVIEW_CHARS)} is shown above. Copy and Download always use the full content.`;
      noteEl.classList.remove('hidden');
    }
    return { size, truncated: true };
  }
  el.value = text;
  el.dataset.truncated = 'false';
  if (noteEl) {
    noteEl.textContent = '';
    noteEl.classList.add('hidden');
  }
  return { size, truncated: false };
}
