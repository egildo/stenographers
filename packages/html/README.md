# @stenographers/html

**Write the edited blocks of an HTML page back over their old bytes, and touch nothing else.**

`page.html`, typed by hand, with a bare attribute, a single quote and an entity:

```html
<!doctype html>
<title>Reading room</title>
<main id="hours">
  <h1>Hours</h1>
  <!-- summer hours from June -->
  <p class=lead>Monday to Friday, 9&ndash;18.</p>
  <img src=door.jpg alt='The door'>
</main>
<script type="application/json" id="data">{"seats": 24}</script>
```

The page's program gives the blocks of `<main>` back with the paragraph changed:

```js
document.write('/hours', blocks);
```

```html
<!doctype html>
<title>Reading room</title>
<main id="hours">
  <h1>Hours</h1>
  <!-- summer hours from June -->
  <p class="lead">Monday to Saturday, 9–18.</p>
  <img src=door.jpg alt='The door'>
</main>
<script type="application/json" id="data">{"seats": 24}</script>
```

The edited paragraph is written whole, as the program gave it. The heading, the image, the comment and the indents keep their bytes, which a serialiser would have written its own way.

## Install

```sh
npm install @stenographers/html
```

Node 22 or later, or a browser of 2024 or later. Its one dependency is the HTML parser [parse5](https://parse5.js.org).

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { htmlWriter, means, outline } from '@stenographers/html/writer';

const file = readFileSync('page.html');
const opened = htmlWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const text = file.toString();
const hours = outline(text).get('/hours');
const blocks = hours.blocks.map(({ from, to, node }) => [means(node), text.slice(from, to), true]);
blocks[1] = ['<p class="lead">Monday to Saturday, 9–18.</p>', blocks[1][1], false];

const answer = document.write('/hours', blocks);
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('page.html', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/hours', [['<td>Closed</td>', null, false]]));
```

```output
{
  ok: false,
  code: 'edit-read-back',
  reason: 'the blocks given for "/hours" do not read back as themselves in a <main>'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## Containers, blocks and gaps

An edit gives the content of a *container*: the body, whose path is `""`, or an element with an `id`, whose step is that id. A container inside another has its step below the other's: `/hours/summer`. An element is a container when

- both its tags are written in the file;
- no text stands directly inside it;
- neither it nor an element around it holds running text, as `<p>`, `<h1>` and `<span>` do;
- its children lie in the file where the parser puts them. A table whose `<tbody>` is left out fails this, since the parser adds one.

Its *blocks* are its child elements. What stands between them is the *gaps*: white space, comments, no-break spaces, `<script>`, `<style>` and `<template>`. The writer keeps the gaps by itself.

The writer answers for `.html` and `.htm` files unless `claims` says otherwise.

## The value of a container

It is the list of its blocks, in the order they should have, each an array of three:

| | What | For a new block |
| --- | --- | --- |
| first | the block's HTML, exactly one element | the same |
| second | the bytes the block had when the program read it | `null` |
| third | whether it is unchanged | `false` |

An unchanged block keeps its bytes, whatever its HTML says. A changed one is written as its HTML. A block left out of the list is deleted with the white space before it, and a new or moved one takes the indent of the others. A comment or a script that an entry holds after its element is written too, and is a gap from then on.

## Data blocks

One gap has a path of its own: a `<script>` with an `id` whose type ends in `json`, such as `/data` above. Its value is its text, a string that the program makes. Write `</` in it as `<\/`, since `</script>` would end the element early and is refused.

## What it refuses

Every code is a shared one. `edit-read-back` is the one to know: the writer reads the page again with the edit in it, and refuses when

- a block does not read as itself in that place, or an entry holds more or less than one element;
- something outside the container would change, as an unclosed `<b>` would change it. Where that is meant, write the container above.

Pages that leave out end tags meet it oftenest. When a line break follows `</body>` and the last paragraph has no `</p>`, the parser moves that break into the paragraph, so a paragraph added after it or a deletion of it is refused.

## What it does not do

- It edits nothing inside a block: a list or a header without an `id` is written whole.
- It gives no path to a `<style>`, to a comment or to anything in the `<head>`, a data block included.
- It names no element by position. Of two elements with one `id` under one parent, the path is the first's.
- It gives no path to the body when its tags are left out or content follows `</body>`, and none at all in a page nested more than 1,000 deep.

## The reading underneath

`outline(text)` gives the containers and data blocks by path, each with its span and its blocks' spans in the text. `means(node)` gives a block's HTML as the parser reads it, and `meaningsIn(tag, html)` the same for a piece of HTML placed in a given element. `writeRun(text, run, value)` is the writing alone, with no reading back, and `step(id)` spells an id as a path's step.

## Status

Passes all seven laws of the stenographers' suite, and its tests check each edit in exact bytes. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/html/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
