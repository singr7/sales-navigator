import { api, esc, icon, ymd, state, ok, fail, toast, getLocation, mapLink, fieldHtml, bindFormBehaviors, readForm, ensureLeadDatalist, resolveLead, invalidateLeads, relDay, confirmBox, go } from '../core.js';
import { captureFields, checkCapture } from '../forms.js';

let timerInt = null;
const fmtDur = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(ss).padStart(2, '0');
};
const locChip = (lat, lng, acc) => (lat != null ? `<a class="loc" href="${mapLink(lat, lng)}" target="_blank" rel="noopener">${icon('pin')} ${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}${acc ? ` · ±${acc}m` : ''}</a>` : `<span class="loc">${icon('pin')} No location captured</span>`);

export default {
  title: 'Check-in',
  refresh: ['visits', 'plans'],
  cleanup() { clearInterval(timerInt); },
  async render(root, params) {
    clearInterval(timerInt);
    const active = await api('/checkin/active');
    if (active) return renderActive(root, active);
    const today = ymd();
    const plans = (await api(`/plans?from=${today}&to=${today}&status=planned`)).filter((p) => p.owner_id === state.meta.user.id);
    await ensureLeadDatalist();
    let picked = params.plan ? plans.find((p) => p.id === Number(params.plan)) : null;

    root.innerHTML = `
      <div class="checkin-wrap">
        <div class="card checkin-hero">
          <div class="faint" style="font-weight:700;font-size:12.5px;text-transform:uppercase;letter-spacing:.1em">Field check-in</div>
          <h2 class="serif" style="font-size:34px;margin:6px 0 2px">Where are you today?</h2>
          <p class="muted" style="margin:0 0 16px">Pick a planned visit or type the company. Your location is captured on check-in and check-out.</p>
          ${plans.length ? `<div class="pick" style="margin-bottom:14px">${plans.map((p) => `
            <button type="button" data-pick="${p.id}" class="${picked?.id === p.id ? 'on' : ''}"><span class="ico visit" style="width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:var(--brand-soft);color:var(--brand)">${icon('calendar')}</span>
            <span class="grow"><b style="display:block">${esc(p.lead_company || p.title)}</b><span class="faint" style="font-size:12.5px;font-weight:600">${esc(p.planned_time || 'Today')} · ${esc(p.purpose || 'Planned visit')}</span></span></button>`).join('')}</div>
            <div class="faint" style="font-size:12px;font-weight:700;margin:6px 0">— or an unplanned visit —</div>` : ''}
          <input class="input" list="dl-leads" placeholder="Company name (new or existing)" data-company value="${esc(picked ? picked.lead_company || picked.title : '')}" autocomplete="off" style="text-align:center;font-weight:700">
          <button class="big-btn" data-checkin><span>${icon('pin')}Check in</span></button>
          <div class="faint" style="font-size:12.5px" data-locstate>${location.protocol !== 'https:' && location.hostname !== 'localhost' ? '⚠️ Location needs HTTPS — use your secure URL.' : 'Location is used only to record where visits happen.'}</div>
        </div>
        <div class="row" style="justify-content:center;margin-top:14px;gap:8px">
          <a class="btn subtle" href="#/visits">${icon('list')} Recent visits</a>
          <button class="btn subtle" data-manual>${icon('plus')} Log a past visit</button>
        </div>
      </div>`;

    const input = root.querySelector('[data-company]');
    root.onclick = async (e) => {
      const pk = e.target.closest('[data-pick]');
      if (pk) {
        picked = plans.find((p) => p.id === Number(pk.dataset.pick));
        root.querySelectorAll('[data-pick]').forEach((b) => b.classList.toggle('on', b === pk));
        input.value = picked.lead_company || picked.title;
        return;
      }
      if (e.target.closest('[data-manual]')) return import('../forms.js').then((m) => m.logVisit());
      const btn = e.target.closest('[data-checkin]');
      if (!btn) return;
      const name = input.value.trim();
      if (!name) { input.focus(); return toast('Type the company you are visiting'); }
      btn.classList.add('loading');
      root.querySelector('[data-locstate]').textContent = 'Getting your location…';
      const loc = await getLocation();
      if (loc.error) toast(`${loc.error} — checking in without location`);
      try {
        const usePlan = picked && (picked.lead_company || picked.title) === name ? picked : null;
        const l = usePlan ? {} : await resolveLead(name);
        await api('/checkin', { method: 'POST', body: { plan_id: usePlan?.id, ...l, lat: loc.lat, lng: loc.lng, acc: loc.acc } });
        invalidateLeads();
        navigator.vibrate?.(30);
        ok(`Checked in at ${name}`);
        this.render(root, {});
      } catch (err) {
        fail(err);
        btn.classList.remove('loading');
      }
    };
  },
};

async function renderActive(root, v) {
  const lead = v.lead_id ? await api(`/leads/${v.lead_id}`).catch(() => null) : null;
  const fields = captureFields({ lead, visit: v });
  root.innerHTML = `
    <div class="checkin-wrap">
      <div class="card checkin-hero" style="padding-bottom:18px">
        <span class="badge live dot">Checked in</span>
        <h2 class="serif" style="font-size:34px;margin:8px 0 0">${esc(v.company)}</h2>
        <div class="timer" data-timer>${fmtDur(Date.now() - new Date(v.checkin_at))}</div>
        <div class="muted" style="font-weight:600;font-size:13px;margin-bottom:8px">since ${new Date(v.checkin_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
        ${locChip(v.checkin_lat, v.checkin_lng, v.checkin_acc)}
      </div>
      <div class="card" style="margin-top:14px">
        <div class="card-h"><h3>Capture the visit</h3><span class="sub">takes under a minute</span></div>
        <form class="form-grid" data-form novalidate>${fields.map((f) => fieldHtml(f)).join('')}</form>
        <div class="divider"></div>
        <button class="big-btn out" style="width:100%;height:64px;border-radius:16px;margin:0;display:flex;gap:10px;justify-content:center;align-items:center;font-size:17px" data-checkout>${icon('check')} Check out & save</button>
        <div class="row" style="justify-content:center;margin-top:10px"><button class="btn subtle sm" data-cancel>Cancel check-in</button></div>
      </div>
    </div>`;
  const t = root.querySelector('[data-timer]');
  timerInt = setInterval(() => { if (document.body.contains(t)) t.textContent = fmtDur(Date.now() - new Date(v.checkin_at)); else clearInterval(timerInt); }, 1000);
  bindFormBehaviors(root);
  // draft autosave so nothing is lost if the phone locks or the page reloads
  const form = root.querySelector('[data-form]');
  const key = `rsg-draft-visit-${v.id}`;
  try {
    const draft = JSON.parse(localStorage.getItem(key) || 'null');
    if (draft) for (const [k, val] of Object.entries(draft)) {
      const el = form.querySelector(`[name="${k}"]`);
      if (!el || !val) continue;
      if (el.type === 'checkbox') el.checked = !!val; else el.value = val;
      if (el.type === 'hidden') form.querySelector(`[data-chips="${k}"] .chip[data-v="${CSS.escape(val)}"]`)?.classList.add('on');
    }
  } catch {}
  const save = () => localStorage.setItem(key, JSON.stringify(readForm(form)));
  form.addEventListener('input', save);
  form.addEventListener('change', save);

  root.onclick = async (e) => {
    if (e.target.closest('[data-cancel]')) {
      if (await confirmBox('Cancel this check-in? Nothing will be saved.', { ok: 'Cancel check-in', danger: true })) {
        await api(`/visits/${v.id}/cancel-checkin`, { method: 'POST' }).catch(fail);
        localStorage.removeItem(key);
        go('#/checkin');
      }
      return;
    }
    const btn = e.target.closest('[data-checkout]');
    if (!btn) return;
    const vals = readForm(form);
    try {
      if (!vals.contact_name) throw new Error('Who did you meet? Add the contact name.');
      if (!vals.outcome) throw new Error('Pick how the visit went.');
      if (!vals.takeaway) throw new Error('Add one key takeaway — even a single line helps.');
      checkCapture(vals);
    } catch (err) {
      return toast(err.message, 'bad');
    }
    btn.classList.add('loading');
    const loc = await getLocation(8000);
    try {
      await api(`/visits/${v.id}/checkout`, { method: 'POST', body: { ...vals, lat: loc.lat, lng: loc.lng, acc: loc.acc } });
      localStorage.removeItem(key);
      invalidateLeads();
      navigator.vibrate?.([20, 40, 20]);
      ok('Visit saved. Well done!');
      go('#/');
    } catch (err) {
      fail(err);
      btn.classList.remove('loading');
    }
  };
}
