// The zip reader over archives built byte by byte: what `archive` reads, what `content` gives, and every refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { archive, content } from '../src/writer.js';
import { entry, end, zip } from './build.js';

const text = (b) => Buffer.from(b).toString();
const refused = (bytes, reason, options) => assert.throws(() => archive(bytes, options), (e) => e instanceof SyntaxError && reason.test(e.message), String(reason));
const rejected = (bytes, x, reason) => assert.rejects(content(bytes, x), (e) => e instanceof SyntaxError && reason.test(e.message), String(reason));
/** The bytes with `k` bytes at `at` set to `value`, little-endian. */
const patched = (bytes, at, value, k = 2) => { const b = Buffer.from(bytes); b.writeUIntLE(value, at, k); return new Uint8Array(b); };
const files = [
  { name: 'markup.bcf', data: '<Markup>più</Markup>' },
  { name: 'stored.txt', data: 'as it is', method: 0 },
  { name: 'topic/', data: '' },
  { name: 'empty', data: '' },
  { name: 'descriptor.xml', data: '<a/>'.repeat(50), descriptor: true },
  { name: 'bare.xml', data: 'no signature', descriptor: 'bare' },
];
const sample = zip(files, { comment: 'a comment PK\x05\x06 with the signature in it' });

test('the entries, in the central directory order, with their spans: local header, name, data, descriptor, central record', async () => {
  const a = archive(sample);
  assert.deepEqual(a.entries.map((x) => [x.name, x.directory, x.method, x.size]), [['markup.bcf', false, 8, 21], ['stored.txt', false, 0, 8], ['topic/', true, 8, 0], ['empty', false, 8, 0], ['descriptor.xml', false, 8, 200], ['bare.xml', false, 8, 12]]);
  for (const x of a.entries) {
    assert.equal(text(sample.subarray(x.at.name.from, x.at.name.to)), x.name);
    assert.equal(text(sample.subarray(x.at.central.from + 46, x.at.central.from + 46 + x.name.length)), x.name);
    assert.deepEqual([x.from, x.at.local.to, x.at.data.to - x.at.data.from], [x.at.local.from, x.at.data.from, x.compressed]);
    assert.equal(x.to, (x.at.descriptor ?? x.at.data).to);
    assert.equal(text(sample.subarray(x.from, x.from + 2)) + text(sample.subarray(x.at.central.from, x.at.central.from + 2)), 'PKPK');
  }
  assert.deepEqual(a.entries.map((x) => x.at.descriptor && x.at.descriptor.to - x.at.descriptor.from), [null, null, null, null, 16, 12]);
  assert.deepEqual([a.central.from, a.central.to, a.end.to], [a.entries.at(-1).to, a.end.from, sample.length]);
  assert.deepEqual(await Promise.all(a.entries.map(async (x) => text(await content(sample, x)))), files.map((f) => f.data));
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.entries) && a.entries.every((x) => Object.isFrozen(x) && Object.isFrozen(x.at) && Object.isFrozen(x.at.data)));
});

test('an entry\'s bytes are its own: changing them changes not the zip', async () => {
  // Stored, where the data is the zip's own; and out of a Buffer, whose `slice` is a view.
  for (const bytes of [new Uint8Array(sample), Buffer.from(sample)]) {
    const got = await content(bytes, archive(bytes).entries[1]);
    got.fill(0);
    assert.deepEqual(new Uint8Array(bytes), sample);
  }
});

test('an empty archive; data prepended to the zip counted in every offset; a comment that holds the end record\'s signature, or a second end record', async () => {
  assert.deepEqual(archive(zip([])).entries, []);
  const z = zip([{ name: 'a.txt', data: 'after a prefix' }], { prefix: 'MZ a self-extractor\'s stub' }), x = archive(z).entries[0];
  assert.equal(x.from, 'MZ a self-extractor\'s stub'.length);
  assert.equal(text(await content(z, x)), 'after a prefix');
  assert.equal(archive(zip([{ name: 'a', data: 'b' }], { comment: 'PK\x05\x06' })).entries[0].name, 'a');
  refused(zip([{ name: 'a', data: 'b' }], { comment: `${'x'.repeat(10)}PK\x05\x06${'\0'.repeat(18)}` }), /two end records/);
});

test('names: bit 11 set reads UTF-8, clear reads code page 437, and none is normalised', () => {
  const names = archive(zip([{ name: 'città/è.png' }, { name: '\x82t\xe9\x80\xff', utf8: false }, { name: '../../etc/passwd' }, { name: '/abs\\back' }])).entries.map((x) => x.name);
  assert.deepEqual(names, ['città/è.png', 'étΘÇ\u00a0', '../../etc/passwd', '/abs\\back']);
  const bad = zip([{ name: 'ab' }]), at = archive(bad).entries[0];
  refused(patched(patched(bad, at.at.name.from, 0xff, 1), at.at.central.from + 46, 0xff, 1), /flagged UTF-8 and is not/);
});

test('refused: what is not a zip, and a zip cut at any byte, from the end or from the start', () => {
  for (const b of [new Uint8Array(), new TextEncoder().encode('<Markup/>'), new Uint8Array(100)]) refused(b, /not a zip/);
  for (let k = 0; k < sample.length; k++) {
    assert.throws(() => archive(sample.subarray(0, k)), SyntaxError, `cut at ${k}`);
    if (k) assert.throws(() => archive(sample.subarray(k)), SyntaxError, `${k} cut from the start`);
  }
  refused(new Uint8Array([...sample, 0]), /no end of central directory/);
});

test('refused: encryption, a method other than 0 and 8, zip64, several disks', () => {
  const z = zip([{ name: 'a', data: 'x' }]), x = archive(z).entries[0], c = x.at.central.from, e = archive(z).end.from;
  for (const bit of [1, 0x40, 0x2000]) refused(patched(patched(z, c + 8, 0x800 | bit), x.from + 6, 0x800 | bit), /encrypted/);
  refused(patched(patched(z, c + 10, 12), x.from + 8, 12), /compression method 12/);
  refused(patched(z, c + 24, 0xffffffff, 4), /zip64 entry/);
  refused(patched(z, e + 12, 0xffffffff, 4), /zip64 archive/);
  const locator = Buffer.alloc(20); locator.writeUInt32LE(0x07064b50, 0);
  refused(new Uint8Array(Buffer.concat([z.subarray(0, e), locator, z.subarray(e)])), /zip64 archive/);
  refused(patched(z, e + 4, 1), /several disks/);
  refused(patched(z, e + 8, 0), /several disks/);
  refused(patched(z, c + 34, 1), /another disk/);
});

test('refused: a local header that disagrees with its central record, a data descriptor that does', async () => {
  const z = zip([{ name: 'ab', data: 'xyz' }]), x = archive(z).entries[0], c = x.at.central.from;
  refused(patched(z, x.from + 8, 0), /disagrees/);
  refused(patched(z, x.from + 6, 0x808), /disagrees/);
  refused(patched(z, x.from + 14, 1, 4), /disagrees/);
  refused(patched(z, x.at.name.from, 0x41, 1), /disagrees/);
  refused(patched(z, c + 42, 1, 4), /no local header/);
  const d = zip([{ name: 'ab', data: 'xyz', descriptor: true }]), y = archive(d).entries[0];
  refused(patched(d, y.at.descriptor.from + 8, 99, 4), /data descriptor/);
  const half = zip([{ name: 'ab', data: 'xyz', descriptor: true }]);
  refused(patched(half, archive(half).entries[0].from + 14, 1, 4), /disagrees/);
  // Info-ZIP's zip writing to a pipe zeroes the local CRC and compressed size but keeps the size: that is read.
  const piped = patched(half, archive(half).entries[0].from + 22, 3, 4), p = archive(piped).entries[0];
  assert.equal(text(await content(piped, p)), 'xyz');
  refused(patched(piped, p.from + 22, 4, 4), /disagrees/);
  refused(patched(piped, p.from + 22, 0xffffffff, 4), /zip64/);
});

test('refused: a declared size over the limit, a stored size that is not its size, a name twice, overlapping entries, a broken central directory', () => {
  const z = zip([{ name: 'a', data: 'x'.repeat(1000) }]);
  refused(z, /declares 1000 bytes, more than the 999 allowed/, { limit: 999 });
  assert.equal(archive(z, { limit: 1000 }).entries[0].size, 1000);
  const s = zip([{ name: 'a', data: 'xy', method: 0 }]), x = archive(s).entries[0];
  refused(patched(patched(s, x.at.central.from + 24, 1, 4), x.from + 22, 1, 4), /stored, with a compressed size/);
  refused(zip([{ name: 'same' }, { name: 'same' }]), /"same": a name the archive holds twice/);
  // An entry whose data holds another's local header whole: two names over the same bytes.
  const inner = entry({ name: 'b', data: 'b'.repeat(100) }), outer = entry({ name: 'a', data: inner.local, method: 0 });
  const b = Buffer.from(inner.central); b.writeUInt32LE(30 + 1, 42);
  const cd = Buffer.concat([outer.central, b]);
  refused(new Uint8Array(Buffer.concat([outer.local, cd, end(2, cd.length, outer.local.length)])), /"a" overlaps "b"/);
  const e = archive(z).end.from;
  refused(patched(z, e + 10, 2), /several disks/);
  refused(patched(patched(z, e + 8, 2), e + 10, 2), /cut short in central record 1|no signature/);
  refused(patched(patched(z, e + 8, 0), e + 10, 0), /0 records end at byte \d+, not where it does/);
  refused(patched(z, archive(z).entries[0].at.central.from + 30, 1), /1 records end at byte \d+, not where it does/);
  refused(patched(z, e + 12, e + 1, 4), /not where the end record says/);
  refused(patched(z, e + 16, archive(z).central.from + 1, 4), /not where the end record says/);
});

test('content: a zip bomb stops at its declared size; too few bytes, data that does not inflate and a wrong CRC are refused', async () => {
  // 64 MiB of zeros deflate to about 64 KiB: declared as 10 bytes, inflating stops at the first chunk past them.
  const big = entry({ name: 'bomb', data: 'x' }), body = deflateRawSync(Buffer.alloc(64 * 2 ** 20));
  const local = Buffer.concat([big.local.subarray(0, 34), body]), central = Buffer.from(big.central);
  for (const [h, at] of [[local, 18], [central, 20]]) { h.writeUInt32LE(body.length, at); h.writeUInt32LE(10, at + 4); }
  const bomb = new Uint8Array(Buffer.concat([local, central, end(1, central.length, local.length)]));
  const started = performance.now();
  await rejected(bomb, archive(bomb).entries[0], /inflates to more than the 10 bytes it declares/);
  assert.ok(performance.now() - started < 2000);
  const z = zip([{ name: 'a', data: 'hello hello hello' }, { name: 's', data: 'stored', method: 0 }]), [a, s] = archive(z).entries;
  await rejected(z, { ...a, size: a.size + 1, at: a.at }, /inflates to 17 bytes, not the 18/);
  await rejected(patched(z, a.at.data.from, 0xff, 1), a, /does not inflate|CRC/);
  await rejected(patched(z, s.at.data.from, 0x53, 1), s, /CRC-32 does not match/);
  await rejected(z, { ...a, crc: a.crc ^ 1 }, /CRC-32 does not match/);
});
