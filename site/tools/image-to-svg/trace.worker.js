import { potrace, init } from './vendor/potrace-0.5.1/index.js';

let potraceReady = false;

function boxBlur(src, width, height) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let sum = 0;
      let count = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const row = yy * width;
        for (let xx = x0; xx <= x1; xx++) {
          sum += src[row + xx];
          count++;
        }
      }
      out[y * width + x] = sum / count;
    }
  }
  return out;
}

function binarize(pixels, width, height, threshold, denoisePasses) {
  const n = width * height;
  const gray = new Float32Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    gray[j] = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
  }
  let src = gray;
  for (let p = 0; p < denoisePasses; p++) src = boxBlur(src, width, height);
  const out = new Uint8ClampedArray(n * 4);
  for (let j = 0; j < n; j++) {
    const v = src[j] < threshold ? 0 : 255;
    const k = j * 4;
    out[k] = v;
    out[k + 1] = v;
    out[k + 2] = v;
    out[k + 3] = 255;
  }
  return new ImageData(out, width, height);
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'trace-bw') return;
  try {
    if (!potraceReady) {
      await init();
      potraceReady = true;
    }
    const { jobId, width, height, buffer, params } = msg;
    const pixels = new Uint8ClampedArray(buffer);
    const binary = binarize(pixels, width, height, params.threshold, params.denoise | 0);
    const started = performance.now();
    const svg = await potrace(binary, {
      turdsize: Math.max(0, params.minArea | 0),
      turnpolicy: 4,
      alphamax: params.alphamax,
      opticurve: 1,
      opttolerance: params.opttolerance,
      pathonly: false,
      extractcolors: false,
    });
    self.postMessage({ jobId, ok: true, svg, ms: performance.now() - started });
  } catch (err) {
    self.postMessage({ jobId, ok: false, error: String((err && err.message) || err) });
  }
};
