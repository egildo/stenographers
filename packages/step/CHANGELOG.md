# Changelog

## 0.4.0 — 2026-12-24

- **Breaking: an instance number past 9007199254740991 is refused**, at `open`, by `instances` and in a reference given. It was read as its neighbour, and a path could reach the wrong instance.
- **Breaking: a file cut short inside its last `ENDSEC;` does not open**, nor one where another word begins with `ENDSEC`.
- **U+FEFF first in a string is read as part of it.** It was dropped, so it could not be taken out.
- **An integer past what a real holds is `edit-unrepresentable`** over a real. `write` answered `undefined`.

## 0.3.0 — 2026-12-24

- **Breaking: an instance's `attributes` are read when first asked for**, by a getter. A spread, `JSON.stringify` and `structuredClone` leave them out.
- **Breaking: a value nested more than 500 deep is refused**, at `open` and by `instances`. One some thousands deep overflowed the stack.
- **Breaking: an array with a hole throws a `TypeError`.** Over a list as long, it passed for the value already there.
- **Breaking: Node 22 or later.**
- **What was read goes back as the bytes it was**, letters beyond ASCII and comments inside a list included.
- **`add` at a number no double holds is `edit-read-back`.** It was read back as another number.
- **Opening is faster and holds less memory**, and `remove` no longer reads the file again.

## 0.2.0 — 2026-12-01

- **Breaking, in reading: a reference is a `Map` of one entry.** `#13` reads as `"#"` to the number 13, where 0.1.0
  read the string `"#13"`. A node from `instances` keeps its `kind` (`reference`) and its `source` (`#13`); only its
  `value` changes. `"#"` is no keyword, so the `Map` is never taken for a typed value.
- **A reference is written as any value.** Over a reference, over `$` or any other value, as a member of a list
  written whole, inside a new instance. The number is a whole number from 1, given as a number or a bigint. A list
  that holds references is written whole like any other, and a member that keeps its value keeps its bytes.
  `reference-fixed` is gone: nothing is left for it to refuse.
- **`add` and `remove` of an instance.** `add` at `/#N` writes `#N=KEYWORD(…);` and the file's line ending before
  the first instance numbered higher, or before `ENDSEC` when none is: where IfcOpenShell writes it. `remove` at
  `/#N` takes the instance from `#` to `;`, with its line ending when it has a line of its own. Neither looks for
  the references that name an instance: keeping them whole is the caller's, who sees every staged edit. Both are
  read again before they are answered. The features declared are `add` and `remove`; it passes all seven laws of
  the stenography suite, whose edits are writes.

## 0.1.0 — 2026-11-10

- **First version: values by number.** Provenance's STEP writer, by shape, for ISO 10303-21, the text an IFC file is
  written in. A path names an instance by its number, then an attribute by position, a list's member by position
  and a typed value's inside by its keyword; a reference is a leaf. A write is a splice of one value's token,
  spelled as IfcOpenShell 0.8.5 spells it: reals as C's `%.17g`, ties to even; strings with `\X2\` and `\X4\` runs.
  The old token decides between real and integer and between string and enumeration. `instances`, `real` and
  `string` are exported. No features yet: the key and `shifted` are next. It passes all seven laws of the
  stenography suite.
