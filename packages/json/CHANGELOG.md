# Changelog

## 0.1.0 — unreleased

- **First version.** Provenance's JSON writer, by shape: a path is a JSON Pointer; a value is a scalar, an array or a
  Map, and an integer past the safe range is a bigint. All four features: `add`, `remove`, `amend` and `shifted`. It
  passes all seven laws of the stenography suite, and depends on nothing.
- **Comments and trailing commas are read**, as in a `tsconfig.json`. Neither is ever written, but a trailing comma
  already there is kept up.
- **A comment goes with the entry it belongs to**: those alone on the lines directly above it, and those after it that
  end its line. Any other stays where it is. A value of another kind in the place of a list or an object takes the
  comments inside it.
- **A container written changes only the entries that differ**, in one splice, however many they are.
- **New text copies the file's style**: the gap, the colon, one line or many, the padding, the indent, the line ending.
- **A number that says the same keeps its spelling**: `1` or `1n` written over `1.0` leaves `1.0`.
- **A name held twice** in one object is refused as `edit-target-repeated`, and so is everything below it; writing the
  object whole keeps the last.
- **A file that nests more than 500 deep** is refused as `open-unreadable`, and a value that would is
  `edit-unrepresentable`.
- **Node 22 or later**, as `engines` says.
- **`tree(text)`** answers the reading the writer itself uses: every value with its place in the text.
