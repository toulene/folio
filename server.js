// Folio server: serves the app, stores every page as a JSON file under ./data,
// keeps version history, and proxies AI calls so the API key never reaches the browser.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { createPhone } from './phone.js';
import { runAutomations, formFields, esc, newRow } from './public/js/model.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, 'public');
const DATA = path.resolve(process.env.FOLIO_DATA || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT || 4321);
const PASSWORD = process.env.FOLIO_PASSWORD || '';
const LAN = process.argv.includes('--lan');
if (LAN && PASSWORD.length < 8) {
  console.error('Network mode needs a password of at least 8 characters in FOLIO_PASSWORD. Not starting.');
  process.exit(1);
}
const dir = (...p) => path.join(DATA, ...p);
for (const d of ['pages', 'history', 'files', 'site']) fs.mkdirSync(dir(d), { recursive: true });

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeAtomic = (f, text) => { const t = `${f}.${crypto.randomUUID()}.tmp`; fs.writeFileSync(t, text); fs.renameSync(t, f); };
const pages = new Map();
for (const f of fs.readdirSync(dir('pages'))) if (f.endsWith('.json')) {
  const p = readJSON(dir('pages', f));
  if (p?.id) pages.set(p.id, p); else console.warn('Skipped unreadable page file:', f);
}
let ws = readJSON(dir('workspace.json'), null);
let secrets = readJSON(dir('secrets.json'), {});

// Phone reminders. Desktop app awaits phone.finish() before it closes.
export const phone = createPhone({ file: dir('phone.json'), pages: () => pages, write: writeAtomic, base: process.env.FOLIO_NTFY || undefined });

const clients = new Set();
const broadcast = (msg, from) => { for (const c of clients) if (c.cid !== from) c.res.write(`data: ${JSON.stringify(msg)}\n\n`); };

const versions = (id) => { try { return fs.readdirSync(dir('history', id)).map((f) => parseInt(f)).sort((a, b) => b - a); } catch { return []; } };
function snapshot(p, force) {
  if (!force && Date.now() - (versions(p.id)[0] || 0) < 5 * 60e3) return;
  fs.mkdirSync(dir('history', p.id), { recursive: true });
  fs.writeFileSync(dir('history', p.id, `${Date.now()}.json`), JSON.stringify(p));
}
const content = (p) => JSON.stringify([p.blocks, p.title, p.props, p.db]);
function savePage(p, from, force) {
  const old = pages.get(p.id);
  // A stale revision means another device saved in between: keep that version in history.
  if (old && old !== p && content(old) !== content(p)) snapshot(old, force || (p.rev || 0) !== (old.rev || 0));
  p.rev = (old?.rev || 0) + 1;
  pages.set(p.id, p);
  writeAtomic(dir('pages', `${p.id}.json`), JSON.stringify(p));
  broadcast({ t: 'page', page: p }, from); phone.changed();
  return p.rev;
}

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', md: 'text/markdown; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', pdf: 'application/pdf', webmanifest: 'application/manifest+json' };
const INLINE = /^(png|jpe?g|gif|webp|avif|mp4|webm|mov|mp3|wav|ogg|m4a|pdf)$/;

const body = (req, max = 64e6) => new Promise((res, rej) => {
  const parts = []; let n = 0;
  req.on('data', (c) => { n += c.length; if (n > max) { rej(Object.assign(new Error('Too large'), { code: 413 })); req.destroy(); } else parts.push(c); });
  req.on('end', () => res(Buffer.concat(parts).toString())); req.on('error', rej);
});
const json = (res, data, code = 200) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };
const html = (res, text, code = 200) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self' https: data:; script-src 'none'; style-src 'self' 'unsafe-inline'; form-action 'self'" }); res.end(text); };
const shell = (title, inner) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="stylesheet" href="/style.css"><body class="site">${inner}</body></html>`;

function sendFile(req, res, file, headers = {}) {
  let st; try { st = fs.statSync(file); } catch { return json(res, { error: 'Not found' }, 404); }
  if (!st.isFile()) return json(res, { error: 'Not found' }, 404);
  const h = { 'content-type': TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', ...headers };
  const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (r && +r[1] < st.size) {
    const a = +r[1], b = Math.min(r[2] ? +r[2] : st.size - 1, st.size - 1);
    res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${st.size}`, 'content-length': b - a + 1 });
    return fs.createReadStream(file, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { ...h, 'content-length': st.size });
  fs.createReadStream(file).pipe(res);
}

// Link previews fetch a URL on the user's behalf, so private network addresses are refused.
const privateIP = (ip) => net.isIPv6(ip) ? /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i.test(ip) : /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip);
async function unfurl(url, hops = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || hops > 4) throw new Error('Unsupported link');
  const addrs = await dns.lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true });
  if (addrs.some((a) => privateIP(a.address))) throw new Error('Private address');
  const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(7000), headers: { 'user-agent': 'Mozilla/5.0 (link preview)', accept: 'text/html' } });
  if (r.status >= 300 && r.status < 400 && r.headers.get('location')) return unfurl(new URL(r.headers.get('location'), u).href, hops + 1);
  let text = ''; const dec = new TextDecoder();
  if (r.body) for await (const c of r.body) { text += dec.decode(c, { stream: true }); if (text.length > 400e3) break; }
  const meta = (n) => text.match(new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*>`, 'i'))?.[0].match(/content=(["'])([\s\S]*?)\1/i)?.[2];
  const un = (s) => (s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
  const img = meta('og:image');
  return { title: un(meta('og:title') || text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || u.hostname, desc: un(meta('og:description') || meta('description')).slice(0, 240), image: img ? new URL(un(img), u).href : '' };
}

async function ai(req, res) {
  const { system, messages, model, effort } = JSON.parse(await body(req));
  let Anthropic;
  try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); } catch { return json(res, { error: 'AI package missing. Run "npm install" in the folio folder, then restart.' }, 500); }
  const ctl = new AbortController(); res.on('close', () => ctl.abort());
  const m = /^claude-[a-z0-9-]+$/.test(model || '') ? model : 'claude-opus-5-5';
  // If a safety classifier declines a request, let the API retry it on its recommended fallback model.
  const fallback = /^claude-(opus-5|sonnet-5-5|fable-5)/.test(m) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {};
  const start = () => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); };
  try {
    // With no saved key the SDK falls back to ANTHROPIC_API_KEY or an `ant auth login` session.
    const client = new Anthropic(secrets.anthropicKey ? { apiKey: secrets.anthropicKey } : {});
    const stream = client.beta.messages.stream({ model: m, max_tokens: 32000, output_config: { effort: effort || 'low' }, system, messages, ...fallback }, { signal: ctl.signal });
    for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { start(); res.write(ev.delta.text); }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal' && !res.headersSent) return json(res, { error: 'The model declined this request.' }, 422);
    start();
    if (final.stop_reason === 'refusal') res.write('\n\n[The model stopped here and declined to continue.]');
    if (final.stop_reason === 'max_tokens') res.write('\n\n[Cut off: the answer reached the length limit.]');
    res.end();
  } catch (e) {
    if (ctl.signal.aborted) return;
    let msg = e.message;
    if (e instanceof Anthropic.AuthenticationError || /authentication|apiKey|credential/i.test(msg)) msg = 'AI is not connected. Add an Anthropic API key in Settings > AI.';
    else if (e instanceof Anthropic.RateLimitError) msg = 'Rate limit reached. Wait a moment and try again.';
    else if (e instanceof Anthropic.APIConnectionError) msg = 'Could not reach the AI service. Check your internet connection.';
    if (res.headersSent) { res.write(`\n\n[Stopped: ${msg}]`); res.end(); } else json(res, { error: msg }, 502);
  }
}

function formPage(db, view, done) {
  const input = ({ prop: p, required }) => {
    const n = `name="${esc(p.id)}" id="${esc(p.id)}" ${required ? 'required' : ''}`;
    if (p.type === 'select' || p.type === 'status') return `<select ${n}><option value="">Choose…</option>${(p.options || []).map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select>`;
    if (p.type === 'multi') return (p.options || []).map((o) => `<label class="opt"><input type="checkbox" name="${esc(p.id)}" value="${esc(o.id)}"> ${esc(o.name)}</label>`).join('');
    if (p.type === 'checkbox') return `<input type="checkbox" ${n} value="1">`;
    if (p.type === 'text') return `<textarea rows="3" ${n}></textarea>`;
    return `<input ${n} type="${{ number: 'number', date: 'date', email: 'email', url: 'url', phone: 'tel' }[p.type] || 'text'}" ${p.type === 'number' ? 'step="any"' : ''}>`;
  };
  const fields = formFields(db, view).map((x) => `<div class="field"><label for="${esc(x.prop.id)}">${esc(x.prop.name)}${x.required ? ' *' : ''}</label>${input(x)}</div>`).join('');
  return shell(view.formTitle || db.title, `<main class="formpage"><h1>${esc(view.formTitle || db.title)}</h1>${done ? `<p>${esc(done)}</p><p><a href="">Send another response</a></p>` : `${view.formDesc ? `<p>${esc(view.formDesc)}</p>` : ''}<form method="post">${fields}<button class="btn primary">Submit</button></form>`}</main>`);
}
async function form(req, res, db, view) {
  if (!view || db.trash || !view.formOpen) return html(res, shell('Form closed', '<main class="formpage"><h1>This form is not accepting responses</h1></main>'), 404);
  if (req.method !== 'POST') return html(res, formPage(db, view));
  const q = new URLSearchParams(await body(req, 1e6)), props = {}; let title = '';
  for (const { prop, required } of formFields(db, view)) {
    const v = (q.get(prop.id) || '').trim();
    if (required && !v) return html(res, formPage(db, view), 400);
    if (prop.type === 'title') title = v;
    else if (v) props[prop.id] = prop.type === 'number' ? Number(v) || 0 : prop.type === 'checkbox' ? true : prop.type === 'multi' ? q.getAll(prop.id) : prop.type === 'date' ? { start: v } : v;
  }
  const row = newRow(db, { title, props });
  pages.set(row.id, row);
  const auto = runAutomations(db, row, { type: 'added' }, (id) => pages.get(id));
  for (const x of new Set([row, db, ...auto.created])) savePage(x);
  broadcast({ t: 'notify', items: [{ text: `New response in ${db.title || 'Untitled'}: ${title}`, page: row.id }, ...auto.notices] });
  return html(res, formPage(db, view, view.formDone || 'Thanks. Your response was saved.'));
}

const sessions = new Set();
const same = (a, b) => { const h = (s) => crypto.createHash('sha256').update(s).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
let fails = 0; setInterval(() => { fails = 0; }, 60e3).unref();

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname), M = req.method; let m;
  // Rejecting unknown host names blocks DNS-rebinding attacks from other websites.
  if (!LAN && !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host || '')) return json(res, { error: 'Unknown host' }, 403);

  // Public: published pages, forms, and files (file links carry an unguessable id).
  if ((m = /^\/p\/([a-z0-9-]+)$/.exec(p))) { const s = readJSON(dir('site', `${m[1]}.json`)); return s ? html(res, shell(s.title, s.html)) : html(res, shell('Not found', '<main class="formpage"><h1>This page is not published</h1></main>'), 404); }
  if ((m = /^\/f\/([a-z0-9]+)\/([a-z0-9]+)$/.exec(p))) { const db = pages.get(m[1]); return form(req, res, db, db?.db?.views.find((v) => v.id === m[2] && v.type === 'form')); }
  if ((m = /^\/files\/([a-f0-9]{16})\/([^/\\]+)$/.exec(p)) && m[2] !== '..') {
    const safe = INLINE.test(path.extname(m[2]).slice(1).toLowerCase());
    return sendFile(req, res, dir('files', m[1], m[2]), { 'cache-control': 'private, max-age=31536000', ...(safe ? {} : { 'content-disposition': 'attachment', 'content-security-policy': 'sandbox' }) });
  }
  if (p === '/style.css') return sendFile(req, res, path.join(PUB, 'style.css'), { 'cache-control': 'no-cache' });

  if (PASSWORD && !sessions.has(/folio=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1])) {
    if (p === '/login' && M === 'POST' && fails < 10) {
      if (same(new URLSearchParams(await body(req, 1e4)).get('password') || '', PASSWORD)) {
        const t = crypto.randomBytes(24).toString('hex'); sessions.add(t);
        res.writeHead(303, { location: '/', 'set-cookie': `folio=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` }); return res.end();
      }
      fails++;
    }
    if (p.startsWith('/api/')) return json(res, { error: 'Sign in' }, 401);
    return html(res, shell('Sign in', '<main class="formpage"><h1>Folio</h1><form method="post" action="/login"><div class="field"><label for="pw">Password</label><input id="pw" type="password" name="password" autofocus></div><button class="btn primary">Sign in</button></form></main>'), 401);
  }

  if (p.startsWith('/api/')) {
    // Browsers cannot add this header cross-site without CORS approval, which we never give.
    if (M !== 'GET' && req.headers['x-folio'] !== '1') return json(res, { error: 'Forbidden' }, 403);
    const cid = req.headers['x-client'];
    if (p === '/api/state') return json(res, { pages: [...pages.values()], ws, hasKey: !!(secrets.anthropicKey || process.env.ANTHROPIC_API_KEY), dataDir: LAN ? '' : DATA, lan: LAN ? Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORT}`) : [] });
    if (p === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(':ok\n\n');
      const c = { res, cid: url.searchParams.get('c') }; clients.add(c);
      const ping = setInterval(() => res.write(':p\n\n'), 25e3);
      return res.on('close', () => { clients.delete(c); clearInterval(ping); });
    }
    if ((m = /^\/api\/pages\/([a-z0-9]{6,40})$/.exec(p))) {
      if (M === 'PUT') { const pg = JSON.parse(await body(req)); return pg.id === m[1] ? json(res, { rev: savePage(pg, cid, url.searchParams.has('snap')) }) : json(res, { error: 'Bad id' }, 400); }
      if (M === 'DELETE') { pages.delete(m[1]); fs.rmSync(dir('pages', `${m[1]}.json`), { force: true }); fs.rmSync(dir('history', m[1]), { recursive: true, force: true }); broadcast({ t: 'del', id: m[1] }, cid); phone.changed(); return json(res, {}); }
    }
    if ((m = /^\/api\/history\/([a-z0-9]{6,40})(?:\/(\d+))?$/.exec(p))) return json(res, m[2] ? readJSON(dir('history', m[1], `${m[2]}.json`), null) : versions(m[1]));
    if (p === '/api/ws' && M === 'PUT') { ws = JSON.parse(await body(req)); writeAtomic(dir('workspace.json'), JSON.stringify(ws)); broadcast({ t: 'ws', ws }, cid); return json(res, {}); }
    if (p === '/api/upload' && M === 'POST') {
      const name = path.basename((url.searchParams.get('name') || '').replace(/[^\p{L}\p{N}._ -]/gu, '_')).replace(/^\.+/, '').slice(-100) || 'file';
      const id = crypto.randomBytes(8).toString('hex'); fs.mkdirSync(dir('files', id));
      await new Promise((ok, no) => { const w = fs.createWriteStream(dir('files', id, name)); req.pipe(w); w.on('finish', ok); w.on('error', no); req.on('error', no); });
      return json(res, { name, url: `/files/${id}/${encodeURIComponent(name)}` });
    }
    if (p === '/api/phone') return json(res, M === 'PUT' ? await phone.set(JSON.parse(await body(req, 1e4)).on) : phone.info());
    if (p === '/api/phone/test' && M === 'POST') { try { await phone.test(); return json(res, {}); } catch (e) { return json(res, { error: /^ntfy/.test(e.message) ? e.message : 'Folio could not reach ntfy. Check your internet connection.' }, 502); } }
    if (p === '/api/unfurl') { try { return json(res, await unfurl(url.searchParams.get('url'))); } catch (e) { return json(res, { error: e.message }, 422); } }
    if (p === '/api/ai' && M === 'POST') return ai(req, res);
    if (p === '/api/key' && M === 'PUT') { const { key } = JSON.parse(await body(req, 1e4)); secrets = key ? { anthropicKey: key.trim() } : {}; writeAtomic(dir('secrets.json'), JSON.stringify(secrets)); return json(res, { hasKey: !!key }); }
    if ((m = /^\/api\/site\/([a-z0-9-]{1,80})$/.exec(p))) {
      if (M === 'PUT') writeAtomic(dir('site', `${m[1]}.json`), await body(req)); else if (M === 'DELETE') fs.rmSync(dir('site', `${m[1]}.json`), { force: true });
      return json(res, {});
    }
    return json(res, { error: 'Not found' }, 404);
  }
  if (p === '/GUIDE.md') return sendFile(req, res, path.join(ROOT, 'GUIDE.md'), { 'cache-control': 'no-cache' });
  const f = path.join(PUB, p === '/' ? 'index.html' : p);
  if (!f.startsWith(PUB + path.sep)) return json(res, { error: 'Not found' }, 404);
  sendFile(req, res, f, { 'cache-control': 'no-cache' });
}

http.createServer((req, res) => handle(req, res).catch((e) => { console.error(req.method, req.url.split('?')[0], e.message); if (!res.headersSent) json(res, { error: e.message }, e.code === 413 ? 413 : 500); else res.end(); }))
  .on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Folio may already be running: http://localhost:${PORT}` : e.message); process.exit(1); })
  .listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => console.log(`Folio is running at http://localhost:${PORT}\nYour data: ${DATA}`));
