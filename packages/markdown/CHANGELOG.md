# Changelog

## 0.5.0 — unreleased

- **Breaking: more notations are read beside an address.** With GFM's autolinks on, an address found after a quotation mark or in brackets left its text without positions, and `==mark==`, `x^2^` and `H~2~O` in that text were not read: `==m== at "www.x.org"` reads its mark. Inside such an address nothing is looked for, as before.
- **Breaking: paths are RFC 6901 in syntax.** `@` is no longer escaped as `~2`: a heading's text is written as it is, and a heading whose own text ends in `@` and digits takes its ordinal even when first (`Note@2@1`), so a step's last `@n` is always its ordinal. Paths of headings containing `@` change.
- **Breaking: refusals carry the shared codes**: `open-unreadable`, `path-malformed`, `edit-target-absent`, `edit-unrepresentable`. A path that is not a string, or a value that is not EditData (a plain object, an array with a hole), throws a `TypeError`.
- **`@stenographers/markdown`, in the stenographers monorepo.** The package takes the family's scope and passes the stenography suite, all seven laws.
- **A reference carries its target.** `parseMarkdown` puts `url` and `title` on every `linkReference` and `imageReference`, from the first definition of the label at any depth, and `hastOf`, `htmlOf` and `domOf` draw it from them: a block given alone means what it means in its file, and definitions beside it change nothing.
- **A reference keeps its label.** A paragraph, a list, a table, a quote, a directive or a figure edited, or given a new item, row or block, leaves `[text][label]`, `[label][]`, `[label]` and `![alt][label]` as they were, whether the caller drew the block alone or in its file, and wherever the definition stands. An image's alternative text is rewritten in its brackets and the label stays. A reference whose target changed, or one labelled by its own text whose text changed, is written inline.
- **An address whose text is edited becomes a link with a text**: `[www.x.org!](http://www.x.org)`, where the paragraph was written as HTML.
- **A paragraph with a quoted address can be edited**: it threw.
- **Two positions mended.** The text after a notation ends where its bytes do when they end in `&amp;amp;` (it stopped four bytes short), and an address the parser finds itself is read for notations when it holds a backslash or a `&amp;` too, as one without already was.
- **`parseMarkdown(text, markdown, defs)`** reads a piece of a file with the file's definitions, which are no part of the piece's tree.
- **Reading and opening need no DOM.** `parseMarkdown`, `outline` and the writer's `open` and `locate` run where there is no `document`; writing still needs one.
- **A byte order mark is counted.** `locate` and `write` answered three bytes too early in a file that starts with one.
- **What did not change keeps its bytes**: an item, a row or a block of a quote found unchanged is copied. An indented list in a quote moved to the margin.
- **Writing a preamble that has no blocks leaves it**: its comments were deleted.
- **A lone surrogate is refused** as `edit-unrepresentable`: it was written as U+FFFD.
- **Large files are written faster.** Only the definitions whose label occurs in the section are read again with each piece of it.
- **A new emphasis takes its block's character.** An emphasis with no old bytes is written with the underscore where its block's first emphasis uses it (`_` and `__` each on their own), and only at a plain edge (nothing, white space or punctuation on each side); the asterisk everywhere else. The block's, not the file's: a paragraph with no emphasis takes the asterisk.
- **The style never costs a node its Markdown.** `writeNode` writes in the author's style first and, where those bytes do not read back (a `[label]` with a bracket typed against it, an underscore the flanking rule refuses), once more plainly: the reference inline, the asterisk.

## 0.1.0 — 2026-10-29

- **First release on npm.** stenographers was extracted from beltype-studio-experiment's Markdown work and lived in this repository unpublished. It is now `stenographers` on npmjs.org, its repository is Codeberg, and a workflow publishes a release tag from the GitHub mirror, by npm trusted publishing.
