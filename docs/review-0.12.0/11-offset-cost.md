# Bound the UTF-8 conversion cost of staging many edits in one document

**Performance proposal · CSV first, then JSON, CSS, HTML and Markdown · v0.12.0**

The most promising performance work is measurable without a stopwatch. On a 655,365-byte CSV I asked for 256 one-byte replacements near the end. The writer returned 256 bytes of new content. Its `TextEncoder` calls produced **334,893,312 bytes** in aggregate, about 319 MiB. This count excludes opening, application, verification and file I/O. It describes work and transient allocation volume. Peak resident memory is a different quantity.

## Reproduce the workload

Run this in an isolated Node process. Instrumentation is installed after opening and restored even if the operation fails.

```js
import { csvWriter } from '@stenographers/csv/writer'
const n = 65536
const id = i => String(i).padStart(6, '0')
const file = Buffer.from('id,v\n' + Array.from({ length: n },
  (_, i) => id(i) + ',é\n').join(''))
const d = csvWriter().open(file).document
const original = TextEncoder.prototype.encode
let calls = 0, emitted = 0
try {
  TextEncoder.prototype.encode = function (...args) {
    const b = original.apply(this, args)
    calls++
    emitted += b.length
    return b
  }
  for (let k = 1; k <= 256; k++) {
    if (!d.write('/' + id(n - k) + '/v', 'B').ok) throw Error('refused')
  }
} finally { TextEncoder.prototype.encode = original }
console.log(file.length, calls, emitted) // 655365 768 334893312
```

[CSV indexes the keys once](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/csv/src/writer.js#L70-L81). Finding the cell is cheap. Both ends of every answer then encode the entire prefix to recover a byte count. The cost for k edits near the end of an n-byte file is proportional to k times n even when every lookup hits a Map. The same conversion appears in [JSON](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/json/src/writer.js#L120), [CSS](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/css/src/writer.js#L154), [HTML](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/html/src/writer.js#L131) and [Markdown](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/markdown/src/writer.js#L173). Parsing and read-back have different costs in those members. Measure them separately before applying the same solution everywhere.

## The tradeoff is paid at open or at lookup

The [XML reader](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/xml/src/writer.js#L62-L65) already counts bytes in one forward walk because it encounters positions in order. CSV records and cells likewise arrive in order. One option stores exact byte bounds for every cell. That improves repeated access while increasing the size of every opened spreadsheet, including the common one-edit case.

A sparse alternative keeps the simple first lookup and builds an index lazily. Store the cumulative UTF-8 byte count every few thousand UTF-16 code units at a scalar boundary. Find the preceding checkpoint and count only the suffix. Strictly decoded ASCII admits a cheaper identity mapping where byte and code-unit lengths match. Preserve each member’s BOM convention. [Rust’s line-index crate](https://docs.rs/line-index/latest/line_index/) is relevant prior art for indexing offsets across UTF-8 and wide character encodings with specific attention to non-ASCII text.

There is a second multiplier in the [suite’s reference application loop](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/src/check.ts#L282-L291). It allocates a complete result for every splice. Keep that simple algorithm as a test oracle. A production caller can size one output buffer, sort once and copy the untouched ranges forward. Equal-offset insertions need explicit final order.

## Acceptance criteria

- [ ] Record opening time, single-edit latency, batch latency, retained index memory and cumulative encoding work separately. Include random, ordered and reverse locations, and both ASCII and multilingual fixtures.
- [ ] Demonstrate that increasing the number of near-end writes no longer triggers two full-prefix conversions per edit. Compare every resulting span with the current encoder oracle across BOM, CRLF, emoji and combining characters.
- [ ] Choose the index strategy from the measured single-edit and batch tradeoff. Keep the public splice shape, browser compatibility and zero-runtime-dependency CSV package intact.
