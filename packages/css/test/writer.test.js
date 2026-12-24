// The CSS writer over small sheets: what each edit changes, in exact bytes, and what it refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssWriter, sheet } from '../src/writer.js';

const open = (text) => cssWriter().open(new TextEncoder().encode(text)).document;
const map = (o) => new Map(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? map(v) : v]));
const value = (v) => (v && typeof v === 'object' ? map(v) : v);

/** The sheet's text after an edit, or the code it is refused with. */
function after(text, verb, path, v) {
  const r = open(text)[verb](path, value(v));
  if (!r.ok) return r.code;
  const bytes = new TextEncoder().encode(text), { start, end, bytes: out } = r.edit;
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array([...bytes.subarray(0, start), ...out, ...bytes.subarray(end)]));
}
/** Each row: a sheet, a path, what is written or added there where there is something, and the sheet after it or the refusal's code. */
const all = (verb, rows) => { for (const row of rows) assert.equal(after(row[0], verb, row[1], row[2]), row.at(-1), `${verb} ${row[1]} in ${JSON.stringify(row[0])}`); };

const SHEET = `/* A licence,
   whose second line is indented. */

/* The title. */
h1 {
\tcolor: red; /* why */

\t/* None. */
\tmargin:  0;
}

.a > b,
.b { color:blue; top:0 }

@media print {
\tp { color: black }
}
`;
const cut = (part, now = '') => { assert.equal(SHEET.split(part).length, 2, part); return SHEET.replace(part, () => now); };

test('a value written changes its own bytes: the comments and the white space beside it stay', () => {
  all('write', [
    [SHEET, '/h1/color', 'blue !important', cut('red', 'blue !important')],
    [SHEET, '/h1/margin', '1px', cut('margin:  0', 'margin:  1px')],
    [SHEET, '/.a > b, .b/top', '1px', cut('top:0', 'top:1px')],
    [SHEET, '/@media print/p/color', 'red', cut('black', 'red')],
    ['a { b: /* x */ c /* y */; d: e /* in */ f }', '/a/b', 'g', 'a { b: /* x */ g /* y */; d: e /* in */ f }'],
    ['a { b: /* x */ c /* y */; d: e /* in */ f }', '/a/d', 'g', 'a { b: /* x */ c /* y */; d: g }'],
    ['a { b: c /* x */ ! important }', '/a/b', 'c  ! important', 'a { b: c /* x */ ! important }'],
    ['a { b: 1px/* x */2px }', '/a/b', '1px 2px', 'a { b: 1px/* x */2px }'],
    ['a { --x:; --y: {a:b} }', '/a/--x', 'q', 'a { --x:q; --y: {a:b} }'],
    ['a { --x:; --y: {a:b} }', '/a/--y', '[;]', 'a { --x:; --y: [;] }'],
    ['a { --x: }', '/a/--x', '1', 'a { --x:1 }'],
    ['a { b: url(a;b.png); c: 10px\\9 ; d: e }', '/a/b', 'none', 'a { b: none; c: 10px\\9 ; d: e }'],
    ['a { b: url(a;b.png); c: 10px\\9 ; d: e }', '/a/c', '10px\\0', 'a { b: url(a;b.png); c: 10px\\0 ; d: e }'],
    ['\uFEFFa{b:é;c:d}', '/a/c', 'ù', '\uFEFFa{b:é;c:ù}'],
    ['\uFEFFa{b:é}', '', 'x{}', '\uFEFFx{}'],
    ['/* <style> */ a { b: c } /*# sourceMappingURL=data:application/json;base64,eHg= */', '/a/b', 'd', '/* <style> */ a { b: d } /*# sourceMappingURL=data:application/json;base64,eHg= */']
  ]);
});

test('a step is the text of a selector, a prelude, a property or a statement, its comments dropped and its white space one space', () => {
  const steps = (text) => sheet(text).nodes.flatMap((n) => [n.step, ...(n.nodes ?? []).map((c) => c.step)]);
  assert.deepEqual(steps('.w-1\\/2 , a/**/ >\r\n\tb/* } */{ color/**/ : red; *zoom: 1; _top: 0; --É: x }'), ['.w-1\\/2 , a > b', 'color', '*zoom', '_top', '--É']);
  assert.deepEqual(steps('[a="x  /* y */"]  b{} a\u00a0\u00a0b{} .a\\9 {}'), ['[a="x  /* y */"] b', 'a\u00a0\u00a0b', '.a\\9']);
  assert.deepEqual(steps('@import  url(a;b.png)\n  print; @media(a:b){@layer x,y;@foo} @page  :first { @top-left { } }'), ['@import url(a;b.png) print', '@media (a:b)', '@layer x,y', '@foo', '@page :first', '@top-left']);
  all('write', [['.w-1\\/2 { a: b }', '/.w-1\\~12/a', 'c', '.w-1\\/2 { a: c }'], ['a { display: b; *display: c }', '/a/*display', 'd', 'a { display: b; *display: d }']]);
});

test('a step that is there twice names nothing, nor does anything below it', () => {
  const text = 'a{b:c}a{b:d}d{e:f;e:g;h:i}';
  all('write', [[text, '/a', {}, 'edit-target-repeated'], [text, '/a/b', 'x', 'edit-target-repeated'], [text, '/d/e', 'x', 'edit-target-repeated'], [text, '/d', { h: 'i' }, 'edit-target-repeated'], [text, '/d/h', 'x', text.replace('h:i', 'h:x')]]);
  all('remove', [[text, '/d/e', 'edit-target-repeated'], [text, '/d', 'a{b:c}a{b:d}']]);
  all('add', [[text, '/a', {}, 'edit-target-exists'], [text, '/a/x', 'y', 'edit-target-repeated']]);
});

test('a declaration added goes after the last one, in its style', () => {
  all('add', [
    [SHEET, '/h1/top', '0', cut('margin:  0;', 'margin:  0;\n\n\ttop:  0;')],
    [SHEET, '/.a > b, .b/left', '0', cut('top:0', 'top:0; left:0')],
    ['a{b:c}', '/a/d', 'e', 'a{b:c;d:e}'],
    ['a {\n  b: c /* x */\n}', '/a/d', 'e', 'a {\n  b: c; /* x */\n  d: e\n}'],
    ['a {\n  b: c;\n  d:\n    e;\n}', '/a/f', 'g', 'a {\n  b: c;\n  d:\n    e;\n  f: g;\n}'],
    ['a { b: c;; d: e;; }', '/a/f', 'g', 'a { b: c;; d: e; f: g;; }'],
    ['a{b:c\n/* x */}', '/a/--d', 'e', 'a{b:c;--d:e;\n/* x */}'],
    ['a {\n  b: c;\n\n  &:hover { d: e }\n}', '/a/f', 'g', 'a {\n  b: c;\n  f: g;\n\n  &:hover { d: e }\n}'],
    ['@page {\n  @top-left { b: c }\n}', '/@page/size', 'A4', '@page {\n  size: A4;\n  @top-left { b: c }\n}']
  ]);
});

test('the first declaration in a rule stands one step in, by the unit of the sheet', () => {
  all('add', [
    ['h1 {}\n', '/h1/a', 'b', 'h1 {\n  a: b;\n}\n'],
    ['h1 {\n}\n', '/h1/a', 'b', 'h1 {\n  a: b;\n}\n'],
    ['  a {\n    b: c;\n  }\n  h1 {\n  }\n', '/h1/a', 'b', '  a {\n    b: c;\n  }\n  h1 {\n    a: b;\n  }\n'],
    ['a,\n        b { c: d }\nh1 {}', '/h1/a', 'b', 'a,\n        b { c: d }\nh1 {\n  a: b;\n}'],
    ['/*\n * x\n */\n@media print {\n\th1 { }\n}', '/@media print/h1/a', 'b', '/*\n * x\n */\n@media print {\n\th1 {\n\t\ta: b;\n\t}\n}'],
    ['a {\r\n    b:c;\r\n}\r\nh1 { /* x */ }', '/h1/a', 'b', 'a {\r\n    b:c;\r\n}\r\nh1 { /* x */\r\n    a:b;\r\n}']
  ]);
});

test('a rule added goes after the last one, in its style; a statement after the last statement', () => {
  all('add', [
    [SHEET, '/h2', { color: 'red', top: '0' }, `${SHEET}\nh2 { color:red; top:0 }\n`],
    [SHEET, '/@media print/h2', { color: 'red' }, cut('black }', 'black }\n\th2 { color: red }')],
    [SHEET, '/h1/&:hover', { top: '0' }, cut('margin:  0;', 'margin:  0;\n\n\t&:hover {\n\t\ttop:  0;\n\t}')],
    [SHEET, '/@media print/h2', { a: 'b', '&:hover': { c: 'd' } }, cut('black }', 'black }\n\th2 {\n\t\ta: b;\n\t\t&:hover { c: d }\n\t}')],
    ['a{b:c}\nd{e:f}/* x */\n', '/g', { h: 'i', j: 'k' }, 'a{b:c}\nd{e:f}/* x */\ng{h:i;j:k}\n'],
    ['a{ b:c;d:e }\nf{}\n', '/g', { h: 'i', j: 'k' }, 'a{ b:c;d:e }\nf{}\ng{ h:i;j:k }\n'],
    ['@media print\n{\n  a\n  {\n    b: c;\n  }\n}\n', '/d', { e: 'f' }, '@media print\n{\n  a\n  {\n    b: c;\n  }\n}\n\nd\n{\n  e: f;\n}\n'],
    ['a{b:c};d{e:f} ;', '/g', {}, 'a{b:c};d{e:f}g{} ;'],
    ['', '/a', { b: 'c' }, 'a {\n  b: c;\n}\n'],
    ['/* x */\r\n', '/a', { b: 'c' }, '/* x */\r\n\r\na {\r\n  b: c;\r\n}\r\n'],
    ['a { b: c }\n', '/@import url(x)', null, '@import url(x);\n\na { b: c }\n'],
    ['@import url(x);\n\na { b: c }\n', '/@import url(y)', null, '@import url(x);\n@import url(y);\n\na { b: c }\n'],
    ['@import url(x)', '/a', { b: 'c' }, '@import url(x);\n\na {\n  b: c;\n}']
  ]);
});

test('what is removed takes the comments that are its own and the gap before it; a block left with nothing closes up', () => {
  all('remove', [
    [SHEET, '/h1/color', cut('\n\tcolor: red; /* why */')],
    [SHEET, '/h1/margin', cut('\n\n\t/* None. */\n\tmargin:  0;')],
    [SHEET, '/h1', cut(/\n\n\/\* The title[^}]*}/.exec(SHEET)[0])],
    [SHEET, '/.a > b, .b/top', cut('; top:0')],
    [SHEET, '/@media print/p', cut('\n\tp { color: black }\n')],
    ['/* x */\na{}\n\n/* y */\nb{}\n', '/a', '/* y */\nb{}\n'],
    ['a { b: c; /* x */ d: e }', '/a/d', 'a { b: c; /* x */ }'],
    ['a { /* x */\n\n  /* y */\n  b: c;\n}', '/a/b', 'a { /* x */\n}'],
    ['a { /* x */\n  b: c;\n  d: e;\n}', '/a/b', 'a { /* x */\n  d: e;\n}'],
    ['@media(a:b){ c{} }', '/@media (a:b)/c', '@media(a:b){}'],
    ['a { b: c; &:hover {} d: e }', '/a/d', 'a { b: c; &:hover {} }'],
    ['@import url(x); a{b:c;;}', '/a/b', '@import url(x); a{;}'],
    ['\uFEFFé{}\n', '/é', '\uFEFF']
  ]);
});

/** Two edits asked of one sheet and applied together, the first of them first where both are at one place; or the word for two that overlap. */
function both(text, ...edits) {
  const bytes = new TextEncoder().encode(text), document = open(text), [a, b] = edits.map(([verb, path, v]) => document[verb](path, value(v)).edit);
  if (a.start < b.end && b.start < a.end) return 'overlap';
  const [first, last] = [a, b].sort((x, y) => x.start - y.start || x.end - y.end);
  return new TextDecoder().decode(new Uint8Array([...bytes.subarray(0, first.start), ...first.bytes, ...bytes.subarray(first.end, last.start), ...last.bytes, ...bytes.subarray(last.end)]));
}
test('two edits at one place are right in either order, or overlap', () => {
  const RULE = ['add', '/b', { top: '0' }], IMPORT = ['add', '/@import "n"', null];
  for (const [text, a, b, out] of [
    // A custom property with no value and no semicolon, and what is added after it.
    ['a{--x:}', ['write', '/a/--x', '1'], ['add', '/a/top', '0'], 'a{--x:1;top:0}'],
    // What follows a statement with no semicolon brings one, and a second would stand loose in the sheet.
    ['@import "é"', RULE, IMPORT, 'overlap'],
    ['@import "é"', RULE, ['remove', '/@import "é"'], 'overlap'],
    // An @import after a rule is nothing to a browser.
    ['@import "m";\n', RULE, IMPORT, '@import "m";\n@import "n";\n\nb {\n  top: 0;\n}\n'],
    ['/* c */\n', RULE, IMPORT, 'overlap'],
    ['/* c */', RULE, IMPORT, '/* c */\n\n@import "n";\n\n\nb {\n  top: 0;\n}\n'],
    ['a{b:c;d:e}', ['add', '/a/f', 'g'], ['remove', '/a/d'], 'a{b:c;f:g}']
  ]) for (const pair of [[a, b], [b, a]]) assert.equal(both(text, ...pair), out, `${JSON.stringify(text)}: ${pair.map((e) => e.slice(0, 2).join(' ')).join(' and ')}`);
  assert.equal(both('@import "m";\n', RULE, ['add', '/i', {}]), '@import "m";\n\nb {\n  top: 0;\n}\n\ni {}\n');
  assert.equal(both('a{}', ['add', '/a/top', '0'], ['add', '/a/left', '0']), 'a{\n  top: 0;\n\n  left: 0;\n}');
});

test('a block written keeps the bytes of what it does not change', () => {
  all('write', [
    [SHEET, '/h1', { margin: '1px', color: 'red', top: '0' }, cut('margin:  0;', 'margin:  1px;\n\n\ttop:  0;')],
    [SHEET, '/h1', { margin: '0' }, cut('\n\tcolor: red; /* why */')],
    [SHEET, '/h1', {}, cut(/{\n\tcolor[^}]*}/.exec(SHEET)[0], '{}')],
    [SHEET, '/@media print', { p: { color: 'black', top: '0' }, q: {} }, cut('black }', 'black; top: 0 }\n\tq {}')],
    ['a { b: c; d: e }', '/a', { x: 'y' }, 'a { x: y }'],
    ['a { b: c; d: e }', '/a', { b: 'c', d: { x: 'y' } }, 'a { b: c; d { x: y } }'],
    ['a { &:hover { b: c } }', '/a', { d: 'e', '&:hover': { b: 'c' }, '@layer x': null }, 'a { @layer x; d: e; &:hover { b: c } }'],
    ['@layer x;', '/@layer x', null, '@layer x;'],
    ['a{@foo}', '/a', { '@foo': null, b: 'c' }, 'a{@foo;b: c}'],
    ['a{b:c\n/* x */}', '/a', { '--d': 'e' }, 'a{--d:e;\n/* x */}'],
    ['{ b: c }', '/', { b: 'd' }, '{ b: d }']
  ]);
});

// A browser ends a string at a line break and an open bracket never: what follows the declaration would go with it.
test('a value or a step CSS cannot hold is refused, and so is one that would read back as another', () => {
  for (const v of ['"', "'x", '"a\nb"', '"\\"', '(', 'a(b', ')', '([)]', '}', 'red }', '{', 'x /* y', 'x\\', 'x\\\ny', 'url(a', 'url(a"b)', 'url(a b)', 'url(a(b)', '', '\ud800', 1, 1n, true, null, ['a']]) assert.equal(after('a { b: c; d: e }', 'write', '/a/b', v), 'edit-unrepresentable', JSON.stringify(typeof v === 'bigint' ? '1n' : v));
  for (const v of ['red; top: 0', ' red', 'red ', 'a /* x */ b', ';', 'red;', 'a\\/* b']) assert.equal(after('a { b: c; d: e }', 'write', '/a/b', v), 'edit-read-back', v);
  for (const v of ['"a\\\nb"', '"\\""', "'}'", 'url(a;b.png)', 'url( "a)" )', 'url(a\\)b)', 'f(a, [b], {c})', '\\"', 'é ×']) assert.equal(after('a { b: c; d: e }', 'write', '/a/b', v), `a { b: ${v}; d: e }`);
  all('add', [
    ['a{b:c}', '/x{y:z} w', {}, 'edit-read-back'], ['a{b:c}', '/x{', {}, 'edit-unrepresentable'], ['a{b:c}', '/a  b', {}, 'edit-read-back'], ['a{b:c}', '/', {}, 'edit-unrepresentable'], ['a{b:c}', '/a/', {}, 'edit-unrepresentable'],
    ['a{b:c}', '/a/x:y', 'z', 'edit-read-back'], ['a{b:c}', '/a/x;y', 'z', 'edit-read-back'], ['a{b:c}', '/a/x', '', 'edit-unrepresentable'], ['a{b:c}', '/a/--x', '', 'a{b:c;--x:}'],
    ['a{b:c}', '/d', 'e', 'edit-unrepresentable'], ['a{b:c}', '/d', { e: 1 }, 'edit-unrepresentable'], ['a{b:c}', '/x', null, 'edit-read-back'], ['a{b:c}', '/a/b/x', 'y', 'edit-parent-scalar'], ['a{b:c}', '/d/x', 'y', 'edit-target-absent']
  ]);
  all('write', [['a{b:c}', '/a', { '': {} }, 'edit-unrepresentable'], ['a{b:c}', '/a', 'x', 'edit-unrepresentable'], ['a{b:c}', '/a/b', {}, 'edit-unrepresentable'], ['a{b:c}', '', '\ud800', 'edit-unrepresentable'], ['a{b:c}', '', {}, 'edit-unrepresentable'], ['a{b:c}', '', '\uFEFFa{}', 'edit-read-back']]);
  all('remove', [['a{b:c}', '', 'edit-unrepresentable'], ['a{b:c}', '/a/x', 'edit-target-absent'], ['a{b:c}', 'a', 'path-malformed']]);
});

test('a sheet that does not read opens as its text alone; one that is not UTF-8 does not open', () => {
  for (const text of ['a { b: c', 'a { b: "c }', 'a { b c }', '} a { b: c }', '/* a', `${'a{'.repeat(600)}${'}'.repeat(600)}`, `${'a{'.repeat(20000)}${'}'.repeat(20000)}`]) {
    all('write', [[text, '/a/b', 'x', 'sheet-malformed'], [text, '', 'a{}', 'a{}']]);
    all('add', [[text, '/d', {}, 'sheet-malformed']]);
    all('remove', [[text, '/a', 'sheet-malformed']]);
    assert.equal(open(text).locate('').end, text.length);
  }
  assert.match(open('a {}\nb { c d }').locate('/a').reason, /Unknown word.*line 2/);
  assert.equal(cssWriter().open(new Uint8Array([0x61, 0xff])).code, 'open-unreadable');
});

test('a wrong type throws', () => {
  const d = open('a{b:c}');
  for (const v of [undefined, { b: 'c' }, [, 1], new Map([[1, 'a']])]) for (const verb of ['write', 'add']) assert.throws(() => d[verb]('/a', v), TypeError);
  for (const verb of ['write', 'add', 'locate', 'remove']) assert.throws(() => d[verb](1, 'x'), TypeError);
});

test('amend changes a copy of the Map that is staged', () => {
  const d = open('a{b:c;d{e:f}}'), staged = { path: '/a', value: map({ b: 'c', d: { e: 'f' } }) };
  const amended = (op, path, v) => { const r = d.amend(staged, { op, path, value: value(v) }); return r.ok ? r.value : r.inside; };
  assert.deepEqual(amended('set', '/a/d/e', 'g'), map({ b: 'c', d: { e: 'g' } }));
  assert.deepEqual(amended('add', '/a/x', 'y'), map({ b: 'c', d: { e: 'f' }, x: 'y' }));
  assert.deepEqual(amended('remove', '/a/b'), map({ d: { e: 'f' } }));
  assert.deepEqual(staged.value, map({ b: 'c', d: { e: 'f' } }));
  for (const [op, path, v] of [['set', '/a/x', 'y'], ['add', '/a/b', 'y'], ['remove', '/a/x'], ['set', '/a/b/x', 'y'], ['set', '/a/b', '('], ['set', '/a/b', {}]]) assert.equal(amended(op, path, v), true, `${op} ${path}`);
  for (const path of ['/a', '/b/a', '', 'x']) assert.equal(amended('set', path, 'y'), false, path);
  assert.equal(d.amend({ path: '', value: 'a{}' }, { op: 'remove', path: '/a' }).ok, false);
});

test('the writer claims .css, or what it is told to', () => {
  assert.deepEqual(['a.css', 'A.CSS', 'a.scss', 'css'].map((f) => cssWriter().claims(f)), [true, true, false, false]);
  assert.equal(cssWriter({ claims: (f) => f === 'x' }).claims('x'), true);
});

test('an @import goes before every @namespace and rule, and a @namespace before every rule', () => {
  const NS = '@namespace svg url(s);', add = (step, text) => after(text, 'add', `/${step}`, null);
  assert.equal(add('@import "n"', `${NS}\nsvg|a { b: c }`), `@import "n";\n\n${NS}\nsvg|a { b: c }`);
  assert.equal(add('@import "n"', `/* n */\n${NS}\n`), `@import "n";\n\n/* n */\n${NS}\n`);
  assert.equal(add('@IMPORT "n"', `@charset "utf-8";\n@Import "m"; /* m */\n${NS}\n`), `@charset "utf-8";\n@Import "m"; /* m */\n@IMPORT "n";\n${NS}\n`);
  assert.equal(add('@import "n"', '@layer a, b;\n\ni { b: c }\n@layer c;\n'), '@layer a, b;\n@import "n";\n\ni { b: c }\n@layer c;\n');
  assert.equal(add('@import "n"', '@layer a { i { b: c } }\n@layer c;\n'), '@import "n";\n\n@layer a { i { b: c } }\n@layer c;\n');
  assert.equal(add('@namespace svg url(s)', '@import "m";\ni { b: c }\n@layer c;\n'), `@import "m";\n${NS}\ni { b: c }\n@layer c;\n`);
  assert.equal(add('@namespace svg url(s)', 'i { b: c }\n'), `${NS}\n\ni { b: c }\n`);
  // Two put at one place come out in the one order that counts, or overlap.
  const IMPORT = ['add', '/@import "n"', null], SPACE = ['add', '/@namespace svg url(s)', null], RULE = ['add', '/b', { top: '0' }];
  const rank = (s) => (s.startsWith('@import') ? 0 : s.startsWith('@namespace') ? 1 : 2);
  for (const text of ['i { b: c }\n', '\n\ni { b: c }\n', '\u{1F600} { b: c }', '/* c */ i { b: c }', '@import "m";\n', '@import "m";\ni { b: c }\n', '@import "m"', `${NS.replace('svg', 'm')}\n`, `@import "m";\n${NS.replace('svg', 'm')}\ni { b: c }\n`, '/* c */\n']) {
    for (const [a, b] of [[IMPORT, SPACE], [SPACE, RULE], [IMPORT, RULE]]) for (const pair of [[a, b], [b, a]]) {
      const out = both(text, ...pair);
      if (out === 'overlap') continue;
      const ranks = sheet(out).nodes.map((n) => rank(n.step));
      assert.equal(ranks.length, sheet(text).nodes.length + 2, out);
      assert.deepEqual(ranks, ranks.toSorted(), out);
    }
  }
  assert.notEqual(both('i { b: c }\n', IMPORT, SPACE), 'overlap');
});
