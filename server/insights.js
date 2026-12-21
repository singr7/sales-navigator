// Dashboard + analytics computations. Everything is scoped by an owner filter
// so the same numbers serve the sales executive (own data) and the admin
// (whole team, or one person).
const { ymd, addDays, weekStart, monthStart, nextMonthStart, daysBetween, localDateOf } = require('./util');

const STAGES = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'won'];
const STAGE_LABEL = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', demo: 'Demo', proposal: 'Proposal', won: 'Won', lost: 'Lost' };
const STAGE_PROB = { new: 10, contacted: 20, qualified: 40, demo: 60, proposal: 75, won: 100, lost: 0 };
const OPEN_STAGES = ['new', 'contacted', 'qualified', 'demo', 'proposal'];

function scopeOf(ownerId, alias = '') {
  const col = (alias ? alias + '.' : '') + 'owner_id';
  return ownerId ? { w: `${col} = ?`, p: [ownerId] } : { w: '1=1', p: [] };
}

function targets(settings) {
  return {
    weeklyVisits: Number(settings.weekly_visit_target || 3),
    monthlyPartners: Number(settings.monthly_partner_target || 2),
  };
}

function dashboard(db, { ownerId, settings, user }) {
  const s = scopeOf(ownerId);
  const today = ymd();
  const wk = weekStart(today);
  const wkEnd = addDays(wk, 6);
  const mStart = monthStart(today);
  const mEnd = nextMonthStart(today);
  const t = targets(settings);
  const dow = (new Date().getDay() + 6) % 7; // 0 = Mon

  // ---- week: visits & plan ----
  const visitsWeek = db.val(`SELECT COUNT(*) FROM visits WHERE ${s.w} AND status='completed' AND visit_date BETWEEN ? AND ?`, [...s.p, wk, wkEnd]);
  const plans = db.all(
    `SELECT p.*, l.company AS lead_company FROM plans p LEFT JOIN leads l ON l.id = p.lead_id
     WHERE ${scopeOf(ownerId, 'p').w} AND p.week_start = ? ORDER BY p.planned_date, COALESCE(p.planned_time,'99')`,
    [...s.p, wk]
  );
  const plannedCount = plans.filter((p) => !p.unplanned && p.status !== 'cancelled').length;
  const unplannedCount = plans.filter((p) => p.unplanned).length;
  const plannedOpen = plans.filter((p) => p.status === 'planned');
  const overduePlans = plannedOpen.filter((p) => p.planned_date < today);

  // ---- month: partners ----
  const partnersMonth = db.all(
    `SELECT id, name, deal_size, onboarded_at FROM partners WHERE ${s.w} AND stage='onboarded' AND onboarded_at >= ? AND onboarded_at < ? ORDER BY onboarded_at`,
    [...s.p, mStart, mEnd]
  );
  const partnersInFlight = db.val(`SELECT COUNT(*) FROM partners WHERE ${s.w} AND stage IN ('talks','signed')`, s.p);

  // ---- pipeline ----
  const byStageRows = db.all(
    `SELECT stage, COUNT(*) AS count, COALESCE(SUM(deal_size),0) AS value,
            COALESCE(SUM(deal_size * COALESCE(probability, CASE stage
              WHEN 'new' THEN 10 WHEN 'contacted' THEN 20 WHEN 'qualified' THEN 40 WHEN 'demo' THEN 60 WHEN 'proposal' THEN 75 ELSE 0 END) / 100.0),0) AS weighted
     FROM leads WHERE ${s.w} GROUP BY stage`,
    s.p
  );
  const byStage = [...STAGES, 'lost'].map((st) => {
    const r = byStageRows.find((x) => x.stage === st) || { count: 0, value: 0, weighted: 0 };
    return { stage: st, label: STAGE_LABEL[st], count: r.count, value: r.value, weighted: r.weighted };
  });
  const open = byStage.filter((x) => OPEN_STAGES.includes(x.stage));
  const pipelineValue = open.reduce((a, b) => a + b.value, 0);
  const weighted = open.reduce((a, b) => a + b.weighted, 0);
  const openCount = open.reduce((a, b) => a + b.count, 0);
  const wonMonth = db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(deal_size),0) AS v FROM leads WHERE ${s.w} AND stage='won' AND won_at >= ? AND won_at < ?`, [...s.p, mStart, mEnd]);

  // ---- funnel (max stage reached, all-time) ----
  const funnel = STAGES.map((st, i) => ({
    stage: st,
    label: STAGE_LABEL[st],
    count: db.val(`SELECT COUNT(*) FROM leads WHERE ${s.w} AND max_stage >= ?`, [...s.p, i]),
  }));

  // ---- follow-ups ----
  const followups = db.all(
    `SELECT f.*, l.company AS lead_company FROM followups f LEFT JOIN leads l ON l.id=f.lead_id
     WHERE ${scopeOf(ownerId, 'f').w} AND f.done_at IS NULL AND f.due_date <= ? ORDER BY f.due_date, COALESCE(f.due_time,'99') LIMIT 50`,
    [...s.p, addDays(today, 1)]
  );
  const overdueFollowups = followups.filter((f) => f.due_date < today);

  // ---- demos ----
  const demosUpcoming = db.all(
    `SELECT d.*, l.company AS lead_company FROM demos d LEFT JOIN leads l ON l.id=d.lead_id
     WHERE ${scopeOf(ownerId, 'd').w} AND d.status='scheduled' AND d.start_at >= ? ORDER BY d.start_at LIMIT 10`,
    [...s.p, new Date(Date.now() - 2 * 3600e3).toISOString()]
  );
  const demosNeedOutcome = db.all(
    `SELECT d.id, d.title, d.start_at, d.duration_min FROM demos d WHERE ${scopeOf(ownerId, 'd').w} AND d.status='scheduled' AND d.start_at < ?`,
    [...s.p, new Date(Date.now() - 60 * 60e3).toISOString()]
  );
  const demosWeek = db.val(`SELECT COUNT(*) FROM demos WHERE ${s.w} AND status != 'cancelled' AND substr(start_at,1,10) BETWEEN ? AND ?`, [...s.p, wk, wkEnd]);

  // ---- agenda: today + tomorrow ----
  const todayDemos = demosUpcoming.filter((d) => localDateOf(d.start_at) === today);
  const agenda = [
    ...plans
      .filter((p) => p.planned_date === today && p.status === 'planned')
      .map((p) => ({ type: 'visit', time: p.planned_time || '', title: p.lead_company || p.title, sub: p.purpose || 'Field visit', id: p.id, lead_id: p.lead_id })),
    ...followups
      .filter((f) => f.due_date === today)
      .map((f) => ({ type: 'followup', time: f.due_time || '', title: f.title, sub: f.lead_company || f.kind, id: f.id, lead_id: f.lead_id })),
    ...todayDemos.map((d) => {
      const dt = new Date(d.start_at);
      return { type: 'demo', time: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`, title: d.title, sub: (d.mode === 'virtual' ? 'Virtual demo' : 'In-person demo') + (d.lead_company ? ' · ' + d.lead_company : ''), id: d.id, lead_id: d.lead_id, link: d.meeting_link };
    }),
  ].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));

  // ---- active check-in ----
  const activeVisit = db.get(`SELECT * FROM visits WHERE ${s.w} AND status='active' ORDER BY checkin_at DESC LIMIT 1`, s.p);

  // ---- outreach (this week) ----
  const outWeek = db.get(
    `SELECT COUNT(*) AS sent,
            SUM(CASE WHEN status IN ('replied','interested','meeting','not_interested') THEN 1 ELSE 0 END) AS replied,
            SUM(CASE WHEN status='meeting' THEN 1 ELSE 0 END) AS meetings
     FROM outreach WHERE ${s.w} AND sent_date BETWEEN ? AND ?`,
    [...s.p, wk, wkEnd]
  );
  const outDue = db.val(`SELECT COUNT(*) FROM outreach WHERE ${s.w} AND status='sent' AND follow_up_date IS NOT NULL AND follow_up_date <= ?`, [...s.p, today]);

  // ---- visits trend (8 weeks) + streak ----
  const trend = [];
  for (let i = 7; i >= 0; i--) {
    const ws = addDays(wk, -7 * i);
    const n = db.val(`SELECT COUNT(*) FROM visits WHERE ${s.w} AND status='completed' AND visit_date BETWEEN ? AND ?`, [...s.p, ws, addDays(ws, 6)]);
    trend.push({ week: ws, count: n });
  }
  let streak = 0;
  for (let i = trend.length - 2; i >= 0; i--) {
    if (trend[i].count >= t.weeklyVisits) streak++;
    else break;
  }
  if (visitsWeek >= t.weeklyVisits) streak++;

  // ---- stale leads ----
  const staleLeads = db.all(
    `SELECT id, company, stage, deal_size, COALESCE(last_touch_at, created_at) AS touched FROM leads
     WHERE ${s.w} AND stage IN ('new','contacted','qualified','demo','proposal') AND COALESCE(last_touch_at, created_at) < ?
     ORDER BY deal_size DESC NULLS LAST LIMIT 5`,
    [...s.p, new Date(Date.now() - 14 * 86400e3).toISOString()]
  );
  const leadsNoNext = db.val(
    `SELECT COUNT(*) FROM leads l WHERE ${scopeOf(ownerId, 'l').w} AND l.stage IN ('contacted','qualified','demo','proposal')
     AND NOT EXISTS (SELECT 1 FROM followups f WHERE f.lead_id=l.id AND f.done_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM demos d WHERE d.lead_id=l.id AND d.status='scheduled')`,
    s.p
  );

  // ---- expenses ----
  const exp = db.get(
    `SELECT COALESCE(SUM(amount),0) AS total, SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END) AS drafts,
            SUM(CASE WHEN receipt_file IS NULL AND category != 'Mileage' THEN 1 ELSE 0 END) AS noReceipt
     FROM expenses WHERE ${s.w} AND exp_date >= ? AND exp_date < ?`,
    [...s.p, mStart, mEnd]
  );

  // ---- recent insights ----
  const insights = db.all(
    `SELECT v.id, v.company, v.lead_id, v.takeaway, v.outcome, v.visit_date FROM visits v
     WHERE ${scopeOf(ownerId, 'v').w} AND v.status='completed' AND v.takeaway IS NOT NULL AND v.takeaway != ''
     ORDER BY v.visit_date DESC, v.id DESC LIMIT 6`,
    s.p
  );

  // ---- nudges: supportive, specific, actionable ----
  const nudges = [];
  const remainingVisits = Math.max(0, t.weeklyVisits - visitsWeek);
  if (activeVisit) {
    nudges.push({ level: 'live', icon: 'pin', title: `You're checked in at ${activeVisit.company}`, body: 'Check out when you leave — capture the takeaway while it is fresh.', action: { label: 'Open visit', href: '#/checkin' } });
  }
  if (plans.filter((p) => !p.unplanned).length === 0) {
    nudges.push({ level: 'warn', icon: 'calendar', title: 'No plan for this week yet', body: `Five minutes now saves hours later. Line up ${t.weeklyVisits} visits to hit your target.`, action: { label: 'Plan my week', href: '#/plan' } });
  } else if (plannedCount < t.weeklyVisits) {
    nudges.push({ level: 'info', icon: 'calendar', title: `Plan has ${plannedCount} of ${t.weeklyVisits} visits`, body: 'Add one more prospect to give yourself a buffer.', action: { label: 'Add a visit', href: '#/plan' } });
  }
  if (overduePlans.length) {
    nudges.push({ level: 'warn', icon: 'clock', title: `${overduePlans.length} planned visit${overduePlans.length > 1 ? 's' : ''} slipped`, body: 'Log it if it happened, or move it to another day — no judgement, just keep the plan honest.', action: { label: 'Review plan', href: '#/plan' } });
  }
  if (overdueFollowups.length) {
    nudges.push({ level: 'warn', icon: 'bell', title: `${overdueFollowups.length} follow-up${overdueFollowups.length > 1 ? 's' : ''} overdue`, body: 'A quick call or message keeps the momentum going.', action: { label: 'Clear them', href: '#/followups' } });
  }
  if (demosNeedOutcome.length) {
    nudges.push({ level: 'info', icon: 'video', title: `${demosNeedOutcome.length} demo${demosNeedOutcome.length > 1 ? 's need' : ' needs'} an outcome`, body: 'Did it happen? Is the Teams recording available? One tap to confirm.', action: { label: 'Update demos', href: '#/demos' } });
  }
  if (staleLeads.length) {
    nudges.push({ level: 'info', icon: 'leaf', title: `${staleLeads.length} lead${staleLeads.length > 1 ? 's' : ''} going quiet`, body: `${staleLeads[0].company}${staleLeads.length > 1 ? ' and others have' : ' has'} had no touch in 2+ weeks.`, action: { label: 'See leads', href: '#/leads?stale=1' } });
  }
  if (leadsNoNext > 0) {
    nudges.push({ level: 'info', icon: 'arrow', title: `${leadsNoNext} active lead${leadsNoNext > 1 ? 's have' : ' has'} no next step`, body: 'Every active lead deserves a date. Add a follow-up or a demo.', action: { label: 'Fix next steps', href: '#/leads?nonext=1' } });
  }
  if (outDue) {
    nudges.push({ level: 'info', icon: 'send', title: `${outDue} outreach follow-up${outDue > 1 ? 's' : ''} due`, body: 'Most replies come after the second touch.', action: { label: 'Open outreach', href: '#/outreach' } });
  }
  if (exp.drafts > 0 || exp.noReceipt > 0) {
    const bits = [];
    if (exp.drafts) bits.push(`${exp.drafts} draft${exp.drafts > 1 ? 's' : ''} to submit`);
    if (exp.noReceipt) bits.push(`${exp.noReceipt} without receipt`);
    nudges.push({ level: 'quiet', icon: 'receipt', title: 'Expenses to tidy', body: bits.join(' · '), action: { label: 'Expenses', href: '#/expenses' } });
  }
  // Pace-aware, encouraging message for the week
  if (visitsWeek >= t.weeklyVisits) {
    nudges.unshift({ level: 'good', icon: 'spark', title: `Weekly target hit — ${visitsWeek} visits`, body: streak > 1 ? `That's ${streak} weeks in a row. Great rhythm.` : 'Anything extra this week is pure upside.' });
  } else if (dow >= 3 && remainingVisits > 0 && plannedOpen.length < remainingVisits) {
    nudges.push({ level: 'warn', icon: 'target', title: `${remainingVisits} visit${remainingVisits > 1 ? 's' : ''} to go this week`, body: `Only ${plannedOpen.length} still planned. A warm lead nearby could close the gap.`, action: { label: 'Add visit', href: '#/plan' } });
  }
  const daysLeftMonth = daysBetween(today, mEnd);
  if (partnersMonth.length < t.monthlyPartners && daysLeftMonth <= 10) {
    nudges.push({ level: 'info', icon: 'handshake', title: `${t.monthlyPartners - partnersMonth.length} partner${t.monthlyPartners - partnersMonth.length > 1 ? 's' : ''} to onboard · ${daysLeftMonth} days left`, body: partnersInFlight ? `${partnersInFlight} partner${partnersInFlight > 1 ? 's are' : ' is'} in talks or signed — push one over the line.` : 'Start a partner conversation this week.', action: { label: 'Partners', href: '#/partners' } });
  }

  return {
    today, weekStart: wk, weekEnd: wkEnd, dow,
    targets: t,
    week: { visits: visitsWeek, planned: plannedCount, unplanned: unplannedCount, open: plannedOpen.length, demos: demosWeek, plans },
    month: { partners: partnersMonth, partnersInFlight, wonCount: wonMonth.n, wonValue: wonMonth.v, expenses: exp.total, daysLeft: daysLeftMonth },
    pipeline: { byStage, value: pipelineValue, weighted, open: openCount },
    funnel, agenda, followups, demosUpcoming, activeVisit, trend, streak,
    outreach: { sent: outWeek.sent || 0, replied: outWeek.replied || 0, meetings: outWeek.meetings || 0, due: outDue },
    staleLeads, insights, nudges,
  };
}

// Deeper analytics for the Insights page.
function analytics(db, { ownerId, days = 90, settings }) {
  const s = scopeOf(ownerId);
  const today = ymd();
  const from = addDays(today, -days);
  const fromIso = new Date(Date.now() - days * 86400e3).toISOString();

  const leadsCreated = db.val(`SELECT COUNT(*) FROM leads WHERE ${s.w} AND created_at >= ?`, [...s.p, fromIso]);
  const won = db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(deal_size),0) AS v, AVG(julianday(won_at) - julianday(created_at)) AS cycle FROM leads WHERE ${s.w} AND stage='won' AND won_at >= ?`, [...s.p, from]);
  const lost = db.val(`SELECT COUNT(*) FROM leads WHERE ${s.w} AND stage='lost' AND updated_at >= ?`, [...s.p, fromIso]);
  const visits = db.val(`SELECT COUNT(*) FROM visits WHERE ${s.w} AND status='completed' AND visit_date >= ?`, [...s.p, from]);
  const demosHeld = db.val(`SELECT COUNT(*) FROM demos WHERE ${s.w} AND status='held' AND start_at >= ?`, [...s.p, fromIso]);
  const expTotal = db.val(`SELECT COALESCE(SUM(amount),0) FROM expenses WHERE ${s.w} AND exp_date >= ?`, [...s.p, from]);

  // Funnel for leads created in range: share reaching each stage.
  const funnel = STAGES.map((st, i) => ({
    stage: st, label: STAGE_LABEL[st],
    count: db.val(`SELECT COUNT(*) FROM leads WHERE ${s.w} AND created_at >= ? AND max_stage >= ?`, [...s.p, fromIso, i]),
    value: db.val(`SELECT COALESCE(SUM(deal_size),0) FROM leads WHERE ${s.w} AND created_at >= ? AND max_stage >= ?`, [...s.p, fromIso, i]),
  }));

  const outcomes = db.all(`SELECT COALESCE(outcome,'unrated') AS outcome, COUNT(*) AS n FROM visits WHERE ${s.w} AND status='completed' AND visit_date >= ? GROUP BY 1`, [...s.p, from]);

  const sources = db.all(
    `SELECT COALESCE(NULLIF(source,''),'other') AS source, COUNT(*) AS leads,
            SUM(CASE WHEN stage='won' THEN 1 ELSE 0 END) AS won,
            COALESCE(SUM(CASE WHEN stage='won' THEN deal_size END),0) AS wonValue,
            COALESCE(SUM(CASE WHEN stage NOT IN ('won','lost') THEN deal_size END),0) AS openValue
     FROM leads WHERE ${s.w} AND created_at >= ? GROUP BY 1 ORDER BY leads DESC`,
    [...s.p, fromIso]
  );

  const outreach = db.all(
    `SELECT channel, COUNT(*) AS sent,
            SUM(CASE WHEN status IN ('replied','interested','meeting','not_interested') THEN 1 ELSE 0 END) AS replied,
            SUM(CASE WHEN status IN ('interested','meeting') THEN 1 ELSE 0 END) AS positive,
            SUM(CASE WHEN status='meeting' THEN 1 ELSE 0 END) AS meetings
     FROM outreach WHERE ${s.w} AND sent_date >= ? GROUP BY channel ORDER BY sent DESC`,
    [...s.p, from]
  );

  const expByCat = db.all(`SELECT category, COALESCE(SUM(amount),0) AS total FROM expenses WHERE ${s.w} AND exp_date >= ? GROUP BY category ORDER BY total DESC`, [...s.p, from]);

  // Won value by month (last 6 months)
  const wonByMonth = [];
  let m = monthStart(today);
  const months = [];
  for (let i = 0; i < 6; i++) {
    months.unshift(m);
    const d = new Date(m);
    d.setMonth(d.getMonth() - 1);
    m = ymd(d).slice(0, 7) + '-01';
  }
  for (const ms of months) {
    const r = db.get(`SELECT COUNT(*) AS n, COALESCE(SUM(deal_size),0) AS v FROM leads WHERE ${s.w} AND stage='won' AND won_at >= ? AND won_at < ?`, [...s.p, ms, nextMonthStart(ms)]);
    const p = db.val(`SELECT COUNT(*) FROM partners WHERE ${s.w} AND stage='onboarded' AND onboarded_at >= ? AND onboarded_at < ?`, [...s.p, ms, nextMonthStart(ms)]);
    wonByMonth.push({ month: ms, won: r.n, value: r.v, partners: p });
  }

  // Weekly activity (visits / outreach / demos) — last 12 weeks
  const wk = weekStart(today);
  const weekly = [];
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(wk, -7 * i);
    const we = addDays(ws, 6);
    weekly.push({
      week: ws,
      visits: db.val(`SELECT COUNT(*) FROM visits WHERE ${s.w} AND status='completed' AND visit_date BETWEEN ? AND ?`, [...s.p, ws, we]),
      outreach: db.val(`SELECT COUNT(*) FROM outreach WHERE ${s.w} AND sent_date BETWEEN ? AND ?`, [...s.p, ws, we]),
      demos: db.val(`SELECT COUNT(*) FROM demos WHERE ${s.w} AND status='held' AND substr(start_at,1,10) BETWEEN ? AND ?`, [...s.p, ws, we]),
    });
  }

  const topDeals = db.all(
    `SELECT id, company, stage, deal_size, expected_close, temperature, COALESCE(last_touch_at, created_at) AS touched
     FROM leads WHERE ${s.w} AND stage IN ('new','contacted','qualified','demo','proposal') AND deal_size IS NOT NULL
     ORDER BY deal_size DESC LIMIT 8`,
    s.p
  );

  const lostReasons = db.all(`SELECT COALESCE(NULLIF(lost_reason,''),'Not recorded') AS reason, COUNT(*) AS n FROM leads WHERE ${s.w} AND stage='lost' GROUP BY 1 ORDER BY n DESC LIMIT 6`, s.p);

  // Team view (admin, all users)
  let team = null;
  if (!ownerId) {
    team = db.all(`SELECT id, name, role FROM users WHERE active=1 ORDER BY name`).map((u) => {
      const ws = weekStart(today);
      return {
        id: u.id, name: u.name,
        visitsWeek: db.val(`SELECT COUNT(*) FROM visits WHERE owner_id=? AND status='completed' AND visit_date >= ?`, [u.id, ws]),
        visits: db.val(`SELECT COUNT(*) FROM visits WHERE owner_id=? AND status='completed' AND visit_date >= ?`, [u.id, from]),
        pipeline: db.val(`SELECT COALESCE(SUM(deal_size),0) FROM leads WHERE owner_id=? AND stage IN ('new','contacted','qualified','demo','proposal')`, [u.id]),
        won: db.val(`SELECT COALESCE(SUM(deal_size),0) FROM leads WHERE owner_id=? AND stage='won' AND won_at >= ?`, [u.id, from]),
        partners: db.val(`SELECT COUNT(*) FROM partners WHERE owner_id=? AND stage='onboarded' AND onboarded_at >= ?`, [u.id, monthStart(today)]),
      };
    }).filter((r) => r.visits || r.pipeline || r.won || r.partners || r.visitsWeek);
  }

  const closed = won.n + lost;
  return {
    days, from,
    kpis: {
      leadsCreated, visits, demosHeld, wonCount: won.n, wonValue: won.v,
      winRate: closed ? won.n / closed : null,
      cycleDays: won.cycle ? Math.round(won.cycle) : null,
      costPerVisit: visits ? expTotal / visits : null,
      expTotal,
    },
    funnel, outcomes, sources, outreach, expByCat, wonByMonth, weekly, topDeals, lostReasons, team,
    targets: targets(settings),
  };
}

module.exports = { dashboard, analytics, STAGES, STAGE_PROB, STAGE_LABEL, OPEN_STAGES };
