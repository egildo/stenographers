# Changelog

## 0.2.0 — unreleased

- **Breaking: an array with a hole is not a value** and throws a `TypeError`; it was refused.
- **Breaking: Node 22 or later**, as `engines` says.
- **A bigint as a name is refused** as `edit-unrepresentable`, alone or inside a list or a `Map`. It threw.
- **A schema with a byte order mark is read**, and every offset counts it. It was refused.
- **An answer given again is faster.** `subtypes` keeps its two answers, direct and `all`, apart.

## 0.1.0 — 2026-12-08

- **First version: the schema as data, and a name over its old bytes.** `schema` reads one EXPRESS schema (ISO
  10303-11, the language of buildingSMART's IFC `.exp` files) into plain data: every entity, abstract or not, with its
  supertypes, its explicit attributes and their types as data, its derived and inverse attributes, its rules' labels;
  every type, an enumeration with its items, a select with its members, a defined type with its underlying type; each
  with its byte span. Expressions and the function, procedure, rule, constant and subtype-constraint blocks are
  stepped over, never parsed. A schema that names what it does not declare is refused. `attributes` gives an entity's
  explicit attributes in STEP physical-file order, a place redeclared as derived kept and marked; `supertypes`,
  `isKindOf`, `subtypes` and `resolve` answer the rest, in any case. Provenance's EXPRESS writer, by shape, writes an
  attribute's or an item's name, read back with the whole schema. No features. It passes all seven laws of the
  stenography suite; against buildingSMART's IFC2X3 and IFC4 schemas, every instance of 380 real IFC files has the
  attributes its class counts, but one an IDS test case writes with one too many.
- **It refuses what it would misread, and its answers are frozen and kept.** Before its first release, reviewers fed it
  invalid EXPRESS it read wrongly. Now an attribute or a section after the rules, a redeclaration `SELF\X.a` whose X
  has no `a` or two, and a defined type that comes back to itself are refused; a tail remark ends at a CR as at an
  LF; `SELF\X.a` redeclares X's `a`, not the first `a` above. `resolve` takes a type as data as well as a name;
  `supertypes` gives the nearest first, as it said. The schema and every answer are frozen, so no caller changes
  another's, and each answer is worked out once and given again.
