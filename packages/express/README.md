# @stenographers/express

Read an EXPRESS schema into plain data, and answer what every caller asks of it. EXPRESS is ISO 10303-11, the language
a STEP schema is written in: buildingSMART publishes each IFC version as one `.exp` file. What a STEP file holds at
the fifth place of an `IFCWALL`, whether an `IFCWALLSTANDARDCASE` is an `IfcProduct`, what an `IfcPositiveLengthMeasure`
finally is: the schema says, and this member reads it once, so no caller derives it again, or wrongly.

It writes one thing, a name, over its old bytes: an entity's own explicit attribute, or an enumeration's item.

The member ships no schema. buildingSMART's files keep their copyright in their own header; a caller reads them where
they lie.

## Install

```sh
npm install @stenographers/express
```

## What it is made of

One entry, `@stenographers/express/writer`. It imports nothing, so a page maps one file.

- `schema(bytes)`: the schema, as plain data (below): the reading the writer itself uses. It throws a SyntaxError on
  bytes it does not read.
- `attributes(s, entity)`: the entity's explicit attributes in STEP physical-file order, its supertypes' first, from
  the root down, then its own. Each `{ name, entity, optional, type, derived }`: `entity` declares it, and `derived`
  is true at a place a subtype redeclares as derived (`SELF\IfcX.Attr` under `DERIVE`), which still stands in a STEP
  file and holds `*`. An explicit attribute redeclared explicit keeps its place, with the redeclaration's type and
  OPTIONAL. `SELF\X.a` redeclares the `a` that X declares or inherits, so two supertypes may each give an `a`.
- `supertypes(s, entity)`: its supertypes, nearest first: its direct ones, then theirs. `isKindOf(s, entity, of)`: whether it is `of` or one of its
  subtypes. `subtypes(s, entity)`: its direct subtypes, or with `{ all: true }` every one below it, in the file's order.
- `resolve(s, type)`: what a type finally is, through its chain of defined types: an enumeration with its `items`, a
  select with its `members` and, `flat`, every member of the selects inside it, an `entity`, or the simple type or
  aggregate at the bottom, each with the `chain` of defined types walked through. `type` is a name, or a type as data
  as `attributes` gives one: a named type is resolved by its name, a simple type or an aggregate answers itself.
- `expressWriter({ claims })`: Provenance's EXPRESS writer, by shape (`claims`, `open` giving `locate` and `write`).
  No features. `claims` answers for `.exp` unless given.

Every lookup takes a name in any case, as EXPRESS does: `IFCWALL`, as a STEP file writes it, finds `IfcWall`. Every
answer gives names as the schema writes them. A name that is not declared answers `undefined`.

The schema and every answer are frozen: an answer shares objects with the schema, so a caller who changed one would
change it for every other. Each answer is worked out once a schema and a question and given again, so a caller may
ask per instance: 100,000 `resolve(ifc4, 'IfcValue')` take about 12 ms, 100,000 `attributes(ifc4, 'IFCWALL')` about
9 ms. The schema's Maps are not frozen by JavaScript; they are the caller's to leave alone.

```js
import { schema, attributes, isKindOf, resolve } from '@stenographers/express/writer';
const ifc4 = schema(bytes); // IFC4_ADD2_TC1.exp
attributes(ifc4, 'IFCWALL').map((a) => a.name);
// ['GlobalId', 'OwnerHistory', 'Name', 'Description', 'ObjectType', 'ObjectPlacement', 'Representation', 'Tag', 'PredefinedType']
attributes(ifc4, 'IFCSIUNIT')[0]; // { name: 'Dimensions', entity: 'IfcNamedUnit', optional: false, type: { kind: 'named', name: 'IfcDimensionalExponents' }, derived: true }
isKindOf(ifc4, 'IFCWALLSTANDARDCASE', 'IfcProduct'); // true
resolve(ifc4, 'IfcPositiveLengthMeasure'); // { kind: 'simple', name: 'REAL', chain: ['IfcPositiveLengthMeasure', 'IfcLengthMeasure'] }
resolve(ifc4, 'IfcWallTypeEnum').items; // ['MOVABLE', 'PARAPET', …, 'USERDEFINED', 'NOTDEFINED']
resolve(ifc4, attributes(ifc4, 'IFCWALL').at(-1).type).name; // 'IfcWallTypeEnum': a type as data, as attributes gives it
```

**The schema.** `{ name, from, to, entities, types }`. `entities` and `types` are Maps in the file's order, keyed by
the name in capitals; each declaration holds its name as written.

| Declaration | Data |
| --- | --- |
| `ENTITY` | `{ name, from, to, abstract, supertypes, attributes, derived, inverse, unique, where }` |
| an explicit attribute | `{ name, from, to, optional, type, redeclares }` |
| a `DERIVE` attribute | `{ name, from, to, type, redeclares }`: its formula is stepped over |
| an `INVERSE` attribute | `{ name, from, to, aggregate, bounds, entity, attribute, redeclares }`, `aggregate` `'set'`, `'bag'` or null |
| `UNIQUE`, `WHERE` | the rules' labels in order, null for a rule with none: their bodies are stepped over |
| `TYPE … = ENUMERATION OF` | `{ name, from, to, kind: 'enumeration', items, where }`, each item `{ name, from, to }` |
| `TYPE … = SELECT` | `{ name, from, to, kind: 'select', members, where }`, members by name |
| any other `TYPE` | `{ name, from, to, kind: 'defined', underlying, where }` |

`redeclares` is null, or `{ entity, attribute }` for an attribute written `SELF\IfcX.Attr`. A name list (`a, b :
REAL;`) is one attribute per name.

A type, wherever one stands, is data:

| Written | Read as |
| --- | --- |
| `IfcLabel` | `{ kind: 'named', name: 'IfcLabel' }` |
| `REAL`, `INTEGER`, `NUMBER`, `LOGICAL`, `BOOLEAN` | `{ kind: 'simple', name: 'REAL' }` |
| `STRING(255) FIXED`, `BINARY(32)`, `REAL(6)` | `{ kind: 'simple', name: 'STRING', width: 255, fixed: true }`, `width: 32`, `precision: 6` |
| `LIST [1:?] OF UNIQUE IfcX` | `{ kind: 'list', bounds: [1, null], unique: true, optional: false, of: { kind: 'named', name: 'IfcX' } }` |
| `ARRAY [0:N - 1] OF OPTIONAL …` | `{ kind: 'array', bounds: [0, 'N - 1'], unique: false, optional: true, of: … }` |
| `SET OF …`, `BAG OF …` | `{ kind: 'set', bounds: null, … }`, `{ kind: 'bag', … }` |

A bound is a number, null for `?`, or the source of any other expression. Aggregates nest.

**The file.** One `SCHEMA … END_SCHEMA;`, a version id after its name allowed. Keywords in any case, remarks `(* … *)`
nested and `--` to the line's end (a CR or an LF), strings `'it''s'` and `"…"`, anywhere between tokens: all of it is read past. The
bytes are read one character each, so every offset is a byte offset.

What is stepped over, never parsed: every expression (a rule's body, a formula, a bound that is not a number, the
constraint after `SUPERTYPE OF`), and the `FUNCTION`, `PROCEDURE`, `RULE`, `CONSTANT` and `SUBTYPE_CONSTRAINT` blocks,
nested functions and procedures counted. Their names are not read either.

What the schema names, it declares, or it is refused: every type an attribute, a type or a select names, every
supertype, the attribute an inverse inverts, the attribute a redeclaration redeclares (`SELF\X.a`: X a supertype, and
one of X and its supertypes, only one, declaring `a`), no supertype cycle, no cycle of defined types, no name declared
twice, no attribute declared twice in an entity or inherited already, no item twice in an enumeration. So every
question above has an answer.

A section or an attribute after an entity's `UNIQUE` or `WHERE` rules is refused, never read as a rule: a rule's body
that starts with `DERIVE`, `INVERSE`, `UNIQUE`, `WHERE`, `OPTIONAL` or a simple or aggregate type, or holds a `:`
outside brackets (`:=:` and `:<>:` are not one).

**Paths.** A JSON Pointer of declaration names as written, and positions.

| Path | Names |
| --- | --- |
| `""` | the schema; located, not written |
| `/IfcWall` | the declaration, from `ENTITY` or `TYPE` to the `;` after its END; located, not written |
| `/IfcWall/0` | the entity's first own explicit attribute, its name; a position, from 0 |
| `/IfcWallTypeEnum/2` | the enumeration's third item, its name |

A derived or inverse attribute has no path, nor a select's member: one names a declaration made elsewhere.

**Values.** A name, a string: a letter, then letters, digits and `_`, and no reserved word of EXPRESS. Writing the
name already there answers its old bytes. Every write is read again, the whole schema, before it is answered, so a
name twice in an entity, a name the entity inherits already, an item twice, and an attribute an inverse or a
redeclaration names are `edit-read-back`.

**Refusals.** The shared codes, none of its own. At `open`, `open-unreadable`, with a reason that names the cause and
its byte: no `SCHEMA` first, a remark or a string left open, a file cut short anywhere before its `END_SCHEMA;`, text
after it, `USE FROM` and `REFERENCE FROM`, `EXTENSIBLE`, `GENERIC_ENTITY`, `BASED_ON` and `RENAMED`, a word where a
declaration stands, a reserved word as a name, and a schema that names what it does not declare (above). A path not
there is `edit-target-absent`; the schema, a declaration, a value that is not a name, and a name that redeclares an
inherited attribute (rename it where it is declared) are `edit-unrepresentable`.

## What it does not do

- **Parse an expression.** Rules, formulas, functions, procedures, global rules and constants are stepped over: a
  WHERE rule cannot be evaluated here, and a renamed attribute or item is not renamed inside them. Keeping them whole
  is the caller's. So an attribute of a named type misplaced after the rules, `b : IfcLabel;`, reads as a rule
  labelled `b` whose body is a name, which EXPRESS allows.
- **Read more than one schema a file**, or a schema that takes another's declarations (`USE FROM`, `REFERENCE FROM`).
- **Read EXPRESS edition 2's extensions**: extensible and generic types, `BASED_ON`, `RENAMED`. Each is refused.
- **Order several supertypes as Part 21 does.** They are taken depth first, left to right, each once; no IFC schema
  has an entity with two, so it is checked against no file.
- **Add, remove or retype** a declaration or an attribute, or write anything but a name.
- **Know IFC.** Nothing here names an IFC entity; a caller picks the schema a file's `FILE_SCHEMA` names.

## Proved by

Two fixtures written by hand: `native.exp`, in the layout buildingSMART writes its schemas in, and `awkward.exp`, with
what other authors write and EXPRESS allows (lower case, CRLF, nested remarks, a version id, several supertypes, a
name list, every aggregate nested, explicit and derived redeclarations, unlabelled rules, every block stepped over).
Each, cut at any byte before its `END_SCHEMA;`, is refused.

When buildingSMART's schemas lie beside this repository as `ifc-schema` (or `IFC_SCHEMAS` names a folder of `.exp`
files), they are read where they lie, never copied: `IFC2X3_TC1.exp` gives 653 entities and 327 types (164
enumerations, 46 selects, 117 defined), `IFC4_ADD2_TC1.exp` 776 entities and 397 types (207, 60, 130), each in about
15 ms. Against them, every instance of every IFC file in `ifc-samples` and buildingSMART's IDS test cases (or
`IFC_SAMPLES`, `IDS_OFFICIAL`) is read with [`@stenographers/step`](../step), the schema chosen by the file's
`FILE_SCHEMA`: 380 files and 2,971,506 instances, each with as many attributes as the schema's physical order counts
for its class and every `*` (1,137 of them) at a derived place. One file breaks the schema, and is named in the test:
an IDS test case that writes a twelfth `$` after `IFCSPACE`'s eleven. Files of a schema not there (10 of IFC4X3_ADD2)
and Git LFS pointers (78) are skipped and counted.

It passes all seven laws of [`@stenographers/stenography`](../stenography/spec.md) 0.4.0 over the fixtures, with no
law known to fail.
