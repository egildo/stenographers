# @stenographers/xml

Write one edited value back into the XML file it was read from, over its old bytes, and touch nothing else. A value
is an attribute's value or a leaf element's text. It is escaped in the author's quote and the file's line ending, so
an IDS file (buildingSMART's Information Delivery Specification) edited here is the same file with one value changed.

The member knows XML and nothing of IDS: no schema, no element names. Going from a specification to the value of one
of its facets is the caller's work, on its own model; the writer is given the address the walk ends at.

## Install

```sh
npm install @stenographers/xml
```

## What it is made of

One entry, `@stenographers/xml/writer`. It imports nothing, so a page maps one file.

- `xmlWriter({ claims })`: Provenance's XML writer, by shape (`claims`, `open` giving `locate` and `write`). No
  features. `claims` answers for `.xml` and `.ids` unless given.
- `root(bytes)`: the root element, each element with its name, its namespace and local name, its path, its span, its
  attributes (each with its value, path and span), the prefixes in scope, its child elements, its content's span and
  a leaf's text: the reading the writer itself uses, so a caller pairs its model with the same bytes and needs no
  second parser. It throws a SyntaxError on bytes it does not read.

```js
import { root } from '@stenographers/xml/writer';
const IDS = 'http://standards.buildingsmart.org/IDS';
const specifications = root(bytes).children.find((e) => e.ns === IDS && e.local === 'specifications');
for (const s of specifications.children) console.log(s.attributes.get('name')?.value, s.attributes.get('name')?.path);
```

**The file.** XML 1.0 in UTF-8, with or without a BOM, with namespaces. The declaration, when there is one, says
version 1.0 and UTF-8 or no encoding, then standalone or not, in that order. A DOCTYPE with no internal subset, once
and before the root, comments and processing instructions are read past and kept. CDATA is read as text. Names are
checked against XML's name characters, as QNames: one colon at most. The five predefined entities and character references are read. Offsets
are byte offsets into the bytes as opened, a BOM counted.

**Paths.** A JSON Pointer over the element tree. A step is a child element's position among its parent's child
elements, from 0. A last step `@name` names an attribute by its name as written.

| Path | Names |
| --- | --- |
| `""` | the root element; located, and written only when it is a leaf |
| `/1/0` | the root's second child element, then that one's first |
| `/1/0/@name` | that element's attribute `name` |
| `/@xsi:schemaLocation` | a prefixed attribute, by its prefix as written |

A namespace declaration (`xmlns`, `xmlns:xs`) has no path. `ids:ids` under `xmlns:ids` and `ids` under a default
namespace are the same `{ ns, local }`. A position is a good name while a session lasts and a poor one across a tool
that inserts elements; a key of the file's own, or `shifted`, is the next version.

**Values.** Strings only. At an attribute, its value. At a leaf, an element with no child elements and a start and an
end tag, its text. An element with child elements has no text: mixed content is read without its text, though its
references are checked.

| In the file | Read as |
| --- | --- |
| `&amp;` `&lt;` `&gt;` `&quot;` `&apos;` | `&` `<` `>` `"` `'` |
| `&#233;` `&#x1F600;` | `é` `😀` |
| `<![CDATA[a <b>]]>` | `a <b>` |
| a CRLF or a CR, in text or an attribute | LF |
| a tab or a line break in an attribute | a space |
| `<a/>`, `<a></a>` | `''` |

**Style.** The old token decides. An attribute keeps its quote, `"` or `'`, and escapes that quote only, with `&`
and `<`; a tab, LF and CR are written `&#9;` `&#10;` `&#13;`, so they read back. Text escapes `&`, `<` and `]]>`,
writes CR as `&#13;`, and writes LF as the file's line ending, its first break. A value already there answers its
old bytes: an author's `&#233;`, a CDATA section, a comment in a leaf stay.

**Refusals.** The shared codes, none of its own. At `open`, `open-unreadable`, with a reason that names the cause:
bytes that are not UTF-8, a declaration not well-formed or declaring another encoding or version, a DOCTYPE with an
internal subset, after the root, twice or with no name, an entity other than the five, a bare `&`, a `<` in an
attribute, a character XML 1.0 forbids, raw or as a reference, `]]>` in text, `--` in a comment, a PI with no target
or the target `XML`, a name that is no QName, a tag not closed or closing the wrong element, no root or a second one,
text outside the root, an attribute twice, as written or under two prefixes, an undeclared prefix, a declaration
Namespaces in XML 1.0 forbids (`xmlns:p=""`, `xml` bound elsewhere, `xmlns:xmlns`), a comment, PI or CDATA left
open. A position past the
end, an attribute not there, a step below an attribute and a namespace declaration are `edit-target-absent`. A value
that is not a string, an element with child elements, text into `<a/>`, a changed value in a leaf that holds a
comment, CDATA or a PI, and a character XML 1.0 does not allow are `edit-unrepresentable`. Every write is read again
with the member's own reader, the whole file, before it is answered, and is `edit-read-back` when it would not read
as the value given.

## What it does not do

- **Add or remove** an element or an attribute, rename an element, or write a namespace declaration.
- **Read a DTD**, or any entity but the five, or any encoding but UTF-8.
- **Write text in mixed content.** It has no path.
- **Write text into `<a/>`.** That would rewrite its tag.
- **Keep CDATA as CDATA** when its value changes; such a leaf is refused.
- **Write fast in a large file.** Every write reads the whole file again: about 0.4 s a write in a 5 MB file. An IDS
  file is far smaller.

## Proved by

Two fixtures written by hand: `native.ids`, in the style of the IDS generator (LF, no final newline, a default
namespace, `xs:restriction` with facets written ` />`, non-ASCII text), and `awkward.ids`, with what other authors
write and XML allows (a BOM, CRLF, tabs, the `ids:` prefix, `xmlns=""`, single quotes, references, CDATA, comments,
a PI, mixed content, `<a/>` and `<a></a>`). When buildingSMART's IDS repository lies beside this one as
`ids-official` (or `IDS_OFFICIAL` names its test cases), its files are read where they lie, never copied: in its 334
test cases a write of every value there answers its bytes, and every edit undone gives the file again. It passes all
seven laws of [`@stenographers/stenography`](../stenography/spec.md) 0.3.0 over the fixtures, and over those test
cases and the 12 examples beside them, with no law known to fail.
