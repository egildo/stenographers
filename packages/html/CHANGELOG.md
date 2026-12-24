# Changelog

## 0.3.1 — 2026-12-24

- **A no-break space between blocks stands once, where it stood**, and so does any other space HTML does not collapse. It was taken for indent and copied before each new block.

## 0.3.0 — 2026-12-24

- **Breaking: an element is a container only when its blocks lie in it, in order, as the parser reads them.** Any other, such as a table whose `<tbody>` is not written, is a block of its parent, and a path inside it loses its step. Such a page made `open` or `write` throw, or was written back wrong.
- **Breaking: a `<template>`, a `<style>` and a `<script>` that holds no data have no path**, nor has a body with content after its `</body>`.
- **Breaking: a write that changes anything outside its blocks is `edit-read-back`**, as when a `<b>` or a comment is left open. A leak already in the file is mended on the container above.
- **Breaking: Node 22 or later**, or a browser of 2024.
- **A page that leaves out end tags is written back as it was.** Any write to its body doubled `</body></html>`.
- **A byte order mark is counted.** Every edit landed three bytes early.
- **A lone surrogate is `edit-unrepresentable`.** It was written as U+FFFD, or made `write` throw.
- **An array with a hole throws a `TypeError`.**
- **A page nested more than 1,000 deep has no paths.** One some thousands deep made `open` throw.
- **White space follows the author more closely.** A block put between two that touch gets no line break, so a list that leaves out `</li>` takes a new item. A block deleted takes the white space before it only where the next has its own.
- **`writeRun` matches blocks in one pass.** Among blocks with the same bytes, one after a moved block may stand for another of them than before.
- **A data block is read back in its own tag**, not with the page.
- **`outline` gives each run its element**, as `node`.
- **parse5 8.1.1**, which mends a denial of service (GHSA-wp8c-jm64-5g84).

## 0.2.0 — 2026-11-08

- **Data blocks.** A `<script>` with an `id` whose `type` ends in `json` has a path of its own, its id under the
  container it sits in, and a value of its own, its text; the write replaces the text between its tags and keeps
  everything else. Text that would end the element early is refused as `edit-read-back`. `outline` lists it with
  `tag` `script` and no blocks. The suite runs over BelType's bill specimen as well.

## 0.1.0 — 2026-11-08

- **First version.** Provenance's HTML writer, by shape, at the grain of blocks: a path names a container by its
  id, the value is its blocks, an unchanged block keeps its bytes, a changed one is written whole. It passes all
  seven laws of the stenography suite.
