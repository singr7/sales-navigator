// Demo invitations: iCalendar (.ics) generation, SMTP delivery, and optional
// Microsoft Teams (Graph) meeting creation.
const { splitEmails } = require('./util');

let nodemailer = null;
try {
  nodemailer = require('nodemailer');
} catch {}

const icsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (line) => {
  const out = [];
  let s = line;
  while (s.length > 74) {
    out.push(s.slice(0, 74));
    s = ' ' + s.slice(74);
  }
  out.push(s);
  return out.join('\r\n');
};

function recipientsFor(demo, settings) {
  const client = splitEmails(demo.client_emails);
  const product = splitEmails(demo.product_emails);
  const admin = demo.include_admin ? splitEmails(settings.admin_email) : [];
  const all = [...new Set([...client, ...product, ...admin])];
  return { client, product, admin, all };
}

function describe(demo, lead, settings) {
  const start = new Date(demo.start_at);
  const lines = [
    demo.agenda ? `Agenda:\n${demo.agenda}` : null,
    lead ? `Client: ${lead.company}${lead.contact_name ? ' — ' + lead.contact_name : ''}` : null,
    demo.mode === 'virtual'
      ? `Mode: Virtual${demo.meeting_link ? `\nJoin: ${demo.meeting_link}` : ' (Microsoft Teams link to follow)'}`
      : `Mode: In person${demo.location ? ` — ${demo.location}` : ''}`,
    `When: ${start.toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' })} (${demo.duration_min} min)`,
    demo.include_admin && settings.admin_email
      ? `Note: ${settings.admin_email} is included so the meeting recording stays accessible for the team.`
      : null,
    `— Sent from ${settings.company_name || 'Panacea Bioedge'} Sales Navigator`,
  ];
  return lines.filter(Boolean).join('\n\n');
}

function buildIcs(demo, lead, organizer, settings, { method = 'REQUEST' } = {}) {
  const start = new Date(demo.start_at);
  const end = new Date(start.getTime() + (demo.duration_min || 45) * 60000);
  const { all } = recipientsFor(demo, settings);
  const status = demo.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED';
  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Panacea Bioedge//Sales Navigator//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    `METHOD:${demo.status === 'cancelled' ? 'CANCEL' : method}`,
    'BEGIN:VEVENT',
    `UID:${demo.ics_uid}`,
    `SEQUENCE:${demo.ics_seq || 0}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEsc(demo.title)}`,
    `DESCRIPTION:${icsEsc(describe(demo, lead, settings))}`,
    `LOCATION:${icsEsc(demo.mode === 'virtual' ? demo.meeting_link || 'Microsoft Teams' : demo.location || '')}`,
    `STATUS:${status}`,
    `ORGANIZER;CN=${icsEsc(organizer.name)}:mailto:${organizer.email}`,
    ...all.map((e) => `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${e}`),
    demo.meeting_link ? `URL:${demo.meeting_link}` : null,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    'DESCRIPTION:Demo starts in 15 minutes',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---------- SMTP ----------
function smtpConfigured() {
  return !!(process.env.SMTP_HOST && nodemailer);
}
let transport = null;
function getTransport() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '') === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}
async function sendInviteEmail(demo, lead, organizer, settings) {
  const { all } = recipientsFor(demo, settings);
  if (!all.length) throw new Error('No valid attendee emails');
  const ics = buildIcs(demo, lead, organizer, settings);
  const from = process.env.SMTP_FROM || organizer.email;
  await getTransport().sendMail({
    from,
    replyTo: organizer.email,
    to: all.join(', '),
    subject: (demo.status === 'cancelled' ? 'Cancelled: ' : '') + demo.title,
    text: describe(demo, lead, settings),
    icalEvent: { method: demo.status === 'cancelled' ? 'CANCEL' : 'REQUEST', content: ics },
  });
  return all;
}

// ---------- Microsoft Teams via Graph (app-only, optional) ----------
// Requires an Entra ID app registration with application permission
// Calendars.ReadWrite (admin-consented), plus MS_TENANT_ID, MS_CLIENT_ID,
// MS_CLIENT_SECRET and MS_ORGANIZER (the mailbox that owns the meetings).
function teamsConfigured() {
  return !!(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET && process.env.MS_ORGANIZER);
}
let graphToken = null;
async function getGraphToken() {
  if (graphToken && graphToken.exp > Date.now() + 60000) return graphToken.value;
  const body = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID,
    client_secret: process.env.MS_CLIENT_SECRET,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const r = await fetch(`https://login.microsoftonline.com/${process.env.MS_TENANT_ID}/oauth2/v2.0/token`, { method: 'POST', body });
  const j = await r.json();
  if (!r.ok) throw new Error('Teams auth failed: ' + (j.error_description || j.error));
  graphToken = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return graphToken.value;
}
async function graph(method, url, body) {
  const t = await getGraphToken();
  const r = await fetch('https://graph.microsoft.com/v1.0' + url, {
    method,
    headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Teams: ' + (j.error?.message || r.statusText));
  return j;
}
async function upsertTeamsMeeting(demo, lead, settings) {
  const { all } = recipientsFor(demo, settings);
  const start = new Date(demo.start_at);
  const end = new Date(start.getTime() + (demo.duration_min || 45) * 60000);
  const organizer = encodeURIComponent(process.env.MS_ORGANIZER);
  const payload = {
    subject: demo.title,
    body: { contentType: 'text', content: describe(demo, lead, settings) },
    start: { dateTime: start.toISOString().replace('Z', ''), timeZone: 'UTC' },
    end: { dateTime: end.toISOString().replace('Z', ''), timeZone: 'UTC' },
    attendees: all.map((address) => ({ emailAddress: { address }, type: 'required' })),
    isOnlineMeeting: demo.mode === 'virtual',
    onlineMeetingProvider: demo.mode === 'virtual' ? 'teamsForBusiness' : undefined,
    location: demo.mode === 'virtual' ? undefined : { displayName: demo.location || '' },
    allowNewTimeProposals: true,
  };
  let ev;
  if (demo.ext_event_id) ev = await graph('PATCH', `/users/${organizer}/events/${demo.ext_event_id}`, payload);
  else ev = await graph('POST', `/users/${organizer}/events`, payload);
  return { id: ev.id, joinUrl: ev.onlineMeeting?.joinUrl || demo.meeting_link || null, recipients: all };
}
async function cancelTeamsMeeting(demo) {
  const organizer = encodeURIComponent(process.env.MS_ORGANIZER);
  await graph('POST', `/users/${organizer}/events/${demo.ext_event_id}/cancel`, { comment: 'This demo has been cancelled.' });
}

module.exports = {
  buildIcs, describe, recipientsFor, smtpConfigured, sendInviteEmail,
  teamsConfigured, upsertTeamsMeeting, cancelTeamsMeeting,
};
