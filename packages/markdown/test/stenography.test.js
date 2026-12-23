// The Markdown stenographer against the contract (@stenographers/stenography). Its host reads each section by the HTML its blocks mean, and its edits add a sentence to a section's first paragraph and rename each heading, which moves its section to the path the new text names. In the small documents they also delete, turn round, insert and empty a section's blocks.
import './dom.js';
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { parent } from '@stenographers/stenography';
import { parseMarkdown } from '../src/parse.js';
import { domOf } from '../src/html.js';
import { markdownWriter, outline, step } from '../src/writer.js';

const markdown = { gfm: { autolinks: true, tables: true } };
const plain = (node) => ('value' in node && typeof node.value === 'string' ? node.value : (node.children ?? []).map(plain).join(''));
const html = (block) => domOf(block).find((n) => n.nodeType === 1)?.outerHTML ?? '';
const start = (n) => n.position.start.offset;

// BelType's manual, each file cut at its headings of the first and second rank, since every law reads a whole document for every edit in it; one file stays whole.
const dir = path.resolve(import.meta.dirname, '../fixtures');
const manual = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().flatMap((f) => {
  const text = fs.readFileSync(path.join(dir, f), 'utf8');
  if (f === 'style.md') return [text];
  const cuts = parseMarkdown(text, markdown).children.filter((n) => n.type === 'heading' && n.depth < 3).map(start).filter((at) => at > 0);
  return [0, ...cuts].map((at, i) => text.slice(at, cuts[i]));
});
// What the manual lacks.
const small = [
  'No line break ends it',
  '# Title\nRight under it.\n## Next\n- a\n- b\n> quoted\n***\nThe end.\n',
  '---\n\nA rule is not frontmatter.\n\n***\n',
  '---\ntitle: T\n---\n\n<!-- one -->\n\nText.\n\n<!-- one -->\n\n# H\n\n<!-- two -->\n',
  '<main class="a">\n\n# In a *wrapper*\n\nPress <kbd>Ctrl</kbd>, <span class="b">*now*</span>.\n\n<p align="center">Raw <b>HTML</b>.</p>\n\n</main>\n',
  '# Caf&eacute; &amp; co/op ~ \\*\n\n&lt;b&gt; &copy;&nbsp;2026, A&#x26;B and \\_so on\\_ &amp;amp; "www.x.org/&amp;c" ==a&amp;b==\n',
  '# N\n\nOne.\n\n## A\n\nTwo.\n\n## A\n\nThree.\n\n## A@2\n\nFour.\n\n# N\n\nFive.\n\n## A\n\nSix.\n',
  'See [one], [the other][TWO ] and [^n].\n\n> Quoted [one][].\n>\n> [one]: /one "First"\n\n- An item.\n\n  [two]: </two\\>&amp;>\n\n# H\n\n![A picture][one]\n\nIt is [one].\n\n[^n]: A note, [one][two].\n',
  '# H\n\nThe [first][a] counts.\n\n[a]: /first\n[a]: /second\n\n[A]: /third\n',
  // Nothing but line ends between the blocks.
  '---\na: 1\n---\nOne\n***\n- a\n- b\n<!-- c -->\nTwo\n# H\n> q\n***\n```\nx\n```\n[r]: /u\nThree [r]\n## S\n1. a\n2. b\n- c\n* d\n+ e\n## T\n[s]: /v\nU\n===\n    code\n- f\n',
  // Blocks that need what stands between them.
  '- a\n\n<!-- -->\n\n- b\n\n<!-- -->\n\n    code\n\n<!-- d -->\n\n    more\n\n# H\n\n    code\n\n:::note\nin\n:::\n<div>raw</div>\n\nlast\n'
];

function sections(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return undefined; }
  const tree = parseMarkdown(text, markdown), { runs } = outline(tree, text);
  const slice = (n) => text.slice(start(n), n.position.end.offset);
  return { text, tree, runs, slice, paths: [...runs.keys()], at: (p) => runs.get(p)?.blocks.map((b) => [html(b), slice(b), true]) };
}

run({
  writer: markdownWriter({ markdown }),
  features: ['shifted'],
  corpus: [...small, ...manual].map((text) => new TextEncoder().encode(text)),
  read: sections,
  // A section is equal to another when its blocks mean the same HTML, whatever bytes they carry.
  equal: (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x[0] === b[i][0]),
  // What stands between blocks (comments, frontmatter, a wrapper's lines), and the definitions, wherever they stand; not an empty comment, which only keeps two blocks apart and is the writer's to put where two need it.
  rest(bytes) {
    const { tree, runs, slice } = sections(bytes);
    const blocks = new Set([...runs.values()].flatMap((r) => r.blocks)), out = [];
    (function walk(n) {
      if (/efinition$/.test(n.type) || (tree.children.includes(n) && !blocks.has(n) && slice(n) !== '<!-- -->')) out.push(slice(n));
      n.children?.forEach(walk);
    })(tree);
    return out;
  },
  edits(bytes) {
    const s = sections(bytes), terse = bytes.length < 400;
    return s.paths.flatMap((p) => {
      const value = s.at(p), blocks = value.slice(s.runs.get(p).heading ? 1 : 0), head = value.slice(0, value.length - blocks.length);
      const defines = ([, slice]) => /\]:/.test(slice);
      const structural = !terse ? [] : [
        [...head, ['<p>New</p>', null, false], ...blocks, ['<ul>\n<li>new</li>\n</ul>', null, false]],
        ...(blocks.length > 1 ? [[...head, ...blocks.toReversed()]] : []),
        // A block that holds a definition would take it along.
        ...(blocks.some(defines) ? [] : [head]),
        ...blocks.flatMap((b) => (defines(b) ? [] : [value.filter((x) => x !== b)]))
      ].map((v) => ({ path: p, value: v }));
      const i = value.findIndex(([h]) => h.startsWith('<p>'));
      const added = i < 0 ? structural : [...structural, { path: p, value: value.map((b, j) => (j === i ? [b[0].replace(/<\/p>$/, ' Added.</p>'), b[1], false] : b)) }];
      // Of headings that share a parent and a text only the last is renamed: the paths of those after it count from it.
      const [, name, n = 1] = /^(.*?)(?:@(\d+))?$/s.exec(p);
      if (!s.runs.get(p).heading || s.runs.has(`${name}@${+n + 1}`)) return added;
      // " Renamed" is no sibling's text and ends in no ordinal, so the new step takes no `@n`.
      const text = s.runs.get(p).blocks[0].children.map(plain).join('');
      const renamed = [value[0][0].replace(/<\/(h[1-6])>$/, ' Renamed</$1>'), value[0][1], false];
      return [...added, { path: p, value: [renamed, ...value.slice(1)], at: `${parent(p)}/${step(`${text} Renamed`)}` }];
    });
  }
}, 'markdown');
