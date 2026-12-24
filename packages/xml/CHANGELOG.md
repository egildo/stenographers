# Changelog

## 0.3.0 — unreleased

- **Breaking: `scope` is no longer a Map.** An element's `scope` answers `scope.get(prefix)` and nothing else of a
  Map's: it holds its own declarations and a link to the scope above, where each element that declared a prefix held a
  copy of them all, and a 42 kB BCF ended the process.
- **Breaking: more than 256 elements that declare a namespace, each inside the other, are refused.** `root` throws and
  `open` answers `open-unreadable`. A file as deep that declares less opens as before.
- **Breaking: a DOCTYPE is read whole.** `<!DOCTYPE a foo>`, or a `SYSTEM` or `PUBLIC` without its literals, is refused.
  A `>` or a `[` inside a literal, which was refused, is read.
- **Breaking: an array with a hole is not a value.** `write` throws a TypeError, as for a plain object.
- **Breaking: Node 22 or later**, as `engines` says.
- **`write` costs its value, not the file.** The new bytes are read back in one tag, between the delimiters that stand
  around the old value in the file. If the old value is not found there, the bytes changed since `open` say, the write
  is `edit-read-back`.
- **`insert` takes a list.** The bytes are those of its elements put in one after the other; an empty list changes
  nothing. What goes in is read back in the scope of its place, and no longer with the whole document.
- **Reading is faster.** Bytes are counted in a loop, and the count is checked against the file's length.
- **An SVG is written with a `claims` for `.svg`.**

## 0.2.0 — 2026-12-12

- **`make` writes a new document, and `insert` adds an element.** Two plain functions beside the reading, so a BCF
  writer writes no XML of its own. `make(element)` takes `{ name, attributes, children }` and gives the bytes of a
  document: the UTF-8 declaration, an LF and the element on one line, escaped by the writer's rules, the same data
  giving the same bytes. `insert(bytes, path, element, at)` puts an element in as a child of the element at a path, at
  a position, by one insertion of bytes, following the whitespace that stands before its neighbour, and turns `<a/>`
  into `<a>…</a>` by its one `/`. Both read their bytes again with `root` and give them only when the element reads
  back as given. Refused, by name: what is not of their types, a name that is no QName, a character XML 1.0 does not
  allow, a lone surrogate, an undeclared prefix, an attribute twice under two prefixes, a forbidden declaration, a
  path to no element, a position past the last, a leaf holding text. `xmlWriter` and `root` are unchanged, and so is
  `@stenographers/stenography`.
- **Adjacent strings are one text.** Before its first release, the fuzzing gave `]]` and `>` as two strings, which
  escaped apart wrote `]]>`. They are joined, then escaped.
- **Attributes are a plain object.** Before its first release, a Map, a Date or an object with inherited keys was
  written as no attributes at all. Such attributes are refused with a TypeError.

## 0.1.0 — 2026-12-07

- **First version: values by position.** Provenance's XML writer, by shape, for UTF-8 XML 1.0 with namespaces, the
  text an IDS file is written in. A path names an element by its position among its parent's child elements, and an
  attribute by `@` and its name as written. A write is a splice of an attribute's value inside its quotes, or of a
  leaf's text between its tags, escaped in the old quote and the file's line ending; a value already there keeps its
  bytes. `root` is exported: the reading the writer itself uses, with namespaces resolved and every span in bytes,
  a BOM counted. No features: `add`, `remove` and `shifted` are next. It passes all seven laws of the stenography
  suite, over its fixtures and over buildingSMART's own IDS files.
- **It reads only well-formed XML.** Before its first release, reviewers fed it what expat refuses, and it read it.
  Now it refuses each, with a reason that names the cause: a raw character XML 1.0 forbids, a name that is no QName,
  an expanded attribute name twice, a namespace declaration Namespaces in XML 1.0 forbids, a DOCTYPE out of place or
  with no name, `]]>` in text, `--` in a comment, a PI with no target or the target `XML`, a declaration out of
  order, and an unknown entity or a bare `&` after a child element. A deep file opens, as deep as `root` reads. The
  bytes of a write are its own, never a view of the file.
