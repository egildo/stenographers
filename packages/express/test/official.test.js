// buildingSMART's own schemas, read where they lie and copied nowhere (their header keeps the copyright; this package
// ships no schema), checked against real IFC files read with the sibling @stenographers/step: every instance writes
// as many attributes as the schema's physical order counts for its class, and every `*` stands at a place a subtype
// redeclares as derived. A file whose FILE_SCHEMA names no schema here (IFC4X3_ADD2, with no .exp beside it) is
// skipped and counted, and so is a Git LFS pointer standing where a file was not fetched.
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instances } from '@stenographers/step/writer';
import { schema, attributes } from '../src/writer.js';

const beside = (d) => path.resolve(import.meta.dirname, '../../../..', d);
const schemas = process.env.IFC_SCHEMAS ?? beside('ifc-schema');
const samples = [process.env.IFC_SAMPLES ?? beside('ifc-samples'), process.env.IDS_OFFICIAL ?? beside('ids-official/Documentation/ImplementersDocumentation/TestCases')];
const defaults = process.env.IFC_SCHEMAS === undefined && process.env.IFC_SAMPLES === undefined && process.env.IDS_OFFICIAL === undefined;
const under = (d, ext) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).filter((f) => ext.test(f)).sort().map((f) => path.join(d, f)) : []);
// Files that break the schema, each shown and said: the bar is no other mismatch.
const faults = {
  // A twelfth `$` after IfcSpace's eleven: the pass- twin of this test case writes the same space with eleven.
  'partof/fail-the_container_predefined_type_must_match_exactly_1_2.ifc #2': 'IFC4 IFCSPACE: 12 attributes written, the schema has 11',
};

const read = new Map(under(schemas, /\.exp$/i).map((f) => { const s = schema(fs.readFileSync(f)); return [s.name.toUpperCase(), s]; }));

if (!read.size) {
  test('express, official schemas', { skip: `no .exp at ${schemas}: set IFC_SCHEMAS to a folder holding buildingSMART's IFC .exp files` }, () => {});
} else {
  test('express, official schemas: each read whole, with the counts the files declare', () => {
    for (const s of read.values()) {
      const text = new TextDecoder('latin1').decode(fs.readFileSync(under(schemas, /\.exp$/i).find((f) => schema(fs.readFileSync(f)).name === s.name)));
      assert.equal(s.entities.size, text.match(/^ENTITY /gm).length, s.name);
      assert.equal(s.types.size, text.match(/^TYPE /gm).length, s.name);
    }
    if (defaults) {
      // These two at least: IFC 4.3's, or any other, may lie beside them.
      for (const n of ['IFC2X3', 'IFC4']) assert.ok(read.has(n), `${n} at ${schemas}`);
      assert.deepEqual([read.get('IFC2X3').entities.size, read.get('IFC2X3').types.size, read.get('IFC4').entities.size, read.get('IFC4').types.size], [653, 327, 776, 397]);
      assert.deepEqual(attributes(read.get('IFC4'), 'IFCWALL').map((a) => a.name), ['GlobalId', 'OwnerHistory', 'Name', 'Description', 'ObjectType', 'ObjectPlacement', 'Representation', 'Tag', 'PredefinedType']);
    }
  });

  const files = samples.flatMap((d) => under(d, /\.ifc$/i));
  test('express, official schemas against real IFC files: as many attributes as the physical order, every * at a derived place', { skip: files.length ? false : `no IFC files at ${samples.join(' or ')}: set IFC_SAMPLES or IDS_OFFICIAL` }, (t) => {
    const skipped = {}, found = [], cache = new Map();
    let checked = 0, complex = 0, opened = 0;
    for (const f of files) {
      const bytes = fs.readFileSync(f), head = new TextDecoder('latin1').decode(bytes.subarray(0, 1 << 16));
      const name = head.startsWith('version https://git-lfs') ? 'a Git LFS pointer' : /FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/i.exec(head)?.[1].toUpperCase() ?? 'no FILE_SCHEMA';
      const s = read.get(name);
      if (!s) { skipped[name] = (skipped[name] ?? 0) + 1; continue; }
      opened++;
      const where = path.relative(samples.find((d) => f.startsWith(d)), f);
      for (const i of instances(bytes)) {
        if (!i.keyword) { complex++; continue; }
        checked++;
        let a = cache.get(`${name} ${i.keyword}`);
        if (a === undefined) cache.set(`${name} ${i.keyword}`, (a = attributes(s, i.keyword) ?? null));
        const say = (what) => { if (faults[`${where} #${i.number}`] !== what) found.push(`${where} #${i.number}: ${what}`); };
        if (!a) say(`${name} ${i.keyword}: no such entity`);
        else if (s.entities.get(i.keyword.toUpperCase()).abstract) say(`${name} ${i.keyword}: abstract`);
        else if (i.attributes.length !== a.length) say(`${name} ${i.keyword}: ${i.attributes.length} attributes written, the schema has ${a.length}`);
        else i.attributes.forEach((x, k) => { if ((x.kind === 'derived') !== a[k].derived) say(`${name} ${i.keyword}: ${x.source} at ${a[k].name}, ${a[k].derived ? '' : 'not '}derived`); });
      }
    }
    t.diagnostic(`${files.length} files, ${opened} read, ${checked} instances checked, ${complex} complex left out, skipped ${JSON.stringify(skipped)}`);
    assert.deepEqual(found, []);
    assert.ok(opened > 0);
  });
}
