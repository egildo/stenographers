// The HTML writer over the Quiet Press and small documents: what each edit changes, in exact bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { htmlWriter, means, outline, writeRun } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decoder = new TextDecoder();

/** The file's text after writing `value` at `path`, or the refusal. */
function written(file, path, edit) {
  const bytes = fs.readFileSync(`${dir}/${file}`);
  const text = decoder.decode(bytes);
  const run = outline(text).get(path);
  const value = edit(run.blocks.map((b) => [means(b.node), text.slice(b.from, b.to), true]), text);
  const result = htmlWriter().open(bytes).document.write(path, value);
  if (!result.ok) return result;
  const { start, end, bytes: out } = result.edit;
  return { text, after: decoder.decode(new Uint8Array([...bytes.subarray(0, start), ...out, ...bytes.subarray(end)])) };
}

test('a paragraph edited changes its own bytes and nothing else', () => {
  const { text, after } = written('quiet-press.html', '/measure', (v) => v.map((b, i) => (i === 1 ? [b[0].replace(/<\/p>$/, ' Added.</p>'), b[1], false] : b)));
  const was = outline(text).get('/measure').blocks[1];
  let head = 0, tail = 0;
  while (text[head] === after[head]) head++;
  while (text.at(-1 - tail) === after.at(-1 - tail)) tail++;
  assert.ok(head >= was.from && text.length - tail <= was.to, 'the change lies inside the paragraph');
  assert.match(after, / Added\.<\/p>/);
});

test('a block inserted takes its neighbours\' indent', () => {
  const { text, after } = written('quiet-press.html', '/measure', (v) => [...v.slice(0, 2), ['<p>Inserted.</p>', null, false], ...v.slice(2)]);
  const run = outline(text).get('/measure');
  const indent = /\s*$/.exec(text.slice(run.blocks[1].to, run.blocks[2].from))[0];
  assert.equal(after, text.slice(0, run.blocks[1].to) + indent + '<p>Inserted.</p>' + text.slice(run.blocks[1].to));
  // Blocks written side by side show that nothing goes between them; one alone shows nothing, and gets a line break.
  const insert = (text) => { const { value, set } = page(text); return set('', [...value(''), ['<p>n</p>', null, false]]); };
  assert.equal(insert('<body><p>1</p><p>2</p></body>'), '<body><p>1</p><p>2</p><p>n</p></body>');
  assert.equal(insert('<body><p>1</p></body>'), '<body><p>1</p>\n<p>n</p></body>');
});

test('of blocks with the same bytes, an entry takes the next one ahead, with its gap', () => {
  const text = '<body><hr>\n<p>1</p>\n<!-- c -->\n<hr>\n<p>2</p></body>', { value, set } = page(text), [, one, hr, two] = value('');
  assert.equal(set('', [one, hr, two]), text.replace('<hr>', ''));
  assert.equal(set('', [two, one]), '<body>\n<!-- c -->\n<p>2</p>\n<p>1</p></body>', 'and one moved back takes the indent');
});

test('a block deleted takes its gap, but a script or comment in the gap stays', () => {
  const { text, after } = written('small.html', '', (v) => v.filter((_, i) => i !== 1));
  const run = outline(text).get('');
  assert.equal(after, text.slice(0, run.blocks[1].from).trimEnd() + text.slice(run.blocks[1].to));
  assert.match(after, /<\/h1>\r\n  <script>var x = 1;<\/script>\r\n  <section/);
});

test('a block unchanged keeps its bytes, whatever HTML the caller reads it as', () => {
  const result = written('small.html', '', (v) => v.map((b, i) => (i === 1 ? ['<p>Il primo paragrafo.</p>', b[1], true] : b)));
  assert.ok(result.after, `written, not refused (${result.code})`);
  assert.equal(result.after, result.text);
});

test('blocks that would not read back as themselves are refused', () => {
  for (const html of ['<td>cell</td>', '<p>one<p>two']) {
    const result = written('small.html', '', (v) => [[html, null, false], ...v]);
    assert.equal(result.code, 'edit-read-back', html);
  }
  const { set } = page('<body><p>1</p><p>2</p></body>');
  assert.equal(set('', [['<p><i>x</p>', null, false], ['<p>2</p>', null, false]]).code, 'edit-read-back', 'an <i> left open runs on into the next block');
  for (const html of ['', '<!-- no block -->', '<p>2</p><p>3</p>']) assert.equal(set('', [['<p>1</p>', null, false], [html, null, false]]).code, 'edit-read-back', html);
});

test('a data block is written as its text, tags and neighbours kept; text that would end its <script> early is refused', () => {
  const bytes = fs.readFileSync(`${dir}/bolletta.html`), text = decoder.decode(bytes);
  const doc = htmlWriter().open(bytes).document;
  const run = outline(text).get('/__beltype-store');
  const was = text.slice(run.from, run.to);
  assert.match(was, /"cliente": "Paola Esempio"/);
  const value = was.replace('"cliente": "Paola Esempio"', '"cliente": "Mario Prova"');
  const result = doc.write('/__beltype-store', value);
  assert.equal(decoder.decode(result.edit.bytes), value);
  const span = doc.locate('/__beltype-store');
  assert.deepEqual([result.edit.start, result.edit.end], [span.start, span.end]);
  assert.equal(decoder.decode(bytes.subarray(span.end, span.end + 9)), '</script>');
  assert.equal(decoder.decode(doc.write('/__beltype-store', was).edit.bytes), was);
  assert.equal(doc.write('/__beltype-store', '{"a": "</script>"}').code, 'edit-read-back');
  assert.equal(decoder.decode(doc.write('/__beltype-store', '{"a": "<\\/script>"}').edit.bytes), '{"a": "<\\/script>"}');
  assert.equal(doc.write('/__beltype-store', ['x']).code, 'edit-unrepresentable');
  assert.ok(!outline(text).get('').blocks.some((b) => b.node.tagName === 'script'), 'the data block is not one of the body\'s blocks');
});

test('a container\'s step is its id, escaped; a paragraph with an id, and an id inside running text, are not containers', () => {
  const runs = outline(fs.readFileSync(`${dir}/small.html`, 'utf8'));
  assert.deepEqual([...runs.keys()], ['', '/a~1b~0c', '/a~1b~0c/interno']);
  assert.equal(htmlWriter().open(fs.readFileSync(`${dir}/small.html`)).document.locate('/testo').code, 'edit-target-absent');
  // A footnote reference, as the trattato writes them: a `<sup>` holding only a link, inside a paragraph.
  const note = outline('<!doctype html><body><p>Testo<sup id="rinvio-1"><a href="#nota-1">1</a></sup>.</p><p id="solo"><span>uno</span></p></body>');
  assert.deepEqual([...note.keys()], ['']);
  assert.deepEqual([...outline('<body><a href="#"><div id="card"><p>x</p></div></a></body>').keys()], ['']);
});

const encoder = new TextEncoder();
const marked = new TextDecoder('utf-8', { ignoreBOM: true });
/** A document given as text: `value` is what a path holds, `set` the text after a write, or the refusal. */
function page(text) {
  const bytes = encoder.encode(text), runs = outline(text), { document } = htmlWriter().open(bytes);
  return {
    paths: [...runs.keys()],
    document,
    value: (path) => runs.get(path).blocks.map((b) => [means(b.node), text.slice(b.from, b.to), true]),
    set(path, value) {
      const { ok, edit, ...refusal } = document.write(path, value);
      return ok ? marked.decode(new Uint8Array([...bytes.subarray(0, edit.start), ...edit.bytes, ...bytes.subarray(edit.end)])) : refusal;
    }
  };
}

test('a last block with no end tag ends with its container, whatever follows the container', () => {
  for (const end of ['</body></html>', '</body>\n</html>\n']) {
    const text = `<!doctype html><body><p>One<p>Two${end}`, { value, set } = page(text), [one, two] = value('');
    assert.equal(set('', [one, two]), text);
    assert.equal(set('', [['<p>Uno</p>', one[1], false], two]), text.replace('<p>One', '<p>Uno</p>'));
    assert.equal(set('', [one, ['<p>Due</p>', two[1], false]]), text.replace('<p>Two', '<p>Due</p>'));
  }
});

test('a list that leaves its end tags out takes a new item, and a moved one', () => {
  const text = '<body>\n<ul id="u">\n<li>a\n<li>b\n</ul>\n</body>', { value, set } = page(text), [a, b] = value('/u'), c = ['<li>c</li>', null, false];
  assert.equal(set('/u', [a, b, c]), text.replace('<li>b\n', '<li>b\n<li>c</li>'));
  assert.equal(set('/u', [a, c, b]), text.replace('<li>b\n', '<li>c</li><li>b\n'));
  assert.deepEqual(page(set('/u', [b, a])).value('/u'), [b, a]);
});

test('an element whose blocks do not lie in order inside it is a block of its parent, not a container', () => {
  // The parser makes the <tbody>, the <colgroup> and the <tr>, and a <p> for the second </p>.
  for (const table of ['<table id="made"><tr><td>12</td></tr></table>', '<table id="made"><col><tbody></tbody></table>', '<table><tbody id="made"><td>12</td></tbody></table>']) {
    const text = `<body>${table}<div id="note"><p>x</p></div></body>`, { paths, document, value, set } = page(text);
    assert.deepEqual(paths, ['', '/note'], table);
    assert.equal(document.locate('/made').code, 'edit-target-absent');
    assert.equal(set('/note', [['<p>y</p>', '<p>x</p>', false]]), text.replace('x', 'y'));
    assert.equal(value('')[0][1], table);
    assert.equal(set('', [['<p>none</p>', table, false], value('')[1]]), text.replace(table, '<p>none</p>'));
    assert.equal(set('', [['<p>x</p></p>', null, false], ...value('')]).code, 'edit-read-back');
  }
  // What follows </body> the parser puts in the body, and what a table cannot hold it puts before the table.
  assert.deepEqual(page('<body><div id="a"><p>1</p></div></body><p>2</p>').paths, ['/a']);
  assert.deepEqual(page('<body><table id="t"><tbody><tr><td>1</td></tr></tbody><div id="x"><p>2</p></div></table></body>').paths, ['/x']);
});

test('a template, a style and a script that holds no data have no path', () => {
  assert.deepEqual(page('<body><template id="a"><p>x</p></template><style id="b"></style><script id="c" src="x.js"></script><script id="d" type="application/json"></script></body>').paths, ['', '/d']);
});

test('a write that reaches outside its container is refused, and is its parent\'s to make', () => {
  const text = '<body><section id="out"><section id="in"><p>1</p></section><section id="by"><p>2</p><!-- n --></section></section><section id="end"><p>3</p></section></body>';
  const { set } = page(text);
  for (const html of ['<p>x</p></section>', '<p>x</p></section></section>', '<b>x', '<p><i>x</p>', '<p>x</p><!--', '<p>x</p><script>']) {
    assert.equal(set('/out/in', [[html, '<p>1</p>', false]]).code, 'edit-read-back', html);
  }
  assert.match(set('/out/in', [['<b>x', '<p>1</p>', false]]).reason, /outside/);
  assert.match(set('/end', [['<p>x</p></section>', '<p>3</p>', false]]).reason, /outside/, 'the end tag left over does no harm, and would stay in the file');
  // A leak already in the file is mended on the parent.
  const leak = '<body><section id="a"><b>1</section><section id="b"><p>2</p></section></body>', at = page(leak);
  assert.match(at.set('/a', [['<p>1</p>', at.value('/a')[0][1], false]]).reason, /outside/);
  assert.equal(at.set('', [['<section id="a"><p>1</p></section>', '<section id="a"><b>1</section>', false], ['<section id="b"><p>2</p></section>', '<section id="b"><p>2</p></section>', false]]), leak.replace('<b>1', '<p>1</p>'));
  assert.equal(set('/out/in', [['<p>x', '<p>1</p>', false]]), text.replace('<p>1</p>', '<p>x'), 'an end tag that may be left out');
});

test('a write that swallows what stands between the blocks is refused, and one that brings a comment is not', () => {
  const text = '<body><p>1</p><script id="data" type="application/json">{}</script><!-- c --><p>2</p></body>', { value, set } = page(text), [one, two] = value('');
  assert.equal(set('', [['<p>x</p><!--', one[1], false], two]).code, 'edit-read-back');
  assert.equal(set('', [['<p>x</p><script>', one[1], false], two]).code, 'edit-read-back');
  assert.equal(set('', [['<!-- new --><p>x</p>', one[1], false], two]), text.replace('<p>1</p>', '<!-- new --><p>x</p>'));
});

test('a byte order mark is counted, and outline reads a text that keeps it', () => {
  const text = '\uFEFF<!doctype html><body><p>Perché</p><p>One</p></body>', { paths, document, value, set } = page(text);
  assert.deepEqual(paths, ['']);
  assert.equal(document.locate('').start, encoder.encode('\uFEFF<!doctype html><body>').length);
  assert.equal(set('', value('')), text);
  assert.equal(set('', [value('')[0], ['<p>Two</p>', '<p>One</p>', false]]), text.replace('One', 'Two'));
});

test('a lone surrogate is refused, in a block and in a data block', () => {
  const { set } = page('<body><p>1</p><script id="d" type="application/json">1</script></body>');
  assert.equal(set('', [['<p>\ud83d</p>', '<p>1</p>', false]]).code, 'edit-unrepresentable');
  assert.equal(set('/d', '"\ud83d"').code, 'edit-unrepresentable');
  // Two low halves side by side, which parse5 throws at.
  assert.equal(set('', [['<p>\ude00\ude00</p>', null, false]]).code, 'edit-unrepresentable');
  assert.equal(set('/d', '"\ude00\ude00"').code, 'edit-unrepresentable');
  assert.match(set('/d', '"\ud83d\ude00"'), /"\u{1f600}"<\/script>/u);
});

test('a data block\'s text that opens a comment and a <script> in it would run past its end tag, and is refused', () => {
  const text = '<body><script id="d" type="application/json">1</script><p>2</p></body>', { set } = page(text);
  assert.equal(set('/d', '"<!--<script>"').code, 'edit-read-back');
  for (const value of ['', '"<!--"', '"<script>"', '"</scriptx"', '"\\u003c!--<script>"', '1\r\n']) assert.equal(set('/d', value), text.replace('>1<', () => `>${value}<`));
});

test('a page nested deeper than any reader follows has no paths, and nothing throws', () => {
  const deep = (n) => `<div id="d">${'<x-x>'.repeat(n)}${'</x-x>'.repeat(n)}</div>`;
  const { document, paths } = page(`<body>${deep(6000)}</body>`);
  assert.deepEqual(paths, []);
  assert.deepEqual(page(`<body><template>${deep(6000)}</template></body>`).paths, []);
  assert.equal(document.locate('').code, 'edit-target-absent');
  assert.equal(page('<body><p>1</p></body>').set('', [[deep(6000), null, false]]).code, 'edit-read-back');
  assert.deepEqual(page(`<body>${deep(500)}</body>`).paths, ['', '/d']);
});

test('whatever blocks go, move or come, each comment and script between them stays once, in its order', () => {
  // mulberry32, seeded.
  let seed = 1;
  const random = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  for (let trial = 0; trial < 500; trial++) {
    let n = 0;
    const gap = () => ['', '\n  ', `\n<!--${n++}-->\n  `, `<script>${n++}</script>`][random(4)];
    const text = `<body>${Array.from({ length: random(7) }, () => gap() + ['<p>a</p>', '<p>b</p>', '<hr>'][random(3)]).join('')}${gap()}</body>`;
    const { value, set } = page(text), blocks = value('').filter(() => random(4));
    for (let moves = random(3); moves--;) blocks.splice(random(blocks.length + 1), 0, blocks.splice(random(blocks.length), 1)[0] ?? ['<p>new</p>', null, false]);
    const after = set('', blocks), between = (t) => t.match(/<!--.*?-->|<script>.*?<\/script>/g);
    assert.deepEqual(between(after), between(text), text);
    assert.deepEqual(page(after).value('').map(([html]) => html), blocks.map(([html]) => html), text);
  }
});

test('a run of twenty thousand blocks turned round is written at once', () => {
  const olds = Array.from({ length: 20_000 }, (_, i) => `<p>${i}</p>`), text = olds.join('');
  let to = 0;
  const run = { from: 0, to: text.length, blocks: olds.map((block) => ({ from: to, to: to += block.length })) };
  const start = performance.now();
  assert.equal(writeRun(text, run, olds.toReversed().map((was) => ['', was, true])).text, olds.toReversed().join(''));
  assert.ok(performance.now() - start < 5000);
});

test('a space that HTML does not collapse is no indent: it stands once, where it stood', () => {
  const at = (text, value) => {
    const bytes = new TextEncoder().encode(text), r = htmlWriter().open(bytes).document.write('/a', value);
    const { start, end, bytes: out } = r.edit;
    return decoder.decode(new Uint8Array([...bytes.subarray(0, start), ...out, ...bytes.subarray(end)]));
  };
  const two = ['<p>two</p>', '<p>two</p>', true], one = ['<p>one</p>', '<p>one</p>', true], fresh = ['<p>New</p>', null, false];
  for (const s of ['\u00a0', '\u2003', '\u202f', '&nbsp;', '&#8195;', '<!-- c -->\u00a0']) {
    const count = (t) => t.split(s).length - 1;
    for (const text of [`<body><main id=a>${s}<p>two</p></main></body>`, `<body><main id=a>\r\n  <p>one</p>${s}\r\n  <p>two</p>\r\n</main></body>`]) {
      const blocks = text.includes('one') ? [one, two] : [two];
      assert.equal(at(text, blocks), text);
      for (const value of [[fresh, ...blocks], [...blocks, fresh], blocks.toReversed(), blocks.slice(1), []]) assert.equal(count(at(text, value)), 1, `${JSON.stringify(text)} ${JSON.stringify(value)}`);
    }
  }
});
