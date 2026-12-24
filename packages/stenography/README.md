# @stenographers/stenography

**Specify, type and test a stenographer: a writer that puts an edited value back over its old bytes and touches nothing else.**

`.env`, a file with a comment and two settings:

```sh
# the café's own server
PORT=8080
NAME='Caffè Centrale'
```

A stenographer for such files is asked for two edits:

```js
console.log(document.write('/PORT', '9090'));
console.log(document.write('/HOST', 'localhost'));
```

```output
{
  ok: true,
  edit: { start: 30, end: 34, bytes: Uint8Array(4) [ 57, 48, 57, 48 ] }
}
{ ok: false, code: 'edit-target-absent', reason: 'no setting "/HOST"' }
```

The first answer is a *splice*: put these four bytes in place of bytes 30 to 34, and the file is edited. The second is a *refusal*, with a code a program can act on. A stenographer never answers with a whole new file, so a comment, a quote or an indent it does not know about cannot be lost.

[The family](https://codeberg.org/egildo/stenographers) has stenographers for JSON, CSS, CSV, HTML, Markdown, XML, STEP and EXPRESS. This package holds what they share, and is what you need to write another.

## Install

```sh
npm install --save-dev @stenographers/stenography
```

Node 22 or later. A member that imports `steps` from it, as the one below does, needs it as an ordinary dependency.

## Quick start

This is the stenographer above, whole:

```js
// env.js
import { steps } from '@stenographers/stenography';

const encoder = new TextEncoder();
const refuse = (code, reason) => ({ ok: false, code, reason });
const isData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v)
  || (Array.isArray(v) && [...v].every(isData))
  || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isData(x)));

function open(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return refuse('open-unreadable', 'not UTF-8'); }

  const at = (i) => encoder.encode(text.slice(0, i)).length; // a splice counts bytes, not characters
  const spans = new Map();
  for (const m of text.matchAll(/^\uFEFF?([A-Z_]+)=([^\r\n]*)/gm)) {
    const end = m.index + m[0].length;
    spans.set(m[1], { start: at(end - m[2].length), end: at(end) });
  }

  const locate = (path) => {
    if (typeof path !== 'string') throw new TypeError('a path is a string');
    const names = steps(path);
    if (!names) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
    const span = names.length === 1 && spans.get(names[0]);
    return span ? { ok: true, ...span } : refuse('edit-target-absent', `no setting ${JSON.stringify(path)}`);
  };
  const write = (path, value) => {
    if (!isData(value)) throw new TypeError('not a value a stenographer takes');
    const span = locate(path);
    if (!span.ok) return span;
    if (typeof value !== 'string' || /[\r\n]/.test(value) || !value.isWellFormed()) return refuse('edit-unrepresentable', 'a setting is a string on one line');
    return { ok: true, edit: { start: span.start, end: span.end, bytes: encoder.encode(value) } };
  };
  return { ok: true, document: { locate, write } };
}

export const envWriter = () => ({ claims: (location) => /(^|\/)\.env$/.test(location), open });
```

And this is its test. A *host* hands the suite the writer, some documents and a way to read them:

```js
// env.test.js
import { run } from '@stenographers/stenography/run';
import { envWriter } from './env.js';

const lines = (bytes) => new TextDecoder().decode(bytes).split(/\r?\n/);
const settings = (bytes) => new Map(lines(bytes).filter((l) => /^[A-Z]/.test(l)).map((l) => [`/${l.split('=', 1)}`, l.slice(l.indexOf('=') + 1)]));

run({
  writer: envWriter(),
  features: [],
  corpus: [new TextEncoder().encode("# the café's own server\nPORT=8080\nNAME='Caffè Centrale'\n")],
  read: (bytes) => { const all = settings(bytes); return { paths: [...all.keys()], at: (path) => all.get(path) }; },
  edits: (bytes) => [...settings(bytes).keys()].map((path) => ({ path, value: 'perché' })),
  rest: (bytes) => lines(bytes).filter((l) => l.startsWith('#')),
});
```

```output
✔ stenography: shape
✔ stenography: deterministic
✔ stenography: identity
✔ stenography: read-back
✔ stenography: locality
✔ stenography: independent
✔ stenography: refusal
```

The commonest fault is an offset that counts characters where the file counts bytes. Without `at`, the program above fails `identity` and `read-back`: the `é` of the comment is one character and two bytes.

## The shape

A *writer* is anything with these members. A *stenographer* is a writer that passes the suite.

| Member | Answers |
| --- | --- |
| `claims(location)` | whether a file of this name is one of its own |
| `open(bytes)` | `{ ok: true, document }`, or a refusal |
| `document.locate(path)` | `{ ok: true, start, end }`, where the value stands, or a refusal |
| `document.write(path, value)` | `{ ok: true, edit: { start, end, bytes } }`, or a refusal |

Four more members of a document are optional, and called *features*:

| Feature | Answers |
| --- | --- |
| `add(path, value)` | the splice that puts an entry where there is none |
| `remove(path)` | the splice that takes an entry away |
| `amend(staged, operation)` | the value an edit not yet saved would have after a further edit inside it |
| `shifted(path, newer)` | whether a list along the path has another length in a later document, so that the path may name something else |

- **A path** is a JSON Pointer ([RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)): `/` before each step, `~1` for a `/` inside one and `~0` for a `~`. `""` is the whole document. What a step names is the member's to say.
- **A value** is a string, a number, a bigint, a boolean, `null`, an array of values or a `Map` from strings to values. A plain object is none of these: it throws a `TypeError`, as a path that is not a string does.
- **An edit is always against the bytes as opened**, so a program can ask for several and apply them from the last to the first. Two writes of unrelated paths never overlap. An entry added or removed can overlap another edit, and then the two cannot stand together: refuse the second when `a.start < b.end && b.start < a.end`.

**Open the result before you save it.** Each answer is proved alone. Two rows renamed to one name are each right, and wrong together, and only the program that joins them can tell.

## Refusal codes

| Code | When |
| --- | --- |
| `open-unreadable` | the bytes are not in the encoding or the format expected |
| `path-malformed` | the path is not a JSON Pointer |
| `edit-target-absent` | the path names nothing |
| `edit-target-exists` | `add` where the entry already is |
| `edit-parent-scalar` | `add` under a value that holds no entries |
| `edit-unrepresentable` | the format cannot hold the value |
| `edit-read-back` | the file would not read back as the value given |

A member has codes of its own only for situations that are none of these. `reason` is for people, and may change.

## The laws

`run(host)` makes one `node:test` test of each:

| Law | Holds when |
| --- | --- |
| `shape` | the writer has the members above, and the features it declares |
| `deterministic` | the same question has the same answer, and the bytes opened are left alone |
| `identity` | writing the value a path already holds gives back the same bytes |
| `read-back` | what was written is what is read |
| `locality` | nothing else reads differently, and no comment is lost |
| `independent` | writes of unrelated paths do not overlap, and are right together; an entry added or removed overlaps another edit or is right beside it |
| `refusal` | what cannot be done is refused, with the shared codes |

The suite adds its own trials to the host's. It saves a document again with a byte order mark, with CRLF and with no last line break, writes values no host thought of, and removes entries and puts them back, one by one and in pairs. It makes the host's edits inside a staged value where there is `amend`, and a writer with `add` and no `remove` is given entries to add by the host's `adds`.

It reads with the reader the host gives it, so it shows that a member agrees with itself. That the member agrees with the format is for its own tests to show, with a reader somebody else wrote.

[spec.md](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography/spec.md) states each law and code exactly.

## The entries

| Import | Gives |
| --- | --- |
| `@stenographers/stenography` | the types; `CODES` and `FEATURES`; `steps(path)`, `parent(path)` and `below(path, within)`. It loads in a browser |
| `@stenographers/stenography/run` | `run(host, name)`, for `node:test` |
| `@stenographers/stenography/check` | `check(host)`, which answers the findings as data, for any other test runner; `LAWS`; `same`, the equality it compares values with |

A member need not import any of them at run time: the shape is all that a program asks for. The members of the family are plain JavaScript with JSDoc, so the types are here.

## Status

The specification's version is this package's: a minor one adds to it, and a major one breaks it. A law that a minor version tightens can fail a member that passed before. `spec.md` ends with the changelog.

## License

[MIT](LICENSE)
