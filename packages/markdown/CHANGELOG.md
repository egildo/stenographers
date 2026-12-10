# Changelog

## Unreleased

- **`@stenographers/markdown`, in the stenographers monorepo.** The package moves to `packages/markdown` and takes the family's scope; its code is unchanged except below.
- **It passes the stenography suite** (`@stenographers/stenography`): all seven laws.
- **Refusals carry the shared codes**: `open-unreadable`, `path-malformed`, `edit-target-absent`, `edit-unrepresentable`. A path that is not a string, or a value that is not EditData (a plain object), throws a `TypeError`.
- **Paths are RFC 6901 in syntax.** `@` is no longer escaped as `~2`: a heading's text is written as it is, and a heading whose own text ends in `@` and digits takes its ordinal even when first (`Note@2@1`), so a step's last `@n` is always its ordinal. Paths of headings containing `@` change.
- **A reference keeps its label.** A reference link or image (`[text][label]`, `[label][]`, `[label]`, `![alt][label]`) whose paragraph is edited is written as it was, in a paragraph, a list, a table, a quote and a directive alike: it was written inline (`[text](url)`) once anything beside it changed. Every read-back now reads with the file's definitions (`readBack` in `src/write.js`). A reference whose target changed, or one labelled by its own text whose text changed, is written inline, as before.
- **A new emphasis takes its block's character.** An emphasis with no old bytes is written with the underscore where its block's first emphasis uses it (`_` and `__` each on their own), and only at a plain edge (nothing, white space or punctuation on each side); the asterisk everywhere else, as before. The block's, not the file's: a paragraph with no emphasis still takes the asterisk.
- **The style never costs a node its Markdown.** `writeNode` writes in the author's style first and, where those bytes do not read back (a `[label]` with a bracket typed against it, an underscore the flanking rule refuses), once more plainly: the reference inline, the asterisk.

## 0.1.0 — 2026-10-29

- **First release on npm.** stenographers was extracted from beltype-studio-experiment's Markdown work and lived in this repository unpublished. It is now `stenographers` on npmjs.org, its repository is Codeberg, and a workflow publishes a release tag from the GitHub mirror, by npm trusted publishing.
