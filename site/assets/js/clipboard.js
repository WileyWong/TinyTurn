import { CLIPBOARD_LIMIT, DESKTOP_CLIPBOARD_LIMIT } from './config.js?v=1';
import { isMobileDevice } from './file.js?v=1';

export function getClipboardLimit() {
  return isMobileDevice() ? CLIPBOARD_LIMIT : DESKTOP_CLIPBOARD_LIMIT;
}

export async function copyText(text, limit = getClipboardLimit()) {
  const size = new Blob([text]).size;
  if (size > limit) {
    return { ok: false, reason: 'too-large', size, limit };
  }
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, size };
    } catch {
      // fall through to legacy fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.className = 'sr-only';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (ok) return { ok: true, size, fallback: true };
  } catch {
    // ignore
  }
  return { ok: false, reason: 'failed', size };
}
