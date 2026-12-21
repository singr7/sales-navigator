import { api, esc, icon, money, fdate, relDay, ago, state, go, isAdmin, ymd } from '../core.js';
import { ring, bars, funnel } from '../charts.js';
import { openLead, toggleFollowup, snooze, demoOutcome } from '../forms.js';

const GREET = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const LINES = [
  'Small, steady steps build the pipeline.',
  'One good conversation can change the month.',
  'Plan the week, then let the week work for you.',
  'Consistency beats intensity.',
  'Listen more than you pitch today.',
];

export default {
  title: 'Today',
  refresh: ['visits', 'plans', 'followups', 'demos', 'leads', 'partners', 'outreach', 'expenses', 'settings'],
  async render(root) {
    const d = await api('/dashboard');
    const me = state.meta.user;
    const team = isAdmin() && !state.owner && state.meta.users.length > 1;
    const firstName = me.name.split(' ')[0];
    const t = d.targets;
    const line = LINES[new Date().getDate() % LINES.length];
    const weekDots = Array.from({ length: Math.max(t.weeklyVisits, d.week.visits) }, (_, i) => `<i class="${i < d.week.visits ? 'on' : i < d.week.visits + d.week.open ? 'planned' : ''}"></i>`).join('');
    const partnersN = d.month.partners.length;
    const icons = { visit: 'pin', followup: 'bell', demo: 'video' };

    root.innerHTML = `
      <section class="hero">
        <div>
          <h2>${GREET()}, <em>${esc(firstName)}</em>.</h2>
          <p>${new Date().toLocaleDateString(state.meta.settings.locale || 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · ${team ? 'Team view' : esc(line)}</p>
        </div>
        <div class="actions">
          ${d.streak > 1 ? `<span class="streak" title="Weeks in a row at target">${icon('flame')} ${d.streak}-week streak</span>` : ''}
          <a class="btn ghost" href="#/plan">${icon('calendar')} Plan week</a>
          <a class="btn" href="#/checkin">${icon('pin')} ${d.activeVisit ? 'Checked in' : 'Check in'}</a>
        </div>
      </section>

      <div class="grid g-4" style="margin-bottom:18px">
        <div class="card kpi link" data-go="#/plan">
          <div class="kpi-ring">${ring(d.week.visits, t.weeklyVisits)}
            <div><div class="label">Visits this week</div><div class="dots" style="margin:6px 0">${weekDots}</div>
            <div class="foot">${d.week.visits >= t.weeklyVisits ? 'Target reached 🎯' : `${t.weeklyVisits - d.week.visits} to go · ${d.week.open} planned`}</div></div>
          </div>
        </div>
        <div class="card kpi link" data-go="#/partners">
          <div class="kpi-ring">${ring(partnersN, t.monthlyPartners, { cls: 'accent' })}
            <div><div class="label">Partners this month</div>
            <div class="foot" style="margin-top:4px">${partnersN >= t.monthlyPartners ? 'Monthly target met 🤝' : `${d.month.partnersInFlight} in talks/signed`}</div>
            <div class="foot">${d.month.daysLeft} days left</div></div>
          </div>
        </div>
        <div class="card kpi link" data-go="#/leads?view=board">
          <div class="label">${icon('chart', '')} Open pipeline</div>
          <div class="value">${money(d.pipeline.value)}</div>
          <div class="foot">${d.pipeline.open} open leads · weighted ${money(d.pipeline.weighted)}</div>
        </div>
        <div class="card kpi link" data-go="#/leads?stage=won">
          <div class="label">Won this month</div>
          <div class="value">${money(d.month.wonValue)}</div>
          <div class="foot">${d.month.wonCount} deal${d.month.wonCount === 1 ? '' : 's'} · ${d.week.demos} demo${d.week.demos === 1 ? '' : 's'} this week</div>
        </div>
      </div>

      <div class="grid g-main">
        <div class="stack">
          ${d.nudges.length ? `<div class="nudges">${d.nudges.slice(0, 6).map((n) => `
            <div class="nudge ${n.level}"><div class="ic">${icon(n.icon)}</div><div class="grow"><b>${esc(n.title)}</b><p>${esc(n.body)}</p></div>
            ${n.action ? `<a class="btn ghost sm" href="${n.action.href}">${esc(n.action.label)}</a>` : ''}</div>`).join('')}</div>` : ''}

          <div class="card">
            <div class="card-h"><h3>Today's agenda</h3><span class="sub">${d.agenda.length} item${d.agenda.length === 1 ? '' : 's'}</span>
              <div class="actions"><a class="btn subtle sm" href="#/followups">All follow-ups ${icon('chevron')}</a></div></div>
            ${d.agenda.length ? `<div class="list">${d.agenda.map((a) => `
              <div class="item ${a.lead_id ? 'click' : ''}" ${a.lead_id ? `data-lead="${a.lead_id}"` : ''}>
                <div class="time">${esc(a.time || '—')}</div>
                <div class="ico ${a.type}">${icon(icons[a.type])}</div>
                <div class="grow"><div class="ttl">${esc(a.title)}</div><div class="meta">${esc(a.sub)}</div></div>
                <div class="end">
                  ${a.type === 'followup' ? `<button class="btn subtle sm" data-snooze="${a.id}" title="Move to tomorrow">Tomorrow</button><button class="check" data-done="${a.id}" aria-label="Done">${icon('check')}</button>` : ''}
                  ${a.type === 'visit' ? `<a class="btn ghost sm" href="#/checkin?plan=${a.id}">Check in</a>` : ''}
                  ${a.type === 'demo' && a.link ? `<a class="btn ghost sm" href="${esc(a.link)}" target="_blank" rel="noopener">Join</a>` : ''}
                </div>
              </div>`).join('')}</div>`
              : `<div class="empty"><div class="art">${icon('sparkle')}</div><b>A clear day</b><p>No visits, demos or follow-ups due today. A good moment for outreach or planning ahead.</p><a class="btn ghost sm" href="#/outreach">Do some outreach</a></div>`}
            ${d.followups.filter((f) => f.due_date < d.today).length ? `<div class="divider"></div><div class="card-h" style="margin-bottom:4px"><h3 style="color:var(--bad)">Overdue</h3></div><div class="list">${d.followups.filter((f) => f.due_date < d.today).slice(0, 5).map((f) => `
              <div class="item"><button class="check" data-done="${f.id}" aria-label="Done">${icon('check')}</button>
              <div class="grow ${f.lead_id ? 'click' : ''}" ${f.lead_id ? `data-lead="${f.lead_id}"` : ''}><div class="ttl">${esc(f.title)}</div><div class="meta">${relDay(f.due_date)}${f.lead_company ? ' · ' + esc(f.lead_company) : ''}</div></div>
              <div class="end"><button class="btn subtle sm" data-snooze="${f.id}">Tomorrow</button></div></div>`).join('')}</div>` : ''}
          </div>

          <div class="card">
            <div class="card-h"><h3>This week's plan</h3><span class="sub">${fdate(d.weekStart)} – ${fdate(d.weekEnd)}</span><div class="actions"><a class="btn subtle sm" href="#/plan">Open planner ${icon('chevron')}</a></div></div>
            ${d.week.plans.length ? `<div class="list">${d.week.plans.map((p) => `
              <div class="item ${p.lead_id ? 'click' : ''}" ${p.lead_id ? `data-lead="${p.lead_id}"` : ''}>
                <div class="time">${esc(new Date(p.planned_date + 'T00:00').toLocaleDateString('en', { weekday: 'short' }))}</div>
                <div class="grow"><div class="ttl">${esc(p.lead_company || p.title)}</div><div class="meta">${esc(p.purpose || 'Visit')}${p.planned_time ? ' · ' + p.planned_time : ''}</div></div>
                <div class="end">${p.unplanned ? '<span class="badge accent">Unplanned</span>' : ''}${p.status === 'done' ? '<span class="badge good dot">Done</span>' : p.status === 'planned' && p.planned_date < d.today ? '<span class="badge bad dot">Slipped</span>' : p.status === 'planned' ? '<span class="badge brand dot">Planned</span>' : `<span class="badge">${esc(p.status)}</span>`}</div>
              </div>`).join('')}</div>`
              : `<div class="empty"><div class="art">${icon('calendar')}</div><b>Your week is a blank page</b><p>Line up ${t.weeklyVisits} visits. Five minutes of planning now makes the week feel lighter.</p><a class="btn sm" href="#/plan">Plan my week</a></div>`}
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-h"><h3>Visits per week</h3><span class="sub">last 8 weeks</span>
              ${d.streak > 0 ? `<div class="actions"><span class="badge good">${d.streak} wk at target</span></div>` : ''}</div>
            <div data-c="trend"></div>
          </div>
          <div class="card">
            <div class="card-h"><h3>Sales funnel</h3><span class="sub">leads reaching each stage</span><div class="actions"><a class="btn subtle sm" href="#/insights">Insights ${icon('chevron')}</a></div></div>
            ${funnel(d.funnel, { onClickAttr: (s) => `data-go="#/leads?stage=${s.stage}"` })}
          </div>
          <div class="card">
            <div class="card-h"><h3>Fresh insights</h3><span class="sub">from the field</span></div>
            ${d.insights.length ? `<div class="col" style="gap:14px">${d.insights.map((i) => `
              <blockquote class="quote ${i.lead_id ? 'click' : ''}" ${i.lead_id ? `data-lead="${i.lead_id}"` : ''} style="cursor:pointer;border-color:${i.outcome === 'positive' ? 'var(--good)' : i.outcome === 'negative' ? 'var(--bad)' : 'var(--accent)'}">
                <p>${esc(i.takeaway)}</p><footer>${esc(i.company)} · ${relDay(i.visit_date)}</footer></blockquote>`).join('')}</div>`
              : `<p class="faint" style="margin:0">Takeaways from your visits will appear here.</p>`}
          </div>
          <div class="card">
            <div class="card-h"><h3>Outreach this week</h3><div class="actions"><a class="btn subtle sm" href="#/outreach">Open ${icon('chevron')}</a></div></div>
            <div class="row wrap" style="gap:8px">
              <div class="pill-stat"><b>${d.outreach.sent}</b><span>Sent</span></div>
              <div class="pill-stat"><b>${d.outreach.sent ? Math.round((d.outreach.replied / d.outreach.sent) * 100) + '%' : '—'}</b><span>Reply rate</span></div>
              <div class="pill-stat"><b>${d.outreach.meetings}</b><span>Meetings</span></div>
            </div>
          </div>
          ${d.demosUpcoming.length ? `<div class="card"><div class="card-h"><h3>Upcoming demos</h3><div class="actions"><a class="btn subtle sm" href="#/demos">All ${icon('chevron')}</a></div></div>
            <div class="list">${d.demosUpcoming.slice(0, 4).map((x) => `<div class="item"><div class="ico demo">${icon('video')}</div><div class="grow"><div class="ttl">${esc(x.lead_company || x.title)}</div><div class="meta">${relDay(ymd(new Date(x.start_at)))} · ${new Date(x.start_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${x.invite_sent_at ? ' · invite sent' : ' · <b style="color:var(--warn)">invite not sent</b>'}</div></div></div>`).join('')}</div></div>` : ''}
        </div>
      </div>`;

    bars(root.querySelector('[data-c=trend]'), d.trend.map((w, i) => ({
      label: i === d.trend.length - 1 ? 'This wk' : fdate(w.week, { month: 'short' }),
      value: w.count,
      tip: `<b>Week of ${fdate(w.week)}</b> · ${w.count} visit${w.count === 1 ? '' : 's'}${w.count >= t.weeklyVisits ? ' ✓' : ''}`,
    })), { target: t.weeklyVisits, height: 180, hitTarget: true, valueLabels: 'last' });

    root.onclick = async (e) => {
      const g = e.target.closest('[data-go]');
      if (g) return go(g.dataset.go);
      const done = e.target.closest('[data-done]');
      if (done) { done.classList.add('on'); return toggleFollowup(done.dataset.done, true); }
      const sn = e.target.closest('[data-snooze]');
      if (sn) return snooze(sn.dataset.snooze, 1);
      const l = e.target.closest('[data-lead]');
      if (l && !e.target.closest('a,button')) openLead(Number(l.dataset.lead));
    };
  },
};
