# Place CSS imports before namespace declarations or refuse the insertion

**High priority · CSS · reproducible structural interoperability defect · v0.12.0**

A stylesheet editor can save a perfectly spelled import, find it at its expected pointer after reopening, and still have no imported rules in a conforming browser. The problem arises before property validation or selector matching. CSS constrains the order in which the stylesheet’s top-level statements can occur.

## Smallest useful example

```js
import { cssWriter } from '@stenographers/css/writer'
const input = '@namespace svg url(http://www.w3.org/2000/svg);\nsvg|a { color: red }'
const file = Buffer.from(input)
const w = cssWriter()
const path = '/@import "theme.css"'
const { edit: e } = w.open(file).document.add(path, null)
const output = Buffer.concat([file.subarray(0,e.start), e.bytes, file.subarray(e.end)])
console.log(output.toString(), w.open(output).document.locate(path))
```

The successful insertion lands at byte 47. The resulting order is `@namespace`, `@import`, qualified rule. PostCSS exposes all three nodes. [CSS Cascade 5, importing style sheets](https://www.w3.org/TR/css-cascade-5/#at-import) requires imports to precede other rules apart from the specified exceptions, including permitted layer statements. [CSS Namespaces](https://www.w3.org/TR/css-namespaces-3/#declaration) places namespace declarations after imports. The new import is invalid where the writer put it. This conclusion follows from the grammar. The reproduction checks the source and PostCSS, without claiming a browser run.

## Why it happens

[`kind`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/css/src/writer.js#L104-L110) reduces every statement without a block to kind 0. [`put`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/css/src/writer.js#L180-L206) finds the last node of that kind and chooses it as the anchor. Its care around coincident inserts already acknowledges that an import after a qualified rule is ineffective. The same constraint applies before the first qualified rule when a namespace intervenes. [`finish`](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/css/src/writer.js#L238-L251) checks the structure PostCSS preserved and correctly finds both nodes.

This is a good place for a small additional rule. The package explicitly leaves `color: 12px` to the caller. Here the caller supplied a valid import and delegated its **placement** to the writer. Validating that decision is within the writer’s job.

## Constrain only what the writer chooses

Find a legal top-level import gap within the existing prefix. Account for the initial encoding declaration, comments, other imports, and statement-form `@layer`. Preserve the order of existing imports and layer statements because that order can change cascade results. Keep a namespace’s attached comment with it. If the correct gap cannot be established conservatively, refuse the structured addition. Keep whole-sheet replacement available for deliberate repairs.

A second complication is composition. Inserting a namespace and an import at one empty gap can make legality depend on final order. Extend the existing convention for tied inserts or reserve a common span where overlap can express the conflict. Include the empty-sheet case where no original byte can be reserved.

## Acceptance criteria

- [ ] The sample either places the import before the namespace with all existing bytes preserved or returns a specific refusal. Test case-insensitive at-rule names, layer statements versus layer blocks, and an existing import with a trailing comment.
- [ ] Add both orders of simultaneous additions to the [existing placement tests](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/css/test/writer.test.js). Document any tie the caller must order.
- [ ] Include one independent CSSOM test using an ordinary style element and a self-contained data URL. Assert that the parsed rules include the import, namespace and original rule in legal order. Avoid constructable-sheet replacement APIs that discard imports by design. [CSSOM’s insertion rules](https://www.w3.org/TR/cssom-1/#insert-a-css-rule) are a useful independent model for the allowed positions.
