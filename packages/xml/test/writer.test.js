// The XML writer over a file in the IDS generator's style and one written by hand: what `root` reads, and what each
// edit changes, in exact bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { xmlWriter, root } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const bytesOf = (file) => fs.readFileSync(`${dir}/${file}`);
const textOf = (file) => decoder.decode(bytesOf(file));
const IDS = 'http://standards.buildingsmart.org/IDS', XS = 'http://www.w3.org/2001/XMLSchema';

/** The text after the edits, all worked out on the same base, or the first refusal. An edit is [path, value]. */
function edited(bytes, ...edits) {
  const doc = xmlWriter().open(bytes).document, splices = [];
  for (const [p, v] of edits) {
    const r = doc.write(p, v);
    if (!r.ok) return r;
    splices.push(r.edit);
  }
  const parts = [];
  let at = 0;
  for (const s of splices.sort((a, b) => a.start - b.start)) { parts.push(bytes.subarray(at, s.start), s.bytes); at = s.end; }
  parts.push(bytes.subarray(at));
  return decoder.decode(Buffer.concat(parts));
}
const after = (file, ...edits) => edited(bytesOf(file), ...edits);
const ofText = (text, ...edits) => edited(encoder.encode(text), ...edits);
/** Every element under one, itself first. */
const all = (e) => [e, ...e.children.flatMap(all)];
const at = (file, p) => all(root(bytesOf(file))).find((e) => e.path === p);

test('every span, sliced from the bytes, is its raw spelling: the BOM is counted', () => {
  for (const file of ['native.ids', 'awkward.ids']) {
    const bytes = bytesOf(file), raw = (from, to) => decoder.decode(bytes.subarray(from, to));
    for (const e of all(root(bytes))) {
      assert.ok(raw(e.from, e.to).startsWith(`<${e.name}`) && raw(e.to - 1, e.to) === '>', `${file} ${e.path}`);
      if (e.content) assert.ok(raw(e.from, e.content.from).endsWith('>') && raw(e.content.to, e.to) === `</${e.name}>`, `${file} ${e.path}`);
      for (const a of e.attributes.values()) assert.ok(/=["']$/.test(raw(e.from, a.from)) && raw(a.from - 1, a.from) === raw(a.to, a.to + 1), `${file} ${a.path}`);
    }
  }
  const title = at('awkward.ids', '/0/0'), ids = root(bytesOf('awkward.ids'));
  assert.equal(decoder.decode(bytesOf('awkward.ids').subarray(title.content.from, title.content.to)), 'Sicurezza strutturale ');
  assert.equal(ids.from, bytesOf('awkward.ids').indexOf('<ids:ids'));
});

test('namespaces: a prefix and a default namespace are the same name; xmlns="" undeclares; the scope answers QNames', () => {
  const a = root(bytesOf('awkward.ids')), n = root(bytesOf('native.ids'));
  assert.deepEqual([a.name, a.ns, a.local], ['ids:ids', IDS, 'ids']);
  assert.deepEqual([n.name, n.ns, n.local], ['ids', IDS, 'ids']);
  const label = at('awkward.ids', '/1/0/1/0/2/0/2/0/0');
  assert.deepEqual([label.name, label.ns, label.local], ['xs:Label', XS, 'Label']);
  assert.equal(label.children[0].ns, null);
  assert.equal(label.attributes.get('xml:lang').value, 'it');
  const restriction = at('native.ids', '/1/0/1/0/2/0');
  assert.equal(restriction.scope.get(restriction.attributes.get('base').value.split(':')[0]), XS);
  assert.equal(n.attributes.has('xmlns:xs'), false);
  assert.equal(n.attributes.get('xsi:schemaLocation').path, '/@xsi:schemaLocation');
});

test('the comment that holds an element makes none; mixed content is read without its text', () => {
  const restriction = at('awkward.ids', '/1/0/1/0/2/0');
  assert.deepEqual(restriction.children.map((e) => e.attributes.get('value')?.value ?? e.name), ['C25/30', 'C30/37', 'xs:annotation']);
  assert.equal(at('awkward.ids', '/1/0/1/0/2/0/2/0').text, undefined);
  const r = root(encoder.encode('<r><d>see <b>x</b> too &amp; more</d></r>'));
  assert.equal(r.children[0].text, undefined);
  assert.equal(r.children[0].children[0].text, 'x');
});

test('values: references, CDATA, line endings, attribute normalization, empty elements', () => {
  assert.equal(at('awkward.ids', '/0/1').text, 'Studio Tagliareni & soci');
  assert.equal(at('awkward.ids', '/0/2').text, 'café@example.org');
  assert.equal(at('awkward.ids', '/0/3').text, 'Every beam above the ground floor\nnames its concrete class <C25/30> or better 😀.');
  assert.equal(at('awkward.ids', '/0/4').text, 'a <b>bold</b> & raw purpose');
  assert.equal(at('awkward.ids', '/0/5').text, 'design');
  const spec = at('awkward.ids', '/1/0').attributes;
  assert.equal(spec.get('instructions').value, 'one tab and a new line');
  assert.equal(spec.get('description').value, 'a > b, and "quoted"');
  assert.equal(at('awkward.ids', '/1/0').text, undefined);
  assert.deepEqual([at('awkward.ids', '/1/0/1/1/0/0').text, at('awkward.ids', '/1/0/1/1/0/0').content], ['', null]);
  assert.equal(at('awkward.ids', '/1/0/1/1/1/0').text, '');
  assert.equal(root(encoder.encode("<?xml version='1.0' encoding='UTF-8'?><?xml-stylesheet href='x'?><a/>")).name, 'a');
});

test('an attribute keeps its quote and escapes that quote only', () => {
  assert.equal(after('native.ids', ['/1/0/@name', 'Doors carry "a" fire rating & it\'s <checked>']),
    textOf('native.ids').replace('name="Doors carry a fire rating"', 'name="Doors carry &quot;a&quot; fire rating &amp; it\'s &lt;checked>"'));
  // After the BOM and the CRLFs, in a single-quoted attribute: the quote is read from the bytes, not from the text.
  assert.equal(after('awkward.ids', ['/1/0/@name', "it's \"più\""]),
    textOf('awkward.ids').replace("name='Beams: concrete class'", "name='it&apos;s \"più\"'"));
});

test('tab, LF and CR in an attribute are written as references, so they read back', () => {
  assert.equal(after('awkward.ids', ['/1/0/@instructions', 'a\tb\nc\r\nd']),
    textOf('awkward.ids').replace('instructions="one\ttab and\r\na new line"', 'instructions="a&#9;b&#10;c&#13;&#10;d"'));
});

test('text escapes &, < and ]]>, writes CR as &#13; and LF as the file\'s line ending', () => {
  assert.equal(after('awkward.ids', ['/0/0', 'x\r\ny\nz & <w> ]]>']),
    textOf('awkward.ids').replace('Sicurezza strutturale </ids:title>', 'x&#13;\r\ny\r\nz &amp; &lt;w> ]]&gt;</ids:title>'));
  assert.equal(after('native.ids', ['/0/0', 'a\nb']), textOf('native.ids').replace('Porte e finestre del piano terra', 'a\nb'));
});

test('two edits in one pass, after the BOM, land at their bytes and touch nothing else', () => {
  assert.equal(after('awkward.ids', ['/0/2', 'naïve@example.org'], ['/1/0/1/0/2/0/0/@value', 'C35/45']),
    textOf('awkward.ids').replace('caf&#233;@example.org', 'naïve@example.org').replace('value="C25/30"', 'value="C35/45"'));
});

test('the value already there answers its old bytes, references and CDATA and comments kept', () => {
  for (const [p, v] of [['/0/2', 'café@example.org'], ['/0/4', 'a <b>bold</b> & raw purpose'], ['/0/5', 'design'], ['/1/0/@instructions', 'one tab and a new line']]) {
    assert.equal(after('awkward.ids', [p, v]), textOf('awkward.ids'));
  }
});

test('accents, wide characters and emoji before an edit, in its own tag too, count their bytes', () => {
  const text = '<!-- è 問 😀 --><r é="è" 問="問" e="😀😀" v="old"><t>più 😀</t><u>old</u></r>';
  assert.equal(ofText(text, ['/@v', 'new 😀'], ['/0', '問'], ['/1', 'new']), '<!-- è 問 😀 --><r é="è" 問="問" e="😀😀" v="new 😀"><t>問</t><u>new</u></r>');
  assert.equal(ofText(`\ufeff${text}`, ['/1', 'new']), text.replace('<u>old', '<u>new'));
});

test('a write proves its place: bytes changed under an open document are refused, not spliced', () => {
  const text = '<r a="one" b="two">\n  <x>one</x>\n  <y>tw</y>\n</r>', at = (k) => encoder.encode(`${' '.repeat(k)}${text}`.padEnd(80));
  for (const p of ['/@a', '/@b', '/0', '/1']) {
    for (const by of [-3, -2, -1, 1, 2, 3]) {
      const bytes = at(3), doc = xmlWriter().open(bytes).document;
      assert.equal(doc.write(p, 'new').ok, true);
      bytes.set(at(3 + by));
      assert.equal(doc.write(p, 'new').ok, false, `${p} moved by ${by}`);
    }
  }
});

test('SVG is this member with a claims for .svg: a path, a style and a label written, the rest kept', () => {
  const w = xmlWriter({ claims: (location) => /\.svg$/i.test(location) });
  assert.deepEqual(['a.svg', 'b.SVG', 'c.xml'].map(w.claims), [true, true, false]);
  const svg = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">
  <defs><style type="text/css">.a > .b { fill: red }</style></defs>
  <path d='M0 0
    L10 10' style="stroke:#000"/><use xlink:href="#a"/><text x="1">più 😀</text>
</svg>`, doc = w.open(encoder.encode(svg)).document;
  const written = (p, v) => { const { start, end, bytes } = doc.write(p, v).edit, b = encoder.encode(svg); return decoder.decode(Buffer.concat([b.subarray(0, start), bytes, b.subarray(end)])); };
  assert.equal(written('/1/@style', 'stroke:"red"'), svg.replace('stroke:#000', 'stroke:&quot;red&quot;'));
  assert.equal(written('/1/@d', 'M1 1'), svg.replace(/M0 0\s+L10 10/, 'M1 1'));
  assert.equal(written('/2/@xlink:href', '#b'), svg.replace('"#a"', '"#b"'));
  assert.equal(written('/0/0', '.a > .b { fill: blue }'), svg.replace('red', 'blue'));
  assert.equal(written('/3', 'meno'), svg.replace('più 😀', 'meno'));
});

test('the root as a leaf', () => {
  assert.equal(ofText('<a n="x">t</a>', ['', 'u<v']), '<a n="x">u&lt;v</a>');
  assert.equal(ofText('<a n="x">t</a>', ['/@n', 'y & "z"']), '<a n="x">t</a>'.replace('"x"', '"y &amp; &quot;z&quot;"'));
});

test('refusals', () => {
  const unreadable = [
    new Uint8Array([0xff, 0xfe, 0xfd]), new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00, 0x2f, 0x00, 0x3e, 0x00]), new Uint8Array(),
    '<?xml version="1.0" encoding="ISO-8859-1"?><a/>', '<?xml version="1.1"?><a/>', '<a/><?xml version="1.0"?>',
    '<!DOCTYPE a [<!ENTITY e "x">]><a/>', '<a>&nbsp;</a>', '<a>&LT;</a>', '<a>&#X41;</a>', '<a>a & b</a>', '<a b="<"/>',
    '<a>&#x110000;</a>', '<a>&#xD800;</a>', '<a>&#0;</a>', '<a>&#xFFFE;</a>',
    '<a></b>', '<a>', '<a/><b/>', 'x<a/>', '<a/>x', '', '<a b="1" b="2"/>', '<p:a/>', '<a p:b="1"/>',
    '<a><!-- open</a>', '<a><![CDATA[open</a>', '<a><?pi open</a>', '<a b="1"/>',
    // A raw character XML 1.0 forbids, in text and in an attribute.
    '<a>x\u0001y</a>', '<a x="\u0001"/>', '<a>\u0000</a>', '<a>￾</a>',
    // Namespace declarations Namespaces in XML 1.0 forbids, and names that are no QName.
    '<p:a xmlns:p="u"><p:b xmlns:p=""/></p:a>', '<a xmlns:="urn:x"/>', '<:a xmlns="urn:d"/>', '<a: xmlns:a="u"/>',
    '<a xmlns:xml="urn:wrong"/>', '<a xmlns:xmlns="urn:x"/>', '<a xmlns:p="http://www.w3.org/XML/1998/namespace"/>',
    '<a xmlns="http://www.w3.org/2000/xmlns/"/>', '<1a/>', '<a;b/>', '<b:c:d xmlns:b="u"/>', '<a 1b="x"/>',
    '<a xmlns:p="u" xmlns:q="u" p:x="1" q:x="2"/>',
    // A DOCTYPE inside or after the root, twice, or with no name.
    '<a><!DOCTYPE b></a>', '<a/><!DOCTYPE b>', '<!DOCTYPE a><!DOCTYPE a><a/>', '<!DOCTYPE><a/>',
    // A DOCTYPE whose tail is not SYSTEM or PUBLIC with its literals, each after white space.
    '<!DOCTYPE a foo><a/>', '<!DOCTYPE a SYSTEM><a/>', '<!DOCTYPE a SYSTEM x><a/>', '<!DOCTYPE a SYSTEM"x"><a/>', '<!DOCTYPE a SYSTEM "x" "y"><a/>', '<!DOCTYPE a SYSTEM \'x"><a/>',
    '<!DOCTYPE a PUBLIC "x"><a/>', '<!DOCTYPE a PUBLIC "x""y"><a/>', '<!DOCTYPE a PUBLIC "{" "y"><a/>', '<!DOCTYPE a public "x" "y"><a/>', '<!DOCTYPE a:b:c><a/>', '<!DOCTYPE a SYSTEM "x" []><a/>',
    // ]]> in text, -- in a comment, a PI with no target or the reserved one.
    '<a>x]]>y</a>', '<a><!-- a -- b --></a>', '<a><!-- a ---></a>', '<a><? x?></a>', '<a><?XML x?></a>',
    // A declaration out of order, with an unknown pseudo-attribute or a bad standalone.
    '<?xml encoding="UTF-8" version="1.0"?><a/>', '<?xml version="1.0" standalone="maybe"?><a/>', '<?xml version="1.0" foo="bar"?><a/>',
    // After a child element, the text is still read: an unknown entity or a bare & is refused there too.
    '<a><b/>&bogus;</a>', '<a><b/>AT&T</a>', '<a><b/>x]]>y</a>',
  ];
  for (const bytes of unreadable) {
    const r = xmlWriter().open(typeof bytes === 'string' ? encoder.encode(bytes) : bytes);
    assert.equal(r.code, 'open-unreadable', JSON.stringify(typeof bytes === 'string' ? bytes : [...bytes]));
  }
  const doc = xmlWriter().open(bytesOf('awkward.ids')).document;
  const table = [
    ['x', 'v', 'path-malformed'], ['/~2', 'v', 'path-malformed'],
    ['/9', 'v', 'edit-target-absent'], ['/@missing', 'v', 'edit-target-absent'], ['/@xmlns:xs', 'v', 'edit-target-absent'],
    ['/1/0/@name/0', 'v', 'edit-target-absent'], ['/stenography-absent/stenography-absent', 'v', 'edit-target-absent'],
    ['/0/0', 1, 'edit-unrepresentable'], ['/0/0', null, 'edit-unrepresentable'], ['/0', 'v', 'edit-unrepresentable'],
    ['', 'v', 'edit-unrepresentable'], ['/1/0/1/1/0/0', 'v', 'edit-unrepresentable'], ['/0/5', 'tender', 'edit-unrepresentable'],
    ['/0/4', 'v', 'edit-unrepresentable'], ['/0/0', 'a\u0000b', 'edit-unrepresentable'], ['/1/0/@name', 'a\ud800b', 'edit-unrepresentable'],
  ];
  for (const [p, v, code] of table) assert.equal(doc.write(p, v).code, code, `${p} ${String(v)}`);
  assert.equal(doc.locate('/9').code, 'edit-target-absent');
  assert.throws(() => doc.write('/0/0', {}), TypeError);
  assert.throws(() => doc.write(42, 'v'), TypeError);
});

test('what XML allows still reads: a full declaration, a DOCTYPE before the root, xml: bound to its own URI', () => {
  for (const text of [
    '<?xml version="1.0" encoding="utf-8" standalone="no" ?><a/>', '<!-- c --><!DOCTYPE a SYSTEM "a.dtd"><?pi x?><a/><!-- c -->',
    '<!DOCTYPE a ><a/>', '<!DOCTYPE\na\tSYSTEM  "a>b[\'c" ><a/>', '<!DOCTYPE a PUBLIC \'-//W3C//DTD X 1.0//EN\' ""><a/>', '<!DOCTYPE p:a PUBLIC "it\'s" \'"\'><a/>',
    '<a xmlns:xml="http://www.w3.org/XML/1998/namespace" xml:lang="it"/>', '<é·-.x _1="v" a-b.c="w"><!----><?x-y?></é·-.x>',
    '<a xmlns:p="u" xmlns:q="v" p:x="1" q:x="2" x="3"/>',
  ]) assert.equal(xmlWriter().open(encoder.encode(text)).ok, true, text);
});

test('a refusal names its cause: the entity, the DTD', () => {
  assert.throws(() => root(encoder.encode('<a>&nbsp;</a>')), /&nbsp;/);
  assert.throws(() => root(encoder.encode('<a>AT&T</a>')), /a bare &/);
  assert.match(xmlWriter().open(encoder.encode('<!DOCTYPE a [<!ENTITY e "x">]><a>&e;</a>')).reason, /internal subset/);
});

test('a deep file opens and is written: nothing recurses', () => {
  const deep = encoder.encode(`${'<a>'.repeat(20000)}x${'</a>'.repeat(20000)}`);
  const doc = xmlWriter().open(deep).document;
  assert.equal(decoder.decode(doc.write('/0'.repeat(19999), 'y').edit.bytes), 'y');
});

test('a hostile file costs what it holds: declarations nested, wide, and nested around many elements', { timeout: 60_000 }, () => {
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const within = (n, inner) => encoder.encode(many(n, (i) => `<a xmlns:p${i}="u">`) + inner + '</a>'.repeat(n));
  const read = {
    'nested to the limit, around many elements': within(256, '<b/>'.repeat(80_000)),
    'nested to the limit, around many that declare': within(255, '<b xmlns:z="u"/>'.repeat(20_000)),
    'wide, each child declaring': encoder.encode(`<r${many(10_000, (i) => ` xmlns:p${i}="u"`)}>${'<a xmlns:q="u"/>'.repeat(10_000)}</r>`),
    'wide, each prefix asked for below the limit': encoder.encode(`<r${many(12_000, (i) => ` xmlns:q${i}="u"`)}>${decoder.decode(within(255, many(12_000, (i) => `<q${i}:b/>`)))}</r>`),
  };
  for (const [what, bytes] of Object.entries(read)) {
    assert.ok(bytes.length > 300_000, `${what}: ${bytes.length} bytes`);
    const started = performance.now();
    assert.equal(xmlWriter().open(bytes).ok, true, what);
    assert.ok(performance.now() - started < 5000, `${what}: ${performance.now() - started} ms`);
  }
  for (const n of [257, 12_000]) assert.match(xmlWriter().open(within(n, '')).reason, /declarations nested more than 256 deep/);
});

test('a scope answers by its own declarations, then those above, asked before or not', () => {
  const r = root(encoder.encode('<r xmlns="d" xmlns:p="1"><a><b xmlns="" xmlns:p="2" xmlns:q="3"><c/></b></a><s/></r>')), [a, s] = r.children, b = a.children[0], c = b.children[0];
  for (let k = 0; k < 2; k++) {
    assert.deepEqual([r, a, s, b, c].map((e) => ['', 'p', 'q', 'xml', 'none'].map((p) => e.scope.get(p))), [r, a, s].map(() => ['d', '1', undefined, 'http://www.w3.org/XML/1998/namespace', undefined]).concat([b, c].map(() => ['', '2', '3', 'http://www.w3.org/XML/1998/namespace', undefined])));
  }
  assert.equal(root(encoder.encode('<a/>')).scope.get(''), undefined);
});

test('the bytes of a write are its own, even when the value is unchanged and the file is a Buffer', () => {
  const buf = Buffer.from('<a>x</a>'), r = xmlWriter().open(buf).document.write('', 'x');
  r.edit.bytes[0] = 0x5a;
  assert.equal(buf.toString(), '<a>x</a>');
});

test('locate answers an element whole and an attribute inside its quotes', () => {
  const bytes = encoder.encode('<a n="x">t</a>'), doc = xmlWriter().open(bytes).document;
  assert.deepEqual(doc.locate(''), { ok: true, start: 0, end: 14 });
  assert.deepEqual(doc.locate('/@n'), { ok: true, start: 6, end: 7 });
});

test('claims', () => {
  const w = xmlWriter();
  assert.deepEqual(['a.ids', 'b.XML', 'c.ifc'].map(w.claims), [true, true, false]);
});
