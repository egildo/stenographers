// The ZIP member against the contract (@stenographers/stenography). Its host lists every entry by path; an entry's
// value is its bytes, which no EditData is, so the host reads each as null and the member writes nothing: the laws
// that need a write are known to fail, each with its reason, and the refusals it can answer are checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '@stenographers/stenography/run';
import { zipWriter, archive } from '../src/writer.js';
import { zip } from './build.js';

const corpus = [
  zip([]),
  zip([{ name: 'markup.bcf', data: '<Markup/>' }, { name: 'a/b~c/', data: '' }, { name: 'snapshot.png', data: 'png', method: 0, descriptor: true }], { comment: 'c' }),
  zip([{ name: 'bcf.version', data: '<Version/>' }], { prefix: 'stub' }),
];
const path = (name) => `/${name.replaceAll('~', '~0').replaceAll('/', '~1')}`;
const read = (bytes) => {
  let a;
  try { a = archive(bytes); } catch { return undefined; }
  const paths = a.entries.map((x) => path(x.name));
  return { paths, at: (p) => (paths.includes(p) ? null : undefined) };
};
const writes = 'an entry holds bytes, which no EditData is, and the writer by shape writes nothing (pack, beside it, writes a whole new zip)';

run({
  writer: zipWriter(),
  features: [],
  corpus,
  read,
  edits: () => [],
  known: { identity: writes, 'read-back': writes, locality: writes, independent: writes, refusal: `${writes}: the suite tries its refusals on an edit, so they are checked in this file` },
}, 'zip');

test('zip, the contract\'s refusals: a wrong type throws, a bad path and an absent entry refuse with their codes, every write is refused', () => {
  const doc = zipWriter().open(corpus[1]).document;
  assert.throws(() => doc.write('/markup.bcf', { not: 'EditData' }), TypeError);
  assert.throws(() => doc.write(42, null), TypeError);
  assert.throws(() => doc.locate(42), TypeError);
  for (const p of ['markup.bcf', '/~2']) assert.equal(doc.write(p, null).code, 'path-malformed');
  assert.equal(doc.locate('/absent').code, 'edit-target-absent');
  assert.equal(doc.write('/absent', null).code, 'edit-target-absent');
  assert.equal(doc.write('/markup.bcf', 'x').code, 'edit-unrepresentable');
  assert.equal(doc.write('', null).code, 'edit-unrepresentable');
  const [, dir] = archive(corpus[1]).entries;
  assert.deepEqual(doc.locate('/a~1b~0c~1'), { ok: true, start: dir.from, end: dir.to });
  assert.deepEqual(doc.locate(''), { ok: true, start: 0, end: corpus[1].length });
  assert.equal(zipWriter().open(new Uint8Array([0xff, 0xfe, 0xfd])).code, 'open-unreadable');
  assert.equal(zipWriter({ limit: 1 }).open(corpus[1]).code, 'open-unreadable');
  assert.deepEqual(['a.bcf', 'a.BCFZIP', 'a.zip', 'markup.bcf.xml'].map(zipWriter().claims), [true, true, true, false]);
});
