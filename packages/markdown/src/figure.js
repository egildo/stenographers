// The figure, by the rule of BelType's package `core`: a paragraph whose only meaningful child is an image with a title is a `figure` holding the image, its title taken off, and a `figcaption` of the title, a trailing `{#id}` the figure's id and no part of the caption. `figures` marks the paragraph for mdast-util-to-hast and leaves its children where they are, so the figure's stenographer writes over the paragraph's own bytes: the alternative text, the source, the caption and the id each rewritten alone.
import { toHast } from 'mdast-util-to-hast';
import { checked, span, start, end, sliceOf } from './write.js';
import { domOf } from './html.js';

const LABEL = /\s*\{#([^}]+)\}\s*$/;
// Tight or loose, as mdast-util-to-hast decides it: a list is loose when it or any item is spread, an item whose `spread` is unknown when it holds more than one child.
export const looseList = (list) => list.spread || list.children.some((i) => (i.spread == null ? i.children.length > 1 : i.spread));

/**
 * Marks each figure of a tree of the plain parse, in place, for mdast-util-to-hast (`data.hName`, `data.hProperties`, `data.hChildren` on the paragraph), leaving its children and their positions as they are.
 * @param {object} tree the plain parse's mdast
 */
export function figures(tree) {
  // A tight list's items hold their paragraphs unwrapped, so core, which promotes a `p`, finds none there.
  (function walk(node, tight) {
    if (node.type === 'paragraph' && !tight) {
      const kids = node.children.filter((c) => !(c.type === 'text' && !c.value.trim()));
      const img = kids.length === 1 && /^image/.test(kids[0].type) ? kids[0] : null;
      if (img?.title) {
        const m = LABEL.exec(img.title);
        const caption = m ? img.title.slice(0, m.index).trim() : img.title;
        node.data = {
          ...node.data,
          hName: 'figure',
          hProperties: m ? { id: m[1] } : {},
          hChildren: [toHast({ ...img, type: 'image', title: null }), { type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: caption }] }]
        };
      }
    }
    const items = node.type === 'list' && !looseList(node);
    node.children?.forEach((c) => walk(c, items ? 'item' : tight === 'item' && node.type === 'listItem'));
  })(tree, false);
}

// Backslash and the characters that would close the title, as Markdown escapes them.
const escTitle = (s, open) => s.replace(/\\/g, '\\\\').replace(open === '(' ? /[()]/g : new RegExp(open, 'g'), '\\$&').replace(/&(?=#?\w+;)/g, '\\&');
export const escAlt = (s) => s.replace(/[\\[\]]/g, '\\$&');
// A source as the HTML has it (already percent-encoded but for whitespace).
const dest = (s) => s.replace(/\s/g, encodeURIComponent).replace(/[()\\]/g, '\\$&');

/**
 * A figure's bytes over the paragraph it was read from, or null, for its parent to write.
 * @param {Element} el the figure as the HTML it means
 * @param {object} md the paragraph's mdast
 * @param {object} ctx the stenographers' context (./write.js)
 * @returns {string | null}
 */
export function figure(el, md, ctx) {
  const img = md.children.find((c) => /^image/.test(c.type));
  const old = domOf(md)[0];
  if (!img || old?.localName !== 'figure') return null;
  // Exactly an img and a figcaption of plain text (spaces between allowed), the figure carrying nothing but an id.
  const kids = [...el.childNodes].filter((n) => n.nodeType !== 3 || n.data.trim());
  const [pic, cap] = kids;
  if (kids.length !== 2 || pic.localName !== 'img' || cap.localName !== 'figcaption' || [...cap.childNodes].some((n) => n.nodeType !== 3)) return null;
  if ([...el.attributes].some((a) => a.name !== 'id') || cap.attributes.length || [...pic.attributes].some((a) => a.name !== 'src' && a.name !== 'alt')) return null;
  // Untrimmed, as the caption is read: a title with no `{#id}` keeps its edge spaces in the figcaption.
  const caption = cap.textContent;
  if (!caption.trim() || /\n\s*\n/.test(caption)) return null;
  const raw = sliceOf(ctx, img);
  // The image's parts in its bytes: the alt up to the `]` that closes it, then `(destination title)` or a reference's label.
  if (raw.slice(0, 2) !== '![') return null;
  let i = 2, depth = 0;
  for (; i < raw.length; i++) {
    if (raw[i] === '\\') i++;
    else if (raw[i] === '[') depth++;
    else if (raw[i] === ']' && !depth--) break;
  }
  const [oldPic, oldCap] = old.children;
  const alt = pic.getAttribute('alt') ?? '';
  const altBytes = alt === (oldPic.getAttribute('alt') ?? '') ? raw.slice(2, i) : escAlt(alt);
  const src = pic.getAttribute('src') ?? '';
  const id = el.getAttribute('id') ?? '';
  let rest = raw.slice(i);
  if (src !== oldPic.getAttribute('src') || caption !== oldCap.textContent || id !== (old.getAttribute('id') ?? '')) {
    const m = /^\]\((\s*(?:<[^>\n]*>|\S*))(\s+(["'(]))([\s\S]*)([")'])(\s*)\)$/.exec(rest);
    // A reference's source and title are its definition's, not the paragraph's to change.
    if (!m) return null;
    const [, to, gap, open, title, close, tail] = m;
    // The title's bytes: the caption's (kept when unchanged), then the label's, its spacing kept and only the id inside the braces rewritten.
    const rawLabel = /\s*\{#[^}]*\}\s*$/.exec(title);
    const keptCaption = rawLabel ? title.slice(0, rawLabel.index) : title;
    const suffix = !id ? '' : rawLabel ? rawLabel[0].replace(/\{#[^}]*\}/, () => `{#${id}}`) : ` {#${id}}`;
    rest = `](${src === oldPic.getAttribute('src') ? to : dest(src)}${gap}${caption === oldCap.textContent ? keptCaption : escTitle(caption, open)}${suffix}${close}${tail})`;
  }
  return checked(el, ctx, (c) => `${span(c, start(md), start(img))}![${altBytes}${rest}${span(c, end(img), end(md))}`);
}
