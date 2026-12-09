// Provenance's ZIP writer, by shape (nothing here imports Provenance), and the reading under it. A zip is read from its central directory, each entry checked against its local header; an entry's bytes are inflated by the platform's own DecompressionStream, or taken as stored, and checked against their CRC-32. It writes nothing yet: every entry's byte ranges are kept, so a later version can write one entry back over its old bytes without reading again.
// ponytail: no zip64, no encryption, methods 0 and 8 only; each is refused, never misread.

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
