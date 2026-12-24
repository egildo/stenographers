# Prevent a Markdown heading edit from silently adopting an untouched sibling

**Proposed release gate · Markdown · reproducible locality failure · v0.12.0**

A manual has two chapters under one title. An editor promotes the first chapter. Its text fits in a single byte splice. The next chapter keeps every byte, yet the writer has changed which section owns it. A saved bookmark, a translation keyed by section, and a pending edit can all lose their target.

## Reproduction

Run as an ES module from the checkout, using the same DOM as the tests.

```js
import './packages/markdown/test/dom.js'
import { markdownWriter, outline } from '@stenographers/markdown/writer'
import { parseMarkdown } from '@stenographers/markdown/parse'

const before = '# A\n\n## B\n\n## C\n\nText.\n'
const file = Buffer.from(before)
const { document: d } = markdownWriter().open(file)
const { edit: e } = d.write('/A/B', [['<h1>B</h1>', '## B', false]])
const after = Buffer.concat([
  file.subarray(0, e.start), e.bytes, file.subarray(e.end)
]).toString()
for (const s of [before, after]) console.log([...outline(parseMarkdown(s), s).runs.keys()])
```

Observed keys before are `["","/A","/A/B","/A/C"]`. Afterwards they are `["","/A","/B","/B/C"]`. The splice replaces bytes 5 through 10. The promotion of B accounts for the change to its own address. C was a sibling, outside B under [the whole-step definition](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/spec.md#L7-L15). Its disappearance from `/A/C` violates locality. This is a single write. No second editor or collision is required.

## Why reading the whole document again is insufficient

[`unread`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/markdown/src/writer.js#L121-L154) checks that nodes on either side retain their positions modulo the splice and their content modulo source positions. It then builds the new outline. The final guard checks whether an old key that **still exists** now denotes a different heading. An absent key gets through the `heading &&` guard. Promoting B leaves the C node identical and the old C key absent. Both tests succeed.

The earlier fix for [issue 10](https://codeberg.org/egildo/stenographers/issues/10) addressed substitution at an existing address. This is the complementary case. The [host](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/markdown/test/stenography.test.js) predominantly changes heading text while preserving rank, so its successful rename tests give little evidence about reparenting.

## Use the identity already present in the implementation

[CommonMark defines heading rank](https://spec.commonmark.org/0.31.2/#atx-headings). The outline and its path stability are the editor’s additional semantics. [ProseMirror’s mapped positions](https://prosemirror.net/docs/ref/#transform.MapResult) are useful prior art here. A surviving piece of content and a surviving address are separate observations.

The merged outline is built from the original node objects before and after the edit. For each pre-existing unrelated path, require its old heading object at that same path. A missing heading is as decisive as a different one. Exempt the edited run and explicitly permitted descendant moves. Keep a separate check against taking over somebody else’s address. Determine how empty-value deletion and numbered siblings interact with that rule, since the current loop skips all paths on deletion.

For the next release I would refuse a promotion that adopts unrelated sections with `edit-read-back`. A future outline operation could report every move to an editor that intends structural change. Making the simple writer implicitly authorize those moves deprives the caller of that choice.

## Acceptance criteria

- [ ] Reproduce the promotion above and refuse it. Keep a safe rank change from `## B` to `### B` in the same fixture working when the unrelated paths survive.
- [ ] Cover demotion, skipped levels, Setext headings, duplicate ordinals and deletion. Check the entire unrelated path set and values, including paths that vanished.
- [ ] Preserve the existing supported case where a rename carries its own subtree, and retain the prior collision regression.
- [ ] Pair the promotion with a separately staged paragraph edit at `/A/C`. A caller must either retain a valid destination for that edit or receive a refusal before saving.
