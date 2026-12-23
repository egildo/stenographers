// The JSON stenographer against the contract (@stenographers/stenography): its host reads with the member's own `tree`, sets every scalar to another, and gives every list and object one entry more, but for one that holds a comment, since a value of another kind in its place takes the comment with it.
import fs from 'node:fs';
import { run } from '@stenographers/stenography/run';
import { jsonWriter, tree } from '../src/writer.js';

const fixture = (name) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const text = (bytes) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
const comments = (s) => s.match(/"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[^]*?\*\//g)?.filter((m) => m[0] === '/') ?? [];

/** Every value by path: none below a name held twice, nor the object that holds it. */
function values(bytes) {
  const all = new Map();
  const walk = (n, path) => {
    if (n.value !== undefined) all.set(path, n);
    n.nodes?.forEach((c, i) => {
      if (n.list || n.nodes.every((o) => o === c || o.name !== c.name)) walk(c, `${path}/${n.list ? i : c.name.replaceAll('~', '~0').replaceAll('/', '~1')}`);
    });
  };
  walk(tree(text(bytes)), '');
  return all;
}
const other = (v) => {
  if (Array.isArray(v)) return [...v, 'new'];
  if (v instanceof Map) return new Map([...v, ['a new/name', [1, new Map([['a', null]])]]]);
  if (typeof v === 'string') return `${v} "é" // \\`;
  return typeof v === 'number' ? v + 1 : typeof v === 'bigint' ? v + 1n : typeof v === 'boolean' ? !v : -0.5;
};
/** A number and a bigint of one value are one value. */
const equal = (a, b) => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (a instanceof Map) return b instanceof Map && a.size === b.size && [...a].every(([k, x]) => b.has(k) && equal(x, b.get(k)));
  return typeof a === typeof b ? Object.is(a, b) : a == b && [typeof a, typeof b].every((t) => t === 'number' || t === 'bigint');
};

const small = [
  '{\n\t// one\n\t"a": 1, // why one\n\n\t/* two,\n\n\t   at length */\n\t"b": [ 1.0, "x" /* x */, true, ],\n\t"c/d~": { "é": null }, /* after */\n}\n',
  '\ufeff{ "é": "è", "big": 12345678901234567890, "zero": -0, "none": {}, "empty": [] }',
  '{"a":[[1,2],[3]],"__proto__":{"a//b":"/* x */"},"":1e2}',
  '{ "twice": 1, "twice": 2, "once": { "in": [1, 2, 3] } }',
  '[]', '"alone"\n', '[[], {}, [\n]]'
];

run({
  writer: jsonWriter(),
  features: ['add', 'remove', 'amend', 'shifted'],
  corpus: [...['studio.tokens.json', 'tsconfig.json', 'bill.jsonld'].map(fixture), ...small.map((s) => new TextEncoder().encode(s))],
  read(bytes) {
    try {
      const all = values(bytes);
      return { paths: [...all.keys()], at: (path) => all.get(path)?.value };
    } catch { return undefined; }
  },
  edits: (bytes) => [...values(bytes)].filter(([, n]) => !comments(text(bytes).slice(n.from, n.to)).length).map(([path, n]) => ({ path, value: other(n.value) })),
  rest: (bytes) => comments(text(bytes)),
  equal
}, 'json');
