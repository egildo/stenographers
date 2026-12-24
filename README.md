<p align="center"><img src="docs/logo.svg" alt="stenographers" width="360"></p>

**Writers that put an edited value back over its old bytes, in the author's style, and touch nothing else.**

`room.json`, written by a person, comments and all:

```jsonc
{
  // The office answers within a day.
  "name": "Reading room",
  "seats": 24, // was 18
  "open": ["mon", "wed", "fri"]
}
```

A program changes one number in it:

```js
save('room.json', '/seats', 30);
```

```jsonc
{
  // The office answers within a day.
  "name": "Reading room",
  "seats": 30, // was 18
  "open": ["mon", "wed", "fri"]
}
```

A program that saves a file usually writes the whole of it again, and the comments, the quotes and the line breaks of whoever wrote it are lost. A *stenographer* finds the bytes of the one value that changed and answers what to put there. There is one for each format below, and all of them are called in the same way.

## Packages

| Package | What it does |
| --- | --- |
| [`@stenographers/json`](packages/json) | writes, adds and removes values in JSON, comments and trailing commas allowed |
| [`@stenographers/css`](packages/css) | writes, adds and removes declarations and rules of a stylesheet |
| [`@stenographers/csv`](packages/csv) | writes a cell, and writes, adds and removes a row |
| [`@stenographers/html`](packages/html) | writes the blocks of a page that an editor or a program changed |
| [`@stenographers/markdown`](packages/markdown) | writes the blocks of a section, given as HTML, in the author's Markdown |
| [`@stenographers/xml`](packages/xml) | writes an attribute or a text, makes a new document and inserts elements |
| [`@stenographers/step`](packages/step) | writes a value of a STEP file, such as an IFC building model, and adds and removes instances |
| [`@stenographers/express`](packages/express) | reads the schema language of STEP files into plain data, and renames attributes and enumeration items |
| [`@stenographers/zip`](packages/zip) | reads a zip and packs it again. Not a stenographer, but it keeps every entry nobody edited |
| [`@stenographers/stenography`](packages/stenography) | the specification, the types and the test suite that all but `zip` pass |

## Install

Each package is installed by itself:

```sh
npm install @stenographers/json @stenographers/css
```

Node 22 or later. All of them run in a browser too. They are plain JavaScript with JSDoc, and the types of the shape are in `stenography`.

## Quick start

This is `save` from the example, for every format it is given a writer for:

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { cssWriter } from '@stenographers/css/writer';
import { jsonWriter } from '@stenographers/json/writer';

const writers = [cssWriter(), jsonWriter()];

function save(name, path, value) {
  const file = readFileSync(name);
  const opened = writers.find((w) => w.claims(name)).open(file);
  if (!opened.ok) return opened;
  const answer = opened.document.write(path, value);
  if (!answer.ok) return answer;
  const { start, end, bytes } = answer.edit;
  writeFileSync(name, Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
  return answer;
}

save('room.json', '/seats', 30);
```

What cannot be done is refused, and the file is left alone:

```js
console.log(save('room.json', '/desks', 4));
```

```output
{
  ok: false,
  code: 'edit-target-absent',
  reason: '"/desks" names no value: there is no "desks"'
}
```

## One shape

- **`claims(location)`** says whether a file is one of the writer's, by its name.
- **`open(bytes)`** reads the file once and answers a document.
- **`locate(path)`** answers where a value stands: the bytes `start` to `end`.
- **`write(path, value)`** answers an edit, `{ start, end, bytes }`: put these bytes in place of those. Some documents also have `add` and `remove`.
- **A refusal** can stand in place of any answer: a `code` for the program and a `reason` for people. The common codes are the same in every package.
- **A path** is a JSON Pointer ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)). `/open/1` is the second item of `open`, and each format says what its steps name.

The program reads and writes the files. An edit is always against the bytes as opened, so a program can ask for several, refuse one that overlaps another (`a.start < b.end && b.start < a.end`), apply the rest from the last to the first and open the result before it saves.

## Write your own

A writer for another format needs only the shape. It is a stenographer when it passes the suite, which checks that it changes nothing it was not asked to, that what it wrote reads back and that it refuses the rest. [`@stenographers/stenography`](packages/stenography) shows a small one whole, with its test.

## Working on it

```sh
npm install
npm test
```

`npm test` builds `stenography`, which the others test with, and then runs every package's tests. Some read buildingSMART's published schemas and sample files. They look for them in folders beside this one, or where `IFC_SCHEMAS`, `IFC_SAMPLES`, `IDS_OFFICIAL` and `BCF_OFFICIAL` say, and are skipped where there are none.

## License

[MIT](LICENSE)
