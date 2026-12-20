// Formula language: Notion-style syntax, parsed to a tree and evaluated without eval().
export const toD = (s) => {
  if (s instanceof Date) return s;
  if (!s) return null;
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(s);
  return m && !/Z|[+-]\d\d:\d\d$/.test(s) ? new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : new Date(s);
};
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const MON = 'January February March April May June July August September October November December'.split(' ');
const DAY = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
export const fmtDate = (d, f = 'MMM D, YYYY') => !d || isNaN(d) ? '' : f.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|ss|A|a/g, (t, lit) => lit ?? ({ YYYY: d.getFullYear(), YY: p2(d.getFullYear() % 100), MMMM: MON[d.getMonth()], MMM: MON[d.getMonth()].slice(0, 3), MM: p2(d.getMonth() + 1), M: d.getMonth() + 1, DD: p2(d.getDate()), D: d.getDate(), dddd: DAY[d.getDay()], ddd: DAY[d.getDay()].slice(0, 3), HH: p2(d.getHours()), H: d.getHours(), hh: p2(d.getHours() % 12 || 12), h: d.getHours() % 12 || 12, mm: p2(d.getMinutes()), ss: p2(d.getSeconds()), A: d.getHours() < 12 ? 'AM' : 'PM', a: d.getHours() < 12 ? 'am' : 'pm' })[t]);
export const isoWeek = (d) => {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate()); t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const w1 = new Date(t.getFullYear(), 0, 4); return 1 + Math.round(((t - w1) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7);
};

function lex(src) {
  const out = []; const re = /\s+|\/\*[\s\S]*?\*\/|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\d+(?:\.\d+)?|\.\d+)|([\p{L}_][\p{L}\p{N}_]*)|(==|!=|>=|<=|&&|\|\||[-+*\/%^()<>,.?:!\[\]])/uy;
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i; const m = re.exec(src);
    if (!m) throw new Error(`Unexpected "${src[i]}"`);
    i = re.lastIndex;
    if (m[1]) out.push({ k: 'str', v: m[1].slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c) });
    else if (m[2]) out.push({ k: 'num', v: +m[2] }); else if (m[3]) out.push({ k: 'id', v: m[3] }); else if (m[4]) out.push({ k: 'op', v: m[4] });
  }
  out.push({ k: 'end', v: 'end of formula' }); return out;
}
const PREC = new Map(Object.entries({ '?': 1, or: 2, '||': 2, and: 3, '&&': 3, '==': 4, '!=': 4, '>': 5, '<': 5, '>=': 5, '<=': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '^': 9, '.': 11 }));
export function parse(src) {
  const t = lex(src); let i = 0;
  const is = (v) => t[i].v === v && t[i].k !== 'str';
  const want = (v) => { if (!is(v)) throw new Error(`Expected "${v}" but found "${t[i].v}"`); i++; };
  const args = (end) => { const a = []; while (!is(end)) { a.push(expr(0)); if (!is(end)) want(','); } i++; return a; };
  function atom() {
    const x = t[i++];
    if (x.k === 'num' || x.k === 'str') return { t: 'lit', v: x.v };
    if (x.v === '(') { const e = expr(0); want(')'); return e; }
    if (x.v === '[') return { t: 'list', a: args(']') };
    if (x.v === '-') return { t: 'call', n: 'unaryMinus', a: [expr(8)] };
    if (x.v === '!' || x.v === 'not') return { t: 'call', n: 'not', a: [expr(8)] };
    if (x.k === 'id') {
      if (x.v === 'true' || x.v === 'false') return { t: 'lit', v: x.v === 'true' };
      if (is('(')) { i++; return { t: 'call', n: x.v, a: args(')') }; }
      return { t: 'var', n: x.v };
    }
    throw new Error(`Unexpected "${x.v}"`);
  }
  function expr(min) {
    let l = atom();
    for (;;) {
      const o = t[i]; const p = o.k === 'str' ? 0 : PREC.get(o.v);
      if (!p || p <= min) return l;
      i++;
      if (o.v === '?') { const a = expr(0); want(':'); l = { t: 'call', n: 'if', a: [l, a, expr(0)] }; }
      else if (o.v === '.') {
        const n = t[i++]; if (n.k !== 'id') throw new Error('Expected a name after "."');
        if (is('(')) { i++; l = { t: 'call', n: n.v, a: [l, ...args(')')] }; } else l = { t: 'member', o: l, n: n.v };
      } else l = { t: 'bin', o: o.v, l, r: expr(o.v === '^' ? p - 1 : p) };
    }
  }
  const e = expr(0); if (t[i].k !== 'end') throw new Error(`Unexpected "${t[i].v}"`); return e;
}

export const str = (v) => v == null ? '' : v instanceof Date ? fmtDate(v, v.getHours() || v.getMinutes() ? 'MMM D, YYYY h:mm A' : 'MMM D, YYYY') + (v.end ? ` → ${str(v.end)}` : '') : Array.isArray(v) ? v.map(str).join(', ') : typeof v === 'object' ? v.title || '' : typeof v === 'number' ? String(+v.toPrecision(12)) : String(v);
const num = (v) => v instanceof Date ? +v : Array.isArray(v) ? v.length : v === '' || v == null ? 0 : Number(v);
const empty = (v) => v == null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length);
const truthy = (v) => !empty(v);
const eq = (a, b) => a instanceof Date || b instanceof Date ? +a === +b : Array.isArray(a) && !Array.isArray(b) ? a.length === 1 && a[0] === b : typeof a === 'object' && a ? a === b || (a.id ? a.id === b?.id : JSON.stringify(a) === JSON.stringify(b)) : (a ?? '') === (b ?? '');
const MS = { week: 6048e5, day: 864e5, hour: 36e5, minute: 6e4, second: 1e3, millisecond: 1 }, MO = { year: 12, quarter: 3, month: 1 };
const unit = (u) => { u = String(u).replace(/s$/, ''); if (!MS[u] && !MO[u]) throw new Error(`Unknown unit "${u}"`); return u; };
const shift = (d, n, u) => {
  if (!d) return null; const r = new Date(d); n = num(n); u = unit(u);
  if (MO[u]) { const day = r.getDate(); r.setDate(1); r.setMonth(r.getMonth() + n * MO[u]); r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate())); }
  else if (u === 'week' || u === 'day') r.setDate(r.getDate() + n * (u === 'week' ? 7 : 1)); else r.setTime(+r + n * MS[u]);
  return r;
};
const between = (a, b, u) => {
  if (!a || !b) return null; u = unit(u); const s = a >= b ? 1 : -1;
  if (MO[u]) { const [hi, lo] = s > 0 ? [a, b] : [b, a]; let m = (hi.getFullYear() - lo.getFullYear()) * 12 + hi.getMonth() - lo.getMonth(); if (shift(lo, m, 'month') > hi) m--; return s * Math.trunc(m / MO[u]) || 0; }
  const tz = u === 'day' || u === 'week' ? (b.getTimezoneOffset() - a.getTimezoneOffset()) * 6e4 : 0;
  return Math.trunc((a - b + tz) / MS[u]) || 0;
};
const nums = (a) => a.flat(9).filter((x) => x != null && x !== '').map(num).filter((x) => !isNaN(x));
const list = (v) => Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
const rx = (s, f = '') => new RegExp(String(s).slice(0, 300), f + 'u');
const mean = (a) => { const n = nums(a); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; };
const median = (a) => { const n = nums(a).sort((x, y) => x - y); return n.length ? (n[(n.length - 1) >> 1] + n[n.length >> 1]) / 2 : null; };
const cap = (n) => Math.min(1000, Math.max(0, Math.floor(num(n))));
export const FN = {
  unaryMinus: (a) => -num(a), not: (a) => !truthy(a), and: (...a) => a.every(truthy), or: (...a) => a.some(truthy), empty, equal: eq, unequal: (a, b) => !eq(a, b),
  length: (a) => Array.isArray(a) ? a.length : str(a).length,
  contains: (a, b) => Array.isArray(a) ? a.some((x) => eq(x, b) || str(x) === str(b)) : str(a).includes(str(b)), includes: (a, b) => FN.contains(a, b),
  substring: (s, a, b) => str(s).substring(num(a), b == null ? undefined : num(b)), test: (s, r) => rx(r).test(str(s)), match: (s, r) => [...(str(s).match(rx(r, 'g')) || [])],
  replace: (s, r, w) => str(s).replace(rx(r), str(w)), replaceAll: (s, r, w) => str(s).replace(rx(r, 'g'), str(w)),
  lower: (s) => str(s).toLowerCase(), upper: (s) => str(s).toUpperCase(), trim: (s) => str(s).trim(), repeat: (s, n) => str(s).repeat(cap(n)),
  padStart: (s, n, c = ' ') => str(s).padStart(cap(n), str(c)), padEnd: (s, n, c = ' ') => str(s).padEnd(cap(n), str(c)),
  format: str, style: (s) => str(s), unstyle: (s) => str(s), link: (s) => str(s),
  split: (s, d = ' ') => str(s).split(str(d)), join: (a, d = ', ') => list(a).map(str).join(str(d)), concat: (...a) => a.some(Array.isArray) ? a.flat() : a.map(str).join(''),
  toNumber: num, abs: (a) => Math.abs(num(a)), ceil: (a) => Math.ceil(num(a)), floor: (a) => Math.floor(num(a)), sqrt: (a) => Math.sqrt(num(a)), cbrt: (a) => Math.cbrt(num(a)),
  exp: (a) => Math.exp(num(a)), ln: (a) => Math.log(num(a)), log10: (a) => Math.log10(num(a)), log2: (a) => Math.log2(num(a)), sign: (a) => Math.sign(num(a)), pi: () => Math.PI, e: () => Math.E,
  add: (a, b) => num(a) + num(b), subtract: (a, b) => num(a) - num(b), multiply: (a, b) => num(a) * num(b), divide: (a, b) => num(a) / num(b), mod: (a, b) => num(a) % num(b), pow: (a, b) => num(a) ** num(b),
  round: (a, n = 0) => { const k = 10 ** num(n); return Math.round((num(a) + Number.EPSILON) * k) / k; },
  min: (...a) => { const n = nums(a); return n.length ? Math.min(...n) : null; }, max: (...a) => { const n = nums(a); return n.length ? Math.max(...n) : null; },
  sum: (...a) => nums(a).reduce((x, y) => x + y, 0), mean: (...a) => mean(a), average: (...a) => mean(a), median: (...a) => median(a),
  now: () => new Date(), today: () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); },
  date: (d) => d?.getDate(), day: (d) => d ? d.getDay() || 7 : null, week: (d) => d && isoWeek(d), month: (d) => d && d.getMonth() + 1, year: (d) => d?.getFullYear(), hour: (d) => d?.getHours(), minute: (d) => d?.getMinutes(),
  dateAdd: shift, dateSubtract: (d, n, u) => shift(d, -num(n), u), dateBetween: between, dateStart: (d) => d && new Date(+d), dateEnd: (d) => d && (d.end || d),
  dateRange: (a, b) => { if (!a) return null; const r = new Date(+a); r.end = b; return r; }, timestamp: (d) => d && +d, fromTimestamp: (n) => new Date(num(n)), formatDate: (d, f) => fmtDate(d, f), parseDate: (s) => toD(str(s)),
  at: (a, i) => list(a).at(num(i)), first: (a) => list(a)[0], last: (a) => list(a).at(-1), slice: (a, s, e) => (Array.isArray(a) ? a : str(a)).slice(num(s), e == null ? undefined : num(e)),
  sort: (a) => [...list(a)].sort((x, y) => x > y ? 1 : x < y ? -1 : 0), reverse: (a) => [...list(a)].reverse(), unique: (a) => list(a).filter((x, i, l) => l.findIndex((y) => eq(x, y)) === i), flat: (a) => list(a).flat(), count: (a) => list(a).length,
  name: (p) => str(p), id: (p) => p?.id || '',
};
const LAZY = {
  if: (a, ev) => truthy(ev(a[0])) ? ev(a[1]) : a[2] ? ev(a[2]) : null,
  ifs: (a, ev) => { for (let i = 0; i + 1 < a.length; i += 2) if (truthy(ev(a[i]))) return ev(a[i + 1]); return a.length % 2 ? ev(a.at(-1)) : null; },
  let: (a, ev) => ev(a[2], { [a[0].n]: ev(a[1]) }),
  lets: (a, ev) => { const v = {}; for (let i = 0; i + 1 < a.length; i += 2) v[a[i].n] = ev(a[i + 1], v); return ev(a.at(-1), v); },
};
const each = (f) => (a, ev) => f(list(ev(a[0])), (x, i) => ev(a[1], { current: x, index: i }));
Object.assign(LAZY, {
  map: each((l, f) => l.map(f)), filter: each((l, f) => l.filter((x, i) => truthy(f(x, i)))), some: each((l, f) => l.some((x, i) => truthy(f(x, i)))),
  every: each((l, f) => l.every((x, i) => truthy(f(x, i)))), find: each((l, f) => l.find((x, i) => truthy(f(x, i)))), findIndex: each((l, f) => l.findIndex((x, i) => truthy(f(x, i)))),
});
export const FN_NAMES = [...Object.keys(LAZY), ...Object.keys(FN)].filter((n) => n !== 'unaryMinus');

// getProp(name, target?) supplies property values; target is set for lookups such as current.prop("Status").
export function evaluate(ast, getProp) {
  let steps = 0;
  const run = (n, env) => {
    if (++steps > 200000) throw new Error('Formula is too heavy');
    const ev = (x, add) => { if (!x) throw new Error('Missing argument'); return run(x, add ? { ...env, ...add } : env); };
    if (n.t === 'lit') return n.v;
    if (n.t === 'list') return n.a.map((x) => ev(x));
    if (n.t === 'var') { if (Object.hasOwn(env, n.n)) return env[n.n]; throw new Error(`Unknown name "${n.n}". Use prop("${n.n}") for a property`); }
    if (n.t === 'member') return getProp(n.n, ev(n.o));
    if (n.t === 'bin') {
      const { o } = n;
      if (o === 'and' || o === '&&') return truthy(ev(n.l)) && truthy(ev(n.r));
      if (o === 'or' || o === '||') return truthy(ev(n.l)) || truthy(ev(n.r));
      const a = ev(n.l), b = ev(n.r);
      switch (o) {
        case '+': return typeof a === 'string' || typeof b === 'string' || Array.isArray(a) ? str(a) + str(b) : num(a) + num(b);
        case '-': return num(a) - num(b); case '*': return num(a) * num(b); case '/': return num(a) / num(b); case '%': return num(a) % num(b); case '^': return num(a) ** num(b);
        case '==': return eq(a, b); case '!=': return !eq(a, b);
      }
      if (a == null || b == null) return false;
      return o === '>' ? a > b : o === '<' ? a < b : o === '>=' ? a >= b : a <= b;
    }
    if (n.n === 'prop') return n.a.length > 1 ? getProp(ev(n.a[1]), ev(n.a[0])) : getProp(ev(n.a[0]));
    if (Object.hasOwn(LAZY, n.n)) return LAZY[n.n](n.a, ev);
    if (!Object.hasOwn(FN, n.n)) throw new Error(`Unknown function "${n.n}"`);
    return FN[n.n](...n.a.map((x) => ev(x)));
  };
  return run(ast, {});
}
