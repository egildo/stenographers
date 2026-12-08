# Changelog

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
