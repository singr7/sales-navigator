import { api, esc, icon, money, relDay, ago, stageBadge, STAGE_LABEL, qs, go, ok, fail, invalidateLeads, debounce, isAdmin, state, toast } from '../core.js';
import { leadForm, openLead } from '../forms.js';

const STAGES = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'won', 'lost'];
const PROB = { new: 10, contacted: 20, qualified: 40, demo: 60, proposal: 75, won: 100, lost: 0 };

export default {
  title: 'Leads',
  refresh: ['leads', 'followups', 'demos', 'visits'],
  async render(root, params) {
    const view = params.view || localStorage.getItem('rsg-leads-view') || 'list';
    const f = { stage: params.stage || '', temperature: params.temperature || '', q: params.q || '', stale: params.stale || '', nonext: params.nonext || '', open: params.open || '' };
    const leads = await api('/leads' + qs({ ...f, stage: view === 'board' ? '' : f.stage }));
    const total = leads.filter((l) => !['won', 'lost'].includes(l.stage)).reduce((a, l) => a + (l.deal_size || 0), 0);
    const filterChip = (label, key) => `<span class="badge brand">${esc(label)} <button class="link-btn" data-clear="${key}" aria-label="Clear filter" style="color:inherit">✕</button></span>`;

    root.innerHTML = `
      <div class="toolbar">
        <input class="input search" type="search" placeholder="Search company, contact, city…" value="${esc(f.q)}" data-q>
        ${view === 'list' ? `<select class="input" data-f="stage"><option value="">All stages</option>${STAGES.map((s) => `<option value="${s}" ${f.stage === s ? 'selected' : ''}>${STAGE_LABEL[s]}</option>`).join('')}</select>` : ''}
        <select class="input" data-f="temperature"><option value="">Any temperature</option>${['hot', 'warm', 'cold'].map((s) => `<option value="${s}" ${f.temperature === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>
        ${f.stale ? filterChip('Going quiet', 'stale') : ''}${f.nonext ? filterChip('No next step', 'nonext') : ''}
        <div class="grow"></div>
        <div class="seg"><button class="${view === 'list' ? 'on' : ''}" data-view="list">${icon('list')} List</button><button class="${view === 'board' ? 'on' : ''}" data-view="board">${icon('board')} Board</button></div>
        <a class="btn ghost icon desktop-only" href="/api/export/leads.csv${state.owner ? '?owner=' + state.owner : ''}" title="Export CSV">${icon('download')}</a>
        <button class="btn" data-new>${icon('plus')} New lead</button>
      </div>
      <div class="faint" style="font-weight:700;font-size:12.5px;margin:-4px 0 12px">${leads.length} lead${leads.length === 1 ? '' : 's'} · open value ${money(total)}</div>
      <div data-body></div>`;

    const body = root.querySelector('[data-body]');
    if (!leads.length) {
      body.innerHTML = `<div class="card empty"><div class="art">${icon('users')}</div><b>${f.q || f.stage || f.stale || f.nonext ? 'No leads match' : 'No leads yet'}</b><p>${f.q || f.stage ? 'Try clearing filters.' : 'Add your first prospect — or just check in at a visit and the lead is created for you.'}</p><button class="btn sm" data-new>${icon('plus')} Add a lead</button></div>`;
    } else if (view === 'board') {
      body.innerHTML = `<div class="kanban">${STAGES.map((s) => {
        const ls = leads.filter((l) => l.stage === s);
        return `<div class="kcol" data-col="${s}"><div class="kcol-h">${stageBadge(s)}<b>${ls.length}</b><span class="v">${money(ls.reduce((a, l) => a + (l.deal_size || 0), 0))}</span></div>
          ${ls.map((l) => `<div class="kcard" draggable="true" data-lead="${l.id}">
            <b>${l.temperature ? `<span class="temp ${l.temperature}"></span> ` : ''}${esc(l.company)}</b>
            <div class="m">${esc(l.contact_name || l.city || '')}</div>
            <div class="m"><span class="num" style="color:var(--text);font-weight:800">${money(l.deal_size)}</span>${l.next_due ? `<span>${icon('bell').replace('<svg', '<svg width="12" height="12"')} ${relDay(l.next_due)}</span>` : !['won', 'lost'].includes(l.stage) ? '<span style="color:var(--warn)">no next step</span>' : ''}</div>
          </div>`).join('')}</div>`;
      }).join('')}</div><p class="faint" style="font-size:12.5px">Drag cards between columns to move stages (on phones, open a lead and tap a stage).</p>`;
      bindDnD(body, leads);
    } else {
      body.innerHTML = `<div class="card flush"><div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th>Company</th><th>Stage</th><th class="r">Deal size</th><th>Next step</th><th>Last touch</th>${isAdmin() && !state.owner ? '<th>Owner</th>' : ''}</tr></thead><tbody>
        ${leads.map((l) => `<tr class="click" data-lead="${l.id}">
          <td><div class="row" style="gap:8px">${l.temperature ? `<span class="temp ${l.temperature}" title="${l.temperature}"></span>` : ''}<div><b>${esc(l.company)}</b><div class="faint" style="font-size:12px;font-weight:600">${esc([l.contact_name, l.city].filter(Boolean).join(' · '))}</div></div></div></td>
          <td data-l="Stage">${stageBadge(l.stage)}</td>
          <td class="r" data-l="Deal">${money(l.deal_size)}</td>
          <td data-l="Next">${l.next_demo ? `<span class="badge live">Demo ${relDay(l.next_demo.slice(0, 10))}</span>` : l.next_due ? `<span class="badge ${l.next_due < new Date().toISOString().slice(0, 10) ? 'bad' : ''}">${relDay(l.next_due)}</span>` : ['won', 'lost'].includes(l.stage) ? '<span class="faint">—</span>' : '<span class="badge warn">None</span>'}</td>
          <td data-l="Touched" class="faint">${ago(l.last_touch_at || l.created_at)}</td>
          ${isAdmin() && !state.owner ? `<td data-l="Owner">${esc(l.owner_name)}</td>` : ''}
        </tr>`).join('')}</tbody></table></div></div>`;
    }

    const setParam = (k, v) => {
      const p = { ...params, [k]: v };
      delete p.owner;
      go('#/leads' + qs(p));
    };
    root.querySelector('[data-q]').addEventListener('input', debounce((e) => setParam('q', e.target.value), 350));
    root.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => setParam(s.dataset.f, s.value)));
    root.onclick = (e) => {
      const v = e.target.closest('[data-view]');
      if (v) { localStorage.setItem('rsg-leads-view', v.dataset.view); return setParam('view', v.dataset.view); }
      const c = e.target.closest('[data-clear]');
      if (c) return setParam(c.dataset.clear, '');
      if (e.target.closest('[data-new]')) return leadForm();
      const l = e.target.closest('[data-lead]');
      if (l) openLead(Number(l.dataset.lead));
    };
  },
  afterRender(root) {
    const q = root.querySelector('[data-q]');
    if (q?.value && matchMedia('(min-width: 861px)').matches) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  },
};

function bindDnD(body, leads) {
  let dragId = null;
  body.addEventListener('dragstart', (e) => {
    const c = e.target.closest('[data-lead]');
    if (!c) return;
    dragId = Number(c.dataset.lead);
    c.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  body.addEventListener('dragend', (e) => { e.target.closest('[data-lead]')?.classList.remove('dragging'); body.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); });
  body.addEventListener('dragover', (e) => {
    const col = e.target.closest('[data-col]');
    if (!col) return;
    e.preventDefault();
    body.querySelectorAll('.drop').forEach((x) => x !== col && x.classList.remove('drop'));
    col.classList.add('drop');
  });
  body.addEventListener('drop', async (e) => {
    const col = e.target.closest('[data-col]');
    if (!col || !dragId) return;
    e.preventDefault();
    const stage = col.dataset.col;
    const lead = leads.find((l) => l.id === dragId);
    if (!lead || lead.stage === stage) return;
    const card = body.querySelector(`[data-lead="${dragId}"]`);
    col.append(card);
    const bodyData = { stage };
    if (stage === 'lost') {
      const r = prompt('Why was it lost? (optional)');
      if (r === null) return go(location.hash);
      bodyData.lost_reason = r;
    }
    try {
      await api(`/leads/${dragId}`, { method: 'PATCH', body: bodyData });
      invalidateLeads();
      stage === 'won' ? toast(`🎉 ${lead.company} won!`, 'good') : ok(`${lead.company} → ${STAGE_LABEL[stage]}`);
    } catch (err) {
      fail(err);
    }
  });
}
