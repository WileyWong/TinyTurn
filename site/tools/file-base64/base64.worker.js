const CHUNK = 3 * 1024 * 1024; // multiple of 3 so each chunk encodes independently without padding
const DECODE_CHUNK = 4 * 1024 * 1024; // multiple of 4

function bytesToBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + step));
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

async function encodeFile(msg) {
  const { jobId, file } = msg;
  const parts = [];
  const total = file.size;
  if (total === 0) {
    self.postMessage({ jobId, type: 'done', base64: '' });
    return;
  }
  let offset = 0;
  let lastPercent = -1;
  while (offset < total) {
    const end = Math.min(total, offset + CHUNK);
    const buffer = await file.slice(offset, end).arrayBuffer();
    parts.push(bytesToBase64(new Uint8Array(buffer)));
    offset = end;
    const percent = Math.round((offset / total) * 100);
    if (percent !== lastPercent) {
      lastPercent = percent;
      self.postMessage({ jobId, type: 'progress', percent });
    }
  }
  // The final chunk may not be a multiple of 3, so btoa produced padding that
  // cannot simply be concatenated with earlier chunks. Re-encode the tail cleanly:
  // We avoided this by choosing chunk size divisible by 3, so each chunk before
  // the last has no padding. Only the last chunk can have padding, which is fine.
  const base64 = parts.join('');
  self.postMessage({ jobId, type: 'done', base64 });
}

function cleanBase64(text) {
  return text.replace(/\s+/g, '');
}

function validateAndNormalize(raw) {
  if (raw.length === 0) throw new Error('No Base64 data provided.');
  const bad = /[^A-Za-z0-9+/=_-]/.exec(raw);
  if (bad) {
    throw new Error(`Invalid Base64 character "${bad[0]}" at position ${bad.index}. Only A–Z, a–z, 0–9, +, /, = (and URL-safe - and _) are allowed.`);
  }
  let s = raw;
  let pad = 0;
  while (s.endsWith('=')) {
    pad++;
    s = s.slice(0, -1);
  }
  if (pad > 2) throw new Error('Invalid Base64 padding: more than two "=" characters at the end.');
  if (s.includes('=')) throw new Error('Invalid Base64 padding: "=" may only appear at the end.');
  if (s.length === 0) throw new Error('No Base64 data provided.');
  if (s.length % 4 === 1) throw new Error('Invalid Base64 length: the data looks truncated.');
  if (pad > 0) {
    const expectedPad = (4 - (s.length % 4)) % 4;
    if (expectedPad !== pad) {
      throw new Error('Invalid Base64 length: padding does not match the data length.');
    }
  }
  const padNeeded = (4 - (s.length % 4)) % 4;
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  return s + '='.repeat(pad > 0 ? pad : padNeeded);
}

function decodeBase64(msg) {
  const { jobId, text, mime, limit } = msg;
  const cleaned = cleanBase64(text);
  const normalized = validateAndNormalize(cleaned);
  const estimatedBytes = Math.floor((normalized.length / 4) * 3) - (normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0);
  if (estimatedBytes > limit) {
    self.postMessage({
      jobId,
      type: 'error',
      error: `Decoded file would be about ${(estimatedBytes / (1024 * 1024)).toFixed(1)} MB, which exceeds the ${(limit / (1024 * 1024)).toFixed(0)} MB limit on this device.`,
    });
    return;
  }
  const parts = [];
  let total = 0;
  let lastPercent = -1;
  for (let i = 0; i < normalized.length; i += DECODE_CHUNK) {
    const slice = normalized.slice(i, i + DECODE_CHUNK);
    let binary;
    try {
      binary = atob(slice);
    } catch (err) {
      throw new Error('Base64 decoding failed. Check that the data is a valid Base64 string.');
    }
    const arr = new Uint8Array(binary.length);
    for (let j = 0; j < binary.length; j++) arr[j] = binary.charCodeAt(j);
    parts.push(arr);
    total += arr.length;
    const percent = Math.min(100, Math.round(((i + DECODE_CHUNK) / normalized.length) * 100));
    if (percent !== lastPercent) {
      lastPercent = percent;
      self.postMessage({ jobId, type: 'progress', percent });
    }
  }
  const blob = new Blob(parts, { type: mime || 'application/octet-stream' });
  self.postMessage({ jobId, type: 'done', blob, size: total });
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg) return;
  try {
    if (msg.type === 'encode') await encodeFile(msg);
    else if (msg.type === 'decode') decodeBase64(msg);
  } catch (err) {
    self.postMessage({ jobId: msg.jobId, type: 'error', error: String((err && err.message) || err) });
  }
};
