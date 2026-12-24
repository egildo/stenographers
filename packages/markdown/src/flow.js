// A flow of blocks written over its old bytes: a section of a file, a quote's body, a directive's, a list item's. The caller says which old block each new one stands for (`partners` finds it by meaning); this writes them and what stands between them. What an old gap holds of its own (a definition, a comment) is a part of the sequence like a block: it goes with the block it stood before, or with the next one that stays, so it is written once wherever the blocks went; what stands before the first block or after the last stays there.
import { writeNode, stocked, raw, shift, start, end } from './write.js';
import { bare, domOf } from './html.js';

/**
 * Which old sibling each new one stands for: the common head and tail, the longest common subsequence of the middle, one that says what it said but moved, then the rest between two that stayed, in order, where there are as many new as old.
 * @param {Node[]} now the new siblings
 * @param {(Node | null)[]} was the old ones, as the DOM each means; null for one that is to match nothing
 * @returns {{ j: number, same: boolean }[]} the old one's index (-1: none), and whether the two mean the same
 */
export function partners(now, was) {
  const n = now.length, m = was.length, same = (i, j) => !!was[j] && now[i].isEqualNode(was[j]);
  let h = 0, t = 0;
  while (h < n && h < m && same(h, h)) h++;
  while (t < n - h && t < m - h && same(n - 1 - t, m - 1 - t)) t++;
  const out = now.map((_, i) => (i < h ? { j: i, same: true } : i >= n - t ? { j: m - n + i, same: true } : { j: -1, same: false }));
  const key = (x) => x && x.nodeType + (x.outerHTML ?? x.data), news = now.slice(h, n - t).map(key), olds = was.slice(h, m - t).map(key);
  const a = news.length, b = olds.length, free = new Set(olds.keys()), stayed = [];
  const take = (i, j, same) => { out[h + i] = { j: h + j, same }; free.delete(j); };
  // ponytail: the table is quadratic, so past a million comparisons what stayed is found as what moved is; Myers' algorithm would cost the size of the difference.
  if (a * b <= 1e6) {
    const len = Array.from({ length: a + 1 }, () => new Uint32Array(b + 1));
    for (let i = a - 1; i >= 0; i--) for (let j = b - 1; j >= 0; j--) len[i][j] = news[i] === olds[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    for (let i = 0, j = 0; i < a && j < b;) {
      if (news[i] === olds[j]) { stayed.push([i, j]); take(i++, j++, true); } else if (len[i + 1][j] >= len[i][j + 1]) i++; else j++;
    }
  }
  const moved = new Map([...free].reverse().map((j) => [olds[j], j]));
  const alone = (i) => out[h + i].j < 0;
  news.forEach((k, i) => { if (alone(i) && moved.has(k)) { take(i, moved.get(k), true); moved.delete(k); } });
  let from = 0, base = 0;
  for (const [i, j] of [...stayed, [a, b]]) {
    const left = [...free].filter((x) => x >= base && x < j), rest = [...news.keys()].slice(from, i).filter(alone);
    if (left.length === rest.length) rest.forEach((x, k) => take(x, left[k], false));
    from = i + 1; base = j + 1;
  }
  return out;
}

// What a list's items begin with, which another list beside it must not share.
const marker = (p) => (p.el && /^[uo]l$/.test(p.el.localName) ? /^(?:[-*+]|\d+[.)])(?=\s|$)/.exec(p.bytes)?.[0].at(-1) : undefined);
// Two parts that would read as one across any number of blank lines: two lists of one marker, and an indented block after a list, a footnote or another. Before a section stands the end of another, which may change with it, so there either may be.
const clash = (a, b) => (marker(b) ? a.section || marker(a) === marker(b) : /^[ \t]/.test(b.bytes) && (a.section || !!marker(a) || /^[ \t]/.test(a.bytes) || (!a.el && /^\[\^/m.test(a.bytes))));
// What bytes lack to end on a blank line, on either side of which any two blocks can stand.
const blank = (s) => (/(^|\n[ \t\r]*\n)[ \t]*$/.test(s) ? '' : /\n[ \t]*$/.test(s) ? '\n' : '\n\n');

/**
 * @param {{ el: Element, j: number, same: boolean, bytes?: string | null, over?: string | null, firm?: boolean }[]} blocks the new blocks in order: the HTML each means, the index of the old block it stands for (-1: none), whether it is that block unchanged; `bytes`, the block's bytes as they stand (written as they are), and whether they are still a block of the old one's kind (`firm`); `over`, the bytes a changed block is written over (its old block's by default)
 * @param {{ text: string, spans: [number, number][], from?: number, to?: number, column?: number, tight?: boolean, section?: boolean }} old the old text, its blocks' spans in it in order, and the stretch of it they lie in (all of it by default); the column the stretch stands at, `tight` for a tight item's content, whose blocks are a line end apart, `section` for a stretch another's blocks stand before
 * @param {{ defs?: string, markdown?: import('./parse.js').Markdown }} [file] the file's definitions and Markdown options, for the stenographers' re-parse
 * @returns {{ text: string, spans: [number, number][] }} the stretch's new bytes, and each new block's span in them
 */
export function writeFlow(blocks, { text, spans, from = 0, to = text.length, column = 0, tight = false, section = false }, file = {}) {
  const m = spans.length, used = new Set(blocks.map((b) => b.j));
  const columnOf = (i) => { const line = i ? text.lastIndexOf('\n', i - 1) + 1 : 0; return line ? i - line : column + i; };
  const held = (g) => {
    const a = g ? spans[g - 1][1] : from, gap = text.slice(a, g < m ? spans[g][0] : to), bytes = gap.trim(), at = a + gap.indexOf(bytes);
    return bytes ? [{ bytes, at: [at, at + bytes.length], column: columnOf(at), firm: true }] : [];
  };
  // The gap before old block `k`, after those of the blocks just before it that are gone.
  const owned = (k) => { const out = held(k); for (let g = k - 1; g > 0 && !used.has(g); g--) out.unshift(...held(g)); return out; };
  const parts = held(0);
  for (const { el, j, same, bytes: given, over, firm } of blocks) {
    const at = j < 0 ? null : spans[j], was = at ? columnOf(at[0]) : 0;
    const kept = given ?? (same ? text.slice(...at) : at || over != null ? writeNode(el, { text: over ?? text.slice(...at), column: was, defs: file.defs, markdown: file.markdown }, file) : null);
    // A tight item's text is no element of the item: what has no Markdown is its content.
    const bytes = kept ?? stocked(el, file) ?? (tight && el.localName === 'p' ? el.innerHTML : raw(el));
    if (j > 0) parts.push(...owned(j));
    parts.push({ el, at, bytes, column: kept == null ? 0 : was, firm: same || (given == null ? kept != null : firm) });
  }
  if (m) parts.push(...owned(m));
  let out = '', last = { bytes: text.slice(0, from), at: [from, from], firm: true, section };
  const next = [];
  // Two parts that stood side by side keep the white space between them, while each is still what it was or a blank line is in it; any other two get a blank line.
  const between = (p) => {
    const ws = last.at && p.at && last.at[1] <= p.at[0] ? text.slice(last.at[1], p.at[0]) : 'x';
    return !/\S/.test(ws) && ((last.firm && p.firm) || /\n[ \t\r]*\n/.test(ws)) ? ws : null;
  };
  for (const p of parts) {
    // Two that stood side by side and are of the kinds they were read as they did, but for a list whose marker changed.
    let sep = (marker(p) || !last.firm || !p.firm) && clash(last, p) ? null : between(p), bytes = p.bytes;
    if (sep == null) {
      sep = (tight && out ? '\n' : blank(last.bytes)) + (clash(last, p) ? '<!-- -->\n\n' : '');
      sep = sep.replace(/\n(?=[^\n]|$)/g, `\n${' '.repeat(column)}`);
      bytes = shift(bytes, p.column, column);
    }
    out += sep + bytes;
    if ('el' in p) next.push([out.length - bytes.length, out.length]);
    last = p;
  }
  // The stretch ends as it did, on a blank line where something follows, and at the end of the text as the text did.
  const tail = between({ at: [to, to], firm: true }) ?? (to < text.length ? blank(last.bytes) : /(^|\n)$/.test(last.bytes) ? '' : m ? text.slice(text.trimEnd().length) : '\n');
  return { text: out + tail, spans: next };
}

/** A container's blocks written over its old ones, which are positioned in what holds `text` from `base` on. A definition among those draws nothing: it is its gap's. */
export function flowOver(els, nodes, { text, base = 0, ...at }, ctx) {
  const olds = nodes.filter((k) => !/efinition$/.test(k.type));
  const drawn = (k) => { const d = domOf(k).filter((n) => n.nodeType !== 3 || /\S/.test(n.data)); return d.length === 1 ? bare(d[0]) : null; };
  const pairs = partners(els.map(bare), olds.map((k) => (ctx.force ? null : drawn(k))));
  return writeFlow(els.map((el, i) => ({ el, ...pairs[i] })), { text, spans: olds.map((k) => [start(k) - base, end(k) - base]), ...at }, ctx).text;
}
