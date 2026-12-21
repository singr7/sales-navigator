// Lightweight, responsive SVG/HTML charts with hover tooltips and table views.
import { esc } from './core.js';

// ---------- tooltip (shared) ----------
let tipEl;
function tip() {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'chart-tip hidden';
    document.body.append(tipEl);
  }
  return tipEl;
}
document.addEventListener('pointerover', (e) => {
  const t = e.target.closest('[data-tip]');
  if (!t) return tip().classList.add('hidden');
  const r = t.getBoundingClientRect();
  tip().innerHTML = t.dataset.tip;
  tip().classList.remove('hidden');
  tip().style.left = r.left + r.width / 2 + 'px';
  tip().style.top = r.top + 'px';
});
document.addEventListener('scroll', () => tipEl?.classList.add('hidden'), true);

// ---------- responsive mount ----------
const observers = new WeakMap();
export function mount(el, draw) {
  const render = () => {
    const w = Math.max(240, Math.floor(el.clientWidth));
    if (el._w === w) return;
    el._w = w;
    el.innerHTML = draw(w);
  };
  render();
  if (!observers.has(el)) {
    const ro = new ResizeObserver(() => render());
    ro.observe(el);
    observers.set(el, ro);
  }
}

const niceMax = (v) => {
  if (v <= 0) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
const roundedTop = (x, y, w, h, r = 4) => {
  r = Math.min(r, w / 2, h);
  if (h <= 0) return '';
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

// Vertical bars with optional dashed target line. data: [{label, value, tip?, cls?}]
export function bars(el, data, { height = 190, target, fmt = (v) => v, valueLabels = 'last', onClick, ticks = 4, hitTarget = false } = {}) {
  mount(el, (W) => {
    const padL = 34, padR = 8, padT = 18, padB = 26;
    const H = height;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const max = niceMax(Math.max(target || 0, ...data.map((d) => d.value)) * 1.1);
    const n = data.length;
    const slot = innerW / n;
    const bw = Math.max(6, Math.min(36, slot * 0.58));
    const y = (v) => padT + innerH - (v / max) * innerH;
    let s = `<svg class="chart" width="${W}" height="${H}" role="img" aria-label="Bar chart">`;
    for (let i = 0; i <= ticks; i++) {
      const v = (max / ticks) * i;
      const yy = y(v);
      s += `<line class="${i === 0 ? 'baseline' : 'gridline'}" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
      s += `<text class="lbl" x="${padL - 8}" y="${yy + 4}" text-anchor="end">${esc(fmt(Math.round(v * 100) / 100, true))}</text>`;
    }
    const labelEvery = Math.ceil(n / Math.max(1, Math.floor(innerW / 54)));
    data.forEach((d, i) => {
      const cx = padL + slot * i + slot / 2;
      const h = Math.max(d.value > 0 ? 3 : 0, (d.value / max) * innerH);
      const cls = d.cls || (hitTarget && target && d.value >= target ? 'hit' : '');
      s += `<g class="hov" ${onClick ? `data-i="${i}"` : ''} data-tip="${esc(d.tip || `<b>${esc(d.label)}</b> · ${esc(fmt(d.value))}`)}">`;
      s += `<rect class="hit-area" x="${cx - slot / 2}" y="${padT}" width="${slot}" height="${innerH}"/>`;
      s += `<path class="bar ${cls}" d="${roundedTop(cx - bw / 2, y(0) - h, bw, h)}"/>`;
      if (valueLabels === 'all' || (valueLabels === 'last' && i === n - 1) || (valueLabels === 'max' && d.value === Math.max(...data.map((x) => x.value)) && d.value > 0))
        s += `<text class="val" x="${cx}" y="${y(0) - h - 6}" text-anchor="middle">${esc(fmt(d.value))}</text>`;
      if (i % labelEvery === 0 || i === n - 1) s += `<text class="lbl" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`;
      s += `</g>`;
    });
    if (target) {
      const ty = y(target);
      s += `<line class="target" x1="${padL}" x2="${W - padR}" y1="${ty}" y2="${ty}"/><text class="lbl" x="${W - padR}" y="${ty - 6}" text-anchor="end">Target ${esc(fmt(target))}</text>`;
    }
    return s + '</svg>';
  });
  if (onClick) el.onclick = (e) => { const g = e.target.closest('[data-i]'); if (g) onClick(data[g.dataset.i]); };
}

// Horizontal bar list (HTML) — great for categories and funnels.
export function hbars(data, { fmt = (v) => v, sub, onClickAttr, cls = '' } = {}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return `<div class="col" style="gap:4px">${data
    .map(
      (d) => `<div class="funnel-row ${cls} ${d.cls || ''}" ${onClickAttr ? onClickAttr(d) : ''} data-tip="${esc(d.tip || `<b>${esc(d.label)}</b> · ${esc(fmt(d.value))}`)}">
        <div class="nm">${esc(d.label)}</div>
        <div class="bar-wrap"><div class="fbar" style="width:${(d.value / max) * 100}%"></div></div>
        <div class="n">${esc(fmt(d.value))}${sub ? `<small>${esc(sub(d))}</small>` : ''}</div></div>`
    )
    .join('')}</div>`;
}

// Funnel with stage-to-stage conversion between rows.
export function funnel(stages, { onClickAttr } = {}) {
  const max = Math.max(1, stages[0]?.count || 1, ...stages.map((s) => s.count));
  let h = '<div class="col" style="gap:2px">';
  stages.forEach((s, i) => {
    if (i > 0) {
      const prev = stages[i - 1].count;
      const c = prev ? Math.round((s.count / prev) * 100) : 0;
      h += `<div class="conv">↓ ${prev ? c + '%' : '—'}</div>`;
    }
    h += `<div class="funnel-row ${s.stage === 'won' ? 'won' : ''}" ${onClickAttr ? onClickAttr(s) : ''} data-tip="<b>${esc(s.label)}</b> · ${s.count} lead${s.count === 1 ? '' : 's'} reached this stage">
      <div class="nm">${esc(s.label)}</div>
      <div class="bar-wrap"><div class="fbar" style="width:${(s.count / max) * 100}%"></div></div>
      <div class="n">${s.count}${s.value !== undefined ? `<small>${esc(s.valueFmt || '')}</small>` : ''}</div></div>`;
  });
  return h + '</div>';
}

// Progress ring
export function ring(value, target, { size = 76, stroke = 8, label, cls = '' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = target ? Math.min(1, value / target) : 0;
  const done = target && value >= target;
  return `<svg class="ring ${done ? 'done' : ''} ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${value} of ${target}">
    <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
    <circle class="bar" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central">${label ?? `${value}/${target}`}</text></svg>`;
}

// Sparkline-ish mini bars for small multiples
export function miniBars(el, values, { height = 56, labels = [], name = '', fmt = (v) => v } = {}) {
  mount(el, (W) => {
    const max = Math.max(1, ...values);
    const n = values.length;
    const gap = 3;
    const bw = (W - gap * (n - 1)) / n;
    let s = `<svg class="chart" width="${W}" height="${height}" role="img" aria-label="${esc(name)} trend">`;
    values.forEach((v, i) => {
      const h = Math.max(v > 0 ? 3 : 1, (v / max) * (height - 4));
      s += `<g data-tip="<b>${esc(labels[i] || '')}</b> · ${esc(fmt(v))} ${esc(name)}"><rect class="hit-area" x="${i * (bw + gap)}" y="0" width="${bw}" height="${height}"/><path class="bar ${i === n - 1 ? '' : 'dim'}" d="${roundedTop(i * (bw + gap), height - h, bw, h, 3)}"/></g>`;
    });
    return s + '</svg>';
  });
}

// Card body that can flip between chart and table.
export function chartCard({ id, title, sub = '', actions = '', table }) {
  return `<div class="card" data-chartcard="${id}">
    <div class="card-h"><h3>${esc(title)}</h3>${sub ? `<span class="sub">${sub}</span>` : ''}<div class="actions">${actions}${table ? `<div class="seg" role="tablist"><button class="on" data-view="chart">Chart</button><button data-view="table">Table</button></div>` : ''}</div></div>
    <div data-chart="${id}"></div>
    ${table ? `<div class="tbl-wrap hidden" data-table="${id}">${tableHtml(table)}</div>` : ''}
  </div>`;
}
function tableHtml({ cols, rows }) {
  return `<table class="tbl"><thead><tr>${cols.map((c, i) => `<th class="${i ? 'r' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((v, i) => `<td class="${i ? 'r' : ''}">${esc(v)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-chartcard] [data-view]');
  if (!b) return;
  const card = b.closest('[data-chartcard]');
  card.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
  card.querySelector('[data-chart]').classList.toggle('hidden', b.dataset.view !== 'chart');
  card.querySelector('[data-table]')?.classList.toggle('hidden', b.dataset.view !== 'table');
});
