import { api, esc, icon, state, isAdmin, ok, fail, formSheet, fieldHtml, readForm, bindFormBehaviors, fdate } from '../core.js';

export default {
  title: 'Settings',
  refresh: ['settings'],
  async render(root, _p, reloadMeta) {
    const s = state.meta.settings;
    const me = state.meta.user;
    const admin = isAdmin();
    const users = admin ? await api('/users') : [];
    const integ = state.meta.integrations;
    const theme = localStorage.getItem('rsg-theme') || 'auto';

    root.innerHTML = `
      <div class="grid g-2">
        <div class="stack">
          <div class="card">
            <div class="card-h"><h3>Targets & team</h3>${admin ? '' : '<span class="sub">set by your admin</span>'}</div>
            <form class="form-grid" data-settings>
              ${fieldHtml({ name: 'weekly_visit_target', label: 'Weekly field-visit target', type: 'number', attrs: `min="0" ${admin ? '' : 'disabled'}` }, s.weekly_visit_target)}
              ${fieldHtml({ name: 'monthly_partner_target', label: 'Monthly partner target', type: 'number', attrs: `min="0" ${admin ? '' : 'disabled'}` }, s.monthly_partner_target)}
              ${fieldHtml({ name: 'admin_email', label: 'Admin email (added to every demo invite)', type: 'email', full: true, hint: 'Keeps Teams recordings accessible to the admin.', attrs: admin ? '' : 'disabled' }, s.admin_email)}
              ${fieldHtml({ name: 'product_team_emails', label: 'Product team emails (demo invites)', full: true, placeholder: 'a@x.com, b@x.com', attrs: admin ? '' : 'disabled' }, s.product_team_emails)}
              ${fieldHtml({ name: 'company_name', label: 'Company name', attrs: admin ? '' : 'disabled' }, s.company_name)}
              ${fieldHtml({ name: 'currency', label: 'Currency', type: 'select', blank: false, options: [['INR', 'INR ₹'], ['USD', 'USD $'], ['EUR', 'EUR €'], ['GBP', 'GBP £'], ['AED', 'AED'], ['SGD', 'SGD'], ['AUD', 'AUD']], attrs: admin ? '' : 'disabled' }, s.currency)}
              ${fieldHtml({ name: 'locale', label: 'Number/date format', type: 'select', blank: false, options: [['en-IN', 'India (1,00,000)'], ['en-US', 'US (100,000)'], ['en-GB', 'UK'], ['en-AE', 'UAE']], attrs: admin ? '' : 'disabled' }, s.locale)}
              ${fieldHtml({ name: 'mileage_rate', label: 'Mileage rate per km', type: 'number', attrs: admin ? '' : 'disabled' }, s.mileage_rate)}
              ${fieldHtml({ name: 'default_demo_minutes', label: 'Default demo length (min)', type: 'number', attrs: admin ? '' : 'disabled' }, s.default_demo_minutes)}
              ${fieldHtml({ name: 'expense_categories', label: 'Expense categories', full: true, hint: 'Comma separated. Keep “Mileage” for km-based claims.', attrs: admin ? '' : 'disabled' }, s.expense_categories)}
              ${admin ? '<div class="full"><button class="btn" type="submit">Save settings</button></div>' : ''}
            </form>
          </div>

          <div class="card">
            <div class="card-h"><h3>Appearance</h3></div>
            <div class="seg" data-theme-seg>${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button class="${theme === k ? 'on' : ''}" data-theme="${k}">${l}</button>`).join('')}</div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-h"><h3>Your profile</h3></div>
            <form class="form-grid" data-profile>
              ${fieldHtml({ name: 'name', label: 'Name' }, me.name)}
              ${fieldHtml({ name: 'email', label: 'Email', type: 'email' }, me.email)}
              ${fieldHtml({ name: 'current_password', label: 'Current password', type: 'password', attrs: 'autocomplete="current-password"' })}
              ${fieldHtml({ name: 'new_password', label: 'New password', type: 'password', attrs: 'autocomplete="new-password" minlength="8"' })}
              <div class="full"><button class="btn ghost" type="submit">Update profile</button></div>
            </form>
          </div>

          <div class="card">
            <div class="card-h"><h3>Integrations</h3></div>
            <div class="list">
              <div class="item"><div class="ico">${icon('mail')}</div><div class="grow"><div class="ttl">Email invites (SMTP)</div><div class="meta">${integ.smtp ? 'Connected — demo invites are emailed with a calendar attachment.' : 'Not configured — invites download as .ics. Set SMTP_* in .env.'}</div></div><span class="badge ${integ.smtp ? 'good' : ''} dot">${integ.smtp ? 'On' : 'Off'}</span></div>
              <div class="item"><div class="ico">${icon('video')}</div><div class="grow"><div class="ttl">Microsoft Teams</div><div class="meta">${integ.teams ? `Meetings created as ${esc(integ.teamsOrganizer)}; attendees get Teams invites automatically.` : 'Optional — set MS_* in .env to auto-create Teams meetings. See DEPLOY.md.'}</div></div><span class="badge ${integ.teams ? 'good' : ''} dot">${integ.teams ? 'On' : 'Off'}</span></div>
            </div>
          </div>

          <div class="card">
            <div class="card-h"><h3>Your data</h3></div>
            <div class="row wrap" style="gap:8px">
              ${['leads', 'visits', 'plans', 'followups', 'demos', 'outreach', 'partners', 'expenses'].map((n) => `<a class="btn ghost sm" href="/api/export/${n}.csv">${icon('download')} ${n}</a>`).join('')}
              ${admin ? `<a class="btn ghost sm" href="/api/export/backup.db">${icon('download')} Full backup (.db)</a>` : ''}
            </div>
            <p class="faint" style="font-size:12.5px;margin:10px 0 0">The server also keeps 14 days of automatic daily backups in <code>data/backups</code>.</p>
          </div>

          ${admin ? `<div class="card">
            <div class="card-h"><h3>Users</h3><span class="sub">${users.filter((u) => u.active).length} active</span><div class="actions"><button class="btn sm" data-add-user>${icon('plus')} Add user</button></div></div>
            <div class="list">${users.map((u) => `<div class="item"><div class="avatar">${esc(u.name.split(' ').map((x) => x[0]).join('').slice(0, 2))}</div>
              <div class="grow"><div class="ttl">${esc(u.name)} ${u.id === me.id ? '<span class="faint">(you)</span>' : ''}</div><div class="meta">${esc(u.email)} · since ${fdate(u.created_at)}</div></div>
              <span class="badge ${u.role === 'admin' ? 'brand' : ''}">${u.role === 'admin' ? 'Admin' : 'Sales exec'}</span>${u.active ? '' : '<span class="badge bad">Inactive</span>'}
              ${u.id !== me.id ? `<button class="btn subtle sm" data-edit-user="${u.id}">Edit</button>` : ''}</div>`).join('')}</div>
            <p class="faint" style="font-size:12.5px;margin:10px 0 0">Sales execs see their own data. Admins see everyone's dashboards and can switch the view with the person picker at the top.</p>
          </div>` : ''}
        </div>
      </div>`;

    bindFormBehaviors(root);
    root.querySelector('[data-settings]').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/settings', { method: 'PUT', body: readForm(e.target) }); await reloadMeta(); ok('Settings saved'); } catch (err) { fail(err); }
    };
    root.querySelector('[data-profile]').onsubmit = async (e) => {
      e.preventDefault();
      const v = readForm(e.target);
      if (!v.new_password) { delete v.new_password; delete v.current_password; }
      try { await api('/me', { method: 'PATCH', body: v }); await reloadMeta(); ok('Profile updated'); e.target.querySelectorAll('[type=password]').forEach((x) => (x.value = '')); } catch (err) { fail(err); }
    };
    root.querySelector('[data-theme-seg]').onclick = (e) => {
      const b = e.target.closest('[data-theme]');
      if (!b) return;
      localStorage.setItem('rsg-theme', b.dataset.theme);
      window.dispatchEvent(new Event('rsg:theme'));
      root.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('on', x === b));
    };
    root.onclick = (e) => {
      if (e.target.closest('[data-add-user]')) {
        return formSheet({
          title: 'Add user',
          fields: [
            { name: 'name', label: 'Name', required: true },
            { name: 'email', label: 'Email', type: 'email', required: true },
            { name: 'role', label: 'Role', type: 'chips', options: [['exec', 'Sales exec'], ['admin', 'Admin']], value: 'exec' },
            { name: 'password', label: 'Temporary password', type: 'text', required: true, hint: 'At least 8 characters. Ask them to change it in Settings.' },
          ],
          submit: 'Add user',
          async onSubmit(v) { await api('/users', { method: 'POST', body: v }); ok('User added'); await reloadMeta(); },
        });
      }
      const eu = e.target.closest('[data-edit-user]');
      if (eu) {
        const u = users.find((x) => x.id === Number(eu.dataset.editUser));
        return formSheet({
          title: `Edit ${u.name}`,
          values: { ...u, active: !!u.active },
          fields: [
            { name: 'name', label: 'Name', required: true },
            { name: 'role', label: 'Role', type: 'chips', options: [['exec', 'Sales exec'], ['admin', 'Admin']] },
            { name: 'active', label: 'Active', type: 'toggle' },
            { name: 'password', label: 'Reset password', type: 'text', placeholder: 'Leave blank to keep' },
          ],
          async onSubmit(v) { if (!v.password) delete v.password; await api(`/users/${u.id}`, { method: 'PATCH', body: { ...v, active: v.active ? 1 : 0 } }); ok('Saved'); await reloadMeta(); },
        });
      }
    };
  },
};
