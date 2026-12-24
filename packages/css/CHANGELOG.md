# Changelog

## 0.1.1 — 2026-12-24

- **An `@import` added goes before every `@namespace` and rule, and a `@namespace` before every rule.** After them a browser ignores it. Two added at one place come out in that order or overlap.

## 0.1.0 — 2026-12-24

- **First version.** A path goes down the sheet by selector, at-rule and property, as they are written: `/@media print/h1/color`. A declaration's value is its text, a rule's a `Map`, a statement's (`@import url(x)`) `null` and the whole sheet's, at `""`, its text.
- **`add`, `remove` and `amend`**, and no `shifted`, since no step is a position.
- **PostCSS only reads.** Every byte of an edit is the caller's or the sheet's own.
- **What CSS cannot hold is `edit-unrepresentable`**: an open quote, comment or bracket, a line break in a quoted string, an empty step and any empty value but a custom property's.
- **Every edit is read back with the whole sheet**: `red; top: 0` is `edit-read-back`.
- **A step found twice under one parent is `edit-target-repeated`**, and so is everything below it.
- **A removal takes the entry's comments**: those alone on the lines directly above it and the one after it on its line. A value written keeps the comments at its two ends.
- **A rule given whole changes only what differs in it**, in one splice.
- **New text copies the sheet's style** and goes after the last property, rule or statement of its block.
- **A sheet PostCSS cannot read**, or one nested more than 500 deep, can only be written whole: any path but `""` is `sheet-malformed`.
- **`sheet(text)`** gives every rule and declaration with its place in the text.
- **Node 22 or later.**
