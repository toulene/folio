// Chart view: bar, horizontal bar, line, donut and single number, drawn as SVG.
import { h, page, ctx, btn, menu, titleOf } from './core.js';
import { value, aggregate, str, fmtDate, AGG, isEmpty } from './model.js';

const svg = (t, a = {}, ...c) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) if (a[k] != null) e.setAttribute(k, a[k]); e.append(...c.flat().filter((x) => x != null && x !== false)); return e; };
const num = (n) => n == null ? '–' : Math.abs(n) >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : Math.abs(n) >= 1e4 ? +(n / 1e3).toFixed(1) + 'k' : String(+n.toFixed(2));
const col = (i) => `var(--s${i + 1})`;

// Rows -> [{ key, rows }] buckets, in option order for selects and date order for dates.
export function buckets(rows, db, propId, by = 'month') {
  const p = db.db.props.find((x) => x.id === propId); if (!p) return [{ key: 'All', rows }]; const m = new Map(); const put = (k, r, o = k) => { if (!m.has(k)) m.set(k, { key: k, rows: [], o }); m.get(k).rows.push(r); };
  if (p.options && !['multi'].includes(p.type)) p.options.forEach((o) => m.set(o.name, { key: o.name, rows: [], o: 0 }));
  for (const r of rows) {
    const v = value(r, p, ctx); if (isEmpty(v) && p.type !== 'checkbox') { put('No value', r, Infinity); continue; }
    if (v instanceof Date) { const d = new Date(v); if (by === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const k = fmtDate(d, by === 'month' ? 'MMM YYYY' : by === 'year' ? 'YYYY' : 'MMM D, YYYY'); put(k, r, +new Date(d.getFullYear(), by === 'year' ? 0 : d.getMonth(), by === 'month' || by === 'year' ? 1 : d.getDate())); }
    else if (Array.isArray(v)) v.forEach((x) => put(str(x) || 'Untitled', r)); else if (typeof v === 'boolean') put(v ? 'Checked' : 'Unchecked', r); else put(str(v), r, typeof v === 'number' ? v : str(v));
  }
  let out = [...m.values()]; if (!p.options) out.sort((a, b) => typeof a.o === 'number' && typeof b.o === 'number' ? a.o - b.o : String(a.o).localeCompare(String(b.o))); else out = out.filter((b) => b.rows.length || b.key !== 'No value'); return out;
}
const measure = (rows, db, c) => { if (!c.y || c.agg === 'count' || !c.agg) return rows.length; const p = db.db.props.find((x) => x.id === c.y); if (!p) return rows.length; const v = aggregate(c.agg, rows.map((r) => value(r, p, ctx))); return typeof v === 'number' ? v : 0; };
const nice = (m) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)); return [1, 2, 2.5, 5, 10].find((x) => x * p >= m) * p; };

export function chartView(db, view, rows, save) {
  const c = view.chart ||= { type: 'bar', agg: 'count' }; const P = db.db.props; c.x ??= (P.find((p) => p.type === 'status') || P.find((p) => p.type === 'select') || P.find((p) => p.type === 'date') || P[0]).id;
  const name = (id) => P.find((p) => p.id === id)?.name; const measureName = !c.y || c.agg === 'count' || !c.agg ? 'Count' : `${AGG[c.agg]} of ${name(c.y)}`;
  const set = (o) => () => { Object.assign(c, o); save(); }; const opt = (label, cur, items) => btn(`${label}: ${cur}`, (e) => menu(e.currentTarget, items), { class: 'ghost' }); const xp = P.find((p) => p.id === c.x);
  const bar = h('div', { class: 'row wrap chart-opts' },
    opt('Chart', { bar: 'Bar', hbar: 'Horizontal bar', line: 'Line', donut: 'Donut', number: 'Number' }[c.type], [['bar', 'Bar'], ['hbar', 'Horizontal bar'], ['line', 'Line'], ['donut', 'Donut'], ['number', 'Number']].map(([t, l]) => ({ label: l, checked: c.type === t, run: set({ type: t }) }))),
    c.type !== 'number' && opt('Group by', name(c.x) || 'None', P.filter((p) => !['button', 'files'].includes(p.type)).map((p) => ({ label: p.name, checked: p.id === c.x, run: set({ x: p.id }) }))),
    c.type !== 'number' && /date|created|edited/.test(xp?.type) && opt('By', c.by || 'month', ['day', 'week', 'month', 'year'].map((b) => ({ label: b, checked: (c.by || 'month') === b, run: set({ by: b }) }))),
    opt('Value', measureName, [{ label: 'Count of pages', checked: !c.y, run: set({ y: null, agg: 'count' }) }, ...P.filter((p) => ['number', 'formula', 'rollup'].includes(p.type)).flatMap((p) => ['sum', 'avg', 'min', 'max'].map((a) => ({ label: `${AGG[a]} of ${p.name}`, checked: c.y === p.id && c.agg === a, run: set({ y: p.id, agg: a }) })))]),
    /bar|line/.test(c.type) && opt('Split by', name(c.split) || 'None', [{ label: 'None', checked: !c.split, run: set({ split: null }) }, ...P.filter((p) => ['select', 'status', 'checkbox', 'person'].includes(p.type) && p.id !== c.x).map((p) => ({ label: p.name, checked: c.split === p.id, run: set({ split: p.id }) }))]));
  const tip = h('div', { class: 'tip', role: 'status' }); const box = h('div', { class: 'chart' });
  const hover = (el, t) => { el.classList?.add('hit'); el.setAttribute('tabindex', '0'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', t); const show = (e) => { tip.textContent = t; tip.classList.add('on'); const r = box.getBoundingClientRect(), q = el.getBoundingClientRect(); const x = (e.clientX ?? q.left + q.width / 2) - r.left; tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, x + 10)) + 'px'; tip.style.top = Math.max(0, (e.clientY ?? q.top) - r.top - 34) + 'px'; }; el.addEventListener('pointermove', show); el.addEventListener('focus', show); const off = () => tip.classList.remove('on'); el.addEventListener('pointerleave', off); el.addEventListener('blur', off); return el; };
  if (c.type === 'number') { box.append(h('div', { class: 'stat' }, h('strong', {}, num(measure(rows, db, c))), h('span', {}, measureName))); return h('div', {}, bar, box); }
  let bs = buckets(rows, db, c.x, c.by).map((b) => ({ ...b, v: measure(b.rows, db, c) })); const split = c.split && /bar|line/.test(c.type) ? buckets(rows, db, c.split).map((b) => b.key) : null; const sh = split && split.length > 8 ? [...split.slice(0, 7), 'Other'] : split;
  const series = sh ? sh.map((k, i) => ({ k, i, of: (b) => { const keep = new Set(buckets(b.rows, db, c.split).filter((x) => k === 'Other' && i === 7 ? !sh.slice(0, 7).includes(x.key) : x.key === k).flatMap((x) => x.rows)); return measure([...keep], db, c); } })) : [{ k: measureName, i: 0, of: (b) => b.v }];
  const legend = (items) => h('div', { class: 'legend' }, items.map(([k, i, v]) => h('span', {}, h('i', { style: { background: col(i) } }), k, v != null && h('b', {}, v))));
  const note = (n, w) => n > w && h('small', { class: 'muted' }, `Showing ${w} of ${n} groups.`); let total = bs.length;
  if (!rows.length) box.append(h('div', { class: 'empty' }, 'No pages match this view, so there is nothing to chart.'));
  else if (c.type === 'donut') {
    bs = bs.filter((b) => b.v > 0).sort((a, b) => b.v - a.v); if (bs.length > 8) bs = [...bs.slice(0, 7), { key: 'Other', v: bs.slice(7).reduce((a, b) => a + b.v, 0) }]; const sum = bs.reduce((a, b) => a + b.v, 0); const g = svg('svg', { viewBox: '0 0 220 220', width: 220, height: 220 }); let a0 = -Math.PI / 2;
    const pt = (a, r) => `${110 + r * Math.cos(a)} ${110 + r * Math.sin(a)}`; bs.forEach((b, i) => { const a1 = a0 + Math.min(b.v / sum, 0.99999) * 2 * Math.PI, L = a1 - a0 > Math.PI ? 1 : 0; g.append(hover(svg('path', { d: `M${pt(a0, 100)}A100 100 0 ${L} 1 ${pt(a1, 100)}L${pt(a1, 64)}A64 64 0 ${L} 0 ${pt(a0, 64)}Z`, fill: col(i), class: 'seg' }), `${b.key}: ${num(b.v)} (${Math.round(b.v / sum * 100)}%)`)); a0 = a1; });
    g.append(svg('text', { x: 110, y: 110, class: 'big' }, num(sum)), svg('text', { x: 110, y: 130, class: 'mid' }, measureName.length > 18 ? 'Total' : measureName)); box.append(h('div', { class: 'donut' }, g, legend(bs.map((b, i) => [b.key, i, `${num(b.v)} · ${Math.round(b.v / sum * 100)}%`]))));
  } else if (c.type === 'hbar') {
    bs = bs.slice(0, 30); const tot = (b) => series.reduce((a, s) => a + Math.max(0, s.of(b)), 0), max = Math.max(...bs.map(tot), 1e-9); if (sh) box.append(legend(sh.map((k, i) => [k, i]))); box.append(h('div', { class: 'hbars' }, bs.map((b) => h('div', { class: 'hbar' }, h('span', { class: 'lab', title: b.key }, b.key), h('div', { class: 'track' }, series.map((s) => { const v = s.of(b); return v > 0 && hover(h('div', { style: { width: v / max * 100 + '%', background: col(s.i) } }), `${b.key}${sh ? ` · ${s.k}` : ''}: ${num(v)}`); })), h('b', {}, num(tot(b)))))), note(total, 30));
  } else {
    if (c.type === 'bar') bs = bs.slice(0, 40); const draw = () => {
      const W = Math.max(280, box.clientWidth || 640), H = 280, l = 44, b = 34, t = 14; const data = bs.map((x) => series.map((s) => s.of(x))); const line = c.type === 'line'; const top0 = Math.max(...data.map((d) => line ? Math.max(...d) : d.reduce((a, v) => a + Math.max(0, v), 0)), 0), max = measureName === 'Count' ? Math.ceil(nice(top0 / 4)) * 4 : nice(top0); const y = (v) => t + (H - t - b) * (1 - v / max), step = (W - l - 8) / bs.length, cx = (i) => l + step * (i + 0.5);
      const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': `${measureName} by ${name(c.x)}` }); for (let i = 0; i <= 4; i++) { const v = max * i / 4; g.append(svg('line', { x1: l, x2: W - 8, y1: y(v), y2: y(v), class: i ? 'grid' : 'base' }), svg('text', { x: l - 8, y: y(v) + 4, class: 'ytick' }, num(v))); }
      const every = Math.ceil(bs.length / Math.max(1, Math.floor((W - l) / 74))); bs.forEach((x, i) => { if (i % every === 0) g.append(svg('text', { x: cx(i), y: H - 12, class: 'xtick' }, x.key.length > 12 && step * every < 100 ? x.key.slice(0, 11) + '…' : x.key)); });
      if (line) { series.forEach((s) => g.append(svg('path', { d: bs.map((_, i) => `${i ? 'L' : 'M'}${cx(i)} ${y(data[i][s.i])}`).join(''), stroke: col(s.i), class: 'ln' }))); if (bs.length <= 40) series.forEach((s) => bs.forEach((_, i) => g.append(svg('circle', { cx: cx(i), cy: y(data[i][s.i]), r: 4, fill: col(s.i), class: 'pt' })))); bs.forEach((x, i) => g.append(hover(svg('rect', { x: cx(i) - step / 2, y: t, width: step, height: H - t - b, class: 'hot' }), `${x.key}: ${sh ? series.map((s) => `${s.k} ${num(data[i][s.i])}`).join(', ') : num(data[i][0])}`))); }
      else { const w = Math.min(44, step * 0.66); bs.forEach((x, i) => { let acc = 0; const top = data[i].findLastIndex((v) => v > 0); series.forEach((s) => { const v = data[i][s.i]; if (v <= 0) return; const y1 = y(acc + v), y0 = y(acc) - (acc ? 2 : 0); acc += v; const hh = Math.max(1, y0 - y1), r = s.i === top ? Math.min(4, hh, w / 2) : 0, x0 = cx(i) - w / 2; g.append(hover(svg('path', { d: `M${x0} ${y1 + hh}V${y1 + r}Q${x0} ${y1} ${x0 + r} ${y1}H${x0 + w - r}Q${x0 + w} ${y1} ${x0 + w} ${y1 + r}V${y1 + hh}Z`, fill: col(s.i) }), `${x.key}${sh ? ` · ${s.k}` : ''}: ${num(v)}`)); }); if (acc && bs.length <= 14) g.append(svg('text', { x: cx(i), y: y(acc) - 5, class: 'val' }, num(acc))); }); }
      box.querySelector('svg')?.remove(); box.append(g);
    }; if (sh) box.append(legend(sh.map((k, i) => [k, i]))); const ro = new ResizeObserver(() => { if (box.isConnected) draw(); }); ro.observe(box); setTimeout(draw, 0); const n = note(total, 40); if (c.type === 'bar' && n) box.append(n);
  }
  box.append(tip); return h('div', { 'aria-label': titleOf(page(db.id)) }, bar, box);
}
