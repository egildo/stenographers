// The CSV writer over viale-merello's floor types and two small files: what each edit changes, in exact bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { csvWriter, format, table } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decoder = new TextDecoder();
const bytesOf = (file) => fs.readFileSync(`${dir}/${file}`);

/** The file's text after the edit, or the refusal. */
function after(bytes, edit, options) {
  const result = edit(csvWriter(options).open(bytes).document);
  if (!result.ok) return result;
  const { start, end, bytes: out } = result.edit;
  return decoder.decode(new Uint8Array([...bytes.subarray(0, start), ...out, ...bytes.subarray(end)]));
}

test('a cell edited changes its own bytes; quotes come when the value needs them', () => {
  const text = decoder.decode(bytesOf('small.csv'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/floor-tiles/Layers', 'tiles:10;screed:84')), text.replace('floor-tiles,,', 'floor-tiles,tiles:10;screed:84,'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/floor-tiles/Note', 'Tile, "grey"')), text.replace('Tile not chosen', '"Tile, ""grey"""'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/floor-tiles/Note', 'two\r\nlines')), text.replace('Tile not chosen', '"two\r\nlines"'));
});

test('a cell quoted in the file stays quoted; a cell emptied keeps its quotes too', () => {
  const text = decoder.decode(bytesOf('small.csv'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/skirting/Layers', 'wood:18')), text.replace('"wood:20"', '"wood:18"'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/skirting/Layers', '')), text.replace('"wood:20"', '""'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.write('/floor-parquet/Note', 'Oak, "spina" cut\r\nbrushed')), text);
});

test('a row written keeps the bytes of every cell it does not change; a column left out is emptied, the key stays', () => {
  const bytes = bytesOf('floors-types.csv'), text = decoder.decode(bytes);
  const { records } = table(text);
  const columns = records[0].cells.map((c) => c.value);
  const tiles = records.find((r) => r.cells[0].value === '3aEeOVJlH4avKjv6IRUfbk');
  const row = new Map(columns.map((h, c) => [h, tiles.cells[c].value]));
  row.set('Note', 'Tile chosen: grey porcelain');
  assert.equal(after(bytes, (d) => d.write('/3aEeOVJlH4avKjv6IRUfbk', row)), text.replace('Tile product not chosen yet', 'Tile chosen: grey porcelain'));
  const partial = after(bytes, (d) => d.write('/3aEeOVJlH4avKjv6IRUfbk', new Map([['Note', 'Tile chosen: grey porcelain']])));
  assert.match(partial, /\n3aEeOVJlH4avKjv6IRUfbk,{13}Tile chosen: grey porcelain\n/);
});

test('a row added goes at the end, in header order, with the file\'s line ending', () => {
  const crlf = decoder.decode(bytesOf('small.csv'));
  assert.equal(after(bytesOf('small.csv'), (d) => d.add('/floor-stone', new Map([['Note', 'quarry, local'], ['Layers', 'stone:30']]))), `${crlf}floor-stone,stone:30,"quarry, local"\r\n`);
  const bare = decoder.decode(bytesOf('bare.csv'));
  assert.equal(after(bytesOf('bare.csv'), (d) => d.add('/c', new Map([['Value', '3']]))), `${bare}\nc,3`);
  assert.equal(after(bytesOf('bare.csv'), (d) => d.add('/c', new Map([['Name', 'd']]))).code, 'edit-read-back');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.add('/a', new Map())).code, 'edit-target-exists');
});

test('a row removed takes its line ending; the last row with none takes the one before it', () => {
  assert.equal(after(bytesOf('small.csv'), (d) => d.remove('/floor-tiles')), 'Name,Layers,Note\r\nfloor-parquet,parquet:10;screed:84,"Oak, ""spina"" cut\r\nbrushed"\r\nskirting,"wood:20",\r\n');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.remove('/b')), 'Name,Value\na,1');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.remove('/b/Value')).code, 'edit-unrepresentable');
});

test('a row is renamed by writing it with a new first cell, never by the cell alone; a name another row has is refused', () => {
  assert.equal(after(bytesOf('bare.csv'), (d) => d.write('/a', new Map([['Name', 'z'], ['Value', '1']]))), 'Name,Value\nz,1\nb,2');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.write('/a/Name', 'a')), 'Name,Value\na,1\nb,2');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.write('/a/Name', 'z')).code, 'row-key-fixed');
  assert.equal(after(bytesOf('bare.csv'), (d) => d.write('/a', new Map([['Name', 'b']]))).code, 'row-key-duplicate');
});

test('refusals: a key repeated, a ragged row, a column the header lacks, a quote left open, a header name twice', () => {
  const enc = (s) => new TextEncoder().encode(s);
  const doc = csvWriter().open(enc('Name,Value\na,1\na,2\nb,2,3\n')).document;
  assert.equal(doc.locate('/a').code, 'row-key-duplicate');
  assert.equal(doc.write('/b/Value', 'x').code, 'row-ragged');
  assert.equal(doc.locate('/zz/Value').code, 'edit-target-absent');
  const ok = csvWriter().open(enc('Name,Value\na,1\n')).document;
  assert.equal(ok.locate('/a/Colour').code, 'edit-target-absent');
  assert.equal(ok.write('/a/Value', 3).code, 'edit-unrepresentable');
  assert.equal(ok.write('', 'x').code, 'edit-unrepresentable');
  assert.equal(csvWriter().open(enc('Name,Value\na,"1\n')).code, 'open-unreadable');
  assert.equal(csvWriter().open(enc('Name,Value\na,"1"x\n')).code, 'open-unreadable');
  assert.equal(csvWriter().open(enc('')).code, 'open-unreadable');
  assert.equal(csvWriter().open(enc('Name,Name\na,1\n')).code, 'column-duplicate');
});

test('locate: a row is its bytes without the line ending, a cell its raw bytes with quotes', () => {
  const bytes = bytesOf('small.csv'), text = decoder.decode(bytes);
  const doc = csvWriter().open(bytes).document;
  const row = doc.locate('/skirting');
  assert.equal(text.slice(row.start, row.end), 'skirting,"wood:20",');
  const cell = doc.locate('/skirting/Layers');
  assert.equal(text.slice(cell.start, cell.end), '"wood:20"');
  const root = doc.locate('');
  assert.deepEqual([root.start, root.end], [0, bytes.length]);
});

test('amend: a cell set inside a staged row changes its Map; what is not below it, or not a cell, is not inside', () => {
  const doc = csvWriter().open(bytesOf('bare.csv')).document;
  const staged = { path: '/a', value: new Map([['Name', 'a'], ['Value', '1']]) };
  assert.deepEqual(doc.amend(staged, { op: 'set', path: '/a/Value', value: '9' }), { inside: true, ok: true, value: new Map([['Name', 'a'], ['Value', '9']]) });
  assert.deepEqual(staged.value, new Map([['Name', 'a'], ['Value', '1']]), 'the staged value is left as it was');
  assert.deepEqual(doc.amend(staged, { op: 'set', path: '/b/Value', value: '9' }), { inside: false });
  assert.deepEqual(doc.amend({ path: '/a/Value', value: '1' }, { op: 'set', path: '/a/Value/x', value: '9' }), { inside: false });
  assert.equal(doc.amend(staged, { op: 'set', path: '/a/Colour', value: 'red' }).ok, false);
  assert.equal(doc.amend(staged, { op: 'add', path: '/a/Value', value: '9' }).ok, false);
  assert.equal(doc.amend(staged, { op: 'remove', path: '/a/Value' }).ok, false);
  assert.equal(doc.amend(staged, { op: 'set', path: '/a/Value', value: 9 }).ok, false);
});

test('another delimiter: cells split by it, a comma is plain, the delimiter itself brings quotes', () => {
  const semi = { delimiter: ';' };
  const bytes = bytesOf('semicolon.csv'), text = decoder.decode(bytes);
  assert.equal(after(bytes, (d) => d.write('/massetto/Spessore', '8,5'), semi), text.replace('massetto;8;', 'massetto;8,5;'));
  assert.equal(after(bytes, (d) => d.write('/massetto/Nota', 'sabbia; cemento'), semi), text.replace('massetto;8;', 'massetto;8;"sabbia; cemento"'));
  assert.equal(after(bytes, (d) => d.add('/guaina', new Map([['Spessore', '0,4']])), semi), `${text}guaina;0,4;\r\n`);
  assert.equal(text.slice(0, csvWriter(semi).open(bytes).document.locate('/intonaco/Nota').start), 'Nome;Spessore;Nota\r\nintonaco;1,5;');
  assert.throws(() => csvWriter({ delimiter: ';;' }), TypeError);
  assert.throws(() => csvWriter({ delimiter: '"' }), TypeError);
});

test('a key column: rows named by it, the first cell a plain cell; without it the bill\'s weekdays repeat', () => {
  const bill = { delimiter: ';', key: 'data' };
  const bytes = bytesOf('letture.csv'), text = decoder.decode(bytes);
  assert.equal(after(bytes, (d) => d.write('/01~108~12026/f1', '1,0'), bill), text.replace('sab;01/08/2026;0,0;', 'sab;01/08/2026;1,0;'));
  assert.equal(after(bytes, (d) => d.write('/01~108~12026/giorno', 'dom'), bill), text.replace('sab;01/08/2026;', 'dom;01/08/2026;'));
  assert.equal(after(bytes, (d) => d.write('/01~108~12026/data', '02/08/2026'), bill).code, 'row-key-fixed');
  assert.equal(after(bytes, (d) => d.write('/01~108~12026', new Map([['data', '02/08/2026']])), bill).code, 'row-key-duplicate');
  assert.equal(after(bytes, (d) => d.add('/01~110~12026', new Map([['giorno', 'gio'], ['festivo', '0']])), bill), `${text}gio;01/10/2026;;;;;;0\n`);
  assert.equal(after(bytes, (d) => d.locate('/sab'), bill).code, 'edit-target-absent');
  assert.equal(after(bytes, (d) => d.locate('/sab'), { delimiter: ';' }).code, 'row-key-duplicate');
  assert.equal(csvWriter({ key: 'nope' }).open(bytesOf('bare.csv')).code, 'column-absent');
  assert.throws(() => csvWriter({ key: 1 }), TypeError);
});

test('a file Excel saved as UTF-8 opens with a byte order mark: it is kept, its 3 bytes are counted, and it is no part of the first header', () => {
  const kept = new TextDecoder('utf-8', { ignoreBOM: true });
  const bytes = bytesOf('excel.csv'), text = kept.decode(bytes);
  assert.equal(text[0], '\uFEFF');
  const edited = (edit) => { const { start, end, bytes: out } = edit(csvWriter({ key: 'Nome' }).open(bytes).document).edit; return kept.decode(new Uint8Array([...bytes.subarray(0, start), ...out, ...bytes.subarray(end)])); };
  assert.equal(edited((d) => d.write('/massetto/Spessore', '9')), text.replace('massetto,8,', 'massetto,9,'));
  assert.equal(edited((d) => d.write('/guaina/Nota', 'ardesiata')), text.replace('bitume, liscia', 'ardesiata'));
  assert.equal(edited((d) => d.add('/rasante', new Map([['Spessore', '2']]))), `${text}rasante,2,\r\n`);
  assert.equal(edited((d) => d.remove('/intonaco')), text.replace('intonaco,"1,5",\r\n', ''));
  const root = csvWriter().open(bytes).document.locate('');
  assert.deepEqual([root.start, root.end], [0, bytes.length]);
});

test('shifted: a row named by its first cell never shifts', () => {
  const doc = csvWriter().open(bytesOf('bare.csv')).document;
  const newer = csvWriter().open(new TextEncoder().encode('Name,Value\nz,0\na,1\nb,2\n')).document;
  assert.equal(doc.shifted('/b/Value', newer), false);
});

test('a new row takes the line ending of the header record, not a break inside a quoted header', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.equal(after(enc('Name,"Layers\n(mm)"\r\na,1\r\n'), (d) => d.add('/b', new Map([['Layers\n(mm)', '2']]))), 'Name,"Layers\n(mm)"\r\na,1\r\nb,2\r\n');
  assert.equal(table('Name,"Layers\r\n(mm)"').eol, '\n', 'a header with no line ending names none');
});

test('one column: an emptied cell is written "", since a blank line is not a row to every reader and at the end of the file to none', () => {
  const enc = (s) => new TextEncoder().encode(s), empty = new Map([['Name', '']]);
  assert.equal(after(enc('Name\nx'), (d) => d.write('/x', empty)), 'Name\n""');
  assert.equal(after(enc('Name\nx\ny\n'), (d) => d.write('/x', empty)), 'Name\n""\ny\n');
  assert.equal(after(enc('Name\rx\ny\n'), (d) => d.write('/x', empty)), 'Name\r""\ny\n', 'nor do the two line endings become one');
  assert.equal(after(enc('Name'), (d) => d.add('/', new Map())), 'Name\n""');
  assert.equal(after(enc('Name\n'), (d) => d.add('/', new Map())), 'Name\n""\n');
  assert.equal(after(enc('Name\n\nx'), (d) => d.write('/', empty)), 'Name\n\nx', 'a blank row already there is left blank');
});

test('a row removed takes no blank row with it', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.equal(after(enc('Name\n\nx'), (d) => d.remove('/x')), 'Name\n\n');
  assert.equal(after(enc('a,b\n1,2\n\n3,4'), (d) => d.remove('/3')), 'a,b\n1,2\n\n');
  // A carriage return and a line feed left side by side would be one line ending, and the blank row between them gone.
  assert.equal(after(enc('Name\rx\n\ny\n'), (d) => d.remove('/x')).code, 'edit-read-back');
});

test('two edits at one place are right in either order, or overlap', () => {
  const both = (text, ...edits) => {
    const bytes = new TextEncoder().encode(text), { document } = csvWriter().open(bytes), [a, b] = edits.map(([verb, ...rest]) => document[verb](...rest).edit);
    if (a.start < b.end && b.start < a.end) return 'overlap';
    const [first, last] = [b, a].sort((x, y) => x.start - y.start || x.end - y.end);
    return decoder.decode(new Uint8Array([...bytes.subarray(0, first.start), ...first.bytes, ...bytes.subarray(first.end, last.start), ...last.bytes, ...bytes.subarray(last.end)]));
  };
  for (const [text, a, b, out] of [
    // An empty cell that ends the file, and a row added after it.
    ['K,V\na,', ['write', '/a/V', '1'], ['add', '/b', new Map([['V', '2']])], 'K,V\na,1\nb,2'],
    // The last row removed leaves the line ending of the blank row before it, which a row added would bring too.
    ['K\n\na', ['remove', '/a'], ['add', '/b', new Map()], 'overlap'],
    // A carriage return and a line feed that two rows kept apart.
    ['K\ra\né\n\n', ['remove', '/a'], ['remove', '/é'], 'overlap'],
    ['K\na', ['remove', '/a'], ['add', '/b', new Map()], 'K\nb'],
    ['K\ra\rb\r', ['remove', '/a'], ['remove', '/b'], 'K\r']
  ]) for (const pair of [[a, b], [b, a]]) assert.equal(both(text, ...pair), out, `${JSON.stringify(text)}: ${pair.map((e) => e.slice(0, 2).join(' ')).join(' and ')}`);
});

test('a lone surrogate is refused in a cell, a row, a key and a new row', () => {
  const edit = (f) => after(bytesOf('bare.csv'), f).code, half = '😀'.slice(0, 1);
  assert.equal(edit((d) => d.write('/a/Value', half)), 'edit-unrepresentable');
  assert.equal(edit((d) => d.write('/a', new Map([['Value', half]]))), 'edit-unrepresentable');
  assert.equal(edit((d) => d.write('/a', new Map([['Name', half]]))), 'edit-unrepresentable');
  assert.equal(edit((d) => d.add(`/${half}`, new Map())), 'edit-unrepresentable');
  assert.equal(edit((d) => d.add('/c', new Map([['Value', half]]))), 'edit-unrepresentable');
});

test('table: a byte order mark the caller\'s text kept is no part of the first header, and counts in every offset', () => {
  for (const header of ['Name', '"Name"']) {
    const text = `\uFEFF${header},V\na,1\n`, { records } = table(text);
    assert.deepEqual(records[0].cells.map((c) => c.value), ['Name', 'V']);
    assert.equal(text.slice(records[0].from, records[0].to), `${header},V`);
    assert.equal(text.slice(records[1].cells[1].from, records[1].cells[1].to), '1');
  }
  assert.equal(csvWriter().open(new TextEncoder().encode('\uFEFF')).code, 'open-unreadable');
});

test('a TSV file is this member with a tab as delimiter', () => {
  const tsv = csvWriter({ delimiter: '\t', claims: (location) => /\.tsv$/i.test(location) });
  assert.deepEqual([tsv.claims('floors/types.tsv'), tsv.claims('types.csv')], [true, false]);
  const bytes = new TextEncoder().encode('Name\tLayers, mm\tNote\na\t1,5\t"two\tthree"\nb\t2\t\n');
  const edited = (edit) => after(bytes, edit, { delimiter: '\t' });
  assert.equal(edited((d) => d.write('/a/Layers, mm', '1,7')), 'Name\tLayers, mm\tNote\na\t1,7\t"two\tthree"\nb\t2\t\n');
  assert.equal(edited((d) => d.write('/b/Note', 'four\tfive')), 'Name\tLayers, mm\tNote\na\t1,5\t"two\tthree"\nb\t2\t"four\tfive"\n');
  assert.equal(edited((d) => d.add('/c', new Map([['Note', 'a, b']]))), 'Name\tLayers, mm\tNote\na\t1,5\t"two\tthree"\nb\t2\t\nc\t\ta, b\n');
});

test('rows that share a key open in one pass', () => {
  const bytes = new TextEncoder().encode(`Day,V\n${'lun,1\n'.repeat(30_000)}`), start = performance.now();
  assert.equal(csvWriter().open(bytes).document.locate('/lun').code, 'row-key-duplicate');
  const took = performance.now() - start;
  assert.ok(took < 1000, `${took.toFixed(0)} ms`);
});

// Every operation on random files: the records after it are the records before it, byte for byte, but for the one it names. Line ends are mixed on purpose. Python's csv, where the system has it, reads the results as `table` does; a blank line is a row of no cells to it.
const PYTHON = 'import csv, io, json, sys\nprint(json.dumps([list(csv.reader(io.StringIO(t, newline=""))) for t in json.load(sys.stdin.buffer)]))';
test('random files: an edit changes the one record it names and no other', (t) => {
  let seed = 1; // mulberry32
  const random = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  const pick = (from) => from[random(from.length)];
  const VALUES = ['', '', 'a', 'è', '😀', ' s ', 'x,y', '"', 'l\nm', '\r', '\uFEFF'];
  const raw = (text) => table(text).records.map((r) => text.slice(r.from, r.to));
  const kept = new TextDecoder('utf-8', { ignoreBOM: true });
  const results = [];
  for (let i = 0; i < 3000; i++) {
    const columns = ['H', 'I\nI', 'J'].slice(0, 1 + random(3)), ends = pick([['\n'], ['\r\n'], ['\r'], ['\n', '\r\n', '\r']]);
    const row = (values) => values.map((v) => format(v, random(4) === 0)).join(',');
    const lines = [row(columns), ...Array.from({ length: random(5) }, (_, r) => row(columns.map((_, c) => (c ? pick(VALUES) : pick(['', `k${r}`, `k${r}`])))))];
    const text = pick(['', '\uFEFF']) + lines.map((line, l) => line + (l === lines.length - 1 && random(2) ? '' : pick(ends))).join('');
    const bytes = new TextEncoder().encode(text), { document } = csvWriter().open(bytes), before = raw(text);
    const { records } = table(text), at = 1 + random(4), key = records[at]?.cells[0].value ?? 'new', path = `/${key}`;
    const value = new Map(columns.map((h, c) => [h, c ? pick(VALUES) : pick([key, '', 'other'])]));
    for (const [op, r] of Object.entries({ add: document.add(path, new Map([...value, ['H', key]])), write: document.write(path, value), remove: document.remove(path) })) {
      if (!r.ok) { assert.ok(['edit-target-absent', 'edit-target-exists', 'row-key-duplicate', 'row-ragged', 'edit-read-back'].includes(r.code), r.code); continue; }
      const now = kept.decode(new Uint8Array([...bytes.subarray(0, r.edit.start), ...r.edit.bytes, ...bytes.subarray(r.edit.end)]));
      const after = raw(now), says = JSON.stringify([op, path, text, now]);
      if (op === 'remove') assert.deepEqual(after, before.toSpliced(at, 1), says);
      else {
        const place = op === 'add' ? before.length : at;
        assert.deepEqual(table(now).records[place].cells.map((c) => c.value), [...(op === 'add' ? new Map([...value, ['H', key]]) : value).values()], says);
        assert.deepEqual(after.toSpliced(place, 1), op === 'add' ? before : before.toSpliced(at, 1), says);
      }
      results.push(now.replace('\uFEFF', ''));
    }
  }
  assert.ok(results.length > 3000, `${results.length} edits`);
  if (spawnSync('python3', ['-I', '-c', 'import csv']).status !== 0) return t.diagnostic('no python3 on this system: `table` alone reads the results');
  const read = JSON.parse(execFileSync('python3', ['-I', '-c', PYTHON], { input: JSON.stringify(results), maxBuffer: 1 << 28 }));
  results.forEach((text, i) => assert.deepEqual(table(text).records.map((r) => (r.from === r.to ? [] : r.cells.map((c) => c.value))), read[i], JSON.stringify(text)));
});

test('a row added with a key that is no string is refused, and not thrown at', () => {
  for (const [key, text] of [[undefined, 'id,v\na,10\n'], ['id', 'v,id\n10,a\n']]) {
    const { document } = csvWriter({ key }).open(new TextEncoder().encode(text));
    for (const id of [1n, [1n], null, 1, new Map()]) assert.equal(document.add('/b', new Map([['id', id]])).code, 'edit-unrepresentable');
    assert.equal(document.add('/b', new Map([['id', 'c']])).code, 'edit-read-back');
    assert.ok(document.add('/b', new Map([['id', 'b']])).ok);
  }
});
