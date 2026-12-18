import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { startStaticServer, attachErrorCollector, REPO_ROOT, SITE_ROOT } from './test_helpers.mjs';

const PAGES = [
  '/', '/about.html', '/privacy.html', '/terms.html', '/contact.html', '/404.html',
  '/tools/image-to-svg/', '/tools/file-base64/', '/tools/image-compressor/', '/tools/image-color-picker/',
  '/tools/svg-optimizer/', '/tools/text-codec/', '/tools/json-formatter/', '/tools/timestamp/',
  '/tools/regex-tester/', '/tools/qr-code/',
];
const TOOL_PAGES = PAGES.filter((p) => p.startsWith('/tools/'));

const server = await startStaticServer();
const browser = await chromium.launch();

const titles = new Map();
const descs = new Map();
const h1s = new Map();
let failures = [];

function check(name, cond, detail = '') {
  if (!cond) {
    failures.push(`${name} ${detail}`);
    console.log(`FAIL ${name} ${detail}`);
  } else {
    console.log(`PASS ${name}`);
  }
}

// Desktop pass: SEO, links, JSON-LD, word counts
const ctxDesktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctxDesktop.newPage();
const errors = attachErrorCollector(page);
for (const p of PAGES) {
  errors.length = 0;
  await page.goto(server.base + p, { waitUntil: 'networkidle' });
  const info = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent);
    const links = Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'));
    const prose = Array.from(document.querySelectorAll('.prose, .tool-hero')).map((el) => el.innerText).join(' ');
    return {
      title: document.title,
      desc: q('meta[name="description"]')?.getAttribute('content') || '',
      h1: Array.from(document.querySelectorAll('h1')).map((e) => e.textContent.trim()),
      canonical: q('link[rel="canonical"]')?.getAttribute('href') || '',
      ld,
      links,
      words: prose.split(/\s+/).filter(Boolean).length,
    };
  });
  check(`${p} title exist`, !!info.title);
  check(`${p} description exist`, info.desc.length > 40, String(info.desc.length));
  check(`${p} single h1`, info.h1.length === 1, JSON.stringify(info.h1));
  if (p !== '/404.html') check(`${p} canonical`, !!info.canonical, info.canonical);
  check(`${p} no console errors`, errors.length === 0, errors.join(' | '));
  if (titles.has(info.title)) check(`${p} unique title`, false, `dup with ${titles.get(info.title)}`);
  titles.set(info.title, p);
  if (descs.has(info.desc)) check(`${p} unique description`, false, `dup with ${descs.get(info.desc)}`);
  descs.set(info.desc, p);
  if (h1s.has(info.h1[0])) check(`${p} unique h1`, false, `dup with ${h1s.get(info.h1[0])}`);
  h1s.set(info.h1[0], p);
  if (TOOL_PAGES.includes(p)) {
    check(`${p} >=300 words`, info.words >= 300, String(info.words));
    check(`${p} has JSON-LD`, info.ld.length >= 1, String(info.ld.length));
    for (const raw of info.ld) {
      try {
        JSON.parse(raw);
      } catch (e) {
        check(`${p} valid JSON-LD`, false, e.message);
      }
    }
  }
  // internal link resolution
  const badLinks = [];
  for (const href of info.links) {
    if (!href || /^(https?:|mailto:|tel:|#)/.test(href)) continue;
    const clean = href.split('#')[0].split('?')[0];
    if (!clean) continue;
    let target = path.resolve(SITE_ROOT, '.' + clean);
    if (clean.endsWith('/')) target = path.join(target, 'index.html');
    if (!fs.existsSync(target)) badLinks.push(href);
  }
  check(`${p} internal links resolve`, badLinks.length === 0, badLinks.join(', '));
}

// Mobile pass: overflow check & screenshots
const shotsDir = path.join(REPO_ROOT, 'poc', 'results', 'screens');
fs.mkdirSync(shotsDir, { recursive: true });
const ctxMobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const mpage = await ctxMobile.newPage();
for (const p of PAGES) {
  if (p === '/404.html') continue;
  await mpage.goto(server.base + p, { waitUntil: 'networkidle' });
  const overflow = await mpage.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  check(`mobile no horizontal overflow ${p}`, overflow.scrollW <= overflow.innerW + 1, JSON.stringify(overflow));
}
for (const [name, p] of [['home', '/'], ['t01', '/tools/image-to-svg/'], ['t02', '/tools/file-base64/'], ['t04', '/tools/image-color-picker/'], ['t07', '/tools/json-formatter/'], ['t10', '/tools/qr-code/'], ['t05', '/tools/svg-optimizer/'], ['t03', '/tools/image-compressor/'], ['t08', '/tools/timestamp/']]) {
  await mpage.goto(server.base + p, { waitUntil: 'networkidle' });
  await mpage.screenshot({ path: path.join(shotsDir, `mobile_${name}.png`), fullPage: false });
}
await ctxDesktop.close();
await ctxMobile.close();

// Desktop screenshots
const ctxD2 = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
const dp = await ctxD2.newPage();
for (const [name, p] of [['home', '/'], ['t01', '/tools/image-to-svg/'], ['t03', '/tools/image-compressor/'], ['t04', '/tools/image-color-picker/'], ['t05', '/tools/svg-optimizer/'], ['t06', '/tools/text-codec/'], ['t07', '/tools/json-formatter/'], ['t08', '/tools/timestamp/'], ['t09', '/tools/regex-tester/'], ['t10', '/tools/qr-code/']]) {
  await dp.goto(server.base + p, { waitUntil: 'networkidle' });
  await dp.screenshot({ path: path.join(shotsDir, `desktop_${name}.png`), fullPage: true });
}
await ctxD2.close();
await browser.close();
await server.close();

console.log(`\nQUALITY FAILURES: ${failures.length}`);
if (failures.length) console.log(failures.join('\n'));
process.exit(failures.length ? 1 : 0);
