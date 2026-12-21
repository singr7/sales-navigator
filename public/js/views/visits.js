import { api, esc, icon, fdate, relDay, qs, go, debounce, mapLink, state, isAdmin } from '../core.js';
import { logVisit, openLead } from '../forms.js';

const MOOD = { positive: ['good', '👍 Positive'], neutral: ['', '😐 Neutral'], negative: ['bad', '👎 Not great'] };
const dur = (a, b) => {
  if (!a || !b) return null;
  const m = Math.round((new Date(b) - new Date(a)) / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
};

export default {
  title: 'Visits',
  refresh: ['visits'],
  async render(root, params) {
    const rows = await api('/visits' + qs({ q: params.q, outcome: params.outcome, status: 'completed', limit: 300 }));
    root.innerHTML = `
      <div class="toolbar">
        <input class="input search" type="search" placeholder="Search takeaways, notes, companies…" value="${esc(params.q || '')}" data-q>
        <select class="input" data-outcome><option value="">All outcomes</option>${Object.entries(MOOD).map(([k, [, l]]) => `<option value="${k}" ${params.outcome === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="grow"></div>
        <a class="btn ghost icon desktop-only" href="/api/export/visits.csv${state.owner ? '?owner=' + state.owner : ''}" title="Export CSV">${icon('download')}</a>
        <button class="btn ghost" data-log>${icon('plus')} Log visit</button>
        <a class="btn" href="#/checkin">${icon('pin')} Check in</a>
      </div>
      ${rows.length ? `<div class="grid g-2">${rows.map((v) => `
        <div class="card" data-lead="${v.lead_id || ''}" style="cursor:${v.lead_id ? 'pointer' : 'default'}">
          <div class="row" style="align-items:flex-start">
            <div class="grow"><b style="font-size:15px">${esc(v.company)}</b>
              <div class="faint" style="font-size:12.5px;font-weight:600">${relDay(v.visit_date)}${v.checkin_at ? ' · ' + new Date(v.checkin_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}${dur(v.checkin_at, v.checkout_at) ? ' · ' + dur(v.checkin_at, v.checkout_at) : ''}${v.contact_name ? ' · ' + esc(v.contact_name) : ''}</div></div>
            ${v.outcome ? `<span class="badge ${MOOD[v.outcome][0]}">${MOOD[v.outcome][1]}</span>` : ''}
          </div>
          <p style="margin:10px 0 8px;font-weight:600">${esc(v.takeaway || '—')}</p>
          ${v.next_step ? `<div class="muted" style="font-size:13px">${icon('arrow').replace('<svg', '<svg width="13" height="13" style="vertical-align:-2px"')} ${esc(v.next_step)}${v.follow_up_date ? ` · ${relDay(v.follow_up_date)}` : ''}</div>` : ''}
          <div class="row wrap" style="gap:6px;margin-top:10px">
            ${v.checkin_lat != null ? `<a class="badge" href="${mapLink(v.checkin_lat, v.checkin_lng)}" target="_blank" rel="noopener">${icon('pin').replace('<svg', '<svg width="12" height="12"')} Check-in location</a>` : '<span class="badge">Logged manually</span>'}
            ${v.audio_file ? `<audio controls preload="none" src="/api/files/${esc(v.audio_file)}" style="height:30px;max-width:220px"></audio>` : ''}
          </div>
        </div>`).join('')}</div>`
        : `<div class="card empty"><div class="art">${icon('pin')}</div><b>No visits yet</b><p>Check in when you arrive at a client — the visit, location and takeaways are recorded in one flow.</p><a class="btn sm" href="#/checkin">Go to check-in</a></div>`}`;

    const set = (k, v) => go('#/visits' + qs({ ...params, [k]: v, owner: undefined }));
    root.querySelector('[data-q]').addEventListener('input', debounce((e) => set('q', e.target.value), 350));
    root.querySelector('[data-outcome]').addEventListener('change', (e) => set('outcome', e.target.value));
    root.onclick = (e) => {
      if (e.target.closest('[data-log]')) return logVisit();
      if (e.target.closest('a,audio,button')) return;
      const c = e.target.closest('[data-lead]');
      if (c?.dataset.lead) openLead(Number(c.dataset.lead));
    };
  },
};
