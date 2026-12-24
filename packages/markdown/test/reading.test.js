// Reading alone, with no DOM installed: a tree is finished when the parse returns it, every node placed in the text and every reference carrying its target, and a file opens on a bare Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown } from '../src/parse.js';
import { hastOf, htmlOf } from '../src/html.js';
import { markdownWriter } from '../src/writer.js';

const markdown = { gfm: { autolinks: true, tables: true } };
const parse = (text, defs) => parseMarkdown(text, markdown, defs);
const html = (node) => htmlOf(hastOf(node));
const nodes = (tree, type) => { const out = []; (function walk(n) { if (n.type === type) out.push(n); n.children?.forEach(walk); })(tree); return out; };
const slices = (text, type) => nodes(parse(text), type).map((n) => text.slice(n.position.start.offset, n.position.end.offset));

test('there is no DOM here, and none is needed to open a file', () => {
  assert.equal(globalThis.document, undefined);
  for (const text of ['a & b', 'a &lt; b', 'x&nbsp;y ==m==', '&copy; 2026 x^2^', '"www.x.org" &amp; ~a~']) assert.equal(markdownWriter({ markdown }).open(new TextEncoder().encode(text)).ok, true, text);
});

test('a reference carries the target its definition gives, so a block read alone means what it means in its file', () => {
  const text = '[Guide][ref] and ![i][ref].\n\n[ref]: /dest "T"\n';
  assert.equal(html(parse(text).children[0]), '<p><a href="/dest" title="T">Guide</a> and <img src="/dest" alt="i" title="T">.</p>');
});

test('a reference of another parse, with no target on it, is drawn from the definitions beside it', () => {
  const p = { type: 'paragraph', children: [{ type: 'linkReference', identifier: 'r', referenceType: 'shortcut', children: [{ type: 'text', value: 'r' }] }] };
  assert.equal(html({ type: 'root', children: [p, { type: 'definition', identifier: 'r', url: '/u' }] }), '<p><a href="/u">r</a></p>');
  assert.equal(html(p), '<p>[r]</p>');
});

test('definitions are gathered at any depth, and the first of a label counts', () => {
  assert.equal(html(parse('[x][r]\n\n> - q\n>\n>   [R]: /deep\n').children[0]), '<p><a href="/deep">x</a></p>');
  assert.equal(html(parse('> [r]: /one\n\n[x][r]\n\n[r]: /two\n').children[1]), '<p><a href="/one">x</a></p>');
});

test('a piece of a file is read with the file\'s definitions: they are no part of its tree, and count before its own', () => {
  const tree = parse('> [r]: /two\n>\n> [x][r] [y][own] [^1]\n>\n> [own]: /own', '[r]: /one\n\n[^1]: note');
  assert.deepEqual(tree.children.map((n) => n.type), ['blockquote']);
  assert.deepEqual(nodes(tree, 'linkReference').map((n) => n.url), ['/one', '/own']);
  assert.equal(nodes(tree, 'footnoteReference').length, 1);
  assert.deepEqual(parse('', '[r]: /one').children, []);
});

test('an address found after a quotation mark or in brackets stands where it is written', () => {
  assert.deepEqual(slices('"www.x.org" is the site', 'link'), ['www.x.org']);
  assert.deepEqual(slices('"https://a.b/c?d=e&amp;f" and (me@x.org), *"www.y.org"*', 'link'), ['https://a.b/c?d=e&amp;f', 'me@x.org', 'www.y.org']);
  assert.deepEqual(slices('> a \\* "www.x.org\n> b"', 'link'), ['www.x.org']);
  const placed = (n) => n.position != null && (n.children ?? []).every(placed);
  for (const text of ['x "www.x.org". y', '- (www.x.org)\n- "a@b.c"', '| a |\n| - |\n| "www.x.org" |', 'a\0 "www.x.org"']) assert.ok(placed(parse(text)), text);
});

test('a notation beside a found address is read; one inside it is the address\'s text', () => {
  assert.equal(html(parse('x^2^ "www.x.org" y^3^').children[0]), '<p>x<sup>2</sup> "<a href="http://www.x.org">www.x.org</a>" y<sup>3</sup></p>');
  assert.equal(html(parse('==m== at "www.x.org"').children[0]), '<p><mark class="flexible-marker flexible-marker-default">m</mark> at "<a href="http://www.x.org">www.x.org</a>"</p>');
  assert.equal(html(parse('"www.x.org==m=="').children[0]), '<p>"<a href="http://www.x.org==m==">www.x.org==m==</a>"</p>');
});

test('a notation after an escape, a character reference or a line\'s prefix stands where it is written', () => {
  assert.deepEqual(slices('a \\* &lt; &copy; &#x3c; &nosuch; ^2^', 'superscript'), ['^2^']);
  assert.deepEqual(slices('&NotEqualTilde; \\\\ &#61;=m==', 'mark'), ['&#61;=m==']);
  assert.deepEqual(slices('> - a &amp;amp;\n>   b ==m== c', 'mark'), ['==m==']);
});
