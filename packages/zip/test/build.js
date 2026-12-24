// Zips built byte by byte for the tests, deflated with node:zlib (test code only; the member inflates with the platform's DecompressionStream).
import { deflateRawSync, crc32 } from 'node:zlib';

/** A file: `{ name, data, method (8 unless given), utf8 (true unless false: the name written in latin1, bit 11 clear), descriptor (true, or 'bare' with no signature), stamp (its DOS time and date, one number), attributes (external), extra (an extra field, in both headers), note (its comment) }`. */
export function entry({ name, data = '', method = 8, utf8 = true, descriptor = false, stamp = 0x210000, attributes = 0, extra = '', note = '' }) {
  const n = Buffer.from(name, utf8 ? 'utf8' : 'latin1'), raw = Buffer.from(data);
  const body = method === 8 ? deflateRawSync(raw) : raw, crc = crc32(raw);
  const x = Buffer.from(extra), c = Buffer.from(note);
  const flags = (utf8 ? 0x800 : 0) | (descriptor ? 8 : 0);
  const fields = (h, at, zero) => {
    h.writeUInt16LE(20, at); h.writeUInt16LE(flags, at + 2); h.writeUInt16LE(method, at + 4); h.writeUInt32LE(stamp, at + 6);
    if (!zero) { h.writeUInt32LE(crc, at + 10); h.writeUInt32LE(body.length, at + 14); h.writeUInt32LE(raw.length, at + 18); }
    h.writeUInt16LE(n.length, at + 22); h.writeUInt16LE(x.length, at + 24);
  };
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); fields(local, 4, descriptor);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); fields(central, 6, false); central.writeUInt16LE(c.length, 32); central.writeUInt32LE(attributes, 38);
  const d = Buffer.alloc(16); d.writeUInt32LE(0x08074b50, 0); d.writeUInt32LE(crc, 4); d.writeUInt32LE(body.length, 8); d.writeUInt32LE(raw.length, 12);
  return { local: Buffer.concat([local, n, x, body, descriptor === 'bare' ? d.subarray(4) : descriptor ? d : Buffer.alloc(0)]), central: Buffer.concat([central, n, x, c]) };
}

/** The end record: `count` entries, a central directory of `size` bytes at `offset`, and a comment. */
export function end(count, size, offset, comment = '') {
  const c = Buffer.from(comment), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(count, 8); e.writeUInt16LE(count, 10); e.writeUInt32LE(size, 12); e.writeUInt32LE(offset, 16); e.writeUInt16LE(c.length, 20);
  return Buffer.concat([e, c]);
}

/** A whole zip of `files`, after `prefix` bytes that are not the zip's. Each central record's offset counts from the zip's own start. */
export function zip(files, { comment = '', prefix = '' } = {}) {
  const built = files.map(entry), centrals = [];
  let at = 0;
  for (const b of built) { const c = Buffer.from(b.central); c.writeUInt32LE(at, 42); centrals.push(c); at += b.local.length; }
  const cd = Buffer.concat(centrals);
  return new Uint8Array(Buffer.concat([Buffer.from(prefix), ...built.map((b) => b.local), cd, end(files.length, cd.length, at, comment)]));
}
