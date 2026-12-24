// The JSON writer over small texts and the three fixtures: what each edit changes, in exact bytes, and what is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { jsonWriter, tree } from '../src/writer.js';

const encode = (s) => new TextEncoder().encode(s);
const decode = (b) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b);
const fixture = (name) => fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const map = (o) => new Map(Object.entries(o));
const open = (text) => jsonWriter().open(encode(text));

/** The text after one edit, or the refusal's code. */
function after(text, verb, path, value) {
  const bytes = encode(text), r = open(text).document[verb](path, value);
  if (!r.ok) return r.code;
  return decode(new Uint8Array([...bytes.subarray(0, r.edit.start), ...r.edit.bytes, ...bytes.subarray(r.edit.end)]));
}
/** Rows of text, verb, path, the value where there is one, and what the edit makes of the text. */
const each = (rows) => { for (const [text, verb, path, ...rest] of rows) assert.equal(after(text, verb, path, ...rest), rest.at(-1), `${verb} ${path} in ${text}`); };

test('a scalar changes its own bytes, and one that says the same keeps them', () => each([
  ['{"n": 1.0}', 'write', '/n', 1, '{"n": 1.0}'],
  ['{"n": 1.0}', 'write', '/n', 1n, '{"n": 1.0}'],
  ['{"n": 1.0}', 'write', '/n', 1.5, '{"n": 1.5}'],
  ['{"n": 0}', 'write', '/n', -0, '{"n": -0}'],
  ['{"n": 1e400}', 'write', '/n', Infinity, '{"n": 1e400}'],
  ['{"n": 12345678901234567890}', 'write', '/n', 12345678901234567890n, '{"n": 12345678901234567890}'],
  ['{"n": 12345678901234567890}', 'write', '/n', 12345678901234567891n, '{"n": 12345678901234567891}'],
  ['{"n": 0}', 'write', '/n', 2 ** 60, '{"n": 1152921504606846976}'],
  ['{"n": 0}', 'write', '/n', 1e300, '{"n": 1e+300}'],
  ['{"s": "\\u00e9"}', 'write', '/s', 'é', '{"s": "\\u00e9"}'],
  ['{"s": ""}', 'write', '/s', '\ud800"\n', '{"s": "\\ud800\\"\\n"}'],
  ['{"a//b": "/* x */"}', 'write', '/a~1~1b', 'y, }', '{"a//b": "y, }"}'],
  ['{"__proto__": 1}', 'write', '/__proto__', null, '{"__proto__": null}'],
  ['\ufeff{"é": 1, "b": 2}\r\n', 'write', '/b', 3, '\ufeff{"é": 1, "b": 3}\r\n'],
  ['{"a": /* why */ 1}', 'write', '/a', 2, '{"a": /* why */ 2}'],
  ['5\n', 'write', '', 'x', '"x"\n']
]));

const LINES = '{\n  // the first\n  "a": 1, // one\n\n  /* of nobody */\n\n  // two,\n  /* at\n\n     length */\n  "b": 2, // why two\n  "c": 3 // three\n}\n';
test('an entry goes with one comma, the comments directly above it and those that end its line; any other stays', () => each([
  [LINES, 'remove', '/a', LINES.replace('\n  // the first\n  "a": 1, // one', '')],
  [LINES, 'remove', '/b', LINES.replace(/\n\n {2}\/\/ two[^]*why two/, '')],
  [LINES, 'remove', '/c', LINES.replace(', // why two\n  "c": 3 // three', ' // why two')],
  ['{\n  // c\n  "a": 1\n}\n', 'remove', '/a', '{}\n'],
  ['{\n  "a": 1\n\n  // loose\n}', 'remove', '/a', '{\n\n  // loose\n}'],
  ['{ // c\n  "a": 1 }', 'remove', '/a', '{ // c\n  }'],
  ['{\n  "a": 1 /* x */, "b": 2\n}', 'remove', '/b', '{\n  "a": 1 /* x */\n}'],
  ['{ "a": 1, /* x */ "b": 2 /* y */ }', 'remove', '/a', '{ /* x */ "b": 2 /* y */ }'],
  ['{ "a": 1, /* x */ "b": 2 /* y */ }', 'remove', '/b', '{ "a": 1 /* x */ }'],
  ['{ "a": 1, // x\n  "b": 2 }', 'remove', '/b', '{ "a": 1 // x\n  }'],
  ['[1, 2,]', 'remove', '/1', '[1,]'],
  ['[1, 2,]', 'remove', '/0', '[2,]'],
  ['[ 1, 2, 3 ]', 'remove', '/0', '[ 2, 3 ]'],
  ['[ 1, 2, 3 ]', 'remove', '/2', '[ 1, 2 ]'],
  ['[\n  1, 2,\n  3, 4\n]', 'remove', '/2', '[\n  1, 2,\n  4\n]'],
  ['{\n  "a": 1,\n  /* x */ "b": 2,\n  "c": 3\n}', 'remove', '/b', '{\n  "a": 1,\n  /* x */\n  "c": 3\n}'],
  ['[1]', 'remove', '/0', '[]'],
  ['[1,]', 'remove', '/0', '[]'],
  ['{"a": {"b": 1}}', 'remove', '/a/b', '{"a": {}}']
]));

test('an entry comes with the gap and the colon of the one beside it, and keeps up a trailing comma', () => each([
  [LINES, 'add', '/d', 4, LINES.replace('3 // three', '3, // three\n  "d": 4')],
  ['{"a":1}', 'add', '/b', 2, '{"a":1,"b":2}'],
  ['{ "a" : 1 }', 'add', '/b', 2, '{ "a" : 1, "b" : 2 }'],
  ['{\r\n\t"a": 1\r\n}', 'add', '/x~1~0', 'y', '{\r\n\t"a": 1,\r\n\t"x/~": "y"\r\n}'],
  ['{\n  "a": 1, // x\n}', 'add', '/b', 2, '{\n  "a": 1, // x\n  "b": 2,\n}'],
  ['{"a":1, "b" : 2}', 'add', '/c', 3, '{"a":1, "b" : 2, "c" : 3}'],
  ['{"a" /* x */ : 1}', 'add', '/b', 2, '{"a" /* x */ : 1, "b": 2}'],
  ['{\n  "a": 1,\n\n  "b": 2\n}', 'add', '/c', 3, '{\n  "a": 1,\n\n  "b": 2,\n  "c": 3\n}'],
  ['[1, 2,]', 'add', '/-', 3, '[1, 2, 3,]'],
  ['[1, 2 // two\n]', 'add', '/-', 3, '[1, 2, 3 // two\n]'],
  ['[1 /* one */]', 'add', '/1', 2, '[1 /* one */, 2]'],
  ['[1, 2]', 'add', '/0', 0, '[0, 1, 2]'],
  ['[1, 2]', 'add', '/1', 0, '[1, 0, 2]'],
  ['[\n  1,\n  // two\n  2\n]', 'add', '/1', 0, '[\n  1,\n  0,\n  // two\n  2\n]'],
  ['[\n  1,\n\n  2\n]', 'add', '/1', 0, '[\n  1,\n\n  0,\n  2\n]'],
  ['{"a": 1, "b": [1,2]}', 'add', '/b/0', 0, '{"a": 1, "b": [0,1,2]}'],
  ['{"a": 1, "b": [1,2]}', 'add', '/b/-', 3, '{"a": 1, "b": [1,2,3]}'],
  ['[1]', 'add', '/0', 0, '[0, 1]'],
  ['[]', 'add', '/-', 1, '[1]'],
  ['{}', 'add', '/a', 1, '{"a": 1}'],
  ['{}\n', 'add', '/a', 1, '{\n  "a": 1\n}\n'],
  ['{\n}', 'add', '/a', 1, '{\n  "a": 1\n}'],
  ['{ // c\n}', 'add', '/a', 1, '{ // c\n  "a": 1\n}'],
  ['{\n   "a": {\n   } }', 'add', '/a/b', 1, '{\n   "a": {\n      "b": 1\n   } }'],
  ['{\n    "a": {},\n    "b": [1]\n}', 'add', '/a/c', 1, '{\n    "a": {"c": 1},\n    "b": [1]\n}']
]));

/** Two edits asked of one text: applied together in either order, or the word for two that overlap. */
function both(text, ...edits) {
  const bytes = encode(text), { document } = open(text), [a, b] = edits.map(([verb, ...rest]) => document[verb](...rest).edit);
  if (a.start < b.end && b.start < a.end) return 'overlap';
  const [first, last] = [a, b].sort((x, y) => x.start - y.start || x.end - y.end);
  return decode(new Uint8Array([...bytes.subarray(0, first.start), ...first.bytes, ...bytes.subarray(first.end, last.start), ...last.bytes, ...bytes.subarray(last.end)]));
}
test('two edits of one container overlap where one is right only while the other is not made, and are right together elsewhere', () => {
  for (const [text, a, b, out] of [
    ['{"l":[]}', ['add', '/l/0', 2], ['add', '/l/-', 3], 'overlap'],
    ['{}', ['add', '/b', 2], ['add', '/c', 3], 'overlap'],
    ['{"a": 1}', ['remove', '/a'], ['add', '/b', 2], 'overlap'],
    ['[1]', ['remove', '/0'], ['add', '/1', 2], 'overlap'],
    ['{\n  "a": 1\n\n  // loose\n}', ['remove', '/a'], ['add', '/b', 2], 'overlap'],
    ['{"a": 1, "b": 2}', ['remove', '/a'], ['remove', '/b'], 'overlap'],
    ['{"a": 1}', ['add', '/b', 2], ['add', '/c', 3], '{"a": 1, "b": 2, "c": 3}'],
    ['{"a": 1, "b": 2}', ['remove', '/b'], ['add', '/c', 3], '{"a": 1, "c": 3}'],
    ['{"a": {}, "b": {"c": 1}}', ['add', '/a/d', 2], ['remove', '/b/c'], '{"a": {"d": 2}, "b": {}}'],
    ['{"a": {}}', ['add', '/a/d', 2], ['add', '/b', 3], '{"a": {"d": 2}, "b": 3}'],
    ['[1,]', ['add', '/0', 0], ['add', '/-', 2], '[0, 1, 2,]']
  ]) assert.equal(both(text, a, b), out, `${text}: ${a.join(' ')} and ${b.join(' ')}`);
});

test('a new list or object is laid out as the one it replaces, else as those beside it', () => {
  const tokens = fixture('studio.tokens.json'), config = fixture('tsconfig.json');
  const last = '      "5": { "$value": "{ins.quanta.fi.21}" }';
  assert.equal(after(tokens, 'add', '/ins/space/6', map({ $value: '{x}' })), tokens.replace(last, `${last},\n      "6": { "$value": "{x}" }`));
  assert.equal(after(config, 'add', '/exclude', ['dist']), config.replace('["test", "scripts"]', '["test", "scripts"],\n  "exclude": ["dist"]'));
  assert.equal(after(config, 'add', '/compilerOptions/paths', map({ a: ['b'] })), config.replace('["node"]', '["node"],\n    "paths": {"a": ["b"]}'));
  each([
    ['{\n  "a": {\n    "b": 1\n  }\n}\n', 'write', '/a', [1, map({ c: 2 })], '{\n  "a": [\n    1,\n    {\n      "c": 2\n    }\n  ]\n}\n'],
    ['{\n  "a": [\n    1\n  ],\n  "b": {"c": 1}\n}', 'write', '/a', map({ d: 1 }), '{\n  "a": {\n    "d": 1\n  },\n  "b": {"c": 1}\n}'],
    ['{\n  "a": {\n    "b": 1\n  },\n  "c": [1]\n}', 'add', '/d', map({ e: 2 }), '{\n  "a": {\n    "b": 1\n  },\n  "c": [1],\n  "d": {\n    "e": 2\n  }\n}'],
    ['{\n  "a": {"b": 1}\n}', 'add', '/a/c', [1, 2], '{\n  "a": {"b": 1, "c": [1, 2]}\n}'],
    ['{"a": [1], "b": {"c": [ 1 ]}}', 'add', '/b/d', [2], '{"a": [1], "b": {"c": [ 1 ], "d": [ 2 ]}}'],
    ['[1,2]', 'add', '/-', map({ a: 1, b: 2 }), '[1,2,{"a":1,"b":2}]'],
    ['[[\n], []]', 'write', '', [[1], [2]], '[[\n  1\n], [2]]'],
    ['{ "a": [1, 2], "b": { "c": 3 } }', 'write', '/a', map({ d: [1, 2] }), '{ "a": { "d": [1, 2] }, "b": { "c": 3 } }'],
    ['{"a":{"b":1},"c":0}', 'write', '/c', map({ d: [], e: new Map() }), '{"a":{"b":1},"c":{"d":[],"e":{}}}']
  ]);
});

test('a container written changes only the entries that differ', () => {
  each([
    [LINES, 'write', '', map({ c: 3, b: 2, a: 1 }), LINES],
    [LINES, 'write', '', map({ c: 3 }), '{\n\n  /* of nobody */\n  "c": 3 // three\n}\n'],
    [LINES, 'write', '', map({ a: 1, c: 4, d: 5 }), LINES.replace(/\n\n {2}\/\/ two[^]*why two/, '').replace('3 // three', '4, // three\n  "d": 5')],
    ['{\n  "a": 1,\n  "b": 2, // b\n}', 'write', '', map({ a: 1, c: 3 }), '{\n  "a": 1,\n  "c": 3,\n}'],
    ['{\n  "a": 1,\n  "b": 2\n}', 'write', '', map({ c: 3 }), '{\n  "c": 3\n}'],
    ['[1.0, [2.0, 3], 4]', 'write', '', [1, [2], 4, 5], '[1.0, [2.0], 4, 5]'],
    ['[1.0, 2.0, 3.0]', 'write', '', [], '[]'],
    ['{"a": 1, "b": {"a": 1, "a": 2.0}}', 'write', '/b', map({ a: 2 }), '{"a": 1, "b": {"a": 2.0}}']
  ]);
  const many = `{\n${Array.from({ length: 400 }, (_, i) => `  "k${i}": ${i}.0 // é ${i}`).join('\n').replace(/ \/\//g, (m, at, s) => (s.indexOf('\n', at) < 0 ? m : `,${m}`))}\n}\n`;
  const v = new Map(Array.from({ length: 400 }, (_, i) => [`k${i}`, i % 2 ? i : `v${i}`]));
  assert.equal(after(many, 'write', '', v), many.replace(/(\d*[02468])\.0/g, '"v$1"'));
});

test('refusals: each a code, and never a throw', () => {
  const twice = '{"a": 1, "a": {"b": 2}, "c": [1]}';
  each([
    [twice, 'write', '/a', 3, 'edit-target-repeated'],
    [twice, 'write', '/a/b', 3, 'edit-target-repeated'],
    [twice, 'remove', '/a', 'edit-target-repeated'],
    [twice, 'add', '/a', 3, 'edit-target-exists'],
    [twice, 'write', '/d', 3, 'edit-target-absent'],
    [twice, 'write', '/c/01', 3, 'edit-target-absent'],
    [twice, 'write', '/c/-', 3, 'edit-target-absent'],
    [twice, 'add', '/c/2', 3, 'edit-target-absent'],
    [twice, 'add', '/c/x', 3, 'edit-target-absent'],
    [twice, 'add', '/c/0/x', 3, 'edit-parent-scalar'],
    [twice, 'add', '', 3, 'edit-target-exists'],
    [twice, 'add', 'd', 3, 'path-malformed'],
    [twice, 'remove', '', 'edit-unrepresentable'],
    [twice, 'write', '/c', [NaN], 'edit-unrepresentable'],
    [twice, 'add', '/d', -Infinity, 'edit-unrepresentable']
  ]);
  const { document } = open(twice);
  for (const v of [{ a: 1 }, undefined, new Map([[1, 2]]), [NaN, {}], [, 1]]) for (const verb of ['write', 'add']) assert.throws(() => document[verb]('/c', v), TypeError);
  const round = []; round.push(round, round);
  assert.equal(document.write('/c', round).code, 'edit-unrepresentable');
});

test('a text that is not JSON is refused, and so is one that nests too deep', () => {
  const deep = (n) => `${'['.repeat(n)}${']'.repeat(n)}`;
  for (const text of ['', '[,]', '{,}', '[1,,]', '[1 2]', '[1/**/2]', '{a: 1}', "['a']", '[1] /* x', '[1] /*/', '["a // b]', '[1]]', '\ufeff\ufeff1', '[01]', deep(501), '['.repeat(1e5), '{"a":'.repeat(1e5), '/*'.repeat(1e5), `["${'\\"'.repeat(1e5)}`]) {
    assert.equal(open(text).code, 'open-unreadable', text.slice(0, 20));
  }
  assert.equal(jsonWriter().open(new Uint8Array([0x22, 0xff, 0x22])).code, 'open-unreadable');
  assert.equal(after(deep(500), 'write', '/0'.repeat(499), [1]), deep(500).replace('[]', '[1]'));
  assert.equal(after(deep(500), 'write', '/0'.repeat(499), [[]]), 'edit-unrepresentable');
  assert.equal(after(deep(500), 'add', '/0'.repeat(500), []), 'edit-unrepresentable');
});

test('`amend` works on the staged value alone, as JSON Patch does', () => {
  const { document } = open('{}'), value = map({ a: [1, map({ b: 2 })] }), staged = { path: '/x', value };
  const amend = (op, path, v) => { const r = document.amend(staged, { op, path, value: v }); return r.inside && (r.ok ? r.value : r.reason); };
  assert.deepEqual(amend('set', '/x/a/1/b', 3), map({ a: [1, map({ b: 3 })] }));
  assert.deepEqual(amend('add', '/x/a/-', 3), map({ a: [1, map({ b: 2 }), 3] }));
  assert.deepEqual(amend('add', '/x/a/0', 3), map({ a: [3, 1, map({ b: 2 })] }));
  assert.deepEqual(amend('remove', '/x/a/0'), map({ a: [map({ b: 2 })] }));
  assert.deepEqual(amend('remove', '/x/a'), new Map());
  for (const [op, path] of [['add', '/x/a'], ['set', '/x/c'], ['set', '/x/a/-'], ['remove', '/x/a/2'], ['add', '/x/a/3'], ['set', '/x/a/0/b']]) assert.equal(typeof amend(op, path, 1), 'string', `${op} ${path}`);
  for (const path of ['/x', '/xa/a', '/y', '']) assert.equal(amend('set', path, 1), false);
  assert.deepEqual(value, map({ a: [1, map({ b: 2 })] }));
});

test('`shifted` is true below a list that has another length, or that is no list', () => {
  const was = open('{"a": [{"b": [1]}], "0": 1}').document, shifted = (path, text) => was.shifted(path, open(text).document);
  assert.equal(shifted('/a/0', '{"a": [{"b": [1]}, 2]}'), true);
  assert.equal(shifted('/a/0/b/0', '{"a": [{"b": []}]}'), true);
  assert.equal(shifted('/a/0', '{"a": {"0": 1}}'), true);
  assert.equal(shifted('/a/0/b', '{"a": [{"b": []}]}'), false);
  assert.equal(shifted('/a/-', '{"a": []}'), false);
  assert.equal(shifted('/0', '{}'), false);
  assert.equal(shifted('/a/0/b/0', '{}'), false);
  assert.throws(() => was.shifted('/a/0', {}), TypeError);
});

test('any edit of any text leaves what JSON.parse reads as the edit says', () => {
  let seed = 1;
  const next = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (all) => all[Math.floor(next() * all.length)];
  const value = (depth) => {
    const kind = depth > 2 ? 0 : Math.floor(next() * 3);
    if (!kind) return pick([0, 1.5, 'x', '// "', '/*, x', 'é', true, null]);
    const some = Array.from({ length: Math.floor(next() * 4) }, () => value(depth + 1));
    return kind === 1 ? some : new Map(some.map((v) => [pick(['a', 'b', '//', 'é']), v]));
  };
  // Between any two tokens a blank, a break or a comment, and a trailing comma at times; a comment is blanked for JSON.parse to read, by its brackets, which no string here holds.
  const space = () => pick(['', '', ' ', ' ', '\n', '\n  ', '\r\n\t', ' /*<, ] }>*/ ', '//<" [>\n', '\n  /*<\n\n>*/\n']);
  const spell = (v) => {
    if (typeof v !== 'object' || v === null) return JSON.stringify(v);
    const all = v instanceof Map ? [...v].map(([k, x]) => `${space()}${JSON.stringify(k)}${space()}:${space()}${spell(x)}${space()}`) : v.map((x) => `${space()}${spell(x)}${space()}`);
    const inside = all.length ? `${all.join(',')}${pick(['', '', ',~'])}${space()}` : space();
    return v instanceof Map ? `{${inside}}` : `[${inside}]`;
  };
  const plain = (v) => (Array.isArray(v) ? v.map(plain) : v instanceof Map ? Object.fromEntries([...v].map(([k, x]) => [k, plain(x)])) : v);
  const parse = (s) => JSON.parse(s.replace(/\/\*<[^>]*>\*\/|\/\/<[^>]*>/g, '').replace(/,(\s*[}\]])/g, '$1'));
  const tried = new Set();
  for (let i = 0; i < 2000; i++) {
    const was = value(0), text = spell(was).replaceAll(',~', ',');
    if (tried.has(text) || typeof was !== 'object' || was === null) continue;
    tried.add(text);
    assert.deepEqual(parse(text), plain(was));
    const [key, old] = pick([...(was instanceof Map ? was : was.entries())]) ?? [], v = value(1), list = Array.isArray(was), step = String(key).replaceAll('/', '~1');
    assert.deepEqual(parse(after(text, 'write', '', v)), plain(v), text);
    assert.deepEqual(parse(after(text, 'add', list ? '/-' : '/new', v)), plain(list ? [...was, v] : new Map([...was, ['new', v]])), text);
    if (key === undefined) continue;
    assert.equal(after(text, 'write', `/${step}`, old), text);
    const cut = after(text, 'remove', `/${step}`);
    assert.deepEqual(parse(cut), plain(list ? was.toSpliced(key, 1) : new Map([...was].filter(([k]) => k !== key))), text);
    if (list) assert.deepEqual(parse(after(text, 'add', `/${key}`, v)), plain(was.toSpliced(key, 0, v)), text);
  }
  assert.ok(tried.size > 1000, `${tried.size} texts`);
});

test('the reading agrees with JSON.parse, and every place is the text\'s own', () => {
  for (const name of ['studio.tokens.json', 'bill.jsonld']) {
    const text = fixture(name), plain = (n) => (n.list ? n.nodes.map(plain) : n.nodes ? Object.fromEntries(n.nodes.map((c) => [c.name, plain(c)])) : n.value);
    const check = (n) => { assert.deepEqual(JSON.parse(text.slice(n.from, n.to)), plain(n)); n.nodes?.forEach(check); };
    check(tree(text));
  }
  assert.throws(() => tree('[1'), SyntaxError);
  assert.equal(tree('[{"a": 1, "a": 2}]').value, undefined);
  assert.deepEqual(['a.json', 'a.JSONC', 'a.jsonld', 'json'].map(jsonWriter().claims), [true, true, false, false]);
});
