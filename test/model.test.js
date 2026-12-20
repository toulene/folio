import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, evaluate, toD } from '../public/js/formula.js';
import * as M from '../public/js/model.js';

const ev = (s, props = {}) => evaluate(parse(s), (n) => props[n]);

test('formulas', () => {
  assert.equal(ev('1 + 2 * 3 ^ 2'), 19);
  assert.equal(ev('(1+2)*3'), 9);
  assert.equal(ev('-2 + 5'), 3);
  assert.equal(ev('2 ^ 3 ^ 2'), 512);
  assert.equal(ev('10 - 3 - 2'), 5);
  assert.equal(ev('if(prop("a") > 3, "big", "small")', { a: 4 }), 'big');
  assert.equal(ev('true ? 1 : false ? 2 : 3'), 1);
  assert.equal(ev('"a" == "a" and not false'), true);
  assert.equal(ev('!true || 2 > 1'), true);
  assert.equal(ev('[1,2,3].map(current * 2).sum()'), 12);
  assert.deepEqual(ev('[3,1,2].filter(current > 1).sort()'), [2, 3]);
  assert.equal(ev('let(x, 5, x * x)'), 25);
  assert.equal(ev('lets(a, 2, b, a + 1, a * b)'), 6);
  assert.equal(ev('ifs(false, 1, true, 2, 3)'), 2);
  assert.equal(ev('dateBetween(prop("b"), prop("a"), "days")', { a: toD('2026-01-01'), b: toD('2026-01-31') }), 30);
  assert.equal(ev('formatDate(dateAdd(prop("a"), 1, "month"), "YYYY-MM-DD")', { a: toD('2026-01-31') }), '2026-02-28');
  assert.equal(ev('"x" + 1.5'), 'x1.5');
  assert.equal(ev('round(1.005, 2)'), 1.01);
  assert.equal(ev('prop("t").upper().length()', { t: 'abc' }), 3);
  assert.throws(() => parse('1 +'));
  assert.throws(() => ev('nope(1)'));
  assert.throws(() => ev('constructor(1)'));
  assert.throws(() => ev('1 constructor 2'));
});

test('filter, sort, rollup, relation, automations', () => {
  const db = M.mkDb(), pages = new Map([[db.id, db]]), page = (i) => pages.get(i), ctx = { page };
  const st = M.mkProp('status', 'Status'), due = M.mkProp('date', 'Due'), n = M.mkProp('number', 'N'); db.db.props.push(st, due, n);
  const add = (title, props = {}) => { const r = M.newRow(db, { title }); Object.assign(r.props, props); pages.set(r.id, r); return r; };
  const done = st.options[2].id, titles = (v, rows) => M.queryRows(rows, v, db, ctx).map((r) => r.title).join('');
  const a = add('a', { [n.id]: 10, [due.id]: { start: '2020-01-01' } }), b = add('b', { [n.id]: 9, [st.id]: done }), c = add('c'), rows = [a, b, c];
  assert.deepEqual(rows.map((r) => r.num), [1, 2, 3]);

  const v = M.mkView('table', '', { sorts: [{ prop: n.id, dir: 'desc' }] });
  assert.equal(titles(v, rows), 'abc');
  v.filter.rules.push({ prop: st.id, cond: 'not', val: 'group:done' }); assert.equal(titles(v, rows), 'ac');
  v.filter.rules.push({ prop: due.id, cond: 'rel', val: 'overdue' }); assert.equal(titles(v, rows), 'a');

  const proj = M.mkDb(); pages.set(proj.id, proj);
  const back = M.mkProp('relation', 'Tasks', { db: db.id }), rel = M.mkProp('relation', 'Project', { db: proj.id, back: back.id }); back.back = rel.id;
  proj.db.props.push(back); db.db.props.push(rel);
  const p = M.newRow(proj, { title: 'P' }); pages.set(p.id, p);
  for (const r of [a, b]) { r.props[rel.id] = [p.id]; M.syncRelation(r, rel, [], [p.id], page); }
  assert.deepEqual(p.props[back.id], [a.id, b.id]);
  const roll = M.mkProp('rollup', 'Done', { rel: back.id, target: st.id, fn: 'pdone' }); proj.db.props.push(roll);
  assert.equal(M.value(p, roll, ctx), 0.5);
  const f = M.mkProp('formula', 'Sum', { formula: 'prop("Tasks").map(current.prop("N")).sum()' }); proj.db.props.push(f);
  assert.equal(M.value(p, f, ctx), 19);
  const loop = M.mkProp('formula', 'L', { formula: 'prop("L")' }); db.db.props.push(loop);
  assert.equal(M.value(a, loop, ctx), null);

  db.db.autos.push({ on: true, trigger: { type: 'changed', prop: st.id, val: done }, actions: [{ type: 'set', prop: due.id, val: 'now' }, { type: 'notify', text: '{title}!' }, { type: 'add', db: proj.id, title: 'Review {title}' }] });
  const r = M.runAutomations(db, c, { type: 'changed', prop: st.id, val: done }, page);
  assert.equal(c.props[due.id].start, M.ymd(new Date()));
  assert.equal(r.notices[0].text, 'c!');
  assert.equal(r.created[0].title, 'Review c');
  assert.equal(M.runAutomations(db, c, { type: 'added' }, page).notices.length, 0);
});
