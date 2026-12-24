# Changelog

## 0.5.1 — 2026-12-24

- **A row added with a key cell that is no string is `edit-unrepresentable`.** A bigint there made `add` throw.

## 0.5.0 — 2026-12-24

- **Breaking: a lone surrogate is `edit-unrepresentable`** in a cell, a row or a key. It was written as U+FFFD.
- **Breaking: an array with a hole throws a `TypeError`**, as a plain object does. It was refused.
- **Breaking: `table` leaves a byte order mark out of the first header.** Offsets still count from the start of the text given.
- **Breaking: Node 22 or later.**
- **A byte order mark is counted.** Every edit of a file that Excel saved as UTF-8 landed three bytes early.
- **A new row takes the header's line ending**, and `table`'s `eol` is the same. It was the first break in the file, which may stand inside a quoted header.
- **In a file of one column an empty cell is written `""`.** It left a blank line, which many readers skip.
- **Removing the last row leaves a blank row before it where it was.**
- **A removal that would join two line endings into one is `edit-read-back`.** It took a blank row along.
- **Two edits applied together at the end of a file no longer spoil each other.** A value written in an empty last cell could land in a row added beside it. A row added and one removed after a blank row, or two removed between a CR and an LF, overlap where they added or lost a blank row.
- **Quoted cells, and rows that share a key, read faster.**

## 0.4.0 — 2026-11-08

- **A key column.** `csvWriter({ key })` takes the header of the column that names a row, CSVW's
  `tableSchema.primaryKey`, the first column unless given. Paths, `row-key-duplicate`, `row-key-fixed` and `add`
  follow it; a header without that column is refused at `open` as `column-absent`. One column only: a composite key
  waits for a caller that needs it. The suite runs over BelType's bill, whose first column repeats and whose key is
  its date.

## 0.3.0 — 2026-11-08

- **A delimiter.** `csvWriter({ delimiter })` takes the one character cells are split by, the comma unless given:
  `;` for a file Excel wrote in a locale whose decimal mark is the comma, `\t` for a tab-separated file. The
  delimiter, not the comma, is what brings a cell its quotes. `table` and `format` take it too. The suite runs over
  a semicolon-separated file as well.

## 0.2.0 — 2026-11-08

- **All four features.** `amend` applies a cell set inside a row a caller has staged, answering the row's new Map;
  a cell added or removed, a column the header lacks, or a value that is not a string is refused inside. `shifted`
  answers false: rows are named by their first cell and columns by their header, so nothing along a path is a
  position.

## 0.1.0 — 2026-11-08

- **First version.** Provenance's CSV writer, by shape: a path names a row by its first cell and a cell by the
  row and the column's header; a cell is a string, a row a Map from header to string. A cell keeps its quotes, a
  row keeps the bytes of the cells it does not change, a new row goes at the end in header order with the file's
  line ending. Rows are added and removed; columns are not. It passes all seven laws of the stenography suite.
