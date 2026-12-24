// The HTML stenographer against the contract (@stenographers/stenography): its host reads each container's blocks by
// what they mean, each data block as its text, and the comments between the body's blocks as what no path reads. Its
// edits add a sentence to a container's first paragraph, insert a paragraph before its first block where it holds
// paragraphs, delete its last block, turn its blocks round, and add a line to a data block.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { htmlWriter, means, outline } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decode = (b) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);

// Pages as people write them and parsers mend them.
const PAGES = [
  // End tags left out, in a list and at the end of the body.
  '<!doctype html><title>Terse</title><body><!-- a --><p>One<p>Two è<ul id="u"><li>a<li>b</ul><!-- b --><script type="application/ld+json" id="d">{"a": 1}</script><p>Three<p>Four</body></html>',
  // A table with no <tbody> written; one holding what a table cannot, which the parser puts before it.
  '<body>\n<table id="made"><tr><td>1</td></tr></table>\n<!-- c -->\n<div id="note">\n<p>x</p>\n<!-- d -->\n<p>y</p>\n</div>\n<!-- c -->\n</body>',
  '<body><table id="t"><tbody><tr><td>1</td></tr></tbody><div id="x"><p>2</p></div></table><section id="s"><p>3</p></section></body>',
  // The body closed early, and a paragraph left out of it.
  '<body><section id="a"><p>1</p><p>2</p></section></body><section id="b"><p>3</p></section>'
];

function containers(bytes) {
  let text;
  try { text = decode(bytes); } catch { return undefined; }
  const runs = outline(text);
  const at = (p) => {
    const run = runs.get(p);
    return run && (run.tag === 'script' ? text.slice(run.from, run.to) : run.blocks.map((b) => [means(b.node), text.slice(b.from, b.to), true]));
  };
  return { paths: [...runs.keys()], at };
}

run({
  writer: htmlWriter(),
  features: [],
  corpus: [...fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort().map((f) => fs.readFileSync(path.join(dir, f))), ...PAGES.map((p) => new TextEncoder().encode(p))],
  read: containers,
  // A container is equal to another when its blocks mean the same HTML, whatever bytes they carry; a data block when its text is the same.
  equal: (a, b) => (typeof a === 'string' ? a === b : Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x[0] === b[i][0])),
  // A comment inside a block is the block's, and its container reads it.
  rest(bytes) {
    const text = decode(bytes), blocks = [...outline(text).values()].flatMap((run) => run.blocks);
    return [...text.matchAll(/<!--.*?-->/gs)].filter((m) => !blocks.some((b) => b.from <= m.index && m.index < b.to)).map(([comment]) => comment);
  },
  unreadable: new Uint8Array([0x3c, 0x70, 0x3e, 0xff, 0xfe]),
  edits(bytes) {
    const c = containers(bytes);
    return c.paths.flatMap((p) => {
      const value = c.at(p);
      if (typeof value === 'string') return [{ path: p, value: `${value.trimEnd()}\n\n` }];
      const i = value.findIndex(([h]) => h.startsWith('<p'));
      // A paragraph goes where paragraphs are: in a table it would be foster-parented out, and the write rightly refused.
      const added = i < 0 ? [] : [{ path: p, value: value.map((b, j) => (j === i ? [b[0].replace(/<\/p>$/, ' Added.</p>'), b[1], false] : b)) }, { path: p, value: [['<p>Inserted.</p>', null, false], ...value] }];
      return [...added, { path: p, value: value.slice(0, -1) }, { path: p, value: value.toReversed() }];
    });
  }
}, 'html');
