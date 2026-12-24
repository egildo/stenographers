# Make ZIP compression, checksums and copied entries observe one version of the bytes

**Proposed release gate · ZIP · reproducible corrupt output · v0.12.0**

A BCF editor starts saving a markup buffer and immediately reuses it for the next topic. The save promise resolves to an archive that passes `archive`. Opening the saved entry with `content` fails its checksum. This is possible on one JavaScript thread, without shared memory or a faulty compressor.

## A deterministic interleaving

```js
import { archive, content, pack } from '@stenographers/zip/writer'

const bytes = Buffer.from('abc'.repeat(500))
const pending = pack([{ name: 'x', bytes }])
bytes.fill(97)
const zip = await pending
const [entry] = archive(zip).entries
console.log(entry.method) // 8
await content(zip, entry) // SyntaxError, "x" CRC-32 does not match
```

The input compresses well, which forces the method-8 path. The mutation happens after the function reaches its first `await` and before its continuation. On Node 25.6.1 this reliably returns a structurally valid zip whose payload fails verification. The current [API documentation](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/zip/README.md) gives the caller no borrowing interval for the arrays.

## Where the saved versions diverge

[`pack`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/zip/src/writer.js#L133-L185) validates names and lengths and retains each new entry’s array. The [File API’s Blob construction algorithm](https://w3c.github.io/FileAPI/#constructorBlob) copies the buffer source. Deflation therefore sees the original bytes. After the stream completes, `crc32(bytes)` sees the edited buffer. Method 0 retains a view until the final assembly, leaving another interval in which the data can change while a later entry compresses. The copy path holds a local `from.subarray` and a separate central record copy.

[The final check](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/zip/src/writer.js#L189-L199) is doing its advertised structural job. A reader can establish that two records agree without inflating the contents. Inflating everything as a workaround would also discard the principal advantage of preserving the untouched pictures in a BCF archive.

## Decide when ownership transfers

This distinction also matters at a synchronous boundary. Open `Buffer.from('<x a="one">two</x>')` with the XML writer, set byte 6 of the input to 88, then request the original value `one` at `/@a`. The [identity branch](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/xml/src/writer.js#L309-L315) copies `Xne` from the live buffer while comparing against the previously parsed `one`. For a long-lived document, requiring that the caller keep the original input immutable for the document’s lifetime may be the right cost tradeoff. Say so in the shared contract. For an asynchronous save, there is a much shorter and clearer opportunity to establish a snapshot.

I recommend call-time snapshots for ordinary ArrayBuffer-backed inputs. Validate the total first. Before the first suspension, copy the new entry bytes and the selected local spans to owned storage, alongside the already copied directory records. Compute the checksum, choose stored or deflated data, and assemble from those snapshots. `new Uint8Array(view)` copies a Buffer too. [Node documents the different aliasing behaviour of Buffer.slice](https://nodejs.org/api/buffer.html#buffers-and-typedarrays).

This costs working memory, especially for copied photographs. Measure it and describe what `limit` counts. A concatenated owned buffer for the selected spans can avoid copying unrelated input. A lower-memory API could explicitly borrow immutable inputs through settlement, but that is a distinct caller obligation and should be documented and tested as such. Concurrently mutated SharedArrayBuffer views need an explicit exclusion or synchronization rule.

## Acceptance criteria

- [ ] The example produces the original bytes and passes `content` and an independent reader such as Python `ZipFile.testzip()` under the snapshot contract.
- [ ] Mutate the second entry while the first compresses, mutate an earlier stored entry while a later one compresses, and reuse `from` in a mixed copy/rewrite save. Exercise Buffer slices with nonzero offsets.
- [ ] Preserve copied compressed bytes and metadata verbatim apart from the directory offsets. No inflation of untouched entries and no new promise to repair a bad checksum already present in the input.
- [ ] Document lifetime, peak-memory tradeoffs and the boundary of the aggregate limit. Reject oversize batches before allocating the snapshots.
