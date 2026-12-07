# Changelog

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
