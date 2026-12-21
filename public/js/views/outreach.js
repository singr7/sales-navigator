// Cold email / LinkedIn / call tracking with a one-line quick logger.
import { api, esc, icon, relDay, ymd, addDays, ok, fail, menu, qs, go, state, weekStart, debounce } from '../core.js';
import { outreachForm, CHANNELS, OUT_STATUS, openLead } from '../forms.js';

const ST_CLS = { sent: '', replied: 'brand', interested: 'good', meeting: 'live', not_interested: 'bad', no_response: '' };
const CH_ICON = { email: 'mail', linkedin: 'linkedin', call: 'phone', whatsapp: 'whatsapp', other: 'send' };

export default {
  title: 'Outreach',
  refresh: ['outreach', 'leads'],
  async render(root, params) {
    const rows = await api('/outreach' + qs({ channel: params.channel, status: params.status, q: params.q, limit: 400 }));
    const today = ymd();
    const ws = weekStart(today);
    const wk = rows.filter((r) => r.sent_date >= ws);
    const replied = (rs) => rs.filter((r) => !['sent', 'no_response'].includes(r.status)).length;
    const due = rows.filter((r) => r.status === 'sent' && r.follow_up_date && r.follow_up_date <= today);
    const lastCh = localStorage.getItem('rsg-out-ch') || 'email';

    root.innerHTML = `
      <div class="card" style="margin-bottom:16px">
        <div class="card-h"><h3>Quick log</h3><span class="sub">Enter to save · nudge date set to +4 days</span></div>
        <form class="row wrap" data-quick style="gap:8px">
          <div class="seg" data-ch>${CHANNELS.map(([k, l]) => `<button type="button" class="${k === lastCh ? 'on' : ''}" data-v="${k}" title="${l}">${icon(CH_ICON[k])}<span class="desktop-only">${l}</span></button>`).join('')}</div>
          <input class="input" name="person" placeholder="Person" style="flex:1;min-width:130px">
          <input class="input" name="company" placeholder="Company" style="flex:1;min-width:130px">
          <input class="input" name="contact" placeholder="Email / phone / URL" style="flex:1.2;min-width:150px">
          <input class="input" name="subject" placeholder="Hook / subject (optional)" style="flex:1.5;min-width:160px">
          <button class="btn" type="submit">${icon('plus')} Log</button>
        </form>
      </div>
      <div class="grid g-4" style="margin-bottom:16px">
        <div class="card kpi"><div class="label">Sent this week</div><div class="value">${wk.length}</div></div>
        <div class="card kpi"><div class="label">Reply rate (week)</div><div class="value">${wk.length ? Math.round((replied(wk) / wk.length) * 100) + '%' : '—'}</div><div class="foot">All-time ${rows.length ? Math.round((replied(rows) / rows.length) * 100) + '%' : '—'}</div></div>
        <div class="card kpi"><div class="label">Meetings booked</div><div class="value">${rows.filter((r) => r.status === 'meeting').length}</div><div class="foot">${wk.filter((r) => r.status === 'meeting').length} this week</div></div>
        <div class="card kpi link" data-filter-due><div class="label">Nudges due</div><div class="value" style="${due.length ? 'color:var(--warn)' : ''}">${due.length}</div><div class="foot">No reply yet, follow-up date reached</div></div>
      </div>
      <div class="toolbar">
        <input class="input search" type="search" placeholder="Search…" value="${esc(params.q || '')}" data-q>
        <select class="input" data-f="channel"><option value="">All channels</option>${CHANNELS.map(([k, l]) => `<option value="${k}" ${params.channel === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select class="input" data-f="status"><option value="">Any status</option>${OUT_STATUS.map(([k, l]) => `<option value="${k}" ${params.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="grow"></div>
        <a class="btn ghost icon desktop-only" href="/api/export/outreach.csv${state.owner ? '?owner=' + state.owner : ''}" title="Export CSV">${icon('download')}</a>
      </div>
      ${rows.length ? `<div class="card flush"><div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th>Who</th><th>Channel</th><th>Status</th><th>Sent</th><th>Nudge</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr>
          <td><b>${esc(r.person || r.company)}</b><div class="faint" style="font-size:12px;font-weight:600">${esc([r.person ? r.company : '', r.subject].filter(Boolean).join(' · '))}</div></td>
          <td data-l="Channel"><span class="badge">${icon(CH_ICON[r.channel] || 'send').replace('<svg', '<svg width="13" height="13"')} ${esc(r.channel)}</span></td>
          <td data-l="Status"><select class="input sm" data-status="${r.id}" style="width:auto">${OUT_STATUS.map(([k, l]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          <td data-l="Sent" class="faint">${relDay(r.sent_date)}</td>
          <td data-l="Nudge">${r.follow_up_date && r.status === 'sent' ? `<span class="badge ${r.follow_up_date <= today ? 'warn' : ''}">${relDay(r.follow_up_date)}</span>` : '<span class="faint">—</span>'}</td>
          <td class="r">${r.lead_id ? `<button class="btn subtle sm" data-lead="${r.lead_id}">Lead ${icon('chevron')}</button>` : ['interested', 'meeting', 'replied'].includes(r.status) ? `<button class="btn ghost sm" data-convert="${r.id}">→ Lead</button>` : ''}<button class="btn subtle icon sm" data-more="${r.id}" aria-label="More">${icon('more')}</button></td>
        </tr>`).join('')}</tbody></table></div></div>`
        : `<div class="card empty"><div class="art">${icon('send')}</div><b>No outreach logged</b><p>Log cold emails, LinkedIn messages and calls in one line. Replies and meetings roll into your insights.</p></div>`}`;

    let ch = lastCh;
    root.querySelector('[data-ch]').onclick = (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      ch = b.dataset.v;
      localStorage.setItem('rsg-out-ch', ch);
      root.querySelectorAll('[data-ch] button').forEach((x) => x.classList.toggle('on', x === b));
    };
    root.querySelector('[data-quick]').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const v = Object.fromEntries(new FormData(f));
      if (!v.person && !v.company) return f.person.focus();
      try {
        await api('/outreach', { method: 'POST', body: { ...v, channel: ch, status: 'sent', sent_date: today, follow_up_date: addDays(today, 4) } });
        f.reset();
        f.person.focus();
        ok('Logged');
      } catch (err) { fail(err); }
    };
    const set = (k, v) => go('#/outreach' + qs({ ...params, [k]: v, owner: undefined }));
    root.querySelector('[data-q]').addEventListener('input', debounce((e) => set('q', e.target.value), 350));
    root.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => set(s.dataset.f, s.value)));
    root.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-status]');
      if (!s) return;
      try {
        await api(`/outreach/${s.dataset.status}`, { method: 'PATCH', body: { status: s.value } });
        ok(s.value === 'meeting' ? '🎉 Meeting booked' : 'Updated');
      } catch (err) { fail(err); }
    });
    root.onclick = async (e) => {
      if (e.target.closest('[data-filter-due]')) return set('status', 'sent');
      const l = e.target.closest('[data-lead]');
      if (l) return openLead(Number(l.dataset.lead));
      const c = e.target.closest('[data-convert]');
      if (c) {
        try { const lead = await api(`/outreach/${c.dataset.convert}/convert`, { method: 'POST' }); ok('Lead created'); openLead(lead.id); } catch (err) { fail(err); }
        return;
      }
      const m = e.target.closest('[data-more]');
      if (m) {
        const r = rows.find((x) => x.id === Number(m.dataset.more));
        menu(m, [
          r.status === 'sent' && { label: 'Nudged again today', icon: 'send', run: () => api(`/outreach/${r.id}`, { method: 'PATCH', body: { follow_up_date: addDays(today, 5), notes: [r.notes, `Nudged ${today}`].filter(Boolean).join('\n') } }).then(() => ok('Next nudge in 5 days')).catch(fail) },
          !r.lead_id && { label: 'Convert to lead', icon: 'users', run: () => api(`/outreach/${r.id}/convert`, { method: 'POST' }).then((x) => { ok('Lead created'); openLead(x.id); }).catch(fail) },
          { label: 'Edit', icon: 'edit', run: () => outreachForm(r) },
        ]);
      }
    };
  },
};
