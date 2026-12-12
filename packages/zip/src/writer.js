// Provenance's ZIP writer, by shape (nothing here imports Provenance), the reading under it, and `pack`, which writes a new zip. A zip is read from its central directory, each entry checked against its local header; an entry's bytes are inflated by the platform's own DecompressionStream, or taken as stored, and checked against their CRC-32. The writer by shape writes nothing: every entry's byte ranges are kept, so a later version can write one entry back over its old bytes without reading again. `pack` is a plain function beside it, names and bytes in, a whole new zip out, deflated by the platform's CompressionStream.
// ponytail: no zip64, no encryption, methods 0 and 8 only; each is refused, never misread, and never written. `pack` holds every entry and the zip it writes in memory at once, bounded by its `limit`; a stream out when a zip outgrows memory.

const MiB = 2 ** 20;
// The high half of code page 437, the encoding APPNOTE gives a name whose UTF-8 flag (bit 11) is not set.
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const utf8 = new TextDecoder('utf-8', { fatal: true });
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return ~c >>> 0; };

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
  if (entry.method === 0) out = data.slice();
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

/**
 * A new zip of `entries`, in their order: each `{ name, bytes, modified }`, `bytes` a Uint8Array (a directory, its name ending in `/`, may leave it out, and holds none), `modified` a Date or left out. An entry `archive` gave, with its bytes, is taken as it is: `{ ...entry, bytes: await content(zip, entry) }`; every other field is ignored.
 * Each entry deflated by the platform's CompressionStream where that makes it smaller, else stored; its CRC-32 written. A name not pure ASCII is written in UTF-8 with bit 11 set; a name in ASCII with it clear, as code page 437 and UTF-8 read ASCII alike. A time is written only when given, as its UTC date and time to the even second below, which readers take as their local time; else the DOS epoch, 1980-01-01 00:00:00. No zip64, no encryption, no data descriptor, no comment, no extra field, one disk: the same entries give the same bytes, on one platform.
 * Rejects with a TypeError on what is not of these types, and with a RangeError on a name that is empty, has a `\`, a NUL, a `..` step or a lone surrogate, starts with `/` or a drive letter, is longer than 65535 bytes or is another's; on a directory with bytes, a time before 1980 or after 2107, entries holding more than `limit` bytes together, and an archive zip64 would need.
 * @param {{ name: string, bytes?: Uint8Array, modified?: Date }[]} entries
 * @param {{ limit?: number }} [options] the most bytes the entries may hold together, 256 MiB unless given
 * @returns {Promise<Uint8Array>}
 */
export async function pack(entries, { limit = 256 * MiB } = {}) {
  if (!Array.isArray(entries)) throw new TypeError('entries are an array');
  const names = new Set(), encode = new TextEncoder();
  let total = 0;
  const parts = entries.map((x) => {
    const { name, bytes = name?.endsWith?.('/') ? new Uint8Array() : undefined, modified } = x ?? {};
    if (typeof name !== 'string') throw new TypeError(`a name is a string, not ${typeof name}`);
    const say = (what) => new RangeError(`${JSON.stringify(name)}: ${what}`);
    if (!(bytes instanceof Uint8Array)) throw new TypeError(`${JSON.stringify(name)}: its bytes are a Uint8Array`);
    if (modified !== undefined && !(modified instanceof Date)) throw new TypeError(`${JSON.stringify(name)}: its time is a Date`);
    if (name === '') throw say('an empty name');
    if (!name.isWellFormed()) throw say('a name with a lone surrogate, which UTF-8 does not write');
    if (/[\\\0]/.test(name)) throw say('a name with a backslash or a NUL');
    if (/^(\/|[A-Za-z]:)/.test(name)) throw say('an absolute name');
    if (name.split('/').includes('..')) throw say('a name with a ".." step');
    if (names.has(name)) throw say('a name given twice');
    names.add(name);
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
    total += bytes.length;
    if (total > limit) throw say(`the entries hold more than the ${limit} bytes allowed`);
    if (bytes.length >= 0xffffffff) throw say('an entry zip64 would need, not written');
    return { name, raw, bytes, time, date, ascii: raw.length === name.length };
  });
  if (parts.length >= 0xffff) throw new RangeError(`${parts.length} entries, which zip64 would need, not written`);
  for (const p of parts) {
    const deflated = p.bytes.length ? new Uint8Array(await new Response(new Blob([p.bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : p.bytes;
    [p.method, p.data] = deflated.length < p.bytes.length ? [8, deflated] : [0, p.bytes];
    p.crc = crc32(p.bytes);
  }
  const cdOffset = parts.reduce((at, p) => at + 30 + p.raw.length + p.data.length, 0);
  const cdSize = parts.reduce((at, p) => at + 46 + p.raw.length, 0);
  if (cdOffset + cdSize >= 0xffffffff) throw new RangeError(`an archive of ${cdOffset + cdSize + 22} bytes, which zip64 would need, not written`);
  const out = new Uint8Array(cdOffset + cdSize + 22), view = new DataView(out.buffer);
  const u16 = (i, v) => view.setUint16(i, v, true), u32 = (i, v) => view.setUint32(i, v, true);
  // The fields a local header and a central record share, from version needed (2.0) to the name's length; the extra field's length after them stays 0.
  const fields = (i, p) => { u16(i, 20); u16(i + 2, p.ascii ? 0 : 0x800); u16(i + 4, p.method); u16(i + 6, p.time); u16(i + 8, p.date); u32(i + 10, p.crc); u32(i + 14, p.data.length); u32(i + 18, p.bytes.length); u16(i + 22, p.raw.length); };
  let l = 0, c = cdOffset;
  for (const p of parts) {
    u32(l, 0x04034b50); fields(l + 4, p); out.set(p.raw, l + 30); out.set(p.data, l + 30 + p.raw.length);
    // Made by 2.0 on MS-DOS, so the external attributes are DOS's: 0x10 marks a directory.
    u32(c, 0x02014b50); u16(c + 4, 20); fields(c + 6, p); u32(c + 38, p.name.endsWith('/') ? 0x10 : 0); u32(c + 42, l); out.set(p.raw, c + 46);
    l += 30 + p.raw.length + p.data.length; c += 46 + p.raw.length;
  }
  u32(c, 0x06054b50); u16(c + 8, parts.length); u16(c + 10, parts.length); u32(c + 12, cdSize); u32(c + 16, cdOffset);
  return out;
}

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its shared code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && v.every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const refuse = (code, reason) => ({ ok: false, code, reason });

/**
 * @param {{ claims?: (location: string) => boolean, limit?: number }} [options]
 */
export function zipWriter({ claims = (location) => /\.(zip|bcf|bcfzip)$/i.test(location), limit } = {}) {
  return {
    claims,
    open(bytes) {
      let a;
      try { a = archive(bytes, { limit }); } catch (e) { return refuse('open-unreadable', e.message); }
      // A path is `""`, the archive, or one step: an entry's name, `~1` for each `/` in it.
      const byPath = new Map(a.entries.map((x) => [`/${x.name.replaceAll('~', '~0').replaceAll('/', '~1')}`, x]));
      const find = (path) => {
        if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
        if (path !== '' && (!path.startsWith('/') || /~(?![01])/.test(path))) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        return path === '' ? { from: 0, to: bytes.length } : byPath.get(path) ?? refuse('edit-target-absent', `no entry at ${JSON.stringify(path)}`);
      };
      return {
        ok: true,
        document: {
          locate(path) {
            const x = find(path);
            return x.ok === false ? x : { ok: true, start: x.from, end: x.to };
          },
          write(path, value) {
            if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
            const x = find(path);
            if (x.ok === false) return x;
            return refuse('edit-unrepresentable', 'an entry holds bytes, which no EditData is, and this version writes nothing');
          }
        }
      };
    }
  };
}
