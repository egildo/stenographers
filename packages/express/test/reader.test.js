// The EXPRESS reader over a schema in buildingSMART's layout and one written by hand with what other authors write:
// what `schema` reads, what the questions answer, and every refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { schema, attributes, supertypes, subtypes, isKindOf, resolve } from '../src/writer.js';

const dir = path.resolve(import.meta.dirname, '../fixtures');
const bytesOf = (file) => fs.readFileSync(`${dir}/${file}`);
const encoder = new TextEncoder(), decoder = new TextDecoder();
const native = schema(bytesOf('native.exp')), awkward = schema(bytesOf('awkward.exp'));
const of = (text) => schema(encoder.encode(text));
const refused = (text, reason) => assert.throws(() => of(text), (e) => e instanceof SyntaxError && reason.test(e.message), text);

test('the schema: its name, its declarations in order, keyed in capitals, spans from ENTITY or TYPE to the ; after END', () => {
  assert.equal(native.name, 'LIBRARY1');
  assert.deepEqual([...native.entities.keys()], ['LIBROOT', 'LIBSHELF', 'LIBBOOK', 'LIBPERSON']);
  assert.deepEqual([...native.types.values()].map((t) => [t.name, t.kind]), [['LibCount', 'defined'], ['LibPositiveCount', 'defined'], ['LibLabel', 'defined'], ['LibShelfTypeEnum', 'enumeration'], ['LibHolderSelect', 'select']]);
  assert.equal(awkward.name, 'Garden_2');
  for (const [file, s] of [['native.exp', native], ['awkward.exp', awkward]]) {
    const text = decoder.decode(bytesOf(file)), raw = (x) => text.slice(x.from, x.to);
    assert.match(raw(s), /^schema[\s\S]*end_schema;$/i);
    for (const e of s.entities.values()) {
      assert.match(raw(e), new RegExp(`^entity ${e.name}[\\s\\S]*end_entity;$`, 'i'));
      for (const a of [...e.attributes, ...e.derived, ...e.inverse]) assert.equal(raw(a), a.name);
    }
    for (const t of s.types.values()) {
      assert.match(raw(t), new RegExp(`^type ${t.name} =[\\s\\S]*end_type;$`, 'i'));
      for (const i of t.items ?? []) assert.equal(raw(i), i.name);
    }
  }
});

test('an entity: abstract, supertypes, explicit attributes with their types as data, derived, inverse, rule labels', () => {
  const thing = awkward.entities.get('THING');
  assert.equal(thing.abstract, true);
  assert.deepEqual(thing.supertypes, []);
  assert.deepEqual(thing.attributes.map((a) => [a.name, a.optional, a.type]), [
    ['Name', false, { kind: 'simple', name: 'STRING' }],
    ['Count', true, { kind: 'simple', name: 'NUMBER' }],
    ['Weight', true, { kind: 'simple', name: 'NUMBER' }],
  ]);
  assert.deepEqual(thing.unique, ['ur1', null]);
  assert.equal(awkward.entities.get('TAGGED').abstract, true);
  const plant = awkward.entities.get('PLANT');
  assert.equal(plant.abstract, false);
  assert.deepEqual(plant.supertypes, ['Thing', 'Tagged']);
  const named = (name) => ({ kind: 'named', name });
  assert.deepEqual(plant.attributes.find((a) => a.name === 'Shape').type, {
    kind: 'list', bounds: [2, 2], unique: false, optional: false, of: {
      kind: 'array', bounds: [0, 'MaxBeds - 1'], unique: true, optional: true, of: {
        kind: 'set', bounds: [1, null], unique: false, optional: false, of: {
          kind: 'bag', bounds: null, unique: false, optional: false, of: named('PositiveMetre') } } } });
  assert.deepEqual(plant.attributes.find((a) => a.name === 'Grid').type.of, { kind: 'list', bounds: null, unique: false, optional: false, of: { kind: 'simple', name: 'INTEGER' } });
  assert.deepEqual(plant.derived.map((d) => [d.name, d.type, d.redeclares]), [['Area', named('Metre'), null]]);
  assert.deepEqual(plant.inverse.map(({ name, aggregate, bounds, entity, attribute }) => ({ name, aggregate, bounds, entity, attribute })), [{ name: 'Neighbours', aggregate: 'bag', bounds: [0, null], entity: 'Climber', attribute: 'Next' }]);
  assert.deepEqual(plant.where, ['WR1', null]);
  const climber = awkward.entities.get('CLIMBER');
  assert.deepEqual(climber.attributes.map((a) => [a.name, a.redeclares]), [['InBed', { entity: 'Plant', attribute: 'InBed' }], ['Next', null]]);
  assert.deepEqual(climber.derived.map((d) => [d.name, d.redeclares]), [['Weight', { entity: 'Thing', attribute: 'Weight' }]]);
  const bed = awkward.entities.get('BED');
  assert.deepEqual(bed.inverse.map(({ name, aggregate, bounds, entity, attribute }) => [name, aggregate, bounds, entity, attribute]), [['Holds', 'set', [1, 'MaxBeds'], 'Plant', 'InBed'], ['Owner', null, null, 'Gardener', 'Beds']]);
  assert.deepEqual(native.entities.get('LIBSHELF').where, ['CorrectTypeAssigned']);
  assert.deepEqual(native.entities.get('LIBBOOK').derived.map((d) => [d.name, d.type]), [['PageCount', { kind: 'simple', name: 'INTEGER' }]]);
});

test('a type: an enumeration\'s items, a select\'s members, a defined type\'s underlying type, its rules', () => {
  const t = (n) => awkward.types.get(n);
  assert.deepEqual(t('SOILENUM').items.map((i) => i.name), ['CLAY', 'SAND', 'LOAM']);
  assert.deepEqual(t('ANYSELECT').members, ['MeasureSelect', 'Code', 'Plant']);
  assert.deepEqual(t('METRE').underlying, { kind: 'simple', name: 'REAL', precision: 6 });
  assert.deepEqual(t('CODE').underlying, { kind: 'simple', name: 'STRING', width: 8, fixed: true });
  assert.deepEqual(t('BLOB').underlying, { kind: 'simple', name: 'BINARY', width: 32 });
  assert.deepEqual(t('POSITIVEMETRE'), { ...t('POSITIVEMETRE'), underlying: { kind: 'named', name: 'Metre' }, where: [null] });
  assert.deepEqual(native.types.get('LIBPOSITIVECOUNT').where, ['WR1']);
  assert.deepEqual(native.types.get('LIBLABEL').underlying, { kind: 'simple', name: 'STRING', width: 255 });
});

test('attributes: physical order, the supertypes\' first, a derived redeclaration keeps its place, an explicit one its type', () => {
  const rows = (s, n) => attributes(s, n).map((a) => `${a.entity}.${a.name}${a.optional ? '?' : ''}${a.derived ? '*' : ''}`);
  assert.deepEqual(rows(native, 'LibShelf'), ['LibRoot.Id', 'LibRoot.Name?', 'LibShelf.PredefinedType?', 'LibShelf.Slots']);
  assert.deepEqual(rows(awkward, 'CLIMBER'), ['Thing.Name', 'Thing.Count?', 'Thing.Weight?*', 'Tagged.Tags', 'Plant.Planted?', 'Plant.Healthy', 'Plant.Shape', 'Plant.Grid', 'Plant.Seed', 'Plant.InBed', 'Climber.Next?']);
  assert.deepEqual(attributes(awkward, 'climber').find((a) => a.name === 'InBed').type, { kind: 'named', name: 'RaisedBed' });
  assert.deepEqual(attributes(awkward, 'Plant').find((a) => a.name === 'InBed').type, { kind: 'named', name: 'Bed' });
  assert.equal(attributes(awkward, 'Plant').find((a) => a.name === 'Weight').derived, false);
  assert.deepEqual(rows(awkward, 'Gardener'), ['Gardener.Beds', 'Gardener.Favourite']);
  assert.equal(attributes(awkward, 'NoSuchThing'), undefined);
  assert.equal(attributes(awkward, 'Metre'), undefined);
});

test('supertypes, isKindOf and subtypes, in any case', () => {
  assert.deepEqual(supertypes(awkward, 'CLIMBER'), ['Plant', 'Thing', 'Tagged']);
  assert.deepEqual(supertypes(awkward, 'RaisedBed'), ['Bed', 'Thing']);
  assert.deepEqual(supertypes(awkward, 'Thing'), []);
  assert.equal(supertypes(awkward, 'Metre'), undefined);
  assert.equal(isKindOf(awkward, 'CLIMBER', 'tagged'), true);
  assert.equal(isKindOf(awkward, 'Bed', 'Bed'), true);
  assert.equal(isKindOf(awkward, 'Bed', 'Plant'), false);
  assert.equal(isKindOf(awkward, 'Nothing', 'Nothing'), false);
  assert.deepEqual(subtypes(awkward, 'THING'), ['Plant', 'Bed']);
  assert.deepEqual(subtypes(awkward, 'thing', { all: true }), ['Plant', 'Climber', 'Bed', 'RaisedBed']);
  assert.deepEqual(subtypes(awkward, 'Climber'), []);
  assert.equal(subtypes(awkward, 'Metre'), undefined);
  assert.equal(subtypes(awkward, 'Metre', { all: true }), undefined);
});

test('resolve: through defined types to an enumeration, a select, flat or not, a simple type, an aggregate or an entity', () => {
  assert.deepEqual(resolve(awkward, 'POSITIVEMETRE'), { kind: 'simple', name: 'REAL', precision: 6, chain: ['PositiveMetre', 'Metre'] });
  assert.deepEqual(resolve(awkward, 'soilenum'), { kind: 'enumeration', name: 'SoilEnum', items: ['CLAY', 'SAND', 'LOAM'], chain: [] });
  assert.deepEqual(resolve(awkward, 'AnySelect'), { kind: 'select', name: 'AnySelect', members: ['MeasureSelect', 'Code', 'Plant'], flat: ['Metre', 'PositiveMetre', 'Code', 'Plant'], chain: [] });
  assert.deepEqual(resolve(awkward, 'Point3'), { kind: 'array', bounds: [1, 3], unique: false, optional: false, of: { kind: 'named', name: 'Metre' }, chain: ['Point3'] });
  assert.deepEqual(resolve(awkward, 'Plant'), { kind: 'entity', name: 'Plant', chain: [] });
  assert.deepEqual(resolve(native, 'LibPositiveCount'), { kind: 'simple', name: 'INTEGER', chain: ['LibPositiveCount', 'LibCount'] });
  assert.equal(resolve(awkward, 'Nowhere'), undefined);
});

test('what it steps over: remarks nested and tailed, strings, rule bodies, functions in functions, procedures, rules, constants, subtype constraints', () => {
  // Every block of awkward.exp was read past: had one been misread, a declaration after it would be missing.
  assert.deepEqual([...awkward.entities.keys()].at(-1), 'GARDENER');
  const s = of(`SCHEMA s; (* (* nested *) still a remark; ENTITY no; END_ENTITY; *)
    TYPE t = STRING; WHERE w : SELF <> 'END_TYPE; it''s -- (* not'; END_TYPE; -- END_SCHEMA;
    FUNCTION f : INTEGER; FUNCTION g : INTEGER; RETURN (1); END_FUNCTION; RETURN (g()); END_FUNCTION;
    ENTITY e; a : t; WHERE (* ; *) x : (SIZEOF([1, 2]) = 2) AND ({1 <= 2 <= 3}); END_ENTITY;
    END_SCHEMA;`);
  assert.deepEqual([...s.types.keys(), ...s.entities.keys()], ['T', 'E']);
  assert.deepEqual(s.types.get('T').where, ['w']);
  assert.deepEqual(s.entities.get('E').where, ['x']);
});

test('refusals: not EXPRESS, cut short anywhere, what it does not read, a schema that names what it does not declare', () => {
  refused('ISO-10303-21;\nHEADER;\nENDSEC;\n', /not an EXPRESS schema/);
  refused('', /not an EXPRESS schema/);
  refused('<?xml version="1.0"?><schema/>', /not an EXPRESS schema/);
  refused('SCHEMA s; (* never closed', /a remark left open/);
  refused("SCHEMA s; CONSTANT c : STRING := 'never closed; END_CONSTANT; END_SCHEMA;", /a string left open/);
  refused('SCHEMA s; END_SCHEMA; SCHEMA t; END_SCHEMA;', /one schema a file/);
  refused('SCHEMA s; USE FROM t; END_SCHEMA;', /USE FROM/);
  refused('SCHEMA s; REFERENCE FROM t (a); END_SCHEMA;', /REFERENCE FROM/);
  refused('SCHEMA s; TYPE t = EXTENSIBLE ENUMERATION; END_TYPE; END_SCHEMA;', /EXTENSIBLE is not read/);
  refused('SCHEMA s; TYPE t = ENUMERATION BASED_ON u WITH (a); END_TYPE; END_SCHEMA;', /OF expected/);
  refused('SCHEMA s; ENTITY e SUBTYPE OF (f); END_ENTITY; ENTITY f SUBTYPE OF (e); END_ENTITY; END_SCHEMA;', /its own supertype/);
  refused('SCHEMA s; ENTITY e SUBTYPE OF (t); END_ENTITY; TYPE t = REAL; END_TYPE; END_SCHEMA;', /no entity/);
  refused('SCHEMA s; ENTITY e; a : Nowhere; END_ENTITY; END_SCHEMA;', /Nowhere is not declared/);
  refused('SCHEMA s; TYPE t = SELECT (e, u); END_TYPE; ENTITY e; END_ENTITY; END_SCHEMA;', /u is not declared/);
  refused('SCHEMA s; ENTITY e; END_ENTITY; TYPE E = REAL; END_TYPE; END_SCHEMA;', /E is declared twice/);
  refused('SCHEMA s; ENTITY e; a : REAL; A : REAL; END_ENTITY; END_SCHEMA;', /e's attributes hold A twice/);
  refused('SCHEMA s; ENTITY e; a : REAL; END_ENTITY; ENTITY f SUBTYPE OF (e); a : REAL; END_ENTITY; END_SCHEMA;', /f\.a is inherited already/);
  refused('SCHEMA s; ENTITY e; END_ENTITY; ENTITY f SUBTYPE OF (e); DERIVE SELF\\e.a : REAL := 1; END_ENTITY; END_SCHEMA;', /redeclares no attribute f inherits/);
  refused('SCHEMA s; ENTITY e; INVERSE i : f FOR b; END_ENTITY; ENTITY f; a : e; END_ENTITY; END_SCHEMA;', /inverts f\.b, which is not there/);
  refused('SCHEMA s; TYPE t = ENUMERATION OF (A, B, a); END_TYPE; END_SCHEMA;', /t's items hold a twice/);
  refused('SCHEMA s; ENTITY e; select : REAL; END_ENTITY; END_SCHEMA;', /select is not a name/);
  refused('SCHEMA s; ENTITY e; a : ARRAY OF REAL; END_ENTITY; END_SCHEMA;', /ARRAY with no bounds/);
  refused('SCHEMA s; ENTITY e; a : GENERIC; END_ENTITY; END_SCHEMA;', /GENERIC is not a name/);
  refused('SCHEMA s; ENTITY e; a : REAL; END_ENTITY; NONSENSE; END_SCHEMA;', /NONSENSE is not a declaration/);
  // Cut anywhere before its last END_SCHEMA;, each fixture is refused, never read as a smaller schema.
  for (const file of ['native.exp', 'awkward.exp']) {
    const text = decoder.decode(bytesOf(file)), end = text.search(/end_schema;[^;]*$/i) + 'end_schema;'.length;
    for (let cut = 0; cut < end; cut++) assert.throws(() => of(text.slice(0, cut)), SyntaxError, `${file} cut at ${cut}`);
    assert.doesNotThrow(() => of(text.slice(0, end)));
  }
});

test('what reviewers fed it: a section out of place, a line ending in CR, a redeclaration by its group, a cycle of defined types', () => {
  // An attribute or a section after the rules is refused, never read as a rule.
  refused('SCHEMA T; ENTITY A; a : REAL; WHERE W1 : a > 0; b : REAL; END_ENTITY; END_SCHEMA;', /REAL where a rule's body was expected/);
  refused('SCHEMA T; ENTITY A; a : REAL; WHERE W1 : a > 0; b, c : REAL; END_ENTITY; END_SCHEMA;', /a : in a rule's body/);
  refused('SCHEMA T; ENTITY A; a : REAL; UNIQUE U1 : a; DERIVE d : REAL := 1.0; END_ENTITY; END_SCHEMA;', /DERIVE where a rule's body was expected/);
  refused('SCHEMA T; ENTITY A; a : REAL; UNIQUE U1 : a; INVERSE i : SET OF A FOR a; END_ENTITY; END_SCHEMA;', /INVERSE where/);
  refused('SCHEMA T; ENTITY A; a : REAL; UNIQUE U1 : a; UNIQUE a; END_ENTITY; END_SCHEMA;', /UNIQUE where/);
  refused('SCHEMA T; TYPE t = REAL; WHERE SELF > 0; WHERE SELF < 1; END_TYPE; END_SCHEMA;', /WHERE where/);
  // The instance comparisons are one token each, so a rule may hold them.
  assert.deepEqual(of('SCHEMA T; ENTITY A; a, b : A; WHERE W1 : a :=: b; W2 : a :<>: b; END_ENTITY; END_SCHEMA;').entities.get('A').where, ['W1', 'W2']);
  // A tail remark ends at CR as at LF.
  const cr = of('SCHEMA T;\r\nENTITY A; -- note\r a : REAL;\r\n b : REAL;\r\nEND_ENTITY;\r\nEND_SCHEMA;\r\n');
  assert.deepEqual(cr.entities.get('A').attributes.map((a) => a.name), ['a', 'b']);
  assert.equal(of('SCHEMA T;\rENTITY A; -- note\ra : REAL;\rEND_ENTITY;\rEND_SCHEMA;\r').entities.get('A').attributes.length, 1);
  // SELF\B.x is B's x, whichever supertype came first with an x of its own.
  const two = 'SCHEMA T; TYPE P = REAL; END_TYPE; ENTITY A; x : OPTIONAL REAL; END_ENTITY; ENTITY B; x : OPTIONAL INTEGER; END_ENTITY; ENTITY C SUBTYPE OF (A, B); END_ENTITY;';
  const rows = (s, n) => attributes(s, n).map((a) => `${a.entity}.${a.name}${a.optional ? '?' : ''}${a.derived ? '*' : ''}:${a.type.name}`);
  assert.deepEqual(rows(of(`${two} ENTITY D SUBTYPE OF (C); DERIVE SELF\\B.x : INTEGER := 1; END_ENTITY; END_SCHEMA;`), 'D'), ['A.x?:REAL', 'B.x?*:INTEGER']);
  assert.deepEqual(rows(of(`${two} ENTITY D SUBTYPE OF (C); SELF\\B.x : P; END_ENTITY; END_SCHEMA;`), 'D'), ['A.x?:REAL', 'B.x:P']);
  // A redeclaration names the entity that has the attribute, and only one.
  refused('SCHEMA s; ENTITY A; a : REAL; END_ENTITY; ENTITY B; b : REAL; END_ENTITY; ENTITY C SUBTYPE OF (A,B); DERIVE SELF\\B.a : REAL := 1; END_ENTITY; END_SCHEMA;', /SELF\\B\.a redeclares no attribute C inherits/);
  refused(`${two} ENTITY D SUBTYPE OF (C); END_ENTITY; ENTITY E SUBTYPE OF (D); DERIVE SELF\\C.x : REAL := 1; END_ENTITY; END_SCHEMA;`, /SELF\\C\.x is declared by A and B/);
  // A defined type that comes back to itself is refused, where resolve would never end.
  refused('SCHEMA s; TYPE A = A; END_TYPE; END_SCHEMA;', /A is defined through a cycle of defined types, back to A/);
  refused('SCHEMA s; TYPE A = B; END_TYPE; TYPE B = C; END_TYPE; TYPE C = B; END_TYPE; END_SCHEMA;', /A is defined through a cycle of defined types, back to B/);
});

test('answers: nearest supertypes first, a type as data resolved, frozen, and given again', () => {
  const s = of('SCHEMA s; ENTITY C; END_ENTITY; ENTITY A SUBTYPE OF (C); END_ENTITY; ENTITY B; END_ENTITY; ENTITY D SUBTYPE OF (A, B); END_ENTITY; END_SCHEMA;');
  assert.deepEqual(supertypes(s, 'D'), ['A', 'B', 'C']);
  // What attributes gives as a type, resolve takes.
  const climber = attributes(awkward, 'Climber');
  assert.deepEqual(resolve(awkward, climber.find((a) => a.name === 'InBed').type), { kind: 'entity', name: 'RaisedBed', chain: [] });
  assert.deepEqual(resolve(awkward, climber.find((a) => a.name === 'Tags').type), { kind: 'list', bounds: [0, null], unique: true, optional: false, of: { kind: 'named', name: 'Code' }, chain: [] });
  // Nothing a caller is given can change the schema, or the next answer.
  assert.throws(() => resolve(awkward, 'AnySelect').members.push('Z'), TypeError);
  assert.throws(() => { climber[0].type.name = 'X'; }, TypeError);
  assert.throws(() => { awkward.entities.get('THING').attributes.pop(); }, TypeError);
  // Worked out once a schema: asked again, the very same answer.
  for (const [f, ...rest] of [[resolve, 'AnySelect'], [attributes, 'CLIMBER'], [supertypes, 'Climber'], [subtypes, 'Thing', { all: true }]]) assert.equal(f(awkward, ...rest), f(awkward, ...rest.map((x) => typeof x === 'string' ? x.toLowerCase() : x)));
});
