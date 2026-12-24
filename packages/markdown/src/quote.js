// The blockquote: each line's `> ` prefix is taken off (a lazy line has none) and the body written as a file's blocks are (./flow.js), then the prefixes go back, line by line while there are as many lines, and where there are not, or that does not read back, every line takes that of the first line of text (an empty one the prefix trimmed). The result is read back and must mean the element, or the quote refuses.
import { sliceOf, readBack, empty } from './write.js';
import { parseMarkdown } from './parse.js';
import { bare } from './html.js';
import { flowOver } from './flow.js';

/**
 * A blockquote's bytes over its old slice, or null, for its parent to write.
 * @param {Element} el the quote as the HTML it means
 * @param {object} md the blockquote's mdast
 * @param {object} ctx the stenographers' context (./write.js)
 * @returns {string | null}
 */
export function quote(el, md, ctx) {
  const kids = [...el.childNodes].filter((n) => n.nodeType !== 3 || /\S/.test(n.data));
  // Blocks and comments (a comment is a block of raw HTML in the quote, written as itself).
  if (!kids.length || kids.some((n) => n.nodeType !== 1 && n.nodeType !== 8)) return null;
  const lines = sliceOf(ctx, md).split('\n');
  const prefixes = lines.map((l) => /^ {0,3}> ?/.exec(l)?.[0] ?? '');
  const body = lines.map((l, i) => l.slice(prefixes[i].length)).join('\n');
  // Behind a line end, so that two rules round a line are not read as frontmatter.
  const out = flowOver(kids, parseMarkdown(`\n${body}`, ctx.markdown, ctx.defs).children, { text: body, base: 1 }, ctx);
  const outLines = out.split('\n');
  // An empty line never takes a lazy line's empty prefix, since without its `>` it would end the quote, nor a line of text an empty one's.
  const was = body.split('\n'), first = prefixes.find((p, i) => p && !empty(was[i])) ?? prefixes[0];
  const put = (own) => outLines.map((l, i) => (own && empty(l) === empty(was[i]) ? prefixes[i] : empty(l) ? first.trimEnd() : first) + l).join('\n');
  return [outLines.length === lines.length, false].map(put).find((result) => {
    const { md: back, dom } = readBack(result, ctx);
    return back?.type === 'blockquote' && !!dom && bare(dom).isEqualNode(bare(el));
  }) ?? null;
}
