# Preserve leading U+FEFF in ZIP names and STEP string values

**High priority · ZIP and STEP · reproducible reader disagreement · v0.12.0**

The UTF-8 bytes `EF BB BF` have two jobs. At a document boundary they can be an encoding signature. Inside a length-delimited filename or a quoted value they can encode the first character of somebody’s data. A fresh decoder cannot infer which boundary its caller passed in.

## Two round trips

```js
import { archive, pack } from '@stenographers/zip/writer'
import { instances, stepWriter } from '@stenographers/step/writer'

const name = '\uFEFFsheet.xml'
const zip = await pack([{ name, bytes: Buffer.from('abc') }])
console.log(archive(zip).entries[0].name === name) // false

const bytes = Buffer.from("DATA;#1=X('\uFEFFOak');ENDSEC;")
console.log(instances(bytes)[0].attributes[0].value === 'Oak') // true
const r = stepWriter().open(bytes).document.write('/#1/0', 'Oak')
console.log(Buffer.from(r.edit.bytes).equals(bytes.subarray(r.edit.start, r.edit.end))) // true
```

Python’s `zipfile.ZipFile(...).namelist()` on the same archive returns `['\ufeffsheet.xml']`. The octets were packed correctly. A BCF program using the returned entry name to decide which XML document to update is acting on a different name from that seen by another reader. Add both spellings and the reader can manufacture a duplicate. In STEP the loss feeds the identity shortcut. Asking to remove the leading character succeeds while retaining it.

## Where a decoder makes a policy decision

[ZIP’s decoder](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/zip/src/writer.js#L4-L8) is fatal on invalid UTF-8. [The name read](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/zip/src/writer.js#L41-L47) still consumes a leading signature. [STEP’s decoder](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L3-L12) is invoked on [each quoted substring](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/step/src/writer.js#L47-L55). The same special treatment is applied afresh on every call, regardless of the character’s position in the file.

The [Encoding Standard’s serialization algorithm](https://encoding.spec.whatwg.org/#interface-textdecoder) explains the counterintuitive option. `ignoreBOM: true` disables special handling and exposes the character to the caller. The repository already uses it in the document writers to keep byte offsets exact. For embedded fields the reason is preserving the value itself. [PKWARE APPNOTE, Appendix D](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT) describes UTF-8 names without an encoding signature. A policy rejecting ambiguous names is defensible if applied consistently before packing. Silently shortening an accepted name defeats exact identification.

## Acceptance criteria

- [ ] Define the domain explicitly. An accepted bit-11 name must survive `pack → archive` as the same sequence of characters. Compare Python’s result and the stored raw bytes. Cover U+FEFF alone, at the beginning, in the middle, twice, and both visually similar names together.
- [ ] Compare a STEP literal beginning with U+FEFF against the equivalent `\X2\FEFF\X0\` escape. Both must produce the same logical text. Writing `Oak` must remove the character, and writing the real original value must preserve its source spelling.
- [ ] Keep ZIP’s fatal UTF-8 check, the CP437 branch and the treatment of document-level marks intact. State the STEP policy for malformed literal UTF-8 separately so this fix does not silently change the supported legacy input set.
