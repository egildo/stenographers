// The list's stenographers: a list over its old items, an item over its old blocks. Each new item is written over the old one it stands for (./flow.js's `partners`), or over the least item there is, behind the marker of the item above it (the one below when it is first); an old item nothing stands for is gone with its gap. A list that counts by ones goes on counting, as one that repeats a number goes on repeating it, and any other keeps its numbers; each begins with the number the element says. A list turned tight or loose gets a blank line between its items or loses them, and nothing else of the gaps changes.
import { isBlock, sliceOf, span, start, end, writeNode, readBack, shift } from './write.js';
import { domOf, bare } from './html.js';
import { flowOver, partners } from './flow.js';

// Tight or loose, as mdast-util-to-hast decides it: a list is loose when it or any item is spread, an item whose `spread` is unknown when it holds more than one child.
const looseItem = (item) => (item.spread == null ? item.children.length > 1 : item.spread);
const looseList = (list) => list.spread || list.children.some(looseItem);
const boxOf = (li) => (li.classList.contains('task-list-item') ? li.querySelector('input[type="checkbox"]') : null);
// An item's marker as its first line holds it, with the spaces up to its content.
const markerOf = (k, ctx) => { const m = /^(?:[-*+]|\d{1,9}[.)])(?: {1,4})?/.exec(sliceOf(ctx, k))[0]; return /\s$/.test(m) ? m : `${m} `; };

export function list(el, md, ctx) {
  const items = [...el.children].filter((c) => c.localName === 'li');
  const old = md.children;
  if (!items.length) return null;
  const loose = items.some((li) => [...li.children].some((c) => c.localName === 'p'));
  const turned = loose !== looseList(md);
  // The old items as the HTML of the list turned tight or loose as it now is, so an item that did not change is the same element in both.
  const lis = [...domOf({ ...md, spread: loose, children: old.map((k) => ({ ...k, spread: loose })) })[0].children].filter((c) => c.localName === 'li');
  const pairs = partners(items.map(bare), lis.map((li) => (ctx.force ? null : bare(li))));
  const gaps = old.slice(1).map((k, i) => span(ctx, end(old[i]), start(k)));
  const markers = old.map((k) => markerOf(k, ctx)), nums = markers.map((m) => parseInt(m, 10));
  const first = Number(el.getAttribute('start') ?? 1), by = nums.length > 1 ? nums[1] - nums[0] : 1;
  const even = (by === 0 || by === 1) && nums.every((x, i) => x === nums[0] + i * by);
  let out = '', gap = gaps[0] ?? (looseList(md) ? '\n\n' : '\n'), marker = markers[pairs.find((p) => p.j >= 0)?.j ?? 0], number = first;
  for (const [i, li] of items.entries()) {
    const { j, same } = pairs[i], k = old[j], was = k ? k.position.start.column - 1 : 0;
    marker = markers[j] ?? marker;
    if (i) number = even ? number + by : k ? nums[j] : number + 1;
    const over = (text, column) => writeNode(li, { text, column, defs: ctx.defs, markdown: ctx.markdown }, ctx);
    // An item its old one cannot be written over (a task made plain) is written behind the same marker.
    const own = same ? sliceOf(ctx, k) : k && over(sliceOf(ctx, k), was), bytes = own ?? over(`${marker}${boxOf(li) ? '[ ] ' : ''}x`, 0);
    if (bytes == null) return null;
    // An item's other lines stand under its content, which moves with the item and with the width of its number.
    const width = (s) => /^\d*/.exec(s)[0].length, counted = bytes.replace(/^\d+/, (d) => (Number(d) === number ? d : number));
    out += shift(counted, (own == null ? 0 : was) + width(bytes), out.length - out.lastIndexOf('\n') - 1 + width(counted));
    // The last old item has no gap after it; the one before it has the list's last.
    if (k) gap = gaps[j] ?? gaps.at(-1) ?? gap;
    // Tight to loose: a blank line in a gap that has none; loose to tight: the blank lines out.
    if (i + 1 < items.length) out += !turned ? gap : loose ? (/\n[ \t\r]*\n/.test(gap) ? gap : gap.replace('\n', '\n\n')) : gap.replace(/\n[ \t\r]*(?=\n)/g, '');
  }
  // Read back as a whole: a gap inside an item can keep a list loose that was turned tight, and one item cannot be loose at all.
  // ponytail: such a list changes lane; removing the blank lines between an item's own blocks would keep it Markdown.
  const { dom } = readBack(out, ctx);
  return dom && bare(dom).isEqualNode(bare(el)) ? out : null;
}

/** An item's content as blocks: a stretch of inline content (a tight item's text) is one paragraph, a comment beside blocks a block, the whitespace between blocks is the gap's, a task item's checkbox is its marker's. */
function blocksOf(li) {
  // `li` is writeNode's copy, so it is taken apart in place.
  const box = li.classList.contains('task-list-item') && li.querySelector('input[type="checkbox"]');
  if (box) {
    const after = box.nextSibling;
    box.remove();
    if (after?.nodeType === 3 && after.data.startsWith(' ')) after.data = after.data.slice(1);
  }
  const out = [], runs = [];
  let run = null;
  for (const n of [...li.childNodes]) {
    if (isBlock(n) || (n.nodeType === 8 && !run)) { run = null; out.push(n); continue; }
    // Whitespace between blocks is the gap's; whitespace that starts a stretch of text is the text's.
    if (n.nodeType === 3 && !/\S/.test(n.data) && !run && (!n.nextSibling || isBlock(n.nextSibling) || n.nextSibling.nodeType === 8)) continue;
    if (!run) { run = document.createElement('p'); out.push(run); runs.push(run); }
    run.append(n);
  }
  // The line end mdast-util-to-hast puts between a tight item's text and its sublist is the gap's, not the text's.
  for (const r of runs) {
    const last = r.lastChild;
    if (last?.nodeType === 3) last.data = last.data.replace(/\n$/, '');
    if (last?.nodeType === 3 && !last.data) last.remove();
  }
  return out;
}

export function item(el, md, ctx) {
  // A task item stays one: the box is the marker's, and its state is written over the old box's bytes, an `x` or `X` kept while it stays ticked.
  const box = boxOf(el);
  if ((md.checked != null) !== !!box) return null;
  const ticked = box?.hasAttribute('checked');
  const mark = (s) => (box && ticked !== md.checked ? s.replace(/\[[ xX]\]/, ticked ? '[x]' : '[ ]') : s);
  const tight = ![...el.children].some((c) => c.localName === 'p');
  const [first] = md.children, head = span(ctx, start(md), start(first));
  // The content stands where the marker ends, which a task's box is not part of.
  const column = head.replace(/\[[ xX]\]\s*$/, '').length;
  const body = flowOver(blocksOf(el), md.children, { text: span(ctx, start(first), end(md)), base: start(first), column, tight }, ctx);
  return mark(body ? head + body : head.trimEnd());
}
