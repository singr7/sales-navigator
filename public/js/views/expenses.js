import { api, esc, icon, money, fdate, ymd, qs, go, ok, fail, state, isAdmin, menu, confirmBox } from '../core.js';
import { hbars } from '../charts.js';
import { expenseForm, receiptThumb } from '../forms.js';

const ST = { draft: ['', 'Draft'], submitted: ['brand', 'Submitted'], approved: ['good', 'Approved'], reimbursed: ['good', 'Reimbursed'], rejected: ['bad', 'Rejected'] };

export default {
  title: 'Expenses',
  refresh: ['expenses', 'settings'],
  async render(root, params) {
    const month = params.month || ymd().slice(0, 7);
    const from = month + '-01';
    const d = new Date(from);
    d.setMonth(d.getMonth() + 1);
    d.setDate(0);
    const to = ymd(d);
    const rows = await api('/expenses' + qs({ from, to, status: params.status }));
    const total = rows.reduce((a, r) => a + r.amount, 0);
    const byCat = Object.entries(rows.reduce((a, r) => ((a[r.category] = (a[r.category] || 0) + r.amount), a), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const drafts = rows.filter((r) => r.status === 'draft');
    const pending = rows.filter((r) => r.status === 'submitted').reduce((a, r) => a + r.amount, 0);
    const noReceipt = rows.filter((r) => !r.receipt_file && r.category !== 'Mileage').length;
    const shift = (n) => { const x = new Date(from); x.setMonth(x.getMonth() + n); return ymd(x).slice(0, 7); };
    const curMonth = ymd().slice(0, 7);

    root.innerHTML = `
      <div class="toolbar">
        <div class="seg"><button data-m="${shift(-1)}" aria-label="Previous month">${icon('back')}</button><button class="${month === curMonth ? 'on' : ''}" data-m="${curMonth}">This month</button><button data-m="${shift(1)}" aria-label="Next month">${icon('chevron')}</button></div>
        <b style="font-size:15px">${new Date(from).toLocaleDateString('en', { month: 'long', year: 'numeric' })}</b>
        <div class="grow"></div>
        ${drafts.length ? `<button class="btn ghost" data-submit-all>${icon('send')} Submit ${drafts.length} draft${drafts.length > 1 ? 's' : ''}</button>` : ''}
        <a class="btn ghost icon desktop-only" href="/api/export/expenses.csv${state.owner ? '?owner=' + state.owner : ''}" title="Export CSV">${icon('download')}</a>
        <button class="btn" data-new>${icon('camera')} Add expense</button>
      </div>
      <div class="grid g-main">
        <div>
          ${rows.length ? `<div class="card flush"><div class="tbl-wrap"><table class="tbl responsive"><thead><tr><th></th><th>Expense</th><th>Date</th><th>Status</th><th class="r">Amount</th>${isAdmin() ? '<th></th>' : ''}</tr></thead><tbody>
            ${rows.map((r) => `<tr class="click" data-edit="${r.id}">
              <td style="width:56px">${receiptThumb(r.receipt_file)}</td>
              <td><b>${esc(r.category)}</b><div class="faint" style="font-size:12px;font-weight:600">${esc([r.merchant, r.km ? r.km + ' km' : '', r.lead_company, r.note].filter(Boolean).join(' · '))}${isAdmin() && !state.owner ? ` · ${esc(r.owner_name)}` : ''}</div></td>
              <td data-l="Date" class="faint">${fdate(r.exp_date)}</td>
              <td data-l="Status"><span class="badge ${ST[r.status][0]} dot">${ST[r.status][1]}</span></td>
              <td class="r" data-l="Amount"><b>${money(r.amount, { compact: false })}</b></td>
              ${isAdmin() ? `<td class="r"><button class="btn subtle icon sm" data-more="${r.id}" aria-label="Approve">${icon('more')}</button></td>` : ''}
            </tr>`).join('')}</tbody></table></div></div>`
            : `<div class="card empty"><div class="art">${icon('receipt')}</div><b>No expenses this month</b><p>Snap a receipt right after you pay — it takes ten seconds and saves the month-end scramble.</p><button class="btn sm" data-new>${icon('camera')} Add expense</button></div>`}
        </div>
        <div class="stack">
          <div class="card kpi"><div class="label">Total this month</div><div class="value">${money(total, { compact: false })}</div>
            <div class="foot">${rows.length} item${rows.length === 1 ? '' : 's'} · ${money(pending, { compact: false })} awaiting approval</div>
            ${noReceipt ? `<div class="note warn" style="margin-top:10px">${noReceipt} expense${noReceipt > 1 ? 's' : ''} without a receipt</div>` : ''}</div>
          ${byCat.length ? `<div class="card"><div class="card-h"><h3>By category</h3></div>${hbars(byCat, { fmt: (v) => money(v) })}</div>` : ''}
        </div>
      </div>`;

    root.onclick = async (e) => {
      const m = e.target.closest('[data-m]');
      if (m) return go('#/expenses' + qs({ month: m.dataset.m }));
      if (e.target.closest('[data-new]')) return expenseForm();
      if (e.target.closest('[data-submit-all]')) {
        if (!(await confirmBox(`Submit ${drafts.length} draft expense${drafts.length > 1 ? 's' : ''} (${money(drafts.reduce((a, r) => a + r.amount, 0), { compact: false })}) for approval?`, { ok: 'Submit' }))) return;
        try { for (const r of drafts) await api(`/expenses/${r.id}`, { method: 'PATCH', body: { status: 'submitted' } }); ok('Submitted for approval'); } catch (err) { fail(err); }
        return;
      }
      const mo = e.target.closest('[data-more]');
      if (mo) {
        e.stopPropagation();
        const r = rows.find((x) => x.id === Number(mo.dataset.more));
        return menu(mo, ['submitted', 'approved', 'reimbursed', 'rejected', 'draft'].filter((s) => s !== r.status).map((s) => ({ label: `Mark ${ST[s][1].toLowerCase()}`, icon: s === 'rejected' ? 'x' : 'check', run: () => api(`/expenses/${r.id}`, { method: 'PATCH', body: { status: s } }).then(() => ok('Updated')).catch(fail) })));
      }
      if (e.target.closest('a.receipt-thumb')) return;
      const ed = e.target.closest('[data-edit]');
      if (ed) expenseForm(rows.find((x) => x.id === Number(ed.dataset.edit)));
    };
  },
};
