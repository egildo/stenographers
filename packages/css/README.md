# @stenographers/css

**Write an edited declaration or rule of a stylesheet back over its old bytes, and touch nothing else.**

`page.css`, one rule on a line and another spread out:

```css
/* The page. */
h1 { color: #333; margin: 0 }

/* Paper only. */
@media print {
  h1 {
    color: black;   /* saves ink */
    break-after: avoid;
  }
}
```

A menu is hidden on paper:

```js
document.add('/@media print/nav', new Map([['display', 'none']]));
```

```css
/* The page. */
h1 { color: #333; margin: 0 }

/* Paper only. */
@media print {
  h1 {
    color: black;   /* saves ink */
    break-after: avoid;
  }
  nav {
    display: none;
  }
}
```

The new rule is laid out as the one beside it, and every byte that was there still is.

## Install

```sh
npm install @stenographers/css
```

Node 22 or later, or a browser of 2024 or later through a bundler: its one dependency, [PostCSS](https://postcss.org), is a CommonJS package. PostCSS only reads the sheet. Nothing it would print is ever written.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { cssWriter } from '@stenographers/css/writer';

const file = readFileSync('page.css');
const opened = cssWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const answer = document.add('/@media print/nav', new Map([['display', 'none']]));
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('page.css', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/h2/color', 'red'));
```

```output
{
  ok: false,
  code: 'edit-target-absent',
  reason: 'no "h2" in the sheet'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## Paths and values

A path goes down the sheet by the text of each selector, at-rule and property as the author wrote it, with comments left out and any run of white space read as one space. An at-rule's step is its name, a space and what follows, even in a sheet that writes `@media(…)`. A `/` inside a step is written `~1`.

| Path | Names | Value |
| --- | --- | --- |
| `/h1/color` | a declaration | its text, `!important` included |
| `/@media print/h1` | a rule or any other block | a `Map` of what is in it |
| `/@import url(x)` | a statement: an at-rule with no block | `null` |
| `""` | the sheet | its whole text |

`write` replaces a value: in a block given whole, only what differs changes. `add` puts a declaration after the last declaration of its block, a rule after the last rule and a statement after the last statement, but an `@import` before any `@namespace` or rule and a `@namespace` before any rule, where a browser heeds them. `remove` takes a declaration, a rule or a statement, and `amend` makes a further edit inside a block that is staged and not yet saved. There is no `shifted`, since no path holds a position. The writer answers for `.css` files unless `claims` says otherwise.

## What happens to comments

- **A value written** keeps the comments at its two ends and replaces one in its middle.
- **A removal** takes the comments that stand alone on the lines directly above, and the one after it on its line.
- **Removing the last custom property of a block**, where no semicolon ends it, also takes any comment below it: PostCSS counts that comment as part of the value.

A block whose last entry goes is left as `h1 {}`.

## What it refuses

Beside the shared codes:

| Code | When |
| --- | --- |
| `edit-target-repeated` | a step is found twice under one parent, as two `@font-face` blocks are. Everything below it is refused too |
| `sheet-malformed` | PostCSS cannot read the sheet, or its blocks nest more than 500 deep. Only `""` can then be written |

A browser that meets an open quote or bracket loses the declarations after it, so the writer refuses, as `edit-unrepresentable`, any value that leaves a quote, a bracket or a comment open, and `url(my image.png)`, whose space needs quotes. A value that would end its declaration and begin another, `red; top: 0`, is `edit-read-back`.

## What it does not do

It checks no value against its property and no selector against the page: `color: 12px` is written as asked. It reads plain CSS, neither SCSS nor Less. One of two rules with the same selector can be changed only by writing the sheet whole.

It answers each edit against the sheet as opened and knows of no other. Something added or removed beside another can overlap it, as two `@import`s added to a sheet with no rule do, and a program that applies several edits refuses the second. In an empty file there is nothing to overlap: put an `@import` there before a `@namespace`, and both before a rule.

## The reading underneath

`sheet(text)` gives every rule and declaration with its step and its span in the text, as the writer itself reads them. It throws on a sheet that opens as `sheet-malformed`.

## Status

Passes all seven laws of the stenographers' suite, and its tests check each edit in exact bytes. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/css/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
