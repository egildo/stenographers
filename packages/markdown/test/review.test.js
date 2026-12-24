// Round 3b's review, each finding kept as a case: whitespace that is text (a no-break space) is not layout, a directive's label deleted is not its first paragraph promoted, and the quote's refusals that lost a write.
import './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown } from '../src/parse.js';
import { domOf } from '../src/html.js';
import { writeNode } from '../src/write.js';

const markdown = { gfm: { tables: true } };
const write = (text, edit) => {
  const el = domOf(parseMarkdown(text, markdown).children[0]).find((n) => n.nodeType === 1);
  edit(el);
  return writeNode(el, { text, column: 0, defs: '', markdown });
};

test('a no-break space is text: a cell holding one, cleared, is written cleared', () => {
  assert.equal(write('| a | b |\n| - | - |\n| &nbsp; | x |', (el) => { el.querySelector('td').textContent = ''; }), '| a | b |\n| - | - |\n|        | x |');
});

test('a directive whose label is deleted loses its brackets, its first paragraph staying content', () => {
  assert.equal(write(':::note[Title]{.x}\nBody\n:::', (el) => el.querySelector('p').remove()), ':::note{.x}\nBody\n:::');
});

test('a quote: a lazy line\'s place made blank takes the quote\'s prefix; a comment in it is a block; a block changed in kind is written fresh', () => {
  assert.equal(write('> a\nb\n> c', (el) => { el.querySelector('p').outerHTML = '<p>a</p><p>c</p>'; }), '> a\n>\n> c');
  assert.equal(write('> a\n> <!-- c -->\n> b', (el) => { el.querySelector('p').textContent = 'aa'; }), '> aa\n> <!-- c -->\n> b');
  assert.equal(write('> a\n>\n> b', (el) => { el.querySelectorAll('p')[1].outerHTML = '<h2>b</h2>'; }), '> a\n>\n> ## b');
});

// The studio's Markdown example (2026-12-09) found two faults against the README's own words, each kept as a case.
const edit = (text, html, defs = '') => { const t = document.createElement('template'); t.innerHTML = html; return writeNode(t.content.firstElementChild, { text, column: 0, defs, markdown }); };

test('a reference link keeps its label when its paragraph is edited, and when a node is added beside it', () => {
  const defs = '[p]: https://example.org/p "P"\n[q]: <https://example.org/a b>';
  const a = '<a href="https://example.org/p" title="P">Provenance</a>';
  assert.equal(edit('See [Provenance][p] here.', `<p>See ${a} here, word.</p>`, defs), 'See [Provenance][p] here, word.');
  assert.equal(edit('See [Provenance][p] here.', `<p>See ${a} <strong>right</strong> here.</p>`, defs), 'See [Provenance][p] **right** here.');
  assert.equal(edit('See [Provenance][p] here.', '<p>See <a href="https://example.org/p" title="P">Provenances</a> here.</p>', defs), 'See [Provenances][p] here.');
  assert.equal(edit('See [p] and [x][q] here.', '<p>See <a href="https://example.org/p" title="P">p</a> and <a href="https://example.org/a%20b">x</a> here, word.</p>', defs), 'See [p] and [x][q] here, word.');
  assert.equal(edit('An ![alt][p] image.', '<p>An <img src="https://example.org/p" alt="alt" title="P"> image, word.</p>', defs), 'An ![alt][p] image, word.');
});

test('a reference link whose target changed is written inline: the label is not its to move', () => {
  assert.equal(edit('See [p] here.', '<p>See <a href="https://example.org/p">px</a> here.</p>', '[p]: https://example.org/p'), 'See [px](https://example.org/p) here.');
  assert.equal(edit('See [p][] here.', '<p>See <a href="https://example.org/p">px</a> here.</p>', '[p]: https://example.org/p'), 'See [px](https://example.org/p) here.');
  assert.equal(edit('See [Provenance][p] here.', '<p>See <a href="https://example.org/other">Provenance</a> here.</p>', '[p]: https://example.org/p'), 'See [Provenance](https://example.org/other) here.');
});

test('a new emphasis takes the character its block already uses, and the asterisk where an underscore would not read', () => {
  assert.equal(edit('Like _this one_, and word.', '<p>Like <em>this one</em>, and <em>word</em>.</p>'), 'Like _this one_, and _word_.');
  assert.equal(edit('Like __this one__, and word.', '<p>Like <strong>this one</strong>, and <strong>word</strong>.</p>'), 'Like __this one__, and __word__.');
  assert.equal(edit('Like _this one_, and word.', '<p>Like <em>this one</em>, and w<em>or</em>d.</p>'), 'Like _this one_, and w*or*d.');
  assert.equal(edit('Like *this one*, and word.', '<p>Like <em>this one</em>, and <em>word</em>.</p>'), 'Like *this one*, and *word*.');
  assert.equal(edit('Plain, and word.', '<p>Plain, and <em>word</em>.</p>'), 'Plain, and *word*.');
  assert.equal(edit('- _a_\n- b', '<ul>\n<li><em>a</em></li>\n<li><em>b</em></li>\n</ul>'), '- _a_\n- _b_');
});

test('the review of that fix: references inside containers, labels that are their text, a bracket typed against a label, an underscore only at a plain edge', () => {
  const defs = '[p]: https://example.org/p "P"\n[q]: /q';
  const p = '<a href="https://example.org/p" title="P">p</a>', x = '<a href="/q">x</a>';
  assert.equal(edit('- a [p]\n- b [x][q]', `<ul>\n<li>a ${p}</li>\n<li>b ${x} w</li>\n</ul>`, defs), '- a [p]\n- b [x][q] w');
  assert.equal(edit('| a | b |\n| - | - |\n| [p] | [x][q] |', `<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>${p}</td><td>${x} w</td></tr></tbody></table>`, defs), '| a | b |\n| - | - |\n| [p] | [x][q] w |');
  assert.equal(edit('> a [p]\nb [x][q]', `<blockquote>\n<p>a ${p}\nb ${x} w</p>\n</blockquote>`, defs), '> a [p]\nb [x][q] w');
  const note = domOf({ type: 'root', children: parseMarkdown(`:::note\na [p] and [x][q]\n:::\n\n${defs}`, markdown).children }).find((n) => n.nodeType === 1);
  note.querySelector('p:last-of-type').append(' w');
  assert.equal(writeNode(note, { text: ':::note\na [p] and [x][q]\n:::', column: 0, defs, markdown }), ':::note\na [p] and [x][q] w\n:::');
  assert.equal(edit('See [foo bar] end.', '<p>See <a href="/fb"><em>foo</em> bar</a> end.</p>', '[foo bar]: /fb'), 'See [*foo* bar](/fb) end.');
  assert.equal(edit('See [p] end.', `<p>See ${p}(note) end.</p>`, defs), 'See [p](https://example.org/p "P")(note) end.'); // the label cannot stand against a typed bracket: written plainly
  assert.equal(edit('[p] [q] end', `<p>${p}<a href="/q">q</a> end</p>`, defs), '[p](https://example.org/p "P")[q](/q) end');
  assert.equal(edit('__a__ x', '<p><strong>a</strong> y<em><strong>b</strong></em>z</p>'), '__a__ y***b***z');
  assert.equal(edit('Like __this one__, and word.', '<p>Like <strong><strong>this</strong> one</strong>, and word.</p>'), 'Like __**this** one__, and word.');
  assert.equal(edit('- _a_\n- b', '<ul>\n<li><em>a</em></li>\n<li>b</li>\n<li>cafe\u0301<em>y</em></li>\n</ul>'), '- _a_\n- b\n- cafe\u0301*y*');
  assert.equal(edit('| h | i |\n| - | - |\n| _a_ | b |', '<table><thead><tr><th>h</th><th>i</th></tr></thead><tbody><tr><td><em>a</em></td><td>café<em>y</em></td></tr></tbody></table>'), '| h | i |\n| - | - |\n| _a_ | café*y* |');
  assert.equal(edit('> _a_ x', '<blockquote>\n<p><em>a</em> x</p>\n<p>café<em>y</em></p>\n</blockquote>'), '> _a_ x\n>\n> café*y*');
  assert.equal(edit('_a_ x', '<p><em>a</em> x</p>'), '_a_ x');
  assert.equal(edit('plain', '<p>plain <em>y</em></p>'), 'plain *y*'); // no block's underscore outlives its write
});
