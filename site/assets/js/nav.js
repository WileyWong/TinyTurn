import { SITE_NAME, SOURCE_URL } from './config.js?v=1';

const CATEGORIES = [
  { label: 'Images', href: '/#images' },
  { label: 'Encoding & Files', href: '/#encoding' },
  { label: 'Developers', href: '/#developers' },
];

function normalizePath(pathname) {
  if (pathname === '/index.html') return '/';
  return pathname;
}

export function renderHeader() {
  const host = document.getElementById('site-header');
  if (!host) return;
  host.className = 'site-header';
  host.innerHTML = `
    <div class="container header-inner">
      <a class="brand" href="/">
        <span class="brand-mark" aria-hidden="true">T</span>
        <span>${SITE_NAME}</span>
      </a>
      <nav class="site-nav" aria-label="Main navigation">
        <details class="nav-dropdown">
          <summary>Categories</summary>
          <ul class="nav-menu">
            ${CATEGORIES.map((c) => `<li><a href="${c.href}">${c.label}</a></li>`).join('')}
          </ul>
        </details>
        <a href="/about.html">About</a>
        <a href="/privacy.html">Privacy</a>
        <span class="lang-pill" title="English only for now" aria-label="Language: English">EN</span>
      </nav>
    </div>`;

  const current = normalizePath(location.pathname);
  host.querySelectorAll('.site-nav a[href^="/"]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href === normalizePath(href) && normalizePath(href) === current) {
      a.setAttribute('aria-current', 'page');
    }
  });

  const dropdown = host.querySelector('.nav-dropdown');
  document.addEventListener('click', (e) => {
    if (dropdown && dropdown.open && !dropdown.contains(e.target)) dropdown.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dropdown && dropdown.open) {
      dropdown.open = false;
      dropdown.querySelector('summary')?.focus();
    }
  });
}

export function renderFooter() {
  const host = document.getElementById('site-footer');
  if (!host) return;
  host.className = 'site-footer';
  const sourceLink = SOURCE_URL
    ? `<a href="${SOURCE_URL}" rel="noopener">Source code (GPLv2)</a>`
    : '';
  host.innerHTML = `
    <div class="container footer-inner">
      <div>
        <strong>${SITE_NAME} Tools</strong>
        <p class="footer-note">All processing happens in your browser. Your files are never uploaded.</p>
      </div>
      <nav class="footer-links" aria-label="Footer">
        <a href="/">Home</a>
        <a href="/about.html">About</a>
        <a href="/privacy.html">Privacy</a>
        <a href="/terms.html">Terms</a>
        <a href="/contact.html">Contact</a>
        ${sourceLink}
      </nav>
    </div>`;
}
