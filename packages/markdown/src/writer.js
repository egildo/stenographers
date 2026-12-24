// The contract's writer for Markdown. A path is a JSON Pointer over the heading outline: each step a heading's plain text, escaped as RFC 6901 does, a repeated sibling heading's step suffixed `@n`, and a heading whose own text ends in `@` and digits suffixed `@1` even when first, so a step's last `@n` is always its ordinal; the empty path is the preamble. A path addresses a section's own run: its heading line and the blocks after it, up to the next heading of any rank, so no two paths share a byte. The value is the run's blocks (`writeRun`), which the stenographers write over the run's bytes. Only `set`: a structural edit is a new value for a run too (a heading deleted is its run without it, a section deleted its run set to nothing). Bytes are counted here and nowhere else: the rest works in string positions.
import { parseMarkdown } from './parse.js';
import { writeFlow } from './flow.js';
import { means, nodesOf } from './html.js';
import { start, end } from './write.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// The mdast nodes that are the gaps' bytes, not blocks: nothing in the value stands for them (a comment between blocks is the gap's).
const GAPS = new Set(['definition', 'footnoteDefinition', 'yaml']);
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
// A wrapper's lines: raw HTML that only opens an element, or only closes one (`<main class="x">` … `</main>`). The blocks between are the file's, and the lines are the gap's, as a comment is: never a block of a run, never written.
const wrapperLine = (v) => { const m = /^\s*<(\/?)([A-Za-z][\w:-]*)\b[^>]*?(\/?)>\s*$/.exec(v); return !!m && !m[3] && (m[1] === '/' || !VOID.test(m[2])); };
const gap = (n) => GAPS.has(n.type) || (n.type === 'html' && (/^\s*<!--[\s\S]*?-->\s*$/.test(n.value) || wrapperLine(n.value)));

const plain = (node) => ('value' in node && typeof node.value === 'string' ? node.value : (node.children ?? []).map(plain).join(''));
/** A heading's step: its plain text, whitespace collapsed, escaped as RFC 6901 escapes a step. */
export const step = (text) => text.replace(/\s+/g, ' ').trim().replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * The runs of a Markdown text, by path, in order: the preamble (after any frontmatter) and each top-level heading's run. Nesting follows the ranks: a heading is the child of the nearest earlier heading of a lower rank.
 * @returns {{ runs: Map<string, { from: number, to: number, blocks: object[] }>, siblings: Map<string, number> }} the runs, and how many siblings share each parent and text (for `shifted`)
 */
export function outline(tree, text) {
  const runs = new Map(), siblings = new Map(), stack = [];
  let run = { from: tree.children[0]?.type === 'yaml' ? end(tree.children[0]) : 0, to: text.length, blocks: [] };
  runs.set('', run);
  for (const n of tree.children) {
    if (n.type === 'heading') {
      while (stack.length && stack.at(-1).depth >= n.depth) stack.pop();
      const parent = stack.at(-1)?.path ?? '', name = step(plain(n)), key = `${parent}\0${name}`, count = (siblings.get(key) ?? 0) + 1;
      siblings.set(key, count);
      const path = `${parent}/${count > 1 || /@\d+$/.test(name) ? `${name}@${count}` : name}`;
      stack.push({ depth: n.depth, path });
      run.to = start(n);
      run = { from: run.to, to: text.length, blocks: [], heading: true };
      runs.set(path, run);
    }
    if (!gap(n)) run.blocks.push(n);
  }
  return { runs, siblings };
}

// A value's entry: its one element, or null where it holds anything but one, white space aside.
function elementOf(html) {
  const [el, more] = nodesOf(html).filter((n) => n.nodeType !== 3 || /\S/.test(n.data));
  return el?.nodeType === 1 && !more ? el : null;
}

/**
 * A run's new bytes over its old. The writer below calls it against the version it opened, and an editor may call it against its working text, so that a preview shows what a save would write. Each entry of the value is a block: its HTML, the bytes it had at the base the value was made against (null for a block that had none), whether it is that block unchanged, the bytes it had in the working text before this change (`prior`, null for none), and whether those stand as they are (`keep`: the block did not change since, or somebody typed them as Markdown). A block finds its old block by its base bytes, in order; one whose bytes are not in this version of the run (the disk changed it) takes the next unpaired old block of its kind; a block with no bytes is new. A block that keeps its prior bytes is written as them; a changed one is written by its stenographer over its prior bytes, or over its old block's.
 * @param {string} text the file's text
 * @param {{ from: number, to: number, blocks: object[], heading?: boolean }} run the run in it, from `outline` (`heading`: a section's run, not the preamble)
 * @param {[string, string | null, boolean, (string | null)?, boolean?][]} value
 * @param {{ defs?: string, markdown?: import('./parse.js').Markdown }} file
 * @returns {{ text: string, spans: [number, number][] }} the run's bytes, and each value block's span in them
 */
export function writeRun(text, run, value, file) {
  const olds = run.blocks.map((b) => [b.position.start.offset, b.position.end.offset]);
  const bytes = olds.map((span) => text.slice(...span));
  const used = new Set();
  let next = 0;
  const blocks = value.map(([html, was, same, prior = null, keep = false]) => {
    const el = nodesOf(html).find((n) => n.nodeType === 1);
    let j = -1;
    if (was != null) {
      j = bytes.findIndex((b, k) => k >= next && !used.has(k) && b === was);
      if (j < 0) j = bytes.findIndex((b, k) => !used.has(k) && b === was);
      if (j < 0) for (let k = next; k < olds.length; k++) if (!used.has(k) && sameKind(el, run.blocks[k])) { j = k; break; }
    }
    if (j >= 0) { used.add(j); next = j + 1; }
    return { el, j, same: j >= 0 && same && bytes[j] === was, bytes: keep && prior != null ? prior : null, over: prior, firm: j >= 0 && !!el && sameKind(el, run.blocks[j]) };
  });
  const out = writeFlow(blocks, { text, spans: olds, from: run.from, to: run.to, section: run.heading }, file);
  // A rule left first in the file would open frontmatter, so a line end goes before it. Every line end written is an LF, and in a file that has none alone it is the file's own.
  const lead = !run.from && out.text.startsWith('---') && !text.startsWith('---') ? '\n' : '', crlf = text.includes('\r\n') && !/(?<!\r)\n/.test(text);
  const ended = (s) => (crlf ? s.replace(/(?<!\r)\n/g, '\r\n') : s);
  return { text: ended(lead + out.text), spans: out.spans.map((span) => span.map((i) => ended(lead + out.text.slice(0, i)).length)) };
}
const KIND = { paragraph: 'p', code: 'pre', blockquote: 'blockquote', table: 'table', thematicBreak: 'hr' };
const sameKind = (el, md) => {
  if (md.type === 'heading') return /^h[1-6]$/.test(el.localName);
  if (md.type === 'list') return el.localName === (md.ordered ? 'ol' : 'ul');
  return KIND[md.type] === el.localName;
};
// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its shared code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const pointer = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  return path === '' || (path.startsWith('/') && !/~(?![01])/.test(path));
};
const refuse = (code, reason) => ({ ok: false, code, reason });
const wellFormed = (value) => Array.isArray(value) && value.every((b) => Array.isArray(b) && typeof b[0] === 'string' && (b[1] === null || typeof b[1] === 'string') && typeof b[2] === 'boolean' && (b[3] == null || typeof b[3] === 'string') && (b[4] == null || typeof b[4] === 'boolean') && !!elementOf(b[0]));

// Text as a label is looked for in it: as CommonMark folds one, and the prefix a quote puts inside one that runs over a line end taken for white space.
const fold = (s) => s.replace(/[\s>]+/g, ' ').replace(/\[ /g, '[').toLowerCase().toUpperCase();
const refer = (s) => s.replace(/[\\<>"&\r\n]/g, (c) => `&#${c.charCodeAt(0)};`);
/** The file's definitions and footnote definitions, at any depth, the first of each label: the label folded, and one line that says the same wherever the definition stood (a quote's prefix may run through its source). A footnote's line has no body, since its label alone makes a reference one. */
function definitions(tree) {
  const lines = new Map();
  (function walk(n) {
    const label = n.type === 'definition' ? `[${n.identifier}` : n.type === 'footnoteDefinition' ? `[^${n.identifier}` : null;
    if (label && !lines.has(label)) lines.set(label, `${label}]:${n.url == null ? '' : ` <${refer(n.url)}>`}${n.title == null ? '' : ` "${refer(n.title)}"`}`);
    n.children?.forEach(walk);
  })(tree);
  return [...lines].map(([label, line]) => [fold(label), line]);
}

const inDirective = (n, within = false) => (within && /efinition$/.test(n.type)) || !!n.children?.some((k) => inDirective(k, within || n.type === 'containerDirective'));

// What a node says, wherever it stands: its tree without the positions.
const said = (n) => JSON.stringify(n, (k, v) => (k === 'position' ? undefined : v));

/**
 * What the file would say with a run written so, read back: the reason to refuse, or null. Every block outside the run must say what it said, the run's own must be the value's, no path may come to name another section, but where the section is deleted and a namesake takes its place, and none outside the section may be lost, as a sibling's is when a heading promoted takes it in.
 * @param {{ text: string, tree: object, runs: Map<string, object>, behind: (piece: string) => string, late: boolean, markdown?: import('./parse.js').Markdown }} file the file as it was opened; `behind`, the definitions a piece of it needs, `late`, whether one of them stands in a directive
 * @param {object} run
 * @param {Parameters<typeof writeRun>[2]} value
 * @param {ReturnType<typeof writeRun>} written
 */
function unread({ text, tree, runs, behind, late, markdown }, run, value, { text: out, spans }) {
  const full = text.slice(0, run.from) + out + text.slice(run.to), grown = out.length - (run.to - run.from);
  const before = tree.children.filter((n) => start(n) < run.from), after = tree.children.filter((n) => start(n) >= run.to);
  const was = new Map(run.blocks.map((b) => [text.slice(start(b), end(b)), said(b)]));
  const stands = (n, now, by) => !!now && start(now) === start(n) + by && said(now) === said(n);
  // The run's nodes, read with `left` before them and `right` after, and from the line end before those, since a rule first in a text opens frontmatter; null where one of those, or the value, reads otherwise.
  const read = (left, right) => {
    const a = left.length < before.length ? text.lastIndexOf('\n', start(left[0]) - 1) : 0, b = right.length < after.length ? end(right.at(-1)) : text.length;
    const piece = full.slice(a, b + grown), whole = piece.length === full.length;
    const now = parseMarkdown(piece, markdown, whole ? '' : behind(piece)).children, last = now.length - right.length;
    if (!left.every((n, i) => stands(n, now[i], -a)) || !right.every((n, i) => stands(n, now[last + i], grown - a))) return null;
    const mine = now.slice(left.length, last), seen = value.map(() => []);
    let k = 0;
    for (const n of mine) {
      while (k < spans.length && spans[k][1] <= start(n) + a - run.from) k++;
      const inside = k < spans.length && spans[k][0] <= start(n) + a - run.from;
      if (inside ? end(n) + a - run.from > spans[k][1] : !gap(n)) return null;
      if (inside) seen[k].push(n);
    }
    // Bytes that stand are the caller's to answer for, as long as they end where they end.
    return value.every(([html, old, same, prior, keep], i) => (keep && prior != null) || (seen[i].length === 1 && ((same && was.get(old) === said(seen[i][0])) || means(elementOf(html), seen[i][0])))) ? mine : null;
  };
  const defined = (nodes) => definitions({ children: nodes }).join('\n');
  // The block on either side is enough, unless what the file defines changed, or it holds a definition in a directive, which the parser finds only for what stands below it; or the file begins with a rule or did: a later one can make that frontmatter, and without a later one the parser finds no list or quote below it. Then the whole file is read.
  const far = late || (tree.children[0]?.type !== 'yaml' && (text.startsWith('---') || full.startsWith('---')));
  let mine = read(before.slice(-1), after.slice(0, 1));
  if (!mine || far || defined(mine) !== defined(tree.children.slice(before.length, tree.children.length - after.length))) mine = read(before, after);
  if (!mine) return 'the file would not read back as the section written and the rest as it was';
  const names = outline({ children: [...before, ...mine, ...after] }, full).runs;
  const own = [...runs].find(([, r]) => r === run)[0];
  for (const [path, r] of value.length ? runs : []) {
    const heading = names.get(path)?.blocks[0];
    if (path && heading && heading !== r.blocks[0] && !(r === run && mine.includes(heading))) return `${JSON.stringify(path)} would name another section`;
    if (path && !heading && r !== run && !path.startsWith(`${own}/`)) return `${JSON.stringify(path)} would name nothing: its section would move under another`;
  }
  return null;
}

/**
 * @param {{ markdown?: import('./parse.js').Markdown, claims?: (location: string) => boolean }} [options]
 */
export function markdownWriter({ markdown, claims = (location) => /\.md$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let whole;
      try { whole = decoder.decode(bytes); } catch { return refuse('open-unreadable', 'the file is not UTF-8'); }
      // A byte order mark is no part of the text, and counts its three bytes.
      const text = whole.replace(/^\uFEFF+/, ''), mark = 3 * (whole.length - text.length);
      const tree = parseMarkdown(text, markdown);
      const { runs, siblings } = outline(tree, text);
      const defs = definitions(tree), late = inDirective(tree);
      // The definitions a piece of the file needs behind it: those whose label occurs in it.
      const behind = (piece) => { const here = fold(piece); return defs.filter(([label]) => here.includes(label)).map(([, line]) => line).join('\n\n'); };
      const byte = (i) => mark + encoder.encode(text.slice(0, i)).length;
      const opened = {
        siblings,
        locate(path) {
          if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
          const run = runs.get(path);
          return run ? { ok: true, start: byte(run.from), end: byte(run.to) } : refuse('edit-target-absent', `no section at ${JSON.stringify(path)}`);
        },
        write(path, value) {
          if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
          if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
          const run = runs.get(path);
          if (!run) return refuse('edit-target-absent', `no section at ${JSON.stringify(path)}`);
          if (!wellFormed(value)) return refuse('edit-unrepresentable', 'the value of a section is its blocks, each [html, its bytes at the base or null, unchanged, its prior bytes or null, whether they stand]');
          // Every stenographer parses its piece with the definitions behind it; a label the edit itself made is seen in what it wrote, which is then written again.
          let pool = [...run.blocks.map((b) => text.slice(b.position.start.offset, b.position.end.offset)), value].join('\n');
          let written, needed = behind(pool);
          for (let last; last !== needed; needed = behind(pool)) {
            written = writeRun(text, run, value, { defs: last = needed, markdown });
            pool += written.spans.map((s) => written.text.slice(...s)).join('\n');
          }
          if (!written.text.isWellFormed()) return refuse('edit-unrepresentable', 'the value holds a lone surrogate, which UTF-8 does not write');
          const why = unread({ text, tree, runs, behind, late, markdown }, run, value, written);
          if (why) return refuse('edit-read-back', why);
          return { ok: true, edit: { start: byte(run.from), end: byte(run.to), bytes: encoder.encode(written.text) } };
        },
        // A list along the path changed length: as many headings no longer share a step's parent and its text. None is a heading that is gone, not one that moved.
        shifted(path, newer) {
          let parent = '';
          for (const s of path.split('/').slice(1)) {
            const name = s.replace(/@\d+$/, '');
            const key = `${parent}\0${name}`;
            const now = newer.siblings?.get(key);
            if (now && now !== siblings.get(key)) return true;
            parent += `/${s}`;
          }
          return false;
        }
      };
      return { ok: true, document: opened };
    }
  };
}
