# Require a complete ENDSEC token and semicolon before accepting STEP edits

**High priority · STEP · truncated input accepted · v0.12.0**

Consider a file that has been copied only as far as the last letter of its data-section terminator. All instances happen to be intact. The section has no terminating semicolon. Today the writer will open the partial copy, accept an edit and reopen the result. A caller relying on the documented refusal for a cut-short file receives no signal that the save target is incomplete.

## A four-input test

```js
import { stepWriter } from '@stenographers/step/writer'
for (const suffix of ['ENDSEC;', 'ENDSEC /* note */ ;', 'ENDSEC', 'ENDSECTION;']) {
  const file = Buffer.from('DATA;#1=X(1);' + suffix)
  const result = stepWriter().open(file)
  console.log(suffix, result.ok, result.ok && result.document.write('/#1/0', 2).ok)
}
```

All four print two true values. The first two inputs should continue to work under the current grammar. The final two should fail at `open`. `instances` should reject the same inputs with its documented SyntaxError.

## One boundary has two different parsers

[The opening section scan](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L127-L145) recognizes a complete word and checks that the next nontrivia token is a semicolon. The instance loop stops as soon as `text.startsWith('ENDSEC', i)` succeeds. [The subsequent scan](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L170-L180) looks for a second DATA section. It never consumes or validates the end of the first one. The next write proves its replacement token by constructing a **new** miniature section with a correct terminator, so that proof cannot diagnose the original truncation.

The [Library of Congress STEP physical file description](https://www.loc.gov/preservation/digital/formats/fdd/fdd000448.shtml) provides context for the exchange structure. A useful implementation precedent is close at hand. [The EXPRESS reader](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/express/src/writer.js#L206-L230) consumes `END_SCHEMA` and separately expects its semicolon. STEP already has both a word recognizer and a trivia skipper.

Require a complete terminator and a following semicolon after any legal whitespace and comments. Keep the start of the terminator as the insertion point for the last instance. Resume the second-section search after the verified delimiter. Report the first failing byte in the same style as the rest of the grammar.

The boundary matters for scope as well as correctness. Existing examples use isolated `DATA;…ENDSEC;` fragments, and the writer does not own general validation of the exchange envelope. Keep those fragments useful. Document whether bytes after the completed section are merely scanned for another section. A caller that requires a fully closed exchange file needs an explicit envelope check.

## Acceptance criteria

- [ ] Accept the two valid fixtures, reject both incomplete and extended tokens with `open-unreadable`, and check the corresponding `instances` diagnostic.
- [ ] Truncate a valid fragment at each byte of its final token and delimiter. Include a closed comment, an unfinished comment and a quoted `ENDSEC;` inside an attribute.
- [ ] Confirm that appending the highest-numbered instance still inserts before the original terminator, leaving its comments intact. Retain the second-section refusal and run the real IFC corpus.
