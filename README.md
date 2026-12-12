# <img src="docs/logo.svg" alt="stenographers" width="380">

Writers that write an edited value back over its old bytes, in the author's style, and touch nothing else. A
*writer* is anything with the shape; a *stenographer* is a writer that passes the suite.

## Packages

- [`@stenographers/markdown`](packages/markdown): the Markdown stenographer, Provenance's Markdown writer by shape.
- [`@stenographers/html`](packages/html): the HTML stenographer at the grain of blocks, Provenance's HTML writer by
  shape.
- [`@stenographers/csv`](packages/csv): the CSV stenographer, Provenance's CSV writer by shape: a cell or a row over
  its old bytes.
- [`@stenographers/step`](packages/step): the STEP stenographer, for the text an IFC file is written in: one value
  over its old bytes, or one instance added or removed whole, spelled and placed as IfcOpenShell writes them.
- [`@stenographers/xml`](packages/xml): the XML stenographer, Provenance's XML writer by shape: an attribute's value
  or a leaf's text over its old bytes, for the IDS files buildingSMART specifies; and `make`, a new document from plain
  data, and `insert`, an element added by one insertion of bytes, for the markup of a BCF file.
- [`@stenographers/express`](packages/express): the EXPRESS stenographer, for the language an IFC schema is written
  in: the schema as data, an entity's attributes in STEP physical-file order, and a name over its old bytes.
- [`@stenographers/zip`](packages/zip): a zip read into plain data, for the BCF files buildingSMART specifies: each
  entry checked against its local header, its bytes inflated by the platform and checked against their CRC, its byte
  ranges kept for a write over them; and `pack`, a new zip written from names and bytes, deflated by the platform. Its
  writer by shape writes nothing yet.

## Planned

- `@stenographers/stenography`: the specification, its types and the conformance suite every member runs. The
  contract is drafted in 0km's `proposals/stenography-contract.md`.
- YAML and JSON, from Cascata's writers, once they pass the suite.
