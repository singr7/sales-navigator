import { api, state, esc, icon, brandMark, route, parseHash, go, toast, fail, sheet, menu, closeTopSheet, debounce, isAdmin, initials, ymd, invalidateLeads, STAGE_LABEL } from './core.js';
import { leadForm, planForm, logVisit, followupForm, demoForm, expenseForm, outreachForm, partnerForm, openLead, closeDrawer, drawerLeadId } from './forms.js';
import { renderAuth } from './views/auth.js';
import home from './views/home.js';
import plan from './views/plan.js';
import checkin from './views/checkin.js';
import leads from './views/leads.js';
import followups from './views/followups.js';
import demos from './views/demos.js';
import visits from './views/visits.js';
import outreach from './views/outreach.js';
import partners from './views/partners.js';
import expenses from './views/expenses.js';
import insights from './views/insights.js';
import settingsView from './views/settings.js';

route(/^\/$/, home);
route(/^\/plan$/, plan);
route(/^\/checkin$/, checkin);
route(/^\/leads$/, leads);
route(/^\/leads\/(?<id>\d+)$/, leads);
route(/^\/followups$/, followups);
route(/^\/demos$/, demos);
route(/^\/visits$/, visits);
route(/^\/outreach$/, outreach);
route(/^\/partners$/, partners);
route(/^\/expenses$/, expenses);
route(/^\/insights$/, insights);
route(/^\/settings$/, settingsView);

const NAV = [
  ['Daily', [['#/', 'home', 'Today'], ['#/plan', 'calendar', 'Week plan'], ['#/checkin', 'pin', 'Check-in'], ['#/followups', 'bell', 'Follow-ups', 'fu']]],
  ['Pipeline', [['#/leads', 'users', 'Leads'], ['#/visits', 'map', 'Visits'], ['#/demos', 'video', 'Demos', 'demo'], ['#/outreach', 'send', 'Outreach'], ['#/partners', 'handshake', 'Partners']]],
  ['Track', [['#/insights', 'chart', 'Insights'], ['#/expenses', 'receipt', 'Expenses']]],
];
const QUICK = [
  ['Plan a visit', 'calendar', () => planForm()],
  ['Log a visit', 'pin', () => logVisit()],
  ['New lead', 'users', () => leadForm()],
  ['Follow-up', 'bell', () => followupForm()],
  ['Schedule demo', 'video', () => demoForm()],
  ['Log outreach', 'send', () => outreachForm()],
  ['Add expense', 'receipt', () => expenseForm()],
  ['New partner', 'handshake', () => partnerForm()],
];

const app = document.getElementById('app');
let current = null; // { view, params, path }
let es = null;

// ------------------------------------------------------------------ theme
function applyTheme() {
  const t = localStorage.getItem('rsg-theme') || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0c0f22' : '#f4f5f8');
}
applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
window.addEventListener('rsg:theme', applyTheme);

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    const st = await api('/auth/state');
    if (!st.user) {
      stopStream();
      return renderAuth(app, { needsSetup: st.needsSetup, onDone: () => { location.hash = '#/'; boot(); } });
    }
    await loadMeta();
    state.owner = isAdmin() ? localStorage.getItem('rsg-owner') || '' : '';
    if (state.owner && !state.meta.users.some((u) => String(u.id) === state.owner)) state.owner = '';
    renderShell();
    startStream();
    navigate();
  } catch (e) {
    app.innerHTML = `<div class="empty" style="padding-top:20vh"><div class="art">${icon('globe')}</div><b>Can't reach the server</b><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Retry</button></div>`;
  }
}
async function loadMeta() {
  state.meta = await api('/meta');
}

// ------------------------------------------------------------------ shell
function renderShell() {
  const me = state.meta.user;
  app.innerHTML = `
    <div class="shell">
      <aside class="side">
        <a class="brand" href="#/" style="text-decoration:none">${brandMark()}<div class="brand-name">Panacea Bioedge<small>Sales Navigator</small></div></a>
        <nav class="nav" aria-label="Main">${NAV.map(([sec, items]) => `<div class="nav-sec">${sec}</div>${items.map(([h, ic, l, badge]) => `<a href="${h}" data-nav="${h}">${icon(ic)}<span>${l}</span>${badge ? `<span class="count hidden" data-badge="${badge}"></span>` : ''}</a>`).join('')}`).join('')}
          <div class="nav-sec"></div><a href="#/settings" data-nav="#/settings">${icon('settings')}<span>Settings</span></a>
        </nav>
        <div class="side-foot"><div class="avatar">${esc(initials(me.name))}</div><div class="who"><b>${esc(me.name)}</b><span>${me.role === 'admin' ? 'Admin' : 'Sales executive'}</span></div><button data-logout title="Sign out" aria-label="Sign out">${icon('logout')}</button></div>
      </aside>
      <div class="main">
        <header class="topbar">
          <a href="#/" class="mobile-only" style="display:flex">${brandMark(30)}</a>
          <h1 data-title>Today</h1>
          <span class="live-dot off" data-live title="Live updates"></span>
          <div class="spacer"></div>
          ${isAdmin() && state.meta.users.length > 1 ? `<select class="input sm owner-select" data-owner aria-label="Whose data"><option value="">Everyone</option>${state.meta.users.map((u) => `<option value="${u.id}" ${String(u.id) === state.owner ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : ''}
          <button class="search-btn" data-search aria-label="Search">${icon('search')}<span>Search or jump to…</span><kbd>⌘K</kbd></button>
          <button class="btn" data-quick aria-label="Quick add">${icon('plus')}<span class="desktop-only">New</span></button>
        </header>
        <main class="content" id="view" tabindex="-1"></main>
      </div>
    </div>
    <nav class="tabbar" aria-label="Mobile">
      <a href="#/" data-tab="#/">${icon('home')}<span>Today</span></a>
      <a href="#/plan" data-tab="#/plan">${icon('calendar')}<span>Plan</span></a>
      <a href="#/checkin" data-tab="#/checkin" class="fab"><span class="fab-ring">${icon('pin')}</span><span>Check-in</span></a>
      <a href="#/leads" data-tab="#/leads">${icon('users')}<span>Leads</span></a>
      <a href="#" data-more>${icon('more')}<span>More</span></a>
    </nav>`;

  app.querySelector('[data-logout]').onclick = logout;
  app.querySelector('[data-search]').onclick = openPalette;
  app.querySelector('[data-quick]').onclick = (e) => menu(e.currentTarget, QUICK.map(([label, ic, run]) => ({ label, icon: ic, run })));
  app.querySelector('[data-more]').onclick = (e) => { e.preventDefault(); moreSheet(); };
  app.querySelector('[data-owner]')?.addEventListener('change', (e) => setOwner(e.target.value));
  refreshBadges();
}

function setOwner(v) {
  state.owner = v || '';
  localStorage.setItem('rsg-owner', state.owner);
  const sel = app.querySelector('[data-owner]');
  if (sel) sel.value = state.owner;
  invalidateLeads();
  rerender();
}
window.addEventListener('rsg:owner', (e) => setOwner(e.detail));

function moreSheet() {
  const all = [...NAV.flatMap(([, items]) => items), ['#/settings', 'settings', 'Settings']].filter(([h]) => !['#/', '#/plan', '#/checkin', '#/leads'].includes(h));
  const s = sheet({
    title: 'More',
    body: `<div class="grid g-3" style="grid-template-columns:repeat(3,1fr);gap:8px">${all.map(([h, ic, l]) => `<a class="card" href="${h}" style="padding:14px 8px;text-align:center;text-decoration:none;color:var(--text)"><div style="color:var(--brand);margin-bottom:4px">${icon(ic)}</div><b style="font-size:12.5px">${l}</b></a>`).join('')}</div>
      <div class="section-title">Quick add</div>
      <div class="chips">${QUICK.map(([l, ic], i) => `<button class="chip" data-q="${i}">${icon(ic).replace('<svg', '<svg width="15" height="15"')} ${l}</button>`).join('')}</div>
      <div class="divider"></div>
      <div class="row between"><span class="muted" style="font-weight:600">${esc(state.meta.user.name)}</span><button class="btn ghost sm" data-out>${icon('logout')} Sign out</button></div>`,
  });
  s.el.addEventListener('click', (e) => {
    if (e.target.closest('a[href^="#/"]')) s.close();
    const q = e.target.closest('[data-q]');
    if (q) { s.close(); setTimeout(() => QUICK[q.dataset.q][2](), 230); }
    if (e.target.closest('[data-out]')) logout();
  });
}

async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem('rsg-owner');
  stopStream();
  location.hash = '#/';
  boot();
}

// ------------------------------------------------------------------ routing
async function navigate() {
  if (!state.meta) return;
  if (location.hash === '#/login') return boot();
  const prev = current;
  current = parseHash();
  prev?.view.cleanup?.();
  closeDrawer();
  document.querySelector('.menu')?.remove();
  const sameView = prev && prev.view === current.view;
  const hashPath = '#' + current.path;
  app.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === hashPath));
  app.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === hashPath));
  app.querySelector('[data-title]').textContent = current.view.title;
  document.title = `${current.view.title} · Panacea Bioedge Sales Navigator`;
  const root = document.getElementById('view');
  if (!sameView) {
    root.onclick = null;
    root.innerHTML = `<div class="grid g-4">${'<div class="skeleton" style="height:110px"></div>'.repeat(4)}</div><div class="skeleton" style="height:320px;margin-top:18px"></div>`;
    window.scrollTo(0, 0);
  }
  await renderView();
  if (current.params.id && current.view === leads) openLead(Number(current.params.id));
}

let renderSeq = 0;
// Each render builds a fresh root off-screen and swaps it in: no flicker on live
// refreshes, and listeners attached by the previous render are dropped with it.
async function renderView({ keepScroll } = {}) {
  const seq = ++renderSeq;
  const y = window.scrollY;
  const old = document.getElementById('view');
  if (!old) return;
  const fresh = document.createElement('main');
  fresh.className = 'content';
  fresh.id = 'view';
  fresh.tabIndex = -1;
  try {
    await current.view.render(fresh, current.params, async () => { await loadMeta(); renderShell(); navigate(); });
    if (seq !== renderSeq) return; // superseded by a newer render
    document.getElementById('view').replaceWith(fresh);
    current.view.afterRender?.(fresh);
    if (keepScroll) window.scrollTo(0, y);
  } catch (e) {
    if (seq !== renderSeq) return;
    old.innerHTML = `<div class="card empty"><div class="art">${icon('x')}</div><b>Couldn't load this page</b><p>${esc(e.message)}</p><button class="btn sm" data-retry>Retry</button></div>`;
    old.onclick = (ev) => ev.target.closest('[data-retry]') && rerender();
  }
}
const rerender = () => current && renderView({ keepScroll: true });
window.addEventListener('hashchange', () => navigate());

// ------------------------------------------------------------------ realtime
function startStream() {
  stopStream();
  es = new EventSource('/api/stream');
  const live = () => app.querySelector('[data-live]');
  es.onopen = () => live()?.classList.remove('off');
  es.onerror = () => live()?.classList.add('off');
  const pending = new Set();
  const flush = debounce(() => {
    const ents = [...pending];
    pending.clear();
    if (ents.includes('leads')) invalidateLeads();
    if (ents.includes('settings')) loadMeta().catch(() => {});
    refreshBadges();
    if (current?.view.refresh?.some((e) => ents.includes(e))) {
      const a = document.activeElement;
      const typing = a && document.getElementById('view')?.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && (a.value || a.tagName === 'SELECT');
      if (!typing) rerender();
    }
    if (drawerLeadId()) openLead(drawerLeadId());
  }, 300);
  es.addEventListener('change', (e) => {
    try {
      const d = JSON.parse(e.data);
      pending.add(d.entity);
      if (d.entity === 'visits' || d.entity === 'demos' || d.entity === 'outreach') pending.add('leads');
      flush();
    } catch {}
  });
}
function stopStream() {
  es?.close();
  es = null;
}

async function refreshBadges() {
  try {
    const fu = await api(`/followups?open=1&to=${ymd()}`);
    const el = app.querySelector('[data-badge=fu]');
    if (el) { el.textContent = fu.length; el.classList.toggle('hidden', !fu.length); }
    const active = await api('/checkin/active');
    app.querySelector('.tabbar .fab')?.classList.toggle('live', !!active);
  } catch {}
}

// ------------------------------------------------------------------ command palette
function openPalette() {
  if (document.querySelector('.palette')) return;
  const scrim = document.createElement('div');
  scrim.className = 'scrim in';
  const p = document.createElement('div');
  p.className = 'palette';
  p.innerHTML = `<input placeholder="Search leads, partners, notes… or type a command" aria-label="Search"><div class="results"></div>`;
  document.body.append(scrim, p);
  const input = p.querySelector('input');
  const res = p.querySelector('.results');
  let items = [];
  let sel = 0;
  const close = () => { scrim.remove(); p.remove(); };
  scrim.onclick = close;
  const cmds = [
    ...QUICK.map(([l, ic, run]) => ({ grp: 'Create', title: l, icon: ic, run })),
    ...NAV.flatMap(([, it]) => it).concat([['#/settings', 'settings', 'Settings']]).map(([h, ic, l]) => ({ grp: 'Go to', title: l, icon: ic, run: () => go(h) })),
  ];
  const draw = () => {
    let last = '';
    res.innerHTML = items.length
      ? items.map((it, i) => `${it.grp !== last ? `<div class="grp">${(last = it.grp)}</div>` : ''}<div class="res ${i === sel ? 'sel' : ''}" data-i="${i}"><div class="ico" style="width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--surface-2)">${icon(it.icon)}</div><div class="grow" style="min-width:0"><div class="t">${esc(it.title)}</div>${it.sub ? `<div class="s">${esc(it.sub)}</div>` : ''}</div>${it.tag ? `<span class="badge">${esc(it.tag)}</span>` : ''}</div>`).join('')
      : `<div class="empty" style="padding:20px"><p>No matches.</p></div>`;
    res.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  };
  const ICON = { lead: 'users', partner: 'handshake', outreach: 'send', visit: 'pin' };
  const search = debounce(async () => {
    const q = input.value.trim().toLowerCase();
    const local = cmds.filter((c) => !q || c.title.toLowerCase().includes(q));
    let remote = [];
    if (q.length >= 2) {
      try {
        remote = (await api('/search?q=' + encodeURIComponent(q))).map((r) => ({
          grp: 'Results', title: r.title, sub: r.sub, icon: ICON[r.type], tag: r.type === 'lead' ? STAGE_LABEL[r.tag] || r.tag : r.tag,
          run: () => (r.type === 'lead' ? openLead(r.id) : r.type === 'visit' && r.lead_id ? openLead(r.lead_id) : go({ partner: '#/partners', outreach: '#/outreach?q=' + encodeURIComponent(r.title), visit: '#/visits' }[r.type])),
        }));
      } catch {}
    }
    items = [...remote, ...local];
    sel = 0;
    draw();
  }, 140);
  input.addEventListener('input', search);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items[sel]) { close(); items[sel].run(); }
    if (e.key === 'Escape') close();
  });
  res.onclick = (e) => { const r = e.target.closest('[data-i]'); if (r) { close(); items[r.dataset.i].run(); } };
  search();
  input.focus();
}

// ------------------------------------------------------------------ keyboard
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (state.meta) openPalette(); return; }
  if (e.key === 'Escape') {
    if (document.querySelector('.palette')) return;
    if (document.querySelector('.menu')) return document.querySelector('.menu').remove();
    if (!closeTopSheet()) closeDrawer();
    return;
  }
  const t = e.target;
  if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey || !state.meta) return;
  const map = { '/': openPalette, n: () => app.querySelector('[data-quick]')?.click(), g: null, c: () => go('#/checkin'), p: () => go('#/plan'), l: () => go('#/leads'), h: () => go('#/') };
  const fn = map[e.key];
  if (fn) { e.preventDefault(); fn(); }
});

// ------------------------------------------------------------------ PWA
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
window.addEventListener('online', () => toast('Back online', 'good'));
window.addEventListener('offline', () => toast("You're offline — viewing saved pages"));

boot();
