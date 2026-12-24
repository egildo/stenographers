// Provenance's Markdown writer, by shape: the outline's paths, `locate` in bytes, a run written again from its own value unchanged, and a value that changes one paragraph.
import './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseMarkdown } from '../src/parse.js';
import { domOf } from '../src/html.js';
import { markdownWriter, outline, writeRun } from '../src/writer.js';

const markdown = { gfm: { autolinks: true, tables: true } };
const text = fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures/style.md'), 'utf8');
const encode = (s) => new TextEncoder().encode(s);
const decode = (b) => new TextDecoder().decode(b);
const valueOf = (run) => run.blocks.map((b) => [domOf(b).find((n) => n.nodeType === 1).outerHTML, text.slice(b.position.start.offset, b.position.end.offset), true]);

test('the outline: the preamble, then each heading by its path, nested by rank', () => {
  const { runs } = outline(parseMarkdown(text, markdown), text);
  const paths = [...runs.keys()];
  assert.equal(paths[0], '');
  assert.equal(paths[1], '/The house style');
  assert.ok(paths.includes('/The house style/Voice per kind'));
  // No two runs share a byte, and together they cover the file from the preamble on.
  const spans = [...runs.values()].map((r) => [r.from, r.to]);
  for (let i = 1; i < spans.length; i++) assert.equal(spans[i][0], spans[i - 1][1]);
  assert.equal(spans.at(-1)[1], text.length);
});

test('a step escapes ~ and / as RFC 6901 does, and a repeated sibling heading takes an ordinal', () => {
  const md = '# A/B ~ c@d\n\n## Same\n\none\n\n## Same\n\ntwo\n';
  const paths = [...outline(parseMarkdown(md), md).runs.keys()];
  assert.deepEqual(paths, ['', '/A~1B ~0 c@d', '/A~1B ~0 c@d/Same', '/A~1B ~0 c@d/Same@2']);
});

test('a heading whose text ends in @ and digits always takes its ordinal, so the last @n is never its text', () => {
  const md = '# Note@2\n\na\n\n# Note\n\nb\n\n# Note\n\nc\n';
  const paths = [...outline(parseMarkdown(md), md).runs.keys()];
  assert.deepEqual(paths, ['', '/Note@2@1', '/Note', '/Note@2']);
  const { document } = markdownWriter().open(encode(md));
  assert.equal(decode(encode(md).slice(document.locate('/Note@2').start, document.locate('/Note@2').end)), '# Note\n\nc\n');
  assert.equal(document.locate('/Note@2@1').ok, true);
});

test('locate answers bytes, not string positions', () => {
  const md = '# Città\n\nÈ qui.\n\n# Dopo\n\nfine\n';
  const { document } = markdownWriter().open(encode(md));
  const at = document.locate('/Dopo');
  assert.equal(decode(encode(md).slice(at.start, at.end)), '# Dopo\n\nfine\n');
});

test('a run written again from its own value, every block unchanged, is its bytes', () => {
  const { runs } = outline(parseMarkdown(text, markdown), text);
  for (const run of runs.values()) assert.equal(writeRun(text, run, valueOf(run), { markdown }).text, text.slice(run.from, run.to));
});

test('write: one paragraph changed in a run changes only that paragraph', () => {
  const { document } = markdownWriter({ markdown }).open(encode(text));
  const { runs } = outline(parseMarkdown(text, markdown), text);
  const path = '/The house style';
  const run = runs.get(path);
  const value = valueOf(run).map((entry) => (entry[0].startsWith('<p>') ? [entry[0].replace('</p>', ' Added.</p>'), entry[1], false] : entry));
  const result = document.write(path, value);
  assert.ok(result.ok);
  const written = decode(result.edit.bytes);
  const old = text.slice(run.from, run.to);
  assert.ok(written.includes(' Added.'));
  assert.equal(written.replace(' Added.', ''), old);
});

test('a wrapper\'s lines are the gap\'s: a changed paragraph inside `<main>` keeps both lines', () => {
  const wrapped = '<main class="x">\n\n## Inside\n\nA paragraph.\n\n</main>\n';
  const { runs } = outline(parseMarkdown(wrapped, markdown), wrapped);
  const run = runs.get('/Inside');
  assert.deepEqual(run.blocks.map((b) => b.type), ['heading', 'paragraph']);
  assert.deepEqual(runs.get('').blocks, []);
  const value = run.blocks.map((b) => { const html = domOf(b).find((n) => n.nodeType === 1).outerHTML; const was = wrapped.slice(b.position.start.offset, b.position.end.offset); return b.type === 'paragraph' ? [html.replace('</p>', ' Added.</p>'), was, false] : [html, was, true]; });
  assert.equal(writeRun(wrapped, run, value, { markdown }).text, '## Inside\n\nA paragraph. Added.\n\n</main>\n');
});

test('a malformed value is refused, not thrown', () => {
  const { document } = markdownWriter().open(encode('# A\n\ntext\n'));
  assert.equal(document.write('/A', '<p>text</p>').ok, false);
  assert.equal(document.write('/B', []).ok, false);
});

// ---- reading, through the writer ----
const dom = (block, tree) => domOf(tree ? { type: 'root', children: [block, ...tree.children.filter((n) => n.type === 'definition')] } : block).find((n) => n.nodeType === 1);
/** The file after its first run is written with block `k` changed by `edit`, every block rendered alone and then with the file's definitions beside it, which must come to the same. */
function change(md, edit, k = 0) {
  const outs = [false, true].map((beside) => {
    const tree = parseMarkdown(md, markdown);
    const value = outline(tree, md).runs.get('').blocks.map((b, i) => {
      const el = dom(b, beside && tree);
      if (i === k) edit(el);
      return [el.outerHTML, md.slice(b.position.start.offset, b.position.end.offset), i !== k];
    });
    const { edit: e } = markdownWriter({ markdown }).open(encode(md)).document.write('', value);
    const bytes = encode(md);
    return decode(Buffer.concat([bytes.subarray(0, e.start), e.bytes, bytes.subarray(e.end)]));
  });
  assert.equal(outs[0], outs[1]);
  return outs[0];
}
const last = (el) => { const w = document.createTreeWalker(el, 4); let t = null; while (w.nextNode()) if (/\S/.test(w.currentNode.data)) t = w.currentNode; return t; };
const type = (el) => { last(el).data += '!'; };

test('a reference keeps its label when its paragraph is typed in, its block rendered alone or in its file', () => {
  assert.equal(change('[Guide][ref].\n\n[ref]: /dest\n', type), '[Guide][ref].!\n\n[ref]: /dest\n');
  assert.equal(change('An ![old][ref] here.\n\n[ref]: /dest "T"\n', (el) => el.querySelector('img').setAttribute('alt', 'n[1]')), 'An ![n\\[1\\]][ref] here.\n\n[ref]: /dest "T"\n');
  assert.equal(change('![old][ref]\n\n[ref]: /dest "T"\n', (el) => el.querySelector('img').setAttribute('alt', 'new')), '![new][ref]\n\n[ref]: /dest "T"\n');
});

test('references keep their labels when an item, a row or a block is inserted beside them', () => {
  const add = (html, into) => (el) => { const t = document.createElement('template'); t.innerHTML = html; const host = into ? el.querySelector(into) : el; host.insertBefore(t.content, host.children[1]); };
  const defs = '\n\n[r]: /dest\n';
  assert.equal(change(`- [a][r]\n- [b][r]\n- [c][r]${defs}`, add('<li>new</li>')), `- [a][r]\n- new\n- [b][r]\n- [c][r]${defs}`);
  assert.equal(change(`| h |\n| - |\n| [a][r] |\n| [b][r] |${defs}`, add('<tr><td>new</td></tr>', 'tbody')), `| h |\n| - |\n| [a][r] |\n| new    |\n| [b][r] |${defs}`);
  assert.equal(change(`> [a][r]\n>\n> [b][r]${defs}`, add('<p>new</p>')), `> [a][r]\n>\n> new\n>\n> [b][r]${defs}`);
  assert.equal(change(`:::note\n[a][r]\n\n[b][r]\n:::${defs}`, add('<p>new</p>')), `:::note\n[a][r]\n\nnew\n\n[b][r]\n:::${defs}`);
});

test('a reference finds its definition wherever it stands and however its label is spelt', () => {
  for (const [ref, defs] of [
    ['[x][r]', '> [r]: /deep'],
    ['[x][r]', '- a\n\n  > [r]:\n  > /deep\n  > "a &quot;title&quot;\n  > on"'],
    ['[x][ẞ]', '[SS]: /u'],
    ['[a>b]', '[a>b]: <a&#10;&lt;b> \'"\''],
    ['[ [x] ][ r\n  R ]', '[r r]: /u'],
    ['[x][a b]', '[a>b]: /1\n\n[a b]: /2'],
    ['[a\\]b][] and [^n\\*]', '[A\\]B]: /u\n\n[^n\\*]: a *note*\n\n    of two blocks']
  ]) for (const md of [`see ${ref} it\n\n${defs}\n`, `- see ${ref} it\n- b\n\n<!-- -->\n\n${defs}\n`, `> see ${ref.replace('\n', '\n> ')} it\n\n${defs}\n`]) assert.equal(change(md, (el) => { const t = [...(el.querySelector('li, p') ?? el).childNodes].at(-1); t.data = t.data.replace('it', 'it!'); }), md.replace(' it\n', ' it!\n'));
});

test('a paragraph with a quoted address is written like any other', () => {
  assert.equal(change('"www.x.org" is the\nsite of \\* *it*\n', type), '"www.x.org" is the\nsite of \\* *it!*\n');
  assert.equal(change('- (www.x.org) &amp; me\n- "a@b.c"\n', (el) => type(el.firstElementChild)), '- (www.x.org) & me!\n- "a@b.c"\n');
});

test('text that becomes a label the file defines stays text', () => {
  const cut = (el) => { el.firstChild.data = el.firstChild.data.replace('ab', 'a'); };
  assert.equal(change('x [ab & c]\n\n[a & c]: /u\n', cut), 'x \\[a & c\\]\n\n[a & c]: /u\n');
});

test('an address typed in is a link with a text of its own, since an address is its text', () => {
  const into = (el) => type(el.querySelector('a'));
  assert.equal(change('at www.x.org now\n', into), 'at [www.x.org!](http://www.x.org) now\n');
  assert.equal(change('at "www.x.org" now\n', into), 'at "[www.x.org!](http://www.x.org)" now\n');
  assert.equal(change('at <https://x.org> now\n', into), 'at [https://x.org!](https://x.org) now\n');
});

test('what did not change in a quote keeps its bytes, an indented list included', () => {
  assert.equal(change('> c\n>\n>   - n1\n>   - n2\n>\n> a\n', type), '> c\n>\n>   - n1\n>   - n2\n>\n> a!\n');
});

test('a byte order mark counts its three bytes, and so does a second one', () => {
  for (const mark of ['\uFEFF', '\uFEFF\uFEFF']) {
    const bytes = encode(`${mark}# È\n\none\n\n# U\n\ntwo\n`);
    const { document } = markdownWriter().open(bytes);
    const value = [['<h1>U</h1>', '# U', true], ['<p>due</p>', 'two', false]];
    const { edit } = document.write('/U', value);
    assert.deepEqual([edit.start, edit.end], [document.locate('/U').start, bytes.length]);
    assert.equal(new TextDecoder('utf-8', { ignoreBOM: true }).decode(Buffer.concat([bytes.subarray(0, edit.start), edit.bytes])), `${mark}# È\n\none\n\n# U\n\ndue\n`);
    assert.equal(document.locate('').start, encode(mark).length);
  }
});

test('a lone surrogate is refused, in what is typed and in bytes that stand; an array with a hole is no value', () => {
  const { document } = markdownWriter().open(encode('text\n'));
  assert.equal(document.write('', [['<p>a\uD800</p>', 'text', false]]).code, 'edit-unrepresentable');
  assert.equal(document.write('', [['<p>a</p>', 'text', false, 'a\uDC00', true]]).code, 'edit-unrepresentable');
  assert.throws(() => document.write('', [['<p>a</p>', , false]]), TypeError);
  assert.throws(() => document.write('no path', {}), TypeError);
});

test('a heading written with another rank keeps every section but its own where it was, or is refused', () => {
  const write = (md, path, value) => {
    const r = markdownWriter().open(encode(md)).document.write(path, value);
    if (!r.ok) return r.code;
    const now = decode(encode(md).slice(0, r.edit.start)) + decode(r.edit.bytes) + decode(encode(md).slice(r.edit.end));
    return [...outline(parseMarkdown(now), now).runs.keys()].slice(1);
  };
  const md = '# A\n\n## B\n\n## C\n\nText.\n';
  // Promoted, B would take in C, which nobody edited.
  assert.equal(write(md, '/A/B', [['<h1>B</h1>', '## B', false]]), 'edit-read-back');
  assert.equal(write('# A\n\nB\n-\n\n## C\n', '/A/B', [['<h1>B</h1>', 'B\n-', false]]), 'edit-read-back');
  // The same by a heading put in, and by one demoted under a new parent.
  assert.equal(write(md, '/A/B', [['<h2>B</h2>', '## B', true], ['<h1>N</h1>', null, false]]), 'edit-read-back');
  // Nothing follows that would move, or only what is its own.
  assert.deepEqual(write(md, '/A/C', [['<h1>C</h1>', '## C', false], ['<p>Text.</p>', 'Text.', true]]), ['/A', '/A/B', '/C']);
  assert.deepEqual(write(md, '/A/B', [['<h3>B</h3>', '## B', false]]), ['/A', '/A/B', '/A/C']);
  assert.deepEqual(write('# A\n\n## B\n\n### b\n\n# C\n', '/A/B', [['<h1>B</h1>', '## B', false]]), ['/A', '/B', '/B/b', '/C']);
  assert.deepEqual(write('# A\n\n## B\n\n# C\n', '/A', [['<h1>Z</h1>', '# A', false]]), ['/Z', '/Z/B', '/C']);
  assert.deepEqual(write(md, '/A/B', []), ['/A', '/A/C']);
});
