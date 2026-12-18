import { optimize, VERSION } from './vendor/svgo-4.1.0/svgo.browser.js';

function buildConfig(options) {
  const precision = Math.max(0, Math.min(4, Number(options.precision) || 0));
  const overrides = {
    cleanupNumericValues: { floatPrecision: precision },
    convertPathData: { floatPrecision: precision },
  };
  if (!options.removeDefaultAttrs) overrides.removeUnknownsAndDefaults = false;
  const plugins = [{ name: 'preset-default', params: { overrides } }];
  if (options.mergePaths) plugins.push('mergePaths');
  return { multipass: true, plugins };
}

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'optimize') return;
  const started = performance.now();
  try {
    const result = optimize(msg.svg, buildConfig(msg.options || {}));
    self.postMessage({
      jobId: msg.jobId,
      ok: true,
      data: result.data,
      version: VERSION,
      ms: performance.now() - started,
    });
  } catch (err) {
    self.postMessage({
      jobId: msg.jobId,
      ok: false,
      error: String((err && err.message) || err),
    });
  }
};
