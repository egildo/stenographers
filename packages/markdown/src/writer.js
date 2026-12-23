// The contract's writer for Markdown. A path is a JSON Pointer over the heading outline: each step a heading's plain text, escaped as RFC 6901 does, a repeated sibling heading's step suffixed `@n`, and a heading whose own text ends in `@` and digits suffixed `@1` even when first, so a step's last `@n` is always its ordinal; the empty path is the preamble. A path addresses a section's own run: its heading line and the blocks after it, up to the next heading of any rank, so no two paths share a byte. The value is the run's blocks (`writeRun`), which the stenographers write over the run's bytes. Only `set`: a structural edit is a new value for a run too (a heading deleted is its run without it, a section deleted its run set to nothing). Bytes are counted here and nowhere else: the rest works in string positions.
import { parseMarkdown } from './parse.js';
import { writeFlow } from './flow.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// The mdast nodes that are the gaps' bytes, not blocks: nothing in the value stands for them (a comment between blocks is the gap's, as it is the file's, the studio's src/markdown/file.js).
const GAPS = new Set(['definition', 'footnoteDefinition', 'yaml']);
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
// A wrapper's lines: raw HTML that only opens an element, or only closes one (`<main class="x">` … `</main>`, BelType's counters reset on such a wrapper). The blocks between are the file's, and the lines are the gap's, as a comment is: never a block of a run, never written.
const wrapperLine = (v) => { const m = /^\s*<(\/?)([A-Za-z][\w:-]*)\b[^>]*?(\/?)>\s*$/.exec(v); return !!m && !m[3] && (m[1] === '/' || !VOID.test(m[2])); };
const gap = (n) => GAPS.has(n.type) || (n.type === 'html' && (/^\s*<!--[\s\S]*?-->\s*$/.test(n.value) || wrapperLine(n.value)));

const plain = (node) => ('value' in node && typeof node.value === 'string' ? node.value : (node.children ?? []).map(plain).join(''));
/** A heading's step: its plain text, whitespace collapsed, escaped as RFC 6901 escapes a step. */
export const step = (text) => text.replace(/\s+/g, ' ').trim().replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * The runs of a Markdown text, by path, in order: the preamble (after any frontmatter) and each top-level heading's run. Nesting follows the ranks as BelType's sectioning reads them: a heading is the child of the nearest earlier heading of a lower rank.
 * @returns {{ runs: Map<string, { from: number, to: number, blocks: object[] }>, siblings: Map<string, number> }} the runs, and how many siblings share each parent and text (for `shifted`)
 */
export function outline(tree, text) {
  const top = tree.children;
  const yaml = top[0]?.type === 'yaml' ? top[0] : null;
  const headings = top.filter((n) => n.type === 'heading');
  const runs = new Map(), siblings = new Map();
  const blocksIn = (from, to) => top.filter((n) => !gap(n) && n.position.start.offset >= from && n.position.start.offset < to);
  const first = headings[0]?.position.start.offset ?? text.length;
  const preamble = yaml ? yaml.position.end.offset : 0;
  runs.set('', { from: preamble, to: first, blocks: blocksIn(preamble, first) });
  const stack = [];
  headings.forEach((h, i) => {
    while (stack.length && stack.at(-1).depth >= h.depth) stack.pop();
    const parent = stack.map((s) => `/${s.step}`).join('');
    const name = step(plain(h));
    const key = `${parent}\0${name}`;
    const n = (siblings.get(key) ?? 0) + 1;
    siblings.set(key, n);
    const own = n > 1 || /@\d+$/.test(name) ? `${name}@${n}` : name;
    stack.push({ depth: h.depth, step: own });
    const from = h.position.start.offset, to = headings[i + 1]?.position.start.offset ?? text.length;
    runs.set(`${parent}/${own}`, { from, to, blocks: blocksIn(from, to), heading: true });
  });
  return { runs, siblings };
}

/**
 * A run's new bytes over its old: the one function the file (the studio's src/markdown/file.js, against its base) and Provenance's writer (against whatever version it opened) both write with, so a preview is the file's working text. Each entry of the value is a block: its HTML, the bytes it had at the base the value was made against (null for a block that had none), whether it is that block unchanged, the bytes it had in the working text before this change (`prior`, null for none), and whether those stand as they are (`keep`: the block did not change since, or they are what the Markdown pane typed). A block finds its old block by its base bytes, in order; one whose bytes are not in this version of the run (the disk changed it) takes the next unpaired old block of its kind; a block with no bytes is new. A block that keeps its prior bytes is written as them; a changed one is written by its stenographer over its prior bytes, or over its old block's.
 * @param {string} text the file's text
 * @param {{ from: number, to: number, blocks: object[], heading?: boolean }} run the run in it, from `outline` (`heading`: a section's run, not the preamble)
 * @param {[string, string | null, boolean, (string | null)?, boolean?][]} value
 * @param {{ defs?: string, markdown?: import('./parse.js').Markdown }} file
 * @returns {{ text: string, spans: [number, number][] }} the run's bytes, and each value block's span in them
 */
export function writeRun(text, run, value, file) {
  // A run without blocks is written with none: its comments and its wrapper's lines are nobody's to delete.
  if (!value.length) return { text: run.blocks.length ? '' : text.slice(run.from, run.to), spans: [] };
  const olds = run.blocks.map((b) => [b.position.start.offset, b.position.end.offset]);
  const bytes = olds.map((span) => text.slice(...span));
  const holder = globalThis.document.createElement('template');
  const used = new Set();
  let next = 0;
  const blocks = value.map(([html, was, same, prior = null, keep = false]) => {
    holder.innerHTML = html;
    const el = holder.content.firstElementChild;
    let j = -1;
    if (was != null) {
      j = bytes.findIndex((b, k) => k >= next && !used.has(k) && b === was);
      if (j < 0) j = bytes.findIndex((b, k) => !used.has(k) && b === was);
      if (j < 0) for (let k = next; k < olds.length; k++) if (!used.has(k) && sameKind(el, run.blocks[k])) { j = k; break; }
    }
    if (j >= 0) { used.add(j); next = j + 1; }
    return { el, j, same: j >= 0 && same && bytes[j] === was, bytes: keep && prior != null ? prior : null, over: prior };
  });
  const out = writeFlow(blocks, { text, spans: olds, from: run.from, to: run.to }, file);
  // A section's run that lost its heading and now begins with a list puts that list next to whatever ends the run before, which this run cannot see: the run before may be staged too, and Provenance writes the two independently. So it always opens with an empty comment, which keeps two lists apart as the flow does; at worst a comment where none was needed, never two lists read as one.
  if (run.heading && /^[uo]l$/.test(blocks[0].el.localName)) {
    const sep = '<!-- -->\n\n';
    return { text: sep + out.text, spans: out.spans.map(([a, b]) => [a + sep.length, b + sep.length]) };
  }
  return out;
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
const wellFormed = (value) => Array.isArray(value) && value.every((b) => Array.isArray(b) && typeof b[0] === 'string' && (b[1] === null || typeof b[1] === 'string') && typeof b[2] === 'boolean' && (b[3] == null || typeof b[3] === 'string') && (b[4] == null || typeof b[4] === 'boolean'));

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
      const defs = definitions(tree);
      const byte = (i) => mark + encoder.encode(text.slice(0, i)).length;
      const opened = {
        siblings,
        locate(path) {
          if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
          const run = runs.get(path);
          return run ? { ok: true, start: byte(run.from), end: byte(run.to) } : refuse('edit-target-absent', `no section at ${JSON.stringify(path)}`);
        },
        write(path, value) {
          if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
          if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
          const run = runs.get(path);
          if (!run) return refuse('edit-target-absent', `no section at ${JSON.stringify(path)}`);
          if (!wellFormed(value)) return refuse('edit-unrepresentable', 'the value of a section is its blocks, each [html, its bytes at the base or null, unchanged, its prior bytes or null, whether they stand]');
          // Every stenographer parses its piece with the definitions behind it, so only those whose label occurs in the blocks go along; a label the edit itself made is seen in what it wrote, which is then written again.
          let pool = [...run.blocks.map((b) => text.slice(b.position.start.offset, b.position.end.offset)), value].join('\n');
          const near = () => { const here = fold(pool); return defs.filter(([label]) => here.includes(label)).map(([, line]) => line).join('\n\n'); };
          let out, behind = near();
          for (let last; last !== behind; behind = near()) {
            const written = writeRun(text, run, value, { defs: last = behind, markdown });
            out = written.text;
            pool += written.spans.map((s) => out.slice(...s)).join('\n');
          }
          if (!out.isWellFormed()) return refuse('edit-unrepresentable', 'the value holds a lone surrogate, which UTF-8 does not write');
          return { ok: true, edit: { start: byte(run.from), end: byte(run.to), bytes: encoder.encode(out) } };
        },
        // A list along the path changed length when a step with an ordinal names siblings whose count changed.
        shifted(path, newer) {
          let parent = '';
          for (const s of path.split('/').slice(1)) {
            const name = s.replace(/@\d+$/, '');
            const key = `${parent}\0${name}`;
            if (s !== name && siblings.get(key) !== newer.siblings?.get(key)) return true;
            parent += `/${s}`;
          }
          return false;
        }
      };
      return { ok: true, document: opened };
    }
  };
}
