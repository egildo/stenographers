// A zip read, `archive` and `content`, and a zip packed, `pack`. It is read from its central directory, each entry checked against its local header, and an entry's bytes against their CRC-32. No stenographer: the directory at the end of a zip repeats every entry's checksum, sizes and offset, so any two edits of one would overlap. `pack` keeps the promise a zip can hold, an entry nobody edited is copied as it stands.
// ponytail: no zip64, no encryption, methods 0 and 8 only; each is refused, never misread, and never written. `pack` holds every entry and the zip it writes in memory at once, bounded by its `limit`; a stream out when a zip outgrows memory.

const MiB = 2 ** 20;
// The high half of code page 437, the encoding APPNOTE gives a name whose UTF-8 flag (bit 11) is not set.
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // U+FEFF first in a name is a character of it
const CRC = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return ~c >>> 0; };

/**
 * The zip in `bytes`, read from its central directory: `{ entries, central, end }`, frozen. `entries` in the central directory's order, each `{ name, directory, method, size, compressed, crc, flags, from, to, at }`: `name` as written, decoded as UTF-8 when bit 11 is set and as code page 437 when not; `directory` when it ends in `/`; `size` and `compressed` the declared sizes; `from` to `to` the entry's bytes in the file, its local header to the end of its data or data descriptor; `at` the spans `{ local, name, data, descriptor, central }`, each `{ from, to }` (`descriptor` null when there is none), `name` the name's bytes in the local header. `central` and `end` are the central directory's span and the end record's, its comment in it. Offsets are into the bytes given, data prepended to the zip counted.
 * Throws a SyntaxError on bytes it does not read, and on an entry declaring more than `limit` bytes.
 * @param {Uint8Array} bytes
 * @param {{ limit?: number }} [options] the most bytes an entry may declare, 256 MiB unless given
 */
export function archive(bytes, { limit = 256 * MiB } = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length;
  const u16 = (i) => view.getUint16(i, true), u32 = (i) => view.getUint32(i, true);
  const need = (i, k, what) => { if (i < 0 || i + k > n) throw new SyntaxError(`the file is cut short in ${what}`); };
  // The end record is the last thing in the file, its comment reaching the last byte. A comment may hold its signature; one that holds a second end record reaching the last byte too makes two readings, and is refused.
  const ends = [];
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === n) ends.push(i);
  if (!ends.length) throw new SyntaxError('not a zip, or cut short: no end of central directory record ends the file');
  if (ends.length > 1) throw new SyntaxError(`two end records each end the file, at bytes ${ends.at(-1)} and ${ends[0]}: read either way, it is another zip`);
  const e = ends[0];
  if (e >= 20 && u32(e - 20) === 0x07064b50) throw new SyntaxError('a zip64 archive, not read');
  const [disk, cdDisk, here, count, cdSize, cdOffset] = [u16(e + 4), u16(e + 6), u16(e + 8), u16(e + 10), u32(e + 12), u32(e + 16)];
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new SyntaxError('a zip64 archive, not read');
  if (disk !== 0 || cdDisk !== 0 || here !== count) throw new SyntaxError('an archive split over several disks, not read');
  // The central directory ends where the end record starts; data prepended to the zip, as a self-extractor has, moves every offset by its length.
  const cd = e - cdSize, shift = cd - cdOffset;
  if (cd < 0 || shift < 0) throw new SyntaxError('the central directory is not where the end record says');
  const entries = [], names = new Set();
  let p = cd;
  for (let k = 0; k < count; k++) {
    need(p, 46, `central record ${k}`);
    if (u32(p) !== 0x02014b50) throw new SyntaxError(`central record ${k} at byte ${p} has no signature`);
    const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), compressed = u32(p + 20), size = u32(p + 24);
    const nameLength = u16(p + 28), central = { from: p, to: p + 46 + nameLength + u16(p + 30) + u16(p + 32) };
    need(p, central.to - p, `central record ${k}`);
    const raw = bytes.subarray(p + 46, p + 46 + nameLength);
    let name;
    if (flags & 0x800) try { name = utf8.decode(raw); } catch { throw new SyntaxError(`central record ${k}: its name is flagged UTF-8 and is not`); }
    else name = String.fromCharCode(...raw).replace(/[\x80-\xff]/g, (c) => CP437[c.charCodeAt(0) - 0x80]);
    const say = (what) => new SyntaxError(`${JSON.stringify(name)}: ${what}`);
    if (flags & 0x2041) throw say('encrypted, not read');
    if (method !== 0 && method !== 8) throw say(`compression method ${method}, not read: only 0, stored, and 8, deflated`);
    if (compressed === 0xffffffff || size === 0xffffffff || u16(p + 34) === 0xffff || u32(p + 42) === 0xffffffff) throw say('a zip64 entry, not read');
    if (u16(p + 34) !== 0) throw say('on another disk, not read');
    if (size > limit) throw say(`declares ${size} bytes, more than the ${limit} allowed`);
    if (method === 0 && compressed !== size) throw say('stored, with a compressed size that is not its size');
    if (names.has(name)) throw say('a name the archive holds twice');
    names.add(name);
    // The local header says again what the central record says, but its CRC and sizes may be zero when a data descriptor follows (bit 3).
    const l = u32(p + 42) + shift;
    need(l, 30, `${JSON.stringify(name)}'s local header`);
    if (u32(l) !== 0x04034b50) throw say(`no local header at byte ${l}`);
    const local = { from: l, to: l + 30 + u16(l + 26) + u16(l + 28) };
    need(l, local.to - l, `${JSON.stringify(name)}'s local header`);
    const descriptor = (flags & 8) !== 0;
    if (u16(l + 6) !== flags || u16(l + 8) !== method || u16(l + 26) !== nameLength || !raw.every((b, i) => bytes[l + 30 + i] === b)) throw say('its local header disagrees with its central record');
    if (u32(l + 18) === 0xffffffff || u32(l + 22) === 0xffffffff) throw say('a zip64 entry, by its local header, not read');
    // Each may be zero on its own: Info-ZIP's zip, writing to a pipe, zeroes the CRC and compressed size and keeps the size.
    const agrees = (i, v) => u32(i) === v || (descriptor && u32(i) === 0);
    if (!agrees(l + 14, crc) || !agrees(l + 18, compressed) || !agrees(l + 22, size)) throw say('its local header disagrees with its central record');
    const data = { from: local.to, to: local.to + compressed };
    need(data.from, compressed, `${JSON.stringify(name)}'s data`);
    let d = null;
    if (descriptor) {
      const at = (i, k) => i + k <= n && u32(i + k - 12) === crc && u32(i + k - 8) === compressed && u32(i + k - 4) === size;
      const i = data.to;
      if (i + 16 <= n && u32(i) === 0x08074b50 && at(i, 16)) d = { from: i, to: i + 16 };
      else if (at(i, 12)) d = { from: i, to: i + 12 };
      else throw say('its data descriptor is cut short, or disagrees with its central record');
    }
    const to = (d ?? data).to;
    entries.push(Object.freeze({ name, directory: name.endsWith('/'), method, size, compressed, crc, flags, from: l, to, at: Object.freeze({ local: Object.freeze(local), name: Object.freeze({ from: l + 30, to: l + 30 + nameLength }), data: Object.freeze(data), descriptor: d && Object.freeze(d), central: Object.freeze(central) }) }));
    p = central.to;
  }
  if (p !== e) throw new SyntaxError(`the central directory's ${count} records end at byte ${p}, not where it does, at ${e}`);
  // No two entries share a byte, nor an entry the central directory's: overlapping entries are how a small zip claims to hold a great deal.
  const spans = entries.map((x) => [x.from, x.to, x.name]).sort((a, b) => a[0] - b[0]);
  spans.forEach(([, to, name], i) => { if (to > (spans[i + 1]?.[0] ?? cd)) throw new SyntaxError(`${JSON.stringify(name)} overlaps ${spans[i + 1] ? JSON.stringify(spans[i + 1][2]) : 'the central directory'}`); });
  return Object.freeze({ entries: Object.freeze(entries), central: Object.freeze({ from: cd, to: e }), end: Object.freeze({ from: e, to: n }) });
}

/**
 * An entry's bytes, its own and never a view of the zip: inflated or taken as stored, never more than it declares, and checked against its CRC-32. `entry` is one `archive` gave for these same bytes.
 * Rejects with a SyntaxError when the data does not inflate, inflates to more or fewer bytes than declared, or fails its CRC.
 * @param {Uint8Array} bytes
 * @param {ReturnType<typeof archive>['entries'][number]} entry
 * @returns {Promise<Uint8Array>}
 */
export async function content(bytes, entry) {
  const say = (what) => new SyntaxError(`${JSON.stringify(entry.name)}: ${what}`);
  const data = bytes.subarray(entry.at.data.from, entry.at.data.to);
  let out;
  if (entry.method === 0) out = new Uint8Array(data); // a copy, where a Buffer's `slice` is a view
  else {
    out = new Uint8Array(entry.size);
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let k = 0;
    for (;;) {
      let r;
      try { r = await reader.read(); } catch (e) { throw say(`its data does not inflate${e?.message ? `: ${e.message}` : ''}`); }
      if (r.done) break;
      // A zip bomb stops here: inflating ends as soon as it passes the size declared.
      if (k + r.value.length > out.length) { reader.cancel().catch(() => {}); throw say(`inflates to more than the ${entry.size} bytes it declares`); }
      out.set(r.value, k);
      k += r.value.length;
    }
    if (k !== out.length) throw say(`inflates to ${k} bytes, not the ${entry.size} it declares`);
  }
  if (crc32(out) !== entry.crc) throw say('its CRC-32 does not match');
  return out;
}

/** `b`, a buffer of its own, with little-endian numbers written at their offsets, of 4 bytes and of 2. */
const put = (b, u32, u16 = {}) => { const v = new DataView(b.buffer); for (const i in u32) v.setUint32(+i, u32[i], true); for (const i in u16) v.setUint16(+i, u16[i], true); return b; };

/**
 * A new zip of `entries`, in their order. Each is new, or copied out of the zip `from`.
 * New: `{ name, bytes, modified }`, `bytes` a Uint8Array (a directory, its name ending in `/`, may leave it out, and holds none), `modified` a Date or left out. Deflated by the platform's CompressionStream where that makes it smaller, else stored; its CRC-32 written. A name not pure ASCII is written in UTF-8 with bit 11 set; one in ASCII with it clear, as code page 437 and UTF-8 read ASCII alike. A time is written only when given, as its UTC date and time to the even second below, which readers take as their local time; else the DOS epoch, 1980-01-01 00:00:00.
 * Copied: an entry `archive` gave for `from`, with no `bytes`. Its span and its central record go as they stand, its name, time, attributes, extra fields and comment with them; only the record's offset is written. Nothing is inflated, so its CRC-32 is carried and not checked. `from`'s own comment, and what stands in it outside its entries, is not copied.
 * `entries`, their bytes and `from` are read before `pack` returns its promise, and may be changed after.
 * Every other field is ignored, so an entry `archive` gave is written anew as `{ ...entry, bytes }`. No zip64, no encryption, one disk, no comment: the same entries give the same bytes, on one platform. The zip is read by `archive` before it is given.
 * Rejects with a TypeError on what is not of these types; with a RangeError on a new name that is empty, has a `\`, a NUL, a `..` step or a lone surrogate, starts with `/` or a drive letter or is longer than 65535 bytes, on a name given twice, a directory with bytes, a time before 1980 or after 2107, an entry to copy that is not `from`'s or is given a time, entries holding more than `limit` bytes together, and an archive zip64 would need; with a SyntaxError on a `from` that `archive` does not read, and on bytes that would make the zip one it does not.
 * @param {{ name: string, bytes?: Uint8Array, modified?: Date }[]} entries
 * @param {{ limit?: number, from?: Uint8Array }} [options] the most bytes the entries may hold together, 256 MiB unless given; the zip that entries with no bytes are copied out of
 * @returns {Promise<Uint8Array>}
 */
export async function pack(entries, { limit = 256 * MiB, from } = {}) {
  if (!Array.isArray(entries)) throw new TypeError('entries are an array');
  if (from !== undefined && !(from instanceof Uint8Array)) throw new TypeError('from is a Uint8Array, the zip entries are copied out of');
  const names = new Set(), encode = new TextEncoder(), source = new Map(from && archive(from, { limit: Infinity }).entries.map((e) => [e.name, e]));
  let total = 0;
  const parts = entries.map((x) => {
    const { name, bytes = name?.endsWith?.('/') ? new Uint8Array() : undefined, modified } = x ?? {};
    if (typeof name !== 'string') throw new TypeError(`a name is a string, not ${typeof name}`);
    const say = (what) => new RangeError(`${JSON.stringify(name)}: ${what}`);
    const hold = (size) => {
      if (names.has(name)) throw say('a name given twice');
      names.add(name);
      total += size;
      if (total > limit) throw say(`the entries hold more than the ${limit} bytes allowed`);
    };
    if (from && x.at && x.bytes === undefined) {
      const e = source.get(name);
      if (!e || e.from !== x.from || e.to !== x.to || e.crc !== x.crc) throw say('not an entry of the archive given as from');
      if (modified !== undefined) throw say('copied, with its own time: give its bytes to write another');
      hold(e.size);
      return { local: [new Uint8Array(from.subarray(e.from, e.to))], central: new Uint8Array(from.subarray(e.at.central.from, e.at.central.to)) };
    }
    if (!(bytes instanceof Uint8Array)) throw new TypeError(`${JSON.stringify(name)}: its bytes are a Uint8Array`);
    if (modified !== undefined && !(modified instanceof Date)) throw new TypeError(`${JSON.stringify(name)}: its time is a Date`);
    if (name === '') throw say('an empty name');
    if (!name.isWellFormed()) throw say('a name with a lone surrogate, which UTF-8 does not write');
    if (/[\\\0]/.test(name)) throw say('a name with a backslash or a NUL');
    if (/^(\/|[A-Za-z]:)/.test(name)) throw say('an absolute name');
    if (name.split('/').includes('..')) throw say('a name with a ".." step');
    const raw = encode.encode(name);
    if (raw.length > 0xffff) throw say(`a name of ${raw.length} bytes, more than a zip's 65535`);
    if (name.endsWith('/') && bytes.length) throw say('a directory, holding bytes');
    let time = 0, date = 0x21;
    if (modified) {
      const y = modified.getUTCFullYear();
      if (!(y >= 1980 && y <= 2107)) throw say(`modified ${y}: a zip's time is from 1980 to 2107`);
      time = (modified.getUTCHours() << 11) | (modified.getUTCMinutes() << 5) | (modified.getUTCSeconds() >> 1);
      date = ((y - 1980) << 9) | ((modified.getUTCMonth() + 1) << 5) | modified.getUTCDate();
    }
    hold(bytes.length);
    if (bytes.length >= 0xffffffff) throw say('an entry zip64 would need, not written');
    // Copied, as an entry out of `from` is: the caller may use its buffers again while this one compresses.
    return { name, raw, bytes: new Uint8Array(bytes), time, date };
  });
  if (parts.length >= 0xffff) throw new RangeError(`${parts.length} entries, which zip64 would need, not written`);
  for (const p of parts) {
    if (p.central) continue;
    const { name, raw, bytes, time, date } = p;
    const deflated = bytes.length ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : bytes;
    const [method, data] = deflated.length < bytes.length ? [8, deflated] : [0, bytes];
    // Made by 2.0 on MS-DOS, so the external attributes, at 38, are DOS's: 0x10 marks a directory. A local header is its signature, the record's fields from version needed, at 6, to the lengths, and the name.
    p.central = put(new Uint8Array(46 + raw.length), { 0: 0x02014b50, 16: crc32(bytes), 20: data.length, 24: bytes.length, 38: name.endsWith('/') ? 0x10 : 0 },
      { 4: 20, 6: 20, 8: raw.length === name.length ? 0 : 0x800, 10: method, 12: time, 14: date, 28: raw.length });
    p.central.set(raw, 46);
    p.local = [put(new Uint8Array(4), { 0: 0x04034b50 }), p.central.subarray(6, 32), raw, data];
  }
  let cdOffset = 0, cdSize = 0;
  for (const p of parts) {
    put(p.central, { 42: cdOffset });
    for (const b of p.local) cdOffset += b.length;
    cdSize += p.central.length;
  }
  const length = cdOffset + cdSize + 22;
  if (length - 22 >= 0xffffffff) throw new RangeError(`an archive of ${length} bytes, which zip64 would need, not written`);
  const end = put(new Uint8Array(22), { 0: 0x06054b50, 12: cdSize, 16: cdOffset }, { 8: parts.length, 10: parts.length }), out = new Uint8Array(length);
  let i = 0;
  for (const b of [...parts.flatMap((p) => p.local), ...parts.map((p) => p.central), end]) { out.set(b, i); i += b.length; }
  archive(out, { limit });
  return out;
}
