# Changelog

## 0.5.0 — unreleased

- **Breaking: more notations are read beside an address.** With GFM's autolinks on, an address found after a quotation mark or in brackets left its text without positions, and `==mark==`, `x^2^` and `H~2~O` in that text were not read: `==m== at "www.x.org"` reads its mark. Inside such an address nothing is looked for, as before.
- **Breaking: paths are RFC 6901 in syntax.** `@` is no longer escaped as `~2`: a heading's text is written as it is, and a heading whose own text ends in `@` and digits takes its ordinal even when first (`Note@2@1`), so a step's last `@n` is always its ordinal. Paths of headings containing `@` change.
- **Breaking: refusals carry the shared codes**: `open-unreadable`, `path-malformed`, `edit-target-absent`, `edit-unrepresentable`. A path that is not a string, or a value that is not EditData (a plain object, an array with a hole), throws a `TypeError`.
- **Breaking: `write` reads its result back**, and refuses with `edit-read-back` what the file would not say: a block of another section changed (a definition it needs deleted, or another put before it), the frontmatter gained or lost, a value that would not read as given. It was written, and the file said something else. The blocks on either side are read, and the whole file where they cannot tell.
- **Breaking: no path comes to name another section.** A heading renamed, typed or deleted so that a path already in the file would lead elsewhere (`# A` renamed `B` where a `# B` follows) is refused with `edit-read-back`. An unused name is free, and a section set to nothing may be deleted even when a namesake then takes its path.
- **Breaking: a value's entry is exactly one block.** A second element, text beside it, or a comment alone is `edit-unrepresentable`: all but the first element was dropped without a word.
- **Breaking: an ordered list that counts by ones goes on counting** when an item is put in or taken out: `1. 2. 3.` with one more is `1. 2. 3. 4.`, where it was `1. 2. 2. 3.`. A list that repeats one number goes on repeating it, any other keeps its numbers, and a list whose first item goes keeps its start.
- **Breaking: `shifted` counts the first of a name too**, at every step of the path: `/A` and `/A/x` are shifted by a second `# A`, where only a path with an ordinal was. A heading that is gone has not shifted.
- **Breaking: `writeFlow` answers `text` and `spans`** and no `report`. A block may say `firm`, that its bytes are still of the kind its old ones were.
- **Breaking: Node 22 or later**, as `engines` says.
- **`@stenographers/markdown`, in the stenographers monorepo.** The package takes the family's scope and passes the stenography suite, all seven laws.
- **A reference carries its target.** `parseMarkdown` puts `url` and `title` on every `linkReference` and `imageReference`, from the first definition of the label at any depth, and `hastOf`, `htmlOf` and `domOf` draw it from them: a block given alone means what it means in its file, and definitions beside it change nothing.
- **A reference keeps its label.** A paragraph, a list, a table, a quote, a directive or a figure edited, or given a new item, row or block, leaves `[text][label]`, `[label][]`, `[label]` and `![alt][label]` as they were, whether the caller drew the block alone or in its file, and wherever the definition stands. An image's alternative text is rewritten in its brackets and the label stays. A reference whose target changed, or one labelled by its own text whose text changed, is written inline.
- **An address whose text is edited becomes a link with a text**: `[www.x.org!](http://www.x.org)`, where the paragraph was written as HTML.
- **A paragraph with a quoted address can be edited**: it threw.
- **Two positions mended.** The text after a notation ends where its bytes do when they end in `&amp;amp;` (it stopped four bytes short), and an address the parser finds itself is read for notations when it holds a backslash or a `&amp;` too, as one without already was.
- **`parseMarkdown(text, markdown, defs)`** reads a piece of a file with the file's definitions, which are no part of the piece's tree.
- **Reading and opening need no DOM.** `parseMarkdown`, `outline` and the writer's `open` and `locate` run where there is no `document`; writing still needs one.
- **A byte order mark is counted.** `locate` and `write` answered three bytes too early in a file that starts with one.
- **What did not change keeps its bytes**: an item, a row, a cell's or a paragraph's node, or a block of a quote, a directive or an item found unchanged is copied, wherever among its siblings it stands. They were paired from both ends, so two edits apart wrote everything between them anew. An indented list in a quote moved to the margin.
- **What stands between blocks is kept, once.** A comment or a definition goes with the block it stood before, or with the next that stays; it was lost or doubled when blocks moved or went, and an emptied preamble lost its frontmatter. In a quote, a directive or an item it changed lane, refused or was lost.
- **Blocks are never glued.** Two that stood side by side keep the white space between them, any others get a blank line, frontmatter, comments and the next section counted. An empty comment keeps apart two that would read as one: lists of one marker, and an indented block after a list, a footnote or another.
- **A new list, quote, fence or rule is Markdown**: it was raw HTML. What Markdown cannot say is still raw HTML, with its blank lines as `&#10;`, since a blank line ended it.
- **A file whose every line ends in CRLF keeps to it.** What was new in it ended in LF, and a paragraph of several lines had its other lines escaped anew when one was edited.
- **Something empty can be typed into**: a heading, an item, a quote or a fence with nothing in it lost the first text given to it, and a heading can be emptied.
- **A paragraph with a hard break in it stays Markdown when it is edited**: it became raw HTML.
- **An underlined heading leaves the definitions above it alone**: one on the line before was taken for a part of the heading, and went with it.
- **A lone surrogate is refused** as `edit-unrepresentable`: it was written as U+FFFD.
- **Large files are written faster.** Only the definitions whose label occurs in the section are read again with each piece of it.
- **A new emphasis takes its block's character.** An emphasis with no old bytes is written with the underscore where its block's first emphasis uses it (`_` and `__` each on their own), and only at a plain edge (nothing, white space or punctuation on each side); the asterisk everywhere else. The block's, not the file's: a paragraph with no emphasis takes the asterisk.
- **The style never costs a node its Markdown.** `writeNode` writes in the author's style first and, where those bytes do not read back (a `[label]` with a bracket typed against it, an underscore the flanking rule refuses), once more plainly: the reference inline, the asterisk.

## 0.1.0 — 2026-10-29

- **First release on npm.** stenographers was extracted from beltype-studio-experiment's Markdown work and lived in this repository unpublished. It is now `stenographers` on npmjs.org, its repository is Codeberg, and a workflow publishes a release tag from the GitHub mirror, by npm trusted publishing.
