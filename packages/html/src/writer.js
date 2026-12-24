// The HTML stenographer, at the grain of blocks: a path names a container, its value is the container's blocks, and a block not edited keeps its bytes. What a container, a block and a gap are is in the README. The parser repairs a page as it reads, so its tree is not the file: `runOf` lists only what lies in the file as the tree says, and `write` reads the whole page back.
import { defaultTreeAdapter, parse, parseFragment, serialize, serializeOuter } from 'parse5';

const encoder = new TextEncoder();
// A byte order mark stays in the text, where it counts its own three bytes.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// The elements that are a gap's bytes, not blocks: they draw nothing a reader edits.
const GAPS = new Set(['script', 'style', 'template']);
const isBlock = (n) => n.tagName && !GAPS.has(n.tagName);
const ink = (n) => n.nodeName === '#text' && /\S/.test(n.value);
// The elements whose content is running text (HTML's phrasing content, and the blocks that hold only it): nothing in them is a container, whatever its children.
const TEXT = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'button', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'img', 'input', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr', 'svg', 'math', 'picture', 'select', 'textarea', 'output', 'meter', 'progress']);
const inText = (el) => TEXT.has(el.tagName) || el.childNodes.some(ink);
const attribute = (el, name) => el.attrs.find((a) => a.name === name)?.value ?? '';
// HTML's data block: a script whose type is not a script's, here one that ends in `json`.
const isData = (el) => el.tagName === 'script' && /json$/i.test(attribute(el, 'type'));
// How deep a page may nest. parse5 writes a tree by recursion, which overflows the stack some thousands deep; Chromium stops nesting at 512.
const DEEPEST = 1000;

// A text without the white space that ends it: HTML's five characters. A no-break space is not one, and is no indent.
const trimmed = (s) => { let i = s.length; while (i > 0 && ' \t\n\r\f'.includes(s[i - 1])) i--; return s.slice(0, i); };

/** A container's step: its id, escaped as RFC 6901 escapes a step. */
export const step = (id) => id.replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * The containers and data blocks of an HTML text, by path, in document order; a data block's `tag` is `script` and its blocks are none. A page nested past `DEEPEST` has none.
 * ponytail: a container whose end tag is implied (an `<li id>` closed by the next) is a block of its parent, and an id repeated under one parent names its first; widen when a document needs them.
 * @returns {Map<string, { from: number, to: number, tag: string, blocks: { from: number, to: number, node: object }[], node: object }>} each run's span in the text and its blocks' spans
 */
export function outline(text) {
  const runs = new Map();
  let end = 0; // where the last container listed ends
  const visit = (node, path) => {
    for (const el of node.childNodes) {
      if (!el.tagName) continue;
      const id = attribute(el, 'id'), run = id ? runOf(el, end) : null;
      const own = run ? `${path}/${step(id)}` : path;
      if (run && !runs.has(own)) runs.set(own, run);
      if (!GAPS.has(el.tagName) && !inText(el)) visit(el, own);
      if (run) end = run.to;
    }
  };
  // The mark is read as a space: parse5 takes it for text, which would begin the body.
  const page = parse(text.replace(/^\uFEFF/, ' '), { sourceCodeLocationInfo: true });
  let depth = 0;
  for (let level = [page]; level.length; level = level.flatMap((n) => (n.content ?? n).childNodes ?? [])) if (++depth > DEEPEST) return runs;
  const body = page.childNodes.find((n) => n.tagName === 'html')?.childNodes.find((n) => n.tagName === 'body');
  const run = body && runOf(body);
  if (run) runs.set('', run);
  if (body) visit(body, '');
  return runs;
}

// An element's run, or null where it is neither a container nor a data block. A container's blocks lie in order inside it. They do not where the parser made one (an implied <tbody> is nowhere in the text) or moved one (out of a table, or in from after </body>). A last block left open ends with its container, though the parser may close it later. An element that starts before `end`, where the container listed before it ends, holds one that was moved out of it, and a write to either would span the other.
const runOf = (el, end = 0) => {
  const { startTag, endTag } = el.sourceCodeLocation ?? {};
  if (!startTag || !endTag || startTag.endOffset < end || (GAPS.has(el.tagName) ? !isData(el) : inText(el))) return null;
  const from = startTag.endOffset, to = endTag.startOffset;
  const blocks = el.childNodes.filter(isBlock).map((node) => ({ from: node.sourceCodeLocation?.startOffset, to: Math.min(node.sourceCodeLocation?.endOffset, to), node }));
  return blocks.every((b, k) => b.from >= (blocks[k - 1]?.to ?? from) && b.to >= b.from) ? { from, to, tag: el.tagName, blocks, node: el } : null;
};

/** What a block means: its HTML as the parser reads it in its container, so two spellings of one element compare equal. */
export const means = (node) => serializeOuter(node);
/** The blocks an HTML string means inside a container of the given tag. */
export const meaningsIn = (tag, html) => parseFragment(defaultTreeAdapter.createElement(tag, 'http://www.w3.org/1999/xhtml', []), html).childNodes.filter(isBlock).map(means);

// What the page means around a run: its HTML with the run's element emptied.
const around = ({ node }) => {
  let page = node;
  while (page.parentNode) page = page.parentNode;
  return serialize(page, { treeAdapter: { ...defaultTreeAdapter, getChildNodes: (n) => (n === node ? [] : n.childNodes) } });
};
// What stands between a run's blocks: its comments, scripts, styles and templates.
const between = ({ node }) => node.childNodes.filter((n) => !isBlock(n) && n.nodeName !== '#text').map(means);

/**
 * A run's new bytes over its old. Each entry of the value is a block: its HTML, the bytes it had at the base (null for a block that had none) and whether it is that block unchanged. It finds its old block by those bytes, the next one ahead that holds them or else one behind; an entry unchanged keeps them, and any other is written as its HTML.
 * The gaps are written once each, in their order, whatever the blocks do: an entry whose old block lies ahead takes the gaps up to it, and one that is new, or whose old block lies behind, takes the run's indent.
 * @param {string} text the file's text
 * @param {{ from: number, to: number, blocks: { from: number, to: number }[] }} run the run in it, from `outline`
 * @param {[string, string | null, boolean][]} value
 * @returns {{ text: string, kept: number[] }} the run's new bytes, and for each value block the old block whose bytes it kept (-1: written as its HTML)
 */
export function writeRun(text, run, value) {
  const olds = run.blocks;
  // Where each old block's bytes stand, those taken left out.
  const places = Map.groupBy(olds.keys(), (k) => text.slice(olds[k].from, olds[k].to));
  // The gap before old block k; the last is the run's tail.
  const gap = (k) => text.slice(k ? olds[k - 1].to : run.from, olds[k]?.from ?? run.to);
  // The indent: the white space before the second block, or before the first where there is one alone. Two blocks side by side show that nothing goes between, which matters to one with no end tag: it would take a line break as its own.
  const lead = gap(olds.length > 1 ? 1 : 0), indent = lead.slice(trimmed(lead).length) || (olds.length > 1 ? '' : '\n');
  const kept = [];
  let written = 0, out = '';
  // The gaps not yet written, up to the one before old block k. White space that ends one gives way to white space that begins the next, so a deleted block leaves no blank line behind.
  const gapsTo = (k) => {
    let held = '', space = '';
    for (; written <= k; written++) {
      const g = gap(written), ink = trimmed(g);
      held += (/^[ \t\n\r\f]/.test(g) ? '' : space) + ink;
      space = g.slice(ink.length);
    }
    return held + space;
  };
  for (const [html, was, same] of value) {
    const at = places.get(was) ?? [];
    const [j = -1] = at.splice(at.findIndex((k) => k >= written), 1); // none ahead: -1, the last of those behind
    out += (j >= written ? gapsTo(j) : indent) + (j >= 0 && same ? was : html);
    kept.push(same ? j : -1);
  }
  return { text: out + gapsTo(olds.length), kept };
}

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its shared code. The spread sees an array's holes, which `every` skips.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const pointer = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  return path === '' || (path.startsWith('/') && !/~(?![01])/.test(path));
};
const refuse = (code, reason) => ({ ok: false, code, reason });
const wellFormed = (value) => Array.isArray(value) && value.every((b) => Array.isArray(b) && b.length === 3 && typeof b[0] === 'string' && (b[1] === null || typeof b[1] === 'string') && typeof b[2] === 'boolean');

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function htmlWriter({ claims = (location) => /\.html?$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let text;
      try { text = decoder.decode(bytes); } catch { return refuse('open-unreadable', 'the file is not UTF-8'); }
      const runs = outline(text);
      const byte = (i) => encoder.encode(text.slice(0, i)).length;
      const splice = (run, out) => ({ ok: true, edit: { start: byte(run.from), end: byte(run.to), bytes: encoder.encode(out) } });
      const find = (path) => {
        if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        return runs.get(path) ?? refuse('edit-target-absent', `no container at ${JSON.stringify(path)}`);
      };
      const opened = {
        locate(path) {
          const run = find(path);
          return run.ok === false ? run : { ok: true, start: byte(run.from), end: byte(run.to) };
        },
        write(path, value) {
          if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
          const run = find(path);
          if (run.ok === false) return run;
          // Before the parser sees it: parse5 throws at some.
          if ([value].flat(2).some((s) => typeof s === 'string' && !s.isWellFormed())) return refuse('edit-unrepresentable', 'the value holds a lone surrogate, which UTF-8 does not write');
          if (run.tag === 'script') {
            if (typeof value !== 'string') return refuse('edit-unrepresentable', 'the value of a data block is its text, a string');
            // Where a script ends depends on its own text alone, so the one tag is read back and not the page.
            const [script] = parseFragment(`<script>${value}</script>`, { sourceCodeLocationInfo: true }).childNodes;
            if (script.sourceCodeLocation.endTag?.startOffset === `<script>${value}`.length) return splice(run, value);
            return refuse('edit-read-back', `the text given for ${JSON.stringify(path)} would end its <script> early or run past its end tag; serialize "</" as "<\\/" and "<!--" as "\\u003c!--"`);
          }
          if (!wellFormed(value)) return refuse('edit-unrepresentable', 'the value of a container is its blocks, each [html, its bytes at the base or null, unchanged]');
          const { text: out, kept } = writeRun(text, run, value);
          const after = outline(text.slice(0, run.from) + out + text.slice(run.to)).get(path);
          // Read back: as many blocks as entries, each meaning in its place what its entry means alone. One that kept its bytes means what they meant: unchanged is the caller's word, and the caller's HTML of it may be a reader's narrower one.
          const wanted = (i) => (kept[i] >= 0 ? means(run.blocks[kept[i]].node) : meaningsIn(run.tag, value[i][0])[0]);
          if (after?.blocks.length !== value.length || after.blocks.some((b, i) => means(b.node) !== wanted(i))) return refuse('edit-read-back', `the blocks given for ${JSON.stringify(path)} do not read back as themselves in a <${run.tag}>`);
          // And nothing else changed: a block may close or leave open what stands outside the run, or swallow what stands between the blocks.
          const still = between(after);
          let k = 0;
          if (after.to !== run.from + out.length || around(after) !== around(run) || !between(run).every((g) => (k = still.indexOf(g, k) + 1))) {
            return refuse('edit-read-back', `the blocks given for ${JSON.stringify(path)} change what stands outside them; where that is meant, write the container above it`);
          }
          return splice(run, out);
        }
      };
      return { ok: true, document: opened };
    }
  };
}
