// The CSS stenographer against the contract (@stenographers/stenography): its host reads the sheet as its text, every declaration as its value and every block as a Map, and its edits write each declaration, put a declaration or a rule in each block, and write the sheet.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '@stenographers/stenography/run';
import { cssWriter, sheet } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const bytesOf = (text) => new TextEncoder().encode(text);

/** The sheet's values by path, but for what stands under a step that is there twice, and a block that holds one. */
function read(bytes) {
  const text = new TextDecoder().decode(bytes), at = new Map([['', text]]);
  const walk = (n, above) => {
    const map = new Map();
    for (const c of n.nodes) {
      if (n.nodes.some((o) => o !== c && o.step === c.step)) { map.broken = true; continue; }
      const p = `${above}/${c.step.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      const value = c.nodes ? walk(c, p) : c.value;
      if (value === undefined) map.broken = true; else { map.set(c.step, value); at.set(p, value); }
    }
    return map.broken ? undefined : map;
  };
  try { walk(sheet(text), ''); } catch { /* a sheet that does not read is its text alone */ }
  return { paths: [...at.keys()], at: (p) => at.get(p) };
}

/** The comments outside values: no path reads them. */
function rest(bytes) {
  const text = new TextDecoder().decode(bytes);
  return [...text.matchAll(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|url\([^"')]*\)|\/\*[^]*?\*\//g)].map(([t]) => t).filter((t) => t.startsWith('/*') && !t.includes('in the value'));
}

function edits(bytes) {
  const { paths, at } = read(bytes);
  return paths.filter((p) => at(p) !== null).map((p) => {
    const value = at(p);
    if (p === '') return { path: p, value: `${value}\nh6 { top: 0 }` };
    if (typeof value === 'string') return { path: p, value: /\/--[^/]*$/.test(p) ? '{ a: [b; "}"] }' : 'var(--x, url(a;b.png)) "é;" !important' };
    const holds = [...value.values()].some((v) => typeof v === 'string');
    return { path: p, value: new Map([...value, holds ? ['--new', '1'] : ['.new', new Map([['top', '0'], ['left', '1px']])]]) };
  });
}

const host = (corpus) => ({ writer: cssWriter(), features: ['add', 'remove', 'amend'], corpus, read, rest, edits, unreadable: bytesOf('h1 { content: "é" }').with(15, 0xff) });

run(host(['page.css', 'type.css', 'surfaces.css'].map((f) => fs.readFileSync(path.join(dir, f)))), 'css');

// One kind of trouble to a line. The first is the shortest with an edit, so the suite marks it, ends its lines with CRLF and cuts its last.
run(host([
  '/* why */\nh1 {\n  a: b; /* c */\n\n  /* d */\n  e: f\n}\n',
  '/* A licence,\n   whose second line is indented. */\n\nh1 {\n\tcolor: /* brand */ red /* or not */;;\n\n\t& > b, i /* sel */ ~ i { top: 0 /* in the value */ 1px }\n}\n\n/* alone */\n\n.w-1\\/2 {}\n.empty {\n}\n',
  'a{b:c}a{b:d}d{e:f;e:g;h:i;j{k:l}}/* last */',
  '\uFEFF@charset "utf-8";\r\n@import url(a;b.png);\r\n@page :first { @top-left { content: "a;}"; } }\r\na { background: url(a;b.png); color/**/: red; *zoom: 1; display: inline; *display: block }\r\n',
  ':root { --a:; --b: {a:b}; --c: ; --d: [;] ! important; color: 10px\\9 }\n@media print and (min-width: 1px) {\n  @layer x, y;\n  @supports (a: b) { q { quotes: "}" "\\"" } }\n}\n',
  '@scope (.card) to (.content) { :scope { width: 1px; width: 2px; & a[href="/*"]::after { content: "/* no */" } } };\n',
  'h1 { color: red',
].map(bytesOf)), 'css, line by line');
