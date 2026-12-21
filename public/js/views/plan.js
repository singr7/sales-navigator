import { api, esc, icon, fdate, ymd, addDays, weekStart, parseYmd, state, ok, fail, menu, settings, go } from '../core.js';
import { planForm, logVisit, openLead } from '../forms.js';

export default {
  title: 'Week plan',
  refresh: ['plans', 'visits', 'settings'],
  async render(root, params) {
    const ws = weekStart(params.week || ymd());
    const today = ymd();
    const [plans, prev] = await Promise.all([api(`/plans?week_start=${ws}`), api(`/plans?week_start=${addDays(ws, -7)}&status=planned`)]);
    const target = Number(settings().weekly_visit_target || 3);
    const done = plans.filter((p) => p.status === 'done').length;
    const planned = plans.filter((p) => !p.unplanned && p.status !== 'cancelled').length;
    const unplanned = plans.filter((p) => p.unplanned).length;
    const isCurrent = ws === weekStart(today);
    const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    const card = (p) => {
      const slipped = p.status === 'planned' && p.planned_date < today;
      return `<div class="pcard ${p.status} ${p.unplanned ? 'unplanned' : ''} ${slipped ? 'missed' : ''}" data-plan="${p.id}" title="${esc(p.purpose || '')}">
        ${p.unplanned ? '<div class="tag">Unplanned</div>' : ''}
        <b>${esc(p.lead_company || p.title)}</b>
        <div class="m">${p.planned_time ? esc(p.planned_time) + ' · ' : ''}${esc(p.purpose || (p.status === 'done' ? 'Visited' : 'Visit'))}</div>
        ${p.status === 'done' ? '<div class="m" style="color:var(--good)">✓ Done</div>' : slipped ? '<div class="m" style="color:var(--bad)">Slipped — tap to update</div>' : ''}
      </div>`;
    };

    root.innerHTML = `
      <div class="toolbar">
        <div class="seg">
          <button data-nav="-7" aria-label="Previous week">${icon('back')}</button>
          <button class="${isCurrent ? 'on' : ''}" data-nav="0">This week</button>
          <button data-nav="7" aria-label="Next week">${icon('chevron')}</button>
        </div>
        <b style="font-size:15px">${fdate(ws, { month: 'long' })} – ${fdate(addDays(ws, 6), { month: 'long' })}</b>
        <div class="grow"></div>
        ${prev.length && (isCurrent || ws > today) ? `<button class="btn ghost sm" data-carry>${icon('arrow')} Carry over ${prev.length} from last week</button>` : ''}
        <button class="btn ghost" data-log>${icon('plus')} Log unplanned visit</button>
        <button class="btn" data-add>${icon('plus')} Plan a visit</button>
      </div>

      <div class="grid g-4" style="margin-bottom:16px">
        <div class="card kpi"><div class="label">Visits done</div><div class="value">${done}<small> / ${target}</small></div><div class="progress ${done >= target ? 'good' : ''}" style="margin-top:6px"><i style="width:${Math.min(100, (done / target) * 100)}%"></i></div></div>
        <div class="card kpi"><div class="label">Planned</div><div class="value">${planned}</div><div class="foot">${planned >= target ? 'Plan covers target ✓' : `Add ${target - planned} more to cover target`}</div></div>
        <div class="card kpi"><div class="label">Unplanned added</div><div class="value">${unplanned}</div><div class="foot">Ad-hoc visits during the week</div></div>
        <div class="card kpi"><div class="label">Plan accuracy</div><div class="value">${planned ? Math.round((plans.filter((p) => !p.unplanned && p.status === 'done').length / planned) * 100) + '%' : '—'}</div><div class="foot">Planned visits completed</div></div>
      </div>

      ${!plans.length ? `<div class="note" style="margin-bottom:14px">${icon('sparkle')} <b>Tip:</b> plan ${target}+ visits at the start of the week. Anything you add after Monday is tagged “unplanned” automatically, so you can see how the week really went.</div>` : ''}

      <div class="week">
        ${days.map((d, i) => {
          const dp = plans.filter((p) => p.planned_date === d);
          return `<div class="day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''} ${i > 4 ? 'weekend' : ''}">
            <div class="day-h"><b>${parseYmd(d).toLocaleDateString('en', { weekday: 'short' })}</b><span>${parseYmd(d).getDate()}</span>${d === today ? '<span class="badge brand" style="margin-left:auto;font-size:10px">Today</span>' : ''}</div>
            ${dp.map(card).join('')}
            <button class="day-add" data-add-day="${d}">+ Add</button>
          </div>`;
        }).join('')}
      </div>`;

    root.onclick = async (e) => {
      const nav = e.target.closest('[data-nav]');
      if (nav) { const n = Number(nav.dataset.nav); return go(`#/plan?week=${n === 0 ? weekStart(today) : addDays(ws, n)}`); }
      if (e.target.closest('[data-add]')) return planForm(null, { date: ws <= today && today <= addDays(ws, 6) ? today : ws });
      const ad = e.target.closest('[data-add-day]');
      if (ad) return planForm(null, { date: ad.dataset.addDay });
      if (e.target.closest('[data-log]')) return logVisit();
      if (e.target.closest('[data-carry]')) {
        try { const r = await api('/plans/carry-forward', { method: 'POST', body: { week_start: ws } }); ok(`Moved ${r.moved} visit${r.moved === 1 ? '' : 's'} into this week`); } catch (err) { fail(err); }
        return;
      }
      const pc = e.target.closest('[data-plan]');
      if (pc) {
        const p = plans.find((x) => x.id === Number(pc.dataset.plan));
        menu(pc, [
          p.status === 'planned' && { label: 'Check in now', icon: 'pin', run: () => go(`#/checkin?plan=${p.id}`) },
          p.status === 'planned' && { label: 'Log as visited', icon: 'check', run: () => logVisit({ plan: p }) },
          p.status === 'planned' && { label: 'Move to tomorrow', icon: 'arrow', run: () => api(`/plans/${p.id}`, { method: 'PATCH', body: { planned_date: addDays(p.planned_date < today ? today : p.planned_date, 1) } }).then(() => ok('Moved')).catch(fail) },
          p.status === 'planned' && { label: 'Mark missed', icon: 'x', run: () => api(`/plans/${p.id}`, { method: 'PATCH', body: { status: 'missed' } }).catch(fail) },
          p.lead_id && { label: 'Open lead', icon: 'users', run: () => openLead(p.lead_id) },
          { label: 'Edit', icon: 'edit', run: () => planForm(p) },
        ]);
      }
    };
  },
};
