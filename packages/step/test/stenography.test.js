// The STEP stenographer against the contract (@stenographers/stenography): its host lists every attribute, every list
// member and every typed value's inside, with a reference as a Map of one entry, `#` to its number, and leaves out
// what has no value (a derived attribute, a binary, a complex instance). An instance reads as `add` takes it and is
// not listed, since it is not written. The edits write one value of each kind the document holds, and two lists
// whole: references with one more, typed values with the first kept.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { stepWriter, instances } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');

/** Every value of a document, by path, with the node it was read from. */
const values = (bytes) => {
  const at = new Map();
  const walk = (p, n) => {
    if (n.value !== undefined) at.set(p, n);
    n.members?.forEach((m, i) => walk(`${p}/${i}`, m));
    if (n.inner) walk(`${p}/${n.keyword}`, n.inner);
  };
  for (const i of instances(bytes)) i.attributes?.forEach((a, k) => walk(`/#${i.number}/${k}`, a));
  return at;
};

const read = (bytes) => {
  let at, whole;
  try { at = values(bytes); whole = new Map(instances(bytes).map((i) => [`/#${i.number}`, i])); } catch { return undefined; }
  const entry = (i) => { const list = i?.attributes?.map((a) => a.value); return !list || list.includes(undefined) ? undefined : new Map([[i.keyword, list]]); };
  return { paths: [...at.keys()], at: (p) => (at.has(p) ? at.get(p).value : entry(whole.get(p))) };
};

// The member's meaning: a whole number is one value, given as a number or as a bigint.
const equal = (a, b) => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (a instanceof Map) return b instanceof Map && a.size === b.size && [...a].every(([k, v]) => b.has(k) && equal(v, b.get(k)));
  return typeof a === 'bigint' || typeof b === 'bigint' ? a == b : Object.is(a, b);
};

run({
  writer: stepWriter(),
  features: ['add', 'remove'],
  corpus: ['native.ifc', 'awkward.ifc'].map((f) => fs.readFileSync(path.join(dir, f))),
  read,
  equal,
  // The comments outside every value: a list written whole replaces those between its members.
  rest(bytes) {
    const inside = [...values(bytes).values()];
    return [...Buffer.from(bytes).toString('latin1').matchAll(/'(?:[^']|'')*'|"[^"]*"|\/\*[^]*?\*\//g)].filter((m) => m[0][0] === '/' && !inside.some((n) => n.from < m.index && m.index < n.to)).map((m) => m[0]);
  },
  edits(bytes) {
    const all = [...values(bytes)];
    // The first value of a kind, outside every path already taken, so no two edits are one below the other.
    const taken = [];
    const first = (test) => {
      const found = all.find(([p, n]) => test(n) && !taken.some((t) => p.startsWith(`${t}/`) || t.startsWith(`${p}/`) || t === p));
      if (found) taken.push(found[0]);
      return found?.[0];
    };
    const refs = (n) => n.kind === 'list' && n.members.length > 0 && n.members.every((m) => m.kind === 'reference');
    const typed = (n) => n.kind === 'list' && n.members.length > 1 && n.members.every((m) => m.kind === 'typed');
    const plain = (n) => n.kind === 'list' && n.members.length > 1 && n.members.every((m) => m.kind === 'real');
    return [
      ((p) => ({ path: p, value: p && [new Map(all).get(p).value[0], new Map([['IFCLABEL', 'è']])] }))(first(typed)),
      { path: first(plain), value: [1.5, -0, 1e-7, 3] },
      { path: first((n) => n.kind === 'real'), value: 2160.1 },
      { path: first((n) => n.kind === 'integer'), value: -7n },
      { path: first((n) => n.kind === 'string'), value: 'più alto, l\'architrave \\ 😀' },
      { path: first((n) => n.kind === 'enumeration' && typeof n.value === 'string'), value: 'USERDEFINED' },
      { path: first((n) => n.kind === 'enumeration' && typeof n.value === 'boolean'), value: false },
      { path: first((n) => n.kind === 'unset'), value: new Map([['IFCLABEL', 'a label']]) },
      { path: first((n) => n.kind === 'typed'), value: null },
      { path: first((n) => n.kind === 'string'), value: true },
      { path: first((n) => n.kind === 'reference'), value: new Map([['#', 2]]) },
      ((p) => ({ path: p, value: p && [...new Map(all).get(p).value, new Map([['#', 1]])] }))(first(refs)),
    ].filter((e) => e.path !== undefined);
  }
}, 'step');
