// The CSV stenographer against the contract (@stenographers/stenography): its host reads every well-formed row as a
// Map from header to string and every cell as a string, and its edits set a cell to a value that needs quotes, empty a
// cell, change a row, and rename a row by writing it with a new key cell (so the value reads back at its new path), one
// of them to nothing. What no path reads is the header, the ragged rows and the rows that share a key.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { csvWriter, table } from '../src/writer.js';

const file = (name) => fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures', name));
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const step = (s) => s.replaceAll('~', '~0').replaceAll('/', '~1');

/** The rows whose key is unique and whose cells match the header, each a Map, and their cells; and the bytes of every other record. */
const reader = (delimiter, key) => (bytes) => {
  let text, records;
  try { text = decoder.decode(bytes); ({ records } = table(text, delimiter)); } catch { return undefined; }
  const [header, ...rows] = records;
  const columns = header.cells.map((c) => c.value);
  const k = key === undefined ? 0 : columns.indexOf(key);
  const keys = rows.map((r) => r.cells[k]?.value);
  const at = new Map(), rest = [text.slice(header.from, header.to)];
  for (const r of rows) {
    const key = r.cells[k]?.value;
    if (r.cells.length !== columns.length || keys.indexOf(key) !== keys.lastIndexOf(key)) { rest.push(text.slice(r.from, r.to)); continue; }
    at.set(`/${step(key)}`, new Map(columns.map((h, c) => [h, r.cells[c].value])));
    columns.forEach((h, c) => at.set(`/${step(key)}/${step(h)}`, r.cells[c].value));
  }
  return { paths: [...at.keys()], at: (p) => at.get(p), rest, keyColumn: columns[k] };
};

/** The host for one delimiter and key column over some documents. */
const host = (delimiter, key, corpus) => ({
  writer: csvWriter({ delimiter, key }),
  features: ['add', 'remove', 'amend', 'shifted'],
  corpus,
  read: reader(delimiter, key),
  rest: (bytes) => reader(delimiter, key)(bytes).rest,
  edits(bytes) {
    const { paths, at, rest, keyColumn } = reader(delimiter, key)(bytes);
    const rows = paths.filter((p) => at(p) instanceof Map);
    const [first, last] = [rows[0], rows.at(-1)];
    const others = [...at(first).keys()].filter((h) => h !== keyColumn);
    const renamed = (row, name) => ({ path: row, value: new Map([...at(row), [keyColumn, name]]), at: `/${step(name)}` });
    return [
      renamed(first, `${at(first).get(keyColumn)}-renamed`),
      ...(at('/') || rest.includes('') ? [] : [renamed(last, '')]), // a blank line has the empty key already
      ...(others.length ? [
        { path: `${first}/${step(others[0])}`, value: 'x, "y"\nz' },
        { path: `${first}/${step(others.at(-1))}`, value: '' },
        { path: last, value: new Map([...at(last), [others.at(-1), 'changed']]) },
        { path: `${last}/${step(others[0])}`, value: 'tail' }
      ] : [])
    ];
  }
});

const text = (s) => new TextEncoder().encode(s);
run(host(',', undefined, [
  ...['bare.csv', 'excel.csv', 'floors-types.csv', 'small.csv'].map(file),
  text('Name,"Layers\n(mm)"\r\na,1\r\nb,2\r\n'), // the header's own line break is not its line ending
  text('Name,Value\ra,1\rb,2\r'),
  text('Name,Value\na,1\na,2\n\nb\nc,3\nd,4,5\ne,6\n'), // a key twice, a blank line, a short row and a long one
  text('Name,Value,Note\na,,') // empty cells side by side, at the end of the file
]), 'csv');
run(host(',', undefined, [text('Name\nx'), text('Name\n\nx'), text('Name\nx\n\n"y"\n'), text('Name\rx\ny\n\n')]), 'csv, one column');
run(host(';', undefined, [file('semicolon.csv')]), 'csv, semicolon');
run(host('\t', undefined, [text('Name\tLayers, mm\tNote\na\t1,5\t"two\tthree"\nb\t2\t\n')]), 'csv, tab');
run(host(';', 'data', [file('letture.csv')]), 'csv, keyed by data');
