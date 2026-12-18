import fs from 'node:fs';
import { chromium } from 'playwright';
import { startStaticServer, attachErrorCollector } from './test_helpers.mjs';

const server = await startStaticServer();
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const errors = attachErrorCollector(page);

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; failures.push(`${name} ${detail}`); console.log(`FAIL ${name} ${detail}`); }
}

// ---------- JSON edge cases ----------
await page.goto(server.base + '/tools/json-formatter/', { waitUntil: 'networkidle' });

async function jsonFormat(input) {
  await page.fill('#jsonInput', input);
  await page.click('#formatBtn');
  await page.waitForTimeout(60);
  return {
    out: await page.inputValue('#jsonOutput'),
    errHidden: await page.locator('#jsonError').isHidden(),
    err: await page.textContent('#jsonError'),
  };
}

let r = await jsonFormat('{"big": 123456789012345678901234567890, "neg": -0, "exp": 1E+3, "dot": 1.2300}');
check('json raw numbers preserved', r.out.includes('123456789012345678901234567890') && r.out.includes('-0') && r.out.includes('1E+3') && r.out.includes('1.2300'), r.out);

r = await jsonFormat('{"s":"caf\\u00e9 \\uD83D\\uDE00 \\"q\\" \\\\ \\/"}');
check('json string unicode escapes decode + re-encode', r.out.includes('café') && r.out.includes('😀') && r.out.includes('\\"q\\"') && r.out.includes('\\\\'), r.out);

r = await jsonFormat('{"b":1,"a":2,"b":3}');
check('json duplicate keys order', r.out.indexOf('"b": 1') < r.out.indexOf('"a": 2') && r.out.includes('"b": 3'), r.out);

const invalidCases = [
  ['{a:1}', /Expected property name/],
  ['[1,2,]', /Trailing comma/],
  ['{"a":1} x', /Unexpected extra content/],
  ['01', /Invalid number/],
  ['"unterminated', /Unterminated string/],
  ['{"a": "\\x"}', /Invalid escape/],
  ['{"a": 1,}', /Trailing comma/],
  ['[1 2]', /Expected separator/],
  ['/* c */ {}', /Comments not allowed/],
];
for (const [input, re] of invalidCases) {
  r = await jsonFormat(input);
  check(`json invalid ${JSON.stringify(input)}`, !r.errHidden && re.test(r.err), r.err);
}

const deep = '['.repeat(600) + ']'.repeat(600);
r = await jsonFormat(deep);
check('json depth limit', !r.errHidden && /Maximum depth exceeded/.test(r.err), r.err);

// large >512KB disables live overlay but formatting still works
const large = '[' + Array.from({ length: 25000 }, (_, i) => `{"i":${i},"s":"value-${i}"}`).join(',') + ']';
await page.fill('#jsonInput', large);
await page.waitForTimeout(300);
const overlayClass = await page.getAttribute('#jsonEditor', 'class');
check('json large input switches to plain mode', overlayClass.includes('plain'), overlayClass);
await page.click('#minifyBtn');
const largeOut = await page.inputValue('#jsonOutput');
check('json large minify output truncated preview', largeOut.length > 100 && /\[Preview truncated/.test(largeOut), String(largeOut.length));

// Escape / unescape selection
await page.fill('#jsonInput', 'line1\nline2 "q"');
await page.evaluate(() => { const el = document.getElementById('jsonInput'); el.selectionStart = 0; el.selectionEnd = el.value.length; });
await page.click('#escapeBtn');
const escVal = await page.inputValue('#jsonInput');
check('json escape selection', escVal === 'line1\\nline2 \\"q\\"', escVal);
await page.evaluate(() => { const el = document.getElementById('jsonInput'); el.selectionStart = 0; el.selectionEnd = el.value.length; });
await page.click('#unescapeBtn');
const unescVal = await page.inputValue('#jsonInput');
check('json unescape selection', unescVal === 'line1\nline2 "q"', unescVal);
check('json no console errors', errors.length === 0, errors.join(' | '));

// ---------- Base64 worker edge cases ----------
await page.goto(server.base + '/tools/file-base64/', { waitUntil: 'networkidle' });
async function decodeBase64(input, type = 'other', ext = 'bin') {
  await page.click('#tabDecode');
  await page.click('#decClearBtn');
  await page.fill('#b64Input', input);
  await page.selectOption('#typeSelect', type);
  if (type === 'other') await page.fill('#customExt', ext);
  await page.click('#decodeBtn');
  await page.waitForTimeout(300);
  const errHidden = await page.locator('#decError').isHidden();
  if (!errHidden) return { ok: false, error: await page.textContent('#decError') };
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#decDownloadBtn')]);
  return { ok: true, bytes: fs.readFileSync(await dl.path()), name: dl.suggestedFilename() };
}

let d = await decodeBase64('  aGVs\nbG8  ', 'other', 'txt');
check('base64 whitespace + missing padding', d.ok && d.bytes.toString() === 'hello' && d.name === 'decoded.txt', JSON.stringify(d).slice(0, 120));

const binary = Buffer.from([0xfb, 0xff, 0xfe]);
const urlSafe = binary.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
d = await decodeBase64(urlSafe, 'other', 'bin');
check('base64 url-safe decode', d.ok && d.bytes.equals(binary), JSON.stringify(d).slice(0, 120));

d = await decodeBase64('abcde', 'other', 'bin');
check('base64 invalid length error', !d.ok && /Invalid Base64 length/.test(d.error), d.error || '');

d = await decodeBase64('YQ=', 'other', 'bin');
check('base64 bad padding error', !d.ok && /padding/i.test(d.error), d.error || '');

d = await decodeBase64('data:image/png;base64,iVBORw0KGgo=', 'png');
check('base64 data URL image preview', d.ok && d.name.endsWith('.png'), JSON.stringify(d).slice(0, 100));

// ---------- Text codec edge cases ----------
await page.goto(server.base + '/tools/text-codec/', { waitUntil: 'networkidle' });
await page.click('#tabBase64');
await page.fill('#tcInput', 'not valid base64 !!!');
await page.selectOption('#tcDirection', 'decode');
await page.waitForTimeout(200);
check('codec invalid base64 error', !(await page.locator('#tcError').isHidden()), await page.textContent('#tcError'));
await page.click('#tabUrl');
await page.fill('#tcInput', '%E0%A4%A');
await page.selectOption('#tcDirection', 'decode');
await page.waitForTimeout(200);
check('codec invalid percent error', !(await page.locator('#tcError').isHidden()) && /percent/.test(await page.textContent('#tcError')), await page.textContent('#tcError'));
await page.click('#tabHtml');
await page.fill('#tcInput', '&#65;&#x1F600;&amp;&unknown;&nbsp;');
await page.selectOption('#tcDirection', 'decode');
const htmlDecoded = await page.inputValue('#tcOutput');
check('codec html decode entities', htmlDecoded === 'A😀&&unknown;\u00a0', JSON.stringify(htmlDecoded));
check('codec no console errors', errors.length === 0, errors.join(' | '));

// ---------- Timestamp DST ----------
await page.goto(server.base + '/tools/timestamp/', { waitUntil: 'networkidle' });
await page.selectOption('#tzSelect', 'America/New_York');
await page.fill('#dateInput', '2026-03-08T02:30');
await page.waitForTimeout(100);
let dstWarn = await page.evaluate(() => ({ hidden: document.getElementById('dateWarning').classList.contains('hidden'), text: document.getElementById('dateWarning').textContent, sec: document.getElementById('dateSeconds').textContent }));
check('timestamp DST gap warning', !dstWarn.hidden && /does not exist/.test(dstWarn.text) && dstWarn.sec !== '—', JSON.stringify(dstWarn));
await page.fill('#dateInput', '2026-11-01T01:30');
await page.waitForTimeout(100);
dstWarn = await page.evaluate(() => ({ hidden: document.getElementById('dateWarning').classList.contains('hidden'), text: document.getElementById('dateWarning').textContent, sec: document.getElementById('dateSeconds').textContent }));
const expectedEdt = String(Date.UTC(2026, 10, 1, 5, 30, 0) / 1000);
check('timestamp DST overlap warning + earlier occurrence', !dstWarn.hidden && /occurs twice/.test(dstWarn.text) && dstWarn.sec === expectedEdt, `${JSON.stringify(dstWarn)} expected=${expectedEdt}`);
await page.fill('#tsInput', '-1000000000');
await page.waitForTimeout(100);
const negTs = await page.evaluate(() => ({ errHidden: document.getElementById('tsError').classList.contains('hidden'), iso: document.getElementById('tsIso').textContent }));
check('timestamp negative timestamp', negTs.errHidden && negTs.iso.startsWith('1938-'), JSON.stringify(negTs));

// ---------- Regex flags & zero-width ----------
await page.goto(server.base + '/tools/regex-tester/', { waitUntil: 'networkidle' });
await page.fill('#regexPattern', 'a*');
await page.fill('#regexText', 'bbb');
await page.waitForFunction(() => document.getElementById('statsLine').textContent.includes('match'), null, { timeout: 5000 });
const zwStats = await page.textContent('#statsLine');
const zwItems = await page.locator('#matchList .match-item').count();
check('regex zero-width guard', /4 matches/.test(zwStats) && !/timed out/i.test(await page.textContent('#regexError')), `${zwStats} items=${zwItems}`);
await page.fill('#regexPattern', '[a-z]+');
await page.fill('#regexText', 'ABC def');
await page.locator('.flag[value="i"]').check();
await page.waitForFunction(() => document.getElementById('statsLine').textContent.includes('2 matches'), null, { timeout: 5000 });
check('regex i flag', true);

// ---------- QR UTF-8 & contrast warning ----------
await page.goto(server.base + '/tools/qr-code/', { waitUntil: 'networkidle' });
await page.fill('#qrText', '你好世界');
await page.waitForSelector('#qrCanvas:not(.hidden)', { timeout: 5000 });
const cn = await page.evaluate(() => ({ bytes: document.getElementById('statBytes').textContent, errHidden: document.getElementById('qrError').classList.contains('hidden') }));
check('qr UTF-8 content', cn.errHidden && cn.bytes === '12 B', JSON.stringify(cn));
await page.evaluate(() => {
  const fg = document.getElementById('fgColor');
  const bg = document.getElementById('bgColor');
  fg.value = '#ffffff';
  bg.value = '#000000';
  fg.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(200);
const qrWarn = await page.evaluate(() => ({ hidden: document.getElementById('qrWarning').classList.contains('hidden'), text: document.getElementById('qrWarning').textContent }));
check('qr inverted colors warning', !qrWarn.hidden && /Inverted colors/.test(qrWarn.text), JSON.stringify(qrWarn));

console.log(`\nEDGE RESULT pass=${pass} fail=${fail}`);
if (failures.length) console.log('FAILURES:\n' + failures.join('\n'));
await browser.close();
await server.close();
process.exit(fail ? 1 : 0);
