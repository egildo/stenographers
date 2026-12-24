// `pack` writes a zip: read back by `archive` and `content`, and, since the reader and the writer share an author, by
// readers that do not: Info-ZIP's `unzip` (`-t`, `-Z`, `-p`) and Python's `zipfile`, where the system has them. Apple's
// `unzip` shows a name that is not ASCII as `?`s whatever its bit 11 says, so its names are checked only where they are
// ASCII; Python's are checked all. CRC-32s and digests on this side are node:zlib's and node:crypto's, test code only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archive, content, pack } from '../src/writer.js';
import { zip } from './build.js';

const has = (cmd, args) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; } };
const unzip = has('unzip', ['-v']), python = has('python3', ['-I', '-c', 'import zipfile']);
const bytes = (s) => new TextEncoder().encode(s);
const sha = (b) => createHash('sha256').update(b).digest('hex');
/** A seeded generator (mulberry32): the same seed, the same numbers. */
const seeded = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const noise = (n, random) => Uint8Array.from({ length: n }, () => (random() * 256) | 0);
/** What `archive` and `content` read back: `[name, bytes]` in order. */
const readBack = async (z) => Promise.all(archive(z).entries.map(async (e) => [e.name, Buffer.from(await content(z, e))]));
const given = (entries) => entries.map((e) => [e.name, Buffer.from(e.bytes ?? [])]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-pack-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));

const random = seeded(1);
const text = Array.from({ length: 4 * 2 ** 16 }, (_, i) => `<Comment Guid="${i}">riga ${i % 97}</Comment>\n`).join('').slice(0, 4 * 2 ** 20);
const archives = {
  ascii: [{ name: 'bcf.version', bytes: bytes('<Version VersionId="2.1"/>') }, { name: 'markup.bcf', bytes: bytes('<Markup/>'.repeat(20)) }],
  accented: [{ name: 'città/' }, { name: 'città/perché è.txt', bytes: bytes('più') }, { name: 'Ünïcödé.bcf', bytes: bytes('x') }],
  cjk: [{ name: '問題/' }, { name: '問題/視点.bcfv', bytes: bytes('<VisualizationInfo/>') }, { name: '스냅샷.png', bytes: noise(500, random) }],
  nested: [{ name: 'a/' }, { name: 'a/b/' }, { name: 'a/b/c/' }, { name: 'a/b/c/d.txt', bytes: bytes('deep '.repeat(40)) }, { name: 'a/e.txt', bytes: bytes('e') }],
  empty: [{ name: 'empty', bytes: new Uint8Array() }, { name: 'dir/', bytes: new Uint8Array() }],
  large: [{ name: 'large.xml', bytes: bytes(text) }],
  incompressible: [{ name: 'noise.bin', bytes: noise(300_000, random) }],
  many: Array.from({ length: 400 }, (_, i) => ({ name: `${String(i).padStart(3, '0')}/markup.bcf`, bytes: bytes(`<Markup n="${i}"/>`.repeat(i % 7)) })),
};

test('pack, round trip: archive and content read back the same names in the same order and the same bytes', async () => {
  for (const [what, entries] of Object.entries(archives)) assert.deepEqual(await readBack(await pack(entries)), given(entries), what);
});

test('pack: deflated where smaller, else stored; bit 11 set only where a name is not ASCII; made by 2.0 on MS-DOS, a directory DOS\'s; the same entries give the same bytes', async () => {
  const at = async (entries) => archive(await pack(entries)).entries;
  assert.deepEqual((await at(archives.large))[0].method, 8);
  assert.ok((await at(archives.large))[0].compressed < archives.large[0].bytes.length / 4);
  assert.deepEqual((await at(archives.incompressible))[0].method, 0);
  assert.deepEqual((await at(archives.empty)).map((e) => [e.method, e.compressed, e.directory]), [[0, 0, false], [0, 0, true]]);
  assert.deepEqual((await at(archives.accented)).map((e) => e.flags), [0x800, 0x800, 0x800]);
  assert.deepEqual((await at(archives.ascii)).map((e) => e.flags), [0, 0]);
  // Made by 2.0 on MS-DOS (the high byte 0), and so DOS's external attributes: the directory bit on a directory, nothing on a file.
  const z = await pack(archives.empty), central = (e, i, n) => z.subarray(e.at.central.from + i, e.at.central.from + i + n).reduce((v, b, k) => v + b * 2 ** (8 * k), 0);
  assert.deepEqual(archive(z).entries.map((e) => [e.name, central(e, 4, 2), central(e, 38, 4)]), [[archives.empty[0].name, 20, 0], [archives.empty[1].name, 20, 0x10]]);
  for (const entries of Object.values(archives)) assert.deepEqual(await pack(entries), await pack(entries));
  // A directory's bytes may be left out, or given empty: the same zip.
  assert.deepEqual(await pack([{ name: 'd/' }]), await pack([{ name: 'd/', bytes: new Uint8Array() }]));
});

test('pack: a time written only when given, to the even second below, in UTC; else the DOS epoch', async () => {
  const z = await pack([{ name: 'a', bytes: bytes('a'), modified: new Date('2026-12-10T23:59:59Z') }, { name: 'b', bytes: bytes('b') }]);
  const [a, b] = archive(z).entries, dos = (e) => [z[e.at.central.from + 12] | (z[e.at.central.from + 13] << 8), z[e.at.central.from + 14] | (z[e.at.central.from + 15] << 8)];
  assert.deepEqual(dos(a), [(23 << 11) | (59 << 5) | 29, (46 << 9) | (12 << 5) | 10]);
  assert.deepEqual(dos(b), [0, (1 << 5) | 1]);
  assert.deepEqual(z.subarray(a.from + 10, a.from + 14), z.subarray(a.at.central.from + 12, a.at.central.from + 16));
  assert.equal(archive(await pack([{ name: 'a', bytes: bytes('a'), modified: new Date('2107-12-31T23:59:58Z') }])).entries.length, 1);
});

test('pack refuses: wrong types, bad names, a name twice, a directory with bytes, a time out of range, the limit, zip64', async () => {
  const refused = (entries, kind, reason, options) => assert.rejects(pack(entries, options), (e) => e instanceof kind && reason.test(e.message), `${kind.name} ${reason}`);
  const b = bytes('x');
  await refused('a', TypeError, /an array/);
  await refused([null], TypeError, /a name is a string/);
  await refused([{ name: 1, bytes: b }], TypeError, /a name is a string/);
  await refused([{ name: 'a' }], TypeError, /"a": its bytes are a Uint8Array/);
  await refused([{ name: 'a', bytes: [1] }], TypeError, /its bytes are a Uint8Array/);
  await refused([{ name: 'a', bytes: b.buffer }], TypeError, /its bytes are a Uint8Array/);
  await refused([{ name: 'a', bytes: b, modified: '2026-01-01' }], TypeError, /its time is a Date/);
  await refused([{ name: '', bytes: b }], RangeError, /an empty name/);
  await refused([{ name: 'a\\b', bytes: b }], RangeError, /backslash/);
  await refused([{ name: 'a\0b', bytes: b }], RangeError, /NUL/);
  for (const name of ['/etc/passwd', '/', 'C:/x', 'c:x']) await refused([{ name, bytes: b }], RangeError, /an absolute name/);
  for (const name of ['..', '../a', 'a/../b', 'a/..', 'a/../']) await refused([{ name, bytes: b }], RangeError, /a "\.\." step/);
  await refused([{ name: 'a\ud800', bytes: b }], RangeError, /lone surrogate/);
  await refused([{ name: 'é'.repeat(32768), bytes: b }], RangeError, /a name of 65536 bytes, more than a zip's 65535/);
  assert.equal(archive(await pack([{ name: 'x'.repeat(0xffff), bytes: b }])).entries[0].name.length, 0xffff);
  await refused([{ name: 'a', bytes: b }, { name: 'b', bytes: b }, { name: 'a', bytes: b }], RangeError, /"a": a name given twice/);
  assert.equal(archive(await pack([{ name: 'a', bytes: b }, { name: 'A', bytes: b }, { name: 'a/' }, { name: '..a', bytes: b }, { name: 'a..', bytes: b }])).entries.length, 5);
  await refused([{ name: 'd/', bytes: b }], RangeError, /"d\/": a directory, holding bytes/);
  await refused([{ name: 'a', bytes: b, modified: new Date('1979-12-31T23:59:59Z') }], RangeError, /1979: a zip's time is from 1980 to 2107/);
  await refused([{ name: 'a', bytes: b, modified: new Date('2108-01-01T00:00:00Z') }], RangeError, /2108/);
  await refused([{ name: 'a', bytes: b, modified: new Date(NaN) }], RangeError, /NaN/);
  await refused([{ name: 'a', bytes: new Uint8Array(6) }, { name: 'b', bytes: new Uint8Array(5) }], RangeError, /"b": the entries hold more than the 10 bytes allowed/, { limit: 10 });
  assert.equal(archive(await pack([{ name: 'a', bytes: new Uint8Array(6) }, { name: 'b', bytes: new Uint8Array(4) }], { limit: 10 })).entries.length, 2);
  await refused([{ name: 'big', bytes: new Uint8Array(257 * 2 ** 20) }], RangeError, /268435456 bytes allowed/);
  await refused(Array.from({ length: 0xffff }, (_, i) => ({ name: `${i}/` })), RangeError, /65535 entries, which zip64 would need/, { limit: Infinity });
  assert.equal(archive(await pack(Array.from({ length: 0xfffe }, (_, i) => ({ name: `${i}/` })))).entries.length, 0xfffe);
});

test('pack, against Info-ZIP\'s unzip: -t finds no error, -Z the names, sizes, CRCs and methods, -p the bytes', { skip: !unzip && 'no unzip on this system' }, async () => {
  for (const [what, entries] of Object.entries(archives)) {
    const f = path.join(tmp, `${what}.zip`), z = await pack(entries), read = archive(z).entries;
    fs.writeFileSync(f, z);
    assert.match(execFileSync('unzip', ['-t', f]).toString(), /No errors detected/, what);
    const records = execFileSync('unzip', ['-Z', '-v', f], { maxBuffer: 1 << 30 }).toString().split(/^Central directory entry #\d+:$/m).slice(1);
    assert.equal(records.length, entries.length, what);
    records.forEach((r, i) => {
      const field = (label) => r.match(new RegExp(`^  ${label}:\\s+(.*)$`, 'm'))[1];
      const e = entries[i], b = e.bytes ?? new Uint8Array();
      assert.deepEqual([field('32-bit CRC value \\(hex\\)'), field('uncompressed size'), field('compressed size'), field('compression method')],
        [crc32(b).toString(16).padStart(8, '0'), `${b.length} bytes`, `${read[i].compressed} bytes`, read[i].method === 8 ? 'deflated' : 'none (stored)'], `${what} ${e.name}`);
    });
    const names = execFileSync('unzip', ['-Z1', f], { maxBuffer: 1 << 30 }).toString().split('\n').filter(Boolean);
    assert.equal(names.length, entries.length, what);
    entries.forEach((e, i) => { if (/^[\x20-\x7e]*$/.test(e.name)) assert.equal(names[i], e.name, what); });
    assert.equal(sha(execFileSync('unzip', ['-p', f], { maxBuffer: 1 << 30 })), sha(Buffer.concat(entries.map((e) => e.bytes ?? new Uint8Array()))), what);
  }
});

test('pack, against Python\'s zipfile: testzip finds no error; the names, sizes, CRCs, times, flags, maker, attributes and bytes', { skip: !python && 'no python3 on this system' }, async () => {
  const script = `import sys, json, zipfile, hashlib
z = zipfile.ZipFile(sys.argv[1])
print(json.dumps({"bad": z.testzip(), "entries": [[i.filename, i.file_size, i.CRC, i.flag_bits, list(i.date_time), i.create_system, i.create_version, i.external_attr, hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()]}))`;
  const stamped = [...archives.accented, { name: 'stamped', bytes: bytes('t'), modified: new Date('2026-12-10T10:20:31Z') }];
  for (const [what, entries] of Object.entries({ ...archives, stamped })) {
    const f = path.join(tmp, `${what}.py.zip`);
    fs.writeFileSync(f, await pack(entries));
    const got = JSON.parse(execFileSync('python3', ['-I', '-c', script, f], { maxBuffer: 1 << 30 }).toString());
    assert.equal(got.bad, null, what);
    assert.deepEqual(got.entries, entries.map((e) => {
      const b = e.bytes ?? new Uint8Array(), m = e.modified;
      return [e.name, b.length, crc32(b), /^[\x00-\x7f]*$/.test(e.name) ? 0 : 0x800, m ? [m.getUTCFullYear(), m.getUTCMonth() + 1, m.getUTCDate(), m.getUTCHours(), m.getUTCMinutes(), m.getUTCSeconds() & ~1] : [1980, 1, 1, 0, 0, 0], 0, 20, e.name.endsWith('/') ? 0x10 : 0, sha(b)];
    }), what);
  }
});

// An archive as strangers write them: a time, Unix permissions, extra fields and a comment on an entry, data descriptors, names `pack` would not write, data before the zip and a comment after it.
const strange = zip([
  { name: 'bcf.version', data: '<Version/>', stamp: 0x5d8a5d2f, attributes: 0o100644 * 2 ** 16, extra: 'UT\x05\0\x01abcd', note: 'an entry\'s comment' },
  { name: 'a\\..\\è.bcf', data: '<Markup>più</Markup>'.repeat(9), utf8: false, descriptor: true, stamp: 0x5d8a0000 },
  { name: '../up', data: 'stored', method: 0, descriptor: 'bare' },
  { name: 'topic/', data: '', attributes: 0x10 },
  { name: 'markup.bcf', data: '<Markup/>' },
], { comment: 'c', prefix: 'a stub' });
/** An entry's bytes in a zip: its span, and its central record without the offset in it. */
const asItStands = (z, e) => { const c = Buffer.from(z.subarray(e.at.central.from, e.at.central.to)); c.fill(0, 42, 46); return [Buffer.from(z.subarray(e.from, e.to)), c]; };

test('pack, from: an entry with no bytes of its own is copied, its span and its record, and the archive it comes from is not touched', async () => {
  for (const z of [new Uint8Array(strange), Buffer.from(strange)]) {
    const old = archive(z).entries, whole = await pack(old, { from: z }), out = archive(whole).entries;
    assert.deepEqual(out.map((e) => asItStands(whole, e)), old.map((e) => asItStands(z, e)));
    assert.deepEqual([out[0].from, archive(whole).end.to - archive(whole).end.from], [0, 22]);
    // One written anew, one left out, one added, the rest in another order.
    const markup = bytes('<Markup>nuovo</Markup>'), some = await pack([{ ...old[4], bytes: markup }, old[2], { name: 'new/' }, old[0], old[1]], { from: z }), now = archive(some).entries;
    assert.deepEqual(now.map((e) => e.name), ['markup.bcf', '../up', 'new/', 'bcf.version', old[1].name]);
    for (const [i, k] of [[1, 2], [3, 0], [4, 1]]) assert.deepEqual(asItStands(some, now[i]), asItStands(z, old[k]));
    assert.deepEqual([await content(some, now[0]), await content(some, now[4])], [markup, await content(z, old[1])]);
    some.fill(0); whole.fill(0);
    assert.deepEqual(new Uint8Array(z), strange);
  }
});

test('pack, from: refused, an entry of another archive or under another name, a time for a copy, a name twice, the limit, a `from` that is no zip', async () => {
  const [version, odd, up, dir, markup] = archive(strange).entries, other = zip([{ name: 'bcf.version', data: '<Version>' }]), x = bytes('x');
  const refused = (entries, options, kind, reason) => assert.rejects(pack(entries, options), (e) => e.constructor === kind && reason.test(e.message), `${kind.name} ${reason}`);
  await refused(archive(other).entries, { from: strange }, RangeError, /"bcf.version": not an entry of the archive given as from/);
  await refused([version], { from: other }, RangeError, /not an entry of the archive/);
  await refused([{ ...markup, crc: 1 }], { from: strange }, RangeError, /not an entry of the archive/);
  await refused([{ ...version, name: 'renamed' }], { from: strange }, RangeError, /"renamed": not an entry of the archive/);
  await refused([{ ...version, modified: new Date() }], { from: strange }, RangeError, /copied, with its own time/);
  await refused([version, { name: 'bcf.version', bytes: x }], { from: strange }, RangeError, /"bcf.version": a name given twice/);
  await refused([version, markup], { from: strange, limit: version.size + markup.size - 1 }, RangeError, /"markup.bcf": the entries hold more than/);
  assert.equal(archive(await pack([version], { from: strange, limit: version.size })).entries.length, 1);
  // Only what `archive` gave is copied: a bare name says nothing of where it is.
  await refused([{ name: 'markup.bcf' }], { from: strange }, TypeError, /its bytes are a Uint8Array/);
  await refused([version], {}, TypeError, /its bytes are a Uint8Array/);
  await refused([{ ...odd, bytes: x }], { from: strange }, RangeError, /backslash/);
  await refused([{ ...up, bytes: x }], { from: strange }, RangeError, /"\.\." step/);
  await refused([version], { from: 'a zip' }, TypeError, /from is a Uint8Array/);
  await refused([version], { from: x }, SyntaxError, /not a zip/);
  // A directory archive gave needs no `from`: it is written anew.
  assert.deepEqual(archive(await pack([dir])).entries.map((e) => [e.name, e.method]), [['topic/', 0]]);
});

test('pack gives no zip that archive does not read: data at its end that reads as an end record is refused', async () => {
  // Stored, 22 bytes that name as their comment all that `pack` writes after them.
  const end = noise(22, random);
  end.set([0x50, 0x4b, 5, 6]); end.set([46 + 1 + 22, 0], 20);
  await assert.rejects(pack([{ name: 'z', bytes: end }]), (e) => e instanceof SyntaxError && /two end records/.test(e.message));
});

test('pack, from, against unzip and zipfile: every official BCF file with one entry written anew and one added, the others with their times, attributes and extra fields', { skip: !unzip && !python && 'neither unzip nor python3 on this system' }, async (t) => {
  const official = process.env.BCF_OFFICIAL ?? path.resolve(import.meta.dirname, '../../../../bcf-official/Test Cases');
  const files = fs.existsSync(official) ? fs.readdirSync(official, { recursive: true }).filter((f) => /\.(bcf|bcfzip)$/i.test(f) && !f.split(path.sep).includes('unzipped')).sort().map((f) => path.join(official, f)) : [];
  const built = path.join(tmp, 'strange.zip');
  fs.writeFileSync(built, strange);
  const pairs = [];
  let copied = 0;
  for (const [i, f] of [built, ...files].entries()) {
    const z = fs.readFileSync(f), old = archive(z).entries, k = old.findLastIndex((e) => !e.directory && !/[\\]|\.\./.test(e.name)), g = path.join(tmp, `copied-${i}.zip`);
    const out = await pack([...old.with(k, { name: old[k].name, bytes: bytes('anew') }), { name: 'added.txt', bytes: bytes('added') }], { from: z });
    archive(out).entries.slice(0, -1).forEach((e, j) => { if (j !== k) { assert.deepEqual(asItStands(out, e), asItStands(z, old[j]), `${f} ${e.name}`); copied++; } });
    fs.writeFileSync(g, out);
    if (unzip) assert.match(execFileSync('unzip', ['-t', g]).toString(), /No errors detected/, f);
    pairs.push([f, g, k]);
  }
  if (python) {
    const script = `import sys, json, zipfile
def facts(f):
    z = zipfile.ZipFile(f); assert z.testzip() is None, f
    return [[i.filename, i.file_size, i.CRC, i.flag_bits, list(i.date_time), i.create_system, i.external_attr, i.internal_attr, i.extra.hex(), i.comment.hex(), i.compress_type, z.read(i).hex()] for i in z.infolist()]
for f, g, k in json.loads(sys.argv[1]):
    a, b = facts(f), facts(g)
    assert b[-1][0] == 'added.txt' and bytes.fromhex(b[k][-1]) == b'anew', f
    del a[k], b[k], b[-1]
    assert a == b, f`;
    execFileSync('python3', ['-I', '-c', script, JSON.stringify(pairs)], { maxBuffer: 1 << 30 });
  }
  t.diagnostic(`${files.length} official files and one built here, ${copied} entries copied`);
});

test('pack, an archive read from disk: each entry archive gave, with its bytes, packed again, reads back the same', async (t) => {
  const official = process.env.BCF_OFFICIAL ?? path.resolve(import.meta.dirname, '../../../../bcf-official/Test Cases');
  const files = fs.existsSync(official) ? fs.readdirSync(official, { recursive: true }).filter((f) => /\.(bcf|bcfzip)$/i.test(f) && !f.split(path.sep).includes('unzipped')).sort().map((f) => path.join(official, f)) : [];
  // One built here too, with data descriptors, a stored entry and a comment, written to disk and read from it.
  const built = path.join(tmp, 'built.zip');
  fs.writeFileSync(built, zip([{ name: 'markup.bcf', data: '<Markup>più</Markup>' }, { name: 'stored.txt', data: 'as it is', method: 0 }, { name: 'topic/', data: '' }, { name: 'd.xml', data: '<a/>'.repeat(50), descriptor: true }], { comment: 'c' }));
  let entries = 0;
  for (const f of [built, ...files]) {
    const z = fs.readFileSync(f), read = await Promise.all(archive(z).entries.map(async (e) => ({ ...e, bytes: await content(z, e) })));
    const again = await pack(read);
    assert.deepEqual(await readBack(again), given(read), f);
    if (unzip) { fs.writeFileSync(path.join(tmp, 'again.zip'), again); assert.match(execFileSync('unzip', ['-t', path.join(tmp, 'again.zip')]).toString(), /No errors detected/, f); }
    entries += read.length;
  }
  t.diagnostic(files.length ? `${files.length} official BCF files and one built here, ${entries} entries` : `no BCF test cases at ${official}: only the one built here`);
});

test('pack, fuzzed: 300 seeded random archives round-trip', async () => {
  const r = seeded(20261210), pick = (s) => s[(r() * s.length) | 0];
  const letters = [...'abcxyz09._-~ àèéòùÇß問題視点스냅샷😀'];
  for (let k = 0; k < 300; k++) {
    const names = new Set(), entries = [];
    for (let n = (r() * 12) | 0; n > 0; n--) {
      const name = Array.from({ length: 1 + ((r() * 3) | 0) }, () => Array.from({ length: 1 + ((r() * 8) | 0) }, () => pick(letters)).join('')).join('/').replace(/(^|\/)\.\.(?=\/|$)/g, '$1x') + (r() < 0.15 ? '/' : '');
      if (names.has(name)) continue;
      names.add(name);
      const size = name.endsWith('/') ? 0 : (r() * 4000) | 0, b = r() < 0.5 ? noise(size, r) : Uint8Array.from({ length: size }, (_, i) => 97 + ((i * (k % 5)) % 26));
      entries.push({ name, bytes: b, ...(r() < 0.3 && { modified: new Date(Date.UTC(1980 + ((r() * 127) | 0), (r() * 12) | 0, 1 + ((r() * 28) | 0), (r() * 24) | 0, (r() * 60) | 0, (r() * 60) | 0)) }) });
    }
    const z = await pack(entries);
    assert.deepEqual(await readBack(z), given(entries), `archive ${k}`);
    assert.deepEqual(await pack(entries), z, `archive ${k}, again`);
  }
});

test('what is packed is what was given, whatever becomes of the buffers after', async () => {
  const whole = Buffer.from('-' + 'abc'.repeat(500) + '-'), deflated = whole.subarray(1, -1), stored = Buffer.from(noise(64, seeded(7)));
  const from = Buffer.from(await pack([{ name: 'kept', bytes: noise(300, seeded(8)) }, { name: 'old', bytes: bytes('old') }]));
  const [kept] = archive(from).entries, entries = [kept, { name: 'stored', bytes: stored }, { name: 'a', bytes: deflated }, { name: 'b', bytes: Buffer.from(deflated) }];
  const want = [['kept', Buffer.from(await content(from, kept))], ...given(entries.slice(1))];
  const pending = pack(entries, { from });
  for (const b of [whole, stored, entries[3].bytes, from]) b.fill(97);
  assert.deepEqual(await readBack(await pending), want);
});

test('U+FEFF is a character of a name, first in it too', async () => {
  const names = ['\uFEFF', '\uFEFFa.xml', 'a.xml', 'a\uFEFF.xml', '\uFEFF\uFEFFa.xml'];
  const z = await pack(names.map((name) => ({ name, bytes: bytes('x') })));
  assert.deepEqual(archive(z).entries.map((e) => e.name), names);
  if (python) {
    const file = path.join(tmp, 'mark.zip');
    fs.writeFileSync(file, z);
    assert.deepEqual(JSON.parse(execFileSync('python3', ['-I', '-c', 'import json, sys, zipfile; print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))', file], { encoding: 'utf8' })), names);
  }
});
