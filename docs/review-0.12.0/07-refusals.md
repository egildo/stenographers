# Return typed refusals for valid EditData at CSV key and STEP real boundaries

**High priority · CSV and STEP · reproducible failures of the refusal contract · v0.12.0**

A bulk editor can collect refusals and present them to the operator before touching a file. An exception has a different meaning in this API. It tells the caller the program supplied a value outside the agreed shape. A format limitation that takes the exception route can abort preflight for an entire model and point the maintainer at the wrong layer.

Two independent failures involve values the common [EditData type](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/index.ts#L3-L17) expressly includes.

```js
import { csvWriter } from '@stenographers/csv/writer'
import { stepWriter } from '@stenographers/step/writer'

const csv = csvWriter().open(Buffer.from('id,v\na,10\n')).document
const step = stepWriter().open(Buffer.from('DATA;#1=X(1.);ENDSEC;')).document
for (const ask of [
  () => csv.add('/b', new Map([['id', 1n]])),
  () => step.write('/#1/0', 10n ** 400n)
]) {
  try { console.log(ask()) } catch (e) { console.log(e.name, e.message) }
}
```

Node 25.6.1 reports `TypeError: Do not know how to serialize a BigInt`, then `undefined`. The second call breaks at the caller’s subsequent `answer.ok`. Both inputs are well-typed trees. Neither operation can express the value in the given place.

## Failure inside the diagnostic

[CSV add](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/csv/src/writer.js#L145-L155) compares the supplied key with the path before validating the cell’s type. It interpolates the key into a reason with `JSON.stringify`. [ECMAScript’s JSON serialization algorithm](https://tc39.es/ecma262/#sec-serializejsonproperty) can throw for a bigint. A nested array containing one triggers the same problem. The diagnostic has a narrower domain than the operation it describes.

Check cell types before constructing the mismatch reason. A non-string cell is `edit-unrepresentable` under the existing row policy. Two different strings can retain the current `edit-read-back` diagnostic. Restrict diagnostic interpolation to validated primitives. A general serializer for arbitrary EditData would be unnecessary work on an error path.

## Failure inside the spelling helper

[STEP’s `real`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L188-L195) returns `undefined` for a non-finite argument. [`spell`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L239-L266) guards a number, but the bigint-over-real branch passes `Number(v)` straight through. That conversion can overflow. [`write`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L302-L316) propagates any non-string as a refusal, including that sentinel.

Keep the public formatting helper if its optional result is useful. Make the internal spelling boundary total, with a JSDoc return type of string or Refusal and one conversion from the optional result. Preserve exact representable cases, the existing comparison against finite rounding and bigint-over-integer writes. Catching all exceptions in `write` would mask genuine caller errors.

## Acceptance criteria

- [ ] Both calls return `{ ok: false, code: 'edit-unrepresentable', reason }` with a nonempty string. Test positive and negative overflow, nested typed values and lists, a nonfirst CSV key column and a mismatched string key.
- [ ] Plain objects, sparse arrays and non-string paths retain the documented TypeError behaviour. Valid finite edits still round-trip.
- [ ] Add host probes that reach `add` as well as `write`. Include values immediately around conversion limits and assert the complete result shape before reading it. The [existing generic probes](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L155-L162) try `1n` and a surrogate on writes, which cannot reach either failure.
