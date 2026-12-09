// buildingSMART's BCF test cases (CC BY-ND 4.0: read where they lie, never copied in), every .bcf and .bcfzip a zip,
// each entry's bytes checked against its CRC-32 and against Info-ZIP's unzip, an independent reader: the same names
// in the same order (`unzip -Z1`) and the same bytes, all of a file's entries
// together (`unzip -p`), each entry's own size and CRC-32 checked by `content`. The .bcf files under an
// `unzipped` folder are markup, not zips, and are left out.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archive, content } from '../src/writer.js';

const official = process.env.BCF_OFFICIAL ?? path.resolve(import.meta.dirname, '../../../../bcf-official/Test Cases');
const files = fs.existsSync(official) ? fs.readdirSync(official, { recursive: true }).filter((f) => /\.(bcf|bcfzip)$/i.test(f) && !f.split(path.sep).includes('unzipped')).sort().map((f) => path.join(official, f)) : [];
let unzip = true;
try { execFileSync('unzip', ['-v'], { stdio: 'ignore' }); } catch { unzip = false; }

test('zip, official BCF test cases: every entry as unzip reads it, its CRC checked', { skip: !files.length ? `no BCF test cases at ${official}: clone buildingSMART's BCF-XML repository beside this one as bcf-official, or set BCF_OFFICIAL` : !unzip && 'no unzip on this system to read them against' }, async (t) => {
  if (process.env.BCF_OFFICIAL === undefined) assert.equal(files.length, 71);
  let entries = 0;
  for (const f of files) {
    const bytes = fs.readFileSync(f), a = archive(bytes), where = path.relative(official, f);
    assert.deepEqual(a.entries.map((x) => x.name), execFileSync('unzip', ['-Z1', f]).toString().split('\n').filter(Boolean), where);
    const ours = await Promise.all(a.entries.map((x) => content(bytes, x)));
    assert.deepEqual(Buffer.concat(ours), execFileSync('unzip', ['-p', f], { maxBuffer: 1 << 30 }), where);
    entries += a.entries.length;
  }
  t.diagnostic(`${files.length} files, ${entries} entries`);
});
