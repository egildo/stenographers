# Stenography

**0.4.0.** The contract a stenographer meets.

A stenographer writes an edited value back over its old bytes, in the author's style, and touches nothing else. This specification says what that means precisely enough for a suite to check it. How a document is read into values, how edits are staged and how files are written are outside it, and are the caller's.

## Terminology

- **Bytes as opened**: the `Uint8Array` that `open` was given. Every answer is against these bytes.
- **Path**: the address of one value, in RFC 6901 syntax: `/` before each step, `~0` for `~` and `~1` for `/`, no other escape. `""` is the root. What a step names (a key, an index, a heading) is the member's.
- **Parent**: a path without its last step.
- **Below**: a path is below another when it starts with all of the other's steps and has more.
- **Value**: an `EditData`: a string, number, bigint, boolean or null; an array of values, with no holes; or a `Map` from strings to values. A plain object is not a value. What a value means is the member's.
- **Splice**: `{ start, end, bytes }`: replace bytes `start` to `end` of the bytes as opened with `bytes`. Offsets count bytes. `0 <= start <= end <= length`.
- **Overlap**: two splices overlap when each starts before the other ends. Two insertions, whose `start` is their `end`, do not at one offset.
- **Together**: splices that do not overlap are applied from the last to the first, by `start` and then by `end`. Two insertions at one offset stand in the order the caller chooses.
- **Refusal**: `{ ok: false, code, reason }`. `code` is a stable kebab-case word; `reason` is for people.
- **Writer**: anything with the shape below.
- **Stenographer**: a writer that passes the suite.
- **Member**: a writer held to this specification.

## The shape

The types are those of this package's `index.ts`. Required are `claims(location)` and `open(bytes)`, and on the document `locate(path)` and `write(path, value)`. The **features** `add`, `remove`, `amend` and `shifted` are optional; an absent one means the member does not do it. Whether one path is below another is settled in Terminology, by whole steps, and no member is asked.

A writer carries no version and no vendor. Conformance is shown by passing the suite, not by a field.

## Refusal codes

In a situation of this table, a member must answer its code. Any other refusal carries a stable kebab-case code of the member's own.

| Code | When |
| --- | --- |
| `open-unreadable` | `open` cannot read the bytes (not the expected encoding, or not parseable) |
| `path-malformed` | the path's syntax is wrong |
| `edit-target-absent` | the path names nothing |
| `edit-target-exists` | `add` where the entry is already there |
| `edit-parent-scalar` | `add` under a value that cannot hold entries |
| `edit-unrepresentable` | the format cannot hold this value: a lone surrogate, say, where it has no escape for one |
| `edit-read-back` | the write would not read back as the value given |

## The laws

Each law is a *must*, and its name is the name of its test. A host (see The suite) supplies the reader the laws read values with, and the equality they compare by.

1. **`shape`**. The required members are functions. A feature is present exactly when the host declares it.
2. **`deterministic`**. The same arguments get the same answers, and the bytes handed to `open` are never changed.
3. **`identity`**. Writing the value a path already holds answers a splice whose bytes equal the bytes it replaces.
4. **`read-back`**. A write, a removal or an adding that cannot meet its clause below is a refusal, never a splice.
   - After a `write` splice is applied, the path reads as the value written. When the value names its own path, as a Markdown heading names its section, the write moves it, and the host names the path to read.
   - After a `remove` splice the path is gone, or, where `shifted` says it is a position, another entry may stand there.
   - After an `add` splice the path reads as the value added.
   - An `amend` of a staged value answers that value with the operation in it, and leaves the staged one as it was.
5. **`locality`**.
   - A `write` splice lies inside the span `locate` gives for the edited path or for its parent.
   - After any splice is applied, every listed path that is not the edited one, below it or above it reads as before. For an adding or a removal, the paths that `shifted` says are positions are excepted: there, the entries of the list but the one added or removed are the same, in the same order.
   - What the host lists as read by no path, a comment say, is there after a write or an adding as many times as before. A removal may take what is attached to its entry. A value written whole replaces what stood inside it, comments and all, so a host lists what stands outside every value it edits.
6. **`independent`**.
   - The splices of two writes, neither path at or below the other, do not overlap. Applied together, any number of them, each path reads as the value written, and every listed path unrelated to them all reads as before.
   - The splices of an adding or a removal and of any other edit, neither path at or below the other, may overlap, and a caller then sees that they cannot stand together. Where they do not, they do together what each does alone.
7. **`refusal`**. A value that is not `EditData`, or a path that is not a string, throws a `TypeError`. A malformed path, a path that names nothing, a value the format cannot hold and bytes `open` cannot read are refusals, with the codes above.

A member proves one write, against the bytes as opened, and cannot see what else is staged. A name that two edits come to share, two rows renamed to one key say, is therefore the caller's, and whoever applies several edits opens the result before saving it.

Style is not a law: copy the nearest sibling, take the line ending from the first break that ends a line of the format, ask the caller for no style options. A member that cannot write a value in place may refuse it, rewrite an enclosing value or write it in another notation the format allows; each is conformant while the laws hold.

## The suite

`run(host)` from `@stenographers/stenography/run` registers one `node:test` test per law. `check(host)` from `@stenographers/stenography/check`, for any other test runner, answers one finding per law (its failures, or the reason it is skipped) and registers nothing.

A host is:

- `writer`, and the `features` it declares;
- `corpus`: documents `open` must take;
- `read(bytes)`: the paths in a document and the value at each;
- `edits(bytes)`: writes that must succeed, so that a writer that refuses everything fails. Each may name `at`, the path its value reads back at when the write moves it;
- where `add` is declared and `remove` is not, `adds(bytes)`: entries that must be added, each by the path it is then read at;
- optionally `rest(bytes)`: the strings a document holds that no path reads (its comments, its definitions) and that stand outside every value in `edits`, each as often as it stands there;
- optionally `equal`: the equality of two values;
- optionally `unreadable`: bytes to refuse as `open-unreadable`;
- optionally `known`: laws the member knowingly fails, each with its reason, reported as skips. A law listed there that no longer fails is a failure.

The suite adds to what the host hands over:

- **Documents.** From the smallest document that has edits it makes up to three more, as other tools would save it: with a byte order mark, with CRLF line ends, with no line break at the end. Every law runs on them as on the rest, `read` and `edits` are asked about their own bytes, and a finding names the document it is about.
- **Values.** At each path that has an edit it writes `1n` and a lone surrogate. The member may refuse either; it must not throw, and what it answers must read back by the host's `equal`.
- **Removals.** Where `remove` is declared, it removes the listed paths and their parents, and where `add` is too, adds back each value the host reads there. The member may refuse a removal, but not all of them, and not the adding of what was there. A removal that changes no byte has removed nothing.
- **Amendments.** Where `amend` is declared, it sets each of the host's edits inside the value of its parent, where the host reads one, and none may be refused. Where no edit stands so, it sets one entry to the value it has.
- **Pairs.** It takes the entries it removed two at a time, the nearest first, a hundred pairs of a document at most. It joins the two removals, one's adding back with the other's removal, and the two addings back. A pair that overlaps passes, and any other must read as `independent` says. Where one entry's removal moves the other's place in a list, only the removals are joined.

It tries values and removals at no more than a hundred paths of a document, evenly from its first to its last. It joins no write with an adding or a removal, and no two addings to one list: those a member tries in its own tests.

A host reads with the member's own reader, so the suite shows a member agreeing with itself, not with the format. An outside reader of the format belongs in the member's own tests.

## Versions

This specification's version is the package's. A *normative* change alters what conformance means: a minor version when it only adds, a major one when it breaks. An *informative* change is a patch. The changelog sorts every change into one of the two.

## Changelog

- 0.1.0: the first release.
- 0.2.0: `inside` is no longer a feature. Below is the specification's own, by whole steps, which every member's `inside` already was; a member may keep one, outside the contract.
- 0.3.0: an edit may name `at`, the path its value reads back at, for a write that moves its own path (a heading renamed). Normative, and it only adds: a host that names none is read as before.
- 0.4.0: normative, and it only adds.
  - `independent` applies unrelated edits together and reads the result. It compared the bytes of two splices in either order, which could not differ.
  - `independent` holds of `add` and `remove`: their splices overlap those of another edit, or are right beside them. The suite joins them in pairs.
  - `read-back` and `locality` hold of `add` and `remove`, and of what no path reads, once a host lists it (`rest`).
  - The suite makes documents and values of its own.
  - An array with a hole is not a value.
  - A known failure that no longer fails, a feature declared and never tried, and an `unreadable` that is not a `Uint8Array` are failures.
  - `below` and `parent` answer as before, and faster.
- Unreleased, 0.5.0: normative, and it only adds.
  - A removal is held to its entry where `shifted` answers true too: a splice that changes nothing, or that takes the entry beside it, is a failure.
  - `add` is tried without `remove`, on what the host gives (`adds`). `amend` is tried. Either one declared and never tried is a failure.
