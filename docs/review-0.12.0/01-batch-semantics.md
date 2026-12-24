# Define what survives a batch when an edit moves a path

**Proposed release gate · stenography, JSON and CSV · contract and caller guidance · v0.12.0**

The most consequential word in the contract is *opened*. A byte offset remembers which version of a file gave it meaning. A JSON Pointer looks just as precise but carries no such memory. As soon as one edit changes a list’s shape, a caller needs to distinguish “the entry I saw at this path” from “whatever stands at this path after saving.”

## A correct splice that the law cannot describe

Take the reading room’s opening days and ask one JSON document for two edits.

```js
import { jsonWriter } from '@stenographers/json/writer'
const file = Buffer.from('["mon","wed","fri"]')
const { document: d } = jsonWriter().open(file)
const a = d.add('/1', 'tue').edit
const b = d.write('/2', 'FRI').edit
```

The insertion is `[7,7)`. The replacement is `[13,18)`. In descending offset order they produce `["mon","tue","wed","FRI"]`. That is exactly the result I would want an editor to save.

Yet insertion **alone** changes `/2` from Friday to Wednesday. [Locality](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/spec.md#L49-L62) exempts shifted positions on removal only. Together the edits leave `/2` holding Wednesday, although the write alone puts `FRI` there. And `add('/-', 'sat')` has no readable destination named `/-` at all. The new value lives at a concrete index. The specification makes an explicit allowance for a renamed heading in a write, but supplies no equivalent account of these additions.

[The suite](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L163-L183) takes an entry out, adds it back, and compares with the original. This is a useful inverse test. The original and reconstructed sequence have the same indices, so it cannot settle which entries should survive an arbitrary insertion. Mixed write/add trials are [explicitly delegated](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/spec.md#L85-L88) to members.

## The second failure mode is accepting too much

With `id,title\na,One\nb,Two\n`, write the two rows as `new Map([['id','c'],['title','One']])` and `new Map([['id','c'],['title','Two']])`. Each succeeds. Their spans are `[9,14)` and `[15,20)`. The combined CSV opens successfully. Only `locate('/c')` reports `row-key-duplicate`. This follows the deliberate [CSV policy](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/csv/src/writer.js#L73-L88) of keeping unaffected rows editable.

The specification assigns name collisions to the caller. The [quick start](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/README.md) should demonstrate how the caller discharges that responsibility. Reopening establishes readability. A program must also check its intended destinations. An editor that reports “saved” on `open().ok` alone can leave both edits unreachable.

## A small contract with a useful model

Foster and colleagues’ [work on bidirectional tree transformations](https://doi.org/10.1145/1232420.1232424) gives a precise way to state the single-edit promise. Treat the original bytes as a source and the selected value as a view. Putting back the view just read must recover the source, and reading after a successful put must recover the requested view. Those are close to identity and read-back here, with an explicit refusal channel and byte equality on the source. Neither equation tells us what happens to a *different* view after the first put. Locality supplies that extra obligation. To test it for a sequence, we have to say how that other view is identified after an insertion.

[RFC 6902 sections 4.1 and 4.2](https://www.rfc-editor.org/rfc/rfc6902#section-4.1) describes insertion and replacement in a sequential patch. After insertion the next operation sees the changed document. That would edit Wednesday in this example. [CodeMirror’s simultaneous changes](https://codemirror.net/examples/change/) instead take coordinates in a common starting document. [ProseMirror’s mapping API](https://prosemirror.net/docs/ref/#transform.Mapping) makes movement and deletion explicit. Stenographers already have the common starting document. Keep it.

For positional containers, define preservation over **surviving entries in order**. Give each original entry its original index as a temporary identity, even when two values compare equal. Associate each addition with a gap. Apply removals and writes to the original identities, interleave the additions, then enumerate the result. A nested path follows its surviving ancestors. Define append as the last gap, with caller order for ties. Stable keys follow their names or explicit renames. A destination claimed twice is a caller conflict.

This model can live in the host and a worked example. It requires no universal path resolver in the writers. Comparing list lengths alone cannot implement it. Removing `A` and appending `D` to `[A,B,C]` gives `[B,C,D]`, and [`shifted('/1', newer)`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L350-L359) correctly returns false under its documented length test.

## Acceptance criteria

- [ ] Specify which coordinates each law uses. Cover insertion, append, deletion, equal-length combinations and nested lists. Classify the normative change under the spec’s version policy.
- [ ] Add direct host cases for inserting before a surviving write, two equal values at distinct indices, and append. A writer that drops an original entry while inserting must fail.
- [ ] Publish a caller example that rejects overlap, preserves the caller’s final order at tied offsets, reopens once, and verifies all effective destinations and application invariants before committing. Demonstrate both CSV renames failing together while unrelated edits on an already imperfect table remain possible.
- [ ] Bind the batch to its source revision. Demonstrate a stale-save refusal using a storage precondition or a lock covering comparison and replacement. An atomic rename alone cannot prevent overwriting a newer revision.
