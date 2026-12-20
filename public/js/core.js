// Client store, sync, and small UI helpers (elements, menus, dialogs, icons).
import { uid, esc, COLORS, syncRelation, runAutomations, newRow, reid, walk, toD, ymd, fmtDate } from './model.js';
import { FN } from './formula.js';

export const S = { pages: new Map(), ws: null, hasKey: false, lan: [], cid: uid() };
export const page = (id) => S.pages.get(id);
export const person = (id) => S.ws.people.find((p) => p.id === id);
export const ctx = { page, person };
const subs = {};
export const on = (e, f) => { (subs[e] ||= new Set()).add(f); return () => subs[e].delete(f); };
export const emit = (e, x) => subs[e]?.forEach((f) => f(x));

/* ---------- server ---------- */
export async function api(method, url, data, raw) {
  const r = await fetch('/api' + url, { method, headers: { 'x-folio': '1', 'x-client': S.cid }, body: raw ?? (data === undefined ? undefined : JSON.stringify(data)) });
  if (r.status === 401) { location.reload(); throw new Error('Signed out'); }
  const j = await r.json().catch(() => ({ error: 'The server sent an unreadable reply.' }));
  if (!r.ok) throw new Error(j.error || 'Request failed'); return j;
}
const dirty = new Map(); let timer, wsTimer, busy = false;
export function save(p, { snap, quiet } = {}) {
  if (!p) return;
  S.pages.set(p.id, p); p.edited = new Date().toISOString(); p.by = S.ws?.me;
  dirty.set(p.id, snap || dirty.get(p.id) || false);
  clearTimeout(timer); timer = setTimeout(flush, 350); emit('saving', true);
  if (!quiet) emit('pages', p);
}
export async function flush() {
  if (busy || !dirty.size) return; busy = true;
  const batch = [...dirty]; dirty.clear(); let failed = false;
  for (const [id, snap] of batch) {
    const p = page(id); if (!p) continue;
    try { p.rev = (await api('PUT', `/pages/${id}${snap ? '?snap' : ''}`, p)).rev; } catch { failed = true; if (!dirty.has(id)) dirty.set(id, snap); }
  }
  busy = false; emit('saving', dirty.size > 0); emit('offline', failed);
  if (dirty.size) { clearTimeout(timer); timer = setTimeout(flush, failed ? 3000 : 350); }
}
export function saveWs() { clearTimeout(wsTimer); wsTimer = setTimeout(() => { wsTimer = 0; api('PUT', '/ws', S.ws).catch(() => { emit('offline', true); saveWs(); }); }, 250); emit('ws'); }
// The desktop app calls this before it closes. Resolves true once everything is on disk.
export async function settle(ms = 5000) {
  const end = Date.now() + ms;
  if (wsTimer) { clearTimeout(wsTimer); wsTimer = 0; await api('PUT', '/ws', S.ws).catch(() => saveWs()); }
  while ((dirty.size || busy) && Date.now() < end) { if (busy) await new Promise((r) => setTimeout(r, 20)); else await flush(); }
  return !dirty.size && !busy && !wsTimer;
}
addEventListener('beforeunload', (e) => { if (dirty.size || busy) { flush(); e.preventDefault(); } });
export async function destroy(p) {
  for (const c of [...S.pages.values()].filter((x) => x.parent === p.id)) await destroy(c);
  dirty.delete(p.id); S.pages.delete(p.id); if (p.slug) api('DELETE', `/site/${p.slug}`).catch(() => {}); await api('DELETE', `/pages/${p.id}`);
}
export async function load() {
  const s = await api('GET', '/state'); S.pages = new Map(s.pages.map((p) => [p.id, p])); S.ws = s.ws; S.hasKey = s.hasKey; S.lan = s.lan; S.dataDir = s.dataDir;
  const es = new EventSource(`/api/events?c=${S.cid}`); let lost = false;
  es.onopen = async () => { if (lost) { lost = false; const n = await api('GET', '/state'); for (const p of n.pages) if (!dirty.has(p.id)) S.pages.set(p.id, p); emit('offline', false); emit('remote'); } };
  es.onerror = () => { lost = true; };
  es.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'page') { if (!dirty.has(m.page.id)) { S.pages.set(m.page.id, m.page); emit('remote', m.page); } }
    else if (m.t === 'del') { S.pages.delete(m.id); emit('remote'); }
    else if (m.t === 'ws') { if (!wsTimer) { S.ws = m.ws; emit('ws'); } }
    else if (m.t === 'notify') m.items.forEach(notify);
  };
}
export async function upload(file) { toast(`Uploading ${file.name}…`); const r = await api('POST', `/upload?name=${encodeURIComponent(file.name)}`, undefined, file); toast('Uploaded'); return r; }
export const pickFile = (accept, multiple) => new Promise((ok) => { const i = h('input', { type: 'file', accept: accept || '', multiple: !!multiple }); i.onchange = () => ok([...i.files]); i.oncancel = () => ok([]); i.click(); });

/* ---------- workspace helpers ---------- */
export const alive = () => [...S.pages.values()].filter((p) => !p.trash && p.type !== 'sync' && !p.template);
export const kids = (id) => alive().filter((p) => p.parent === id).sort((a, b) => (a.order || 0) - (b.order || 0));
export const isRow = (p) => page(p.parent)?.type === 'db';
export const rowsOf = (db) => [...S.pages.values()].filter((p) => p.parent === db.id && !p.trash && !p.template);
export const titleOf = (p) => p?.title || 'Untitled';
export const iconOf = (p) => p?.icon || '';
export const path = (p) => { const o = []; for (let x = p, i = 0; x && i < 30; x = page(x.parent), i++) o.unshift(x); return o; };
export const go = (id) => { location.hash = id ? `#/${id}` : '#/'; };
export function trash(p) { p.trash = new Date().toISOString(); save(p); if (p.slug) { api('DELETE', `/site/${p.slug}`).catch(() => {}); p.slug = ''; } toast(`Moved "${titleOf(p)}" to trash`, { label: 'Undo', run: () => { delete p.trash; save(p); } }); }
export function notify(n) { S.ws.inbox.unshift({ id: uid(), at: new Date().toISOString(), ...n }); S.ws.inbox.length = Math.min(S.ws.inbox.length, 300); saveWs(); toast(n.text, n.page ? { label: 'Open', run: () => go(n.page) } : null); if (window.Notification?.permission === 'granted') new Notification('Folio', { body: n.text }); }
const applyAuto = (db, row, r) => { r.created.forEach((x) => save(x)); r.notices.forEach(notify); };
export function rowAdded(db, row) { const r = runAutomations(db, row, { type: 'added' }, page); save(row); save(db, { quiet: true }); applyAuto(db, row, r); return row; }
// Finishing a repeating task leaves it done and adds the next one.
function repeatNext(db, row, p, v) {
  const done = p.type === 'checkbox' ? v === true : p.type === 'status' && p.options.find((o) => o.id === v)?.group === 'done'; if (!done) return;
  const dp = db.db.props.find((x) => x.type === 'date' && row.props[x.id]?.repeat); if (!dp) return;
  const o = row.props[dp.id], step = (d) => { if (o.repeat === 'weekday') do d.setDate(d.getDate() + 1); while (d.getDay() % 6 === 0); else d.setTime(+FN.dateAdd(d, 1, o.repeat)); };
  const a = toD(o.start), was = +a, today = new Date(); today.setHours(0, 0, 0, 0); let n = 0; do step(a); while (a < today && ++n < 5000);
  const props = structuredClone(row.props); delete props[p.id]; props[dp.id] = { ...o, start: ymd(a) + o.start.slice(10) };
  if (o.end) { const e = toD(o.end); e.setDate(e.getDate() + Math.round((a - was) / 864e5)); props[dp.id].end = ymd(e) + o.end.slice(10); }
  const next = newRow(db, { title: row.title, icon: row.icon, blocks: reid(row.blocks), props }); walk(next.blocks, (b) => { if (b.type === 'todo') b.done = false; });
  for (const q of db.db.props) if (q.type === 'relation' && q.back && next.props[q.id]) syncRelation(next, q, [], next.props[q.id], page).forEach((x) => save(x));
  delete o.repeat; rowAdded(db, next); toast(`Next one is set for ${fmtDate(a)}`);
}
export function setProp(row, p, v) {
  if (row.ghost) { row.props[p.id] = v; row.ghost(p, v); return; }
  const before = row.props[p.id];
  if (p.type === 'title') row.title = v; else if (v == null) delete row.props[p.id]; else row.props[p.id] = v;
  if (p.type === 'relation') syncRelation(row, p, before || [], v || [], page).forEach((x) => save(x));
  const db = page(row.parent); save(row);
  if (db?.db && JSON.stringify(before) !== JSON.stringify(v)) applyAuto(db, row, runAutomations(db, row, { type: 'changed', prop: p.id, val: v }, page)), save(row), repeatNext(db, row, p, v);
}

/* ---------- elements ---------- */
export function h(tag, a, ...c) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(a || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'style' && typeof v === 'object') for (const [s, x] of Object.entries(v)) s.startsWith('--') ? e.style.setProperty(s, x) : (e.style[s] = x);
    else if (k === 'class') e.className = v; else if (k === 'value' || k === 'checked' || k === 'multiple') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...c.flat(9).filter((x) => x != null && x !== false)); return e;
}
const P = {
  plus: 'M8 3v10M3 8h10', dots: 'M3.5 8h.01M8 8h.01M12.5 8h.01', grip: 'M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01', search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM11 11l3 3', home: 'M2.5 7.5 8 3l5.5 4.5V13h-11zM6.5 13V9.5h3V13', inbox: 'M2.5 9.5 4.5 3h7l2 6.5V13h-11zM2.5 9.5H6l1 1.5h2l1-1.5h3.5',
  gear: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4', trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4', star: 'M8 2.2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.4l-3.6 1.9.7-4L2.200 6.500l4-.6z', chev: 'M6 4l4 4-4 4', down: 'M4 6l4 4 4-4', page: 'M4 2h5l3 3v9H4zM9 2v3h3', db: 'M2.500 3.500h11v9h-11zM2.500 6.500h11M6.500 6.500v6',
  table: 'M2.5 3.5h11v9h-11zM2.5 6.500h11M2.500 9.500h11M6.500 3.500v9', board: 'M2.500 3h3v10h-3zM6.500 3h3v6h-3zM10.500 3h3v8h-3z', list: 'M3 4.500h10M3 8h10M3 11.500h10', gallery: 'M2.500 3h4.500v4.500H2.500zM9 3h4.500v4.500H9zM2.500 9h4.500v4H2.500zM9 9h4.500v4H9z', calendar: 'M2.500 4h11v9.500h-11zM2.500 7h11M5.500 2.500V5M10.500 2.500V5', timeline: 'M2.500 4h6M5.500 8h6M8.500 12h5', chart: 'M3 13V8M7 13V3.500M11 13V6M2 13.500h12', form: 'M3.500 2.500h9v11h-9zM5.500 6h5M5.500 9h5M5.500 11.500h2.500',
  clock: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.500V8l2.500 1.500', chat: 'M2.500 3h11v8H8l-3 2.500V11H2.500z', share: 'M8 10V2.500M5 5l3-3 3 3M3 9v4.500h10V9', ai: 'M8 2l1.400 4.600L14 8l-4.600 1.400L8 14l-1.400-4.600L2 8l4.600-1.400z', filter: 'M2.500 4h11M4.500 8h7M6.500 12h3', sort: 'M5 3v10M2.500 10.500 5 13l2.500-2.500M11 13V3M8.500 5.500 11 3l2.500 2.500', bolt: 'M9 1.500 3.500 9H8l-1 5.500L12.500 7H8z', x: 'M4 4l8 8M12 4l-8 8', check: 'M3 8.500 6.500 12 13 4.500', link: 'M6.500 9.500l3-3M7 4.500l1.500-1.500a3 3 0 0 1 4.500 4.500L11.500 9M9 11.500 7.500 13A3 3 0 0 1 3 8.500L4.500 7', lock: 'M4 7.500h8v6H4zM5.500 7.500V5a2.500 2.500 0 0 1 5 0v2.500', menu: 'M2.500 4.500h11M2.500 8h11M2.500 11.500h11', copy: 'M5.500 5.500h8v8h-8zM10.500 5.500v-3h-8v8h3', eye: 'M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM8 9.800a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600z', open: 'M9 3h4v4M13 3 7.500 8.500M11 9v4H3V5h4', timer: 'M8 14A5.500 5.500 0 1 0 8 3a5.500 5.500 0 0 0 0 11zM8 5.500v3M6 1.500h4', team: 'M6 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM1.500 13.500c0-2.500 2-4 4.500-4s4.500 1.500 4.500 4M10.500 3.200a2.500 2.500 0 0 1 0 4.600M12 9.800c1.500.5 2.500 1.700 2.500 3.700', template: 'M2.500 2.500h11v3h-11zM2.500 7.500h5v6h-5zM9.500 7.500h4v6h-4z', up: 'M4 10l4-4 4 4',
};
const FAT = new Set(['dots', 'grip']);
export const icon = (n, s = 16) => { const e = h('span', { class: 'ic', 'aria-hidden': 'true' }); e.innerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${FAT.has(n) ? 2.2 : 1.4}" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n] || P.page}"/></svg>`; return e; };
export const pageIcon = (p, s = 16) => p?.icon ? h('span', { class: 'pico', style: { fontSize: s + 'px' } }, p.icon) : icon(p?.type === 'db' ? 'db' : 'page', s);
export const btn = (label, f, o = {}) => h('button', { type: 'button', class: 'btn ' + (o.class || ''), title: o.title, 'aria-label': o.title, onclick: f, disabled: o.disabled }, o.icon && icon(o.icon), label && h('span', {}, label), o.after);
export const tag = (o) => h('span', { class: `tag c-${o.color || 'gray'}` }, o.name);
export const ago = (t) => { const s = (Date.now() - new Date(t)) / 1e3; return s < 60 ? 'just now' : s < 3600 ? `${s / 60 | 0} min ago` : s < 86400 ? `${s / 3600 | 0} h ago` : s < 604800 ? `${s / 86400 | 0} d ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };

/* ---------- popups ---------- */
const stack = [];
export const closePops = (from = 0) => { while (stack.length > from) stack.pop().close(); };
export function pop(anchor, content, { cls = '', keep = false, onclose, side } = {}) {
  if (!keep) closePops();
  const el = h('div', { class: `pop ${cls}`, role: 'dialog' }, content); document.body.append(el);
  const place = () => {
    const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y + (anchor.h || 0) };
    const w = el.offsetWidth, H = el.offsetHeight; let x = side ? r.right + 2 : r.left, y = side ? r.top - 5 : r.bottom + 4;
    if (x + w > innerWidth - 8) x = side ? r.left - w - 2 : innerWidth - w - 8;
    if (y + H > innerHeight - 8) y = side ? innerHeight - H - 8 : r.top - H - 4 > 8 ? r.top - H - 4 : innerHeight - H - 8;
    el.style.left = Math.max(8, x) + 'px'; el.style.top = Math.max(8, y) + 'px';
  };
  place(); const o = { el, place, close: (esc) => { if (!el.isConnected) return; el.remove(); const i = stack.indexOf(o); if (i >= 0) stack.splice(i, 1); onclose?.(esc === true); } }; stack.push(o); return o;
}
document.addEventListener('mousedown', (e) => { if (!e.target.isConnected) return; const i = stack.findIndex((p) => p.el.contains(e.target)); closePops(i + 1); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) { e.preventDefault(); e.stopPropagation(); stack.at(-1).close(true); } }, true);
// items: { label, icon, el, hint, run, sub:[...]|fn, danger, checked, sep, head, stay }
export function menu(anchor, items, { search, cls, keep, side, onclose, placeholder, onEnter, width } = {}) {
  const list = h('div', { class: 'menu-list', role: 'menu' }); let shown = [], at = search ? 0 : -1, q = '';
  const input = search && h('input', { class: 'menu-search', placeholder: placeholder || 'Search…', 'aria-label': placeholder || 'Search', oninput: () => { q = input.value; at = 0; draw(); } });
  const pick = (it, el) => {
    if (it.sub) { const i = stack.indexOf(o); closePops(i + 1); return menu(el, typeof it.sub === 'function' ? it.sub() : it.sub, { keep: true, side: true, search: it.search }); }
    if (!it.stay) closePops(); it.run?.(el); if (it.stay) draw();
  };
  const draw = () => {
    const all = typeof items === 'function' ? items(q) : items; const s = q.trim().toLowerCase();
    shown = []; list.replaceChildren(...all.filter(Boolean).filter((i) => !s || typeof items === 'function' || (!i.sep && !i.head && `${i.label} ${i.keys || ''}`.toLowerCase().includes(s))).map((it) => {
      if (it.sep) return h('hr'); if (it.head) return h('div', { class: 'menu-head' }, it.head); if (it.node) return it.node;
      const n = shown.push(it) - 1;
      return h('button', { type: 'button', role: 'menuitem', class: `menu-item ${it.danger ? 'danger' : ''} ${n === at ? 'on' : ''}`, onclick: (e) => pick(it, e.currentTarget), onmousemove: () => { if (at !== n) { at = n; mark(); } } },
        it.el || (it.icon && icon(it.icon)), h('span', { class: 'grow' }, it.label, it.desc && h('small', {}, it.desc)), it.hint && h('kbd', {}, it.hint), it.checked && icon('check'), it.sub && icon('chev', 12));
    })); if (!list.children.length) list.append(h('div', { class: 'menu-head' }, 'No results')); o?.place?.();
  };
  const mark = () => { const els = list.querySelectorAll('.menu-item'); els.forEach((e, i) => e.classList.toggle('on', i === at)); els[at]?.scrollIntoView({ block: 'nearest' }); };
  const key = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % (shown.length || 1); mark(); }
    else if (e.key === 'Enter' || (e.key === 'Tab' && !search)) { if (shown[at]) pick(shown[at], list.querySelectorAll('.menu-item')[at]); else onEnter?.(q); } else return false;
    e.preventDefault(); e.stopPropagation(); return true;
  };
  let o; o = pop(anchor, [input, list], { cls: 'menu ' + (cls || ''), keep, side, onclose }); if (width) o.el.style.width = width + 'px'; draw(); if (input) { input.focus(); input.addEventListener('keydown', key); }
  else { o.el.tabIndex = -1; o.el.addEventListener('keydown', key); if (!cls?.includes('nofocus')) o.el.focus(); }
  return Object.assign(o, { key, filter: (s) => { q = s; at = 0; draw(); return shown.length; }, redraw: draw });
}
export function modal(title, content, { wide, onclose } = {}) {
  closePops(); const prev = document.activeElement; const close = () => { back.remove(); removeEventListener('keydown', esck); onclose?.(); prev?.isConnected && prev.focus?.(); };
  const esck = (e) => { if (e.key === 'Escape' && !stack.length && back === [...document.querySelectorAll('.modal-back')].at(-1)) close(); };
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, title && h('header', {}, h('h2', {}, title), btn('', close, { icon: 'x', title: 'Close', class: 'ghost' })), h('div', { class: 'modal-body' }, content));
  const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) close(); } }, box); document.body.append(back); addEventListener('keydown', esck);
  (box.querySelector('[autofocus],input,textarea') || box.querySelector('button'))?.focus(); return { close, box };
}
export const ask = (title, value = '', { ok = 'Save', placeholder = '', area } = {}) => new Promise((res) => {
  let done; const i = h(area ? 'textarea' : 'input', { class: 'input', value, placeholder, rows: 5, 'aria-label': title, onkeydown: (e) => { if (e.key === 'Enter' && (!area || e.ctrlKey)) { e.preventDefault(); fin(); } } });
  const fin = () => { done = i.value; m.close(); }; const m = modal(title, [i, h('div', { class: 'row end' }, btn(ok, fin, { class: 'primary' }))], { onclose: () => res(done) }); i.select();
});
export const confirm = (title, text, ok) => new Promise((res) => { let y = false; const m = modal(title, [h('p', {}, text), h('div', { class: 'row end' }, btn('Cancel', () => m.close()), btn(ok, () => { y = true; m.close(); }, { class: 'danger' }))], { onclose: () => res(y) }); });
let toastEl; export function toast(text, act) { toastEl?.remove(); const t = toastEl = h('div', { class: 'toast', role: 'status' }, text, act && btn(act.label, () => { t.remove(); act.run(); }, { class: 'ghost' })); document.body.append(t); setTimeout(() => t.remove(), act ? 6000 : 2600); }
export const colorItems = (cur, run) => [null, ...COLORS].map((c) => ({ label: c ? c[0].toUpperCase() + c.slice(1) : 'Default', el: h('span', { class: `swatch ${c ? `c-${c}` : ''}` }), checked: cur === c, run: () => run(c) }));
export const copy = (t) => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast('The browser blocked copying'));
const EMOJI = '📄 📝 📒 📚 📖 🗒️ 🗂️ 📁 📌 📎 🔖 🏷️ ✏️ 🖊️ 📅 🗓️ ⏰ ⏳ ✅ ☑️ 🎯 🏁 🚀 💡 🔥 ⭐ 🌟 ✨ ⚡ 💎 🏆 🥇 🎉 🎁 🎨 🎵 🎬 📷 🎮 🧩 ♟️ 💻 🖥️ 📱 ⌨️ 🖨️ 💾 🔋 🔌 🔧 🔨 🛠️ ⚙️ 🧰 🧪 🔬 🔭 🧬 💊 🩺 🧠 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 😀 😄 😊 😎 🤔 😴 🤓 🥳 😅 🙌 👍 👏 🙏 💪 👀 👋 🧑‍💻 🧑‍🎓 🧑‍🏫 👥 👪 🏠 🏢 🏫 🏥 🏦 🏭 🏝️ ⛰️ 🌋 🗺️ 🌍 🌙 ☀️ ⛅ 🌧️ ❄️ 🌈 🌊 🌱 🌳 🌵 🌸 🌻 🍀 🍎 🍋 🍇 🍓 🥑 🥕 🍞 🧀 🍳 🍕 🍔 🍜 🍣 🍰 🍪 ☕ 🍵 🍺 🍷 🐶 🐱 🐼 🦊 🐻 🐸 🐵 🦁 🐝 🦋 🐢 🐙 🐬 🦉 🦄 ⚽ 🏀 🎾 🏃 🚴 🏊 🧘 🏋️ 🚗 🚲 ✈️ 🚆 🚢 🧳 🎒 💰 💳 💵 📈 📉 📊 🧾 💼 📦 🛒 🛍️ 🔑 🔒 🔔 📣 💬 📧 📞 🗳️ ⚖️ 🛡️ 🚩 ❗ ❓ ⚠️ ⛔ ♻️ ➕ 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪'.split(' ');
export function pickEmoji(anchor, run, current) {
  const o = pop(anchor, [h('div', { class: 'row' }, h('input', { class: 'input', placeholder: 'Paste or type any emoji (Win + .)', 'aria-label': 'Emoji', oninput: (e) => { const g = [...new Intl.Segmenter().segment(e.target.value.trim())][0]?.segment; if (g && /\p{Extended_Pictographic}|\p{RI}/u.test(g)) { o.close(); run(g); } } }), btn('Random', () => { o.close(); run(EMOJI[Math.random() * EMOJI.length | 0]); }), current && btn('Remove', () => { o.close(); run(''); })), h('div', { class: 'emoji-grid' }, EMOJI.map((e) => h('button', { type: 'button', onclick: () => { o.close(); run(e); } }, e)))], { cls: 'emoji' });
}
// Pointer drag with a threshold, so a click on the same element still works.
export function drag(e, { move, end, start, ghost }) {
  if (e.button) return; const x0 = e.clientX, y0 = e.clientY; let active = false, g;
  const mv = (ev) => { if (!active) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; active = true; document.body.classList.add('dragging'); start?.(); if (ghost) { g = h('div', { class: 'ghost-drag' }, ghost); document.body.append(g); } } if (g) g.style.transform = `translate(${ev.clientX + 12}px,${ev.clientY + 8}px)`; move(ev, ev.clientX - x0, ev.clientY - y0); const sc = document.querySelector('#scroll'); if (sc) { if (ev.clientY > innerHeight - 50) sc.scrollTop += 12; else if (ev.clientY < 90) sc.scrollTop -= 12; } };
  const up = (ev) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); g?.remove(); document.body.classList.remove('dragging'); if (active) { addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, true), 50); } end?.(ev, active); };
  const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
export { esc, uid };
