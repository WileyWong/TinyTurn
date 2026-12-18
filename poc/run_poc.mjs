import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(ROOT, 'results');
fs.mkdirSync(path.join(RESULTS, 'svg'), { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.css': 'text/css',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && url.pathname === '/save') {
    const rel = url.searchParams.get('path') || '';
    const target = path.resolve(ROOT, rel);
    if (!target.startsWith(RESULTS + path.sep)) {
      res.writeHead(400); res.end('bad path'); return;
    }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.concat(chunks));
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/bench.html';
  const file = path.resolve(ROOT, '.' + p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

function gzipSizes() {
  const files = [
    'vendor/vtracer/index.js',
    'vendor/vtracer/worker.js',
    'vendor/vtracer/vtracer_bg.wasm',
    'vendor/potrace/index.js',
    'vendor/imagetracer/imagetracer_v1.2.6.js',
    'vendor/svgo/svgo.browser.js',
  ];
  return files.map((f) => {
    const buf = fs.readFileSync(path.join(ROOT, f));
    return {
      file: f,
      rawKB: +(buf.length / 1024).toFixed(1),
      gzipKB: +(zlib.gzipSync(buf, { level: 9 }).length / 1024).toFixed(1),
    };
  });
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

const results = { browser: 'chromium', userAgent: '', vendorSizes: gzipSizes() };

try {
  await page.goto(base + '/bench.html');
  await page.waitForFunction(() => typeof window.runT01 === 'function', null, { timeout: 30000 });
  results.userAgent = await page.evaluate(() => navigator.userAgent);

  console.log('Running T01 engine benchmark...');
  results.t01 = await page.evaluate(() => window.runT01());
  console.table(results.t01.map((r) => ({
    engine: r.engine, sample: r.sample, ms: r.ms, bytes: r.svgBytes, paths: r.paths,
    mae: r.mae, badRatio: r.badRatio, error: r.error || '',
  })));

  console.log('Running decode/resize test...');
  results.decode = await page.evaluate(() => window.runDecodeTest());
  console.log(results.decode);

  console.log('Probing WebP encode...');
  results.webp = await page.evaluate(() => window.probeWebpEncode());
  console.log(results.webp);

  console.log('Probing clipboard...');
  results.clipboard = await page.evaluate(() => window.probeClipboard());
  console.log(JSON.stringify(results.clipboard));

  console.log('Probing 30MB Base64...');
  results.base64 = await page.evaluate(() => window.probeBase64Memory());
  console.log(results.base64);

  console.log('Probing regex worker timeout...');
  results.regex = await page.evaluate(() => window.probeRegexTimeout());
  console.log(JSON.stringify(results.regex));

  console.log('Probing SVGO in module worker...');
  try {
    results.svgo = await page.evaluate(() => window.probeSvgo());
    console.log(JSON.stringify(results.svgo));
  } catch (e) {
    results.svgo = { error: String(e && e.message || e) };
    console.log('SVGO probe failed:', results.svgo.error);
  }

  results.consoleErrors = consoleErrors;
} catch (err) {
  console.error('POC run failed:', err);
  results.fatal = String(err && err.stack || err);
  results.consoleErrors = consoleErrors;
} finally {
  fs.writeFileSync(path.join(RESULTS, 'poc_results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  server.close();
}
