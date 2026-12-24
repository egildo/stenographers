// The STEP writer over a file IfcOpenShell wrote and one written by hand: what each edit changes, in exact bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stepWriter, instances, real, string } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const decoder = new TextDecoder();
const bytesOf = (file) => fs.readFileSync(`${dir}/${file}`);
const textOf = (file) => decoder.decode(bytesOf(file));

const encoder = new TextEncoder();
const ref = (n) => new Map([['#', n]]);

/** The file whole from the base and every splice, as Provenance commits it: in order of start, two at one spot in the order they were staged. */
const commit = (bytes, splices) => {
  const parts = [];
  let at = 0;
  for (const s of [...splices].sort((a, b) => a.start - b.start)) { parts.push(bytes.subarray(at, s.start), s.bytes); at = s.end; }
  parts.push(bytes.subarray(at));
  return Buffer.concat(parts);
};
/** The text after the edits, all worked out on the same base, or the first refusal. An edit is [path, value] for a write, ['add', path, value] or ['remove', path]. */
function edited(bytes, ...edits) {
  const doc = stepWriter().open(bytes).document, splices = [];
  for (const e of edits) {
    const r = e[0] === 'add' ? doc.add(e[1], e[2]) : e[0] === 'remove' ? doc.remove(e[1]) : doc.write(e[0], e[1]);
    if (!r.ok) return r;
    splices.push(r.edit);
  }
  return decoder.decode(commit(bytes, splices));
}
const after = (file, ...edits) => edited(bytesOf(file), ...edits);
const code = (file, p, v) => after(file, [p, v]).code;
const addCode = (file, p, v) => after(file, ['add', p, v]).code;
const removeCode = (file, p) => after(file, ['remove', p]).code;
const ofText = (text, ...edits) => edited(encoder.encode(text), ...edits);

test('two values of one instance, as IfcOpenShell wrote the same edit', () => {
  assert.equal(
    after('native.ifc', ['/#19/2/IFCREAL', 2160.1], ['/#19/1', 'più alto, l\'architrave']),
    textOf('native.ifc').replace("#19=IFCPROPERTYSINGLEVALUE('Head',$,IFCREAL(2100.),$);", "#19=IFCPROPERTYSINGLEVALUE('Head','pi\\X2\\00F9\\X0\\ alto, l''architrave',IFCREAL(2160.0999999999999),$);"));
});

test('reals as IfcOpenShell 0.8.5 spells them', () => {
  const table = [
    [0, '0.'], [-0, '-0.'], [1, '1.'], [2150, '2150.'], [-2150.5, '-2150.5'],
    [0.1, '0.10000000000000001'], [0.3, '0.29999999999999999'], [4.35, '4.3499999999999996'],
    [0.1 + 0.2, '0.30000000000000004'], [1 / 3, '0.33333333333333331'],
    [0.5, '0.5'], [123456.789, '123456.789'], [0.0001, '0.0001'], [0.000123, '0.00012300000000000001'],
    [1e-5, '1.0000000000000001E-05'], [1.5e-5, '1.5E-05'], [1e-7, '9.9999999999999995E-08'], [1e-10, '1.E-10'],
    [1e15, '1000000000000000.'], [1e16, '10000000000000000.'], [9999999999999998, '9999999999999998.'],
    [1e17, '1.E+17'], [1.5e17, '1.5E+17'], [1e22, '1.E+22'], [1e100, '1.E+100'],
    [999999999999999.9, '999999999999999.88'],
    [5e-324, '4.9406564584124654E-324'], [1.7976931348623157e308, '1.7976931348623157E+308'],
    [1125899906842624.25, '1125899906842624.2'], [1125899906842624.75, '1125899906842624.8'], // ties: C rounds to the even digit, JavaScript up
    [-562949953421312.125, '-562949953421312.12'], [2 ** -25, '2.9802322387695312E-08'], [3 * 2 ** -25, '8.9406967163085938E-08'],
    [0.017453292519943295, '0.017453292519943295'],
  ];
  for (const [x, written] of table) assert.equal(real(x), written);
  assert.equal(real(Infinity), undefined);
  assert.equal(real(NaN), undefined);
});

test('strings as IfcOpenShell 0.8.5 spells them', () => {
  const table = [
    ["it's", "'it''s'"], ['a\\b', "'a\\\\b'"], ['', "''"],
    ['caffè', "'caff\\X2\\00E8\\X0\\'"], ['àèìòù', "'\\X2\\00E000E800EC00F200F9\\X0\\'"],
    ['x€y€z', "'x\\X2\\20AC\\X0\\y\\X2\\20AC\\X0\\z'"],
    ['😀', "'\\X4\\0001F600\\X0\\'"], ['é😀é', "'\\X4\\000000E90001F600000000E9\\X0\\'"],
    ['\n', "'\\X2\\000A\\X0\\'"], ['\t', "'\\X2\\0009\\X0\\'"], ['\x7f', "'\\X2\\007F\\X0\\'"],
    ['\\X2\\', "'\\\\X2\\\\'"],
  ];
  for (const [s, written] of table) {
    assert.equal(string(s), written);
    assert.equal(after('native.ifc', ['/#14/2', s]), textOf('native.ifc').replace("'Muro dell''ingresso'", written)); // and each reads back, or the write would be refused
  }
});

test('the old token decides where the value\'s own type cannot', () => {
  const text = textOf('native.ifc');
  assert.equal(after('native.ifc', ['/#18/8', 2150n]), text.replace(',2100.,800.,', ',2150.,800.,')); // a bigint over a real is a real
  assert.equal(after('native.ifc', ['/#22/2/IFCINTEGER', 2]), text.replace('IFCINTEGER(1)', 'IFCINTEGER(2)')); // a whole number over an integer is an integer
  assert.equal(code('native.ifc', '/#22/2/IFCINTEGER', 1.5), 'edit-unrepresentable');
  assert.equal(after('native.ifc', ['/#18/10', 'DOUBLE_DOOR']), text.replace('.DOOR.,', '.DOUBLE_DOOR.,')); // a string over an enumeration is one
  assert.equal(code('native.ifc', '/#18/10', 'a door'), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#18/10', 'T'), 'edit-read-back'); // .T. reads as true, not as the name T
  assert.equal(after('native.ifc', ['/#18/3', 'DOOR']), text.replace("'Porta',$,$,", "'Porta','DOOR',$,")); // and no enumeration where there was none
  assert.equal(after('native.ifc', ['/#18/3', 12]), text.replace("'Porta',$,$,", "'Porta',12.,$,"));
  assert.equal(after('native.ifc', ['/#18/3', 12n]), text.replace("'Porta',$,$,", "'Porta',12,$,"));
  assert.equal(code('native.ifc', '/#18/8', Infinity), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#18/8', 2n ** 80n + 1n), 'edit-read-back'); // no double holds it
});

test('a typed value is a Map of one entry, with its own step', () => {
  const text = textOf('native.ifc');
  assert.equal(after('native.ifc', ['/#19/2/IFCREAL', 2160]), text.replace('IFCREAL(2100.)', 'IFCREAL(2160.)'));
  assert.equal(after('native.ifc', ['/#19/2', new Map([['IFCLENGTHMEASURE', 2160]])]), text.replace('IFCREAL(2100.)', 'IFCLENGTHMEASURE(2160.)'));
  assert.equal(after('native.ifc', ['/#26/2', new Map([['IFCBOOLEAN', true]])]), text.replace("'Empty',$,$,$", "'Empty',$,IFCBOOLEAN(.T.),$"));
  assert.equal(after('native.ifc', ['/#26/2', new Map([['IFCINTEGER', -12n]])]), text.replace("'Empty',$,$,$", "'Empty',$,IFCINTEGER(-12),$"));
  assert.equal(after('native.ifc', ['/#27/2/1/IFCLABEL', 'DEMOLISH']), text.replace("IFCLABEL('NEW')", "IFCLABEL('DEMOLISH')"));
  assert.equal(code('native.ifc', '/#26/2', new Map([['IFCREAL', 1], ['IFCLABEL', 'x']])), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#26/2', new Map([['a label', 'x']])), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#19/2/IFCLABEL', 'x'), 'edit-target-absent'); // the step is the type's keyword
});

test('a list is written whole or a member at a time; a member that keeps its value keeps its bytes', () => {
  assert.equal(after('native.ifc', ['/#15/0/1', 0.25]), textOf('native.ifc').replace('(1250.,0.10000000000000001,0.)', '(1250.,0.25,0.)'));
  assert.equal(after('native.ifc', ['/#15/0', [1250, 0.25]]), textOf('native.ifc').replace('(1250.,0.10000000000000001,0.)', '(1250.,0.25)'));
  assert.equal(after('awkward.ifc', ['/#1/0', [1, 0.1, 3]]), textOf('awkward.ifc').replace('( 1.0 , 0.1 , -2.5E0 )', '(1.0,0.1,3.)'));
  assert.equal(after('awkward.ifc', ['/#8/2', ['a', 'b']]), textOf('awkward.ifc').replace("'None',$,()", "'None',$,('a','b')"));
});

test('a file from another author keeps every byte but the value written', () => {
  const text = textOf('awkward.ifc');
  assert.equal(after('awkward.ifc', ['/#1/0/0', 1], ['/#1/0/1', 0.1]), text); // 1.0 and 0.1 are another tool's spellings, and stay
  assert.equal(after('awkward.ifc', ['/#1/0/0', 2]), text.replace('( 1.0 ,', '( 2. ,'));
  assert.equal(after('awkward.ifc', ['/#4/2', 'Muro']), text.replace("'Muro; con ) dentro' /* its name */", "'Muro' /* its name */"));
  assert.equal(after('awkward.ifc', ['/#7/2/IFCLABEL', 'y']), text.replace("IFCLABEL ( 'x' )", "IFCLABEL ( 'y' )"));
  assert.equal(after('awkward.ifc', ['/#3/0/0', 0.5]), text.replace('#3=IFCDIRECTION((1.,', '#3=IFCDIRECTION((0.5,'));
  assert.equal(after('awkward.ifc', ['/#10/2/IFCINTEGER', 3n]), text); // +3 holds 3
});

test('what was read goes back as the bytes it was, whatever they were', () => {
  // Literal UTF-8, bytes that are no UTF-8, and the whole of 0x80 to 0xFF; in a string, in a list's member and in a comment inside it.
  const high = Uint8Array.from({ length: 128 }, (_, i) => 128 + i);
  for (const mark of [encoder.encode('caffè “è” 😀'), Uint8Array.of(0x63, 0x61, 0x66, 0xe9), high]) {
    const doc = (last) => Buffer.concat([`DATA;#1=A('`, mark, `',(('`, mark, `'/*`, mark, `*/),'${last}'));ENDSEC;`].map((x) => Buffer.from(x)));
    const bytes = doc('b'), { document } = stepWriter().open(bytes), [text, list] = instances(bytes)[0].attributes;
    const put = (path, value) => { const r = document.write(path, value); assert.ok(r.ok, r.reason); return commit(bytes, [r.edit]); };
    assert.deepEqual(put('/#1/0', text.value), bytes);
    assert.deepEqual(put('/#1/1', list.value), bytes);
    assert.deepEqual(put('/#1/1', [list.value[0], 'c']), doc('c')); // the member kept keeps its bytes, its comment's too
  }
});

test('the reading: instances with their spans, kinds and values', () => {
  const all = instances(bytesOf('awkward.ifc'));
  assert.deepEqual(all.map((i) => i.number), [1, 2, 3, 4, 5, 6, 7, 8, 10, 11]);
  const wall = all[3];
  assert.equal(wall.keyword, 'IFCWALL');
  assert.deepEqual(wall.attributes.map((a) => a.kind), ['string', 'unset', 'string', 'string', 'unset', 'reference', 'unset', 'string', 'enumeration']);
  assert.deepEqual(wall.attributes.map((a) => a.value), ['0dvG5wTAbTIfnsSIIejNpf', null, 'Muro; con ) dentro', 'caffè e tè', null, ref(1), null, 'W-01', 'SOLIDWALL']);
  assert.equal(wall.attributes[5].kind, 'reference');
  assert.equal(wall.attributes[5].source, '#1'); // the source as written, the value a Map
  assert.equal(all[4].keyword, undefined); // a complex instance: a span, and nothing to enter
  assert.equal(all[4].attributes, undefined);
  assert.deepEqual(all[5].attributes.map((a) => a.value), [2n, 2n, 3n, true, false, 'RGB', null, null, undefined]); // a list of binaries has no value
  assert.deepEqual(all[0].attributes[0].value, [1, 0.1, -2.5]);
  assert.equal(all[0].attributes, all[0].attributes); // read when first asked for, and kept
  assert.deepEqual(all[9].attributes[2].value, [new Map([['IFCLABEL', 'più']]), new Map([['IFCLABEL', 'tè']])]); // UTF-8 as it is, which other tools write
  const text = new TextDecoder('latin1').decode(bytesOf('awkward.ifc')); // a character a byte
  for (const i of all) { assert.equal(text[i.from], '#'); assert.equal(text[i.to - 1], ';'); }
  const native = instances(bytesOf('native.ifc'));
  assert.equal(native.length, 30);
  assert.deepEqual(native[26].attributes[2].value, [new Map([['IFCLABEL', 'EXISTING']]), new Map([['IFCLABEL', 'NEW']])]);
  assert.equal(native[13].attributes[3].value, 'Il muro più lungo: 4,35 m');
});

test('what is located and not written, and what is refused', () => {
  const bytes = bytesOf('awkward.ifc'), doc = stepWriter().open(bytes).document, text = textOf('awkward.ifc');
  const span = (p) => { const r = doc.locate(p); return r.ok ? text.slice(r.start, r.end) : r.code; };
  assert.equal(span(''), text);
  assert.equal(span('/#3'), '#3=IFCDIRECTION((1.,0.,0.));');
  assert.equal(span('/#1'), '#1 = IFCCARTESIANPOINT ( ( 1.0 , 0.1 , -2.5E0 ) ) ;');
  assert.equal(span('/#5'), '#5=(IFCLENGTHMEASURE(1.)IFCPOSITIVELENGTHMEASURE(1.));');
  assert.equal(span('/#7/2'), "IFCLABEL ( 'x' )");
  assert.equal(span('/#5/0'), 'instance-complex');
  assert.equal(span('/#9'), 'edit-target-absent');
  assert.equal(span('/#03'), 'edit-target-absent');
  assert.equal(span('/#3/0/3'), 'edit-target-absent'); // past the end
  assert.equal(span('/#3/0/0/0'), 'edit-target-absent'); // below a scalar
  assert.equal(span('/#4/5/0'), 'edit-target-absent'); // a reference is a leaf
  assert.equal(code('awkward.ifc', '', null), 'edit-unrepresentable');
  assert.equal(code('awkward.ifc', '/#3', null), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#6/0', null), 'edit-unrepresentable'); // derived
  assert.equal(after('awkward.ifc', ['/#6/8', null]), text.replace('("0FF0","1A")', '$')); // a binary is not written, and may be written over
});

test('what open refuses', () => {
  const open = (text) => stepWriter().open(new TextEncoder().encode(text));
  assert.equal(open('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n').code, 'open-unreadable'); // no DATA; section
  assert.equal(open("DATA;\n#1=A('open);\nENDSEC;\n").code, 'open-unreadable');
  assert.equal(open('DATA;\n#1=A(1); /* open\nENDSEC;\n').code, 'open-unreadable');
  assert.equal(open('DATA;\n#1=A(1);\n#1=B(2);\nENDSEC;\n').code, 'open-unreadable');
  assert.equal(open('DATA;\n#1=A(1);\nENDSEC;\nDATA;\n#2=B(2);\nENDSEC;\n').code, 'open-unreadable');
  assert.equal(open('DATA;\n#1=A(1);\n').code, 'open-unreadable'); // cut short
  assert.equal(open('DATA;\nENDSEC;\n').ok, true);
  // Nested past any use, by lists or by typed values, it is refused, and never a stack overflow, here or at a later call.
  for (const [a, z] of [['(', ')'], ['X(', ')']]) for (const n of [500, 5000, 100000]) {
    const text = `DATA;\n#1=A(${a.repeat(n)}1${z.repeat(n)});\nENDSEC;\n`;
    assert.match(open(text).reason, /^a value nested over 500 deep, at byte \d+$/);
    assert.throws(() => instances(encoder.encode(text)), SyntaxError);
  }
  const lists = (n) => '('.repeat(n) + '1.' + ')'.repeat(n), nested = (n) => (n ? [nested(n - 1)] : 1), deep = `DATA;\n#1=A(${lists(499)},$);\nENDSEC;\n`;
  assert.equal(ofText(deep, ['/#1/0', nested(499)]), deep);
  assert.equal(ofText(deep, ['/#1/1', nested(499)]), deep.replace('$', lists(499)));
  assert.equal(ofText(deep, ['/#1/1', nested(500)]).code, 'edit-read-back');
  assert.equal(ofText(deep, [`/#1/0${'/0'.repeat(499)}`, [1]]).code, 'edit-read-back'); // counted from where it would stand
  assert.ok(stepWriter().claims('model/merello82.IFC') && stepWriter().claims('a.stp') && stepWriter().claims('a.step') && stepWriter().claims('a.p21') && !stepWriter().claims('a.ifcx'));
});

test('a reference is a Map of one entry, # to its number, read and written as any value', () => {
  const text = textOf('awkward.ifc'), native = textOf('native.ifc');
  assert.equal(after('awkward.ifc', ['/#4/5', ref(1)]), text); // its own value is no change
  assert.equal(after('awkward.ifc', ['/#4/5', ref(2)]), text.replace(',$,#1,$,', ',$,#2,$,'));
  assert.equal(after('awkward.ifc', ['/#4/5', ref(2n)]), text.replace(',$,#1,$,', ',$,#2,$,')); // a bigint is taken
  assert.equal(after('awkward.ifc', ['/#4/5', null]), text.replace(',$,#1,$,', ',$,$,$,'));
  assert.equal(after('awkward.ifc', ['/#4/5', '#2']), text.replace(',$,#1,$,', ",$,'#2',$,")); // a string is a string
  assert.equal(after('native.ifc', ['/#16/1', ref(2)]), native.replace('#16=IFCAXIS2PLACEMENT3D(#15,$,$);', '#16=IFCAXIS2PLACEMENT3D(#15,#2,$);')); // over $
  assert.equal(after('native.ifc', ['/#14/7', ref(5)]), native.replace("'W-01'", '#5')); // over a string
  assert.equal(after('native.ifc', ['/#26/2', new Map([['IFCX', ref(3)]])]), native.replace("'Empty',$,$,$", "'Empty',$,IFCX(#3),$"));
  // A list that holds references is written whole, and a member that keeps its value keeps its bytes.
  assert.equal(after('native.ifc', ['/#28/4', [19, 20, 21, 22, 23, 24, 25, 26, 27, 18].map(ref)]), native.replace('(#19,#20,#21,#22,#23,#24,#25,#26,#27)', '(#19,#20,#21,#22,#23,#24,#25,#26,#27,#18)'));
  assert.equal(after('native.ifc', ['/#28/4', []]), native.replace('(#19,#20,#21,#22,#23,#24,#25,#26,#27)', '()'));
  assert.equal(ofText('DATA;\n#1=A((#02 , #3));\nENDSEC;\n', ['/#1/0', [ref(2), ref(3), ref(2)]]), 'DATA;\n#1=A((#02,#3,#2));\nENDSEC;\n');
  // The member does not look for the instance named: it may be added by an edit staged beside this one.
  assert.equal(after('awkward.ifc', ['/#4/5', ref(99)]), text.replace(',$,#1,$,', ',$,#99,$,'));
  for (const n of [0, -1, 1.5, NaN, Infinity, '13', 0n, -2n, [1], null]) assert.equal(code('awkward.ifc', '/#4/5', ref(n)), 'edit-unrepresentable', String(n));
  assert.equal(code('awkward.ifc', '/#4/5', new Map([['#', 1], ['IFCLABEL', 'x']])), 'edit-unrepresentable');
  assert.equal(code('native.ifc', '/#6/0', ref(1)), 'edit-unrepresentable'); // a derived attribute, still
});

test('an instance is added where IfcOpenShell writes its number', () => {
  const native = textOf('native.ifc'), awkward = textOf('awkward.ifc');
  const point = new Map([['IFCCARTESIANPOINT', [[1, 2]]]]);
  // None higher: last, before ENDSEC, with the file's line ending.
  assert.equal(after('native.ifc', ['add', '/#31', point]), native.replace('\nENDSEC;\nEND-ISO', '\n#31=IFCCARTESIANPOINT((1.,2.));\nENDSEC;\nEND-ISO'));
  assert.equal(after('native.ifc', ['add', '/#500', point]), native.replace('\nENDSEC;\nEND-ISO', '\n#500=IFCCARTESIANPOINT((1.,2.));\nENDSEC;\nEND-ISO'));
  // A gap: before the first instance numbered higher; this file ends its lines in CRLF.
  assert.equal(after('awkward.ifc', ['add', '/#9', new Map([['IFCPROPERTYSINGLEVALUE', ['Nine', null, new Map([['IFCINTEGER', 9n]]), null]]])]),
    awkward.replace('#10=', "#9=IFCPROPERTYSINGLEVALUE('Nine',$,IFCINTEGER(9),$);\r\n#10="));
  // Every kind of attribute, by the rules a value has where no old token decides.
  assert.equal(after('native.ifc', ['add', '/#31', new Map([['IFCX', [1, 2n, 'più', 'NOTDEFINED', null, true, false, [], new Map([['IFCLABEL', 'a']]), ref(1), [ref(1), ref(2n)]]]])]),
    native.replace('\nENDSEC;\nEND-ISO', "\n#31=IFCX(1.,2,'pi\\X2\\00F9\\X0\\','NOTDEFINED',$,.T.,.F.,(),IFCLABEL('a'),#1,(#1,#2));\nENDSEC;\nEND-ISO"));
  assert.equal(after('native.ifc', ['add', '/#31', new Map([['IFCX', []]])]), native.replace('\nENDSEC;\nEND-ISO', '\n#31=IFCX();\nENDSEC;\nEND-ISO'));
  // Instances not in number order: the same rule by reading order.
  assert.equal(ofText('DATA;\n#3=A();\n#1=A();\nENDSEC;\n', ['add', '/#2', new Map([['B', []]])]), 'DATA;\n#2=B();\n#3=A();\n#1=A();\nENDSEC;\n');
  assert.equal(ofText('DATA;\n#3=A();\n#1=A();\nENDSEC;\n', ['add', '/#4', new Map([['B', []]])]), 'DATA;\n#3=A();\n#1=A();\n#4=B();\nENDSEC;\n');
  // No instance yet.
  assert.equal(ofText('DATA;\nENDSEC;\n', ['add', '/#1', new Map([['B', []]])]), 'DATA;\n#1=B();\nENDSEC;\n');
  // Each reads back with the member's own reader.
  const added = instances(encoder.encode(after('native.ifc', ['add', '/#31', point])));
  assert.deepEqual(added.at(-1).attributes[0].value, [1, 2]);
});

test('two instances added at one spot are two splices at one offset, in the file in the order they are applied', () => {
  const doc = stepWriter().open(bytesOf('native.ifc')).document;
  const a = doc.add('/#31', new Map([['A', []]])).edit, b = doc.add('/#32', new Map([['B', []]])).edit;
  assert.deepEqual([a.start, a.end, b.start, b.end], [a.start, a.start, a.start, a.start]);
  assert.match(decoder.decode(commit(bytesOf('native.ifc'), [a, b])), /#31=A\(\);\n#32=B\(\);\nENDSEC;/); // staged in number order
  assert.match(decoder.decode(commit(bytesOf('native.ifc'), [b, a])), /#32=B\(\);\n#31=A\(\);\nENDSEC;/); // not: IfcOpenShell would sort them
});

test('an instance is removed from # to ; with its line ending', () => {
  const native = textOf('native.ifc'), awkward = textOf('awkward.ifc');
  assert.equal(after('native.ifc', ['remove', '/#26']), native.replace("#26=IFCPROPERTYSINGLEVALUE('Empty',$,$,$);\n", ''));
  assert.equal(after('native.ifc', ['remove', '/#30']), native.replace(/#30=.*\n/, ''));
  assert.equal(after('awkward.ifc', ['remove', '/#10']), awkward.replace("#10=IFCPROPERTYSINGLEVALUE('Count',$,IFCINTEGER(+3),$);\r\n", ''));
  assert.equal(after('awkward.ifc', ['remove', '/#4']), awkward.replace("#4=IFCWALL('0dvG5wTAbTIfnsSIIejNpf',$,\r\n  'Muro; con ) dentro' /* its name */,\r\n  'caff\\X\\E8 e t\\S\\h',$,#1,$,'W-01',.SOLIDWALL.);\r\n", '')); // over three lines, a ; inside a string
  assert.equal(after('awkward.ifc', ['remove', '/#5']), awkward.replace('#5=(IFCLENGTHMEASURE(1.)IFCPOSITIVELENGTHMEASURE(1.));\r\n', '')); // a complex instance, whole
  assert.equal(after('awkward.ifc', ['remove', '/#3']), awkward.replace(' #3=IFCDIRECTION((1.,0.,0.));', ' ')); // not on a line of its own: the line stays
  assert.equal(ofText('DATA;/*a*/#1=A();/*b*/#2=B();ENDSEC;', ['remove', '/#1'], ['remove', '/#2']), 'DATA;/*a*//*b*/ENDSEC;'); // nothing left to part what stays
  // The member does not look for who names it: the reference may be removed by an edit staged beside this one.
  assert.equal(after('native.ifc', ['remove', '/#1']), native.replace('#1=IFCCARTESIANPOINT((0.,0.,0.));\n', ''));
  // A remove and an add beside it do not meet: the removed line ends where the next instance starts.
  assert.equal(after('native.ifc', ['remove', '/#30'], ['add', '/#31', new Map([['A', []]])]), native.replace(/#30=.*\n/, '#31=A();\n'));
});

test('what add and remove refuse', () => {
  const instance = new Map([['IFCX', []]]);
  assert.equal(addCode('awkward.ifc', '', instance), 'edit-target-exists'); // the file
  assert.equal(addCode('awkward.ifc', '/#1', instance), 'edit-target-exists');
  assert.equal(addCode('awkward.ifc', '/#3/0/0', 1), 'edit-target-exists');
  assert.equal(addCode('awkward.ifc', '/#9/7/1', 1), 'edit-target-absent');
  assert.equal(addCode('awkward.ifc', '/#4/0/0', 1), 'edit-parent-scalar'); // below a string
  assert.equal(addCode('awkward.ifc', '/#4/5/0', 1), 'edit-parent-scalar'); // below a reference
  assert.equal(addCode('awkward.ifc', '/#3/0/3', 1), 'edit-unrepresentable'); // a list's member: the list is written whole
  assert.equal(addCode('awkward.ifc', '/#3/1', 1), 'edit-unrepresentable'); // an attribute
  assert.equal(addCode('awkward.ifc', '/#7/2/IFCREAL', 1), 'edit-unrepresentable'); // a typed value holds one value
  assert.equal(addCode('awkward.ifc', '/#5/0', 1), 'instance-complex');
  for (const p of ['/x', '/#0', '/#09', '/#-1', '/#1.5', 'no-slash', '/~2']) assert.equal(addCode('awkward.ifc', p, instance), 'path-malformed', p);
  for (const v of ['IFCX', [], new Map([['IFCX', 1]]), new Map([['ifcx', []]]), new Map([['#', []]]), new Map([['IFCX', []], ['IFCY', []]])]) assert.equal(addCode('awkward.ifc', '/#9', v), 'edit-unrepresentable');
  assert.equal(addCode('awkward.ifc', '/#9', new Map([['IFCX', [Infinity]]])), 'edit-unrepresentable');
  assert.equal(addCode('awkward.ifc', '/#9', new Map([['IFCX', [ref(0)]]])), 'edit-unrepresentable');
  assert.equal(addCode('awkward.ifc', '/#9007199254740993', instance), 'edit-read-back'); // no double holds it: it would read as another number
  assert.equal(removeCode('awkward.ifc', '/#9'), 'edit-target-absent');
  assert.equal(removeCode('awkward.ifc', ''), 'edit-unrepresentable');
  assert.equal(removeCode('awkward.ifc', '/#3/0'), 'edit-unrepresentable'); // a list is written whole, an attribute written $
  assert.equal(removeCode('awkward.ifc', '/#3/0/0'), 'edit-unrepresentable');
  assert.equal(removeCode('awkward.ifc', '/#5/0'), 'instance-complex');
  assert.equal(removeCode('awkward.ifc', 'no-slash'), 'path-malformed');
  const doc = stepWriter().open(bytesOf('awkward.ifc')).document;
  assert.throws(() => doc.add('/#9', { IFCX: [] }), TypeError);
  assert.throws(() => doc.add('/#9', new Map([['IFCX', [, 1]]])), TypeError); // a hole is no value
  assert.throws(() => doc.write('/#3/0', [1, , 0]), TypeError); // nor is it the value that stands there
  assert.throws(() => doc.add(9, instance), TypeError);
  assert.throws(() => doc.remove(9), TypeError);
});

// A made-up grid of two lines, as IfcOpenShell writes one: a line is two points, a polyline over them, an axis over the polyline, and the axis's number in one of the grid's lists.
const grid = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-12-01T09:00:00',(''),(''),'IfcOpenShell 0.8.5-1c5b825','IfcOpenShell 0.8.5-1c5b825','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCCARTESIANPOINT((0.,0.));
#2=IFCCARTESIANPOINT((0.,10000.));
#3=IFCPOLYLINE((#1,#2));
#4=IFCGRIDAXIS('1',#3,.T.);
#5=IFCCARTESIANPOINT((-1000.,0.));
#6=IFCCARTESIANPOINT((9000.,0.));
#7=IFCPOLYLINE((#5,#6));
#8=IFCGRIDAXIS('A',#7,.T.);
#9=IFCCARTESIANPOINT((0.,0.,0.));
#10=IFCAXIS2PLACEMENT3D(#9,$,$);
#11=IFCLOCALPLACEMENT($,#10);
#12=IFCGRID('1Rw2Hk3aP8Bvf5fJ_Ag0aB',$,'Griglia',$,$,#11,$,(#4),(#8),$,$);
ENDSEC;
END-ISO-10303-21;
`;

test('a line added to a grid and removed again: five splices on one base each way', () => {
  const line = `#13=IFCCARTESIANPOINT((5000.,0.));
#14=IFCCARTESIANPOINT((5000.,10000.));
#15=IFCPOLYLINE((#13,#14));
#16=IFCGRIDAXIS('2',#15,.T.);
`;
  const withLine = grid.replace('(#4),(#8)', '(#4,#16),(#8)').replace('\nENDSEC;\nEND-ISO', `\n${line}ENDSEC;\nEND-ISO`);
  // Staged in number order, each worked out on the base: the grid's list is written whole with one more reference.
  const added = ofText(grid,
    ['add', '/#13', new Map([['IFCCARTESIANPOINT', [[5000, 0]]]])],
    ['add', '/#14', new Map([['IFCCARTESIANPOINT', [[5000, 10000]]]])],
    ['add', '/#15', new Map([['IFCPOLYLINE', [[ref(13), ref(14)]]]])],
    ['add', '/#16', new Map([['IFCGRIDAXIS', ['2', ref(15), true]]])],
    ['/#12/7', [ref(4), ref(16)]]);
  assert.equal(added, withLine);
  const read = instances(encoder.encode(added));
  assert.deepEqual(read.map((i) => i.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(read[11].attributes[7].value, [ref(4), ref(16)]);
  assert.deepEqual(read[14].attributes[0].value, [ref(13), ref(14)]);
  assert.deepEqual(read[15].attributes.map((a) => a.value), ['2', ref(15), true]);
  // The reverse, on the file with the line: the list written whole without it, and its four instances removed.
  const removed = ofText(withLine, ['/#12/7', [ref(4)]], ['remove', '/#16'], ['remove', '/#15'], ['remove', '/#14'], ['remove', '/#13']);
  assert.equal(removed, grid);
});

test('an instance number past what a double holds exactly is refused, and never taken for its neighbour', () => {
  const open = (s) => stepWriter().open(encoder.encode(s));
  const max = Number.MAX_SAFE_INTEGER;
  for (const s of ['DATA;#9007199254740993=X(1);ENDSEC;', 'DATA;#9007199254740992=X(1);ENDSEC;', 'DATA;#1=X((#9007199254740993));ENDSEC;', `DATA;#1${'0'.repeat(400)}=X(1);ENDSEC;`]) {
    assert.equal(open(s).code, 'open-unreadable');
    assert.throws(() => instances(encoder.encode(s)), SyntaxError);
  }
  const { document } = open(`DATA;#${max}=X(#00000000000000000001);ENDSEC;`);
  assert.ok(document.locate(`/#${max}/0`).ok);
  assert.equal(document.locate('/#9007199254740992/0').code, 'edit-target-absent');
  for (const n of [9007199254740993n, 2n ** 53n, 2 ** 53]) {
    assert.equal(document.write(`/#${max}/0`, ref(n)).code, 'edit-unrepresentable');
    assert.equal(document.add('/#2', new Map([['X', [ref(n)]]])).code, 'edit-unrepresentable');
  }
  assert.ok(document.write(`/#${max}/0`, ref(BigInt(max))).ok);
  assert.ok(!document.add('/#9007199254740993', new Map([['X', [1]]])).ok);
});

test('U+FEFF first in a string is a character of it, written as itself or escaped', () => {
  const value = (s) => instances(encoder.encode(`DATA;#1=X('${s}');ENDSEC;`))[0].attributes[0].value;
  assert.equal(value('\uFEFFOak'), '\uFEFFOak');
  assert.equal(value('\\X2\\FEFF\\X0\\Oak'), '\uFEFFOak');
  const bytes = encoder.encode("DATA;#1=X('\uFEFFOak');ENDSEC;");
  assert.equal(edited(bytes, ['/#1/0', 'Oak']), "DATA;#1=X('Oak');ENDSEC;");
  assert.equal(edited(bytes, ['/#1/0', '\uFEFFOak']), "DATA;#1=X('\uFEFFOak');ENDSEC;");
});

test('an integer past what a real holds is refused', () => {
  const { document } = stepWriter().open(encoder.encode('DATA;#1=X(1.,(1.,2.),IFCREAL(1.),1);ENDSEC;'));
  for (const n of [10n ** 400n, -(10n ** 400n)]) {
    for (const [path, value] of [['/#1/0', n], ['/#1/1', [1, n]], ['/#1/2', new Map([['IFCREAL', n]])]]) {
      const r = document.write(path, value);
      assert.equal(r.code, 'edit-unrepresentable');
      assert.ok(r.reason);
    }
    assert.ok(document.write('/#1/3', n).ok);
  }
  assert.ok(document.write('/#1/0', 2n ** 1000n).ok);
});

test('a section is closed by ENDSEC and its semicolon, whole', () => {
  const open = (s) => stepWriter().open(encoder.encode(s));
  for (const end of ['ENDSEC;', 'ENDSEC /* note */ ;', '/* ENDSEC */ENDSEC\n;']) assert.ok(open(`DATA;#1=X('ENDSEC;');${end}`).ok, end);
  for (const end of ['ENDSECTION;', 'ENDSEC-;', 'ENDSEC /* note', 'ENDSEC #2=X(1);', ...Array.from('ENDSEC;', (_, i) => 'ENDSEC;'.slice(0, i))]) {
    assert.equal(open(`DATA;#1=X('ENDSEC;');${end}`).code, 'open-unreadable', end);
    assert.throws(() => instances(encoder.encode(`DATA;#1=X(1);${end}`)), SyntaxError, end);
  }
  assert.equal(edited(encoder.encode('DATA;#1=X(1);ENDSEC /* note */ ;'), ['add', '/#2', new Map([['Y', []]])]), 'DATA;#1=X(1);#2=Y();\nENDSEC /* note */ ;');
  assert.equal(open('DATA;#1=X(1);ENDSEC /* a */ ;DATA;ENDSEC;').code, 'open-unreadable');
});
