// Pure workspace logic shared by the browser and the server. No DOM in here.
import { parse, evaluate, toD, ymd, fmtDate, str } from './formula.js';
export { toD, ymd, fmtDate, str };
export const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => (x % 36).toString(36)).join('');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const strip = (h) => (h || '').replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export const COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'red'];
export const PROP_TYPES = { text: 'Text', number: 'Number', select: 'Select', multi: 'Multi-select', status: 'Status', date: 'Date', person: 'Person', files: 'Files & media', checkbox: 'Checkbox', url: 'URL', email: 'Email', phone: 'Phone', formula: 'Formula', relation: 'Relation', rollup: 'Rollup', button: 'Button', uid: 'ID', created: 'Created time', edited: 'Last edited time' };
export const READONLY = new Set(['formula', 'rollup', 'button', 'uid', 'created', 'edited']);
export const statusOptions = () => [{ id: uid(), name: 'Not started', color: 'gray', group: 'todo' }, { id: uid(), name: 'In progress', color: 'blue', group: 'doing' }, { id: uid(), name: 'Done', color: 'green', group: 'done' }];
export const mkProp = (type, name, o = {}) => ({ id: uid(), name: name || PROP_TYPES[type], type, ...(type === 'status' ? { options: statusOptions() } : type === 'select' || type === 'multi' ? { options: [] } : {}), ...o });
export const mkView = (type, name, o = {}) => ({ id: uid(), name: name || type[0].toUpperCase() + type.slice(1), type, filter: { op: 'and', rules: [] }, sorts: [], hidden: [], widths: {}, calc: {}, ...o });
export const mkPage = (o = {}) => { const t = new Date().toISOString(); return { id: uid(), parent: null, type: 'page', title: '', icon: '', blocks: [], props: {}, comments: [], created: t, edited: t, order: Date.now(), ...o }; };
export const mkDb = (o = {}) => mkPage({ type: 'db', db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [mkView('table')], templates: [], autos: [], next: 1 }, ...o });
export const mkBlock = (type = 'p', html = '', o = {}) => ({ id: uid(), type, html, ...o });
export function newRow(db, o = {}) {
  const r = mkPage({ ...o, parent: db.id }); r.props = { ...(o.props || {}) };
  r.num = db.db.next || 1; db.db.next = r.num + 1;
  for (const p of db.db.props) if (p.type === 'status' && !(p.id in r.props)) r.props[p.id] = (p.options.find((x) => x.group === 'todo') || p.options[0])?.id;
  return r;
}
export const reid = (bs) => (bs || []).map((b) => ({ ...structuredClone(b), id: uid(), ...(b.children ? { children: reid(b.children) } : {}) }));
export const walk = (bs, f, parent = null) => (bs || []).forEach((b) => { f(b, parent, bs); walk(b.children, f, b); });
export const pageText = (p) => { const o = []; walk(p.blocks, (b) => { const t = strip(b.html) || b.code || b.tex || b.rows?.map((r) => r.map(strip).join(' | ')).join('\n') || ''; if (t) o.push(t); }); return o.join('\n'); };

const cache = new Map();
const compile = (src) => { if (!cache.has(src)) { let r; try { r = { ast: parse(src) }; } catch (e) { r = { err: e.message }; } cache.set(src, r); } return cache.get(src); };
export const checkFormula = (src) => compile(src).err || '';
export const dateVal = (v) => { if (!v?.start) return null; const d = toD(v.start); if (v.end) d.end = toD(v.end); return d; };

// ctx: { page(id), person(id) }
export function value(row, p, ctx, depth = 0) {
  if (!p || depth > 12) return null;
  const raw = row.props?.[p.id]; const opt = (id) => p.options?.find((o) => o.id === id)?.name;
  switch (p.type) {
    case 'title': return row.title || '';
    case 'number': return raw === '' || raw == null ? null : Number(raw);
    case 'select': case 'status': return opt(raw) ?? '';
    case 'multi': return (raw || []).map(opt).filter(Boolean);
    case 'date': return dateVal(raw);
    case 'person': return (raw || []).map((i) => ctx.person?.(i)?.name).filter(Boolean);
    case 'files': return (raw || []).map((f) => f.name);
    case 'checkbox': return !!raw;
    case 'relation': return (raw || []).map((i) => ctx.page(i)).filter((x) => x && !x.trash);
    case 'created': return new Date(row.created);
    case 'edited': return new Date(row.edited);
    case 'uid': return (p.prefix ? `${p.prefix}-` : '') + (row.num || 0);
    case 'formula': {
      if (!p.formula) return null;
      const c = compile(p.formula); if (c.err) return `⚠ ${c.err}`;
      try {
        return evaluate(c.ast, (name, target) => {
          const t = target === undefined ? row : Array.isArray(target) ? target[0] : target; if (!t?.props) return null;
          const q = ctx.page(t.parent)?.db?.props.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
          if (!q) throw new Error(`No property called "${name}"`);
          return value(t, q, ctx, depth + 1);
        });
      } catch (e) { return `⚠ ${e.message}`; }
    }
    case 'rollup': {
      const db = ctx.page(row.parent); const rel = db?.db?.props.find((x) => x.id === p.rel); const tdb = rel && ctx.page(rel.db);
      const tp = tdb?.db?.props.find((x) => x.id === p.target); if (!tp) return null;
      const rows = value(row, rel, ctx, depth + 1) || []; const vals = rows.map((r) => value(r, tp, ctx, depth + 1));
      const done = tp.type === 'status' ? tp.options.filter((o) => o.group === 'done').map((o) => o.id) : null;
      return aggregate(p.fn || 'show', vals, done ? rows.filter((r) => done.includes(r.props[tp.id])).length : undefined);
    }
    default: return raw ?? '';
  }
}
export const AGG = { show: 'Show original', count: 'Count all', filled: 'Count filled', empty: 'Count empty', unique: 'Count unique', checked: 'Count done / checked', pdone: 'Percent done / checked', pfilled: 'Percent filled', sum: 'Sum', avg: 'Average', median: 'Median', min: 'Min', max: 'Max', range: 'Range', earliest: 'Earliest date', latest: 'Latest date' };
export const isEmpty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);
export function aggregate(fn, vals, checked = vals.filter((v) => v === true).length) {
  const full = vals.filter((v) => !isEmpty(v)); const n = full.flat().filter((x) => typeof x === 'number' && !isNaN(x)); const d = full.flat().filter((x) => x instanceof Date);
  const pct = (x) => vals.length ? Math.round(x / vals.length * 100) / 100 : 0; const sum = n.reduce((a, b) => a + b, 0);
  switch (fn) {
    case 'count': return vals.length;
    case 'filled': return full.length;
    case 'empty': return vals.length - full.length;
    case 'unique': return new Set(full.flat().map(str)).size;
    case 'checked': return checked;
    case 'pdone': return pct(checked);
    case 'pfilled': return pct(full.length);
    case 'sum': return +sum.toPrecision(12);
    case 'avg': return n.length ? Math.round(sum / n.length * 100) / 100 : null;
    case 'median': { const s = [...n].sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; }
    case 'min': return n.length ? Math.min(...n) : null;
    case 'max': return n.length ? Math.max(...n) : null;
    case 'range': return n.length ? Math.max(...n) - Math.min(...n) : null;
    case 'earliest': return d.length ? new Date(Math.min(...d)) : null;
    case 'latest': return d.length ? new Date(Math.max(...d)) : null;
    default: return full.flat();
  }
}

const E = { empty: 'is empty', filled: 'is not empty' };
const T = { is: 'is', not: 'is not', has: 'contains', hasnt: 'does not contain', starts: 'starts with', ...E };
const L = { has: 'contains', hasnt: 'does not contain', ...E };
export const RELDATES = { today: 'today', tomorrow: 'tomorrow', yesterday: 'yesterday', week: 'this week', next7: 'the next 7 days', past7: 'the past 7 days', month: 'this month', overdue: 'the past (overdue)' };
export const kind = (p) => p.type === 'formula' ? 'formula' : p.type === 'rollup' ? (!p.fn || p.fn === 'show' ? 'text' : /est$/.test(p.fn) ? 'date' : 'number') : ({ number: 'number', date: 'date', created: 'date', edited: 'date', checkbox: 'bool', select: 'option', status: 'option', multi: 'list', person: 'list', relation: 'list', files: 'list' })[p.type] || 'text';
export const conds = (p) => ({
  number: { eq: '=', neq: '≠', gt: '>', lt: '<', gte: '≥', lte: '≤', ...E }, date: { rel: 'is within', on: 'is', before: 'is before', after: 'is after', onbefore: 'is on or before', onafter: 'is on or after', ...E },
  bool: { checked: 'is checked', unchecked: 'is unchecked' }, option: { is: 'is', not: 'is not', ...E }, list: L, formula: { ...T, gt: '>', lt: '<', checked: 'is true', unchecked: 'is false' }, text: T,
})[kind(p)];
export function relRange(k) {
  const t = new Date(); const day = (n) => new Date(t.getFullYear(), t.getMonth(), t.getDate() + n); const wd = (t.getDay() + 6) % 7;
  return ({ today: [day(0), day(1)], tomorrow: [day(1), day(2)], yesterday: [day(-1), day(0)], week: [day(-wd), day(7 - wd)], next7: [day(0), day(7)], past7: [day(-7), day(1)], month: [new Date(t.getFullYear(), t.getMonth(), 1), new Date(t.getFullYear(), t.getMonth() + 1, 1)], overdue: [new Date(0), day(0)] })[k] || [day(0), day(1)];
}
export function test(row, rule, db, ctx) {
  if (rule.rules) return passes(row, rule, db, ctx);
  const p = db.db.props.find((x) => x.id === rule.prop); if (!p) return true;
  const v = value(row, p, ctx), q = rule.val, raw = row.props?.[p.id], k = kind(p);
  if (rule.cond === 'empty') return isEmpty(v);
  if (rule.cond === 'filled') return !isEmpty(v);
  if (rule.cond === 'checked') return v === true;
  if (rule.cond === 'unchecked') return v !== true;
  if (q == null || q === '') return true;
  if (k === 'option') return (raw === q || (String(q).startsWith('group:') && p.options.find((o) => o.id === raw)?.group === q.slice(6))) === (rule.cond === 'is');
  if (k === 'list') return (raw || []).some((x) => x === q || x?.name === q) === (rule.cond === 'has');
  if (k === 'number' || rule.cond === 'gt' || rule.cond === 'lt') {
    if (v == null || v === '') return rule.cond === 'neq'; const a = Number(v), b = Number(q);
    return ({ eq: a === b, neq: a !== b, gt: a > b, lt: a < b, gte: a >= b, lte: a <= b })[rule.cond];
  }
  if (k === 'date') {
    if (!v) return false; const e = v.end || v;
    if (rule.cond === 'rel') { const [a, b] = relRange(q); return q === 'overdue' ? e < b : v < b && e >= a; }
    const a = toD(q), b = new Date(a); b.setDate(b.getDate() + 1);
    return ({ on: v >= a && v < b, before: v < a, after: v >= b, onbefore: v < b, onafter: v >= a })[rule.cond];
  }
  const s = str(v).toLowerCase(), t = String(q).toLowerCase();
  return ({ is: s === t, not: s !== t, has: s.includes(t), hasnt: !s.includes(t), starts: s.startsWith(t) })[rule.cond] ?? true;
}
export const passes = (row, f, db, ctx) => !f?.rules?.length || (f.op === 'or' ? f.rules.some((r) => test(row, r, db, ctx)) : f.rules.every((r) => test(row, r, db, ctx)));
export const sortKey = (row, p, ctx) => {
  if (p.type === 'select' || p.type === 'status') { const i = p.options.findIndex((o) => o.id === row.props[p.id]); return i < 0 ? null : i; }
  const v = value(row, p, ctx); return v instanceof Date ? +v : typeof v === 'number' || typeof v === 'boolean' ? +v : str(v).toLowerCase() || null;
};
export function queryRows(rows, view, db, ctx, search = '') {
  const s = search.toLowerCase();
  const out = rows.filter((r) => passes(r, view.filter, db, ctx) && (!s || db.db.props.some((p) => str(value(r, p, ctx)).toLowerCase().includes(s))));
  out.sort((a, b) => (a.order || 0) - (b.order || 0));
  const ss = (view.sorts || []).map((x) => [db.db.props.find((p) => p.id === x.prop), x.dir === 'desc' ? -1 : 1]).filter((x) => x[0]);
  if (!ss.length) return out;
  const key = new Map(out.map((r) => [r, ss.map(([p]) => sortKey(r, p, ctx))]));
  return out.sort((a, b) => {
    for (let i = 0; i < ss.length; i++) {
      const x = key.get(a)[i], y = key.get(b)[i]; if (x === y) continue; if (x == null) return 1; if (y == null) return -1;
      const c = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y), undefined, { numeric: true }) : x - y; if (c) return c * ss[i][1];
    }
    return 0;
  });
}
export const formFields = (db, view) => db.db.props.filter((p) => !READONLY.has(p.type) && !['relation', 'files', 'person'].includes(p.type) && !(view.hidden || []).includes(p.id)).map((prop) => ({ prop, required: prop.type === 'title' || (view.required || []).includes(prop.id) })).sort((a, b) => (b.prop.type === 'title') - (a.prop.type === 'title'));

// Keeps the other side of a two-way relation in step. Returns the other pages it changed.
export function syncRelation(row, p, before, after, page) {
  if (!p.back) return [];
  const out = []; const edit = (id, f) => { const o = page(id); if (!o) return; o.props[p.back] = f(o.props[p.back] || []); out.push(o); };
  before.filter((x) => !after.includes(x)).forEach((id) => edit(id, (l) => l.filter((x) => x !== row.id)));
  after.filter((x) => !before.includes(x)).forEach((id) => edit(id, (l) => l.includes(row.id) ? l : [...l, row.id]));
  return out;
}
// Automation: { on, trigger: { type: 'added' | 'changed', prop, val }, actions: [{ type: 'set' | 'add' | 'notify', ... }] }
export function runActions(db, row, actions, page) {
  const created = [], notices = [], name = row.title || 'Untitled';
  for (const a of actions || []) {
    if (a.type === 'set') {
      const p = db.db.props.find((x) => x.id === a.prop); if (!p || READONLY.has(p.type) || p.type === 'title' || p.type === 'relation') continue;
      row.props[p.id] = p.type === 'date' ? (a.val === 'now' ? { start: ymd(new Date()) } : a.val ? { start: a.val } : null) : p.type === 'checkbox' ? String(a.val) === 'true' : p.type === 'number' ? Number(a.val) : p.type === 'multi' ? [a.val].filter(Boolean) : a.val;
    } else if (a.type === 'add') { const d = page(a.db); if (d?.db) created.push(newRow(d, { title: (a.title || '').replaceAll('{title}', name) }), d); }
    else if (a.type === 'notify') notices.push({ text: (a.text || '{title} changed').replaceAll('{title}', name), page: row.id });
  }
  return { created, notices };
}
export function runAutomations(db, row, ev, page) {
  const created = [], notices = [];
  for (const a of db.db.autos || []) {
    if (!a.on || a.trigger.type !== ev.type) continue;
    if (ev.type === 'changed' && (a.trigger.prop !== ev.prop || (a.trigger.val && a.trigger.val !== String(ev.val)))) continue;
    const r = runActions(db, row, a.actions, page); created.push(...r.created); notices.push(...r.notices);
  }
  return { created, notices };
}

/* ---------- reminders: shared by the desktop notifications and the phone ---------- */
export const isDone = (r, db) => db.db.props.some((p) => (p.type === 'status' && p.options.find((o) => o.id === r.props[p.id])?.group === 'done')) || (!db.db.props.some((p) => p.type === 'status') && db.db.props.some((p) => p.type === 'checkbox' && r.props[p.id]));
export function reminders(pages) {
  const out = [], due = (s, rem) => +toD(s.length > 10 ? s : s + 'T09:00') - Number(rem) * 6e4;
  const add = (key, start, remind, name, page) => { const when = str(toD(start)); out.push({ key, at: due(start, remind), name, when, text: `Reminder: ${name} (${when})`, page }); };
  for (const p of pages.values()) {
    if (p.trash || p.type === 'sync' || p.template) continue;
    const db = pages.get(p.parent);
    if (db?.type === 'db') for (const x of db.db.props) { const v = p.props[x.id]; if (x.type === 'date' && v?.remind != null && v.start && !isDone(p, db)) add(`${p.id}:${x.id}:${v.start}:${v.remind}`, v.start, v.remind, p.title || 'Untitled', p.id); }
    walk(p.blocks, (b) => { if (b.html?.includes('data-remind')) for (const m of b.html.matchAll(/data-date="([^"]+)" data-remind="(\d+)"/g)) add(`${b.id}:${m[1]}:${m[2]}`, m[1], m[2], strip(b.html).replace(/@[^⏰]*⏰/, '').trim().slice(0, 100) || p.title || 'Untitled', p.id); });
  }
  return out;
}
