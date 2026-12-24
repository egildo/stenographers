# Changelog

## 0.3.0 — unreleased

- **Breaking: a container is only an element whose blocks lie in it, in order, as the parser reads them.** Any other is a block of its parent, and what it holds has a path without its step: a table whose `<tbody>` or `<tr>` is not written, an element that holds a `<b>` left open in one of its paragraphs, a table with content the parser moves out of it. Such a page made `open` or `write` throw, or was written back wrong.
- **Breaking: a `<template>`, a `<style>` and a `<script>` that holds no data have no path**, though one with an `id` was listed; nor has a body with content after its `</body>`.
- **Breaking: a write that changes anything outside its blocks is refused** as `edit-read-back`: an end tag too many that closes the container early, a `<b>` or a comment left open that runs on into the next section, or that swallows a comment, a script or a data block between two blocks. A leak already in the file is mended on the container above.
- **Breaking: Node 22 or later**, as `engines` says, or a browser of 2024: the package uses `Map.groupBy` and `isWellFormed`.
- **A page that leaves end tags out is written back as it was.** The last block of a body ended with the file, so any write to the body doubled `</body></html>`.
- **A byte order mark is counted**, where every edit landed three bytes early; `outline` reads a text that still holds one.
- **A lone surrogate is refused** as `edit-unrepresentable`, in a block and in a data block; it was written as U+FFFD, or made `write` throw.
- **An array with a hole is not a value** and throws a `TypeError`.
- **A page nested more than 1,000 elements deep has no paths**; one some thousands deep made `open` throw.
- **White space follows the author more closely.** A block inserted between blocks written side by side gets no line break of its own, so a list that leaves out `</li>` takes a new item, where most were refused; a block deleted takes the white space before it only where the next has its own.
- **`writeRun` matches blocks in one pass.** Among blocks with the same bytes, an entry after one moved back may take another of them than before.
- **A data block is read back in its own tag, not the page.** A container's write costs a little more, for the comparison of what stands around it.
- **`outline`'s runs carry their element**, `node`.
- **parse5 8.1.1**, which mends its published denial of service (GHSA-wp8c-jm64-5g84).

## 0.2.0 — 2026-11-08

- **Data blocks.** A `<script>` with an `id` whose `type` ends in `json` has a path of its own, its id under the
  container it sits in, and a value of its own, its text; the write replaces the text between its tags and keeps
  everything else. Text that would end the element early is refused as `edit-read-back`. `outline` lists it with
  `tag` `script` and no blocks. The suite runs over BelType's bill specimen as well.

## 0.1.0 — 2026-11-08

- **First version.** Provenance's HTML writer, by shape, at the grain of blocks: a path names a container by its
  id, the value is its blocks, an unchanged block keeps its bytes, a changed one is written whole. It passes all
  seven laws of the stenography suite.
