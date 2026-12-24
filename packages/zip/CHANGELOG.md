# Changelog

## 0.3.1 — 2026-12-24

- **`pack` copies what it is given before it returns its promise.** A buffer used again while it was compressed gave an entry whose checksum did not match. It holds the entries' bytes twice meanwhile.
- **U+FEFF first in a name is read as part of it**, as other readers do. It was dropped.

## 0.3.0 — 2026-12-24

- **Breaking: `zipWriter` is gone.** A zip repeats every entry's size, checksum and place at its end, so any two edits of one overlap. `archive`, `content` and `pack` stay in `./writer`.
- **Breaking: Node 22 or later.**
- **`pack` copies what nobody edited.** With `{ from }`, an entry `archive` gave and that has no `bytes` goes in as it stands, its time, attributes and comment with it. Its checksum is carried, not checked.
- **`pack` reads its zip with `archive` before giving it**, and rejects with a `SyntaxError` where stored bytes at the end would read as a second end record.
- **`content` gives bytes of its own out of a `Buffer` too.** Of a stored entry it gave a view of the zip.
- **CRC-32 is faster.**

## 0.2.0 — 2026-12-10

- **`pack` writes a new zip.** A plain function beside the reading: `pack(entries, { limit })`, entries
  `{ name, bytes, modified }` in their order, gives a promise of a zip that `unzip` and Python's `zipfile` read. Each
  entry deflated by the platform's `CompressionStream` where that is smaller, else stored, with its CRC-32; a name not
  pure ASCII in UTF-8 with bit 11 set; a time only when given, else the DOS epoch, so the same entries give the same
  bytes. An entry `archive` gave is taken as it is, with its bytes. Refused, by name: what is not of its types, an
  empty, absolute, backslashed, NUL-holding, `..`-stepping, ill-formed or overlong name, a name twice, a directory with
  bytes, a time a zip cannot hold, entries past `limit` (256 MiB together unless given), and whatever zip64 would need.
  The writer by shape still writes nothing, and `@stenographers/stenography` is unchanged: an `EditData` holds no
  bytes, and its `write` answers at once.

## 0.1.0 — 2026-12-09

- **First version: a zip read, and one entry's bytes.** `archive` reads a zip from its central directory into plain
  data, frozen: each entry's name as written, UTF-8 or code page 437 by its bit 11, its method, sizes and CRC, and the
  byte ranges of its local header, name, data, data descriptor and central record, so a later version writes one
  entry over its old bytes. Each entry is checked against its local header. `content` gives an entry's bytes,
  inflated by the platform's `DecompressionStream` or taken as stored, never more than it declares, with its CRC-32
  checked. Refused, each with its reason: what is not a zip, a zip cut short anywhere, two end records, zip64,
  several disks, encryption, a method other than stored and deflated, a local header or data descriptor that
  disagrees, an entry over the limit, a name twice, overlapping entries. Provenance's ZIP writer, by shape, locates
  every entry and writes none. Against buildingSMART's BCF test cases, every entry of 71 files is what Info-ZIP's
  `unzip` reads.
- **A zip Info-ZIP's `zip` writes to a pipe is read.** Before its first release, a reviewer gave it `zip -r - . | cat`,
  which `unzip` reads and it refused: with a data descriptor, that local header zeroes the CRC and compressed size
  and keeps the size. Each of the three may now be zero on its own, or the central record's; the data descriptor is
  checked as before. A local header with zip64's sizes is refused as zip64, not as a disagreement.
