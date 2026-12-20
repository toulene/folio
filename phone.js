// Phone reminders through ntfy. Upcoming reminders are handed to ntfy ahead of time (it holds them
// for up to 3 days), so they arrive even when this computer is off.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { reminders } from './public/js/model.js';

const HOUR = 3600e3, AHEAD = 70 * HOUR, LATE = 15 * 60e3, MAX = 60;
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
// Anyone who knows the channel name can read it, so it has to be impossible to guess.
const newTopic = () => 'folio-' + [0, 1, 2].map(() => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('')).join('-');

export function createPhone({ file, pages, write, base = 'https://ntfy.sh', wait = 3000 }) {
  let st = { on: false, topic: '', sent: {} }, timer, running = null, again = false, error = '';
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* not set up yet */ }
  const keep = () => write(file, JSON.stringify(st));
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(10e3) });
    if (!r.ok && !(method === 'DELETE' && r.status === 404)) throw new Error(r.status === 429 ? 'ntfy is limiting messages for now. Folio will try again.' : `ntfy answered with error ${r.status}.`);
  };
  async function pass() {
    const now = Date.now(), want = new Map();
    if (st.on) for (const r of reminders(pages()).filter((x) => x.at > now - LATE && x.at < now + AHEAD).sort((a, b) => a.at - b.at).slice(0, MAX)) {
      want.set(crypto.createHash('sha256').update(r.key).digest('hex').slice(0, 20), r);
    }
    for (const [id, s] of Object.entries(st.sent)) {
      if (s.at < now - 7 * 24 * HOUR) delete st.sent[id];
      else if (s.at > now && !want.has(id)) { await call('DELETE', `/${st.topic}/${id}`); delete st.sent[id]; keep(); }
    }
    for (const [id, r] of want) {
      const old = st.sent[id]; if (old && (old.name === r.name || old.at <= now)) continue;
      await call('POST', '/', { topic: st.topic, title: r.name.slice(0, 200), message: r.when, tags: ['alarm_clock'], priority: 4, sequence_id: id, ...(r.at > Date.now() + 12e3 ? { delay: String(Math.round(r.at / 1000)) } : {}) });
      st.sent[id] = { at: r.at, name: r.name }; keep();
    }
  }
  // One pass at a time. A change made during a pass starts another one after it.
  function sync() {
    clearTimeout(timer); timer = null;
    if (!st.on && !Object.keys(st.sent).length) return Promise.resolve();
    if (running) { again = true; return running; }
    return (running = (async () => {
      do { again = false; try { await pass(); error = ''; } catch (e) { error = /^ntfy/.test(e.message) ? e.message : 'Folio could not reach ntfy. Check your internet connection.'; again = false; timer = setTimeout(sync, 60e3); timer.unref?.(); } } while (again);
      running = null;
    })());
  }
  const changed = () => { if (!st.on) return; clearTimeout(timer); timer = setTimeout(sync, wait); };
  setInterval(sync, 10 * 60e3).unref(); if (st.on) changed();
  const info = () => ({ on: st.on, topic: st.topic, error, waiting: Object.values(st.sent).filter((s) => s.at > Date.now()).length });
  return {
    info, changed, sync,
    // Before the app closes: send anything that is still waiting.
    finish: () => (timer || running ? sync() : Promise.resolve()),
    async set(on) { st.on = !!on; st.topic ||= newTopic(); keep(); await sync(); return info(); },
    async test() { await call('POST', '/', { topic: st.topic, title: 'Folio is connected', message: 'Your study reminders will arrive here.', tags: ['tada'], priority: 4 }); },
  };
}
