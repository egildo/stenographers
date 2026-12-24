# Changelog

## 0.1.0 — unreleased

- **First version.** A path is a JSON Pointer, and a value a scalar, an array or a `Map`. An integer past the safe range is a bigint. It has all four features and no dependency.
- **Comments and trailing commas are read**, as in a `tsconfig.json`. Neither is written, but a list that ends in a comma goes on ending in one.
- **A comment goes with its entry**: those alone on the lines directly above it, and those after it that end its line. A list or an object replaced by a value of another kind takes the comments inside it.
- **A list or an object given whole changes only the entries that differ**, in one splice.
- **New text copies the file's style**: the gap, the colon, one line or many, the indent and the line ending.
- **A number that says the same keeps its spelling**: `1` written over `1.0` leaves `1.0`.
- **A key held twice in one object is `edit-target-repeated`**, and so is everything below it. The object can be written whole, which keeps the last.
- **A file nested more than 500 deep is `open-unreadable`**, and a value that would nest so is `edit-unrepresentable`.
- **`tree(text)`** gives every value with its place in the text.
- **Node 22 or later.**
