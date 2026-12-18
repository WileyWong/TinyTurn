import { CONTACT_EMAIL, SOURCE_URL } from './config.js?v=1';

const box = document.getElementById('contactBox');
if (box) {
  box.textContent = '';
  if (CONTACT_EMAIL) {
    const p = document.createElement('p');
    const label = document.createElement('strong');
    label.textContent = 'Email: ';
    const a = document.createElement('a');
    a.href = `mailto:${CONTACT_EMAIL}`;
    a.textContent = CONTACT_EMAIL;
    p.append(label, a);
    box.appendChild(p);
  }
  if (SOURCE_URL) {
    const p = document.createElement('p');
    const label = document.createElement('strong');
    label.textContent = 'Bug reports & feature requests: ';
    const a = document.createElement('a');
    a.href = SOURCE_URL;
    a.rel = 'noopener';
    a.textContent = 'open an issue in the source repository';
    p.append(label, a);
    box.appendChild(p);
  }
  if (!CONTACT_EMAIL && !SOURCE_URL) {
    const p = document.createElement('p');
    p.className = 'muted small';
    p.textContent = 'Contact information is being configured for this deployment.';
    box.appendChild(p);
  }
}
