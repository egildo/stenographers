# Keep non-breaking spaces out of HTML indentation and gap copying

**High priority · HTML · reproducible content duplication · v0.12.0**

The HTML writer makes a useful bargain with the editor. The editor supplies the blocks. The writer owns the gaps and preserves details the editor cannot see. That bargain only works if “layout” is a sufficiently narrow category. Today a literal non-breaking space can turn into an indentation template for every new block.

## Reproduction

```js
import { htmlWriter } from '@stenographers/html/writer'
const s = '<body><main id=a>\u00a0<p>two</p></main></body>'
const file = Buffer.from(s)
const d = htmlWriter().open(file).document
const r = d.write('/a', [
  ['<p>New</p>', null, false],
  ['<p>two</p>', '<p>two</p>', true]
])
console.log(Buffer.from(r.edit.bytes).toString().replaceAll('\u00a0', '[NBSP]'))
```

The result is `[NBSP]<p>New</p>[NBSP]<p>two</p>`. One non-breaking space became two. The edit reopens. Even the choice between literal U+00A0 and the equivalent HTML source `&nbsp;` can influence gap copying because the classification uses decoded text while indentation is taken from source.

## Why the whole-page proof accepts it

[`ink`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/html/src/writer.js#L8-L14) uses JavaScript `\S` to decide whether direct text rules out a container. ECMAScript whitespace includes U+00A0. [`writeRun`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/html/src/writer.js#L84-L109) derives indentation by subtracting `trimEnd()` from the original gap. On this input that suffix is the entire gap. It emits the suffix before the new block and the original gap before the surviving one.

[The read-back checks](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/html/src/writer.js#L153-L167) compare the blocks, the serialized page with the container emptied, and selected nodes between the blocks. [`between`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/html/src/writer.js#L71-L73) excludes text nodes. The new character falls outside all three observations. A stronger parse alone would give the same answer.

[WHATWG Infra defines ASCII whitespace](https://infra.spec.whatwg.org/#ascii-whitespace) as tab, LF, form feed, CR and space. This repository’s [Markdown DOM comparator](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/markdown/src/html.js#L49-L77) already takes care to keep non-breaking and em spaces as text. Use that distinction consistently for HTML container eligibility, extracting the indent suffix, and combining gaps. Check both raw and decoded forms where appropriate.

The least surprising policy follows the documented rule that containers have no direct running text. A direct, significant character disqualifies the container. A caller can edit the enclosing block. If such containers need to remain addressable, give those text runs explicit ownership and compare their order and multiplicity. Silently treating them as indentation is an unsafe middle ground.

## Acceptance criteria

- [ ] The example either has no `/a` container or preserves exactly one significant character under a documented placement rule.
- [ ] Pair literal U+00A0, U+2003 and U+202F with their numeric character references. Include `&nbsp;`, ordinary ASCII indentation, CRLF and a comment beside the text.
- [ ] Exercise insertion, reordering and deletion. Check significant direct text with a DOM traversal independent of `outline` and `between`, alongside exact-byte checks on surviving blocks.
- [ ] Keep ordinary ASCII-indented containers editable and preserve existing identity cases.
