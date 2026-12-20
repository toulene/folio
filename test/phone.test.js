import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPhone } from '../phone.js';
import { mkDb, mkProp, newRow, ymd } from '../public/js/model.js';

test('phone reminders are scheduled, moved, cancelled and retried', async () => {
  const log = []; let fail = false;
  const srv = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; log.push({ m: q.method, u: q.url, b: b && JSON.parse(b) }); r.statusCode = fail ? 500 : 200; r.end('{}'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'folio-')), 'phone.json');
  const at = (min) => { const d = new Date(Date.now() + min * 6e4); return `${ymd(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const db = mkDb({}), date = mkProp('date'), status = mkProp('status'); db.db.props.push(date, status);
  const add = (title, min, o = {}) => { const r = newRow(db, { title, props: { [date.id]: { start: at(min), remind: '0' } }, ...o }); pages.set(r.id, r); return r; };
  const pages = new Map([[db.id, db]]), take = () => log.splice(0);
  const opt = { file, pages: () => pages, write: fs.writeFileSync, base: `http://127.0.0.1:${srv.address().port}`, wait: 1e6 };
  const p = createPhone(opt);
  const maths = add('Maths', 60); add('Far away', 60 * 24 * 5); add('Long gone', -60 * 5); add('Template', 60, { template: true });

  await p.sync(); assert.equal(take().length, 0, 'nothing leaves the computer while off');
  const i = await p.set(true); let l = take();
  assert.match(i.topic, /^folio-(\w{4}-){2}\w{4}$/); assert.equal(i.waiting, 1);
  assert.equal(l.length, 1); assert.equal(l[0].b.title, 'Maths'); assert.equal(l[0].b.topic, i.topic);
  assert.ok(Math.abs(l[0].b.delay * 1000 - (Date.now() + 36e5)) < 61e3);
  await p.sync(); assert.equal(take().length, 0, 'no duplicates');

  const first = l[0].b.sequence_id; maths.title = 'Maths ch. 2'; await p.sync(); l = take();
  assert.equal(l.length, 1); assert.equal(l[0].b.sequence_id, first, 'a rename replaces the same alert');
  maths.props[date.id] = { start: at(120), remind: '30' }; await p.sync(); l = take();
  assert.deepEqual(l.map((x) => x.m), ['DELETE', 'POST']); assert.equal(l[0].u, `/${i.topic}/${first}`);
  maths.props[status.id] = status.options.find((o) => o.group === 'done').id; await p.sync(); l = take();
  assert.deepEqual(l.map((x) => x.m), ['DELETE'], 'a finished task is cancelled'); assert.equal(p.info().waiting, 0);

  fail = true; add('Physics', 30); await p.sync(); assert.match(p.info().error, /ntfy/); fail = false; take();
  await p.finish(); assert.equal(take().length, 1, 'retried'); assert.equal(p.info().error, '');
  const q = createPhone(opt); await q.sync(); assert.equal(take().length, 0, 'remembered after restart');
  await q.set(false); assert.deepEqual(take().map((x) => x.m), ['DELETE'], 'turning off cancels everything');
  srv.close(); srv.closeAllConnections();
});
