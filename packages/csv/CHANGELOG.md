# Changelog

## 0.5.0 — unreleased

- **Breaking: a lone surrogate is refused**, in a cell, a row, a key and a new row, as `edit-unrepresentable`. It was written as U+FFFD and answered as a success.
- **Breaking: an array with a hole is no value** and throws a `TypeError`, as a plain object does; it was refused.
- **Breaking: `table` leaves a byte order mark out of the first header** when the caller's text kept one. The first record then starts at 1, and every offset still counts from the start of the text given.
- **A byte order mark is counted.** Excel opens a CSV it saves as UTF-8 with one, and every splice fell three bytes early, over the end of the cell before. The mark stays in the file.
- **A new row takes the line ending of the header record**, and so does `table`'s `eol`. It was the first break in the file, which may stand inside a quoted header.
- **In a file of one column, a cell emptied or a row added with an empty key is written `""`.** It left a blank line, which at the end of the file was no row at all and which many readers skip elsewhere. A blank line already there keeps its bytes.
- **A last row removed leaves a blank row before it where it was.** With no line ending of its own it took the blank row's.
- **A removal that would join two line endings into one is refused** as `edit-read-back`: a row between a carriage return and a line feed, in a file that mixes them, took the blank row after it along.
- **Rows that share a key open in one pass**: 20,000 of them in 3 ms, where it took about a second.
- **Quoted cells read faster**: 10 MB with every cell quoted opens in 16 ms, where it took 350. Bare cells read as fast as before.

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
