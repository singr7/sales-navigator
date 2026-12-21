import { api, esc, icon, money, fdate, relDay, ymd, settings, ok, fail, menu, state } from '../core.js';
import { ring } from '../charts.js';
import { partnerForm, followupForm, PARTNER_STAGES, PARTNER_TYPES } from '../forms.js';

const ST_CLS = { prospect: '', talks: 'brand', signed: 'accent', onboarded: 'good', dropped: 'bad' };
const label = (arr, k) => (arr.find(([x]) => x === k) || [k, k || '—'])[1];

export default {
  title: 'Partners',
  refresh: ['partners', 'followups', 'settings'],
  async render(root) {
    const rows = await api('/partners');
    const target = Number(settings().monthly_partner_target || 2);
    const m0 = ymd().slice(0, 7);
    const thisMonth = rows.filter((p) => p.stage === 'onboarded' && (p.onboarded_at || '').startsWith(m0));
    const inFlight = rows.filter((p) => ['talks', 'signed'].includes(p.stage));
    const value = rows.filter((p) => p.stage === 'onboarded').reduce((a, p) => a + (p.deal_size || 0), 0);
    const daysLeft = Math.round((new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1) - new Date()) / 86400000);

    // 6-month onboarding history
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - (5 - i));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
    const hist = months.map((m) => ({ m, n: rows.filter((p) => p.stage === 'onboarded' && (p.onboarded_at || '').startsWith(m)).length }));

    root.innerHTML = `
      <div class="grid g-3" style="margin-bottom:18px">
        <div class="card kpi"><div class="kpi-ring">${ring(thisMonth.length, target, { size: 88, cls: 'accent' })}
          <div><div class="label">Onboarded this month</div><div class="foot" style="margin-top:4px">${thisMonth.length >= target ? 'Target met — brilliant 🤝' : `${target - thisMonth.length} more · ${daysLeft} days left`}</div>
          <div class="foot">${esc(thisMonth.map((p) => p.name).join(', '))}</div></div></div></div>
        <div class="card kpi"><div class="label">In talks or signed</div><div class="value">${inFlight.length}</div><div class="foot">Expected value ${money(inFlight.reduce((a, p) => a + (p.deal_size || 0), 0))}</div></div>
        <div class="card kpi"><div class="label">Monthly history</div>
          <div class="row" style="gap:6px;align-items:flex-end;height:54px;margin-top:6px">${hist.map((h) => `<div style="flex:1;text-align:center" data-tip="<b>${h.m}</b> · ${h.n} onboarded"><div style="height:${Math.max(4, (h.n / Math.max(target, ...hist.map((x) => x.n))) * 40)}px;border-radius:4px 4px 0 0;background:${h.n >= target ? 'var(--good)' : 'var(--series-2)'};opacity:${h.m === m0 ? 1 : 0.7}"></div><div class="faint" style="font-size:10.5px;font-weight:700;margin-top:3px">${new Date(h.m + '-01').toLocaleDateString('en', { month: 'short' })}</div></div>`).join('')}</div>
          <div class="foot">Total onboarded value ${money(value)}</div></div>
      </div>
      <div class="toolbar"><div class="grow"></div><a class="btn ghost icon desktop-only" href="/api/export/partners.csv${state.owner ? '?owner=' + state.owner : ''}" title="Export CSV">${icon('download')}</a><button class="btn" data-new>${icon('plus')} New partner</button></div>
      ${rows.length ? `<div class="card flush"><div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th>Partner</th><th>Type</th><th>Stage</th><th class="r">Deal size</th><th>Onboarded</th><th>Next</th><th></th></tr></thead><tbody>
        ${rows.map((p) => `<tr class="click" data-edit="${p.id}">
          <td><b>${esc(p.name)}</b><div class="faint" style="font-size:12px;font-weight:600">${esc([p.contact_name, p.city].filter(Boolean).join(' · '))}</div></td>
          <td data-l="Type">${esc(label(PARTNER_TYPES, p.ptype))}</td>
          <td data-l="Stage"><span class="badge ${ST_CLS[p.stage]} dot">${esc(label(PARTNER_STAGES, p.stage))}</span></td>
          <td class="r" data-l="Deal">${money(p.deal_size)}</td>
          <td data-l="Onboarded">${p.onboarded_at ? fdate(p.onboarded_at) : '<span class="faint">—</span>'}</td>
          <td data-l="Next">${p.next_due ? `<span class="badge">${relDay(p.next_due)}</span>` : '<span class="faint">—</span>'}</td>
          <td class="r"><button class="btn subtle icon sm" data-more="${p.id}" aria-label="More">${icon('more')}</button></td>
        </tr>`).join('')}</tbody></table></div></div>`
        : `<div class="card empty"><div class="art">${icon('handshake')}</div><b>No partners yet</b><p>Your goal is ${target} new partners a month. Add the ones you're talking to and move them through to onboarded.</p><button class="btn sm" data-new>Add a partner</button></div>`}`;

    root.onclick = (e) => {
      if (e.target.closest('[data-new]')) return partnerForm();
      const m = e.target.closest('[data-more]');
      if (m) {
        const p = rows.find((x) => x.id === Number(m.dataset.more));
        return menu(m, [
          ...PARTNER_STAGES.filter(([k]) => k !== p.stage).map(([k, l]) => ({ label: `Move to ${l}`, icon: k === 'onboarded' ? 'check' : 'arrow', run: () => api(`/partners/${p.id}`, { method: 'PATCH', body: { stage: k } }).then(() => ok(k === 'onboarded' ? `🎉 ${p.name} onboarded!` : 'Updated')).catch(fail) })),
          { label: 'Add follow-up', icon: 'bell', run: () => followupForm(null, { partner: p }) },
          { label: 'Edit', icon: 'edit', run: () => partnerForm(p) },
        ]);
      }
      const r = e.target.closest('[data-edit]');
      if (r) partnerForm(rows.find((x) => x.id === Number(r.dataset.edit)));
    };
  },
};
