# @stenographers/csv

**Write an edited cell or row of a CSV file back over its old bytes, and touch nothing else.**

`doors.csv`, as a spreadsheet saved it:

```csv
Door,"Width, mm",Finish
D01,900,"oak, oiled"
D02,800,
D03,"800",painted
```

The missing finish is filled in:

```js
document.write('/D02/Finish', 'larch, "raw"');
```

```csv
Door,"Width, mm",Finish
D01,900,"oak, oiled"
D02,800,"larch, ""raw"""
D03,"800",painted
```

One cell changed. It is quoted because its text needs quotes, and `"800"` on the next line keeps the pair it never needed, since nobody edited it.

## Install

```sh
npm install @stenographers/csv
```

Node 22 or later. The module imports nothing, so a browser loads it as it is.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { csvWriter } from '@stenographers/csv/writer';

const file = readFileSync('doors.csv');
const opened = csvWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const answer = document.write('/D02/Finish', 'larch, "raw"');
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('doors.csv', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/D09/Finish', 'larch'));
```

```output
{
  ok: false,
  code: 'edit-target-absent',
  reason: 'no row whose key cell is "D09"'
}
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## The file's dialect

The first row is the header. Rows are named by one column, the *key column*, whose cells must differ from row to row. Two options say what the file cannot say for itself, and the writer guesses neither:

| Option | Says | Default |
| --- | --- | --- |
| `delimiter` | the one character between cells: `;` where Excel's locale writes decimals with a comma, `\t` in a TSV | `,` |
| `key` | the header of the key column | the first column |
| `claims` | which file names the writer answers for | `.csv` |

A TSV file is `csvWriter({ delimiter: '\t', claims: (location) => /\.tsv$/i.test(location) })`. With the wrong delimiter the whole file reads as one column.

## Paths and values

| Path | Names | Value |
| --- | --- | --- |
| `/D02/Finish` | the cell under `Finish` in the row whose key cell is `D02` | a string |
| `/D02` | the row | a `Map` from header to string |
| `""` | the file: it can be located, not written | |

- **`write` at a cell** quotes the text where it holds the delimiter, a quote, a line break or a space at either end, and wherever the old cell was quoted.
- **`write` at a row** keeps the bytes of every cell whose value stays. A column the `Map` leaves out is emptied, except the key. A new key renames the row, which then has a new path.
- **`add` at a row** puts it at the end of the file, in the header's order and with the header's line ending.
- **`remove` at a row** takes its line ending with it.
- **`amend`** sets a cell in a row that is staged and not yet saved. **`shifted`** always answers `false`: no path here holds a position.

## What it refuses

Beside the shared codes:

| Code | When |
| --- | --- |
| `column-duplicate` | at `open`: the header names a column twice |
| `column-absent` | at `open`: the header lacks the `key` column |
| `row-key-duplicate` | the path names several rows, or the write would give two rows one key |
| `row-ragged` | the row has more or fewer cells than the header |
| `row-key-fixed` | a write to the key cell alone: write the row to rename it |

A row that is refused does not close the rest of the file to edits. A file that is not UTF-8, has no header or leaves a quote open does not open at all.

## What it does not do

It adds, removes and renames no column, and never writes the header. It puts no row at a chosen place. The key is one column, never several together.

## The reading underneath

`table(text, delimiter)` gives the records the writer itself works from, each cell with its span and value, so that a program can pair its own model with the same characters. `format(value, wasQuoted, delimiter)` spells one cell.

## Status

Passes all seven laws of the stenographers' suite, over files with CRLF, a byte order mark, semicolons and tabs. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/csv/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
