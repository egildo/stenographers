// The table: a GFM table over its old bytes. The header row and the divider row are kept, as is the column count and every alignment (a change of either refuses). Each body row is written over the old one it stands for (./flow.js's `partners`): a cell that did not change keeps its bytes, one that did is written in its old width, the author's padding kept where the new content fits, with one space each side where it does not and the row left ragged. A new row copies the pipes and the padding of the row beside it; a deleted row goes with its line. A cell holding a block or a line break refuses. The result is read back as a whole and must mean the element, whitespace between the table's elements aside.
import { isBlock, span, start, end, sliceOf, inline, fresh, readBack } from './write.js';
import { domOf, bare } from './html.js';
import { partners } from './flow.js';

const rowsOf = (table) => [...table.querySelectorAll('tr')];
const cellsOf = (tr) => [...tr.children];

// A row's cells as the bytes hold them: mdast gives a cell its leading pipe and, for the last, its trailing one, so a cell is `lead`, `seg` (the padding and the content) and, last, `trail`.
function cutRow(row, ctx) {
  return row.children.map((cell, i) => {
    const raw = sliceOf(ctx, cell);
    const lead = raw.startsWith('|') ? '|' : '';
    const last = i === row.children.length - 1;
    const trail = last && raw.length > lead.length && /(^|[^\\])(\\\\)*\|$/.test(raw) ? '|' : '';
    return { lead, seg: raw.slice(lead.length, raw.length - trail.length), trail };
  });
}

// `content` in a cell of `old`'s width (`open`: the last cell of a row with no closing pipe): the old leading padding and a trailing space where it had one, filled up to the old width; if it does not fit, one space each side.
function fit(old, content, open) {
  const blank = !old.trim();
  const lead = blank ? Math.min(1, old.length >> 1) : /^ */.exec(old)[0].length;
  const trail = blank ? lead : /\s$/.test(old) ? 1 : 0;
  // A last cell with no closing pipe has no width to fill.
  if (open) return ' '.repeat(lead) + content;
  return lead + content.length + trail <= old.length ? ' '.repeat(lead) + content.padEnd(old.length - lead) : ` ${content} `;
}

// A cell's content as Markdown, `|` escaped (typed or not, one that is not already is a cell's end); null when it holds what a cell cannot.
function cellBytes(td, old, ctx) {
  if ([...td.querySelectorAll('*')].some((e) => isBlock(e) || e.localName === 'br')) return null;
  const nodes = [...td.childNodes];
  const out = old?.children.length ? inline(nodes, old.children, ctx) : nodes.map((c) => fresh(c, ctx)).join('');
  return /\n/.test(out) ? null : out.replace(/(\\*)\|/g, (m, b) => (b.length % 2 ? m : `${b}\\|`));
}

/**
 * A table's bytes over its old slice, or null, for its parent to write.
 * @param {Element} el the table as the HTML it means
 * @param {object} md the table's mdast
 * @param {object} ctx the stenographers' context (./write.js)
 * @returns {string | null}
 */
export function table(el, md, ctx) {
  const now = bare(el);
  const was = bare(domOf(md).find((n) => n.nodeType === 1));
  const rows = rowsOf(now), oldRows = rowsOf(was);
  const old = md.children;
  const cols = md.align.length;
  // The header is the first row, alone in a thead; every cell is as wide as the columns and aligned as the divider says.
  if (now.querySelectorAll('thead tr').length !== 1 || rows[0].parentNode.localName !== 'thead' || rows.slice(1).some((tr) => tr.parentNode.localName === 'thead')) return null;
  if (cellsOf(rows[0]).length !== cols) return null;
  for (const tr of rows) {
    for (const [i, c] of cellsOf(tr).entries()) if (i >= cols || (c.getAttribute('align') ?? null) !== (md.align[i] ?? null)) return null;
  }
  // Each new row with the old one it stands for, or null; the header's is the header.
  const body = partners(rows.slice(1), oldRows.slice(1).map((r) => (ctx.force ? null : r)));
  const pairs = rows.map((tr, i) => [tr, i ? old[body[i - 1].j + 1 || -1] ?? null : old[0], i > 0 && body[i - 1].same]);
  const divider = old.length > 1 ? span(ctx, end(old[0]), start(old[1])) : `${span(ctx, end(old[0]), end(md))}\n`;
  const gaps = old.slice(2).map((k, i) => span(ctx, end(old[i + 1]), start(k)));
  const defaultGap = `\n${/\n( *)/.exec(divider)?.[1] ?? ''}`;
  const written = [];
  for (const [i, [tr, k, same]] of pairs.entries()) {
    const cells = cellsOf(tr);
    let bytes;
    if (same) bytes = sliceOf(ctx, k);
    else if (k) {
      // A row longer than the columns has cells to-hast leaves out; they keep their bytes.
      const oldCells = cellsOf(oldRows[old.indexOf(k)]);
      if (cells.length !== oldCells.length) return null;
      const cut = cutRow(k, ctx);
      bytes = '';
      for (const [j, { lead, seg, trail }] of cut.entries()) {
        const c = cells[j];
        let s = seg;
        if (c && (ctx.force || !c.isEqualNode(oldCells[j]))) {
          const content = cellBytes(c, k.children[j], ctx);
          if (content == null) return null;
          s = fit(seg, content, j === cut.length - 1 && !trail);
        }
        bytes += lead + s + trail;
      }
    } else {
      // A row with no old bytes copies the one above it (the one below when it is the first body row) down to the pipes and the padding.
      const near = pairs.slice(0, i).reverse().find(([, o]) => o && o !== old[0]) ?? pairs.slice(i + 1).find(([, o]) => o);
      let cut = near && near[1].children.length === cells.length ? cutRow(near[1], ctx) : null;
      cut ??= cutRow(old[0], ctx);
      if (cells.length !== cols) return null;
      bytes = '';
      for (const [j, c] of cells.entries()) {
        const content = cellBytes(c, null, ctx);
        if (content == null) return null;
        bytes += cut[j].lead + fit(cut[j].seg, content, j === cut.length - 1 && !cut[j].trail) + cut[j].trail;
      }
    }
    written.push([bytes, k]);
  }
  let out = span(ctx, start(md), start(old[0])) + written[0][0];
  if (written.length === 1) out += divider.trimEnd();
  else {
    out += divider;
    for (const [i, [bytes, k]] of written.entries()) {
      if (!i) continue;
      out += bytes + (i < written.length - 1 ? (k && gaps[old.indexOf(k) - 1]) || gaps.at(-1) || defaultGap : '');
    }
  }
  if (old.length > 1) out += span(ctx, end(old.at(-1)), end(md));
  // Read back as a whole.
  const { md: back, dom: read } = readBack(out, ctx);
  const dom = back?.type === 'table' && end(back) === out.length && read;
  return dom && bare(dom).isEqualNode(now) ? out : null;
}
