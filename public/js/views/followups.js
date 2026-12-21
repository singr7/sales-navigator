import { api, esc, icon, relDay, ymd, addDays, fdate, menu, fail } from '../core.js';
import { followupForm, toggleFollowup, snooze, openLead } from '../forms.js';

export default {
  title: 'Follow-ups',
  refresh: ['followups', 'visits', 'demos'],
  async render(root, params) {
    const showDone = params.done === '1';
    const rows = await api(`/followups?${showDone ? 'done=1&limit=100' : 'open=1'}`);
    const today = ymd();
    const wkEnd = addDays(today, 7 - ((new Date().getDay() + 6) % 7) - 1);
    const groups = showDone
      ? [['Completed', rows.sort((a, b) => String(b.done_at).localeCompare(a.done_at))]]
      : [
          ['Overdue', rows.filter((r) => r.due_date < today), 'bad'],
          ['Today', rows.filter((r) => r.due_date === today)],
          ['Tomorrow', rows.filter((r) => r.due_date === addDays(today, 1))],
          ['Later this week', rows.filter((r) => r.due_date > addDays(today, 1) && r.due_date <= wkEnd)],
          ['Upcoming', rows.filter((r) => r.due_date > wkEnd && r.due_date > addDays(today, 1))],
        ];
    const kindIcon = { call: 'phone', email: 'mail', visit: 'pin', meeting: 'video', other: 'bell' };
    root.innerHTML = `
      <div class="toolbar">
        <div class="seg"><button class="${!showDone ? 'on' : ''}" data-tab="0">Open · ${showDone ? '' : rows.length}</button><button class="${showDone ? 'on' : ''}" data-tab="1">Done</button></div>
        <div class="grow"></div>
        <button class="btn" data-new>${icon('plus')} Follow-up</button>
      </div>
      ${!rows.length ? `<div class="card empty"><div class="art">${icon('check')}</div><b>${showDone ? 'Nothing completed yet' : 'All clear'}</b><p>${showDone ? '' : 'No open follow-ups. Follow-ups are created automatically when you set a next step on a visit.'}</p></div>` : ''}
      ${groups.filter(([, r]) => r.length).map(([name, r, cls]) => `
        <div class="section-title" style="${cls ? 'color:var(--bad)' : ''}">${name} · ${r.length}</div>
        <div class="card" style="padding:6px 14px"><div class="list">${r.map((f) => `
          <div class="item" data-id="${f.id}">
            <button class="check ${f.done_at ? 'on' : ''}" data-toggle="${f.id}" aria-label="Toggle done">${icon('check')}</button>
            <div class="ico">${icon(kindIcon[f.kind] || 'bell')}</div>
            <div class="grow click" data-edit="${f.id}" style="cursor:pointer"><div class="ttl" style="${f.done_at ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(f.title)}</div>
              <div class="meta">${showDone ? 'Done ' + fdate(f.done_at) : relDay(f.due_date)}${f.due_time ? ' · ' + esc(f.due_time) : ''}${f.lead_company ? ` · <a href="#" data-lead="${f.lead_id}">${esc(f.lead_company)}</a>` : ''}${f.partner_name ? ' · ' + esc(f.partner_name) : ''}</div></div>
            ${!showDone ? `<div class="end"><button class="btn subtle sm desktop-only" data-snooze="${f.id}" data-days="1">Tomorrow</button><button class="btn subtle icon sm" data-more="${f.id}" aria-label="More">${icon('more')}</button></div>` : ''}
          </div>`).join('')}</div></div>`).join('')}`;

    root.onclick = async (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) return (location.hash = '#/followups' + (t.dataset.tab === '1' ? '?done=1' : ''));
      if (e.target.closest('[data-new]')) return followupForm();
      const l = e.target.closest('[data-lead]');
      if (l) { e.preventDefault(); return openLead(Number(l.dataset.lead)); }
      const tg = e.target.closest('[data-toggle]');
      if (tg) { tg.classList.toggle('on'); return toggleFollowup(tg.dataset.toggle, tg.classList.contains('on')).catch(fail); }
      const sn = e.target.closest('[data-snooze]');
      if (sn) return snooze(sn.dataset.snooze, Number(sn.dataset.days)).catch(fail);
      const ed = e.target.closest('[data-edit]');
      if (ed) return followupForm(rows.find((r) => r.id === Number(ed.dataset.edit)));
      const m = e.target.closest('[data-more]');
      if (m) {
        const f = rows.find((r) => r.id === Number(m.dataset.more));
        menu(m, [
          { label: 'Tomorrow', icon: 'clock', run: () => snooze(f.id, 1).catch(fail) },
          { label: 'In 3 days', icon: 'clock', run: () => snooze(f.id, 3).catch(fail) },
          { label: 'Next week', icon: 'calendar', run: () => snooze(f.id, 7).catch(fail) },
          { label: 'Edit', icon: 'edit', run: () => followupForm(f) },
          f.lead_id && { label: 'Open lead', icon: 'users', run: () => openLead(f.lead_id) },
        ]);
      }
    };
  },
};
