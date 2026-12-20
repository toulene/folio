// Rich text: sanitising, Markdown in and out, code colouring, and TeX to MathML.
import { esc, strip, mkBlock, uid, str, value, fmtDate, toD } from './model.js';
import { page, ctx, titleOf, rowsOf } from './core.js';

const MAP = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', CODE: 'code', A: 'a', SPAN: 'span', BR: 'br', FONT: 'span' };
const href = (u) => { try { const x = new URL(u, location.href); return /^(https?|mailto|tel):$/.test(x.protocol) ? u : null; } catch { return null; } };
// Keeps only known inline tags and attributes, so pasted or imported HTML cannot run code.
export function clean(html) {
  if (!/[<&]/.test(html || '')) return html || '';
  const root = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body;
  const out = (n) => {
    if (n.nodeType === 3) return esc(n.data); if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|TITLE|SVG|MATH)$/i.test(n.tagName)) return '';
    const inner = [...n.childNodes].map(out).join(''); const t = MAP[n.tagName];
    if (t === 'br') return '<br>'; if (!t) return inner;
    if (t === 'a') { const u = href(n.getAttribute('href') || ''); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${inner}</a>` : inner; }
    if (t === 'span') {
      const at = ['data-page', 'data-date', 'data-person', 'data-remind', 'data-tex', 'data-comment'].filter((k) => n.hasAttribute(k)).map((k) => ` ${k}="${esc(n.getAttribute(k))}"`).join('');
      const c = (n.getAttribute('class') || '').split(/\s+/).filter((x) => /^(t|bg)-[a-z]+$|^mention$|^cmt$/.test(x)).join(' ');
      const st = n.style; let r = inner; if (!at && !c) { if (+st.fontWeight >= 600 || st.fontWeight === 'bold') r = `<b>${r}</b>`; if (st.fontStyle === 'italic') r = `<i>${r}</i>`; return r; }
      return `<span${c ? ` class="${c}"` : ''}${at}${/mention/.test(c) ? ' contenteditable="false"' : ''}>${inner}</span>`;
    }
    return inner ? `<${t}>${inner}</${t}>` : '';
  };
  return [...root.childNodes].map(out).join('');
}
export const mention = {
  page: (p) => `<span class="mention" data-page="${p.id}" contenteditable="false">${esc((p.icon ? p.icon + ' ' : '') + titleOf(p))}</span>`,
  date: (s, remind) => `<span class="mention" data-date="${s}"${remind ? ` data-remind="${remind}"` : ''} contenteditable="false">@${esc(str(toD(s)))}${remind ? ' ⏰' : ''}</span>`,
  person: (p) => `<span class="mention" data-person="${p.id}" contenteditable="false">@${esc(p.name)}</span>`,
  tex: (t) => `<span class="mention" data-tex="${esc(t)}" contenteditable="false">${esc(t)}</span>`,
};
export function refresh(el) { // page titles and equations are redrawn from their source each time
  el.querySelectorAll('[data-page]').forEach((m) => { const p = page(m.dataset.page); m.textContent = p ? (p.icon ? p.icon + ' ' : '') + titleOf(p) : 'Deleted page'; m.classList.toggle('gone', !p || !!p.trash); });
  el.querySelectorAll('[data-tex]').forEach((m) => { m.innerHTML = tex(m.dataset.tex); });
}
export const readEd = (el) => { const c = el.cloneNode(true); c.querySelectorAll('[data-tex]').forEach((m) => { m.textContent = m.dataset.tex; }); const t = clean(c.innerHTML).replace(/\u200b/g, ''); return t === '<br>' ? '' : t; };

/* ---------- Markdown ---------- */
export function mdInline(s) {
  const keep = []; const k = (x) => `\u0001${keep.push(x) - 1}\u0002`;
  s = s.replace(/`([^`]+)`/g, (_, c) => k(`<code>${esc(c)}</code>`)).replace(/\$([^$\n]+)\$/g, (m, t) => /^\s|\s$|^\d[\d.,]*\s/.test(t) ? m : k(mention.tex(t))).replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_, c) => k(esc(c)));
  s = esc(s).replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, t, u) => k(`<a href="${u}">${t || u}</a>`)).replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_, t, u) => `${k(`<a href="${u}">`)}${t}${k('</a>')}`)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, a, u) => a + k(`<a href="${u}">${u}</a>`))
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<b>${a || b}</b>`).replace(/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*/g, '$1<i>$2</i>').replace(/(^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_(?!\w)/g, '$1<i>$2</i>').replace(/~~(.+?)~~/g, '<s>$1</s>').replace(/&lt;br\s*\/?&gt;/g, '<br>');
  for (let i = 0; i < 3; i++) s = s.replace(/\u0001(\d+)\u0002/g, (_, n) => keep[n]); return clean(s);
}
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => mdInline(c.trim().replace(/\\\|/g, '|')));
export function mdToBlocks(md) {
  const L = md.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'); const root = []; const st = [{ ind: -1, list: root }]; let i = 0;
  if (L[0] === '---') { const e = L.indexOf('---', 1); if (e > 0 && e < 40) i = e + 1; }
  const put = (ind, b, list) => { while (st.length > 1 && st.at(-1).ind >= ind) st.pop(); st.at(-1).list.push(b); if (list) { b.children = []; st.push({ ind, list: b.children }); } };
  for (; i < L.length; i++) {
    const raw = L[i]; if (!raw.trim()) continue; const ind = raw.match(/^ */)[0].length, l = raw.slice(ind); let m;
    if ((m = /^(```+|~~~+)\s*([\w+#-]*)/.exec(l))) { const c = []; while (++i < L.length && !L[i].trim().startsWith(m[1])) c.push(L[i].slice(Math.min(ind, L[i].match(/^ */)[0].length))); put(ind, mkBlock('code', '', { code: c.join('\n'), lang: m[2].toLowerCase() || 'plain' })); }
    else if (l.trim() === '$$') { const c = []; while (++i < L.length && L[i].trim() !== '$$') c.push(L[i]); put(ind, mkBlock('eq', '', { tex: c.join('\n') })); }
    else if ((m = /^\$\$(.+)\$\$\s*$/.exec(l))) put(ind, mkBlock('eq', '', { tex: m[1].trim() }));
    else if ((m = /^(#{1,6})\s+(.*)/.exec(l))) put(ind, mkBlock('h' + Math.min(3, m[1].length), mdInline(m[2].replace(/\s#+$/, ''))));
    else if (/^([-*_])(\s*\1){2,}\s*$/.test(l)) put(ind, mkBlock('hr'));
    else if ((m = /^[-*+]\s+\[([ xX])\]\s*(.*)/.exec(l))) put(ind, mkBlock('todo', mdInline(m[2]), { done: m[1] !== ' ' }), 1);
    else if ((m = /^[-*+]\s+(.*)/.exec(l))) put(ind, mkBlock('ul', mdInline(m[1])), 1);
    else if ((m = /^\d+[.)]\s+(.*)/.exec(l))) put(ind, mkBlock('ol', mdInline(m[1])), 1);
    else if (l[0] === '>') {
      const c = [l.replace(/^>\s?/, '')]; while (L[i + 1]?.trim().startsWith('>')) c.push(L[++i].trim().replace(/^>\s?/, ''));
      const a = /^\[!(\w+)\]\s*(.*)/.exec(c[0]); if (a) { c[0] = a[2]; if (!c[0]) c.shift(); const t = a[1].toLowerCase(); put(ind, mkBlock('callout', c.map(mdInline).join('<br>'), { icon: { tip: '💡', warning: '⚠️', important: '❗', caution: '⛔' }[t] || 'ℹ️', color: { tip: 'green', warning: 'yellow', important: 'purple', caution: 'red' }[t] || 'blue' })); } else put(ind, mkBlock('quote', c.map(mdInline).join('<br>')));
    } else if (l[0] === '|' && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(L[i + 1] || '')) { const rows = [cells(l)]; i++; while (L[i + 1]?.trim().startsWith('|')) rows.push(cells(L[++i])); const w = rows[0].length; put(ind, mkBlock('table', '', { head: true, rows: rows.map((r) => Array.from({ length: w }, (_, j) => r[j] || '')) })); }
    else if ((m = /^!\[([^\]]*)\]\((\S+?)\)\s*$/.exec(l)) && href(m[2])) put(ind, mkBlock('image', '', { url: m[2], caption: esc(m[1]) }));
    else if ((m = /^<details[^>]*>\s*(?:<summary>(.*?)<\/summary>)?/.exec(l))) { let t = m[1]; const c = []; let d = 1; while (++i < L.length) { if (/<details/.test(L[i])) d++; if (/<\/details>/.test(L[i]) && !--d) break; const s = /^\s*<summary>(.*?)<\/summary>/.exec(L[i]); if (s && t == null) t = s[1]; else c.push(L[i]); } put(ind, mkBlock('toggle', clean(t || ''), { children: mdToBlocks(c.join('\n')), open: false })); }
    else { const c = [l.trim()]; while (L[i + 1]?.trim() && !/^\s*([-*+]\s|\d+[.)]\s|#{1,6}\s|>|```|~~~|\||\$\$|!\[|<details|([-*_])(\s*\2){2,}\s*$)/.test(L[i + 1])) c.push(L[++i].trim()); put(ind, mkBlock('p', mdInline(c.join(' ')))); }
  }
  return root;
}
export function htmlToMd(html) {
  const r = new DOMParser().parseFromString(`<body>${html || ''}`, 'text/html').body;
  const f = (n) => { if (n.nodeType === 3) return n.data; const t = [...n.childNodes].map(f).join(''), g = n.tagName; if (g === 'BR') return '  \n'; if (n.dataset?.tex) return `$${n.dataset.tex}$`; if (!t.trim()) return t; return g === 'B' ? `**${t}**` : g === 'I' ? `*${t}*` : g === 'S' ? `~~${t}~~` : g === 'CODE' ? `\`${t}\`` : g === 'A' ? `[${t}](${n.getAttribute('href')})` : t; };
  return [...r.childNodes].map(f).join('');
}
export function blocksToMd(bs, ind = '') {
  let n = 0; return (bs || []).map((b) => {
    n = b.type === 'ol' ? n + 1 : 0; const t = htmlToMd(b.html), c = (x = '    ') => b.children?.length ? '\n' + blocksToMd(b.children, ind + x) : ''; const I = ind, u = b.url || '';
    switch (b.type) {
      case 'h1': case 'h2': case 'h3': return `${I}${'#'.repeat(+b.type[1])} ${t}${c('')}\n`;
      case 'ul': return `${I}- ${t}${c()}`; case 'ol': return `${I}${n}. ${t}${c()}`; case 'todo': return `${I}- [${b.done ? 'x' : ' '}] ${t}${c()}`;
      case 'toggle': return `${I}<details>\n${I}<summary>${t}</summary>\n${c('')}\n${I}</details>\n`; case 'quote': return `${I}> ${t.replace(/\n/g, `\n${I}> `)}${c()}\n`; case 'callout': return `${I}> [!NOTE]\n${I}> ${b.icon || ''} ${t.replace(/\n/g, `\n${I}> `)}${c()}\n`;
      case 'hr': return `${I}---\n`; case 'code': return `${I}\`\`\`${b.lang || ''}\n${(b.code || '').split('\n').map((l) => I + l).join('\n')}\n${I}\`\`\`\n`; case 'eq': return `${I}$$\n${b.tex || ''}\n$$\n`;
      case 'image': return `${I}![${strip(b.caption)}](${u})\n`; case 'video': case 'audio': case 'file': case 'bookmark': case 'embed': return u ? `${I}[${strip(b.caption) || b.name || b.title || u}](${u})\n` : '';
      case 'table': return b.rows.map((r, i) => `${I}| ${r.map((x) => htmlToMd(x).replace(/\|/g, '\\|').replace(/\s*\n/g, '<br>')).join(' | ')} |${i ? '' : `\n${I}|${r.map(() => ' --- |').join('')}`}`).join('\n') + '\n';
      case 'columns': case 'column': return blocksToMd(b.children, I); case 'synced': return blocksToMd(page(b.ref)?.blocks, I); case 'page': case 'db': return `${I}[${titleOf(page(b.ref))}](${titleOf(page(b.ref)).replace(/[^\w-]+/g, '-')}.md)\n`; case 'button': case 'toc': case 'crumb': return '';
      default: return `${I}${t}${c()}\n`;
    }
  }).join('\n');
}
export const parseCSV = (s) => { const rows = [[]]; let c = '', q = false; s = s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'); for (let i = 0; i < s.length; i++) { const x = s[i]; if (q) { if (x === '"') { if (s[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === ',') { rows.at(-1).push(c); c = ''; } else if (x === '\n') { rows.at(-1).push(c); c = ''; rows.push([]); } else c += x; } rows.at(-1).push(c); return rows.filter((r) => r.some((x) => x)); };
export const dbToCSV = (db, rows = rowsOf(db)) => { const ps = db.db.props.filter((p) => p.type !== 'button'); const q = (s) => /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; return '\uFEFF' + [ps.map((p) => q(p.name)), ...rows.map((r) => ps.map((p) => { const v = value(r, p, ctx); return q(v === true ? 'Yes' : v === false ? 'No' : str(v)); }))].map((r) => r.join(',')).join('\r\n'); };

/* ---------- code colouring ---------- */
const KW = 'abstract and as assert async await base bool boolean break byte case catch char class const constructor continue debugger def default del delete do double elif else end enum except export extends extern false final finally float fn for foreach from func function global go goto if impl implements import in include instanceof int interface is lambda let local long loop match mod module mut namespace new nil none None not null or override package pass private protected pub public raise readonly return self short signed sizeof static string struct super switch template this throw throws trait True true False try type typeof undefined union unless unsigned until use using var virtual void volatile when where while with yield';
const SQL = 'select from where insert into values update set delete create table drop alter add column join left right inner outer full on group by order having limit offset union all distinct as and or not null is in like between case when then else end primary key foreign references index view with count sum avg min max';
export const LANGS = ['plain', 'javascript', 'typescript', 'python', 'java', 'c', 'cpp', 'csharp', 'go', 'rust', 'ruby', 'php', 'swift', 'kotlin', 'html', 'css', 'json', 'yaml', 'sql', 'bash', 'powershell', 'r', 'matlab', 'markdown'];
export function highlight(code, lang) {
  if (lang === 'plain' || !lang || lang === 'markdown') return esc(code);
  if (lang === 'html') return code.split(/(<!--[\s\S]*?-->|<[^>]*>)/).map((s, i) => i % 2 ? `<span class="${s.startsWith('<!--') ? 'k-c' : 'k-k'}">${esc(s)}</span>` : esc(s)).join('');
  const hash = /^(python|ruby|bash|powershell|yaml|r)$/.test(lang), sql = lang === 'sql', cm = sql ? '--[^\\n]*' : lang === 'matlab' ? '%[^\\n]*' : hash ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/', kw = new Set((sql ? SQL : KW).split(' '));
  const re = new RegExp(`(${lang === 'css' ? '\\/\\*[\\s\\S]*?\\*\\/' : cm})|("""[\\s\\S]*?"""|"(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\w.]*)|([A-Za-z_$][\\w$]*)`, 'g');
  let o = '', i = 0; for (const m of code.matchAll(re)) { o += esc(code.slice(i, m.index)); i = m.index + m[0].length; const c = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'n' : kw.has(sql ? m[4].toLowerCase() : m[4]) ? 'k' : code[i] === '(' ? 'f' : ''; o += c ? `<span class="k-${c}">${esc(m[0])}</span>` : esc(m[0]); } return o + esc(code.slice(i));
}

/* ---------- TeX to MathML (common subset) ---------- */
const SYM = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ', emptyset: '∅', dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮' };
const OPS = { times: '×', cdot: '⋅', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', propto: '∝', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', cup: '∪', cap: '∩', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', implies: '⟹', mapsto: '↦', forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨', wedge: '∧', vee: '∨', oplus: '⊕', otimes: '⊗', perp: '⊥', parallel: '∥', angle: '∠', circ: '∘', mid: '∣', ll: '≪', gg: '≫', langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', '{': '{', '}': '}', '|': '‖', '%': '%', '&': '&', '#': '#', $: '$', _: '_' };
const BIG = { sum: '∑', prod: '∏', int: '∫', iint: '∬', oint: '∮', bigcup: '⋃', bigcap: '⋂' }, FNS = 'sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln exp lim max min sup inf det dim ker gcd arg'.split(' '), ACC = { hat: '^', bar: '¯', vec: '→', dot: '˙', ddot: '¨', tilde: '~', overline: '¯' }, SP = { ',': '.17em', ':': '.22em', ';': '.28em', ' ': '.3em', quad: '1em', qquad: '2em', '!': '0' };
export function tex(src, block) {
  const t = (src || '').match(/\\[A-Za-z]+|\\.|[0-9]+(?:\.[0-9]+)?|\s+|[\s\S]/g) || []; let i = 0; const own = (o, k) => Object.hasOwn(o, k);
  const ws = () => { while (/^\s+$/.test(t[i] || '')) i++; }; const row = (a) => a.length === 1 ? a[0] : `<mrow>${a.join('')}</mrow>`;
  const raw = () => { ws(); if (t[i] !== '{') return t[i++] || ''; let d = 1, s = ''; i++; while (i < t.length) { if (t[i] === '{') d++; if (t[i] === '}' && !--d) { i++; break; } s += t[i++]; } return s; };
  const arg = () => { ws(); if (t[i] === '{') { i++; const r = seq((x) => x === '}'); i++; return r; } return atom(); };
  const delim = () => { ws(); const d = t[i++] || ''; return d === '.' ? '' : esc(OPS[d.slice(1)] && d[0] === '\\' ? OPS[d.slice(1)] : d); };
  const mo = (s, a = '') => `<mo${a}>${s}</mo>`;
  function atom() {
    ws(); const x = t[i++]; if (x == null) return '<mrow></mrow>'; if (x === '{') { i--; return arg(); } if (/^\d/.test(x)) return `<mn>${x}</mn>`; if (/^[A-Za-z]$/.test(x)) return `<mi>${x}</mi>`;
    if (x[0] !== '\\') return x === '(' || x === ')' || x === '[' || x === ']' || x === '|' ? mo(x, ' stretchy="false"') : mo(x === '-' ? '−' : x === "'" ? '′' : esc(x)); const c = x.slice(1);
    if (own(SYM, c)) return `<mi>${SYM[c]}</mi>`; if (own(BIG, c)) return mo(BIG[c], /int/.test(c) ? ' largeop="true"' : ' largeop="true" movablelimits="true"'); if (own(OPS, c)) return mo(esc(OPS[c])); if (own(SP, c)) return `<mspace width="${SP[c]}"/>`; if (FNS.includes(c)) return /lim|max|min|sup|inf/.test(c) ? mo(c, ' movablelimits="true" lspace="0" rspace=".17em"') : `<mi>${c}</mi>`;
    if (/^[dt]?frac$/.test(c)) return `<mfrac>${arg()}${arg()}</mfrac>`; if (c === 'binom') return `<mrow>${mo('(')}<mfrac linethickness="0">${arg()}${arg()}</mfrac>${mo(')')}</mrow>`;
    if (c === 'sqrt') { ws(); if (t[i] === '[') { i++; const n = seq((y) => y === ']'); i++; return `<mroot>${arg()}${n}</mroot>`; } return `<msqrt>${arg()}</msqrt>`; } if (own(ACC, c)) return `<mover accent="true">${arg()}${mo(ACC[c])}</mover>`; if (c === 'underline') return `<munder>${arg()}${mo('_')}</munder>`;
    if (/^(text|mathrm|operatorname|textbf|mathbf|mathbb|mathcal|mathit)$/.test(c)) { const s = esc(raw()); const bb = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' }; return c === 'mathbb' ? `<mi>${bb[s] || s}</mi>` : /bf$/.test(c) ? `<mi style="font-weight:bold">${s}</mi>` : `<mtext>${s}</mtext>`; }
    if (c === 'left') { const a = delim(); const b = seq((y) => y === '\\right'); i++; return `<mrow>${a && mo(a, ' stretchy="true"')}${b}${((d) => d && mo(d, ' stretchy="true"'))(delim())}</mrow>`; }
    if (c === 'begin') { const e = raw(); const rows = [[]]; while (i < t.length) { rows.at(-1).push(seq((y) => y === '&' || y === '\\\\' || y === '\\end')); const s = t[i++]; if (s === '\\\\') rows.push([]); else if (s !== '&') { raw(); break; } } const b = { pmatrix: '()', bmatrix: '[]', vmatrix: '||', cases: '{ ' }[e] || '  '; const al = e === 'cases' || /align/.test(e) ? ' style="text-align:left"' : ''; return `<mrow>${b[0] !== ' ' ? mo(b[0], ' stretchy="true"') : ''}<mtable>${rows.map((r) => `<mtr>${r.map((q) => `<mtd${al}>${q}</mtd>`).join('')}</mtr>`).join('')}</mtable>${b[1] !== ' ' ? mo(b[1], ' stretchy="true"') : ''}</mrow>`; }
    return `<mtext class="tex-bad">${esc(x)}</mtext>`;
  }
  function seq(stop) {
    const o = []; for (;;) { ws(); if (i >= t.length || stop(t[i])) break; let a = atom(), sub, sup; const big = /movablelimits/.test(a); for (;;) { ws(); if (t[i] === '_') { i++; sub = arg(); } else if (t[i] === '^') { i++; sup = arg(); } else break; } if (sub || sup) { const k = big ? ['munder', 'mover', 'munderover'] : ['msub', 'msup', 'msubsup']; a = sub && sup ? `<${k[2]}>${a}${sub}${sup}</${k[2]}>` : sub ? `<${k[0]}>${a}${sub}</${k[0]}>` : `<${k[1]}>${a}${sup}</${k[1]}>`; } o.push(a); } return row(o);
  }
  const all = []; while (i < t.length) { all.push(seq(() => false)); if (i < t.length) i++; }
  return `<math${block ? ' display="block"' : ''}>${all.join('')}</math>`;
}
export { fmtDate, uid };
