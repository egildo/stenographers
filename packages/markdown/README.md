# @stenographers/markdown

**Write the edited blocks of a Markdown file back over their old bytes, in the author's style, and touch nothing else.**

`room.md`, whose author underlines headings, writes emphasis with `_` and lists with `*`:

```markdown
Reading room
============

Open _Monday to Friday_, 9 to 18.

* Ring __twice__ on Saturday.
* The [garden][g] closes at dusk.

[g]: https://example.org/garden

## Lending ##

Three books, four weeks.
```

An editor, which holds the page as HTML, gives the first section back with a new day and a new item:

```js
opened.document.write('/Reading room', blocks);
```

```markdown
Reading room
============

Open _Monday to Saturday_, 9 to 18.

* Ring __twice__ on Saturday.
* The [garden][g] closes at dusk.
* Dogs are __welcome__.

[g]: https://example.org/garden

## Lending ##

Three books, four weeks.
```

A serialiser would have written the whole file again in one style of its own. Here the new item takes the list's `*` and its `__`, and the link keeps its label.

## Install

```sh
npm install @stenographers/markdown
```

Node 22 or later, or a browser through a bundler. Writing needs a DOM, the page's own or, in Node, one such as [happy-dom](https://github.com/capricorn86/happy-dom): `npm install happy-dom`. Reading needs none.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import { hastOf, htmlOf } from '@stenographers/markdown/html';
import { parseMarkdown } from '@stenographers/markdown/parse';
import { markdownWriter, outline } from '@stenographers/markdown/writer';

globalThis.document = new Window().document;

const file = readFileSync('room.md');
const opened = markdownWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);

const text = file.toString();
const section = outline(parseMarkdown(text), text).runs.get('/Reading room');
const blocks = section.blocks.map((node) => {
  const { start, end } = node.position;
  return [htmlOf(hastOf(node)), text.slice(start.offset, end.offset), true];
});
const edit = (i, from, to) => { blocks[i] = [blocks[i][0].replace(from, to), blocks[i][1], false]; };
edit(1, 'Friday', 'Saturday');
edit(2, '</ul>', '<li>Dogs are <strong>welcome</strong>.</li></ul>');

const answer = opened.document.write('/Reading room', blocks);
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('room.md', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(opened.document.write('/Lending', []));
```

```output
{
  ok: false,
  code: 'edit-target-absent',
  reason: 'no section at "/Lending"'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## Paths

A path names a section by its headings, nested by rank. It covers the heading and what follows, up to the next heading of any rank, so no two sections share a byte.

| Path | Names |
| --- | --- |
| `""` | what stands before the first heading, any frontmatter left out |
| `/Reading room/Lending` | the section `Lending` inside `Reading room` |
| `/Hours@2` | the second heading `Hours` under one parent |
| `/Note@2@1` | a heading whose own text is `Note@2`: one that ends in `@` and digits always gets its number |

`shifted` says whether a later document has more or fewer headings of one name along the path, so that `/Hours@2` may be another section.

## The value of a section

It is the list of its blocks in the order they should have, its heading first. Each is an array: the block's HTML, exactly one element; the bytes it had when the program read it, `null` for a new block; and whether it is unchanged. A block left out is deleted, and an empty list deletes the section.

An editor that writes one section again and again may add two entries: the bytes the block had after the last write, and whether those stand as they are.

- **Inside an edited block**, every word, link, item, row or cell that still means what it meant keeps its bytes. New text is escaped only where Markdown would misread it.
- **Comments, definitions and lines of raw HTML** that open or close a wrapper are no part of the value. The writer keeps them between the blocks.
- **What Markdown cannot say** becomes HTML in the file: a table with a column added, for one.

## The Markdown it reads

CommonMark with frontmatter, math, footnotes, `~~strikethrough~~`, task lists and directives (`:::note`). `markdownWriter({ markdown })` and `parseMarkdown(text, markdown)` take the rest, and must be given the same:

| Option | Reads | Default |
| --- | --- | --- |
| `gfm: { tables, autolinks }` | GitHub's tables and bare addresses | off |
| `mark` | `==marked==` | on |
| `supersub` | `H~2~O` and `x^2^` | on |
| `figure` | an image with a title, alone in its paragraph, as a figure | on |
| `directives` | the element each directive name stands for | `tip`, `warning`, `danger`, `info` and `aside` |

The writer answers for `.md` files unless `claims` says otherwise.

## What it refuses

Every code is a shared one. The writer reads the file again with the edit in it, and answers `edit-read-back` when

- a block of another section would change, as when a definition it needs is deleted;
- a section that is not below the one written would move under another. `## B` cannot be made `# B` where a `## C` follows, since C would go with it;
- a path would come to name another section. A heading `A` cannot be renamed `B` where a `B` already follows;
- a block would not read as given.

## What it does not do

- It changes no table's columns or alignment, and pads no column again. A table changed so becomes HTML.
- An item edited in the same write that adds or removes the one beside it counts as new: a labelled link in it is written `[text](address)`. Two writes, one for each, keep the label.
- Typed text with a pair of `^`, `~` or `==` in it cannot be escaped, so its paragraph becomes HTML. A list that turns tight or loose may too.
- A block put before a section's heading joins the section above.
- A file that mixes line endings gets LF in its new lines. One with CRLF throughout keeps to it.

## The entries

| Import | Gives |
| --- | --- |
| `/writer` | `markdownWriter`, `outline(tree, text)`, `writeRun` (a section written with no reading back) and `step` (a heading as a path's step) |
| `/parse` | `parseMarkdown(text, markdown, defs)`: the [mdast](https://github.com/syntax-tree/mdast) tree, every node with its exact position. `defs` are the definitions a piece of a file needs |
| `/html` | `hastOf`, `htmlOf` and `domOf`: what a node means in HTML. `means(element, node)`: whether the two are one |
| `/write` | `writeNode(element, { text, column, defs, markdown })`: one node over its old text, or `null`. `writeFresh(element)`: a block with no old text |
| `/flow` | `writeFlow` and `partners`: a list of blocks over old ones, and which old block each stands for |

`/html`, `/write` and `/flow` also export the smaller parts these are built of.

## Status

Passes all seven laws of the stenographers' suite over a manual of nine files. There, every paragraph, heading and list written from its style alone is its old text to the byte. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/markdown/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
