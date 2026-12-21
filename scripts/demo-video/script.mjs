// Narration + on-screen actions for each scene. `at(i)` waits until sentence i starts.
const wed = () => {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 2);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const soft = async (fn) => { try { await fn(); } catch (e) { console.warn('  (skipped)', e.message); } };

export const SCENES = [
  {
    id: '01-intro', mode: 'card',
    card: { title: 'Sales Navigator', sub: 'A three-minute walkthrough for the field sales team' },
    say: [
      'Welcome to Panacea Bioedge Sales Navigator.',
      'It helps you plan your week, check in at every visit, follow up on time, and see your progress at a glance.',
      "Here's how a typical week works.",
    ],
  },
  {
    id: '02-today', mode: 'desktop',
    setup: async (h) => { await h.go('#/'); await h.scroll(0); },
    say: [
      'Every day starts on the Today screen.',
      'Two rings track your targets: three field visits this week, and two new partners this month.',
      'Gentle nudges flag what needs attention, like an overdue follow-up or a quiet lead, each with a one-click fix.',
      "And your agenda lists today's visits, calls and demos, in order.",
    ],
    async act(h, { at }) {
      await h.moveTo(620, 230, 900);
      await at(1);
      await h.point('.card.kpi', { index: 0 });
      await h.sleep(1600);
      await h.point('.card.kpi', { index: 1 });
      await at(2);
      await h.point('.nudge', { index: 0 });
      await h.sleep(1500);
      await h.point('.nudge', { index: 2 });
      await h.sleep(1200);
      await h.point('.nudge .btn', { index: 2 });
      await at(3);
      await h.point('.card-h h3', { text: "Today's agenda" });
      await h.sleep(900);
      await soft(() => h.point('.item .ttl', { index: 0 }));
      await h.sleep(700);
      await soft(() => h.point('.item .ttl', { index: 1 }));
    },
  },
  {
    id: '03-plan', mode: 'desktop',
    setup: async (h) => { await h.scroll(0); },
    say: [
      'On Monday, open your Week plan.',
      "Add each prospect you'll visit. Pick a lead or type a new name, then choose the day, the time and the purpose.",
      'Anything added later in the week is tagged as unplanned automatically, so your plan always shows what really happened.',
    ],
    async act(h, { at }) {
      await h.click('.nav a[data-nav="#/plan"]', { after: 900 });
      await at(1);
      await h.click('[data-add]', { after: 600 });
      await h.type('.sheet input[name=lead]', 'Apex Diagnostics', { delay: 28 });
      await h.click('.sheet input[name=planned_date]', { after: 60, ms: 380 });
      await h.setValue('.sheet input[name=planned_date]', wed());
      await h.click('.sheet input[name=planned_time]', { after: 60, ms: 380 });
      await h.setValue('.sheet input[name=planned_time]', '14:30');
      await h.click('.sheet [data-chips=purpose] .chip', { text: 'Proposal', ms: 380 });
      await h.click('.sheet [data-submit]', { after: 800, ms: 420 });
      await at(2);
      await soft(() => h.point('.pcard.unplanned'));
      await h.sleep(1200);
      await soft(() => h.point('.pcard', { text: 'Apex' }));
    },
  },
  {
    id: '04-checkin', mode: 'mobile',
    panel: { eyebrow: 'On your phone', title: 'Check in from<br>the field', points: ['One tap captures time and location', 'Log the visit in under a minute', 'Lead, plan and follow-up update automatically'] },
    setup: async (h) => { await h.go('#/checkin', 1300); await h.scroll(0); },
    say: [
      'Out in the field, Sales Navigator lives on your phone.',
      "When you arrive, pick today's planned visit and tap Check in. Your time and location are captured in one tap.",
      'When the meeting ends, capture it in under a minute: who you met, how it went, one key takeaway, and the next step with a follow-up date.',
      'You can even dictate your notes.',
      'Tap Check out, and the lead, your weekly plan and a follow-up reminder are all updated for you.',
    ],
    async act(h, { at }) {
      await at(1);
      await h.click('[data-pick]', { index: 0, after: 600 });
      await h.click('[data-checkin]', { after: 1800 });
      await at(2);
      await h.point('[name=contact_name]', { ms: 400 });
      await h.sleep(500);
      await h.click('[data-chips=outcome] .chip[data-v=positive]', { ms: 450 });
      await h.type('[name=takeaway]', 'Wants a 3-month pilot; needs pricing for 2 labs', { delay: 38, ms: 450 });
      await h.type('[name=next_step]', 'Send pilot proposal', { delay: 40, ms: 450 });
      await h.click('[data-setdate=follow_up_date]', { index: 1, ms: 450 });
      await at(3);
      await soft(() => h.point('[data-dictate]', { index: 0, ms: 500 }));
      await at(4);
      await h.click('[data-checkout]', { ms: 700, after: 1500 });
    },
  },
  {
    id: '05-leads', mode: 'desktop',
    setup: async (h) => { await h.page.evaluate(() => localStorage.setItem('rsg-leads-view', 'board')); await h.go('#/leads?view=board', 1300); await h.scroll(0); },
    say: [
      'Every prospect lives in Leads.',
      'The board shows your whole pipeline by stage, with the deal value and next step on every card.',
      'Open a lead for its full history, and call, WhatsApp or email in one tap.',
      'Moving a deal forward is a single click.',
    ],
    async act(h, { at }) {
      await h.point('.nav a[data-nav="#/leads"]');
      await at(1);
      await h.point('[data-col=contacted] .kcol-h');
      await h.sleep(500);
      await h.point('[data-col=qualified] .kcol-h');
      await h.sleep(500);
      await h.point('[data-col=demo] .kcol-h');
      await h.sleep(500);
      await h.point('[data-col=qualified] .kcard', { index: 0 });
      await at(2);
      await h.click('[data-col=qualified] .kcard', { index: 0, after: 1200 });
      await soft(() => h.point('.drawer a[href^="tel:"]'));
      await h.sleep(500);
      await soft(() => h.point('.drawer a[href*="wa.me"]'));
      await h.sleep(400);
      await soft(() => h.point('.drawer .timeline'));
      await at(3);
      await h.click('.drawer [data-stage=demo]', { after: 1300 });
    },
  },
  {
    id: '06-demo', mode: 'desktop',
    say: [
      'When a lead is ready, schedule a demo right from it.',
      'Demos are virtual by default. The product team and the admin are invited automatically, so the Teams recording is always available.',
      'After the demo, one tap records whether it happened, and whether the recording is in Teams.',
    ],
    async act(h, { at }) {
      await h.click('.drawer [data-a=demo]', { after: 700 });
      await at(1);
      await h.scroll(2000, '.sheet .sheet-b');
      await h.point('.sheet [name=product_emails]', { ms: 450 });
      await h.sleep(500);
      await h.point('.sheet label.toggle', { ms: 400 });
      await h.sleep(400);
      await h.click('.sheet [data-submit]', { after: 700, ms: 420 });
      await soft(async () => { await h.click('.sheet [data-yes]', { after: 800, ms: 400 }); await h.point('.sheet a[download]', { ms: 400 }); await h.sleep(400); await h.page.keyboard.press('Escape'); await h.sleep(300); });
      await at(2);
      await h.go('#/demos', 1000);
      await h.click('[data-outcome]', { index: 0, after: 600 });
      await h.click('.sheet [data-chips=status] .chip[data-v=held]', { ms: 400 });
      await h.click('.sheet label.toggle', { index: 0, ms: 380 });
      await h.click('.sheet label.toggle', { index: 1, ms: 380 });
      await h.click('.sheet [data-submit]', { after: 700, ms: 400 });
    },
  },
  {
    id: '07-followups', mode: 'desktop',
    say: [
      'Follow-ups are created from every next step. Tick them off as you go, or move them to tomorrow.',
      'Cold emails, LinkedIn messages and calls are logged in a single line, and your reply rate updates as responses come in.',
    ],
    async act(h, { at }) {
      await h.go('#/followups', 1100);
      await h.click('[data-toggle]', { index: 0, after: 900 });
      await soft(() => h.point('[data-snooze]', { index: 0 }));
      await at(1);
      await h.go('#/outreach', 1100);
      await h.click('[data-ch] [data-v=linkedin]', { after: 300 });
      await h.type('[data-quick] input[name=person]', 'Dr. Kavita Rao', { delay: 40 });
      await h.type('[data-quick] input[name=company]', 'Zenith Orthopaedics', { delay: 40 });
      await h.page.keyboard.press('Enter');
      await h.sleep(900);
      await h.point('.card.kpi', { index: 1 });
    },
  },
  {
    id: '08-partners-expenses', mode: 'desktop',
    say: [
      'Partners tracks your monthly goal of two new partners, and who is closest to signing.',
      'Expenses take seconds. Snap the receipt on your phone, and mileage is calculated from the kilometres you drive.',
      'At month end, submit all your drafts in one click.',
    ],
    async act(h, { at }) {
      await h.go('#/partners', 1000);
      await h.point('.ring');
      await h.sleep(600);
      await soft(() => h.point('.tbl .badge', { text: 'Signed' }));
      await at(1);
      await h.go('#/expenses', 1000);
      await h.click('[data-new]', { after: 600 });
      await h.click('.sheet [data-chips=category] .chip[data-v="Mileage"]', { ms: 420 });
      await h.type('.sheet [name=km]', '42', { delay: 80, ms: 400 });
      await h.point('.sheet .drop-zone', { ms: 400 });
      await h.sleep(400);
      await h.click('.sheet [data-submit]', { after: 700, ms: 420 });
      await at(2);
      await soft(async () => { await h.click('[data-submit-all]', { after: 700 }); await h.click('.sheet [data-yes]', { after: 900 }); });
    },
  },
  {
    id: '09-insights', mode: 'desktop',
    say: [
      'Insights shows how your funnel converts, which sources and channels work best, and where your biggest deals are.',
      'Click any stage to see the leads behind it.',
      'Your manager sees the same live picture, without having to ask for reports.',
    ],
    async act(h, { at }) {
      await h.go('#/insights', 1300);
      await h.point('.funnel-row', { index: 2 });
      await h.sleep(600);
      await h.scroll(560);
      await h.sleep(900);
      await h.scroll(1150);
      await h.sleep(700);
      await h.scroll(0);
      await at(1);
      await h.page.evaluate(() => localStorage.setItem('rsg-leads-view', 'list'));
      await h.click('.funnel-row', { index: 4, after: 1300 });
      await at(2);
      await soft(() => h.point('tr[data-lead]', { index: 0 }));
    },
  },
  {
    id: '10-search', mode: 'desktop',
    say: [
      'Press Command K anywhere to find any lead, partner or note in seconds.',
      "And add the app to your phone's home screen, so check-in is always one tap away.",
    ],
    async act(h, { at }) {
      await h.go('#/', 1000);
      await h.point('[data-search]');
      await h.page.keyboard.down('Meta');
      await h.page.keyboard.press('k');
      await h.page.keyboard.up('Meta');
      await h.sleep(400);
      await h.page.keyboard.type('apex', { delay: 120 });
      await h.sleep(1300);
      await h.page.keyboard.press('ArrowDown');
      await at(1);
      await h.page.keyboard.press('Escape');
      await h.sleep(300);
      await h.point('.hero .btn', { text: 'Check in' });
    },
  },
  {
    id: '11-outro', mode: 'card',
    card: { title: 'Plan the week.<br>Own the <em style="color:#f5b456">field</em>.', sub: 'Panacea Bioedge · Sales Navigator' },
    say: ['Plan the week, own the field. Happy selling!'],
  },
];
