// The EXPRESS stenographer against the contract (@stenographers/stenography): its host reads every name the writer
// writes, each entity's own explicit attributes and each enumeration's items, by position. Its edits rename one of
// each, to names no scope holds and no inverse or redeclaration uses.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { expressWriter, schema } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');

/** Every name the writer writes, by path, with what the schema says of it. */
const values = (bytes) => {
  const at = new Map(), s = schema(bytes);
  const used = new Set([...s.entities.values()].flatMap((e) => [...e.inverse.map((v) => v.attribute), ...[...e.attributes, ...e.derived].filter((a) => a.redeclares).map((a) => a.name)]));
  for (const e of s.entities.values()) e.attributes.forEach((a, i) => at.set(`/${e.name}/${i}`, { ...a, free: !a.redeclares && !used.has(a.name) }));
  for (const t of s.types.values()) t.items?.forEach((x, i) => at.set(`/${t.name}/${i}`, { ...x, free: true }));
  return at;
};

const read = (bytes) => {
  let at;
  try { at = values(bytes); } catch { return undefined; }
  return { paths: [...at.keys()], at: (p) => at.get(p)?.name };
};

run({
  writer: expressWriter(),
  features: [],
  corpus: ['native.exp', 'awkward.exp'].map((f) => fs.readFileSync(path.join(dir, f))),
  read,
  edits(bytes) {
    const all = [...values(bytes)].filter(([, n]) => n.free);
    const attribute = all.find(([, n]) => n.type)?.[0], item = all.find(([, n]) => !n.type)?.[0];
    return [{ path: attribute, value: 'Renamed_Attribute' }, { path: item, value: 'RENAMED_ITEM' }].filter((e) => e.path !== undefined);
  }
}, 'express');
