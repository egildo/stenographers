# @stenographers/zip

**Read a zip into plain data, and pack a new one that copies every entry nobody edited as it stands.**

A BCF file, in which people pass each other the issues of a building model, is a zip of XML and pictures. This program makes a small one:

```js
import { writeFileSync } from 'node:fs';
import { archive, pack } from '@stenographers/zip/writer';

const encode = (text) => new TextEncoder().encode(text);
const zip = await pack([
  { name: 'bcf.version', bytes: encode('<Version VersionId="2.1"/>') },
  { name: 'a3e9/markup.bcf', bytes: encode('<Markup><Topic Guid="a3e9"/></Markup>') },
]);
writeFileSync('issues.bcf', zip);

for (const { name, size } of archive(zip).entries) console.log(name, size);
```

```output
bcf.version 26
a3e9/markup.bcf 37
```

`archive` reads back what `pack` wrote, each entry with its name, its size and its place in the file.

## Install

```sh
npm install @stenographers/zip
```

Node 22 or later. The module imports nothing and leaves the deflating to the platform, so a browser loads it as it is.

## Quick start

To change one entry of a zip, read it, pack the same entries with new bytes for that one, and say where the rest come `from`:

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { archive, content, pack } from '@stenographers/zip/writer';

const file = readFileSync('issues.bcf');
const { entries } = archive(file);
const old = entries.find((e) => e.name.endsWith('/markup.bcf'));

const markup = new TextDecoder().decode(await content(file, old));
const bytes = new TextEncoder().encode(markup.replace('/>', ' TopicType="Issue"/>'));

const saved = await pack(entries.map((e) => (e === old ? { ...e, bytes } : e)), { from: file });
writeFileSync('issues.bcf', saved);

const changed = archive(saved).entries.find((e) => e.name === old.name);
console.log(new TextDecoder().decode(await content(saved, changed)));
```

```output
<Markup><Topic Guid="a3e9" TopicType="Issue"/></Markup>
```

## The three functions

| Call | Gives |
| --- | --- |
| `archive(bytes, { limit })` | `{ entries, central, end }`, frozen: the entries in the zip's own order, and the spans of its central directory and end record |
| `content(bytes, entry)` | a promise of one entry's bytes, inflated and checked against its size and its CRC-32, the zip's checksum |
| `pack(entries, { limit, from })` | a promise of a zip, as a `Uint8Array` |

`limit` is the most bytes a program is willing to inflate, for each entry in `archive` and for all together in `pack`. Defaults to 256 MiB. An entry that inflates past the size it declares is stopped there, so a zip made to fill the memory cannot. A program that reads every entry of a zip it does not trust should add up their sizes first.

### What an entry holds

| Field | What |
| --- | --- |
| `name` | the name as written |
| `directory` | whether the name ends in `/` |
| `method` | `0` for stored, `8` for deflated |
| `size`, `compressed` and `crc` | what the zip declares |
| `flags` | the general purpose bits |
| `from` and `to` | the entry's bytes in the file |
| `at` | the spans of its parts: `local`, `name`, `data`, `descriptor` and `central` |

### What pack takes

- **An entry `archive` gave for `from`, without `bytes`,** is copied as it stands, with its times, attributes, extra fields and comment. Its checksum is carried over, not checked.
- **`{ name, bytes, modified }`** is a new entry, deflated where that makes it smaller. A name that ends in `/` is a folder and needs no `bytes`.

`modified` is a `Date`, written as its UTC date and time. A zip holds no time zone, and programs that extract it take the time as their own. Left out, the time is the first a zip can hold, 1 January 1980, so that the same entries give the same bytes on one platform. `archive` reads no times, so an entry given new `bytes` loses its old one unless `modified` says it again.

## Names are data

A name is given as the zip has it, never tidied or resolved. A zip from a stranger may well hold `../../etc/passwd`. **Do not join a name to a folder without checking it.** `pack` refuses such a name on a new entry: one that is absolute, has a `..` step, a backslash or a NUL. A copied entry keeps the name it has.

## What it refuses

`archive` throws a `SyntaxError` that names the cause. It reads a zip only when the two places that describe each entry, the local header and the central directory, agree. Beside a file that is cut short, it refuses:

- zip64, encryption, several disks, and any method but stored and deflated;
- two entries that share a byte, or have one name;
- bytes after the end of the zip. Bytes before it, as a self-extracting program has, are allowed.

`content` rejects with a `SyntaxError` when the data does not match its size or checksum. `pack` rejects with a `TypeError` for an argument of the wrong type and a `RangeError` for a name it refuses, a name given twice and what a zip cannot hold: 65,535 entries or more, 4 GiB or a year before 1980.

## Why it is not a stenographer

The other packages of [the family](https://codeberg.org/egildo/stenographers) answer an edit as one run of bytes to replace, and two edits of one file can be made apart and joined. A zip repeats every entry's size, checksum and place at its end, so any two edits would both rewrite that end. `pack` keeps what can be kept of the promise: an entry nobody edited is not touched.

## What it does not do

It writes no archive comment, Unix permissions or extra fields of its own, and drops the comment of `from`. It holds the whole zip in memory, and a copy of the bytes it was given, so a program may use its buffers again as soon as `pack` returns its promise. It does not notice bytes left over after an entry's deflated data ends, since the platform does not report them.

## Status

Its tests read its zips with Info-ZIP's `unzip` and Python's `zipfile`, and pack buildingSMART's own BCF files again where those are at hand. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/zip/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
