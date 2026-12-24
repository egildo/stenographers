# Changelog

## 0.6.0 — 2026-12-24

- **Breaking: a write that would move another section is `edit-read-back`**, as when `## B` made `# B` would take in the `## C` after it. The sections below the one written may still move with it.

## 0.5.0 — 2026-12-24

- **Breaking: `write` reads its result back**, and answers `edit-read-back` where the file would not say what was given: another section changed, the frontmatter came or went, or a block reads otherwise.
- **Breaking: no path comes to name another section.** Renaming `# A` to `B` where a `# B` follows is `edit-read-back`. A section may still be deleted when a namesake then takes its path.
- **Breaking: an entry holds exactly one element**, or is `edit-unrepresentable`. All but the first were dropped.
- **Breaking: `shifted` counts the first of a name too.** A second `# A` shifts `/A` and `/A/x`. A heading that is gone shifts nothing.
- **Breaking: a list that counts by ones goes on counting** when an item is put in or taken out: `1. 2. 3. 4.`, where it was `1. 2. 2. 3.`. A list that repeats one number goes on repeating it.
- **Breaking: with `autolinks` on, the text around a quoted or bracketed address is read for `==mark==`, `x^2^` and `H~2~O`**, as any other text is.
- **Breaking: `writeFlow` answers `text` and `spans`**, and no `report`. A block may be marked `firm`: its bytes are still of the kind its old ones were.
- **Breaking: an array with a hole throws a `TypeError`.**
- **Breaking: Node 22 or later.**
- **A reference carries its target.** `parseMarkdown` puts `url` and `title` on every reference, so a block drawn alone means what it means in its file.
- **A reference keeps its label** when the paragraph, list, table or quote around it is edited. One whose target changed is written inline, and so is one in an item edited together with the item beside it added or removed.
- **What did not change keeps its bytes wherever it stands**: an item, a row, a cell or a block of a quote. Two edits apart wrote everything between them anew.
- **What stands between blocks is kept, once.** Comments, definitions and frontmatter were lost or doubled when blocks moved or went.
- **Two blocks are never joined.** A new one gets a blank line on each side. Where Markdown would still read two as one, it gets another marker or an empty comment.
- **A new list, quote, fence or rule is Markdown.** It was raw HTML.
- **A paragraph stays Markdown when it holds a hard break or an edited address.** It became raw HTML.
- **A new emphasis takes its block's character**, `_` or `*`, and `*` where `_` would not be read.
- **A style that would not read back gives way to a plain one**, before the block becomes HTML.
- **A file with CRLF throughout keeps to it** in new text.
- **An empty heading, item, quote or fence can be typed into**, and a heading can be emptied.
- **An underlined heading leaves the definition on the line above it alone.**
- **A paragraph with a quoted address can be edited.** It threw.
- **A text that follows a notation and ends in `&amp;amp;` has its full span.** It stopped four bytes short.
- **A byte order mark is counted.** Every edit landed three bytes early.
- **A lone surrogate is `edit-unrepresentable`.** It was written as U+FFFD.
- **`parseMarkdown(text, markdown, defs)`** reads a piece of a file with the file's definitions.
- **Reading and opening need no DOM.** Writing still does.
- **Long lists, and files with many definitions, are written faster.** Another write takes a little longer, for reading back.

## 0.4.0 — 2026-10-31

- **Breaking: the package is `@stenographers/markdown`**, in the stenographers monorepo, and passes the stenography suite.
- **Breaking: paths are RFC 6901 in syntax.** `@` is no longer escaped as `~2`, and a heading whose own text ends in `@` and digits always takes its ordinal: `Note@2@1`.
- **Breaking: refusals carry the shared codes**: `open-unreadable`, `path-malformed`, `edit-target-absent` and `edit-unrepresentable`. A path that is not a string, or a plain object as a value, throws a `TypeError`.

## 0.1.0 — 2026-10-29

- **First release on npm.** stenographers was extracted from beltype-studio-experiment's Markdown work and lived in this repository unpublished. It is now `stenographers` on npmjs.org, its repository is Codeberg, and a workflow publishes a release tag from the GitHub mirror, by npm trusted publishing.
