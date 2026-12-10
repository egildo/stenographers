# @stenographers/zip

Read a zip into plain data, give one entry's bytes, and write a new zip of names and bytes. A BCF file (buildingSMART's BIM Collaboration Format, `.bcf`
and `.bcfzip`) is a zip of XML and PNG: this member opens it, so a caller reads each topic, viewpoint and snapshot
with no zip library of its own, and writes one anew.

It reads from the central directory, checks each entry against its local header, and keeps every entry's byte
ranges, so a later version can write one entry back over its old bytes without reading again. Its writer by
shape writes nothing; `pack`, a plain function beside it, writes a whole new zip.

## Install

```sh
npm install @stenographers/zip
```

## What it is made of

One entry, `@stenographers/zip/writer`. It imports nothing, and inflates with the platform's own
`DecompressionStream('deflate-raw')` and deflates with its `CompressionStream('deflate-raw')`, in Node and in a browser
alike, so a page or a worker maps one file.

- `archive(bytes, { limit })`: the zip, as plain data (below), frozen. It throws a SyntaxError on bytes it does not
  read, and on an entry declaring more than `limit` bytes, 256 MiB unless given.
- `content(bytes, entry)`: a promise of one entry's bytes, its own and never a view of the zip: inflated, or taken as
  stored, and checked against its CRC-32. `entry` is one `archive` gave for the same bytes. It rejects with a
  SyntaxError when the data does not inflate, inflates to more or fewer bytes than the entry declares, or fails its
  CRC. Inflating stops as soon as it passes the size declared, so a zip bomb costs no more than that size.
- `pack(entries, { limit })`: a promise of a new zip, a Uint8Array, of `entries` in their order (below). It rejects
  with a TypeError on what is not of the types below, and with a RangeError on what a zip cannot hold or this
  refuses to write, each said by name.
- `zipWriter({ claims, limit })`: Provenance's ZIP writer, by shape (`claims`, `open` giving `locate` and `write`).
  No features. `claims` answers for `.zip`, `.bcf` and `.bcfzip` unless given. Every `write` is refused (below).

```js
import { archive, content } from '@stenographers/zip/writer';
const bcf = archive(bytes); // a .bcfzip
const markup = bcf.entries.filter((e) => e.name.endsWith('/markup.bcf'));
const xml = new TextDecoder().decode(await content(bytes, markup[0]));
```

```js
import { archive, content, pack } from '@stenographers/zip/writer';
const out = await pack([
  { name: 'bcf.version', bytes: new TextEncoder().encode('<Version VersionId="2.1"/>') },
  { name: 'a3e9…/' }, // a directory: no bytes
  { name: 'a3e9…/markup.bcf', bytes: markup, modified: new Date() },
]);
// An archive read, packed again with one entry more: an entry archive gave is taken as it is, with its bytes.
const again = await pack([...await Promise.all(archive(bytes).entries.map(async (e) => ({ ...e, bytes: await content(bytes, e) }))), added]);
```

**Writing.** `pack(entries, options?) -> Promise<Uint8Array>`. `entries` is an array, its order kept, of
`{ name: string, bytes?: Uint8Array, modified?: Date }`:

- `bytes`, any Uint8Array (a Buffer is one). A directory, its name ending in `/`, may leave it out, and holds none.
- `modified`, a Date, written as its UTC date and time, to the even second below, as a zip's DOS time holds them. Left
  out, the time written is the DOS epoch, 1980-01-01 00:00:00: never the clock's, so the same entries give the same
  bytes. `archive` reads no time, so an entry read and packed again is given the epoch unless its caller says one.
  A DOS time has no zone, and readers take it as their own local time: Info-ZIP's `unzip` stamps a file it extracts
  with those fields in its own zone, so the instant it shows is off by its offset from UTC (2024-02-29T23:59:59Z
  extracts as 23:59:58 at +01:00), while Python's `zipfile` gives the fields as written. To have extractors show a
  local wall time, give the Date whose UTC fields are that time's: `new Date(Date.UTC(y, m, d, h, min, s))`.
- Every other field is ignored, so an entry `archive` gave is taken as it is, with its bytes: `{ ...entry, bytes }`.
  Its `method` too: `pack` chooses again.

What it writes: a local header and the data for each entry, then the central directory and the end record, one disk,
no comment, no extra field, no data descriptor, no encryption. Each entry is deflated (method 8) by the platform's
`CompressionStream('deflate-raw')` where that makes it smaller, and stored (method 0) where not; an empty file and a
directory are stored. Its CRC-32 is written, the one `content` checks. A name is written in UTF-8: bit 11 is set when
it is not pure ASCII, and clear when it is, as code page 437 and UTF-8 read ASCII alike and every reader reads it so.
Version 2.0 needed and made by, on MS-DOS: a directory's external attributes are DOS's directory bit, a file's are 0,
so no Unix permission is written. The same entries give the same bytes on one platform; another platform's
`CompressionStream` may deflate otherwise, and every reader inflates either.

Refused, each before anything is deflated but an archive past 4 GiB, whose size is known only once its entries are:

- a TypeError: `entries` not an array; a name not a string; bytes not a Uint8Array (an ArrayBuffer, an array, left out
  on a file); a time not a Date;
- a RangeError: an empty name; one with a backslash or a NUL; an absolute one, starting with `/` or a drive letter
  (`C:`, and so `c:x`); one with a `..` step (`..`, `../a`, `a/../b`, `a/..`; `..a` and `a..` are names); one with a
  lone surrogate, which UTF-8 does not write; one longer than 65535 bytes in UTF-8; a name given twice, exactly (`a`
  and `A`, `a` and `a/`, are two); a directory holding bytes; a time before 1980 or after 2107, or not a time;
- a RangeError for the bounds: entries holding more than `limit` bytes together, 256 MiB unless given, and what zip64
  would need, which is not written: an entry of 4 GiB, an archive past 4 GiB, 65535 entries or more.

**Why a plain function, and not the contract's `write`.** The contract writes one value over its old bytes, an
`EditData`, and answers at once. An entry's value is bytes, which no `EditData` is, and deflating with
`CompressionStream` answers in a promise. A new zip is not an edit of an old one either: `pack` takes names and bytes
and gives a whole zip, and `@stenographers/stenography` is left as it is.

**The archive.** `{ entries, central, end }`. `central` is the central directory's span, `end` the end record's, its
comment in it. `entries` are in the central directory's order, each:

| Field | What |
| --- | --- |
| `name` | as written: UTF-8 when the entry's bit 11 is set, code page 437 when it is not, as APPNOTE says |
| `directory` | the name ends in `/` |
| `method` | `0`, stored, or `8`, deflated |
| `size`, `compressed`, `crc` | as the central record declares them |
| `flags` | the general purpose bits |
| `from`, `to` | the entry in the file: its local header to the end of its data, or of its data descriptor |
| `at` | `{ local, name, data, descriptor, central }`, each `{ from, to }`: the local header with its name and extra field, the name's bytes in it, the data, the data descriptor (null when there is none) and the central record |

Every offset is a byte offset into the bytes given. Data before the zip, as a self-extractor's stub, is counted: the
central directory ends where the end record starts, and every offset the zip writes moves by what stands before it.

**Names are data.** A name is never normalised, trimmed or resolved: `../../etc/passwd`, `/abs\back` and two names
that differ only in case or in Unicode normalisation are read as written. Nothing here writes a file or joins a
name to a folder, and a caller must not either: an entry is found by its name, and its bytes are kept in memory. A
name flagged UTF-8 that is not is refused. The Info-ZIP Unicode path extra field (`0x7075`) is not read: an
unflagged name is code page 437, whatever a writer meant.

**Paths.** For the writer, a JSON Pointer of one step: `""` is the archive, `/markup.bcf` an entry, each `/` in a
name written `~1` (`/a~1markup.bcf` names `a/markup.bcf`). `locate` answers the entry's `from` and `to`, the
archive's whole bytes.

**Refusals.** `archive` throws a SyntaxError, and `open` answers `open-unreadable`, with a reason that names the cause:

- not a zip: no end record whose comment reaches the last byte, so bytes after a zip are refused too;
- two end records that each end the file, one inside the other's comment: read either way, it is another zip;
- cut short anywhere, at either end: a record past the end, a central directory that is not where the end record
  says, records that do not end where the central directory does, a data descriptor missing;
- zip64, by its end locator, a field at its 0xFFFF or 0xFFFFFFFF, or an entry's;
- an archive over several disks, or an entry on another;
- an encrypted entry (bit 0, 6 or 13), a compression method other than 0 and 8, a stored entry whose two sizes differ;
- a local header that disagrees with its central record: its flags, method, name, or its CRC and sizes, each of
  which may instead be zero when a data descriptor follows; a data descriptor, with or without its signature, that disagrees;
- an entry declaring more than `limit` bytes;
- a name twice, said by name;
- two entries that share a byte, or an entry and the central directory: overlapping entries are how a small zip claims
  to hold a great deal.

For the writer, a path that is not a JSON Pointer is `path-malformed`, a name not there is `edit-target-absent`, and
every write is `edit-unrepresentable`: an entry holds bytes, which no `EditData` is.

## The contract

A zip is a container of bytes, not text, and the stenography contract (0.3.0) fits it only in part. What it meets:
the shape, determinism (the same bytes give the same answers, and are never changed), `locate` for every entry, and
the refusals it can answer: a wrong-typed path or value throws a TypeError, a malformed path, a path to nothing and
unreadable bytes refuse with their shared codes. What it does not: identity, read-back, locality and independence
all need a write, and the suite tries its refusals on a write that succeeds. Two things stand in the way, both the
contract's: an `EditData` holds no bytes, and `write` answers at once, while inflating with `DecompressionStream`
answers in a promise. The suite runs, and reports those five laws as known, each with its reason.

## What it does not do

- **Write over a zip.** The writer by shape writes no entry back over its old bytes; `pack` writes a whole zip anew,
  from every entry's bytes, held in memory at once with the zip it gives.
- **Write zip64, encryption, a comment, an extra field, Unix permissions, or any method but stored and deflated.** A
  time only when given.
- **Read zip64, encryption, or any method but stored and deflated** (bzip2, LZMA, Zstandard, deflate64). Each is
  refused, never misread.
- **Check the deflate stream's own end** against the compressed size: data after the stream's end, inside the size
  the entry declares, is not read, as the platform's `DecompressionStream` does not say where it stopped. The bytes
  given are still the size declared, with their CRC.
- **Read times, attributes or extra fields.** Their bytes are in `at.local` and `at.central`.
- **Bound the archive as a whole.** `limit` bounds each entry; a caller that reads every entry of a zip it does not
  trust bounds the sum.

## Proved by

Zips built byte by byte in the tests, deflated by `node:zlib` there only: stored, deflated, empty, a directory, a
data descriptor with its signature and without, a comment holding the end record's signature, data prepended, a name
in UTF-8 and one in code page 437, an empty archive. Each refusal above, and a zip cut at every byte, from the end
and from the start. A 64 MiB zip bomb declaring 10 bytes is stopped at its first chunk.

When buildingSMART's BCF-XML repository lies beside this one as `bcf-official` (or `BCF_OFFICIAL` names its `Test
Cases` folder), its files are read where they lie, never copied (CC BY-ND 4.0): its 71 `.bcf` and `.bcfzip` files,
385 entries, give the names Info-ZIP's `unzip -Z1` lists, in its order, and, all of a file's entries
together in that order, the bytes `unzip -p` gives, each entry's size and CRC checked on its own. The `.bcf` files under an `unzipped` folder are markup, not zips, and are left out.

`pack` is read back by `archive` and `content`, and, since they share its author, by readers that do not: Info-ZIP's
`unzip -t` finds no error, `unzip -Z` gives each entry's name, size, compressed size, CRC-32 and method and `unzip -p`
its bytes; Python's `zipfile` (run `-I`) finds no error by `testzip` and gives each name, size, CRC-32, bit 11, time and
the bytes' digest. On archives with ASCII names, accented ones and CJK ones, nested folders, an empty file and
an empty folder, 4 MiB of XML, 300 kB of noise and 400 entries; each tool is skipped, said so, where the system has none.
macOS's `unzip` shows a name that is not ASCII as `?`s, whatever bit 11 says, so its names are checked where they are
ASCII and Python's all. Every refusal above, the limit, and 65535 entries refused where 65534 are written. Every
official BCF file (above), each entry `archive` gave packed again, reads back the same, and `unzip -t` finds no error.
300 random archives from a seeded generator round-trip and pack again to the same bytes. An archive past 4 GiB or an
entry of 4 GiB is refused by its check, not proved by a test: the tests do not hold 4 GiB.

It passes the shape and determinism of [`@stenographers/stenography`](../stenography/spec.md) 0.3.0, with the five
laws above known to fail and said why.
