// Shared create/edit flows used across screens. Each refreshes via realtime events.
import {
  api, esc, icon, formSheet, ok, fail, toast, ymd, addDays, fdate, ftime, relDay, money, stageBadge, STAGE_LABEL,
  resolveLead, invalidateLeads, leadsList, settings, state, ago, confirmBox, currencySymbol, mapLink, fileThumb, go,
} from './core.js';

export const OUTCOMES = [['positive', '👍 Went well', 'good'], ['neutral', '😐 Neutral', 'neutral'], ['negative', '👎 Not great', 'bad']];
const STAGE_OPTS = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'won', 'lost'].map((s) => [s, STAGE_LABEL[s]]);
const SOURCES = [['field', 'Field visit'], ['referral', 'Referral'], ['outreach', 'Outreach'], ['inbound', 'Inbound'], ['event', 'Event'], ['partner', 'Partner'], ['other', 'Other']];
export const CHANNELS = [['email', 'Email'], ['linkedin', 'LinkedIn'], ['call', 'Call'], ['whatsapp', 'WhatsApp'], ['other', 'Other']];
export const OUT_STATUS = [['sent', 'Sent'], ['replied', 'Replied'], ['interested', 'Interested'], ['meeting', 'Meeting booked'], ['not_interested', 'Not interested'], ['no_response', 'No response']];
export const PARTNER_STAGES = [['prospect', 'Prospect'], ['talks', 'In talks'], ['signed', 'Signed'], ['onboarded', 'Onboarded'], ['dropped', 'Dropped']];
export const PARTNER_TYPES = [['reseller', 'Reseller'], ['referral', 'Referral'], ['si', 'System integrator'], ['technology', 'Technology'], ['channel', 'Channel / distributor']];
export const cats = () => String(settings().expense_categories || '').split(',').map((s) => s.trim()).filter(Boolean);

// ------------------------------------------------------------------ visit capture (check-out and manual log)
export function captureFields({ lead, manual, visit }) {
  const f = [];
  if (manual) {
    f.push({ name: 'lead', label: 'Company / lead', type: 'lead', required: true, placeholder: 'Start typing…', value: lead?.company });
    f.push({ name: 'visit_date', label: 'Visit date', type: 'date', required: true, value: ymd() });
  }
  f.push(
    { name: 'contact_name', label: 'Who did you meet?', required: true, placeholder: 'Contact name', value: visit?.contact_name || lead?.contact_name },
    { name: 'contact_role', label: 'Their role', placeholder: 'e.g. Head of Ops', value: visit?.contact_role || lead?.contact_role },
    { name: 'contact_phone', label: 'Phone', type: 'tel', placeholder: '+91…', value: visit?.contact_phone || lead?.phone },
    { name: 'contact_email', label: 'Email', type: 'email', placeholder: 'name@company.com', value: visit?.contact_email || lead?.email },
    { name: 'outcome', label: 'How did it go?', type: 'chips', required: true, options: OUTCOMES, full: true },
    { name: 'takeaway', label: 'Key takeaway', type: 'textarea', required: true, rows: 2, full: true, dictate: true, placeholder: 'One or two lines: need, budget, timing, objections…' },
    { name: 'next_step', label: 'Next step', placeholder: 'e.g. Send pricing, book demo with CTO', full: true },
    { name: 'follow_up_date', label: 'Follow up on', type: 'date', quick: true, full: true },
    { name: 'no_next_step', label: 'No next step needed', type: 'toggle', full: true },
    { name: 'stage', label: 'Move lead to', type: 'chips', options: STAGE_OPTS.filter(([s]) => s !== 'new'), full: true, hint: lead ? `Currently <b>${STAGE_LABEL[lead.stage] || lead.stage}</b>. Leave unselected to keep it.` : 'Optional.' },
    { name: 'deal_size', label: `Estimated deal size (${currencySymbol()})`, type: 'number', placeholder: 'Optional', value: lead?.deal_size },
    { name: 'audio_file', label: 'Voice note', type: 'audio' },
    { name: 'notes', label: 'Other notes', type: 'textarea', rows: 2, full: true, dictate: true, placeholder: 'Optional details' }
  );
  return f;
}
export function checkCapture(v) {
  if (!v.contact_phone && !v.contact_email) throw new Error('Add a phone or email so you can follow up.');
  if (!v.no_next_step && !v.next_step) throw new Error('Add the next step — or switch on “No next step needed”.');
  if (!v.no_next_step && v.next_step && !v.follow_up_date) throw new Error('When should you follow up? Pick a date.');
}

export async function logVisit({ lead, plan } = {}) {
  return formSheet({
    title: 'Log a visit',
    intro: `<p class="muted" style="margin:0 0 12px">For visits you didn't check in to. Unplanned visits are added to this week's plan automatically.</p>`,
    fields: captureFields({ lead: lead || (plan && { company: plan.lead_company || plan.title }), manual: true }),
    values: plan ? { visit_date: plan.planned_date } : {},
    submit: 'Save visit',
    wide: true,
    async onSubmit(v) {
      checkCapture(v);
      const l = lead ? { lead_id: lead.id } : await resolveLead(v.lead);
      await api('/visits', { method: 'POST', body: { ...v, ...l, plan_id: plan?.id } });
      invalidateLeads();
      ok('Visit saved — nice work');
    },
  });
}

// ------------------------------------------------------------------ leads
export async function leadForm(lead = null, preset = {}) {
  return formSheet({
    title: lead ? 'Edit lead' : 'New lead',
    values: lead || { source: 'field', ...preset },
    wide: true,
    fields: [
      { name: 'company', label: 'Company', required: true, placeholder: 'Company name', full: true },
      { name: 'contact_name', label: 'Contact person', placeholder: 'Name' },
      { name: 'contact_role', label: 'Role', placeholder: 'e.g. Procurement head' },
      { name: 'phone', label: 'Phone', type: 'tel' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'city', label: 'City / area' },
      { name: 'industry', label: 'Industry' },
      { name: 'stage', label: 'Stage', type: 'select', options: STAGE_OPTS, blank: false, value: 'new' },
      { name: 'source', label: 'Source', type: 'select', options: SOURCES },
      { name: 'deal_size', label: `Deal size (${currencySymbol()})`, type: 'number' },
      { name: 'temperature', label: 'Temperature', type: 'chips', options: [['hot', '🔥 Hot'], ['warm', 'Warm'], ['cold', 'Cold']] },
      { name: 'expected_close', label: 'Expected close', type: 'date' },
      { name: 'probability', label: 'Win probability %', type: 'number', placeholder: 'Auto by stage', attrs: 'min="0" max="100"' },
      { name: 'lost_reason', label: 'Lost reason', placeholder: 'Only if lost', full: true },
      { name: 'address', label: 'Address', full: true },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, dictate: true },
    ],
    submit: lead ? 'Save' : 'Add lead',
    onDelete: lead ? async () => { await api(`/leads/${lead.id}`, { method: 'DELETE' }); invalidateLeads(); ok('Lead deleted'); closeDrawer(); } : null,
    async onSubmit(v) {
      const r = await api(lead ? `/leads/${lead.id}` : '/leads', { method: lead ? 'PATCH' : 'POST', body: v });
      invalidateLeads();
      ok(lead ? 'Lead updated' : 'Lead added');
      if (!lead) {
        toast(`Next step for ${r.company}?`, '', { action: 'Plan a visit', onAction: () => planForm(null, { lead: r }) });
      }
      return r;
    },
  });
}

// ------------------------------------------------------------------ plans
export async function planForm(plan = null, { date, lead } = {}) {
  return formSheet({
    title: plan ? 'Edit planned visit' : 'Plan a visit',
    values: plan ? { ...plan, lead: plan.lead_company || plan.title } : { planned_date: date || ymd(), lead: lead?.company },
    fields: [
      { name: 'lead', label: 'Who are you visiting?', type: 'lead', required: true, full: true, placeholder: 'Lead or prospect company' },
      { name: 'planned_date', label: 'Date', type: 'date', required: true },
      { name: 'planned_time', label: 'Time', type: 'time' },
      { name: 'purpose', label: 'Purpose', type: 'chips', full: true, options: [['Intro meeting', 'Intro'], ['Discovery', 'Discovery'], ['Product walkthrough', 'Walkthrough'], ['Proposal discussion', 'Proposal'], ['Negotiation', 'Negotiation'], ['Relationship', 'Relationship']] },
      ...(plan ? [{ name: 'status', label: 'Status', type: 'select', options: [['planned', 'Planned'], ['done', 'Done'], ['missed', 'Missed'], ['cancelled', 'Cancelled']], blank: false }] : []),
    ],
    submit: plan ? 'Save' : 'Add to plan',
    onDelete: plan ? async () => { await api(`/plans/${plan.id}`, { method: 'DELETE' }); ok('Removed from plan'); } : null,
    async onSubmit(v) {
      const l = await resolveLead(v.lead);
      let lead_id = l.lead_id;
      if (!lead_id && l.company) {
        const nl = await api('/leads', { method: 'POST', body: { company: l.company, source: 'field' } });
        lead_id = nl.id;
        invalidateLeads();
      }
      const body = { lead_id, title: l.company, planned_date: v.planned_date, planned_time: v.planned_time, purpose: v.purpose, ...(plan ? { status: v.status } : {}) };
      await api(plan ? `/plans/${plan.id}` : '/plans', { method: plan ? 'PATCH' : 'POST', body });
      ok(plan ? 'Plan updated' : 'Added to your week');
    },
  });
}

// ------------------------------------------------------------------ follow-ups
export async function followupForm(fu = null, { lead, partner } = {}) {
  return formSheet({
    title: fu ? 'Edit follow-up' : 'New follow-up',
    values: fu ? { ...fu, lead: fu.lead_company } : { due_date: addDays(ymd(), 1), kind: 'call', lead: lead?.company },
    fields: [
      { name: 'title', label: 'What needs doing?', required: true, full: true, placeholder: 'e.g. Share pricing deck with Anita', dictate: true },
      { name: 'kind', label: 'Type', type: 'chips', full: true, options: [['call', 'Call'], ['email', 'Email'], ['visit', 'Visit'], ['meeting', 'Meeting'], ['other', 'Other']] },
      { name: 'due_date', label: 'Due', type: 'date', required: true, quick: true },
      { name: 'due_time', label: 'Time', type: 'time' },
      ...(partner ? [] : [{ name: 'lead', label: 'Lead (optional)', type: 'lead', full: true }]),
    ],
    submit: fu ? 'Save' : 'Add follow-up',
    onDelete: fu ? async () => { await api(`/followups/${fu.id}`, { method: 'DELETE' }); ok('Deleted'); } : null,
    async onSubmit(v) {
      let lead_id = lead?.id ?? null;
      if (!partner && v.lead) {
        const l = await resolveLead(v.lead);
        lead_id = l.lead_id || (l.company ? (await api('/leads', { method: 'POST', body: { company: l.company, source: 'other' } })).id : null);
        invalidateLeads();
      }
      const body = { title: v.title, kind: v.kind || 'call', due_date: v.due_date, due_time: v.due_time, lead_id, partner_id: partner?.id ?? fu?.partner_id ?? null };
      await api(fu ? `/followups/${fu.id}` : '/followups', { method: fu ? 'PATCH' : 'POST', body });
      ok(fu ? 'Saved' : 'Follow-up added');
    },
  });
}
export async function toggleFollowup(id, done) {
  await api(`/followups/${id}`, { method: 'PATCH', body: { done } });
  if (done) toast('Done ✓', 'good', { action: 'Undo', onAction: () => api(`/followups/${id}`, { method: 'PATCH', body: { done: false } }) });
}
export async function snooze(id, days) {
  await api(`/followups/${id}`, { method: 'PATCH', body: { due_date: addDays(ymd(), days) } });
  ok(`Moved to ${relDay(addDays(ymd(), days)).toLowerCase()}`);
}

// ------------------------------------------------------------------ demos
const localDT = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export async function demoForm(demo = null, { lead } = {}) {
  const s = settings();
  const adminEmail = s.admin_email || '';
  const integ = state.meta.integrations;
  const intro = `<div class="note" style="margin-bottom:14px">${icon('video')} Product team and <b>${esc(adminEmail || 'the admin')}</b> are invited by default, so the Teams recording is available to the team. ${integ.teams ? 'A Teams meeting is created automatically when you send.' : integ.smtp ? 'Invites go out by email with a calendar attachment.' : 'Email isn’t set up on the server, so you’ll download the invite or send it from your mail app.'}</div>`;
  const def = new Date();
  def.setDate(def.getDate() + 2);
  def.setHours(11, 0, 0, 0);
  return formSheet({
    title: demo ? 'Edit demo' : 'Schedule a demo',
    intro,
    wide: true,
    values: demo
      ? { ...demo, lead: demo.lead_company, start_at: localDT(demo.start_at) }
      : { mode: 'virtual', duration_min: s.default_demo_minutes || 45, start_at: localDT(def), product_emails: s.product_team_emails, include_admin: true, lead: lead?.company, client_emails: lead?.email || '', title: lead ? `${s.company_name || 'Panacea Bioedge'} demo — ${lead.company}` : '' },
    fields: [
      { name: 'lead', label: 'Client', type: 'lead', required: true, placeholder: 'Lead company' },
      { name: 'title', label: 'Title', placeholder: 'Auto: Product demo — Company' },
      { name: 'start_at', label: 'Date & time', type: 'datetime-local', required: true },
      { name: 'duration_min', label: 'Duration (min)', type: 'chips', options: [['30', '30'], ['45', '45'], ['60', '60'], ['90', '90']] },
      { name: 'mode', label: 'Mode', type: 'chips', full: true, options: [['virtual', `${icon('video')} Virtual (Teams)`], ['in_person', `${icon('pin')} In person`]] },
      { name: 'meeting_link', label: 'Meeting link', placeholder: integ.teams ? 'Created automatically' : 'Paste Teams link (optional)', full: true },
      { name: 'location', label: 'Location (in person)', full: true },
      { name: 'client_emails', label: 'Client attendees', placeholder: 'emails, separated by commas', full: true },
      { name: 'product_emails', label: 'Product team', placeholder: 'emails, separated by commas', full: true, hint: 'Defaults from Settings so the product team can block time.' },
      { name: 'include_admin', label: `Include admin (${adminEmail || 'set in Settings'}) for recording access`, type: 'toggle', full: true },
      { name: 'agenda', label: 'Agenda / what they want to see', type: 'textarea', full: true, rows: 2, dictate: true },
    ],
    submit: demo ? 'Save' : 'Schedule',
    onDelete: demo ? async () => { await api(`/demos/${demo.id}`, { method: 'DELETE' }); ok('Demo deleted'); } : null,
    async onSubmit(v) {
      const l = await resolveLead(v.lead);
      let lead_id = l.lead_id;
      if (!lead_id && l.company) { lead_id = (await api('/leads', { method: 'POST', body: { company: l.company, source: 'other' } })).id; invalidateLeads(); }
      const body = {
        lead_id, title: v.title || `${s.company_name || 'Panacea Bioedge'} demo — ${l.company}`,
        start_at: new Date(v.start_at).toISOString(), duration_min: Number(v.duration_min || 45), mode: v.mode || 'virtual',
        meeting_link: v.meeting_link, location: v.location, client_emails: v.client_emails, product_emails: v.product_emails,
        include_admin: v.include_admin, agenda: v.agenda,
      };
      const r = await api(demo ? `/demos/${demo.id}` : '/demos', { method: demo ? 'PATCH' : 'POST', body });
      ok(demo ? 'Demo updated' : 'Demo scheduled');
      if (!demo || demo.invite_sent_at) setTimeout(() => sendInvite(r, { resend: !!demo }), 250);
    },
  });
}
export async function sendInvite(demo, { resend } = {}) {
  const integ = state.meta.integrations;
  const go_ = await confirmBox(
    `${resend ? 'Send the updated invite' : 'Send the invite now'} to the client, product team${demo.include_admin ? ' and admin' : ''}?${integ.teams ? ' A Teams meeting will be created.' : ''}`,
    { ok: integ.teams || integ.smtp ? 'Send invite' : 'Get invite' }
  );
  if (!go_) return;
  try {
    const r = await api(`/demos/${demo.id}/invite`, { method: 'POST' });
    if (r.fallback) return inviteFallback(demo, r.recipients);
    ok(`Invite sent to ${r.recipients.length} people via ${r.channel === 'teams' ? 'Teams' : 'email'}`);
  } catch (e) {
    fail(e);
  }
}
export function inviteFallback(demo, recipients) {
  const s = settings();
  const subj = encodeURIComponent(demo.title);
  const when = new Date(demo.start_at).toLocaleString(s.locale || 'en-IN', { dateStyle: 'full', timeStyle: 'short' });
  const body = encodeURIComponent(`Hi all,\n\nInviting you to: ${demo.title}\nWhen: ${when} (${demo.duration_min} min)\n${demo.mode === 'virtual' ? `Join: ${demo.meeting_link || 'Teams link to follow'}` : `Where: ${demo.location || ''}`}\n\n${demo.agenda ? 'Agenda:\n' + demo.agenda + '\n\n' : ''}The calendar invite is attached.\n\nThanks`);
  formSheet({
    title: 'Send the invite',
    intro: `<p class="muted" style="margin-top:0">Download the calendar invite (.ics) and attach it in Outlook/Teams, or open a pre-filled email. Recipients: <b>${esc(recipients.join(', '))}</b></p>
      <div class="col">
        <a class="btn ghost" href="/api/demos/${demo.id}/ics" download>${icon('download')} Download invite (.ics)</a>
        <a class="btn ghost" href="mailto:${recipients.map(encodeURIComponent).join(',')}?subject=${subj}&body=${body}">${icon('mail')} Open in mail app</a>
        <button class="btn ghost" type="button" data-copy>${icon('copy')} Copy attendee list</button>
      </div>`,
    fields: [],
    submit: 'Mark as sent',
    async onSubmit() {
      await api(`/demos/${demo.id}/mark-sent`, { method: 'POST' });
      ok('Marked as sent');
    },
  }).then((sh) => {
    sh.el.querySelector('[data-copy]').onclick = () => navigator.clipboard?.writeText(recipients.join(', ')).then(() => ok('Copied'));
  });
}
export async function demoOutcome(demo) {
  return formSheet({
    title: 'How did the demo go?',
    values: { status: demo.status === 'scheduled' ? '' : demo.status, recording_available: demo.recording_available, recording_shared: demo.recording_shared, outcome_note: demo.outcome_note },
    fields: [
      { name: 'status', label: 'Did it happen?', type: 'chips', required: true, full: true, options: [['held', '✓ Held', 'good'], ['no_show', 'No-show', 'bad'], ['cancelled', 'Cancelled', 'neutral']] },
      { name: 'recording_available', label: 'Recording available in Teams', type: 'toggle', full: true },
      { name: 'recording_shared', label: 'Recording shared with admin', type: 'toggle', full: true },
      { name: 'outcome_note', label: 'Outcome / feedback', type: 'textarea', full: true, rows: 2, dictate: true, placeholder: 'What resonated? Any objections?' },
      { name: 'followup', label: 'Next follow-up', type: 'date', quick: true, full: true },
    ],
    submit: 'Save outcome',
    async onSubmit(v) {
      await api(`/demos/${demo.id}`, { method: 'PATCH', body: { status: v.status, recording_available: v.recording_available, recording_shared: v.recording_shared, outcome_note: v.outcome_note } });
      if (v.followup) await api('/followups', { method: 'POST', body: { title: `Post-demo follow-up: ${demo.lead_company || demo.title}`, kind: 'call', due_date: v.followup, lead_id: demo.lead_id } });
      ok('Demo updated');
      if (v.status === 'held' && demo.lead_id) toast('Move the lead to Proposal?', '', { action: 'Move', onAction: () => api(`/leads/${demo.lead_id}`, { method: 'PATCH', body: { stage: 'proposal' } }).then(() => ok('Moved to Proposal')) });
    },
  });
}

// ------------------------------------------------------------------ expenses
export async function expenseForm(exp = null, { lead } = {}) {
  const rate = Number(settings().mileage_rate || 0);
  const s = await formSheet({
    title: exp ? 'Edit expense' : 'Add expense',
    values: exp ? { ...exp, lead: exp.lead_company } : { exp_date: ymd(), lead: lead?.company },
    fields: [
      { name: 'category', label: 'Category', type: 'chips', required: true, full: true, options: cats().map((c) => [c, esc(c)]) },
      { name: 'amount', label: `Amount (${currencySymbol()})`, type: 'number', placeholder: '0' },
      { name: 'km', label: `Distance km${rate ? ` (× ${rate}/km)` : ''}`, type: 'number', placeholder: 'For mileage' },
      { name: 'exp_date', label: 'Date', type: 'date', required: true },
      { name: 'merchant', label: 'Merchant / vendor', placeholder: 'Optional' },
      { name: 'receipt_file', label: 'Receipt', type: 'file', capture: true, full: true },
      { name: 'lead', label: 'Related lead', type: 'lead', full: true, hint: 'Optional — helps with cost per deal.' },
      { name: 'note', label: 'Note', full: true, placeholder: 'Optional' },
      ...(exp ? [{ name: 'status', label: 'Status', type: 'select', blank: false, options: [['draft', 'Draft'], ['submitted', 'Submitted'], ['approved', 'Approved'], ['reimbursed', 'Reimbursed'], ['rejected', 'Rejected']] }] : []),
    ],
    submit: exp ? 'Save' : 'Add expense',
    onDelete: exp ? async () => { await api(`/expenses/${exp.id}`, { method: 'DELETE' }); ok('Expense deleted'); } : null,
    async onSubmit(v) {
      if (v.category === 'Mileage' && !v.km && !v.amount) throw new Error('Enter the distance in km');
      if (v.category !== 'Mileage' && !v.amount) throw new Error('Enter the amount');
      let lead_id = null;
      if (v.lead) lead_id = (await resolveLead(v.lead)).lead_id || null;
      const body = { category: v.category, amount: v.amount || null, km: v.km || null, exp_date: v.exp_date, merchant: v.merchant, receipt_file: v.receipt_file, note: v.note, lead_id, ...(exp ? { status: v.status } : {}) };
      await api(exp ? `/expenses/${exp.id}` : '/expenses', { method: exp ? 'PATCH' : 'POST', body });
      ok(exp ? 'Saved' : 'Expense added');
    },
  });
  // show km only for Mileage
  const kmF = s.el.querySelector('[name=km]').closest('.field');
  const catIn = s.el.querySelector('input[name=category]');
  const sync = () => { kmF.classList.toggle('hidden', catIn.value !== 'Mileage'); };
  catIn.addEventListener('change', sync);
  sync();
  return s;
}

// ------------------------------------------------------------------ outreach
export async function outreachForm(o = null) {
  return formSheet({
    title: o ? 'Edit outreach' : 'Log outreach',
    values: o || { channel: 'email', status: 'sent', sent_date: ymd(), follow_up_date: addDays(ymd(), 4) },
    fields: [
      { name: 'channel', label: 'Channel', type: 'chips', full: true, options: CHANNELS, required: true },
      { name: 'person', label: 'Person', placeholder: 'Name' },
      { name: 'company', label: 'Company' },
      { name: 'contact', label: 'Email / phone / profile', full: true },
      { name: 'subject', label: 'Subject / hook', full: true, placeholder: 'What did you lead with?' },
      { name: 'status', label: 'Status', type: 'chips', full: true, options: OUT_STATUS },
      { name: 'sent_date', label: 'Sent on', type: 'date', required: true },
      { name: 'follow_up_date', label: 'Nudge again on', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, rows: 2 },
    ],
    submit: o ? 'Save' : 'Log it',
    onDelete: o ? async () => { await api(`/outreach/${o.id}`, { method: 'DELETE' }); ok('Deleted'); } : null,
    async onSubmit(v) {
      if (!v.person && !v.company) throw new Error('Add a person or company');
      await api(o ? `/outreach/${o.id}` : '/outreach', { method: o ? 'PATCH' : 'POST', body: v });
      ok(o ? 'Saved' : 'Logged');
    },
  });
}

// ------------------------------------------------------------------ partners
export async function partnerForm(p = null) {
  return formSheet({
    title: p ? 'Edit partner' : 'New partner',
    wide: true,
    values: p || { stage: 'prospect' },
    fields: [
      { name: 'name', label: 'Partner name', required: true, full: true },
      { name: 'ptype', label: 'Type', type: 'select', options: PARTNER_TYPES },
      { name: 'stage', label: 'Stage', type: 'select', options: PARTNER_STAGES, blank: false },
      { name: 'contact_name', label: 'Contact person' },
      { name: 'phone', label: 'Phone', type: 'tel' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'city', label: 'City' },
      { name: 'deal_size', label: `Expected deal size (${currencySymbol()})`, type: 'number', hint: 'Annual value you expect via this partner.' },
      { name: 'website', label: 'Website' },
      { name: 'signed_at', label: 'Signed on', type: 'date' },
      { name: 'onboarded_at', label: 'Onboarded on', type: 'date', hint: 'Counts toward the monthly partner target.' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true, dictate: true },
    ],
    submit: p ? 'Save' : 'Add partner',
    onDelete: p ? async () => { await api(`/partners/${p.id}`, { method: 'DELETE' }); ok('Partner deleted'); } : null,
    async onSubmit(v) {
      const r = await api(p ? `/partners/${p.id}` : '/partners', { method: p ? 'PATCH' : 'POST', body: v });
      ok(r.stage === 'onboarded' && p?.stage !== 'onboarded' ? '🎉 Partner onboarded!' : p ? 'Saved' : 'Partner added');
    },
  });
}

// ------------------------------------------------------------------ lead drawer
let drawerEl = null;
export function closeDrawer() {
  if (!drawerEl) return;
  const d = drawerEl;
  drawerEl = null;
  d.scrim.classList.remove('in');
  d.el.classList.remove('in');
  setTimeout(() => { d.scrim.remove(); d.el.remove(); }, 250);
}
export const drawerLeadId = () => drawerEl?.leadId;
export async function openLead(id) {
  if (!drawerEl) {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    const el = document.createElement('aside');
    el.className = 'drawer';
    el.setAttribute('role', 'dialog');
    el.innerHTML = `<div class="sheet-b" style="padding:22px"><div class="skeleton" style="height:180px"></div></div>`;
    document.body.append(scrim, el);
    requestAnimationFrame(() => { scrim.classList.add('in'); el.classList.add('in'); });
    scrim.onclick = closeDrawer;
    drawerEl = { el, scrim, leadId: id };
  }
  drawerEl.leadId = id;
  let t;
  try {
    t = await api(`/leads/${id}/timeline`);
  } catch (e) {
    fail(e);
    return closeDrawer();
  }
  if (!drawerEl) return;
  const L = t.lead;
  const stages = ['new', 'contacted', 'qualified', 'demo', 'proposal', 'won', 'lost'];
  const curIdx = stages.indexOf(L.stage);
  const tel = L.phone ? L.phone.replace(/[^\d+]/g, '') : '';
  const timeline = [
    ...t.visits.map((v) => ({ at: v.checkin_at || v.visit_date, cls: 'visit', when: fdate(v.visit_date), what: `Visit${v.outcome ? ' · ' + { positive: '👍', neutral: '😐', negative: '👎' }[v.outcome] : ''} — ${esc(v.takeaway || v.status)}`, extra: [v.contact_name && `Met ${esc(v.contact_name)}`, v.next_step && `Next: ${esc(v.next_step)}`, v.checkin_lat && `<a href="${mapLink(v.checkin_lat, v.checkin_lng)}" target="_blank" rel="noopener">${icon('pin')} location</a>`, v.audio_file && `<audio controls preload="none" src="/api/files/${esc(v.audio_file)}" style="height:32px;vertical-align:middle"></audio>`].filter(Boolean).join(' · ') })),
    ...t.demos.map((d) => ({ at: d.start_at, cls: 'demo', when: fdate(d.start_at) + ' ' + ftime(d.start_at), what: `Demo (${d.status.replace('_', ' ')}) — ${esc(d.title)}`, extra: [d.recording_available ? '🎥 recording in Teams' : '', d.outcome_note ? esc(d.outcome_note) : ''].filter(Boolean).join(' · ') })),
    ...t.outreach.map((o) => ({ at: o.sent_date, cls: '', when: fdate(o.sent_date), what: `${o.channel} outreach — ${o.status.replace('_', ' ')}`, extra: esc(o.subject || '') })),
    ...t.activity.filter((a) => a.kind === 'stage' || a.kind === 'lead').map((a) => ({ at: a.created_at, cls: 'stage', when: fdate(a.created_at), what: esc(a.summary) })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const openFus = t.followups.filter((f) => !f.done_at);

  drawerEl.el.innerHTML = `
    <div class="sheet-h" style="padding:20px 22px 6px">
      <div class="grow"><div class="row wrap" style="gap:8px">${stageBadge(L.stage)}${L.temperature ? `<span class="badge"><span class="temp ${L.temperature}"></span>${esc(L.temperature)}</span>` : ''}${L.source ? `<span class="badge">${esc(L.source)}</span>` : ''}</div>
      <h2 style="font-size:22px;margin-top:8px">${esc(L.company)}</h2>
      <div class="muted" style="font-weight:600;font-size:13px">${esc([L.contact_name, L.contact_role, L.city].filter(Boolean).join(' · ') || 'No contact yet')}</div></div>
      <button class="btn subtle icon" data-close-drawer aria-label="Close">${icon('x')}</button>
    </div>
    <div class="sheet-b" style="padding:10px 22px 28px">
      <div class="row wrap" style="gap:6px;margin-bottom:14px">
        ${tel ? `<a class="btn ghost sm" href="tel:${esc(tel)}">${icon('phone')} Call</a><a class="btn ghost sm" href="https://wa.me/${esc(tel.replace('+', ''))}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>` : ''}
        ${L.email ? `<a class="btn ghost sm" href="mailto:${esc(L.email)}">${icon('mail')} Email</a>` : ''}
        <button class="btn ghost sm" data-a="edit">${icon('edit')} Edit</button>
      </div>
      <div class="stepper" style="margin-bottom:16px">${stages.map((s, i) => `<button class="${s} ${s === L.stage ? 'on' : i < curIdx && L.stage !== 'lost' ? 'past' : ''}" data-stage="${s}" title="Move to ${STAGE_LABEL[s]}">${STAGE_LABEL[s]}</button>`).join('')}</div>
      <div class="grid g-2" style="gap:10px;margin-bottom:16px">
        <div class="pill-stat"><b>${money(L.deal_size)}</b><span>Deal size</span></div>
        <div class="pill-stat"><b>${L.expected_close ? fdate(L.expected_close) : '—'}</b><span>Expected close</span></div>
      </div>
      <div class="grid g-2" style="gap:8px;margin-bottom:18px">
        <button class="btn" data-a="visit">${icon('pin')} Log visit</button>
        <button class="btn ghost" data-a="plan">${icon('calendar')} Plan visit</button>
        <button class="btn ghost" data-a="demo">${icon('video')} Schedule demo</button>
        <button class="btn ghost" data-a="fu">${icon('bell')} Follow-up</button>
      </div>
      ${openFus.length || t.plans.length ? `<div class="section-title" style="margin-top:0">Coming up</div><div class="list">
        ${t.plans.map((p) => `<div class="item"><div class="ico visit">${icon('calendar')}</div><div class="grow"><div class="ttl">Planned visit</div><div class="meta">${relDay(p.planned_date)} ${p.planned_time || ''} ${p.purpose ? '· ' + esc(p.purpose) : ''}</div></div></div>`).join('')}
        ${openFus.map((f) => `<div class="item"><button class="check" data-fu="${f.id}" aria-label="Mark done">${icon('check')}</button><div class="grow"><div class="ttl">${esc(f.title)}</div><div class="meta ${f.due_date < ymd() ? '' : ''}" style="${f.due_date < ymd() ? 'color:var(--bad)' : ''}">${relDay(f.due_date)} · ${esc(f.kind)}</div></div></div>`).join('')}
      </div>` : `<div class="note warn">${icon('arrow')} No next step yet — add a follow-up or plan a visit.</div>`}
      <div class="section-title">Details</div>
      <dl class="kv">
        <dt>Phone</dt><dd>${esc(L.phone || '—')}</dd><dt>Email</dt><dd>${esc(L.email || '—')}</dd>
        <dt>Industry</dt><dd>${esc(L.industry || '—')}</dd><dt>Address</dt><dd>${esc(L.address || '—')}</dd>
        <dt>Last touch</dt><dd>${ago(L.last_touch_at)}</dd><dt>Owner</dt><dd>${esc(L.owner_name)}</dd>
        ${L.lost_reason ? `<dt>Lost reason</dt><dd>${esc(L.lost_reason)}</dd>` : ''}
        ${L.notes ? `<dt>Notes</dt><dd style="white-space:pre-wrap">${esc(L.notes)}</dd>` : ''}
      </dl>
      <div class="section-title">History</div>
      ${timeline.length ? `<div class="timeline">${timeline.map((x) => `<div class="tl ${x.cls}"><div class="when">${x.when}</div><div class="what">${x.what}</div>${x.extra ? `<div class="faint" style="font-size:12.5px;font-weight:600;margin-top:2px">${x.extra}</div>` : ''}</div>`).join('')}</div>` : '<p class="faint">Nothing yet.</p>'}
    </div>`;
  const el = drawerEl.el;
  el.querySelector('[data-close-drawer]').onclick = closeDrawer;
  el.onclick = async (e) => {
    const st = e.target.closest('[data-stage]');
    if (st && st.dataset.stage !== L.stage) {
      let body = { stage: st.dataset.stage };
      if (st.dataset.stage === 'lost') {
        const reason = prompt('Why was it lost? (helps spot patterns)');
        if (reason === null) return;
        body.lost_reason = reason;
      }
      try {
        await api(`/leads/${L.id}`, { method: 'PATCH', body });
        invalidateLeads();
        if (st.dataset.stage === 'won') toast(`🎉 ${L.company} won!`, 'good');
        else ok(`Moved to ${STAGE_LABEL[st.dataset.stage]}`);
        openLead(L.id);
      } catch (err) { fail(err); }
      return;
    }
    const fu = e.target.closest('[data-fu]');
    if (fu) { fu.classList.add('on'); await toggleFollowup(fu.dataset.fu, true).catch(fail); return openLead(L.id); }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'edit') leadForm(L);
    if (a === 'visit') logVisit({ lead: L });
    if (a === 'plan') planForm(null, { lead: L });
    if (a === 'demo') demoForm(null, { lead: L });
    if (a === 'fu') followupForm(null, { lead: L });
  };
}

export const receiptThumb = (f) => (f ? `<a class="receipt-thumb" href="/api/files/${esc(f)}" target="_blank" rel="noopener" title="Open receipt">${fileThumb(f)}</a>` : `<span class="receipt-thumb" title="No receipt">${icon('receipt')}</span>`);
export { go };
