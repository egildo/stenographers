// BelType's notations on the plain parse: `==mark==` and `=k=mark==` (remark-flexible-markers 1.3.5), `~sub~` and `^sup^` (remark-supersub 1.0.0), found where BelType's package `core`, which uses those two plugins, finds them, in text values, and placed in the bytes through each text node's map from its value to its bytes; and their stenographers, which ./write.js asks first.
import { decodeString } from 'micromark-util-decode-string';
import { inline, fresh, span, start, end } from './write.js';

// core's letter table; a key letter gives `flexible-marker flexible-marker-<colour>`, no key `flexible-marker flexible-marker-default`.
const COLOURS = { a: 'amber', b: 'blue', c: 'cyan', d: 'brown', e: 'espresso', f: 'fuchsia', g: 'green', h: 'hotpink', i: 'indigo', j: 'jade', k: 'kiwi', l: 'lime', m: 'magenta', n: 'navyblue', o: 'orange', p: 'purple', q: 'pink', r: 'red', s: 'silver', t: 'teal', u: 'umber', v: 'violet', w: 'white', x: 'gray', y: 'yellow', z: 'black' };
const BASE = 'flexible-marker';
const KEYS = Object.fromEntries(Object.entries(COLOURS).map(([k, v]) => [`${BASE}-${v}`, k]));
// core's regexes: a mark in one text node; the opening and the closing of a mark across formatting.
const MARK = /=([a-z]?)=(?![\s=])([\s\S]*?)(?<![\s=])==/g;
const OPENING = /=([a-z]?)=(?![\s]|=+\s)/;
const CLOSING = /(?<!\s|\s=|\s==|\s===|\s====)==/;

// A text node's value against its bytes: where each character of the value stands in them (their length at the end), or null when they do not align. The bytes are read a token at a time, an escape or a character reference standing for what it decodes to, and one the value does not hold (a continuation line's prefix) is passed over.
const TOKEN = /\\[!-/:-@[-`{-~]|&(?:#\d{1,7}|#x[\da-f]{1,6}|[\da-z]{1,31});|[^]/gi;
function align(raw, value) {
  // Bytes that are the value hold nothing to decode: an address keeps a backslash and an ampersand as they are.
  if (raw === value) return Array.from({ length: raw.length + 1 }, (_, i) => i);
  const map = [];
  for (const { 0: token, index } of raw.matchAll(TOKEN)) {
    const s = decodeString(token);
    if (value.startsWith(s, map.length)) for (let k = 0; k < s.length; k++) map.push(s === token ? index + k : index);
  }
  return map.length === value.length ? [...map, raw.length] : null;
}

// Visits every parent's children in order; `f(parent, i)` answers whether it replaced child `i`, which is then looked at again.
function walk(parent, f) {
  for (let i = 0; i < parent.children.length; i++) {
    if (f(parent, i)) { i--; continue; }
    if (parent.children[i].children) walk(parent.children[i], f);
  }
}

/**
 * Finds the notations in a tree of the plain parse, in place: each becomes an mdast node of its own (`mark`, `subscript`, `superscript`) whose `data.hName` mdast-util-to-hast reads, positioned in `text`. Marks are found as core finds them, in one text node or from an opening in one text node to a closing in a later sibling (across emphasis, code, links); an empty mark (`====`) is left as text. They are found in values, as core finds them, so an escaped delimiter is a delimiter (`\^2\^` is a superscript in core too): what this package reads is what core renders, and typed text holding a pair of delimiters, which no escape can keep text, reads back as the notation and refuses (the paragraph is written as raw HTML). Like core, a text node with an odd number of carets (or tildes) holds no superscript (subscript).
 * @param {object} tree the plain parse's mdast
 * @param {string} text the text it was parsed from
 * @param {import('./parse.js').Markdown} markdown `mark: false` and `supersub: false` switch them off
 * @param {((tree: object) => void) | false} findLinks mdast-util-gfm-autolink-literal's transform, when addresses are links
 */
export function dialect(tree, text, markdown, findLinks) {
  const lines = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) lines.push(i + 1);
  const maps = new Map();
  const mapOf = (t) => { if (!maps.has(t)) maps.set(t, align(text.slice(t.position.start.offset, t.position.end.offset), t.value)); return maps.get(t); };
  const ok = (t) => t.type === 'text' && /[=^~]/.test(t.value) && mapOf(t) != null;
  // The point `k` characters into a text node's value, in the text.
  const point = (t, k) => {
    const offset = t.position.start.offset + mapOf(t)[k];
    let lo = 0, hi = lines.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lines[mid] <= offset) lo = mid; else hi = mid - 1; }
    return { line: lo + 1, column: offset - lines[lo] + 1, offset };
  };
  // A new text node keeps a map of its own, the part of its parent's.
  const piece = (t, a, b) => { if (a >= b) return null; const p = { type: 'text', value: t.value.slice(a, b), position: { start: point(t, a), end: point(t, b) } }; maps.set(p, mapOf(t).slice(a, b + 1).map((o) => o - mapOf(t)[a])); return p; };
  const make = (type, hName, hProperties, t0, a, t1, b, children) => ({ type, data: { hName, hProperties }, children, position: { start: point(t0, a), end: point(t1, b) } });
  const markOf = (key, ...at) => make('mark', 'mark', { className: [BASE, key ? `${BASE}-${COLOURS[key]}` : `${BASE}-default`] }, ...at);
  const delim = (ch, type, name) => (parent, i) => {
    const t = parent.children[i];
    if (!ok(t)) return false;
    const parts = t.value.split(ch);
    if (parts.length < 3 || parts.length % 2 === 0 || parts.some((p, k) => k % 2 && !p)) return false;
    let at = 0;
    const out = parts.map((p, k) => {
      if (k % 2 === 0) { at += p.length; return piece(t, at - p.length, at); }
      at += p.length + 2;
      return make(type, name, {}, t, at - p.length - 2, t, at, [piece(t, at - p.length - 1, at - 1)]);
    });
    parent.children.splice(i, 1, ...out.filter(Boolean));
    return true;
  };
  // The addresses the tokenizer passes over (after a quotation mark, in brackets) are found in text values, each text given to the transform alone and what it makes placed in it. An address found so is not looked into for marks.
  if (findLinks) (function find(parent) {
    parent.children = parent.children.flatMap((t) => {
      if (t.type !== 'text') { if (t.children && !/^link/.test(t.type)) find(t); return t; }
      const found = { type: 'root', children: [{ type: 'text', value: t.value }] };
      findLinks(found);
      if (found.children[0].value === t.value || !mapOf(t)) return t;
      let at = 0;
      return found.children.map((c) => {
        const here = piece(t, at, at += (c.value ?? c.children[0].value).length);
        if (c.type !== 'link') return here;
        maps.set(here, null);
        return { ...c, children: [here], position: here.position };
      });
    });
  })(tree);
  if (markdown.mark !== false) {
    walk(tree, (parent, i) => {
      const t = parent.children[i];
      if (!ok(t)) return false;
      const ms = [...t.value.matchAll(MARK)];
      if (!ms.length) return false;
      let at = 0;
      const out = [];
      for (const m of ms) {
        const open = m[0].length - m[2].length - 2, b = m.index + m[0].length;
        out.push(piece(t, at, m.index), markOf(m[1], t, m.index, t, b, [piece(t, m.index + open, b - 2)]));
        at = b;
      }
      out.push(piece(t, at, t.value.length));
      parent.children.splice(i, 1, ...out.filter(Boolean));
      return true;
    });
    walk(tree, (parent, i) => {
      const t = parent.children[i];
      if (!ok(t)) return false;
      const o = OPENING.exec(t.value);
      const j = o ? parent.children.findIndex((c, k) => k > i && c.type === 'text' && CLOSING.test(c.value)) : -1;
      if (j < 0 || !ok(parent.children[j])) return false;
      const c = parent.children[j], e = CLOSING.exec(c.value);
      const kids = [piece(t, o.index + o[0].length, t.value.length), ...parent.children.slice(i + 1, j), piece(c, 0, e.index)].filter(Boolean);
      if (!kids.length) return false;
      parent.children.splice(i, j - i + 1, ...[piece(t, 0, o.index), markOf(o[1], t, o.index, c, e.index + 2, kids), piece(c, e.index + 2, c.value.length)].filter(Boolean));
      return true;
    });
  }
  if (markdown.supersub !== false) {
    walk(tree, delim('^', 'superscript', 'sup'));
    walk(tree, delim('~', 'subscript', 'sub'));
  }
}

const KINDS = { mark: 'mark', sub: 'subscript', sup: 'superscript' };
const texts = (n) => n.childNodes.length > 0 && [...n.childNodes].every((c) => c.nodeType === 3);
// A mark element's key letter ('' for the default colour), or null when it is not exactly core's output (another class, any other attribute).
function keyOf(n) {
  const cls = (n.getAttribute('class') ?? '').split(/\s+/);
  if (n.attributes.length !== 1 || cls.length !== 2 || cls[0] !== BASE) return null;
  return cls[1] === `${BASE}-default` ? '' : (KEYS[cls[1]] ?? null);
}
const opening = (k) => (k ? `=${k}=` : '==');
// What the notation cannot carry, so that its bytes would read back as something else: a mark with a space at an edge or `==` in it; a sub- or superscript holding an element, a space or either delimiter.
const uncarried = (n) => (n.localName === 'mark' ? /^\s|\s$|==/.test(n.textContent) : !texts(n) || /[\s~^]/.test(n.textContent));

/**
 * An element over an old inline node, when it is a notation's: its bytes, or `undefined` when it is not this file's to write (./write.js's `pair` goes on). The delimiters keep their bytes and the content is written as an emphasis's is; a mark whose colour changed has its key rewritten, and a notation that is no longer exactly core's output, or holds what its notation cannot carry, is raw HTML (that element alone, the paragraph keeping its bytes).
 * @param {Node} n the element (or text) as the HTML it means
 * @param {object} o the old mdast node it is paired with
 * @param {object} ctx the stenographers' context (./write.js)
 * @returns {string | undefined}
 */
export function pairDialect(n, o, ctx) {
  if (n.nodeType !== 1 || KINDS[n.localName] !== o.type || !o.children?.length) return undefined;
  if (!n.childNodes.length || uncarried(n)) return n.outerHTML;
  let open = span(ctx, start(o), start(o.children[0]));
  if (n.localName === 'mark') {
    const k = keyOf(n);
    if (k == null) return n.outerHTML;
    open = opening(k);
  }
  return open + inline([...n.childNodes], o.children, ctx) + span(ctx, end(o.children.at(-1)), end(o));
}

/**
 * An inline element with no old bytes, when a notation writes it: its bytes, or `undefined` when it is not this file's (./write.js's `fresh` goes on). What the notation cannot carry is raw HTML: a mark with a class outside core's table, any other attribute, no content, or what the notation cannot carry.
 * @param {Element} n
 * @param {object} [ctx] the stenographers' context
 * @returns {string | undefined}
 */
export function freshDialect(n, ctx) {
  if (!KINDS[n.localName]) return undefined;
  const inner = [...n.childNodes].map((c) => fresh(c, ctx)).join('');
  if (!n.childNodes.length || uncarried(n)) return n.outerHTML;
  if (n.localName === 'mark') { const k = keyOf(n); return k == null ? n.outerHTML : `${opening(k)}${inner}==`; }
  const ch = n.localName === 'sub' ? '~' : '^';
  return ch + inner + ch;
}
