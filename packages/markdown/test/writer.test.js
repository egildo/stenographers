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
