// Blocks moved, added, emptied and deleted, through the writer: what stands between them, which old one each stands for, and what is refused because the file would not read back.
import './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown } from '../src/parse.js';
import { domOf } from '../src/html.js';
import { markdownWriter, outline, writeRun } from '../src/writer.js';

const markdown = { gfm: { autolinks: true, tables: true } };
const encode = (s) => new TextEncoder().encode(s);
/** The file once the section at `path` holds the blocks `edit` makes of its own, or the refusal's code. */
function save(md, path, edit) {
  const slice = (n) => md.slice(n.position.start.offset, n.position.end.offset);
  const value = outline(parseMarkdown(md, markdown), md).runs.get(path).blocks.map((b) => [domOf(b).find((n) => n.nodeType === 1).outerHTML, slice(b), true]);
  const { ok, code, edit: e } = markdownWriter({ markdown }).open(encode(md)).document.write(path, edit(value));
  const bytes = Buffer.from(encode(md));
  return ok ? Buffer.concat([bytes.subarray(0, e.start), e.bytes, bytes.subarray(e.end)]).toString() : code;
}
const add = (html) => [html, null, false];
const drop = (...at) => (v) => v.filter((_, i) => !at.includes(i));
const order = (...at) => (v) => at.map((i) => v[i]);
/** Block `k` with its element changed. */
const change = (k, edit) => (v) => v.map((b, i) => {
  if (i !== k) return b;
  const t = document.createElement('template');
  t.innerHTML = b[0];
  edit(t.content.firstElementChild);
  return [t.innerHTML, b[1], false];
});
const parse = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content.childNodes; };
const li = (html) => { const el = document.createElement('li'); el.innerHTML = html; return el; };

test('what a gap holds goes with the block it stood before, or with the next that stays, once', () => {
  const md = 'A\n\n<!-- b -->\n\nB\n\n<!-- c -->\n\nC\n';
  assert.equal(save(md, '', order(1, 0, 2)), '<!-- b -->\n\nB\n\nA\n\n<!-- c -->\n\nC\n');
  assert.equal(save(md, '', order(2, 1, 0)), '<!-- c -->\n\nC\n\n<!-- b -->\n\nB\n\nA\n');
  assert.equal(save(md, '', drop(1)), 'A\n\n<!-- b -->\n\n<!-- c -->\n\nC\n');
  assert.equal(save(md, '', drop(2)), 'A\n\n<!-- b -->\n\nB\n\n<!-- c -->\n');
  assert.equal(save(md, '', () => []), '<!-- b -->\n\n<!-- c -->\n');
  assert.equal(save('A\n\n[r]: /u\n\n# H\n\nSee [r].\n', '', () => []), '[r]: /u\n\n# H\n\nSee [r].\n');
  // A definition on the line above an underlined heading is no part of the heading.
  assert.equal(save('[r]: /u\nSub\n---\n\ntext\n', '/Sub', drop(0)), '[r]: /u\n\ntext\n');
  assert.equal(save('[r]: /u\nSub\n---\n', '/Sub', change(0, (el) => el.append('!'))), '[r]: /u\nSub!\n---\n');
});

test('two parts that stood side by side keep the white space between them, any others get a blank line', () => {
  const md = '# T\nunder\n## S\none\n***\ntwo\n';
  assert.equal(save(md, '/T/S', order(0, 3, 2, 1)), '# T\nunder\n## S\n\ntwo\n\n***\n\none\n');
  assert.equal(save(md, '/T/S', drop(0)), '# T\nunder\n\none\n***\ntwo\n');
  assert.equal(save(md, '/T/S', (v) => [v[0], ['<h3>one</h3>', 'one', false], ...v.slice(2)]), '# T\nunder\n## S\n\n### one\n\n***\ntwo\n');
  assert.equal(save(md, '/T', (v) => [...v, add('<p>new</p>')]), '# T\nunder\n\nnew\n\n## S\none\n***\ntwo\n');
});

test('frontmatter and the end of the file are neighbours like any other', () => {
  const front = '---\na: 1\n---\n';
  assert.equal(save(`${front}One.\n\n# H\n`, '', () => []), `${front}\n# H\n`);
  assert.equal(save(`${front}One.\n\nTwo.\n`, '', drop(0)), `${front}\nTwo.\n`);
  assert.equal(save(`${front}# H\n`, '', () => [add('<p>new</p>')]), `${front}\nnew\n\n# H\n`);
  assert.equal(save(front.trim(), '', () => [add('<p>new</p>')]), `${front}\nnew\n`);
  assert.equal(save('', '', () => [add('<p>new</p>')]), 'new\n');
  assert.equal(save('one\n\ntwo', '', drop(1)), 'one');
});

test('blocks that would read as one are kept apart: two lists, code indented after a list or after code', () => {
  assert.equal(save('- a\n\nmid\n\n- b\n', '', drop(1)), '- a\n\n<!-- -->\n\n- b\n');
  assert.equal(save('- a\n\nmid\n\n    code\n', '', drop(1)), '- a\n\n<!-- -->\n\n    code\n');
  assert.equal(save('    a\n\nmid\n\n    b\n', '', drop(1)), '    a\n\n<!-- -->\n\n    b\n');
  assert.equal(save('- z\n\n# H\n\n    code\n', '/H', drop(0)), '- z\n\n<!-- -->\n\n    code\n');
  assert.equal(save('- a\n\nmid\n\n1. b\n', '', drop(1)), '- a\n\n1. b\n');
  assert.equal(save('a\n\n    code\n', '', (v) => [['<ul><li>a</li></ul>', 'a', false], v[1]]), '- a\n\n<!-- -->\n\n    code\n');
});

test('a block that moves out of its indent takes its other lines with it', () => {
  assert.equal(save('A\n\n  - b\n  - c\n', '', order(1, 0)), '- b\n- c\n\nA\n');
  assert.equal(save('  - b\n  - c\n', '', change(0, (el) => el.children[1].append('!'))), '  - b\n  - c!\n');
  assert.equal(save('> c\n>\n>   - n1\n>   - n2\n', '', change(0, (el) => el.querySelectorAll('li')[1].append('!'))), '> c\n>\n>   - n1\n>   - n2!\n');
  assert.equal(save('> c\n>\n>   - n1\n>   - n2\n', '', change(0, (el) => el.querySelector('li').append('!'))), '> c\n>\n>   - n1!\n>   - n2\n');
});

test('lines that moved do not take the indent or the prefix of those whose place they took', () => {
  const swap = change(0, (el) => el.prepend(el.lastElementChild));
  assert.equal(save('  - _a_\n\n    - b\n    - c\n\n- d\n', '', swap), '  - d\n\n  - _a_\n\n    - b\n    - c\n');
  assert.equal(save('> _a_ b\nc\n>\n> _d_\n', '', swap), '> _d_\n>\n> _a_ b\n> c\n');
  // An empty line takes neither, whatever ends it, and a line of spaces in a fence is not one.
  assert.equal(save('> _a_\r\n>\r\n> b\r\n', '', change(0, (el) => el.append(...parse('<p>c</p>')))), '> _a_\r\n>\r\n> b\r\n>\r\n> c\r\n');
  assert.equal(save('>\n> b\n', '', change(0, (el) => el.append(...parse('<p>c</p>')))), '>\n> b\n>\n> c\n');
  assert.equal(save('- a\n- ```\n  x\n    \n  y\n  ```\n', '', change(0, (el) => { el.append(li('b')); el.prepend(li('c')); })), '- c\n- a\n- ```\n  x\n    \n  y\n  ```\n- b\n');
});

test('a list whose later items stand further left keeps them where they stand', () => {
  const md = 'A\n\n  - b\n\n-   _c_\n\n    [r]: /u\n\n    d\n';
  assert.equal(save(md, '', change(1, (el) => el.querySelector('p').append('!'))), md.replace('b', 'b!'));
  assert.equal(save(md, '', order(1, 0)), '- b\n\n-   _c_\n\n    [r]: /u\n\n    d\n\nA\n');
});

test('a quote, a directive and an item are written as a section is: what they hold beside their blocks stays, once', () => {
  const swap = (el) => { const [a, b] = el.querySelectorAll('p'); a.before(b); };
  const cut = (el) => el.querySelectorAll('p')[1].remove();
  assert.equal(save('> a\n>\n> [r]: /u\n>\n> b\n\nSee [r].\n', '', change(0, swap)), '> [r]: /u\n>\n> b\n>\n> a\n\nSee [r].\n');
  assert.equal(save('> a\n>\n> [r]: /u\n>\n> b\n\nSee [r].\n', '', change(0, cut)), '> a\n>\n> [r]: /u\n\nSee [r].\n');
  assert.equal(save(':::note\na\n\n[r]: /u\n\nb\n:::\n\nSee [r].\n', '', change(0, cut)), ':::note\na\n\n[r]: /u\n:::\n\nSee [r].\n');
  assert.equal(save('- a\n\n  [r]: /u\n\n  b\n- c\n\nSee [r].\n', '', change(0, swap)), '- [r]: /u\n\n  b\n\n  a\n- c\n\nSee [r].\n');
  assert.equal(save('- a\n\n  b\n- c\n', '', change(0, (el) => el.querySelector('p').after(Object.assign(document.createElement('p'), { textContent: 'new' })))), '- a\n\n  new\n\n  b\n- c\n');
  assert.equal(save('- a\n- b\n', '', change(0, (el) => { el.children[0].innerHTML = 'a<ul><li>x</li></ul>'; })), '- a\n  - x\n- b\n');
  assert.equal(save('- _a_\n- b\n', '', change(0, (el) => { el.children[0].innerHTML = '<em>a</em><ul><li>x</li></ul>'; })), '- _a_\n  - x\n- b\n');
  // A comment among them is one of their blocks.
  assert.equal(save(':::note\na\n\n<!-- c -->\n\nb\n:::\n', '', change(0, swap)), ':::note\nb\n\na\n\n<!-- c -->\n:::\n');
  assert.equal(save('> a\n>\n> <!-- c -->\n>\n> b\n', '', change(0, swap)), '> b\n>\n> a\n>\n> <!-- c -->\n');
});

test('a paragraph with a break in it is Markdown when it is edited, whether or not a line end follows the element', () => {
  for (const html of ['a!<br>\nb', 'a<br>b!', 'a<br><em>b</em>']) assert.equal(save('a\\\nb\n', '', () => [[`<p>${html}</p>`, 'a\\\nb', false]]), `${html.replace(/<br>\n?/, '\\\n').replace(/<\/?em>/g, '*')}\n`);
});

test('what stayed is found by what it says, and so is what moved', () => {
  const md = '* _a_\n* _b_\n* _c_\n* _d_\n* _e_\n';
  assert.equal(save(md, '', change(0, (el) => el.append(el.children[1], el.children[0]))), '* _c_\n* _d_\n* _e_\n* _b_\n* _a_\n');
  assert.equal(save('- a\n- > b\n  >\n  > [r]: /u\n', '', change(0, (el) => { el.prepend(el.children[1]); el.children[1].append('!'); })), '- > b\n  >\n  > [r]: /u\n- a!\n');
  assert.equal(save(md, '', change(0, (el) => { el.children[3].remove(); el.children[1].remove(); el.children[1].after(li('new')); })), '* _a_\n* _c_\n* new\n* _e_\n');
  assert.equal(save('| h |\n|--|\n|a|\n|b|\n|c|\n|d|\n', '', change(0, (el) => { const r = el.querySelectorAll('tbody tr'); r[3].remove(); r[1].remove(); r[0].before(r[0].cloneNode(true)); r[0].previousSibling.firstElementChild.textContent = 'new'; })), '| h |\n|--|\n| new |\n|a|\n|c|\n');
  assert.equal(save('_a_ b __c__ d `e`  \nf\n', '', change(0, (el) => { el.querySelector('strong').remove(); el.querySelector('code').after(document.createElement('kbd')); })), '_a_ b  d `e`<kbd></kbd>  \nf\n');
});

test('a list that counts by ones goes on counting, one numbered otherwise keeps its numbers, and both begin where they began', () => {
  const at = (md, edit) => save(md, '', change(0, edit));
  assert.equal(at('1. a\n2. b\n3. c\n', (el) => el.children[0].remove()), '1. b\n2. c\n');
  assert.equal(at('3. a\n4. b\n5. c\n', (el) => el.children[1].remove()), '3. a\n4. c\n');
  assert.equal(at('1. a\n2. b\n', (el) => el.children[0].after(li('new'))), '1. a\n2. new\n3. b\n');
  assert.equal(at('1. a\n1. b\n1. c\n', (el) => el.children[0].after(li('new'))), '1. a\n1. new\n1. b\n1. c\n');
  assert.equal(at('1. a\n3. b\n4. c\n', (el) => el.children[2].append('!')), '1. a\n3. b\n4. c!\n');
  assert.equal(at('1. a\n3. b\n4. c\n', (el) => el.children[0].remove()), '1. b\n4. c\n');
  // A number a digit wider moves what is under it.
  assert.equal(at('8. a\n9. b\n\n   c\n', (el) => el.children[0].after(li('<p>new</p>'))), '8. a\n9. new\n10. b\n\n    c\n');
  assert.equal(at('1. a\n2. b\n', (el) => el.setAttribute('start', '5')), '5. a\n6. b\n');
});

test('the first text typed into something empty is kept', () => {
  const type = change(0, (el) => el.append('new'));
  assert.equal(save('#\n\ntext\n', '/', type), '# new\n\ntext\n');
  assert.equal(save('## #\n', '/', type), '## new\n');
  assert.equal(save('- a\n-\n- c\n', '', change(0, (el) => el.children[1].append('new'))), '- a\n- new\n- c\n');
  assert.equal(save('>\n\ntext\n', '', change(0, (el) => { el.innerHTML = '<p>new</p>'; })), '> new\n\ntext\n');
  assert.equal(save('```js\n```\n', '', change(0, (el) => { el.firstChild.textContent = 'new\n'; })), '```js\nnew\n```\n');
  assert.equal(save('# a\n', '/a', change(0, (el) => { el.textContent = ''; })), '#\n');
  assert.equal(save('- a\n- b\n', '', change(0, (el) => { el.children[0].textContent = ''; })), '-\n- b\n');
});

test('a new list, quote, fence or rule is Markdown', () => {
  const put = (html) => save('text\n', '', (v) => [...v, add(html)]);
  assert.equal(put('<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>'), 'text\n\n- a\n- b\n  1. c\n');
  assert.equal(put('<ol start="4"><li><p>a</p></li><li><p>b</p><pre><code class="language-js">x\n\ny\n</code></pre></li></ol>'), 'text\n\n4. a\n\n5. b\n\n   ```js\n   x\n\n   y\n   ```\n');
  assert.equal(put('<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled="" checked=""> a</li></ul>'), 'text\n\n- [x] a\n');
  assert.equal(put('<blockquote><p>a</p><ul><li>b</li></ul></blockquote>'), 'text\n\n> a\n>\n> - b\n');
  assert.equal(put('<hr>'), 'text\n\n***\n');
  assert.equal(put('<p># <em>not</em> a heading</p>'), 'text\n\n\\# *not* a heading\n');
  // What Markdown has no way to say is HTML, whole: a blank line would end it, and a class would be lost.
  assert.equal(put('<div><p>a\n\nb</p></div>'), 'text\n\n<div><p>a&#10;\nb</p></div>\n');
  assert.equal(put('<pre class="x"><code>a\n\nb\n</code></pre>'), 'text\n\n<pre class="x"><code>a\n\nb\n</code></pre>\n');
});

test('what would not read back is refused: another section\'s block, a definition, the frontmatter, a path that names another section', () => {
  const no = 'edit-read-back';
  // Nothing of another section may change: a reference left without its definition, or given another.
  assert.equal(save('- a\n\n  [r]: /u\n- b\n\n# H\n\nSee [r].\n', '', change(0, (el) => el.children[0].remove())), no);
  assert.equal(save('- a\n\n  [s]: /u\n- b\n\n# H\n\nSee [r].\n', '', change(0, (el) => { el.children[0].remove(); el.innerHTML = '<li>b</li>'; })), '- b\n\n# H\n\nSee [r].\n');
  assert.equal(save('A\n\n[r]: /1\n\nB\n\n[r]: /2\n\nC\n\n# H\n\nSee [r].\n', '', order(2, 1, 0)), no);
  assert.equal(save('text\n\n# H\n\nSee [r].\n', '', (v) => [...v, ['<p>x</p>', null, false, '[r]: /u', true]]), no);
  // The same behind a rule, where a piece read alone would open with it.
  assert.equal(save('a\n\n---\n# H\n\nb\n\n# K\n\nSee [r].\n\n[r]: /u\n', '/H', (v) => [...v, ['<p>x</p>', null, false, '- [r]: /m', true]]), no);
  // A definition in a directive counts only below it, so what this heading is called shows in the whole file alone.
  assert.equal(save('b\n\n# \\[r\\]\n\n:::note\n[r]: /u\n:::\n', '', (v) => [...v, ['<h1>x</h1>', null, false, '# [r]', true]]), no);
  // A rule left first would open frontmatter, so it is not first; a fence further down may not close one.
  assert.equal(save('intro\n\n---\n\n# H\n\ntext\n\n---\n\nmore\n', '', drop(0)), '\n---\n\n# H\n\ntext\n\n---\n\nmore\n');
  assert.equal(save('---\n\ntext\n\n# H\n\n```\nx\n```\n', '/H', change(1, (el) => { el.firstChild.textContent = '---\n'; })), no);
  // Below an unclosed rule that opens the file the parser finds no list, so the rule cannot go without the text below it changing.
  assert.equal(save('---\n\n# H\n\ntext\n\n- a\n', '', () => []), no);
  // Bytes given as they stand are the caller's, but not past their own end.
  assert.equal(save('text\n\n# H\n', '', (v) => [...v, ['<p>x</p>', null, false, '```\nopen', true]]), no);
  assert.equal(save('text\n\n# H\n', '', (v) => [...v, ['<p>x</p>', null, false, '<!-- @include x -->', true]]), 'text\n\n<!-- @include x -->\n\n# H\n');
});

test('a heading may take an unused name, not one by which a path would come to name another section', () => {
  const md = '# A\n\n1\n\n## X\n\n# B\n\n2\n\n# B\n\n3\n';
  const name = (text) => change(0, (el) => { el.textContent = text; });
  assert.equal(save(md, '/A', name('C')), md.replace('# A', '# C'));
  assert.equal(save(md, '/B@2', name('A')), md.replace('# B\n\n3', '# A\n\n3'));
  assert.equal(save(md, '/A', name('B')), 'edit-read-back');
  assert.equal(save(md, '/B', name('C')), 'edit-read-back');
  assert.equal(save(md, '/B', drop(0)), 'edit-read-back');
  assert.equal(save(md, '/B', () => []), '# A\n\n1\n\n## X\n\n# B\n\n3\n');
  assert.equal(save(md, '', () => [add('<h1>A</h1>')]), 'edit-read-back');
  assert.equal(save(md, '', () => [add('<h1>D</h1>')]), `# D\n\n${md}`);
});

test('a file whose every line ends in CRLF keeps to it, in what is typed as in what is new; one of both keeps what it has', () => {
  const list = add('<ul><li>a</li><li>b</li></ul>'), crlf = (s) => s.replaceAll('\n', '\r\n');
  assert.equal(save(crlf('A\n\nB\n'), '', (v) => [v[0], list, v[1]]), crlf('A\n\n- a\n- b\n\nB\n'));
  assert.equal(save(crlf('a [1]\nb [2]\nc\n'), '', change(0, (el) => el.append('!'))), crlf('a [1]\nb [2]\nc!\n'));
  assert.equal(save(crlf('```\nx\n```\n'), '', change(0, (el) => { el.firstChild.textContent = 'x\n\ny\n'; })), crlf('```\nx\n\ny\n```\n'));
  assert.equal(save(crlf('intro\n\n---\n\n# H\n'), '', drop(0)), crlf('\n---\n\n# H\n'));
  assert.equal(save('A\r\n\r\nB\nb\n', '', change(0, (el) => el.append('!'))), 'A!\r\n\r\nB\nb\n');
  const text = crlf('A\n\nB\n'), run = outline(parseMarkdown(text), text).runs.get('');
  const { text: out, spans } = writeRun(text, run, [list, ['<p>B</p>', 'B', true]], {});
  assert.deepEqual(spans.map((s) => out.slice(...s)), [crlf('- a\n- b'), 'B']);
});

test('a value\'s entry is one block', () => {
  for (const html of ['<p>a</p><p>b</p>', '<p>a</p>b', 'bare', '', '<!-- alone -->', '<!-- c --><p>a</p>']) assert.equal(save('text\n', '', () => [add(html)]), 'edit-unrepresentable', html);
  assert.equal(save('text\n', '', () => [add('\n<p>a</p>\n')]), 'a\n');
  // `writeRun` refuses nothing: bytes that stand are written, each with its span, whatever their HTML.
  const run = outline(parseMarkdown('old\n'), 'old\n').runs.get('');
  for (const html of ['a<p>b</p><p>c</p>', 'bare']) assert.deepEqual(writeRun('old\n', run, [[html, 'old', false, 'new', true]], {}), { text: 'new\n', spans: [[0, 3]] });
});

test('shifted: a list along the path changed length, for the first of a name too', () => {
  const open = (md) => markdownWriter().open(encode(md)).document;
  const one = open('# A\n\n## B\n'), two = open('# A\n\n## B\n\n## B\n'), before = open('# A\n\n# A\n\n## B\n');
  assert.equal(one.shifted('/A/B', two), true);
  assert.equal(two.shifted('/A/B@2', one), true);
  assert.equal(one.shifted('/A/B', before), true);
  assert.equal(one.shifted('/A', two), false);
  assert.equal(one.shifted('/A/B', open('# A\n\n## B\n\n# C\n')), false);
  // One that is gone, or whose parent is, has not moved.
  for (const now of ['# C\n', '# A\n', '# C\n\n## B\n']) assert.equal(one.shifted('/A/B', open(now)), false, now);
});
