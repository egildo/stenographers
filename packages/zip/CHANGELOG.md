# Changelog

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
