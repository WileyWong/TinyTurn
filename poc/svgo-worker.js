import { optimize, VERSION } from './vendor/svgo/svgo.browser.js';

self.onmessage = (e) => {
  const results = e.data.svgs.map((svg) => {
    const t0 = performance.now();
    try {
      const res = optimize(svg, { multipass: true });
      return { ms: +(performance.now() - t0).toFixed(1), data: res.data, bytes: new TextEncoder().encode(res.data).length };
    } catch (err) {
      return { error: String(err && err.message || err) };
    }
  });
  self.postMessage({ results, version: VERSION });
};
