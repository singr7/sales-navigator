import { api, esc, icon, money, pct, fdate, ago, go, state, isAdmin, stageBadge, qs, STAGE_LABEL } from '../core.js';
import { bars, hbars, funnel, miniBars, chartCard } from '../charts.js';
import { openLead } from '../forms.js';

const RANGES = [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '12 months']];
const SRC = { field: 'Field visit', referral: 'Referral', outreach: 'Outreach', inbound: 'Inbound', event: 'Event', partner: 'Partner', other: 'Other' };

export default {
  title: 'Insights',
  refresh: ['leads', 'visits', 'demos', 'outreach', 'partners', 'expenses'],
  async render(root, params) {
    const days = Number(params.days) || 90;
    const [a, act] = await Promise.all([api(`/analytics?days=${days}`), api('/activity?limit=12')]);
    const k = a.kpis;
    const monthLbl = (m) => new Date(m).toLocaleDateString('en', { month: 'short' });
    const team = a.team && a.team.length > 0;

    root.innerHTML = `
      <div class="toolbar">
        <div class="seg">${RANGES.map(([d, l]) => `<button class="${d === days ? 'on' : ''}" data-days="${d}">${l}</button>`).join('')}</div>
        <div class="grow"></div>
        <span class="faint" style="font-size:12.5px;font-weight:700"><span class="live-dot"></span> Live</span>
      </div>

      <div class="grid g-4" style="margin-bottom:18px">
        <div class="card kpi"><div class="label">Won</div><div class="value">${money(k.wonValue)}</div><div class="foot">${k.wonCount} deal${k.wonCount === 1 ? '' : 's'} · win rate ${pct(k.winRate)}</div></div>
        <div class="card kpi"><div class="label">New leads</div><div class="value">${k.leadsCreated}</div><div class="foot">${k.visits} visits · ${k.demosHeld} demos held</div></div>
        <div class="card kpi"><div class="label">Avg. sales cycle</div><div class="value">${k.cycleDays ?? '—'}<small>${k.cycleDays ? ' days' : ''}</small></div><div class="foot">Lead created → won</div></div>
        <div class="card kpi"><div class="label">Cost per visit</div><div class="value">${k.costPerVisit === null ? '—' : money(k.costPerVisit)}</div><div class="foot">${money(k.expTotal)} expenses</div></div>
      </div>

      <div class="grid g-2" style="margin-bottom:18px">
        <div class="card">
          <div class="card-h"><h3>Conversion funnel</h3><span class="sub">leads created in range · click to drill down</span></div>
          ${funnel(a.funnel.map((s) => ({ ...s, valueFmt: money(s.value) })), { onClickAttr: (s) => `data-go="#/leads?stage=${s.stage}"` })}
        </div>
        ${chartCard({ id: 'won', title: 'Won value by month', sub: 'with partners onboarded', table: { cols: ['Month', 'Deals won', 'Value', 'Partners'], rows: a.wonByMonth.map((m) => [monthLbl(m.month), m.won, money(m.value), m.partners]) } })}
      </div>

      <div class="card" style="margin-bottom:18px">
        <div class="card-h"><h3>Weekly activity</h3><span class="sub">last 12 weeks · current week highlighted</span></div>
        <div class="grid g-3">
          ${[['visits', 'Visits', a.targets.weeklyVisits], ['outreach', 'Outreach', null], ['demos', 'Demos held', null]].map(([key, lbl, tgt]) => `
            <div><div class="row between"><b style="font-size:13px">${lbl}</b><span class="faint" style="font-size:12px;font-weight:700">${a.weekly[a.weekly.length - 1][key]} this week · avg ${(a.weekly.reduce((s, w) => s + w[key], 0) / a.weekly.length).toFixed(1)}${tgt ? ` · target ${tgt}` : ''}</span></div><div data-mini="${key}" style="margin-top:8px"></div></div>`).join('')}
        </div>
      </div>

      <div class="grid g-3" style="margin-bottom:18px">
        <div class="card"><div class="card-h"><h3>Lead sources</h3><span class="sub">count · won value</span></div>
          ${a.sources.length ? hbars(a.sources.map((s) => ({ label: SRC[s.source] || s.source, value: s.leads, tip: `<b>${esc(SRC[s.source] || s.source)}</b> · ${s.leads} leads · ${s.won} won · ${esc(money(s.wonValue))} won · ${esc(money(s.openValue))} open` })), { sub: (d) => '' }) : '<p class="faint">No leads in range.</p>'}
        </div>
        <div class="card"><div class="card-h"><h3>Outreach effectiveness</h3><span class="sub">reply rate by channel</span></div>
          ${a.outreach.length ? hbars(a.outreach.map((o) => ({ label: o.channel[0].toUpperCase() + o.channel.slice(1), value: o.sent ? Math.round((o.replied / o.sent) * 100) : 0, tip: `<b>${esc(o.channel)}</b> · ${o.sent} sent · ${o.replied} replied · ${o.meetings} meetings` })), { fmt: (v) => v + '%', sub: () => '' }) : '<p class="faint">No outreach in range.</p>'}
          ${a.outreach.length ? `<div class="faint" style="font-size:12px;font-weight:600;margin-top:8px">${a.outreach.reduce((s, o) => s + o.sent, 0)} sent · ${a.outreach.reduce((s, o) => s + o.meetings, 0)} meetings booked</div>` : ''}
        </div>
        <div class="card"><div class="card-h"><h3>Visit outcomes</h3></div>
          ${a.outcomes.length ? hbars(['positive', 'neutral', 'negative'].map((o) => ({ label: { positive: '👍 Positive', neutral: '😐 Neutral', negative: '👎 Not great' }[o], value: (a.outcomes.find((x) => x.outcome === o) || { n: 0 }).n, cls: o === 'positive' ? 'won' : '' }))) : '<p class="faint">No visits in range.</p>'}
          ${a.lostReasons.length ? `<div class="divider"></div><b style="font-size:13px">Why deals are lost</b><div class="col" style="gap:4px;margin-top:6px">${a.lostReasons.map((r) => `<div class="row between" style="font-size:13px"><span>${esc(r.reason)}</span><b class="num">${r.n}</b></div>`).join('')}</div>` : ''}
        </div>
      </div>

      <div class="grid g-main" style="margin-bottom:18px">
        <div class="card flush">
          <div class="card-h" style="padding:16px 18px 0"><h3>Biggest open deals</h3><span class="sub">where to focus</span></div>
          ${a.topDeals.length ? `<div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th>Company</th><th>Stage</th><th class="r">Deal size</th><th>Close</th><th>Last touch</th></tr></thead><tbody>
            ${a.topDeals.map((d) => `<tr class="click" data-lead="${d.id}"><td><b>${d.temperature ? `<span class="temp ${d.temperature}"></span> ` : ''}${esc(d.company)}</b></td><td data-l="Stage">${stageBadge(d.stage)}</td><td class="r" data-l="Deal"><b>${money(d.deal_size)}</b></td><td data-l="Close">${d.expected_close ? fdate(d.expected_close) : '<span class="faint">—</span>'}</td><td data-l="Touched" class="faint">${ago(d.touched)}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="empty"><p>Add deal sizes to your leads to see them here.</p></div>'}
        </div>
        <div class="card"><div class="card-h"><h3>Recent activity</h3></div>
          ${act.length ? `<div class="timeline">${act.map((x) => `<div class="tl ${x.kind === 'visit' || x.kind === 'checkin' ? 'visit' : x.kind === 'demo' ? 'demo' : x.kind === 'stage' ? 'stage' : ''}"><div class="when">${ago(x.created_at)}${isAdmin() && !state.owner ? ' · ' + esc(x.owner_name) : ''}</div><div class="what ${x.lead_id ? 'click' : ''}" ${x.lead_id ? `data-lead="${x.lead_id}" style="cursor:pointer"` : ''}>${esc(x.summary)}</div></div>`).join('')}</div>` : '<p class="faint">No activity yet.</p>'}
        </div>
      </div>

      ${team ? `<div class="card flush"><div class="card-h" style="padding:16px 18px 0"><h3>Team</h3><span class="sub">gentle overview — click a name to focus</span></div>
        <div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th>Person</th><th class="r">Visits this wk</th><th class="r">Visits (${days}d)</th><th class="r">Open pipeline</th><th class="r">Won (${days}d)</th><th class="r">Partners (month)</th></tr></thead><tbody>
        ${a.team.map((u) => `<tr class="click" data-owner="${u.id}"><td><b>${esc(u.name)}</b></td><td class="r" data-l="Visits wk">${u.visitsWeek}/${a.targets.weeklyVisits}</td><td class="r" data-l="Visits">${u.visits}</td><td class="r" data-l="Pipeline">${money(u.pipeline)}</td><td class="r" data-l="Won">${money(u.won)}</td><td class="r" data-l="Partners">${u.partners}/${a.targets.monthlyPartners}</td></tr>`).join('')}
        </tbody></table></div></div>` : ''}`;

    bars(root.querySelector('[data-chart=won]'), a.wonByMonth.map((m) => ({ label: monthLbl(m.month), value: m.value, tip: `<b>${monthLbl(m.month)}</b> · ${esc(money(m.value))} won · ${m.won} deal${m.won === 1 ? '' : 's'} · ${m.partners} partner${m.partners === 1 ? '' : 's'}` })), { fmt: (v) => money(v), valueLabels: 'max', height: 220 });
    for (const key of ['visits', 'outreach', 'demos']) {
      miniBars(root.querySelector(`[data-mini=${key}]`), a.weekly.map((w) => w[key]), { labels: a.weekly.map((w) => 'Week of ' + fdate(w.week)), name: key, height: 64 });
    }

    root.onclick = (e) => {
      const d = e.target.closest('[data-days]');
      if (d) return go('#/insights' + qs({ days: d.dataset.days }));
      const g = e.target.closest('[data-go]');
      if (g) return go(g.dataset.go);
      const l = e.target.closest('[data-lead]');
      if (l) return openLead(Number(l.dataset.lead));
      const o = e.target.closest('[data-owner]');
      if (o) return window.dispatchEvent(new CustomEvent('rsg:owner', { detail: o.dataset.owner }));
    };
  },
};
