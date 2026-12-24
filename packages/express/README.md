# @stenographers/express

**Read an EXPRESS schema, such as IFC's, into plain data, and write an edited name back over its old bytes.**

EXPRESS (ISO 10303-11) is the language that says what a STEP file may hold. buildingSMART publishes each version of IFC, the format of building models, as one `.exp` file of it. This is `house.exp`, a small one:

```express
SCHEMA HOUSE;

TYPE LengthMeasure = REAL; END_TYPE;
TYPE PositiveLength = LengthMeasure; WHERE Positive : SELF > 0.; END_TYPE;
TYPE SwingEnum = ENUMERATION OF (LEFT, RIGHT, NOTDEFINED); END_TYPE;

ENTITY Element ABSTRACT SUPERTYPE OF (ONEOF (Wall, Door));
  Name : OPTIONAL STRING;
END_ENTITY;

ENTITY Wall SUBTYPE OF (Element);
END_ENTITY;

ENTITY Door SUBTYPE OF (Element);
  Height : PositiveLength;
  Swing : SwingEnum;   -- seen from outside
END_ENTITY;

END_SCHEMA;
```

A STEP file writes a door as `#7=DOOR('Front',2100.,.LEFT.);`, and only the schema knows what the second value is:

```js
attributes(house, 'DOOR').map((a) => a.name);
```

```output
[ 'Name', 'Height', 'Swing' ]
```

The inherited attribute comes first, as it does in the file.

## Install

```sh
npm install @stenographers/express
```

Node 22 or later. The module imports nothing, so a browser loads it as it is. It ships no schema: buildingSMART publishes IFC's, under a copyright of its own.

## Quick start

```js
import { readFileSync } from 'node:fs';
import { attributes, isKindOf, resolve, schema } from '@stenographers/express/writer';

const house = schema(readFileSync('house.exp'));
console.log(attributes(house, 'DOOR').map((a) => a.name));
console.log(isKindOf(house, 'DOOR', 'Element'));
console.log(resolve(house, 'PositiveLength'));
console.log(resolve(house, attributes(house, 'DOOR')[2].type).items);
```

```output
[ 'Name', 'Height', 'Swing' ]
true
{
  kind: 'simple',
  name: 'REAL',
  chain: [ 'PositiveLength', 'LengthMeasure' ]
}
[ 'LEFT', 'RIGHT', 'NOTDEFINED' ]
```

## The questions

| Call | Answers |
| --- | --- |
| `schema(bytes)` | the schema as plain data, described below. Throws a `SyntaxError` on a file it does not read |
| `attributes(s, entity)` | what a STEP file writes for the entity, in its order: supertypes' attributes first, then its own. Each is `{ name, entity, optional, type, derived }`, where `entity` is the one that declares it |
| `supertypes(s, entity)` | the names of its supertypes, nearest first |
| `subtypes(s, entity)` | the names of its direct subtypes. With `{ all: true }`, every one below it |
| `isKindOf(s, entity, of)` | whether it is `of` or one of its subtypes |
| `resolve(s, type)` | what a type is in the end, a name or a type as data: a simple type, an aggregate, an entity, an enumeration with its `items`, or a select with its `members` and all of them `flat`. `chain` lists the types walked through |

- A name is found in any case, as EXPRESS asks: `IFCWALL` finds `IfcWall`. A name that is not declared answers `undefined`.
- An attribute with `derived` true still has its place in a STEP file, which holds `*` there.
- Answers are frozen and kept, so asking again for every instance of a model costs little.

## The schema as data

`schema` gives `{ name, from, to, entities, types }`. The two Maps are keyed by the name in capitals, in the file's order, and every declaration has its `name`, `from` and `to`.

| Declaration | Also has |
| --- | --- |
| an entity | `abstract`, `supertypes`, `attributes`, `derived`, `inverse`, `unique` and `where` |
| its explicit attribute | `optional`, `type` and `redeclares` |
| its derived attribute | `type` and `redeclares` |
| its inverse attribute | `aggregate`, `bounds`, `entity`, `attribute` and `redeclares` |
| an enumeration | `kind: 'enumeration'`, `items` and `where` |
| a select | `kind: 'select'`, `members` and `where` |
| any other type | `kind: 'defined'`, `underlying` and `where` |

`redeclares` is `null`, or `{ entity, attribute }` for an attribute written `SELF\Element.Name`. `unique` and `where` hold the rules' labels only.

A type is data wherever one stands:

| Written | Read as |
| --- | --- |
| `PositiveLength` | `{ kind: 'named', name: 'PositiveLength' }` |
| `REAL` | `{ kind: 'simple', name: 'REAL' }` |
| `STRING(255) FIXED` | `{ kind: 'simple', name: 'STRING', width: 255, fixed: true }` |
| `LIST [1:?] OF UNIQUE Door` | `{ kind: 'list', bounds: [1, null], unique: true, optional: false, of: { kind: 'named', name: 'Door' } }` |

`SET`, `BAG` and `ARRAY` read as `LIST` does. A bound is a number, `null` for `?`, or the text of any other expression.

## Writing a name

```js
import { readFileSync } from 'node:fs';
import { expressWriter } from '@stenographers/express/writer';

const { document } = expressWriter().open(readFileSync('house.exp'));
const { edit } = document.write('/Door/1', 'Opening');
console.log(edit.start, edit.end, new TextDecoder().decode(edit.bytes));
console.log(document.write('/Door/1', 'Name'));
```

```output
405 410 Opening
{
  ok: false,
  code: 'edit-read-back',
  reason: '"/Door/1" would not read back as "Name"'
}
```

The first answer is an edit: the bytes to put in place of `start` to `end` of the file as opened. The second is a refusal, since a door inherits a `Name` already. This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

| Path | Names |
| --- | --- |
| `/Door/0` | the first attribute the entity itself declares, by its name |
| `/SwingEnum/2` | the third item of an enumeration, by its name |
| `/Door` and `""` | a declaration and the schema: they can be located, not written |

A path spells the declaration as the file does. The value is a name: a letter, then letters, digits and `_`, and none of the words EXPRESS keeps for itself, such as `LENGTH` or `UNKNOWN`. An attribute that redeclares an inherited one is renamed where it was first declared.

**A new name is not carried into rules and formulas**, which the writer does not read. Look for the old one there.

## What it does not read

- **Expressions.** Rules, formulas, functions, procedures and constants are stepped over.
- **More than one schema in a file**, or one that takes declarations from another by `USE FROM` or `REFERENCE FROM`.
- **The second edition's additions**: `EXTENSIBLE`, `GENERIC_ENTITY`, `BASED_ON` and `RENAMED`.
- **A schema that names what it does not declare**, or declares a name twice.

Each but the first is refused, with the reason and its byte. Several supertypes are taken in the order written, each once. No IFC schema has an entity with two, so that order is proved on no published file.

## Status

Its tests read the published schemas of IFC2X3 and IFC4 and check, on real IFC files, that every instance has as many attributes as `attributes` lists. The writer passes all seven laws of the stenographers' suite. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/express/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
