// The plain parse: BelType's four syntax extensions (frontmatter, math, directives, GFM's parts in the order BelType registers them) and no plugin, because it is the only parse whose positions are exact. What the plugins would add (notations, figures, directives' elements, a reference's target) is found on its tree afterwards, each node keeping its place in the text.
import { fromMarkdown } from 'mdast-util-from-markdown';
import { frontmatter } from 'micromark-extension-frontmatter';
import { frontmatterFromMarkdown } from 'mdast-util-frontmatter';
import { math } from 'micromark-extension-math';
import { mathFromMarkdown } from 'mdast-util-math';
import { directive } from 'micromark-extension-directive';
import { directiveFromMarkdown } from 'mdast-util-directive';
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal';
import { gfmAutolinkLiteralFromMarkdown } from 'mdast-util-gfm-autolink-literal';
import { gfmFootnote } from 'micromark-extension-gfm-footnote';
import { gfmFootnoteFromMarkdown } from 'mdast-util-gfm-footnote';
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough';
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTable } from 'micromark-extension-gfm-table';
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table';
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item';
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item';
import { dialect } from './dialect.js';
import { figures } from './figure.js';
import { directives } from './directive.js';

/**
 * @typedef {{ gfm?: { autolinks?: boolean, tables?: boolean }, mark?: boolean, supersub?: boolean, figure?: boolean, directives?: Record<string, { tag?: string, className?: string, defaultTitle?: string }> }} Markdown
 *   the venue's `markdown:` options, in core's shape and under core's names: GFM's autolink literals and tables, off unless asked for (BelType's manual has both on); `==mark==`, `~sub~` and `^sup^`, and a titled image alone in its paragraph as a figure, on unless switched off; the directives' bindings over core's built-ins (the config's `directives:`, a `render` hook not run)
 */

// Two things the parser leaves to be found on its tree. An underlined heading that follows definitions on the next line is given their place too, so it is made to begin at its text. A reference means its definition's target, which stands elsewhere in the file, so the target is put on the reference (`url` and `title`, as a link has them) and a node read alone means what it means in its file. The first definition of a label counts, but one that stands from `from` on, the file's own, before any the piece holds.
function resolve(tree, from) {
  const defs = new Map(), refs = [];
  (function walk(n, i, beside) {
    if (n.type === 'heading' && beside[i - 1]?.position.end.offset > n.position.start.offset) n.position.start = n.children[0].position.start;
    if (n.type === 'definition') {
      const had = defs.get(n.identifier);
      if (!had || (had.position.start.offset < from && n.position.start.offset >= from)) defs.set(n.identifier, n);
    }
    if (n.type === 'linkReference' || n.type === 'imageReference') refs.push(n);
    n.children?.forEach(walk);
  })(tree);
  for (const r of refs) ({ url: r.url, title: r.title } = defs.get(r.identifier));
}

/**
 * The mdast of a Markdown text, every node positioned in it, with references' targets, BelType's notations (./dialect.js), figures (./figure.js) and directives' elements (./directive.js) found on it.
 * @param {string} text
 * @param {Markdown} [markdown]
 * @param {string} [defs] when the text is a piece of a file, the file's definitions and footnote definitions as source: the piece is read as it is in the file, and they are no part of its tree
 */
export function parseMarkdown(text, markdown = {}, defs = '') {
  const source = defs ? `${text}\n\n${defs}` : text;
  const { autolinks = false, tables = false } = markdown.gfm ?? {};
  const extensions = [frontmatter(), math(), directive()];
  const mdastExtensions = [frontmatterFromMarkdown(), mathFromMarkdown(), directiveFromMarkdown()];
  // The transform that finds the addresses the tokenizer passes over leaves them without a position, so ./dialect.js runs it.
  const { transforms: [findLinks], ...literals } = gfmAutolinkLiteralFromMarkdown();
  if (autolinks) { extensions.push(gfmAutolinkLiteral()); mdastExtensions.push(literals); }
  extensions.push(gfmFootnote(), gfmStrikethrough({ singleTilde: false }));
  mdastExtensions.push(gfmFootnoteFromMarkdown(), gfmStrikethroughFromMarkdown());
  if (tables) { extensions.push(gfmTable()); mdastExtensions.push(gfmTableFromMarkdown()); }
  extensions.push(gfmTaskListItem());
  mdastExtensions.push(gfmTaskListItemFromMarkdown());
  const tree = fromMarkdown(source, { extensions, mdastExtensions });
  resolve(tree, text.length);
  if (defs) tree.children = tree.children.filter((n) => n.position.start.offset < text.length);
  dialect(tree, source, markdown, autolinks && findLinks);
  if (markdown.figure !== false) figures(tree);
  directives(tree, markdown.directives);
  return tree;
}
