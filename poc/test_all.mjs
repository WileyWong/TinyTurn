import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startStaticServer, attachErrorCollector, REPO_ROOT } from './test_helpers.mjs';

const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const server = await startStaticServer({ headers: { 'Content-Security-Policy': CSP } });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.base }).catch(() => {});
const page = await context.newPage();
const errors = attachErrorCollector(page);

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    failures.push(`${name} ${detail}`);
    console.log(`FAIL ${name} ${detail}`);
  }
}
async function withPage(pathname) {
  errors.length = 0;
  await page.goto(server.base + pathname, { waitUntil: 'networkidle' });
}

// Static pages
for (const p of ['/', '/about.html', '/privacy.html', '/terms.html', '/contact.html', '/404.html']) {
  await withPage(p);
  const info = await page.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim() || '',
    hasHeader: !!document.querySelector('.site-header .brand'),
    hasFooter: !!document.querySelector('.site-footer'),
  }));
  check(`page ${p} loads`, !!info.title && !!info.h1 && info.hasHeader && info.hasFooter, JSON.stringify(info));
  check(`page ${p} no console errors`, errors.length === 0, errors.join(' | '));
}

// Homepage cards count
await withPage('/');
const cardCount = await page.locator('.tool-card').count();
check('home has 10 tool cards', cardCount === 10, String(cardCount));

// T01 image-to-svg
await withPage('/tools/image-to-svg/');
await page.setInputFiles('#fileInput', path.join(REPO_ROOT, 'poc/samples/logo_1000.png'));
await page.waitForFunction(() => document.getElementById('statPaths')?.textContent !== '—', null, { timeout: 30000 });
let t01 = await page.evaluate(() => ({
  paths: document.getElementById('statPaths').textContent,
  size: document.getElementById('statSize').textContent,
  status: document.getElementById('statusText').textContent,
  svgVisible: !document.getElementById('svgImg').classList.contains('hidden'),
}));
check('T01 color trace works', +t01.paths > 0 && t01.svgVisible && /Done/.test(t01.status), JSON.stringify(t01));
const [t01png] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('.export-png[data-scale="1"]')]);
check('T01 export PNG works', t01png.suggestedFilename().endsWith('.png'), t01png.suggestedFilename());
await page.setInputFiles('#fileInput', path.join(REPO_ROOT, 'poc/samples/lineart_1000.png'));
await page.click('.preset-btn[data-preset="lineart"]');
await page.waitForFunction(() => document.getElementById('statusText')?.textContent?.startsWith('Done') && document.getElementById('modeSelect').value === 'bw', null, { timeout: 30000 });
t01 = await page.evaluate(() => ({ paths: document.getElementById('statPaths').textContent, size: document.getElementById('statSize').textContent }));
check('T01 bw trace works', +t01.paths > 0 && t01.size !== '—', JSON.stringify(t01));
check('T01 no errors', errors.length === 0, errors.join(' | '));

// T02 file-base64
await withPage('/tools/file-base64/');
const pdfBytes = fs.readFileSync(path.join(REPO_ROOT, 'poc/samples/sample.pdf'));
await page.setInputFiles('#b64FileInput', path.join(REPO_ROOT, 'poc/samples/sample.pdf'));
await page.waitForSelector('#encResult:not(.hidden)', { timeout: 15000 });
const expectedB64 = pdfBytes.toString('base64');
const plain = await page.inputValue('#encOutput');
check('T02 encode matches', plain === expectedB64, plain.slice(0, 30));
await page.click('.out-tab[data-out="dataurl"]');
const dataUrlVal = await page.inputValue('#encOutput');
check('T02 data URL tab', dataUrlVal.startsWith('data:application/pdf;base64,'), dataUrlVal.slice(0, 40));
await page.click('#tabDecode');
await page.fill('#b64Input', dataUrlVal);
await page.click('#decodeBtn');
await page.waitForSelector('#decResult:not(.hidden)', { timeout: 15000 });
const [t02dl] = await Promise.all([page.waitForEvent('download'), page.click('#decDownloadBtn')]);
const t02bytes = fs.readFileSync(await t02dl.path());
check('T02 decode roundtrip', t02bytes.equals(pdfBytes) && t02dl.suggestedFilename() === 'decoded.pdf', t02dl.suggestedFilename());
await page.click('#decClearBtn');
await page.fill('#b64Input', '!!!bad$$$');
await page.selectOption('#typeSelect', 'other');
await page.click('#decodeBtn');
await page.waitForSelector('#decError:not(.hidden)', { timeout: 5000 });
check('T02 invalid base64 error', /Invalid Base64 character/.test(await page.textContent('#decError')));
check('T02 no errors', errors.length === 0, errors.join(' | '));

// T03 image-compressor
await withPage('/tools/image-compressor/');
await page.setInputFiles('#fileInput', [path.join(REPO_ROOT, 'poc/samples/logo_1000.png'), path.join(REPO_ROOT, 'poc/samples/illustration_1200x900.png')]);
await page.waitForFunction(() => document.getElementById('statusText')?.textContent === 'All images compressed.', null, { timeout: 30000 });
const t03rows = await page.locator('.result-row').count();
const t03done = await page.locator('.result-row .result-actions .btn:not([disabled])').count();
check('T03 batch compressed', t03rows === 2 && t03done === 2, `rows=${t03rows} done=${t03done}`);
const [zipDl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#downloadAllBtn')]);
const zipPath = await zipDl.path();
check('T03 zip download', zipDl.suggestedFilename() === 'compressed-images.zip' && fs.statSync(zipPath).size > 100, zipDl.suggestedFilename());
await page.selectOption('#formatSelect', 'png');
await page.click('#compressBtn');
await page.waitForFunction(() => document.getElementById('statusText')?.textContent === 'All images compressed.', null, { timeout: 30000 });
const [pngDl] = await Promise.all([page.waitForEvent('download'), page.locator('.result-row .result-actions .btn').first().click()]);
check('T03 png output extension', pngDl.suggestedFilename().endsWith('.png'), pngDl.suggestedFilename());
check('T03 no errors', errors.length === 0, errors.join(' | '));

// T04 image-color-picker
await withPage('/tools/image-color-picker/');
await page.setInputFiles('#fileInput', path.join(REPO_ROOT, 'poc/samples/logo_1000.png'));
await page.waitForSelector('#pickerPanel:not(.hidden)', { timeout: 15000 });
await page.locator('#pickerCanvas').scrollIntoViewIfNeeded();
const box = await page.locator('#pickerCanvas').boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
await page.mouse.down();
await page.mouse.up();
let picker = await page.evaluate(() => ({
  hex: document.getElementById('readoutHex').textContent,
  rgb: document.getElementById('readoutRgb').textContent,
  hsl: document.getElementById('readoutHsl').textContent,
  palette: document.querySelectorAll('.palette-item').length,
  crosshairVisible: !document.getElementById('crosshair').classList.contains('hidden'),
}));
check('T04 pick color', /^HEX #[0-9A-F]{6}/.test(picker.hex) && picker.palette === 1 && picker.crosshairVisible, JSON.stringify(picker));
await page.click('#autoExtractBtn');
const paletteAfterExtract = await page.locator('.palette-item').count();
check('T04 auto extract adds colors', paletteAfterExtract >= 2, String(paletteAfterExtract));
await page.fill('#manualHex', '#1d4ed8');
await page.click('#addManualColorBtn');
const paletteAfterManual = await page.locator('.palette-item').count();
check('T04 manual color add', paletteAfterManual === paletteAfterExtract + 1, String(paletteAfterManual));
const [cssDl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { document.getElementById('exportSelect').value = 'css'; document.getElementById('exportBtn').click(); })]);
check('T04 palette export', cssDl.suggestedFilename() === 'palette.css', cssDl.suggestedFilename());
await page.keyboard.press('Escape');
const paused = await page.evaluate(() => document.getElementById('pickModeBtn').textContent);
check('T04 Esc exits picking', paused === 'Start picking', paused);
check('T04 no errors', errors.length === 0, errors.join(' | '));

// T05 svg-optimizer
await withPage('/tools/svg-optimizer/');
await page.click('#sampleBtn');
await page.waitForFunction(() => document.getElementById('statAfter')?.textContent !== '—', null, { timeout: 20000 });
let svgo = await page.evaluate(() => ({
  before: document.getElementById('statBefore').textContent,
  after: document.getElementById('statAfter').textContent,
  saved: document.getElementById('statSaved').textContent,
  status: document.getElementById('statusText').textContent,
}));
check('T05 optimize works', svgo.after !== '—' && /Optimized/.test(svgo.status), JSON.stringify(svgo));
const [svgDl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
const svgText = fs.readFileSync(await svgDl.path(), 'utf8');
check('T05 optimized svg downloaded', svgText.includes('<svg') && !svgText.includes('ExampleVector') && svgDl.suggestedFilename().endsWith('.svg'), svgDl.suggestedFilename());
await page.fill('#svgInput', '<svg><broken');
await page.click('#optimizeBtn');
await page.waitForSelector('#errorBox:not(.hidden)', { timeout: 10000 });
check('T05 invalid svg error', (await page.textContent('#errorBox')).length > 5);
check('T05 no errors', errors.length === 0, errors.join(' | '));

// T06 text-codec
await withPage('/tools/text-codec/');
await page.click('#tcSampleBtn');
let codec = await page.evaluate(() => ({
  out: document.getElementById('tcOutput').value,
  status: document.getElementById('tcError').classList.contains('hidden'),
}));
const expectedCodec = Buffer.from('Hello, 世界! 🚀 Café & résumé — Base64 demo.', 'utf8').toString('base64');
check('T06 UTF-8 base64 encode', codec.out === expectedCodec && codec.status, codec.out.slice(0, 30));
await page.fill('#tcInput', codec.out);
await page.selectOption('#tcDirection', 'decode');
const decodedBack = await page.inputValue('#tcOutput');
check('T06 base64 decode roundtrip', decodedBack === 'Hello, 世界! 🚀 Café & résumé — Base64 demo.', decodedBack);
await page.click('#tabUrl');
await page.fill('#tcInput', 'a b&c=中');
await page.selectOption('#tcDirection', 'encode');
const urlEnc = await page.inputValue('#tcOutput');
check('T06 url encode', urlEnc === encodeURIComponent('a b&c=中'), urlEnc);
await page.click('#tabHtml');
await page.fill('#tcInput', '<a title="x">café</a>');
await page.selectOption('#tcDirection', 'encode');
const htmlEnc = await page.inputValue('#tcOutput');
check('T06 html encode', htmlEnc === '&lt;a title=&quot;x&quot;&gt;caf&#233;&lt;/a&gt;', htmlEnc);
await page.selectOption('#tcDirection', 'decode');
const htmlDec = await page.inputValue('#tcOutput');
check('T06 html decode', htmlDec === '<a title="x">café</a>', htmlDec);
check('T06 no errors', errors.length === 0, errors.join(' | '));

// T07 json-formatter
await withPage('/tools/json-formatter/');
await page.click('#sampleBtn');
await page.waitForFunction(() => document.getElementById('jsonOutput')?.value.length > 10, null, { timeout: 10000 });
const jsonOut = await page.inputValue('#jsonOutput');
check('T07 preserves big int & number forms', jsonOut.includes('12345678901234567890') && jsonOut.includes('19.90') && jsonOut.includes('1e3'), jsonOut.slice(0, 120));
check('T07 preserves duplicate keys', jsonOut.includes('"a": 2') && jsonOut.includes('"a": 3'), '');
await page.fill('#jsonInput', '{"a": 1,}');
await page.click('#validateBtn');
await page.waitForSelector('#jsonError:not(.hidden)', { timeout: 5000 });
const jErr = await page.textContent('#jsonError');
const markCount = await page.locator('.json-mark').count();
check('T07 error line/col + highlight', /Line 1, Column \d+/.test(jErr) && markCount > 0, `${jErr} marks=${markCount}`);
// filter out intentional error console? parse error is not console error
await page.fill('#jsonInput', '{"b": 1, "a": 2}');
await page.click('#minifyBtn');
const minified = await page.inputValue('#jsonOutput');
check('T07 minify', minified === '{"b":1,"a":2}', minified);
await page.check('#sortKeys');
await page.click('#formatBtn');
const sorted = await page.inputValue('#jsonOutput');
check('T07 sort keys', sorted.indexOf('"a"') < sorted.indexOf('"b"'), sorted);
check('T07 no console errors', errors.length === 0, errors.join(' | '));

// T08 timestamp
await withPage('/tools/timestamp/');
await page.fill('#tsInput', '0000000000');
await page.waitForTimeout(100);
let ts = await page.evaluate(() => ({
  utc: document.getElementById('tsUtc').textContent,
  iso: document.getElementById('tsIso').textContent,
  rfc: document.getElementById('tsRfc').textContent,
  weekday: document.getElementById('tsWeekday').textContent,
  detected: document.getElementById('tsDetected').textContent,
}));
check('T08 timestamp 0 -> epoch', ts.utc === '1970-01-01 00:00:00 UTC' && ts.iso === '1970-01-01T00:00:00.000Z' && ts.weekday === 'Thursday', JSON.stringify(ts));
await page.selectOption('#tzSelect', 'Asia/Tokyo');
await page.fill('#tsInput', '0000000000');
await page.waitForTimeout(100);
const tsTokyo = await page.textContent('#tsLocal');
check('T08 timezone display', tsTokyo.startsWith('1970-01-01 09:00:00'), tsTokyo);
await page.fill('#dateInput', '2026-12-18T10:00');
const expectedSec = Date.UTC(2026, 11, 18, 1, 0, 0) / 1000;
const dateSec = await page.textContent('#dateSeconds');
check('T08 date -> timestamp (Tokyo)', dateSec === String(expectedSec), `${dateSec} vs ${expectedSec}`);
await page.fill('#tsInput', '12345');
await page.waitForTimeout(50);
check('T08 invalid length error', !(await page.locator('#tsError').isHidden()) && /Unsupported timestamp length/.test(await page.textContent('#tsError')));
check('T08 no errors', errors.length === 0, errors.join(' | '));

// T09 regex-tester
await withPage('/tools/regex-tester/');
await page.click('#sampleBtn');
await page.waitForFunction(() => document.querySelectorAll('#matchList .match-item').length > 1 && !document.getElementById('matchList').textContent.includes('No matches'), null, { timeout: 10000 });
const regexInfo = await page.evaluate(() => ({
  matches: document.querySelectorAll('#matchList .match-item').length,
  marks: document.querySelectorAll('#highlightBox mark').length,
  named: document.getElementById('matchList').textContent.includes('Group "domain"'),
  stats: document.getElementById('statsLine').textContent,
}));
check('T09 matches & named groups', regexInfo.matches === 3 && regexInfo.marks >= 3 && regexInfo.named, JSON.stringify(regexInfo));
await page.fill('#regexPattern', '(a+)+$');
await page.fill('#regexText', 'a'.repeat(32) + '!');
await page.waitForFunction(() => !document.getElementById('regexError').classList.contains('hidden'), null, { timeout: 6000 });
const rtErr = await page.textContent('#regexError');
check('T09 catastrophic regex timeout', /took too long/i.test(rtErr), rtErr);
check('T09 no errors', errors.length === 0, errors.join(' | '));

// T10 qr-code
await withPage('/tools/qr-code/');
await page.fill('#qrText', 'https://example.com/hello');
await page.waitForSelector('#qrCanvas:not(.hidden)', { timeout: 10000 });
const qrInfo = await page.evaluate(() => ({
  version: document.getElementById('statVersion').textContent,
  modules: document.getElementById('statModules').textContent,
  bytes: document.getElementById('statBytes').textContent,
  ec: document.getElementById('statEc').textContent,
}));
check('T10 qr generated', /Version \d+/.test(qrInfo.version) && qrInfo.ec === 'M', JSON.stringify(qrInfo));
const [qrSvgDl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadSvgBtn')]);
const qrSvg = fs.readFileSync(await qrSvgDl.path(), 'utf8');
check('T10 SVG is pure vector', qrSvg.includes('<path') && !qrSvg.includes('<image') && !qrSvg.includes('data:image'), '');
const [qrPngDl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadPngBtn')]);
check('T10 PNG download', qrPngDl.suggestedFilename() === 'qr-code-512.png' && fs.statSync(await qrPngDl.path()).size > 500, qrPngDl.suggestedFilename());
await page.setInputFiles('#logoInput', path.join(REPO_ROOT, 'poc/samples/logo_1000.png'));
await page.waitForFunction(() => document.getElementById('statEc').textContent === 'H' && !document.getElementById('qrWarning').classList.contains('hidden'), null, { timeout: 10000 });
const qrLogo = await page.evaluate(() => ({ ec: document.getElementById('ecLevel').value, ecDisabled: document.getElementById('ecLevel').disabled, warning: document.getElementById('qrWarning').textContent }));
check('T10 logo forces H + warning', qrLogo.ec === 'H' && qrLogo.ecDisabled, JSON.stringify(qrLogo));
const [qrSvgLogoDl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadSvgBtn')]);
const qrSvgLogo = fs.readFileSync(await qrSvgLogoDl.path(), 'utf8');
check('T10 SVG with logo embeds image', qrSvgLogo.includes('<image') && qrSvgLogo.includes('data:image/png;base64,'), '');
await page.fill('#qrText', 'x'.repeat(5000));
await page.waitForSelector('#qrError:not(.hidden)', { timeout: 5000 });
check('T10 capacity error', /too long/i.test(await page.textContent('#qrError')), await page.textContent('#qrError'));
check('T10 no errors', errors.length === 0, errors.join(' | '));

console.log(`\nRESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
await browser.close();
await server.close();
process.exit(fail ? 1 : 0);
