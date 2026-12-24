# @stenographers/json

**Write an edited value of a JSON file back over its old bytes, and touch nothing else.**

`room.json`, with the comments and the short list its author likes:

```jsonc
{
  // The office answers within a day.
  "name": "Reading room",
  "seats": 24, // was 18
  "open": ["mon", "wed", "fri"]
}
```

The room gets six more seats:

```js
document.write('/seats', 30);
```

```jsonc
{
  // The office answers within a day.
  "name": "Reading room",
  "seats": 30, // was 18
  "open": ["mon", "wed", "fri"]
}
```

Two bytes changed. `JSON.parse` would have stopped at the first comment, and `JSON.stringify` would have laid the list out again.

## Install

```sh
npm install @stenographers/json
```

Node 22 or later. The module imports nothing, so a browser loads it as it is.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { jsonWriter } from '@stenographers/json/writer';

const file = readFileSync('room.json');
const opened = jsonWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const answer = document.write('/seats', 30);
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('room.json', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/open/9', 'sat'));
```

```output
{
  ok: false,
  code: 'edit-target-absent',
  reason: '"/open/9" names no value: there is no "9"'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## Files and values

The writer reads JSON in UTF-8, and the `//` and `/* */` comments and trailing commas that a `tsconfig.json` has. It writes neither, but a list that ends in a comma goes on ending in one. It answers for `.json` and `.jsonc` unless `claims` says otherwise: `jsonWriter({ claims: (location) => /\.jsonld$/i.test(location) })`.

An object is given as a `Map`, never as a plain object. A bigint writes an integer of any size. A value that already says the same keeps its spelling: `1` written over `1.0` leaves `1.0`.

| Call | What it does |
| --- | --- |
| `write(path, value)` | replaces a value. In a list or an object given whole, only the entries that differ change |
| `add('/open/1', 'tue')` | puts an item before the one at that index. `/open/-` puts it last |
| `add('/phone', null)` | puts a new key last in its object |
| `remove(path)` | takes the entry and one comma |
| `amend(staged, operation)` | makes a further edit inside a value that is staged and not yet saved |
| `shifted(path, newer)` | says whether a list along the path has another length in the `newer` document |

A new entry copies the gap and the colon of the one beside it.

## What happens to comments

- **Removing an entry** takes the comments that stand alone on the lines directly above it, those that end its line and any between it and its comma. A comment set apart by a blank line stays.
- **Replacing a list or an object** with a value of another kind takes the comments inside it.
- **Every other edit** leaves them all.

## What it refuses

One code is its own: `edit-target-repeated`, for a path through a key its object holds twice. Such an object can still be written whole, which keeps the last of the two.

- `NaN` and the infinities are `edit-unrepresentable`: JSON has no word for them.
- The document itself is written, never added or removed.
- A list index with a leading zero names nothing.
- A file nested more than 500 deep does not open.

## What it does not do

It reads no JSON5: no single quotes and no bare keys.

It answers each edit against the file as opened and knows of no other, so two edits that add to one empty list or object, or that together empty one, do not join. Two keys added to `{}` come out with no comma between them.

**Two items added to `[]` make one: `2` and `3` come out as `[23]`**, which opens without complaint. Write such a list or object whole, with all its changes, or open the result of one edit before asking for the next.

## The reading underneath

`tree(text)` gives every value with its span in the text, the integers a JavaScript number cannot hold as bigints. To pair a whole model with the file, call it once rather than `locate` for each path.

## Status

Passes all seven laws of the stenographers' suite. Its tests also make random texts, with comments and trailing commas, and read each edit back with `JSON.parse`. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/json/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
