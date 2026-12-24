// The EXPRESS writer: a name over its old bytes, an attribute's or an enumeration item's, in exact bytes, and every
// refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { expressWriter } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decoder = new TextDecoder();
const bytesOf = (file) => fs.readFileSync(`${dir}/${file}`);
const textOf = (file) => decoder.decode(bytesOf(file));

/** The text after the edits, all worked out on the same base, or the first refusal. An edit is [path, value]. */
function after(file, ...edits) {
  const bytes = bytesOf(file), doc = expressWriter().open(bytes).document, splices = [];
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
const code = (file, p, v) => after(file, [p, v]).code;

test('an attribute\'s name and an item\'s, written over their bytes alone', () => {
  assert.equal(after('native.exp', ['/LibShelf/1', 'SlotCount'], ['/LibShelfTypeEnum/1', 'STANDING']),
    textOf('native.exp').replace('\tSlots :', '\tSlotCount :').replace(',FREESTANDING', ',STANDING'));
  // A name list: each name is its own path, and the CRLF and lower case around it stay.
  assert.equal(after('awkward.exp', ['/Thing/1', 'Total']), textOf('awkward.exp').replace('Count, Weight :', 'Total, Weight :'));
});

test('a byte order mark is passed over and counted', () => {
  const marked = Buffer.concat([Buffer.of(0xef, 0xbb, 0xbf), bytesOf('native.exp')]), doc = expressWriter().open(marked).document, { edit } = doc.write('/LibBook/1', 'Leaves');
  const text = (from, to) => decoder.decode(marked.subarray(from, to));
  assert.equal(text(edit.start, edit.end), 'Pages');
  const whole = doc.locate('');
  assert.match(text(whole.start, whole.end), /^SCHEMA LIBRARY1;[\s\S]*END_SCHEMA;$/);
  for (const t of ['\ufeff', '\ufeff\ufeffSCHEMA s; END_SCHEMA;', 'SCHEMA s; \ufeffEND_SCHEMA;']) assert.equal(expressWriter().open(new TextEncoder().encode(t)).code, 'open-unreadable'); // one, and at the start
});

test('the name already there answers its old bytes, which are its own', () => {
  const bytes = bytesOf('awkward.exp'), doc = expressWriter().open(bytes).document;
  for (const p of ['/Plant/0', '/SoilEnum/2', '/Climber/0']) {
    const { edit } = doc.write(p, decoder.decode(bytes.subarray(doc.locate(p).start, doc.locate(p).end)));
    assert.deepEqual(Buffer.from(edit.bytes), bytes.subarray(edit.start, edit.end));
    assert.notEqual(edit.bytes.buffer, bytes.buffer);
  }
});

test('locate: the schema, a declaration whole, a name', () => {
  const text = textOf('native.exp'), doc = expressWriter().open(bytesOf('native.exp')).document;
  const raw = (p) => { const r = doc.locate(p); return text.slice(r.start, r.end); };
  assert.match(raw(''), /^SCHEMA LIBRARY1;[\s\S]*END_SCHEMA;$/);
  assert.match(raw('/LibBook'), /^ENTITY LibBook\n[\s\S]*END_ENTITY;$/);
  assert.match(raw('/LibHolderSelect'), /^TYPE LibHolderSelect = SELECT[\s\S]*END_TYPE;$/);
  assert.equal(raw('/LibBook/1'), 'Pages');
  assert.equal(raw('/LibShelfTypeEnum/3'), 'NOTDEFINED');
});

test('refusals', () => {
  assert.equal(code('native.exp', 'LibBook', 'X'), 'path-malformed');
  assert.equal(code('native.exp', '/LibBook/~2', 'X'), 'path-malformed');
  assert.equal(code('native.exp', '/LibBook/2', 'X'), 'edit-target-absent'); // a derived attribute has no path
  assert.equal(code('native.exp', '/LIBBOOK/0', 'X'), 'edit-target-absent'); // a path names as written
  assert.equal(code('native.exp', '/LibBook/0/0', 'X'), 'edit-target-absent');
  assert.equal(code('native.exp', '/LibBook', 'LibVolume'), 'edit-unrepresentable');
  assert.equal(code('native.exp', '', 'X'), 'edit-unrepresentable');
  for (const v of ['', '1st', 'two words', '_x', 'Pagés', 'SELECT', 'end_entity', '\ud800', 5, 1n, null, ['Pages'], [1n], new Map([['Pages', 1n]])]) assert.equal(code('native.exp', '/LibBook/1', v), 'edit-unrepresentable', String(v));
  assert.equal(code('awkward.exp', '/Climber/0', 'Bed'), 'edit-unrepresentable'); // a redeclaration: renamed where it is declared
  // Read back: a name twice in one scope, a name inherited already, a name an inverse or a redeclaration uses.
  assert.equal(code('native.exp', '/LibBook/1', 'StandsOn'), 'edit-read-back');
  assert.equal(code('native.exp', '/LibBook/1', 'name'), 'edit-read-back');
  assert.equal(code('native.exp', '/LibBook/0', 'RestsOn'), 'edit-read-back');
  assert.equal(code('awkward.exp', '/Plant/5', 'Bed2'), 'edit-read-back');
  assert.equal(code('awkward.exp', '/SoilEnum/0', 'sand'), 'edit-read-back');
  assert.equal(code('awkward.exp', '/Thing/2', 'Mass'), 'edit-read-back'); // Climber derives SELF\Thing.Weight
  const doc = expressWriter().open(bytesOf('native.exp')).document;
  assert.throws(() => doc.write(5, 'X'), TypeError);
  assert.throws(() => doc.write('/LibBook/1', { name: 'X' }), TypeError);
  assert.throws(() => doc.write('/LibBook/1', [, 'X']), TypeError); // a hole is no value
  assert.equal(doc.locate('/Nowhere').code, 'edit-target-absent');
  for (const bytes of ['', 'ISO-10303-21;', 'SCHEMA s; ENTITY e;', '\x00\xff'].map((t) => new TextEncoder().encode(t))) assert.equal(expressWriter().open(bytes).code, 'open-unreadable');
});

test('claims', () => {
  assert.equal(expressWriter().claims('IFC4_ADD2_TC1.exp'), true);
  assert.equal(expressWriter().claims('schema.EXP'), true);
  assert.equal(expressWriter().claims('model.ifc'), false);
  assert.equal(expressWriter({ claims: () => true }).claims('x'), true);
});
