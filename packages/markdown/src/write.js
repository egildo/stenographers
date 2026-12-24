// The stenographers' write: a node's new bytes over its old ones, in the author's style. A stenographer reads a node as the HTML it means, never by an editor's type name, and its old slice parsed alone with the file's definitions. Every node that still means what its old bytes meant keeps them; only typed text is escaped, and only for what it could be misread as. A stenographer that cannot write its node answers null and its parent writes it, at the last as raw HTML (the lane change).
import { parseMarkdown } from './parse.js';
import { domOf, means, bare, uncounted, unbroken } from './html.js';
import { partners } from './flow.js';
import { list, item } from './list.js';
import { figure, escAlt } from './figure.js';
import { table } from './table.js';
import { quote } from './quote.js';
import { directive } from './directive.js';
import { pairDialect, freshDialect } from './dialect.js';

const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
export const isBlock = (n) => n.nodeType === 1 && BLOCKS.has(n.localName);
export const span = (ctx, from, to) => ctx.src.slice(from, to);
export const start = (n) => n.position.start.offset;
export const end = (n) => n.position.end.offset;
export const sliceOf = (ctx, n) => span(ctx, start(n), end(n));

/**
 * A node's new bytes, written over its old slice.
 * @param {Element} el the node as the HTML it means
 * @param {{ text: string, column: number, defs?: string, markdown?: import('./parse.js').Markdown }} old its old slice, the column the slice's first byte stands at in the file (the lines after the first carry the parent's prefix up to it), the file's definitions and footnote definitions as source, the venue's Markdown options
 * @param {{ force?: boolean }} [opts] `force`: no node keeps its bytes for meaning what they meant, every one is written from its style (the identity check's mode)
 * @returns {string | null} null when the node refuses, for its parent to write
 */
export function writeNode(el, old, opts) {
  // Written in the author's style first (a reference by its label, a new emphasis in the block's character); where that does not read back, once more plainly (a reference inline, the asterisk), so the style never costs a node its Markdown. Inside another node `opts` is that one's context.
  return attempt(el, old, opts) ?? (opts?.plain ? null : attempt(el, old, { ...opts, plain: true }));
}
function attempt(el, old, { force = false, plain = false, marks } = {}) {
  const { body, prefixes } = dedent(old.text, old.column);
  let md = parseMarkdown(body, old.markdown, old.defs).children[0];
  if (el.localName === 'li') md = md?.type === 'list' ? md.children[0] : null;
  if (!md || start(md) !== 0) return null;
  el = unbroken(el.cloneNode(true));
  el.normalize();
  const out = block(el, md, { src: body, force, plain, marks: plain ? {} : { ...marks, ...marksOf(md, body) }, defs: old.defs, markdown: old.markdown });
  return out == null ? null : reindent(out, prefixes, old.column);
}

// The emphasis characters of the block being written, for an emphasis with no old bytes of its own (`fresh`, by the context's `marks`): the first of each kind the block holds, the asterisk where it holds none. A block written inside another (an item of a list) keeps the outer block's where it has none itself.
// ponytail: the block's, not the file's: a paragraph with no emphasis in a file of underscores still takes the asterisk; the caller would have to say the file's.
function marksOf(md, src) {
  const found = {};
  (function walk(n) {
    if ((n.type === 'emphasis' || n.type === 'strong') && !found[n.type] && n.position) found[n.type] = src[n.position.start.offset];
    n.children?.forEach(walk);
  })(md);
  return found;
}
// An underscore opens and closes only at a word's edge (CommonMark's flanking rule), so it is written only where the edge is plain: nothing, white space or punctuation on each side, in text, and never against its own parent's delimiter (`____a__ b__` reads, and nobody reads it). Beside anything else (a letter, a mark that joins, another element) the asterisk is written, which reads wherever emphasis can.
const plainEdge = (n, sib, re) => (sib ? sib.nodeType === 3 && re.test(sib.data) : !WRAPS[n.parentNode?.localName]);
const edge = (n) => plainEdge(n, n.previousSibling, /[\s\p{P}\p{S}]$/u) && plainEdge(n, n.nextSibling, /^[\s\p{P}\p{S}]/u);
const mark = (n, kind, ctx) => (ctx?.marks?.[kind] === '_' && edge(n) ? '_' : '*');

// The parent's prefix on each line after the first (the indent of a list item's content), taken off so the node is written at column 0 and put back after; from a list's item that stands further left on, only what that item stands behind. ponytail: spaces only: a block indented by tabs is written over as if it stood at the margin, and changes lane where that does not read back.
function dedent(text, column) {
  const lines = text.split('\n');
  const prefixes = [''];
  for (let i = 1; i < lines.length; i++) {
    const [, { length }, item] = /^( *)((?:[-*+]|\d{1,9}[.)])(?!\S))?/.exec(lines[i]), k = Math.min(column, length);
    if (item) column = k;
    prefixes.push(lines[i].slice(0, k));
    lines[i] = lines[i].slice(k);
  }
  return { body: lines.join('\n'), prefixes };
}

/** A line with nothing on it, whichever line end the file has. */
export const empty = (line) => line === '' || line === '\r';

// Each line takes back its old prefix while the node has as many lines as it had (a lazy line keeps its shorter one); once the count changed, or the lines moved, the old prefixes no longer belong to the lines at their index, and every line that is not empty takes the column.
const reindent = (text, prefixes, column) => {
  const lines = text.split('\n');
  const put = (prefix) => lines.map((line, i) => (i ? prefix(line, i) : '') + line).join('\n');
  const own = lines.length === prefixes.length ? put((_, i) => prefixes[i]) : null;
  return own != null && dedent(own, column).body === text ? own : put((line) => (empty(line) ? '' : ' '.repeat(column)));
};

/** A block's bytes at another column: its first line stands where it is put, the others move with it. */
export const shift = (bytes, was, now) => (was === now ? bytes : dedent(bytes, was).body.split('\n').map((l, i) => (i && !empty(l) ? ' '.repeat(now) + l : l)).join('\n'));

function block(el, md, ctx) {
  const tag = el.localName;
  if (!ctx.force && means(el, md)) return sliceOf(ctx, md);
  // A block with nothing in it has no bytes to write in: what is typed goes over a stock one of its kind, an item behind its own marker.
  const stock = md.children?.length === 0 && (tag === 'li' ? `${sliceOf(ctx, md).trimEnd()} x` : STOCK[tag]);
  if (stock) return writeNode(el, { text: stock, column: 0, defs: ctx.defs, markdown: ctx.markdown }, ctx);
  if (tag === 'p' && md.type === 'paragraph') return paragraph(el, md, ctx);
  if (/^h[1-6]$/.test(tag) && md.type === 'heading') return heading(el, md, ctx);
  if ((tag === 'ul' || tag === 'ol') && md.type === 'list') return list(el, md, ctx);
  if (tag === 'li' && md.type === 'listItem') return item(el, md, ctx);
  if (tag === 'pre' && md.type === 'code') return code(el, md, ctx);
  if (tag === 'figure' && md.type === 'paragraph') return figure(el, md, ctx);
  // A container's writer that refuses leaves it to the rule below: its bytes kept while they mean it.
  const container = tag === 'table' && md.type === 'table' ? table : tag === 'blockquote' && md.type === 'blockquote' ? quote : md.type === 'containerDirective' ? directive : null;
  const written = container?.(el, md, ctx);
  if (written != null) return written;
  // A node no stenographer of this lane writes keeps its bytes while it means them, and refuses once it does not.
  return means(el, md) ? sliceOf(ctx, md) : null;
}

/** Bytes read back: the first block they parse as in the file, and the element it means. Every stenographer that reads its bytes back reads them here. */
export function readBack(out, ctx) {
  const md = parseMarkdown(out, ctx.markdown, ctx.defs).children[0];
  return { md, dom: md && domOf(md).find((d) => d.nodeType === 1) };
}

// A textblock's bytes are read back before they are given. Bytes that do not mean the node are written once more, strictly, and refused after that: every colon of the touched text is escaped (the plain parse reads `:name` as a directive unless a colon follows it, so escaping one colon can make the name before it one), and what would open a block at a paragraph's start.
export function checked(el, ctx, write) {
  for (const strict of [false, true]) {
    const out = write({ ...ctx, strict });
    const { md, dom } = readBack(out, ctx);
    if (md && dom && bare(dom).isEqualNode(bare(el))) return out;
  }
  return null;
}

function paragraph(el, md, ctx) {
  const kids = md.children;
  return checked(el, ctx, (c) => {
    const content = inline([...el.childNodes], kids, c);
    return span(c, start(md), start(kids[0])) + edges(c.strict ? opener(content) : content) + span(c, end(kids.at(-1)), end(md));
  });
}

// A space at a textblock's edge, which Markdown strips, written as its character reference so it stays (Enter just before a space leaves one at the new paragraph's start).
export const edges = (s) => s.replace(/^ /, '&#32;').replace(/ $/, '&#32;');

function heading(el, md, ctx) {
  const level = Number(el.localName[1]);
  const kids = md.children;
  const atx = /^ {0,3}#/.test(sliceOf(ctx, md));
  const head = span(ctx, start(md), start(kids[0]));
  const tail = span(ctx, end(kids.at(-1)), end(md));
  return checked(el, ctx, (c) => {
    if (!el.childNodes.length) return '#'.repeat(level);
    const content = edges(inline([...el.childNodes], kids, c));
    if (atx) return head.replace(/#+/, '#'.repeat(level)) + content + tail;
    if (level === md.depth) return head + content + tail;
    // A setext heading keeps its underline's length; past level 2 it becomes ATX.
    if (level <= 2) return head + content + tail.replace(/[=-]+/, (u) => (level === 1 ? '=' : '-').repeat(u.length));
    return `${'#'.repeat(level)} ${content.replace(/\n/g, ' ')}`;
  });
}

// A fenced code block keeps its fence lines and writes its new body; its language, when it changed, is the opening fence's first word. An indented block, a body with a line that would close the fence, or an attribute a fence cannot carry, refuses.
function code(el, md, ctx) {
  const lines = sliceOf(ctx, md).split('\n');
  const fence = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(lines[0]);
  if (!fence) return null;
  // A fenced body ends with a line end, which the read gives the code; without it (its last line end deleted) the block cannot be fenced.
  if (el.textContent && !el.textContent.endsWith('\n')) return null;
  const body = el.textContent.replace(/\n$/, '');
  const closes = new RegExp(`^ {0,3}${fence[2][0] === '`' ? '`' : '~'}{${fence[2].length},}\\s*$`);
  if (body.split('\n').some((line) => closes.test(line))) return null;
  const was = /\blanguage-(\S+)/.exec(el.querySelector('code')?.className ?? '')?.[1] ?? '';
  let open = lines[0];
  if (was !== (md.lang ?? '')) open = `${fence[1]}${fence[2]}${was}${md.meta ? ` ${md.meta}` : ''}`;
  const close = lines.length > 1 && closes.test(lines.at(-1)) ? `\n${lines.at(-1)}` : '';
  return checked(el, ctx, () => `${open}\n${body}${close}`);
}

// ---- inline content ----

// Written plainly, a reference (`[text][label]`, `![alt][label]`) is written inline.
const inlined = (o, ctx) => ctx.plain && (o.type === 'linkReference' || o.type === 'imageReference');

/** The bytes of new inline content over the old: the nodes that still mean what they meant keep their bytes, the rest are written in the style of the old ones they stand for, or fresh; between two that still follow each other what stood there stays (the next line's indent after a break). */
export function inline(nodes, kids, ctx) {
  const drawn = (o) => { const dom = domOf(o).filter((d) => o.type === 'text' || d.nodeType !== 3 || /\S/.test(d.data)); return dom.length === 1 ? uncounted(dom[0]) : null; };
  const pairs = partners(nodes.map(uncounted), kids.map((o) => (ctx.force || inlined(o, ctx) ? null : drawn(o))));
  return nodes.map((n, i) => {
    const { j, same } = pairs[i];
    if (j < 0) return fresh(n, ctx);
    return (i && j && pairs[i - 1].j === j - 1 ? span(ctx, end(kids[j - 1]), start(kids[j])) : '') + (same ? sliceOf(ctx, kids[j]) : pair(n, kids[j], ctx));
  }).join('');
}

const WRAPS = { em: 'emphasis', strong: 'strong', del: 'delete' };

function pair(n, o, ctx) {
  if (inlined(o, ctx)) return fresh(n, ctx);
  const notation = pairDialect(n, o, ctx);
  if (notation !== undefined) return notation;
  if (n.nodeType === 3) return o.type === 'text' ? text(n.data, o, ctx) : fresh(n, ctx);
  if (n.nodeType !== 1) return fresh(n, ctx);
  const tag = n.localName;
  // A text directive keeps its name, label brackets and attributes; its label is inline content like any other.
  if (tag === 'span' && o.type === 'textDirective') {
    if (!o.children.length) return n.childNodes.length ? fresh(n, ctx) : sliceOf(ctx, o);
    return span(ctx, start(o), start(o.children[0])) + inline([...n.childNodes], o.children, ctx) + span(ctx, end(o.children.at(-1)), end(o));
  }
  const wraps = (WRAPS[tag] === o.type || (tag === 'a' && (o.type === 'link' || o.type === 'linkReference'))) && o.children?.length;
  if (wraps) {
    const close = span(ctx, end(o.children.at(-1)), end(o));
    // A reference with no label of its own (`[text]`, `[text][]`) and an address name their target by their text: with other bytes it would be another, so they are written inline.
    if (tag === 'a' && (o.type === 'link' ? sliceOf(ctx, o)[0] !== '[' : o.referenceType !== 'full') && inline([...n.childNodes], o.children, ctx) !== span(ctx, start(o.children[0]), end(o.children.at(-1)))) return fresh(n, ctx);
    if (tag === 'a' && !sameTarget(n, o)) {
      if (o.type !== 'link' || sliceOf(ctx, o)[0] !== '[') return fresh(n, ctx);
      return `${span(ctx, start(o), start(o.children[0]))}${inline([...n.childNodes], o.children, ctx)}](${target(n)})`;
    }
    return span(ctx, start(o), start(o.children[0])) + inline([...n.childNodes], o.children, ctx) + close;
  }
  if (tag === 'code' && o.type === 'inlineCode') return n.textContent === o.value ? sliceOf(ctx, o) : fresh(n, ctx);
  if (tag === 'br' && o.type === 'break') return sliceOf(ctx, o);
  // A footnote reference's text is its number, which the document counts: anything else typed into it is not Markdown's to say.
  if (tag === 'sup' && o.type === 'footnoteReference') return sameTarget(n.querySelector('a') ?? n, o) && /^\d+$/.test(n.textContent) ? sliceOf(ctx, o) : fresh(n, ctx);
  // An image's brackets hold its alternative text, and a label of its own stands after them.
  const alt = tag === 'img' && o.referenceType === 'full' ? n.getAttribute('alt') : null;
  if (alt != null && means(n, { ...o, alt })) return `![${escAlt(alt)}]${/\[(?:\\[^]|[^\\[\]])*\]$/.exec(sliceOf(ctx, o))[0]}`;
  return means(n, o) ? sliceOf(ctx, o) : fresh(n, ctx);
}

// A link's (or a footnote reference's) target as the HTML says it, against what the old node meant.
function sameTarget(a, o) {
  const dom = domOf(o.children ? { ...o, children: [] } : o)[0];
  const was = dom?.localName === 'a' ? dom : dom?.querySelector?.('a');
  return !!was && a.getAttribute('href') === was.getAttribute('href') && a.getAttribute('title') === was.getAttribute('title');
}
const target = (a) => `${a.getAttribute('href') ?? ''}${a.hasAttribute('title') ? ` "${a.getAttribute('title').replace(/"/g, '\\"')}"` : ''}`;

/** Typed text over an old text node: the common head and tail keep their bytes, the middle is escaped. */
function text(now, o, ctx) {
  const [raw, was] = [sliceOf(ctx, o), o.value].map((s) => s.replace(/\r\n/g, '\n'));
  if (now === was) return raw;
  if (ctx.strict) return escape(now, o.position.start.column === 1).replace(/(?<!\\):/g, '\\:');
  // ponytail: a text run whose bytes are not its value (an escape, an entity, an indented continuation line) is written fresh once touched; mapping value to bytes would keep the author's escapes.
  if (raw !== was) return escape(now, o.position.start.column === 1);
  let p = 0;
  while (p < now.length && p < raw.length && now[p] === raw[p]) p++;
  let s = 0;
  while (s < now.length - p && s < raw.length - p && now[now.length - 1 - s] === raw[raw.length - 1 - s]) s++;
  const lineStart = p === 0 ? o.position.start.column === 1 : raw[p - 1] === '\n';
  let head = raw.slice(0, p), mid = escape(now.slice(p, now.length - s), lineStart);
  const tail = raw.slice(raw.length - s);
  // A word typed against a colon would make the two a text directive (`:name`), so the colon is escaped, the old one included.
  if (/^\w/.test(mid) && /(^|[^\\]):$/.test(head)) head = `${head.slice(0, -1)}\\:`;
  if (/:$/.test(mid) && /^\w/.test(tail)) mid = `${mid.slice(0, -1)}\\:`;
  return head + mid + tail;
}

/** Text as Markdown that reads back as the same text: CommonMark's inline punctuation, BelType's notations (`:name` directives, `==` marks, `^` and `~` super- and subscript, `{…}` attributes, `$` math), and at a line's start what would open a block. */
export function escape(s, lineStart) {
  let out = s.replace(/[\\`*_[\]<>{}$^~]/g, '\\$&').replace(/&(?=#?\w+;)/g, '\\&').replace(/:(?=\w)/g, '\\:').replace(/==/g, '\\=\\=');
  out = out.replace(/\n(.*)/g, (_, line) => `\n${opener(line)}`);
  return lineStart ? opener(out) : out;
}
// What would open a block at a line's start (a heading, a quote, a list item), escaped.
const opener = (t) => t.replace(/^( {0,3})([#>+-])/, '$1\\$2').replace(/^( {0,3}\d+)([.)])/, '$1\\$2');

// The least of each block Markdown can write anew, for one with no old bytes to be written over.
const STOCK = { p: 'x', h1: '# x', h2: '# x', h3: '# x', h4: '# x', h5: '# x', h6: '# x', ul: '- x', ol: '1. x', blockquote: '> x', pre: '```\nx\n```', hr: '***' };
export const stocked = (el, ctx) => (STOCK[el.localName] ? writeNode(el, { text: STOCK[el.localName], column: 0, defs: ctx.defs, markdown: ctx.markdown }, ctx) : null);

/** A block as raw HTML, the lane change: a blank line in it, which would end it, is written as a character reference, but in an element Markdown reads up to its closing tag. */
export const raw = (el) => (el.nodeType === 8 ? `<!--${el.data}-->` : /^(pre|script|style|textarea)$/.test(el.localName) ? el.outerHTML : el.outerHTML.replace(/\n(?=[ \t\r]*\n)/g, '&#10;'));

/**
 * A block written with no old bytes (a paragraph Enter made, a block inserted): a paragraph, a heading, a list, a quote, a fence or a rule in Markdown's own syntax, read back before it is given; anything else, or what does not read back, as raw HTML.
 * @param {Element} el the block as the HTML it means
 * @param {{ defs?: string, markdown?: import('./parse.js').Markdown }} [file] the file's definitions and Markdown options, for the read-back
 */
export const writeFresh = (el, file = {}) => stocked(el, file) ?? raw(el);

/** An inline node written with no old bytes to keep: Markdown's own syntax where it has one, raw HTML where it has none (the lane change). */
export function fresh(n, ctx) {
  if (n.nodeType === 3) return escape(n.data, false);
  if (n.nodeType !== 1) return '';
  const notation = freshDialect(n, ctx);
  if (notation !== undefined) return notation;
  const inner = () => [...n.childNodes].map((c) => fresh(c, ctx)).join('');
  switch (n.localName) {
    case 'em': { const m = mark(n, 'emphasis', ctx); return `${m}${inner()}${m}`; }
    case 'strong': { const m = mark(n, 'strong', ctx).repeat(2); return `${m}${inner()}${m}`; }
    case 'del': return `~~${inner()}~~`;
    case 'a': return n.hasAttribute('href') && n.attributes.length <= 2 ? `[${inner()}](${target(n)})` : n.outerHTML;
    case 'br': return '\\\n';
    case 'img': return n.attributes.length <= 3 ? `![${n.getAttribute('alt') ?? ''}](${target({ getAttribute: (k) => n.getAttribute(k === 'href' ? 'src' : k), hasAttribute: (k) => n.hasAttribute(k) })})` : n.outerHTML;
    case 'code': {
      const t = n.textContent;
      const longest = Math.max(0, ...(t.match(/`+/g) ?? []).map((r) => r.length));
      const fence = '`'.repeat(longest + 1);
      const pad = /^`|`$/.test(t) ? ' ' : '';
      return `${fence}${pad}${t}${pad}${fence}`;
    }
    default: return n.outerHTML;
  }
}
