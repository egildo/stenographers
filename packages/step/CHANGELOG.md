# Changelog

## 0.3.0 — unreleased

- **Breaking: an instance's `attributes` are read when first asked for**, by a getter, and kept. Spreading an instance,
  `JSON.stringify` and `structuredClone` leave them out. The whole file is still checked first: `open` and `instances`
  refuse what they refused, in the same words.
- **Breaking: a value nested over 500 deep is refused**, at `open` and by `instances`. Some 4,000 deep, a write overflowed
  the stack.
- **Breaking: an array with a hole is not a value** and throws a `TypeError`. Over a list as long, it passed for the value
  already there.
- **What was read goes back as the bytes it was.** A file that holds a letter beyond ASCII as it is, in UTF-8 or any other
  encoding, had it changed by a write of the value already there; a list with such a member could not be edited; and a
  comment inside a member kept was changed without a word.
- **Opening is about three times faster and holds a quarter of the memory**: a 53 MB model in 0.7 s and 187 MB, where it
  took 2.1 s and 780 MB. Reading every attribute of it takes 1.1 s, where it took 1.5.
- **`remove` no longer reads the file again**: some 4 microseconds in that model, where it took over 2 s.
- **`add` at a number no double holds is refused** as `edit-read-back`. It was written, and read as another number.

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
