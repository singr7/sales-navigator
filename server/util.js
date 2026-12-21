const crypto = require('crypto');

// ---------- dates (server-local time; set TZ in .env to your timezone) ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const weekStart = (s = ymd()) => {
  const d = parseYmd(s);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return ymd(d);
};
const monthStart = (s = ymd()) => String(s).slice(0, 7) + '-01';
const nextMonthStart = (s = ymd()) => {
  const d = parseYmd(monthStart(s));
  d.setMonth(d.getMonth() + 1);
  return ymd(d);
};
const nowIso = () => new Date().toISOString();
const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000);
// local date of an ISO timestamp
const localDateOf = (iso) => (iso ? ymd(new Date(iso)) : null);

// ---------- passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  try {
    const [, saltHex, hashHex] = String(stored).split('$');
    const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
  } catch {
    return false;
  }
}

const token = (n = 32) => crypto.randomBytes(n).toString('base64url');

const splitEmails = (s) =>
  String(s || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));

function csv(rows, cols) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const keys = cols || (rows[0] ? Object.keys(rows[0]) : []);
  return [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\r\n');
}

module.exports = {
  ymd, parseYmd, addDays, weekStart, monthStart, nextMonthStart, nowIso, daysBetween, localDateOf,
  hashPassword, verifyPassword, token, splitEmails, csv,
};
