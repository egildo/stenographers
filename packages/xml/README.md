# @stenographers/xml

Write one edited value back into the XML file it was read from, over its old bytes, and touch nothing else. A value
is an attribute's value or a leaf element's text. It is escaped in the author's quote and the file's line ending, so
an IDS file (buildingSMART's Information Delivery Specification) edited here is the same file with one value changed.
Beside the writer, two plain functions: `make` writes a new document from plain data, and `insert` puts a new element
into a document by one insertion of bytes, as a BCF file's markup takes a comment.

The member knows XML and nothing of IDS: no schema, no element names. Going from a specification to the value of one
of its facets is the caller's work, on its own model; the writer is given the address the walk ends at.

## Install

```sh
npm install @stenographers/xml
```

## What it is made of

One entry, `@stenographers/xml/writer`. It imports nothing, so a page maps one file.

- `xmlWriter({ claims })`: Provenance's XML writer, by shape (`claims`, `open` giving `locate` and `write`). No
  features. `claims` answers for `.xml` and `.ids` unless given. An SVG is XML, and this member writes it with a
  `claims` for `.svg`: `xmlWriter({ claims: (location) => /\.svg$/i.test(location) })`.
- `make(element)`: a new document, a Uint8Array, from plain data (below).
- `insert(bytes, path, element, at)`: the document with a new element, or a list of them, put in, a Uint8Array, every
  other byte kept (below).
- `root(bytes)`: the root element, each element with its name, its namespace and local name, its path, its span, its
  attributes (each with its value, path and span), the prefixes in scope (`scope.get(prefix)`), its child elements, its content's span and
  a leaf's text: the reading the writer itself uses, so a caller pairs its model with the same bytes and needs no
  second parser. It throws a SyntaxError on bytes it does not read.

```js
import { root } from '@stenographers/xml/writer';
const IDS = 'http://standards.buildingsmart.org/IDS';
const specifications = root(bytes).children.find((e) => e.ns === IDS && e.local === 'specifications');
for (const s of specifications.children) console.log(s.attributes.get('name')?.value, s.attributes.get('name')?.path);
```

**Writing anew.** `make(element) -> Uint8Array`. An element is
`{ name: string, attributes?: { [name]: string }, children?: (string | element)[] }`:

```js
import { make, insert, root } from '@stenographers/xml/writer';
const markup = make({ name: 'Markup', children: [
  { name: 'Topic', attributes: { Guid: 'a3e9…', TopicType: 'Issue' }, children: [{ name: 'Title', children: ['Più luce'] }] },
] });
// <?xml version="1.0" encoding="UTF-8"?>
// <Markup><Topic Guid="a3e9…" TopicType="Issue"><Title>Più luce</Title></Topic></Markup>
const topic = root(markup).children[0];
const again = insert(markup, '', { name: 'Comment', attributes: { Guid: 'c1…' }, children: [/* … */] }, 1); // after the topic
```

- The bytes are UTF-8 with no BOM: the declaration `<?xml version="1.0" encoding="UTF-8"?>`, an LF, and the element
  on one line but for the line breaks in its text, with no final line break. No indentation: whitespace between elements would be data in a mixed
  element, and a caller that wants it gives it as text. The same data gives the same bytes.
- Attributes are written in their order, each `name="value"`. A namespace declaration is an attribute like any
  other, `xmlns` or `xmlns:p`, and a prefix is good where it is declared, on the element or an ancestor. A namespace
  name is not checked to be a URI reference: libxml2 says a namespace error of one that is not, such as `a b`.
- Names are XML 1.0's of the fifth edition. A name outside the fourth edition's, such as `ʰ` or one past U+FFFF, is
  written, and readers built on expat, Python's among them, refuse it.
- Children in their order. Adjacent strings are one text. An element with no children is written `<a/>`, one with
  only `''` is `<a></a>`; both read as the text `''`.
- Escaped by the writer's rules (**Style**, below), in `"` and with LF as the line ending: an attribute escapes `&`,
  `<`, `"`, a tab, LF and CR (`&#9;` `&#10;` `&#13;`); text escapes `&`, `<`, `]]>` and CR (`&#13;`). `>` and `'` are
  written as they are.
- The element is read again before it is given, and given only when it reads as the data: each name, attribute, namespace
  declaration and child element, and a leaf's text. Mixed content's text, which `root` does not read, is proved by
  tests (below). These comparisons guard the serializer: while it is right no test reaches them.

Refused, each by name:

- a TypeError: an element not an object or its name not a string, attributes not a plain object (a Map, a Date, an
  inherited, symbol or hidden key would be lost), a value not a string,
  children not an array, a child neither a string nor an element;
- a RangeError: a name, of an element or an attribute, that is no QName (empty, two colons, a space, a digit first);
  a value or text holding a lone surrogate, which UTF-8 does not write, or a character XML 1.0 does not allow, said
  as `U+0001`; and what `root` refuses, said in its words: a prefix not declared, an attribute twice under two
  prefixes, a declaration Namespaces in XML 1.0 forbids. An attribute twice as written cannot be given: an object
  holds a name once.

**Adding an element.** `insert(bytes, path, element, at?) -> Uint8Array`. The element, as `make` takes it, goes in as
a child of the element at `path` (the writer's path), at `at` among its child elements, from 0; its last unless given.
The bytes are one insertion, and every other byte is kept:

- before a child element, followed by the whitespace that stands before that child;
- after the last, preceded by the whitespace that stands before the last;
- into an element with no child elements, at the start of its content, with none around it: `<a>\n  </a>` becomes
  `<a><b/>\n  </a>`;
- into `<a/>`, which has no content, the one byte `/` is replaced: `<a/>` becomes `<a><b/></a>`. This is the one case
  where a byte of the file goes.

So the line ending and indentation of the file are followed where its children stand one to a line. An element that
holds text and child elements takes an insertion too, and the whitespace copied beside it becomes text there:
`<r>hi  <b/>  there</r>` at 1 becomes `<r>hi  <b/>  <n/>  there</r>`. The element is written on one line but for the
line breaks in its text, an LF in its text as the file's line ending (its first break). Its prefixes are those in
scope where it goes, its unprefixed name in the default namespace there. It is read again in that scope, and the
document is given only when it reads as the data given. A list of elements gives the bytes its elements would, put in
one after the other; an empty list changes nothing.

Refused, each by name: a SyntaxError for bytes `root` does not read, in its words; a TypeError for bytes not a
Uint8Array, a path not a string, and as `make`; a RangeError as `make`, and for a path to no element (an attribute's
path is none), a position not a whole number from 0 to the count of child elements, and a leaf holding text, which an
element would make mixed content.

**Why plain functions, and not the contract's `write`.** The contract writes one value over its old bytes. A new
document is not an edit of an old one, and an element is not a value: `make` and `insert` take plain data and give
bytes, and `@stenographers/stenography` is left as it is.

**The file.** XML 1.0 in UTF-8, with or without a BOM, with namespaces. The declaration, when there is one, says
version 1.0 and UTF-8 or no encoding, then standalone or not, in that order. A DOCTYPE, a name and then `SYSTEM` or
`PUBLIC` with its literals or neither, with no internal subset, once and before the root, comments and processing instructions are read past and kept. CDATA is read as text. Names are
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
that inserts elements; a key of the file's own, or `shifted`, is for a later version.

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
internal subset, not well-formed, after the root or twice, an entity other than the five, a bare `&`, a `<` in an
attribute, a character XML 1.0 forbids, raw or as a reference, `]]>` in text, `--` in a comment, a PI with no target
or the target `XML`, a name that is no QName, a tag not closed or closing the wrong element, no root or a second one,
text outside the root, an attribute twice, as written or under two prefixes, an undeclared prefix, a declaration
Namespaces in XML 1.0 forbids (`xmlns:p=""`, `xml` bound elsewhere, `xmlns:xmlns`), more than 256 elements that
declare a namespace each inside the other, a comment, PI or CDATA left
open. A position past the
end, an attribute not there, a step below an attribute and a namespace declaration are `edit-target-absent`. A value
that is not a string, an element with child elements, text into `<a/>`, a changed value in a leaf that holds a
comment, CDATA or a PI, and a character XML 1.0 does not allow are `edit-unrepresentable`. Every write is read again
with the member's own reader before it is answered, in one tag between the delimiters that stand around the old value,
and is `edit-read-back` when it would not read as the value given, or when the old value is not found there.

## What it does not do

- **Add an element by the contract's `write`**, remove an element, add or remove an attribute, or rename an
  element. `insert`, beside the writer, adds an element; nothing removes one.
- **Indent** a document `make` writes, or the content of an element `insert` gives its first child.
- **Write a tree some thousands of levels deep.** `make` and `insert` recurse, and meet the engine's stack: a
  RangeError, `Maximum call stack size exceeded`. A thousand levels are written.
- **Read a DTD**, or any entity but the five, or any encoding but UTF-8.
- **Write text in mixed content.** It has no path.
- **Write text into `<a/>`.** That would rewrite its tag.
- **Keep CDATA as CDATA** when its value changes; such a leaf is refused.

## Proved by

`make`: each escape and each refusal above, by its message; the BCF shapes a markup and a version
take, `xmlns:xsi` and `xsi:noNamespaceSchemaLocation` among them, in exact bytes. 2000 random trees from a seeded
generator, with names not ASCII, prefixes and default namespaces declared, and attributes and text drawn from what
XML escapes, mixed content among them, read back by `root`, and, since it shares their author, by readers that do
not: libxml2's `xmllint --noout` finds no error, and Python's `xml.dom.minidom` (run `-I`) gives every name,
attribute and text, mixed content's too, as given: names from a pool that expat reads. `xmllint` must say nothing,
since it says a namespace error and still exits 0. Each tool is skipped, said so, where the system has none.

`insert`: each position and refusal above, in exact bytes, in a file with CRLF and indentation, into `<a/>`, under
prefixes and a default namespace. In both fixtures, at every position of every element that holds no text; when
`BCF_OFFICIAL` names buildingSMART's BCF test cases, in every `markup.bcf` of its 71 files, unzipped in memory by
`@stenographers/zip` where they lie, at the first and the last position of every element that holds no text: 1109
insertions. Every one changes the file by one insertion, `/` of `<a/>` the one byte taken, and `xmllint` reads it.

`xmlWriter`:

Two fixtures written by hand: `native.ids`, in the style of the IDS generator (LF, no final newline, a default
namespace, `xs:restriction` with facets written ` />`, non-ASCII text), and `awkward.ids`, with what other authors
write and XML allows (a BOM, CRLF, tabs, the `ids:` prefix, `xmlns=""`, single quotes, references, CDATA, comments,
a PI, mixed content, `<a/>` and `<a></a>`). When buildingSMART's IDS repository lies beside this one as
`ids-official` (or `IDS_OFFICIAL` names its test cases), its files are read where they lie, never copied: in its 334
test cases a write of every value there answers its bytes, and every edit undone gives the file again. It passes all
seven laws of [`@stenographers/stenography`](../stenography/spec.md) 0.4.0 over the fixtures, and over those test
cases and the 12 examples beside them, with no law known to fail.
