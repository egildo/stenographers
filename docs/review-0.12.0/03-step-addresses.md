# Keep STEP instance identity exact from the source token to the public reader

**Proposed release gate · STEP · wrong-target write and failed round trip · v0.12.0**

The STEP writer draws a sensible boundary at referential integrity. Only the application knows which instances will exist after a batch. There is a smaller obligation the writer alone can meet. If it says that a path names an instance, the digits in the file must designate that instance. A caller cannot recover a distinction already lost in the reader’s index.

## Two independent observations

```js
import { instances, stepWriter } from '@stenographers/step/writer'

const w = stepWriter()
const file = Buffer.from('DATA;#9007199254740993=X(1);ENDSEC;')
const { document: d } = w.open(file)
console.log(instances(file)[0].number)             // 9007199254740992
console.log(d.locate('/#9007199254740993/0'))     // edit-target-absent
console.log(d.write('/#9007199254740992/0', 2))   // ok, replaces the 1

const src = Buffer.from('DATA;#1=X($);ENDSEC;')
const ref = new Map([['#', 9007199254740993n]])
const { edit: e } = w.open(src).document.write('/#1/0', ref)
const saved = Buffer.concat([src.subarray(0,e.start), e.bytes, src.subarray(e.end)])
console.log(saved.toString()) // DATA;#1=X(#9007199254740993);ENDSEC;
console.log(instances(saved)[0].attributes[0].value.get('#')) // 9007199254740992
```

These are deliberately small grammar fixtures. No claim about the prevalence or validity of 16-digit identifiers in an IFC exchange profile is needed. A restricted reader may refuse them. Accepting one identifier and then answering for another is the defect. The second case is stronger still. The writer explicitly accepts the exact bigint, emits every digit, verifies the result and reports success, yet its own public reader returns a different reference.

## How the proof diverges from the public result

[Instance indexing](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L139-L150) and [path lookup](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L281-L286) convert decimal text to `Number`. The canonical spelling check compares the path against an already rounded number. [Reference reading](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L47-L55) does the same conversion. In contrast [`agree`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L226-L236) compares the original reference token with the request using `BigInt`. That check proves that the decimal digits survived spelling. It bypasses the lossy projection the application will actually consume.

The ECMAScript definition of [safe integers](https://tc39.es/ecma262/#sec-number.issafeinteger) is the relevant engineering boundary for a number-valued API. This repository’s [JSON reader](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L39-L47) already demonstrates another option, preserving a large integer from its token. STEP needs the same policy for definitions, references, ordering and lookup together.

## A bounded fix

Prefer rejecting identifiers outside a documented exact domain in the next release if keeping `number` as the public type matters. Validate the token before indexing, including references in the initial grammar walk so a lazy getter cannot discover the problem after a successful open. Validate incoming numeric and bigint references before printing. A safe identifier may refer to a missing instance, as it can today. A syntactically valid pointer to an unsupported identifier must never alias a supported one.

An alternative is canonical decimal keys internally and an exact public representation. That changes consumers that sort `instance.number` or use it as a Map key. Price that migration separately. In either design use one conversion function for indexing and projection, then compare the public projection during read-back.

## Acceptance criteria

- [ ] Both examples either preserve the exact identifier through the public reader or refuse before returning an edit. A request for the rounded neighbour cannot touch the source instance.
- [ ] Test adjacent values around the chosen bound, both neighbours in one file, leading zero spellings under the chosen policy, very long digit runs, and numeric inputs that have already lost precision.
- [ ] Cover `locate`, `write`, `remove`, `add`, nested references and ordering before a higher numbered instance. Keep the existing lazy attribute allocation and ordinary IFC corpus checks.
