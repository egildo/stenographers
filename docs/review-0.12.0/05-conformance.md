# Require independent evidence for removal, addition and amendment in the conformance suite

**Proposed release gate · stenography 0.4.0 · false positive in the definition of conformance**

The repository gives its test suite unusual authority. Passing is the definition of a stenographer. That makes a false pass a public API problem. I can make all seven laws green for a writer that acknowledges every removal while returning the original document unchanged. I can also advertise an `add` and an `amend` that throw on every call.

## Two small counterexamples

The [toy list in the suite’s own tests](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/test/check.test.ts#L167-L217) already has the first defect under the name `"nothing"`. Wrap its `open` as follows inside that test module.

```ts
const h = list("nothing")
const { open } = h.writer
h.writer.open = bytes => {
  const result = open(bytes)
  if (result.ok) {
    delete result.document.add
    result.document.shifted = () => true
  }
  return result
}
passes({ ...h, features: ["remove", "shifted"] })
```

For the second, start with the correct `list()`, delete `remove` and `shifted`, and install `add` and `amend` functions that increment a counter and throw. Declare exactly those two features. Check the counter after `passes`. It stays zero. I reproduced both results with the JSON writer as a base and a two-element array, including the generated BOM variant.

[`holds`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L103-L122) asks the member’s `shifted` whether the entry may still exist and whether every discrepancy on every unrelated path may be ignored. [The removal loop](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L166-L184) increments coverage on a well-formed splice. With no `add`, there is no inverse check. With `add` alone, the loop never runs and the [coverage assertion](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L227-L230) is nested under `remove`. The suite inspects the type of `amend` on the first document and never calls it.

## What should count as evidence

A single successful removal of a listed entry must change the bytes in a deterministic reader. Reject a byte-identical result before consulting `shifted`. That cheaply catches the first example. It still leaves a writer free to remove the wrong member. To settle that, the host must describe an observable result independently of the method being tested.

[Model-based testing in fast-check](https://fast-check.dev/docs/advanced/model-based-testing/) separates an operation’s precondition and model transition from execution on the implementation. A small version fits this suite. Add host-provided examples of the form “old bytes, operation, postcondition on the reader”. A list can check its complete surviving sequence, including equal neighbours. A keyed table can check exactly which row went away. A staged amendment can supply the expected value and assert that the original Map stayed unchanged. Examples can use plain callbacks. There is no need to generate valid operations in every language centrally.

Keep the generated inverse tests. Add a positive witness for every declared behavioural feature and distinguish calls, refusals and successful assertions. Include a negative control for `shifted` on an identical reopening and a positive case where a position really moves for a positional member. CSV can legitimately answer false for every pair. Test against the semantics the host declares.

## Acceptance criteria

- [ ] Both defective hosts above fail with a finding naming the feature and operation. An add-only writer with a valid host can pass, and a remove-only host is held to the entry it removed.
- [ ] Test an implementation that removes the wrong neighbour despite changing the bytes. Exercise duplicate values as well as distinct ones.
- [ ] Require a successful amendment, an outside operation and immutable inputs where `amend` is claimed. Validate the declared shape on every opened document.
- [ ] Preserve the bounded trial count and deterministic diagnostics. Report the exercised feature counts alongside the seven findings. Specify how existing hosts migrate before changing the conformance claim.
