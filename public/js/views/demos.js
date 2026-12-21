import { api, esc, icon, fdate, relDay, ymd, state, menu, fail, ok, confirmBox, settings } from '../core.js';
import { demoForm, sendInvite, demoOutcome, openLead } from '../forms.js';

const STATUS = { scheduled: ['brand', 'Scheduled'], held: ['good', 'Held'], no_show: ['bad', 'No-show'], cancelled: ['', 'Cancelled'] };

export default {
  title: 'Demos',
  refresh: ['demos', 'settings'],
  async render(root) {
    const all = await api('/demos?limit=300');
    const now = Date.now();
    const upcoming = all.filter((d) => d.status === 'scheduled' && new Date(d.start_at).getTime() + d.duration_min * 60e3 > now).sort((a, b) => a.start_at.localeCompare(b.start_at));
    const needs = all.filter((d) => d.status === 'scheduled' && new Date(d.start_at).getTime() + d.duration_min * 60e3 <= now);
    const past = all.filter((d) => d.status !== 'scheduled');
    const held = past.filter((d) => d.status === 'held');
    const recPct = held.length ? Math.round((held.filter((d) => d.recording_available).length / held.length) * 100) : null;
    const integ = state.meta.integrations;

    const row = (d, mode) => {
      const dt = new Date(d.start_at);
      const [cls, label] = STATUS[d.status] || ['', d.status];
      return `<div class="item">
        <div style="width:54px;text-align:center;flex:none"><div style="font-size:11px;font-weight:800;color:var(--text-3);text-transform:uppercase">${dt.toLocaleDateString('en', { month: 'short' })}</div><div style="font-size:22px;font-weight:800;line-height:1">${dt.getDate()}</div><div class="faint" style="font-size:11.5px;font-weight:700">${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div></div>
        <div class="grow">
          <div class="ttl">${esc(d.lead_company || d.title)}</div>
          <div class="meta">${d.mode === 'virtual' ? 'Virtual' : 'In person'} · ${d.duration_min} min${d.lead_company ? ' · ' + esc(d.title) : ''}</div>
          <div class="row wrap" style="gap:6px;margin-top:6px">
            <span class="badge ${cls} dot">${label}</span>
            ${d.status === 'scheduled' ? (d.invite_sent_at ? `<span class="badge good">${icon('check').replace('<svg', '<svg width="12" height="12"')} Invite sent${d.invite_channel ? ' · ' + d.invite_channel : ''}</span>` : '<span class="badge warn">Invite not sent</span>') : ''}
            ${d.include_admin ? '<span class="badge">Admin included</span>' : '<span class="badge warn">Admin not included</span>'}
            ${d.status === 'held' ? (d.recording_available ? '<span class="badge good">🎥 Recording in Teams</span>' : '<span class="badge">No recording noted</span>') : ''}
            ${d.recording_shared ? '<span class="badge good">Shared with admin</span>' : ''}
          </div>
          ${d.outcome_note ? `<div class="muted" style="font-size:13px;margin-top:6px">“${esc(d.outcome_note)}”</div>` : ''}
        </div>
        <div class="end">
          ${mode === 'needs' ? `<button class="btn sm" data-outcome="${d.id}">Update</button>` : ''}
          ${mode === 'up' && !d.invite_sent_at ? `<button class="btn sm accent" data-invite="${d.id}">${icon('send')} Send invite</button>` : ''}
          ${mode === 'up' && d.meeting_link ? `<a class="btn ghost sm desktop-only" href="${esc(d.meeting_link)}" target="_blank" rel="noopener">Join</a>` : ''}
          <button class="btn subtle icon sm" data-more="${d.id}" aria-label="More">${icon('more')}</button>
        </div>
      </div>`;
    };

    root.innerHTML = `
      <div class="toolbar">
        <div class="row wrap" style="gap:8px">
          <div class="pill-stat"><b>${upcoming.length}</b><span>Upcoming</span></div>
          <div class="pill-stat"><b>${held.length}</b><span>Held</span></div>
          <div class="pill-stat"><b>${recPct === null ? '—' : recPct + '%'}</b><span>Recorded</span></div>
        </div>
        <div class="grow"></div>
        <button class="btn" data-new>${icon('plus')} Schedule demo</button>
      </div>
      ${!integ.smtp && !integ.teams ? `<div class="note" style="margin-bottom:14px">${icon('mail')} Email/Teams sending isn’t configured on the server yet, so invites are sent as a downloadable calendar file or from your mail app. Setup steps are in <b>DEPLOY.md</b>.</div>` : ''}
      ${needs.length ? `<div class="section-title" style="color:var(--warn)">Needs an outcome · ${needs.length}</div><div class="card" style="padding:6px 14px"><div class="list">${needs.map((d) => row(d, 'needs')).join('')}</div></div>` : ''}
      <div class="section-title">Upcoming · ${upcoming.length}</div>
      ${upcoming.length ? `<div class="card" style="padding:6px 14px"><div class="list">${upcoming.map((d) => row(d, 'up')).join('')}</div></div>` : `<div class="card empty"><div class="art">${icon('video')}</div><b>No demos scheduled</b><p>Book a demo for a qualified lead. The product team and admin (${esc(settings().admin_email || 'set in Settings')}) are invited automatically.</p><button class="btn sm" data-new>Schedule a demo</button></div>`}
      ${past.length ? `<div class="section-title">Past · ${past.length}</div><div class="card" style="padding:6px 14px"><div class="list">${past.slice(0, 30).map((d) => row(d, 'past')).join('')}</div></div>` : ''}`;

    root.onclick = async (e) => {
      if (e.target.closest('[data-new]')) return demoForm();
      const find = (id) => all.find((d) => d.id === Number(id));
      const inv = e.target.closest('[data-invite]');
      if (inv) return sendInvite(find(inv.dataset.invite));
      const oc = e.target.closest('[data-outcome]');
      if (oc) return demoOutcome(find(oc.dataset.outcome));
      const m = e.target.closest('[data-more]');
      if (m) {
        const d = find(m.dataset.more);
        menu(m, [
          d.status === 'scheduled' && { label: d.invite_sent_at ? 'Resend invite' : 'Send invite', icon: 'send', run: () => sendInvite(d, { resend: !!d.invite_sent_at }) },
          { label: 'Download .ics', icon: 'download', run: () => (location.href = `/api/demos/${d.id}/ics`) },
          { label: 'Outcome & recording', icon: 'check', run: () => demoOutcome(d) },
          { label: 'Edit', icon: 'edit', run: () => demoForm(d) },
          d.lead_id && { label: 'Open lead', icon: 'users', run: () => openLead(d.lead_id) },
          d.status === 'scheduled' && { label: 'Cancel demo', icon: 'x', run: async () => {
            if (!(await confirmBox('Cancel this demo? Attendees will be notified if the invite was sent from here.', { ok: 'Cancel demo', danger: true }))) return;
            try { const r = await api(`/demos/${d.id}/cancel`, { method: 'POST' }); ok(r.notified && !String(r.notified).startsWith('failed') ? `Cancelled · attendees notified via ${r.notified}` : 'Demo cancelled'); } catch (err) { fail(err); }
          } },
        ]);
      }
    };
  },
};
