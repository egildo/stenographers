// `make` and `insert`, the plain functions beside the writer by shape: a document made from plain data, and an element
// put into a document's bytes. Read back by `root`, which shares their author, and by readers that do not, where the
// system has them: libxml2's `xmllint --noout`, and Python's `xml.dom.minidom` (run `-I`), which gives every name,
// attribute and text back. buildingSMART's BCF test cases are read where they lie, unzipped in memory by the zip
// member, never copied in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { make, insert, root } from '../src/writer.js';
import { archive, content } from '../../zip/src/writer.js';

const has = (cmd, args) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const xmllint = has('xmllint', ['--version']), python = has('python3', ['-I', '-c', 'import xml.dom.minidom']);
const encoder = new TextEncoder(), decoder = new TextDecoder();
const text = (b) => decoder.decode(b);
const dir = path.resolve(import.meta.dirname, '../fixtures');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xml-make-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
/** A seeded generator (mulberry32): the same seed, the same numbers. */
const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
/** Every element under one, itself first. */
const all = (e) => [e, ...e.children.flatMap(all)];

/** xmllint reads each file and says nothing, or the test is skipped where there is none: a namespace error is said, and exits 0. */
function lint(files) {
  if (!xmllint || !files.length) return;
  for (let i = 0; i < files.length; i += 500) {
    const r = spawnSync('xmllint', ['--noout', ...files.slice(i, i + 500)], { encoding: 'utf8' });
    assert.deepEqual([r.status, r.stderr], [0, ''], 'xmllint');
  }
}
/** What minidom reads: [name, attributes in order, children], text nodes joined. minidom gives `xmlns=""` as None. */
const MINIDOM = `
import json, sys, xml.dom.minidom as m
def tree(e):
    kids = []
    for c in e.childNodes:
        if c.nodeType == c.ELEMENT_NODE: kids.append(tree(c))
        elif c.nodeType in (c.TEXT_NODE, c.CDATA_SECTION_NODE):
            if kids and isinstance(kids[-1], str): kids[-1] += c.data
            else: kids.append(c.data)
    return [e.tagName, [[a.name, a.value or ''] for a in (e.attributes.item(i) for i in range(e.attributes.length))], kids]
print(json.dumps([tree(m.parse(f).documentElement) for f in sys.argv[1:]]))`;
const minidom = (files) => JSON.parse(execFileSync('python3', ['-I', '-c', MINIDOM, ...files], { maxBuffer: 1 << 30 }).toString());
/** The data as minidom gives it: adjacent strings joined, empty ones gone. */
const expected = (e) => [e.name, Object.entries(e.attributes ?? {}), (e.children ?? []).reduce((k, c) => {
  if (typeof c !== 'string') k.push(expected(c));
  else if (c && typeof k.at(-1) === 'string') k[k.length - 1] += c;
  else if (c) k.push(c);
  return k;
}, [])];
/** `out` is `bytes` with one run put in at one place, and at most the one byte `/` taken out. */
function oneInsertion(bytes, out, what) {
  let p = 0, s = 0;
  while (p < bytes.length && bytes[p] === out[p]) p++;
  while (s < bytes.length - p && bytes[bytes.length - 1 - s] === out[out.length - 1 - s]) s++;
  const gone = bytes.length - p - s;
  assert.ok(gone === 0 || (gone === 1 && bytes[p] === 0x2f), `${what}: ${gone} bytes changed`);
}

const BCF = { name: 'Markup', attributes: { 'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance', 'xsi:noNamespaceSchemaLocation': 'markup.xsd' }, children: [
  { name: 'Topic', attributes: { Guid: 'a3e9', TopicType: 'Issue' }, children: [{ name: 'Title', children: ['Più luce'] }, { name: 'Description', children: [''] }] },
  { name: 'Viewpoints', attributes: { Guid: 'b4' }, children: [{ name: 'Viewpoint', children: ['Viewpoint_b4.bcfv'] }] },
] };

test('make: a declaration, an LF, the element on one line; <a/> with no children, <a></a> with empty text', () => {
  assert.equal(text(make(BCF)), '<?xml version="1.0" encoding="UTF-8"?>\n<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="markup.xsd"><Topic Guid="a3e9" TopicType="Issue"><Title>Più luce</Title><Description></Description></Topic><Viewpoints Guid="b4"><Viewpoint>Viewpoint_b4.bcfv</Viewpoint></Viewpoints></Markup>');
  assert.deepEqual(make(BCF), make(structuredClone(BCF)));
  assert.equal(text(make({ name: 'Version', attributes: { VersionId: '3.0' } })), '<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="3.0"/>');
  assert.equal(text(make({ name: 'a', children: [] })).split('\n')[1], '<a/>');
  const r = root(make(BCF));
  assert.equal(r.attributes.get('xsi:noNamespaceSchemaLocation').value, 'markup.xsd');
  assert.equal(r.children[0].children[1].text, '');
  assert.equal(text(make({ name: 'r', attributes: { 'xml:lang': 'it' }, children: ['a', { name: 'b' }, 'c'] })).split('\n')[1], '<r xml:lang="it">a<b/>c</r>');
});

test('make: each escape, by the writer\'s own rules', () => {
  const line = (e) => text(make(e)).slice(39);
  assert.equal(line({ name: 'a', attributes: { v: `& < > " ' \t \n \r ]]>` } }), `<a v="&amp; &lt; > &quot; ' &#9; &#10; &#13; ]]>"/>`);
  assert.equal(line({ name: 'a', children: [`& < > " ' \t \n \r\n ]]> ]] > é 😀`] }), `<a>&amp; &lt; > " ' \t \n &#13;\n ]]&gt; ]] > é 😀</a>`);
  // Adjacent strings are one text: `]]` and `>` given apart are escaped together; an element between keeps them apart.
  assert.equal(line({ name: 'a', children: ['x]]', '>y', '\r', '\n'] }), '<a>x]]&gt;y&#13;\n</a>');
  assert.equal(line({ name: 'a', children: [']]', { name: 'b' }, '>'] }), '<a>]]<b/>></a>');
  const r = root(make({ name: 'a', attributes: { v: `& < > " ' \t \n \r ]]>` }, children: [`& < > " ' \t \n \r\n ]]>`] }));
  assert.equal(r.attributes.get('v').value, `& < > " ' \t \n \r ]]>`);
  assert.equal(r.text, `& < > " ' \t \n \r\n ]]>`);
});

test('make: each refusal, by name', () => {
  const no = (e, type, message) => assert.throws(() => make(e), (x) => x.constructor === type && message.test(x.message), JSON.stringify(e));
  no(null, TypeError, /an element is an object/);
  no('a', TypeError, /an element is an object/);
  no([], TypeError, /an element is an object/);
  no({ name: 1 }, TypeError, /its name a string/);
  for (const a of [[], new Map([['v', '1']]), new Date(), Object.create({ v: '1' }), { [Symbol('v')]: '1' }, Object.defineProperty({}, 'v', { value: '1' })]) {
    no({ name: 'a', attributes: a }, TypeError, /attributes of <a> are a plain object/);
  }
  assert.equal(text(make({ name: 'a', attributes: Object.assign(Object.create(null), { v: '1' }) })).slice(39), '<a v="1"/>');
  no({ name: 'a', attributes: { v: 1 } }, TypeError, /attribute v of <a> is a string, not number/);
  no({ name: 'a', children: 'x' }, TypeError, /children of <a> are an array/);
  no({ name: 'a', children: [1] }, TypeError, /an element is an object/);
  no({ name: 'a', children: [{ name: 'b', children: [null] }] }, TypeError, /an element is an object/);
  for (const n of ['', 'a b', '1a', ':a', 'a:', 'a:b:c', '-a', 'a>', 'a/', '\ud800']) {
    no({ name: n }, RangeError, /is not a name XML writes: a QName/);
    no({ name: 'a', attributes: { [n]: 'v' } }, RangeError, /which is not a name XML writes/);
  }
  for (const [c, u] of [['\0', '0000'], ['\x01', '0001'], ['\x0b', '000B'], ['\x1f', '001F'], ['￾', 'FFFE'], ['￿', 'FFFF']]) {
    no({ name: 'a', children: [`x${c}`] }, RangeError, new RegExp(`text of <a> holds U\\+${u}, a character XML 1.0 does not allow`));
    no({ name: 'a', attributes: { v: c } }, RangeError, new RegExp(`attribute v of <a> holds U\\+${u}`));
  }
  for (const s of ['\ud800', 'a\udfff', '\udc00\ud800']) {
    no({ name: 'a', children: [s] }, RangeError, /text of <a> holds a lone surrogate/);
    no({ name: 'a', attributes: { v: s } }, RangeError, /attribute v of <a> holds a lone surrogate/);
  }
  no({ name: 'p:a' }, RangeError, /prefix of <p:a> is not declared/);
  no({ name: 'a', attributes: { 'p:v': '1' } }, RangeError, /prefix of p:v is not declared/);
  no({ name: 'a', attributes: { 'xmlns:p': 'u', 'xmlns:q': 'u', 'p:v': '1', 'q:v': '2' } }, RangeError, /q:v twice, under another prefix/);
  no({ name: 'a', attributes: { 'xmlns:p': '' } }, RangeError, /a declaration Namespaces in XML 1.0 forbids/);
  no({ name: 'a', attributes: { 'xmlns:xml': 'u' } }, RangeError, /a declaration Namespaces in XML 1.0 forbids/);
  no({ name: 'a', attributes: { 'xmlns:xmlns': 'u' } }, RangeError, /a declaration Namespaces in XML 1.0 forbids/);
  // A prefix declared on an ancestor is in scope; on a sibling it is not.
  assert.ok(make({ name: 'a', attributes: { 'xmlns:p': 'u' }, children: [{ name: 'p:b', attributes: { 'p:v': '1' } }] }));
  no({ name: 'a', children: [{ name: 'b', attributes: { 'xmlns:p': 'u' } }, { name: 'p:c' }] }, RangeError, /prefix of <p:c> is not declared/);
});

// Random trees: names from a pool with non-ASCII and prefixes declared where they are used, attributes and text from
// characters XML escapes and some it does not. Read back by root, by xmllint and by minidom.
const randomTree = (r) => {
  const pick = (s) => s[(r() * s.length) | 0];
  const chars = [...'ab z09&<>"\'\t\n\r]]>éß問😀;#x'], str = () => Array.from({ length: (r() * 12) | 0 }, () => pick(chars)).join('');
  const names = ['a', 'Topic', 'x.y', 'b-c', '_d', 'città', '問題', 'p:e', 'q:f'];
  const element = (depth) => {
    const name = pick(names), attributes = {};
    if (r() < 0.1) attributes.xmlns = pick(['', 'urn:d']);
    if (name.includes(':') || r() < 0.2) attributes[`xmlns:${name.includes(':') ? name[0] : 'p'}`] = pick(['urn:p', 'urn:q', 'http://e.org/%C3%A9']);
    for (let n = (r() * 4) | 0; n > 0; n--) attributes[pick(['v', 'Guid', 'xml:lang', 'w-1', 'ü'])] = str();
    const children = depth > 4 ? [] : Array.from({ length: (r() * 5) | 0 }, () => (r() < 0.4 ? str() : element(depth + 1)));
    return { name, attributes, children };
  };
  return element(0);
};

test('make, fuzzed: 2000 seeded random trees read back by root, xmllint and minidom as the data given', { skip: !xmllint && !python && 'neither xmllint nor python3 on this system: root alone reads them back' }, () => {
  const r = seeded(20261212), files = [], trees = [];
  for (let k = 0; k < 2000; k++) {
    const tree = randomTree(r), b = make(tree);
    assert.equal(root(b).name, tree.name);
    const f = path.join(tmp, `fuzz-${k}.xml`);
    fs.writeFileSync(f, b);
    files.push(f); trees.push(tree);
  }
  lint(files);
  if (python) assert.deepEqual(minidom(files), trees.map(expected));
});

test('insert: before a child, after the last, into an empty element and into <a/>, in the file\'s line ending and indentation', () => {
  const crlf = encoder.encode('<Markup>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Comments/>\r\n    <Viewpoints></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n</Markup>');
  const c = { name: 'Comment', attributes: { Guid: 'c' }, children: ['one\ntwo'] };
  assert.equal(text(insert(crlf, '', c)), '<Markup>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Comments/>\r\n    <Viewpoints></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n  <Comment Guid="c">one\r\ntwo</Comment>\r\n</Markup>');
  assert.equal(text(insert(crlf, '', c, 2)), text(insert(crlf, '', c)));
  assert.equal(text(insert(crlf, '', c, 0)), '<Markup>\r\n  <Comment Guid="c">one\r\ntwo</Comment>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Comments/>\r\n    <Viewpoints></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n</Markup>');
  assert.equal(text(insert(crlf, '/0', { name: 'Priority', children: ['High'] }, 1)), '<Markup>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Priority>High</Priority>\r\n    <Comments/>\r\n    <Viewpoints></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n</Markup>');
  assert.equal(text(insert(crlf, '/0/1', c)), '<Markup>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Comments><Comment Guid="c">one\r\ntwo</Comment></Comments>\r\n    <Viewpoints></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n</Markup>');
  assert.equal(text(insert(crlf, '/0/2', { name: 'ViewPoint' })), '<Markup>\r\n  <Topic Guid="t">\r\n    <Title>T</Title>\r\n    <Comments/>\r\n    <Viewpoints><ViewPoint/></Viewpoints>\r\n  </Topic>\r\n  <Comment/>\r\n</Markup>');
  // After the last, the whitespace before the last; before the first, the whitespace before the first.
  const uneven = encoder.encode('<r>\n <a/>\n    <b/>\n</r>');
  assert.equal(text(insert(uneven, '', { name: 'c' })), '<r>\n <a/>\n    <b/>\n    <c/>\n</r>');
  assert.equal(text(insert(uneven, '', { name: 'c' }, 0)), '<r>\n <c/>\n <a/>\n    <b/>\n</r>');
  assert.equal(text(insert(encoder.encode('<a\n/>'), '', { name: 'b' })), '<a\n><b/></a>');
  assert.equal(text(insert(encoder.encode('<a><!-- c --></a>'), '', { name: 'b' })), '<a><b/><!-- c --></a>');
  // Prefixes in scope where it goes; a default namespace too.
  const ns = encoder.encode('<r xmlns="urn:d" xmlns:p="urn:p"><s/></r>');
  const got = root(insert(ns, '/0', { name: 'p:b', attributes: { 'p:v': '1' } })).children[0].children[0];
  assert.deepEqual([got.ns, got.local, root(insert(ns, '', { name: 'c' })).children[1].ns], ['urn:p', 'b', 'urn:d']);
  for (const out of [insert(crlf, '', c), insert(crlf, '/0/1', c), insert(encoder.encode('<a\n/>'), '', { name: 'b' })]) assert.ok(out instanceof Uint8Array);
});

test('insert: a list is its elements one after the other, each with the white space a single one takes; an empty one changes nothing', () => {
  const doc = encoder.encode('<r>\r\n  <a/>\r\n  <b>\r\n  </b>\r\n</r>');
  const list = [{ name: 'x', attributes: { v: '1' } }, { name: 'y', children: ['é\n😀'] }, { name: 'z' }];
  assert.equal(text(insert(doc, '', list, 1)), '<r>\r\n  <a/>\r\n  <x v="1"/>\r\n  <y>é\r\n😀</y>\r\n  <z/>\r\n  <b>\r\n  </b>\r\n</r>');
  assert.equal(text(insert(doc, '', list)), '<r>\r\n  <a/>\r\n  <b>\r\n  </b>\r\n  <x v="1"/>\r\n  <y>é\r\n😀</y>\r\n  <z/>\r\n</r>');
  assert.equal(text(insert(doc, '/0', list)), '<r>\r\n  <a><x v="1"/><y>é\r\n😀</y><z/></a>\r\n  <b>\r\n  </b>\r\n</r>');
  for (const [p, at] of [['', 0], ['', 1], ['', 2], ['/0', 0], ['/1', 0]]) {
    assert.deepEqual(insert(doc, p, list, at), list.reduce((b, e, i) => insert(b, p, e, at + i), doc), `${p} ${at}`);
    const none = insert(doc, p, [], at);
    assert.deepEqual(none, doc);
    assert.notEqual(none.buffer, doc.buffer);
  }
  // Two prefixes for one name, two scopes: each element is read where it goes.
  const ns = encoder.encode('<r xmlns:p="u"><s xmlns:p="v"/></r>');
  assert.deepEqual(root(insert(ns, '/0', [{ name: 'p:a' }, { name: 'p:b', attributes: { 'xmlns:p': 'w' } }])).children[0].children.map((e) => e.ns), ['v', 'w']);
});

test('insert: each refusal, by name', () => {
  const doc = encoder.encode('<r a="1"><t>text</t><e/><w> </w></r>');
  const no = (f, type, message) => assert.throws(f, (x) => x.constructor === type && message.test(x.message));
  no(() => insert('<r/>', '', { name: 'a' }), TypeError, /the document is a Uint8Array/);
  no(() => insert(doc, 0, { name: 'a' }), TypeError, /a path is a string/);
  no(() => insert(encoder.encode('<r>'), '', { name: 'a' }), SyntaxError, /<r> is not closed/);
  no(() => insert(doc, '/3', { name: 'a' }), RangeError, /no element at "\/3"/);
  no(() => insert(doc, '/@a', { name: 'a' }), RangeError, /no element at "\/@a"/);
  no(() => insert(doc, 'x', { name: 'a' }), RangeError, /no element at "x"/);
  for (const at of [-1, 4, 1.5, NaN, '1']) no(() => insert(doc, '', { name: 'a' }, at), RangeError, /is no position among the 3 child elements of ""/);
  no(() => insert(doc, '/0', { name: 'a' }), RangeError, /"\/0" holds text: an element there would make it mixed content/);
  // A no-break space is text, not whitespace XML skips.
  no(() => insert(encoder.encode('<r><t>&#xA0;</t></r>'), '/0', { name: 'a' }), RangeError, /"\/0" holds text/);
  no(() => insert(doc, '', { name: 'a b' }), RangeError, /not a name XML writes/);
  no(() => insert(doc, '', { name: 'a', children: ['\x01'] }), RangeError, /U\+0001/);
  no(() => insert(doc, '', { name: 'a', attributes: { v: 2 } }), TypeError, /is a string, not number/);
  for (const list of [[null], [{ name: 'a' }, 'text'], [[{ name: 'a' }]], [, { name: 'a' }]]) no(() => insert(doc, '', list), TypeError, /an element is an object/);
  no(() => insert(doc, '', [{ name: 'a' }, { name: 'p:a' }]), RangeError, /it would not read: the prefix of <p:a> is not declared/);
  no(() => insert(doc, '/0', []), RangeError, /"\/0" holds text/);
  no(() => insert(doc, '', { name: 'p:a' }), RangeError, /it would not read: the prefix of <p:a> is not declared/);
  no(() => insert(doc, '', { name: 'a', attributes: { 'xmlns:p': '' } }), RangeError, /forbids/);
  assert.equal(text(insert(doc, '/2', { name: 'a' })), '<r a="1"><t>text</t><e/><w><a/> </w></r>');
});

test('insert into the fixtures: at every position of every element that holds no text, one insertion, read by xmllint', () => {
  const files = [];
  let n = 0;
  for (const file of ['native.ids', 'awkward.ids']) {
    const bytes = fs.readFileSync(path.join(dir, file));
    for (const e of all(root(bytes))) {
      if (!e.children.length && /[^ \t\r\n]/.test(e.text)) continue;
      for (let at = 0; at <= e.children.length; at++) {
        const out = insert(bytes, e.path, { name: 'added', attributes: { v: 'è "1"' }, children: ['a\nb'] }, at), what = `${file} ${e.path} ${at}`;
        oneInsertion(bytes, out, what);
        const f = path.join(tmp, `fixture-${n++}.xml`);
        fs.writeFileSync(f, out);
        files.push(f);
      }
    }
  }
  assert.ok(n > 40, `${n} insertions`);
  lint(files);
});

test('insert into the official BCF markups: at the start and end of every element that holds no text, one insertion, read by xmllint', async (t) => {
  const official = process.env.BCF_OFFICIAL ?? path.resolve(import.meta.dirname, '../../../../bcf-official/Test Cases');
  const zips = fs.existsSync(official) ? fs.readdirSync(official, { recursive: true }).filter((f) => /\.(bcf|bcfzip)$/i.test(f) && !f.split(path.sep).includes('unzipped')).sort().map((f) => path.join(official, f)) : [];
  if (!zips.length) return t.skip(`no BCF test cases at ${official}: set BCF_OFFICIAL to buildingSMART's BCF-XML "Test Cases" folder`);
  const files = [];
  let markups = 0, n = 0;
  for (const z of zips) {
    const bytes = fs.readFileSync(z);
    for (const entry of archive(bytes).entries.filter((x) => x.name.endsWith('markup.bcf'))) {
      const markup = await content(bytes, entry);
      markups++;
      for (const e of all(root(markup))) {
        if (!e.children.length && /[^ \t\r\n]/.test(e.text)) continue;
        for (const at of new Set([0, e.children.length])) {
          const out = insert(markup, e.path, { name: 'Comment', attributes: { Guid: '0b1e' }, children: [{ name: 'Comment', children: ['più & <meno>'] }] }, at);
          oneInsertion(markup, out, `${z} ${entry.name} ${e.path} ${at}`);
          const f = path.join(tmp, `official-${n}.xml`);
          fs.writeFileSync(f, out);
          files.push(f);
          n++;
        }
      }
    }
  }
  if (process.env.BCF_OFFICIAL === undefined) assert.equal(zips.length, 71);
  lint(files);
  t.diagnostic(`${zips.length} files, ${markups} markups, ${n} insertions, each read by xmllint`);
});

test('the oracles are there, or said not to be', (t) => {
  if (!xmllint) t.diagnostic('no xmllint on this system: nothing is read by libxml2');
  if (!python) t.diagnostic('no python3 on this system: nothing is read by minidom');
});
