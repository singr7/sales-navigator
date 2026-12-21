// Core utilities: API, state, formatting, icons, toasts, sheets, forms.
export const state = { meta: null, owner: '', leadsCache: null };

// ------------------------------------------------------------------ API
export async function api(path, { method = 'GET', body, raw } = {}) {
  const opts = { method, headers: { 'X-Requested-With': 'rsg' }, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let url = '/api' + path;
  if (method === 'GET' && state.owner && !/[?&]owner=/.test(url) && !path.startsWith('/auth') && !path.startsWith('/meta')) {
    url += (url.includes('?') ? '&' : '?') + 'owner=' + state.owner;
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error("You're offline — changes will need a connection.");
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/auth')) {
    location.hash = '#/login';
    throw new Error(data.error || 'Please sign in');
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
export const qs = (o) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? '?' + p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&') : '';
};

// ------------------------------------------------------------------ formatting
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const weekStart = (s = ymd()) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
};
const locale = () => state.meta?.settings?.locale || 'en-IN';
const currency = () => state.meta?.settings?.currency || 'INR';
export function money(v, { compact = true } = {}) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  try {
    if (compact && Math.abs(n) >= 100000) {
      return new Intl.NumberFormat(locale(), { style: 'currency', currency: currency(), notation: 'compact', maximumFractionDigits: 1 }).format(n);
    }
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: currency(), maximumFractionDigits: n % 1 && Math.abs(n) < 100 ? 2 : 0 }).format(n);
  } catch {
    return n.toLocaleString();
  }
}
export const currencySymbol = () => {
  try {
    return new Intl.NumberFormat(locale(), { style: 'currency', currency: currency() }).formatToParts(0).find((p) => p.type === 'currency').value;
  } catch {
    return '';
  }
};
export const pct = (v) => (v === null || v === undefined || !isFinite(v) ? '—' : `${Math.round(v * 100)}%`);
export function fdate(s, opts = {}) {
  if (!s) return '—';
  const d = s.length <= 10 ? parseYmd(s) : new Date(s);
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}), ...opts });
}
export function ftime(s) {
  if (!s) return '';
  if (/^\d{2}:\d{2}/.test(s)) return s.slice(0, 5);
  return new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}
export function relDay(s) {
  if (!s) return '—';
  const diff = Math.round((parseYmd(s.slice(0, 10)) - parseYmd(ymd())) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return parseYmd(s).toLocaleDateString(locale(), { weekday: 'long' });
  if (diff < -1 && diff > -7) return `${-diff} days ago`;
  return fdate(s);
}
export function ago(iso) {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fdate(iso);
}
export const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const STAGE_LABEL = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', demo: 'Demo', proposal: 'Proposal', won: 'Won', lost: 'Lost' };
export const stageBadge = (s) => `<span class="badge st-${esc(s)}">${esc(STAGE_LABEL[s] || s)}</span>`;
export const isAdmin = () => state.meta?.user?.role === 'admin';
export const settings = () => state.meta?.settings || {};

// ------------------------------------------------------------------ icons (stroke, 24px grid)
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/>',
  bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
  send: '<path d="M21 3 10.5 13.5"/><path d="M21 3 14.5 21l-4-7.5L3 9.5Z"/>',
  handshake: '<path d="m11 17 2 2a1.4 1.4 0 0 0 2-2"/><path d="m14 14 2.5 2.5a1.4 1.4 0 0 0 2-2L15 11"/><path d="m21 3-4 4-5-1-4 4 1 1a2 2 0 0 0 3 0l2-2 5 5 2-2V7"/><path d="M3 3l4 4-1 6 4 4"/>',
  receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2Z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v3M11.5 10v8M16 12.5V18M20.5 6v12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  phone: '<path d="M5 3.5h3.5l2 5-2.5 1.5a11 11 0 0 0 6 6l1.5-2.5 5 2V19a2 2 0 0 1-2 2A17 17 0 0 1 3 5.5a2 2 0 0 1 2-2Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13.5" r="3.5"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  leaf: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19 13 11"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  board: '<rect x="3" y="3" width="5" height="18" rx="1.5"/><rect x="10" y="3" width="5" height="12" rx="1.5"/><rect x="17" y="3" width="4" height="8" rx="1.5"/>',
  map: '<path d="M9 4 3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5Z"/><path d="M9 4v13.5M15 6.5V20"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  flame: '<path d="M12 21c4 0 7-2.8 7-7 0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8 0 4.2 3 7 7 7Z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  play: '<path d="M7 4.5v15l12-7.5Z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
  whatsapp: '<path d="M4 20l1.3-3.9A8 8 0 1 1 8 19Z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1c-1-.4-1.6-1-2-2l1-1-1-2Z"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 10.5V16M8 7.5v.01M12 16v-3.2a2.3 2.3 0 0 1 4.5 0V16M12 10.5V16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.5 5.6 3.5 9s-1 6.4-3.5 9c-2.5-2.6-3.5-5.6-3.5-9s1-6.4 3.5-9Z"/>',
  sparkle: '<path d="M12 3c.6 4.4 2.6 6.4 7 7-4.4.6-6.4 2.6-7 7-.6-4.4-2.6-6.4-7-7 4.4-.6 6.4-2.6 7-7Z"/>',
};
export const icon = (name, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.spark}</svg>`;
let bmN = 0;
export const brandMark = (size) => { const id = `bm${++bmN}`; return `<svg class="brand-mark" ${size ? `style="width:${size}px;height:${size}px"` : ''} viewBox="0 0 40 40" aria-hidden="false" role="img" aria-label="Panacea Bioedge Sales Navigator"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5b456"/><stop offset="1" stop-color="#e0742f"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="url(#${id})"/><path d="M13 29V11h8a5.5 5.5 0 0 1 0 11h-8" fill="none" stroke="#1a1438" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="30.5" cy="10" r="2.4" fill="#1a1438"/></svg>`; };
export const BRAND_MARK = brandMark();

// ------------------------------------------------------------------ toasts
export function toast(msg, kind = '', { action, onAction, ms = 3200 } = {}) {
  let wrap = document.querySelector('.toasts');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toasts';
    wrap.setAttribute('role', 'status');
    document.body.append(wrap);
  }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.innerHTML = `${kind === 'good' ? icon('check') : ''}<span>${esc(msg)}</span>${action ? `<button>${esc(action)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { onAction?.(); t.remove(); };
  wrap.append(t);
  setTimeout(() => t.remove(), action ? 6000 : ms);
}
export const ok = (m) => toast(m, 'good');
export const fail = (e) => toast(e?.message || String(e), 'bad', { ms: 5000 });

// ------------------------------------------------------------------ sheets (modal on desktop, bottom sheet on mobile)
const openSheets = [];
export function sheet({ title, body = '', footer = '', wide = false, onClose } = {}) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const el = document.createElement('div');
  el.className = `sheet${wide ? ' wide' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="grabber"></div><div class="sheet-h"><h2>${esc(title)}</h2><button class="btn subtle icon x" data-close aria-label="Close">${icon('x')}</button></div><div class="sheet-b">${body}</div>${footer ? `<div class="sheet-f">${footer}</div>` : ''}`;
  document.body.append(scrim, el);
  requestAnimationFrame(() => { scrim.classList.add('in'); el.classList.add('in'); });
  const prevFocus = document.activeElement;
  const close = () => {
    if (el._closed) return;
    el._closed = true;
    scrim.classList.remove('in');
    el.classList.remove('in');
    setTimeout(() => { scrim.remove(); el.remove(); }, 220);
    openSheets.splice(openSheets.indexOf(api_), 1);
    onClose?.();
    prevFocus?.focus?.();
  };
  const api_ = { el, close, body: el.querySelector('.sheet-b'), foot: el.querySelector('.sheet-f') };
  openSheets.push(api_);
  scrim.onclick = close;
  el.addEventListener('click', (e) => e.target.closest('[data-close]') && close());
  // swipe-down to close on mobile
  let y0 = null;
  el.querySelector('.grabber').addEventListener('touchstart', (e) => (y0 = e.touches[0].clientY), { passive: true });
  el.querySelector('.sheet-h').addEventListener('touchstart', (e) => (y0 = e.touches[0].clientY), { passive: true });
  el.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) close(); y0 = null; });
  setTimeout(() => el.querySelector('[autofocus], .sheet-b input:not([type=hidden]), .sheet-b textarea')?.focus({ preventScroll: true }), 60);
  return api_;
}
export const closeTopSheet = () => { const s = openSheets[openSheets.length - 1]; if (s) { s.close(); return true; } return false; };

export function confirmBox(message, { ok: okLabel = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet({
      title: 'Please confirm',
      body: `<p style="margin:4px 0 8px">${esc(message)}</p>`,
      footer: `<button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger' : ''}" data-yes>${esc(okLabel)}</button>`,
      onClose: () => !done && resolve(false),
    });
    s.el.querySelector('[data-yes]').onclick = () => { done = true; resolve(true); s.close(); };
  });
}

export function menu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.filter(Boolean).map((it, i) => `<button data-i="${i}">${icon(it.icon || 'chevron')}${esc(it.label)}</button>`).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  const list = items.filter(Boolean);
  m.onclick = (e) => { const b = e.target.closest('button'); if (b) { m.remove(); list[b.dataset.i].run(); } };
  setTimeout(() => document.addEventListener('click', function h(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', h); } }), 0);
}

// ------------------------------------------------------------------ leads cache (for pickers)
export async function leadsList(force) {
  if (!state.leadsCache || force) state.leadsCache = await api('/leads?limit=1000');
  return state.leadsCache;
}
export const invalidateLeads = () => (state.leadsCache = null);

// ------------------------------------------------------------------ forms
// field: { name, label, type, options:[[value,label]], required, placeholder, full, hint, attrs, dictate, quick }
let fid = 0;
export function fieldHtml(f, v) {
  const id = `f${++fid}`;
  const val = v ?? f.value ?? '';
  const req = f.required ? '<span class="req">*</span>' : '';
  const lab = f.label ? `<label for="${id}">${esc(f.label)} ${req}</label>` : '';
  const hint = f.hint ? `<div class="hint">${f.hint}</div>` : '';
  const cls = `field${f.full ? ' full' : ''}`;
  const common = `id="${id}" name="${f.name}" ${f.required ? 'required' : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.attrs || ''}`;
  switch (f.type) {
    case 'textarea':
      return `<div class="${cls}">${lab}<div class="input-wrap"><textarea class="input" ${common} rows="${f.rows || 3}">${esc(val)}</textarea>${f.dictate ? micBtn() : ''}</div>${hint}</div>`;
    case 'select':
      return `<div class="${cls}">${lab}<select class="input" ${common}>${f.blank !== false ? `<option value="">${esc(f.blank || '—')}</option>` : ''}${f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint}</div>`;
    case 'chips':
      return `<div class="${cls}" data-chips="${f.name}">${lab}<div class="chips" role="radiogroup">${f.options.map(([k, l, c]) => `<button type="button" class="chip ${c || ''} ${String(k) === String(val) ? 'on' : ''}" data-v="${esc(k)}" role="radio" aria-checked="${String(k) === String(val)}">${l}</button>`).join('')}</div><input type="hidden" name="${f.name}" value="${esc(val)}">${hint}</div>`;
    case 'toggle':
      return `<div class="${cls}"><label class="toggle"><input type="checkbox" name="${f.name}" ${val && val !== '0' ? 'checked' : ''} ${f.attrs || ''}><span class="knob"></span>${esc(f.label)}</label>${hint}</div>`;
    case 'lead':
      return `<div class="${cls}">${lab}<input class="input" ${common} list="dl-leads" autocomplete="off" value="${esc(val)}" data-lead-input>${hint || '<div class="hint">Pick an existing lead or type a new company name.</div>'}</div>`;
    case 'date':
      return `<div class="${cls}">${lab}<input class="input" type="date" ${common} value="${esc(val)}">${f.quick ? `<div class="chips" style="margin-top:2px">${quickDates(f.name)}</div>` : ''}${hint}</div>`;
    case 'file':
      return `<div class="${cls}" data-file="${f.name}">${lab}<label class="drop-zone"><input type="file" accept="${f.accept || 'image/*,application/pdf'}" ${f.capture ? 'capture="environment"' : ''} hidden><span class="dz-prev">${val ? fileThumb(val) : icon('camera')}</span><span class="dz-txt">${val ? 'Receipt attached — tap to replace' : esc(f.placeholder || 'Snap or attach receipt')}</span></label><input type="hidden" name="${f.name}" value="${esc(val)}">${hint}</div>`;
    case 'audio':
      return `<div class="${cls}" data-audio="${f.name}">${lab}<div class="row"><button type="button" class="btn ghost sm" data-rec>${icon('mic')} Record voice note</button><span class="rec-state faint"></span></div><input type="hidden" name="${f.name}" value="${esc(val)}">${val ? `<audio controls src="/api/files/${esc(val)}" style="width:100%;margin-top:6px"></audio>` : ''}${hint}</div>`;
    case 'html':
      return `<div class="${cls}">${f.html}</div>`;
    default:
      return `<div class="${cls}">${lab}<input class="input" type="${f.type || 'text'}" ${common} value="${esc(val)}" ${f.type === 'number' ? 'inputmode="decimal" step="any"' : ''}>${hint}</div>`;
  }
}
const micBtn = () => (SpeechRec ? `<button type="button" class="btn ghost icon sm mic" data-dictate title="Dictate">${icon('mic')}</button>` : '');
function quickDates(name) {
  const t = ymd();
  const nextMon = addDays(weekStart(t), 7);
  return [['Tomorrow', addDays(t, 1)], ['+3 days', addDays(t, 3)], ['Next Mon', nextMon], ['+2 weeks', addDays(t, 14)]]
    .map(([l, d]) => `<button type="button" class="chip sm" data-setdate="${name}" data-d="${d}">${l}</button>`).join('');
}
export const fileThumb = (f) => (/\.(jpg|png|webp)$/i.test(f) ? `<img src="/api/files/${esc(f)}" alt="">` : icon('file'));

const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

export function bindFormBehaviors(root) {
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-chips] .chip');
    if (chip) {
      const wrap = chip.closest('[data-chips]');
      const hidden = wrap.querySelector('input[type=hidden]');
      const on = !chip.classList.contains('on');
      wrap.querySelectorAll('.chip').forEach((c) => { c.classList.remove('on'); c.setAttribute('aria-checked', 'false'); });
      if (on) { chip.classList.add('on'); chip.setAttribute('aria-checked', 'true'); }
      hidden.value = on ? chip.dataset.v : '';
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const sd = e.target.closest('[data-setdate]');
    if (sd) {
      const inp = root.querySelector(`[name="${sd.dataset.setdate}"]`);
      inp.value = sd.dataset.d;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      sd.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === sd));
      return;
    }
    const dict = e.target.closest('[data-dictate]');
    if (dict) return dictate(dict, dict.parentElement.querySelector('textarea, input'));
    const rec = e.target.closest('[data-rec]');
    if (rec) return recordAudio(rec.closest('[data-audio]'));
  });
  root.querySelectorAll('[data-file] input[type=file]').forEach((inp) => {
    inp.addEventListener('change', async () => {
      const f = inp.files[0];
      if (!f) return;
      const wrap = inp.closest('[data-file]');
      wrap.querySelector('.dz-txt').textContent = 'Uploading…';
      try {
        const dataUrl = f.type.startsWith('image/') ? await compressImage(f) : await readAsDataUrl(f);
        const r = await api('/uploads', { method: 'POST', body: { dataUrl } });
        wrap.querySelector('input[type=hidden]').value = r.file;
        wrap.querySelector('.dz-prev').innerHTML = fileThumb(r.file);
        wrap.querySelector('.dz-txt').textContent = 'Receipt attached — tap to replace';
      } catch (err) {
        wrap.querySelector('.dz-txt').textContent = 'Upload failed — try again';
        fail(err);
      }
    });
  });
}

export function readAsDataUrl(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
}
export async function compressImage(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } catch {
    return readAsDataUrl(file); // e.g. HEIC the browser can't decode
  } finally {
    URL.revokeObjectURL(url);
  }
}

let activeRec = null;
function dictate(btn, target) {
  if (!SpeechRec) return toast('Dictation is not supported in this browser');
  if (activeRec) { activeRec.stop(); return; }
  const r = new SpeechRec();
  r.lang = navigator.language || 'en-IN';
  r.interimResults = true;
  r.continuous = true;
  const base = target.value ? target.value.trimEnd() + ' ' : '';
  let finalText = '';
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    target.value = base + finalText + interim;
  };
  r.onend = () => { btn.classList.remove('on'); activeRec = null; target.dispatchEvent(new Event('input', { bubbles: true })); };
  r.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Dictation stopped: ' + e.error); };
  btn.classList.add('on');
  activeRec = r;
  r.start();
}

async function recordAudio(wrap) {
  const btn = wrap.querySelector('[data-rec]');
  const st = wrap.querySelector('.rec-state');
  if (wrap._rec) { wrap._rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Voice recording is not supported here');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return toast('Microphone permission was denied');
  }
  const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
  const chunks = [];
  const t0 = Date.now();
  const tick = setInterval(() => (st.innerHTML = `<span class="rec"><span class="red"></span>${Math.floor((Date.now() - t0) / 1000)}s — tap to stop</span>`), 300);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = async () => {
    clearInterval(tick);
    stream.getTracks().forEach((t) => t.stop());
    wrap._rec = null;
    btn.innerHTML = `${icon('mic')} Re-record`;
    st.textContent = 'Saving…';
    try {
      const blob = new Blob(chunks, { type: (rec.mimeType || 'audio/webm').split(';')[0] });
      const r = await api('/uploads', { method: 'POST', body: { dataUrl: await readAsDataUrl(blob) } });
      wrap.querySelector('input[type=hidden]').value = r.file;
      wrap.querySelector('audio')?.remove();
      wrap.insertAdjacentHTML('beforeend', `<audio controls src="/api/files/${r.file}" style="width:100%;margin-top:6px"></audio>`);
      st.textContent = 'Voice note attached';
    } catch (e) {
      st.textContent = 'Could not save';
      fail(e);
    }
  };
  wrap._rec = rec;
  btn.innerHTML = `${icon('stop')} Stop`;
  rec.start();
}

export function readForm(form) {
  const out = {};
  for (const el of form.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else out[el.name] = el.value.trim();
  }
  return out;
}

// Resolve a "lead" text input into {lead_id} or {company}
export async function resolveLead(text) {
  const t = String(text || '').trim();
  if (!t) return {};
  const leads = await leadsList();
  const hit = leads.find((l) => l.company.toLowerCase() === t.toLowerCase());
  return hit ? { lead_id: hit.id, company: hit.company } : { company: t };
}
export async function ensureLeadDatalist() {
  let dl = document.getElementById('dl-leads');
  if (!dl) {
    dl = document.createElement('datalist');
    dl.id = 'dl-leads';
    document.body.append(dl);
  }
  const leads = await leadsList().catch(() => []);
  dl.innerHTML = leads.map((l) => `<option value="${esc(l.company)}">${esc([l.contact_name, l.city, STAGE_LABEL[l.stage]].filter(Boolean).join(' · '))}</option>`).join('');
}

// Generic form sheet
export async function formSheet({ title, fields, values = {}, submit = 'Save', onSubmit, extra = '', onDelete, wide, intro = '' }) {
  if (fields.some((f) => f.type === 'lead')) await ensureLeadDatalist();
  const body = `${intro}<form class="form-grid" novalidate>${fields.map((f) => fieldHtml(f, values[f.name])).join('')}</form>`;
  const footer = `<div class="left">${onDelete ? `<button class="btn danger sm" data-del>${icon('trash')} Delete</button>` : ''}${extra}</div><button class="btn ghost" data-close>Cancel</button><button class="btn" data-submit>${esc(submit)}</button>`;
  const s = sheet({ title, body, footer, wide });
  const form = s.el.querySelector('form');
  bindFormBehaviors(s.el);
  const go = async () => {
    const btn = s.el.querySelector('[data-submit]');
    const v = readForm(form);
    for (const f of fields) {
      if (f.required && (v[f.name] === '' || v[f.name] === undefined)) {
        const el = form.querySelector(`[name="${f.name}"]`);
        toast(`${f.label || f.name} is required`, 'bad');
        (el?.type === 'hidden' ? el.closest('.field')?.querySelector('.chip') : el)?.focus();
        return;
      }
    }
    btn.classList.add('loading');
    try {
      const r = await onSubmit(v, s);
      if (r !== false) s.close();
    } catch (e) {
      fail(e);
    } finally {
      btn.classList.remove('loading');
    }
  };
  s.el.querySelector('[data-submit]').onclick = go;
  form.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); });
  if (onDelete) s.el.querySelector('[data-del]').onclick = async () => {
    if (await confirmBox('Delete this permanently?', { ok: 'Delete', danger: true })) {
      try { await onDelete(); s.close(); } catch (e) { fail(e); }
    }
  };
  return s;
}

// ------------------------------------------------------------------ geolocation
export function getLocation(timeout = 12000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: 'Location is not available on this device' });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) }),
      (e) => resolve({ error: e.code === 1 ? 'Location permission denied' : location.protocol !== 'https:' && location.hostname !== 'localhost' ? 'Location needs HTTPS' : 'Could not get location' }),
      { enableHighAccuracy: true, timeout, maximumAge: 30000 }
    );
  });
}
export const mapLink = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

// ------------------------------------------------------------------ router
const routes = [];
export const route = (pattern, view) => routes.push({ pattern, view });
export function parseHash() {
  const h = location.hash.slice(1) || '/';
  const [path, query = ''] = h.split('?');
  const params = Object.fromEntries(new URLSearchParams(query));
  for (const r of routes) {
    const m = r.pattern.exec(path);
    if (m) return { view: r.view, params: { ...params, ...(m.groups || {}) }, path };
  }
  return { view: routes[0].view, params, path: '/' };
}
export const go = (h) => (location.hash = h);
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
