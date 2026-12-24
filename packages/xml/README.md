# @stenographers/xml

**Write an edited attribute or text of an XML file back over its old bytes, and touch nothing else.**

`doors.ids`, a list of requirements for a building model:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<ids xmlns="http://standards.buildingsmart.org/IDS">
  <info>
    <title>Fire doors</title> <!-- agreed on 3 March -->
  </info>
  <specifications>
    <specification name='Rating' ifcVersion="IFC4"/>
  </specifications>
</ids>
```

Its title is changed:

```js
document.write('/0/0', 'Fire & smoke doors');
```

```xml
<?xml version="1.0" encoding="UTF-8"?>
<ids xmlns="http://standards.buildingsmart.org/IDS">
  <info>
    <title>Fire &amp; smoke doors</title> <!-- agreed on 3 March -->
  </info>
  <specifications>
    <specification name='Rating' ifcVersion="IFC4"/>
  </specifications>
</ids>
```

The `&` is escaped, and the comment, the indents and the single quotes further down are as they were. Two functions beside the writer make a new document and put new elements into an old one.

## Install

```sh
npm install @stenographers/xml
```

Node 22 or later. The module imports nothing, so a browser loads it as it is.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { xmlWriter } from '@stenographers/xml/writer';

const file = readFileSync('doors.ids');
const opened = xmlWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const answer = document.write('/0/0', 'Fire & smoke doors');
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('doors.ids', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/0', 'Doors'));
```

```output
{
  ok: false,
  code: 'edit-unrepresentable',
  reason: '"/0" has child elements: located, not written'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## The files it reads

XML 1.0 in UTF-8, with namespaces. It answers for `.xml` and `.ids`, and for any other name that `claims` accepts: an SVG is `xmlWriter({ claims: (location) => /\.svg$/i.test(location) })`.

It reads no DTD. A `DOCTYPE` may name one, but a file with declarations inside its `DOCTYPE`, or with any entity but XML's own five, does not open. Neither does one that is not well-formed, uses an undeclared prefix, or declares namespaces on more than 256 elements one inside the other. The reason says which.

## Paths and values

A step is an element's position among the child elements of its parent, counted from 0. A last step `@name` is an attribute, by its name as written.

| Path | Names |
| --- | --- |
| `/0/0` | the first child of the root's first child |
| `/1/0/@name` | that element's attribute `name` |
| `/@xsi:schemaLocation` | an attribute of the root, with its prefix |
| `""` | the root element |

Every value is a string: an attribute's value, or the text of an element that has no child elements. A namespace declaration (`xmlns`) has no path. A position is good until elements are added or removed.

To find a path by name, read the tree with `root`:

```js
import { readFileSync } from 'node:fs';
import { root } from '@stenographers/xml/writer';

const specifications = root(readFileSync('doors.ids')).children.find((e) => e.local === 'specifications');
for (const { attributes } of specifications.children) console.log(attributes.get('name'));
```

```output
{ value: 'Rating', path: '/1/0/@name', from: 212, to: 218 }
```

## How a value is spelled

- **An attribute** keeps its quotes, and escapes `&`, `<`, that quote, tabs and line breaks.
- **Text** escapes `&`, `<`, `]]>` and a carriage return. A line break in it is written as the file's own.
- **A value that already says the same** keeps its bytes, whether the author wrote `&#233;` or a CDATA section.

## Making a document and adding an element

```js
import { insert, make } from '@stenographers/xml/writer';

const markup = make({ name: 'Markup', children: [{ name: 'Topic', attributes: { Guid: 'a3e9' }, children: ['Più luce'] }] });
console.log(new TextDecoder().decode(markup));

const list = new TextEncoder().encode('<ul>\n  <li>One</li>\n</ul>\n');
console.log(new TextDecoder().decode(insert(list, '', { name: 'li', children: ['Two'] })));
```

```output
<?xml version="1.0" encoding="UTF-8"?>
<Markup><Topic Guid="a3e9">Più luce</Topic></Markup>
<ul>
  <li>One</li>
  <li>Two</li>
</ul>
```

An element is `{ name, attributes, children }`, the last two optional. `attributes` is a plain object of strings, namespace declarations among them. `children` is an array of strings and elements.

- **`make(element)`** gives the bytes of a new document, with no indents: white space between elements would be data.
- **`insert(bytes, path, element, at)`** gives the whole document with the element, or a list of them, added to the children of the element at `path`. `at` is its position among them. Defaults to the last. The new element copies the white space before the one beside it.

After a last child whose line ends in a comment, the new element goes between the two. Into `<a/>` it makes `<a>…</a>`. An element that holds text alone takes none.

These two throw where the writer would refuse: a `TypeError` for data of the wrong type, a `RangeError` for a name, a character or a place XML does not allow, and a `SyntaxError` for a document `root` does not read.

## What it refuses

Every code is a shared one. These are `edit-unrepresentable`:

- text for an element with child elements, or for one written `<a/>`, whose tag would have to change;
- a new text over one that holds a comment, a CDATA section or a processing instruction, which would be lost;
- a character that XML 1.0 forbids, such as U+0001.

## What it does not do

It removes no element, adds no attribute and renames nothing. Text that stands beside child elements has no path. It knows no schema, so whether an IDS file still means something is the program's to check.

## The reading underneath

`root(bytes)` gives the root element. Each element has its `name`, its namespace `ns` and `local` name, `path`, span, `attributes`, `children`, the `text` of one with no child elements, and `scope.get(prefix)` for the namespaces in force. Spans count bytes.

## Status

Passes all seven laws of the stenographers' suite. Its tests also read what `make` and `insert` write with two parsers that share none of its code, and edit buildingSMART's own IDS and BCF files where those are at hand. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/xml/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
