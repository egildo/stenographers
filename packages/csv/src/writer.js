// The CSV stenographer: a header record and data records (RFC 4180), read and spelt as text. A row is named by its cell in the key column and a cell by its column's header, so nothing along a path is a position. An edit is written over the old text, and `byte` turns its offsets into the file's.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // a byte order mark stays in the text, where it counts its own 3 bytes

/**
 * The records of a CSV text, each its span (without its line ending), its cells (each its raw span and its value) and `end`, the offset after its line ending; and `eol`, the line ending of the header record. A byte order mark is no part of the first header. Throws on a quote left open or on text after a closing quote.
 * @returns {{ eol: string, records: { from: number, to: number, end: number, cells: { from: number, to: number, value: string }[] }[] }}
 */
export function table(text, delimiter = ',') {
  const ends = (ch) => ch === delimiter || ch === '\r' || ch === '\n';
  const records = [];
  let i = text.startsWith('\uFEFF') ? 1 : 0;
  do {
    const from = i, cells = [];
    for (;; i++) {
      const start = i;
      let value;
      if (text[i] === '"') {
        let close = text.indexOf('"', i + 1);
        while (close > 0 && text[close + 1] === '"') close = text.indexOf('"', close + 2);
        if (close < 0) throw new SyntaxError(`a quote opened at ${start} is never closed`);
        value = text.slice(start + 1, close).replaceAll('""', '"');
        i = close + 1;
        if (i < text.length && !ends(text[i])) throw new SyntaxError(`bytes after the closing quote at ${i}`);
      } else {
        while (i < text.length && !ends(text[i])) i++;
        value = text.slice(start, i);
      }
      cells.push({ from: start, to: i, value });
      if (text[i] !== delimiter) break;
    }
    const to = i;
    i += text.startsWith('\r\n', i) ? 2 : i < text.length ? 1 : 0;
    records.push({ from, to, end: i, cells });
  } while (i < text.length);
  return { eol: text.slice(records[0].to, records[0].end) || '\n', records };
}

const needsQuotes = (v, delimiter) => v.includes(delimiter) || /["\r\n]/.test(v) || /^\s|\s$/.test(v);
/** A cell's bytes for `value`: quoted when the value needs it or the old cell was. */
export const format = (value, wasQuoted = false, delimiter = ',') => (wasQuoted || needsQuotes(value, delimiter) ? `"${value.replaceAll('"', '""')}"` : value);

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const steps = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  if (path === '') return [];
  if (!path.startsWith('/') || /~(?![01])/.test(path)) return undefined;
  return path.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
};
const refuse = (code, reason) => ({ ok: false, code, reason });

/**
 * @param {{ claims?: (location: string) => boolean, delimiter?: string, key?: string }} [options] `delimiter`: the one character cells are split by, the comma unless given (`;` for a file Excel wrote in a locale whose decimal mark is the comma, `\t` for tab-separated). `key`: the header of the column that names a row, the first column unless given. Both are the file's dialect, read by the caller from its CSVW metadata (`dialect.delimiter`, `tableSchema.primaryKey`), never sniffed here.
 */
export function csvWriter({ claims = (location) => /\.csv$/i.test(location), delimiter = ',', key } = {}) {
  if (typeof delimiter !== 'string' || delimiter.length !== 1 || /["\r\n]/.test(delimiter)) throw new TypeError('a delimiter is one character, not a quote or a line break');
  if (key !== undefined && typeof key !== 'string') throw new TypeError(`a key is a column's header, a string, not ${typeof key}`);
  return {
    claims,
    open(bytes) {
      let text, eol, records;
      try { text = decoder.decode(bytes); } catch { return refuse('open-unreadable', 'the file is not UTF-8'); }
      try { ({ eol, records } = table(text, delimiter)); } catch (e) { return refuse('open-unreadable', e.message); }
      const [header, ...rows] = records;
      if (header.from === text.length) return refuse('open-unreadable', 'the file has no header row');
      const columns = header.cells.map((c) => c.value);
      const twice = columns.find((c, i) => columns.indexOf(c) !== i);
      if (twice !== undefined) return refuse('column-duplicate', `the header names ${JSON.stringify(twice)} twice`);
      // The key column's index: rows are named by their cell in it.
      const k = key === undefined ? 0 : columns.indexOf(key);
      if (k < 0) return refuse('column-absent', `no key column ${JSON.stringify(key)} in the header`);
      const byKey = new Map();
      for (const r of rows) { const v = r.cells[k]?.value, same = byKey.get(v); if (same) same.push(r); else byKey.set(v, [r]); }
      // ponytail: O(n) per offset, half a millisecond a write at 1 MB; a table of offsets if thousands of cells are ever written at once.
      const byte = (i) => encoder.encode(text.slice(0, i)).length;
      const splice = (from, to, out) => (out.isWellFormed() ? { ok: true, edit: { start: byte(from), end: byte(to), bytes: encoder.encode(out) } } : refuse('edit-unrepresentable', 'the value holds a lone surrogate, which UTF-8 does not write'));
      // The row a key names, or the refusal.
      const row = (key) => {
        const found = byKey.get(key);
        if (!found) return refuse('edit-target-absent', `no row whose key cell is ${JSON.stringify(key)}`);
        if (found.length > 1) return refuse('row-key-duplicate', `${found.length} rows have ${JSON.stringify(key)} as their key cell`);
        if (found[0].cells.length !== columns.length) return refuse('row-ragged', `the row ${JSON.stringify(key)} has ${found[0].cells.length} cells, the header ${columns.length}`);
        return found[0];
      };
      // A path's target: the root, a row, a cell, or the refusal.
      const find = (path) => {
        const s = steps(path);
        if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        if (s.length > 2) return refuse('edit-target-absent', `${JSON.stringify(path)} goes below a cell`);
        if (s.length === 0) return { root: true };
        const r = row(s[0]);
        if (r.ok === false) return r;
        if (s.length === 1) return { row: r };
        const cell = r.cells[columns.indexOf(s[1])];
        return cell ? { row: r, cell } : refuse('edit-target-absent', `no column ${JSON.stringify(s[1])} in the header`);
      };
      const wasQuoted = (cell) => text[cell.from] === '"';
      // A row's bytes for a Map value: a cell that keeps its value keeps its bytes. A row's only cell, emptied, is quoted: many readers skip a blank line, and at the end of the file it is no line at all.
      const rowBytes = (value, old) => {
        const unknown = [...value.keys()].find((k) => !columns.includes(k));
        if (unknown !== undefined) return refuse('edit-unrepresentable', `no column ${JSON.stringify(unknown)} in the header`);
        const bad = [...value.values()].find((v) => typeof v !== 'string');
        if (bad !== undefined) return refuse('edit-unrepresentable', 'a cell holds a string');
        return columns.map((h, c) => {
          const v = value.get(h) ?? '';
          const cell = old?.cells[c];
          return cell && v === cell.value ? text.slice(cell.from, cell.to) : format(v, (cell && wasQuoted(cell)) || (v === '' && columns.length === 1), delimiter);
        }).join(delimiter);
      };
      const checkValue = (value) => { if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object'); };
      return {
        ok: true,
        document: {
          locate(path) {
            const t = find(path);
            if (t.ok === false) return t;
            if (t.root) return { ok: true, start: 0, end: bytes.length };
            const span = t.cell ?? t.row;
            return { ok: true, start: byte(span.from), end: byte(span.to) };
          },
          write(path, value) {
            checkValue(value);
            const t = find(path);
            if (t.ok === false) return t;
            if (t.root) return refuse('edit-unrepresentable', 'the file is written a row or a cell at a time');
            if (t.cell) {
              if (typeof value !== 'string') return refuse('edit-unrepresentable', 'a cell holds a string');
              // The key cell is the row's address: changing it alone would move every other cell of the row (the locality law). The row is written instead.
              if (t.cell === t.row.cells[k] && value !== t.cell.value) return refuse('row-key-fixed', 'the key cell is the row\'s address; write the row to rename it');
              const { from, to } = t.cell, out = value === t.cell.value ? text.slice(from, to) : format(value, wasQuoted(t.cell), delimiter);
              // The empty cells that end the file each take in the delimiter before them: a row added at the end is then after what is written in the last.
              const at = t.row.to === text.length && from > t.row.from && !text.slice(from).replaceAll(delimiter, '') ? from - 1 : from;
              return splice(at, to, text.slice(at, from) + out);
            }
            if (!(value instanceof Map)) return refuse('edit-unrepresentable', 'a row is a Map from header to string');
            // A row given without its key cell keeps its key.
            const whole = new Map([[columns[k], t.row.cells[k].value], ...value]);
            const key = whole.get(columns[k]);
            if (key !== t.row.cells[k].value && byKey.has(key)) return refuse('row-key-duplicate', `a row whose key cell is ${JSON.stringify(key)} is already there`);
            const out = rowBytes(whole, t.row);
            return out.ok === false ? out : splice(t.row.from, t.row.to, out);
          },
          add(path, value) {
            checkValue(value);
            const s = steps(path);
            if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
            if (s.length !== 1) return refuse('edit-unrepresentable', 'only a row is added; a column is not added one cell at a time');
            if (byKey.has(s[0])) return refuse('edit-target-exists', `a row whose key cell is ${JSON.stringify(s[0])} is already there`);
            if (!(value instanceof Map)) return refuse('edit-unrepresentable', 'a row is a Map from header to string');
            const given = value.get(columns[k]); // one that is no string is refused by `rowBytes`
            if (typeof given === 'string' && given !== s[0]) return refuse('edit-read-back', `the row's key cell ${JSON.stringify(given)} is not its path ${JSON.stringify(s[0])}`);
            const out = rowBytes(new Map([[columns[k], s[0]], ...value]));
            if (out.ok === false) return out;
            const [before, last] = [records.at(-2), records.at(-1)];
            if (last.end > last.to) return splice(text.length, text.length, out + eol);
            // Removed, a last row leaves the line ending of a blank one before it (`remove`), and this row would bring another: it takes in the last row, so the two overlap.
            const from = before && before.from === before.to ? last.from : text.length;
            return splice(from, text.length, text.slice(from) + eol + out);
          },
          // An operation applied inside a row a caller has staged: a cell set in its Map. A row's cells are its header's, so none is added or removed; a column outside the header has no cell.
          amend(staged, operation) {
            const a = steps(staged.path), b = steps(operation.path);
            if (a === undefined || b === undefined || a.length !== 1 || b.length !== 2 || b[0] !== a[0]) return { inside: false };
            const no = (reason) => ({ inside: true, ok: false, reason });
            if (!(staged.value instanceof Map)) return no('a row is a Map from header to string');
            if (!columns.includes(b[1])) return no(`no column ${JSON.stringify(b[1])} in the header`);
            if (operation.op !== 'set') return no(operation.op === 'add' ? 'a row has every cell of the header already; set it' : 'a cell is emptied, not removed');
            if (typeof operation.value !== 'string') return no('a cell holds a string');
            return { inside: true, ok: true, value: new Map([...staged.value, [b[1], operation.value]]) };
          },
          // Rows are named by their key cell and columns by their header: nothing along a path is a position, so no later version shifts one.
          shifted() { return false; },
          remove(path) {
            const t = find(path);
            if (t.ok === false) return t;
            if (!t.row || t.cell) return refuse('edit-unrepresentable', 'only a row is removed; a cell is emptied, a column stays');
            const { from, to, end } = t.row, before = records.at(-2);
            if (text[from - 1] === '\r' && text[end] === '\n') return refuse('edit-read-back', 'the carriage return before the row and the line feed after it would become one line ending');
            // Rows removed one by one from between the two would do the same: the first takes in the next, so the two overlap.
            if (text[from - 1] === '\r' && text.includes('\n', end)) { const next = records[records.indexOf(t.row) + 1]; return splice(from, next.end, text.slice(end, next.end)); }
            // The row's line ending goes with it. A last row with none takes the one before it, unless the row before is blank and that is all it has.
            return end > to || before.from === before.to ? splice(from, end, '') : splice(before.to, to, '');
          }
        }
      };
    }
  };
}
