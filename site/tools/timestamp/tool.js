import { copyText } from '/assets/js/clipboard.js?v=1';
import { showToast } from '/assets/js/toast.js?v=1';

const $ = (id) => document.getElementById(id);

const FALLBACK_ZONES = [
  'UTC', 'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver',
  'America/Chicago', 'America/New_York', 'America/Toronto', 'America/Sao_Paulo', 'Europe/London',
  'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Moscow', 'Africa/Cairo',
  'Africa/Lagos', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Dhaka', 'Asia/Bangkok',
  'Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Seoul',
  'Australia/Perth', 'Australia/Sydney', 'Pacific/Auckland',
];

const els = {
  currentSec: $('currentSec'),
  currentMs: $('currentMs'),
  copyCurrentSecBtn: $('copyCurrentSecBtn'),
  copyCurrentMsBtn: $('copyCurrentMsBtn'),
  localZoneInfo: $('localZoneInfo'),
  tzSelect: $('tzSelect'),
  tsInput: $('tsInput'),
  tsNowBtn: $('tsNowBtn'),
  tsError: $('tsError'),
  tsLocal: $('tsLocal'),
  tsUtc: $('tsUtc'),
  tsIso: $('tsIso'),
  tsRfc: $('tsRfc'),
  tsWeekday: $('tsWeekday'),
  tsOffset: $('tsOffset'),
  tsDetected: $('tsDetected'),
  dateInput: $('dateInput'),
  dateNowBtn: $('dateNowBtn'),
  dateError: $('dateError'),
  dateWarning: $('dateWarning'),
  dateSeconds: $('dateSeconds'),
  dateMillis: $('dateMillis'),
  dateUtc: $('dateUtc'),
  dateIso: $('dateIso'),
  dateRfc: $('dateRfc'),
  dateWeekday: $('dateWeekday'),
  resetBtn: $('resetBtn'),
};

const browserZone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
})();

const formatterCache = new Map();

function getFormatter(tz) {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'long',
      hourCycle: 'h23',
    });
    formatterCache.set(tz, f);
  }
  return f;
}

function utcFromParts(y, mo, d, h, mi, s) {
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (y >= 0 && y < 100) dt.setUTCFullYear(y);
  return dt.getTime();
}

function getZoneParts(date, tz) {
  const parts = getFormatter(tz).formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    y: Number(map.year),
    mo: Number(map.month),
    d: Number(map.day),
    h: Number(map.hour),
    mi: Number(map.minute),
    s: Number(map.second),
    weekday: map.weekday || '',
  };
}

function getOffsetMs(date, tz) {
  const p = getZoneParts(date, tz);
  const asUtc = utcFromParts(p.y, p.mo, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function formatOffset(offsetMs) {
  const sign = offsetMs < 0 ? '-' : '+';
  const totalMin = Math.round(Math.abs(offsetMs) / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `UTC${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const pad2 = (n) => String(n).padStart(2, '0');

function formatWall(p) {
  return `${String(p.y).padStart(4, '0')}-${pad2(p.mo)}-${pad2(p.d)} ${pad2(p.h)}:${pad2(p.mi)}:${pad2(p.s)}`;
}

function effectiveZone() {
  return els.tzSelect.value || browserZone;
}

function zoneLabel(tz) {
  return els.tzSelect.value ? tz : `Local (${tz})`;
}

function setRow(id, text) {
  $(id).textContent = text || '—';
}

function showError(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}
function clearError(el) {
  el.textContent = '';
  el.classList.add('hidden');
}

function clearTsRows() {
  for (const id of ['tsLocal', 'tsUtc', 'tsIso', 'tsRfc', 'tsWeekday', 'tsOffset']) setRow(id, '—');
}

function clearDateRows() {
  for (const id of ['dateSeconds', 'dateMillis', 'dateUtc', 'dateIso', 'dateRfc', 'dateWeekday']) setRow(id, '—');
}

function renderTimestamp() {
  clearError(els.tsError);
  els.tsDetected.textContent = '';
  const raw = els.tsInput.value.trim();
  if (!raw) {
    clearTsRows();
    return;
  }
  if (!/^-?\d+$/.test(raw)) {
    clearTsRows();
    showError(els.tsError, 'Enter a numeric Unix timestamp: 10 digits for seconds or 13 digits for milliseconds.');
    return;
  }
  const digits = raw.replace(/^-/, '');
  let ms;
  if (/^\d{10}$/.test(digits)) {
    ms = Number(raw) * 1000;
    els.tsDetected.textContent = 'Detected a 10-digit timestamp → interpreted as seconds.';
  } else if (/^\d{13}$/.test(digits)) {
    ms = Number(raw);
    els.tsDetected.textContent = 'Detected a 13-digit timestamp → interpreted as milliseconds.';
  } else {
    clearTsRows();
    showError(els.tsError, `Unsupported timestamp length (${digits.length} digits). Enter exactly 10 digits for seconds or 13 digits for milliseconds.`);
    return;
  }
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) {
    clearTsRows();
    showError(els.tsError, 'This timestamp is outside the supported date range.');
    return;
  }
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    clearTsRows();
    showError(els.tsError, 'This timestamp cannot be represented as a date.');
    return;
  }
  const tz = effectiveZone();
  const parts = getZoneParts(date, tz);
  setRow('tsLocal', `${formatWall(parts)} ${zoneLabel(tz)}`);
  setRow('tsUtc', `${formatWall(getZoneParts(date, 'UTC'))} UTC`);
  setRow('tsIso', date.toISOString());
  setRow('tsRfc', date.toUTCString());
  setRow('tsWeekday', parts.weekday);
  setRow('tsOffset', formatOffset(getOffsetMs(date, tz)));
}

function wallToUtc(y, mo, d, h, mi, s, tz) {
  const wallMs = utcFromParts(y, mo, d, h, mi, s);
  const off1 = getOffsetMs(new Date(wallMs), tz);
  let candidate = wallMs - off1;
  const off2 = getOffsetMs(new Date(candidate), tz);
  if (off2 !== off1) candidate = wallMs - off2;
  const matches = (ms) => {
    const p = getZoneParts(new Date(ms), tz);
    return p.y === y && p.mo === mo && p.d === d && p.h === h && p.mi === mi && p.s === s;
  };
  let warning = '';
  if (!matches(candidate)) {
    warning = 'This local time does not exist in the selected time zone because of a daylight-saving transition; it was adjusted to the nearest valid time.';
  } else {
    let alt = null;
    if (matches(candidate - 3600000)) alt = candidate - 3600000;
    else if (matches(candidate + 3600000)) alt = candidate + 3600000;
    if (alt !== null) {
      warning = 'This local time occurs twice because of a daylight-saving change; the earlier occurrence is used.';
      candidate = Math.min(candidate, alt);
    }
  }
  return { ms: candidate, warning };
}

function parseDateInput(raw) {
  const val = String(raw || '').trim();
  if (!val) return null;
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(val);
  if (!m) return { error: 'format' };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = m[4] !== undefined ? Number(m[4]) : 0;
  const mi = m[5] !== undefined ? Number(m[5]) : 0;
  const s = m[6] !== undefined ? Number(m[6]) : 0;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) {
    return { error: 'range' };
  }
  const check = new Date(utcFromParts(y, mo, d, 0, 0, 0));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return { error: 'calendar' };
  }
  return { y, mo, d, h, mi, s };
}

function renderDate(showErrors = true) {
  els.dateWarning.classList.add('hidden');
  els.dateWarning.textContent = '';
  const raw = els.dateInput.value;
  if (!raw.trim()) {
    clearDateRows();
    clearError(els.dateError);
    return;
  }
  const parsed = parseDateInput(raw);
  if (!parsed || parsed.error) {
    clearDateRows();
    const type = parsed ? parsed.error : 'format';
    if (showErrors) {
      if (type === 'calendar') showError(els.dateError, 'This calendar date does not exist. Check the month and day.');
      else if (type === 'range') showError(els.dateError, 'Enter a valid date and time: month 1–12, day 1–31, hour 0–23, minute and second 0–59.');
      else showError(els.dateError, 'Enter the date as YYYY-MM-DD HH:mm:ss (for example 2026-12-18 10:30:00). Seconds are optional.');
    } else {
      clearError(els.dateError);
    }
    return;
  }
  clearError(els.dateError);
  const { y, mo, d, h, mi, s } = parsed;
  const tz = effectiveZone();
  const res = wallToUtc(y, mo, d, h, mi, s, tz);
  const ms = res.ms;
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) {
    clearDateRows();
    showError(els.dateError, 'This date is outside the supported timestamp range.');
    return;
  }
  const date = new Date(ms);
  setRow('dateSeconds', String(ms / 1000));
  setRow('dateMillis', String(ms));
  setRow('dateUtc', `${formatWall(getZoneParts(date, 'UTC'))} UTC`);
  setRow('dateIso', date.toISOString());
  setRow('dateRfc', date.toUTCString());
  setRow('dateWeekday', getZoneParts(date, tz).weekday);
  if (res.warning) {
    els.dateWarning.textContent = res.warning;
    els.dateWarning.classList.remove('hidden');
  }
}

function updateNow() {
  const now = Date.now();
  els.currentSec.textContent = String(Math.floor(now / 1000));
  els.currentMs.textContent = String(now);
}

function populateZones() {
  const now = new Date();
  const localOffset = formatOffset(getOffsetMs(now, browserZone));
  els.tzSelect.textContent = '';
  const localOpt = document.createElement('option');
  localOpt.value = '';
  localOpt.textContent = `Local — ${browserZone} (${localOffset})`;
  els.tzSelect.appendChild(localOpt);

  let zones = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  if (!Array.isArray(zones) || !zones.length) zones = FALLBACK_ZONES.slice();
  if (!zones.includes(browserZone) && browserZone !== 'UTC') zones = [browserZone, ...zones];
  for (const z of zones) {
    const opt = document.createElement('option');
    opt.value = z;
    opt.textContent = z;
    els.tzSelect.appendChild(opt);
  }
  els.localZoneInfo.textContent = `Your browser's time zone: ${browserZone} (${localOffset}).`;
}

function setDateTimeNow() {
  const tz = effectiveZone();
  const p = getZoneParts(new Date(), tz);
  els.dateInput.value = `${String(p.y).padStart(4, '0')}-${pad2(p.mo)}-${pad2(p.d)} ${pad2(p.h)}:${pad2(p.mi)}:${pad2(p.s)}`;
  renderDate();
}

els.tsInput.addEventListener('input', renderTimestamp);
els.dateInput.addEventListener('input', () => renderDate(false));
els.dateInput.addEventListener('change', () => renderDate(true));
els.dateInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    renderDate(true);
  }
});
els.tzSelect.addEventListener('change', () => {
  renderTimestamp();
  renderDate();
});
els.tsNowBtn.addEventListener('click', () => {
  els.tsInput.value = String(Math.floor(Date.now() / 1000));
  renderTimestamp();
});
els.dateNowBtn.addEventListener('click', setDateTimeNow);

document.querySelectorAll('.copy-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const target = $(btn.dataset.target);
    const text = target ? target.textContent.trim() : '';
    if (!text || text === '—') {
      showToast('Nothing to copy yet.', 'info', 1800);
      return;
    }
    const res = await copyText(text);
    if (res.ok) showToast('Copied to clipboard.', 'success');
    else showToast('Could not access the clipboard.', 'error');
  });
});

els.copyCurrentSecBtn.addEventListener('click', async () => {
  const res = await copyText(els.currentSec.textContent);
  if (res.ok) showToast('Current timestamp (seconds) copied.', 'success');
  else showToast('Could not access the clipboard.', 'error');
});
els.copyCurrentMsBtn.addEventListener('click', async () => {
  const res = await copyText(els.currentMs.textContent);
  if (res.ok) showToast('Current timestamp (milliseconds) copied.', 'success');
  else showToast('Could not access the clipboard.', 'error');
});

els.resetBtn.addEventListener('click', () => {
  els.tzSelect.value = '';
  els.tsInput.value = String(Math.floor(Date.now() / 1000));
  els.dateInput.value = '';
  renderTimestamp();
  renderDate(false);
  clearError(els.tsError);
  clearError(els.dateError);
  els.dateWarning.classList.add('hidden');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateNow();
});

populateZones();
updateNow();
setInterval(() => {
  if (!document.hidden) updateNow();
}, 250);
els.tsInput.value = String(Math.floor(Date.now() / 1000));
renderTimestamp();
renderDate();
