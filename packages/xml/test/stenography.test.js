// The XML stenographer against the contract (@stenographers/stenography): its host reads every attribute's value and
// every leaf's text, an element with child elements or written <a/> having none. Its edits write one value of each
// kind the document holds: a double-quoted and a single-quoted attribute, a leaf's text, a leaf whose text holds a
// reference, and a QName (xs:restriction's base). The same suite runs over buildingSMART's own IDS files, read where
// they lie and copied nowhere.
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '@stenographers/stenography/run';
import { xmlWriter, root } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');

/** Every attribute and leaf of a document, by path, with the node it was read from. */
const values = (bytes) => {
  const at = new Map();
  const walk = (e) => {
    for (const a of e.attributes.values()) at.set(a.path, { ...a, attribute: true });
    if (!e.children.length && e.content) at.set(e.path, { ...e, value: e.text });
    e.children.forEach(walk);
  };
  walk(root(bytes));
  return at;
};

const read = (bytes) => {
  let at;
  try { at = values(bytes); } catch { return undefined; }
  return { paths: [...at.keys()], at: (p) => at.get(p)?.value };
};
/** What no path reads: comments, processing instructions, the declaration and the DOCTYPE. */
const rest = (bytes) => new TextDecoder().decode(bytes).match(/<!--[^]*?-->|<\?[^]*?\?>|<!DOCTYPE[^>]*>/g) ?? [];

function edits(bytes) {
  const all = [...values(bytes)];
  // The first value of a kind, outside every path already taken, so no two edits are one below the other.
  const taken = [];
  const first = (test) => {
    const found = all.find(([p, n]) => test(n) && !taken.some((t) => p.startsWith(`${t}/`) || t.startsWith(`${p}/`) || t === p));
    if (found) taken.push(found[0]);
    return found?.[0];
  };
  const inner = (n) => new TextDecoder().decode(bytes.subarray(n.content.from, n.content.to));
  const leaf = (n) => !n.attribute && !inner(n).includes('<');
  return [
    { path: first((n) => n.path.endsWith('/@base')), value: 'xs:double' },
    { path: first((n) => n.attribute && bytes[n.from - 1] === 0x22), value: 'a & b < "c" \'d\'' },
    { path: first((n) => n.attribute && bytes[n.from - 1] === 0x27), value: 'tab\tline\nret\r' },
    { path: first((n) => leaf(n) && !inner(n).includes('&')), value: 'più ]]> & <x> 😀\nnext' },
    { path: first((n) => leaf(n) && inner(n).includes('&')), value: 'plain' },
  ].filter((e) => e.path !== undefined);
}

const host = (corpus) => ({ writer: xmlWriter(), features: [], corpus, read, edits, rest });
run(host(['native.ids', 'awkward.ids'].map((f) => fs.readFileSync(path.join(dir, f)))), 'xml');

// buildingSMART's IDS 1.0 test cases (CC BY-ND: read here, never copied in), and the hand-written examples beside them.
const official = process.env.IDS_OFFICIAL ?? path.resolve(import.meta.dirname, '../../../../ids-official/Documentation/ImplementersDocumentation/TestCases');
if (!fs.existsSync(official)) {
  test('xml, official IDS', { skip: `no IDS test cases at ${official}: clone buildingSMART's IDS repository beside this one as ids-official, or set IDS_OFFICIAL` }, () => {});
} else {
  const under = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.ids')).sort().map((f) => path.join(d, f)) : []);
  const cases = under(official), examples = under(path.resolve(official, '../../Examples'));
  test('xml, official IDS: a write of the value there is its bytes, and an edit undone is the file again', () => {
    if (process.env.IDS_OFFICIAL === undefined) assert.equal(cases.length, 334);
    assert.ok(cases.length > 0);
    for (const file of cases) {
      const bytes = fs.readFileSync(file), doc = xmlWriter().open(bytes).document;
      for (const [p, n] of values(bytes)) {
        const same = doc.write(p, n.value);
        assert.deepEqual(Buffer.from(same.edit.bytes), Buffer.from(bytes.subarray(same.edit.start, same.edit.end)), `${file} ${p}`);
        const { start, end, bytes: out } = doc.write(p, `${n.value}·`).edit;
        const changed = Buffer.concat([bytes.subarray(0, start), out, bytes.subarray(end)]);
        const back = xmlWriter().open(changed).document.write(p, n.value).edit;
        assert.deepEqual(Buffer.concat([changed.subarray(0, back.start), back.bytes, changed.subarray(back.end)]), bytes, `${file} ${p}`);
      }
    }
  });
  run(host([...cases, ...examples].map((f) => fs.readFileSync(f))), 'xml, official IDS');
}
