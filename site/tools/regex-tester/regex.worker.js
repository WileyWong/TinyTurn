const MAX_MATCHES = 1000;
const MAX_VALUE_CHARS = 4000;

function clip(value) {
  if (value === undefined) return null;
  const s = String(value);
  return s.length > MAX_VALUE_CHARS ? `${s.slice(0, MAX_VALUE_CHARS)}… [truncated]` : s;
}

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'run') return;
  const started = performance.now();
  try {
    const re = new RegExp(msg.pattern, msg.flags);
    const text = msg.text;
    const matches = [];
    let truncated = false;
    const global = msg.flags.includes('g') || msg.flags.includes('y');
    let guard = 0;
    while (guard++ < MAX_MATCHES + 1) {
      const m = re.exec(text);
      if (m === null) break;
      if (matches.length >= MAX_MATCHES) {
        truncated = true;
        break;
      }
      const groups = [];
      for (let i = 1; i < m.length; i++) groups.push(clip(m[i]));
      let namedGroups = null;
      if (m.groups) {
        namedGroups = {};
        for (const [k, v] of Object.entries(m.groups)) namedGroups[k] = clip(v);
      }
      matches.push({
        index: m.index,
        length: m[0].length,
        value: clip(m[0]),
        groups,
        namedGroups,
      });
      if (!global) break;
      if (m[0].length === 0) {
        // zero-width match: advance lastIndex to avoid an infinite loop
        const next = re.lastIndex + 1;
        if (next > text.length) break;
        re.lastIndex = next;
      }
    }
    self.postMessage({
      jobId: msg.jobId,
      ok: true,
      matches,
      truncated,
      ms: performance.now() - started,
    });
  } catch (err) {
    self.postMessage({
      jobId: msg.jobId,
      ok: false,
      error: String((err && err.message) || err),
      ms: performance.now() - started,
    });
  }
};
