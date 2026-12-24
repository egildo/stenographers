# Specify when a JSON number is exact enough to keep its original spelling

**Decision for the next release · JSON · interoperability and precision · v0.12.0**

The JSON package’s strongest design choice is that semantic equality can spare an author a textual rewrite. The benefit is apparent when the source says `1.0` and the caller writes `1`. The risk appears when the conversion used to decide equality has already thrown information away. An exact integer request can then leave a different integer on disk.

## A successful edit with two readings

```js
import { jsonWriter, tree } from '@stenographers/json/writer'
const s = '9007199254740993.0'
const d = jsonWriter().open(Buffer.from(s)).document
console.log(tree(s).value)                     // 9007199254740992
const r = d.write('', 9007199254740992n)
console.log(Buffer.from(r.edit.bytes).toString()) // 9007199254740993.0
```

An independent reading with `json.loads(s, parse_float=decimal.Decimal)` in Python gives exactly 9007199254740993. The same issue occurs with `9007199254740993e0`. For `1e-400`, writing zero preserves the nonzero token. At the opposite extreme `tree('1e400').value` is `Infinity`, although a new infinity normally receives `edit-unrepresentable`.

These observations do **not** by themselves establish a violation of the current seven laws. The member gets to choose its equality. [RFC 8259 section 6](https://www.rfc-editor.org/rfc/rfc8259#section-6) permits range and precision limits. The production question is what a user can infer from the promise that bigints write every digit, especially when a design token, invoice or quantity is consumed in a decimal environment.

## A lexical boundary becomes an equality boundary

[`scalar`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L41-L47) recovers unsafe integers with `BigInt(s)` only when the token consists of an optional minus and digits. Add a decimal point or exponent and the path goes through binary64. [`same`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L97-L105) compares the rounded value with the requested bigint. [`rework` and `answer`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L257-L286) can therefore emit an identity splice. Repeating the comparison with the same reader would give the same answer.

[Python’s JSON decoder hooks](https://docs.python.org/3/library/json.html#json.loads) and [ECMAScript’s JSON.parse source context](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse#the_reviver_parameter) make the original token available at conversion time. Stenographers already retain the span. There is no need to change the value representation for every caller just to use that evidence.

## Choose a defensible precision policy

I would give an explicit bigint request exact semantics. Before preserving a decimal or exponent token as equal to a bigint, compare its mathematical value to the requested integer. Normalize coefficient, decimal scale and trailing zeros symbolically. Bound work by token and request length. Never construct a power of ten proportional to an unchecked exponent. On inequality, spell the requested integer. Keep the existing identity behaviour for callers that supply the member’s own binary64 reading as a number, including the sign of zero.

That splits the meaning of number and bigint at the precision boundary. Document it as a decision and check compatibility with host equality. An alternative is an explicitly binary64 decimal policy coupled with a refusal for exact requests whose equality cannot be established. Either choice needs an explicit rule for overflow and underflow. General arbitrary-precision decimal arithmetic is a much larger undertaking and unnecessary for this decision.

## Acceptance criteria

- [ ] Specify the result type and equality policy for plain integer, decimal, exponent, signed zero, overflow and underflow tokens. Include the examples above in the public documentation.
- [ ] Verify explicit exact writes with a decimal-aware independent reader, including a scalar inside a Map rewrite. Distinguish the intentionally unchanged `1.0` case from a neighbouring rounded integer.
- [ ] Preserve byte identity for the documented reading of unchanged values. Exercise very long exponents with bounded work and keep unrelated comments and numeric tokens unchanged.
