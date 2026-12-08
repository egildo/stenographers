// Provenance's EXPRESS writer, by shape (nothing here imports Provenance), and before that the EXPRESS reader. EXPRESS is ISO 10303-11, the language a STEP schema is written in: buildingSMART publishes each IFC version as one .exp file. `schema(bytes)` reads one SCHEMA into plain data: every ENTITY (abstract or not, its supertypes, its explicit, derived and inverse attributes, the labels of its UNIQUE and WHERE rules) and every TYPE (an enumeration, a select or a defined type), each with its byte span. Expressions are stepped over, never parsed: a rule's body, a DERIVE's formula, a SUPERTYPE OF constraint, and the FUNCTION, PROCEDURE, RULE, CONSTANT and SUBTYPE_CONSTRAINT blocks. `attributes`, `supertypes`, `isKindOf`, `subtypes` and `resolve` answer what every caller asks of a schema, so none derives it again. The writer writes a name: an entity's own explicit attribute or an enumeration's item, over its old bytes. The bytes are read one character each, so every offset here is a byte offset.
// ponytail: one SCHEMA a file, no USE FROM or REFERENCE FROM, no EXPRESS edition 2 extensions (EXTENSIBLE, BASED_ON, RENAMED): each is refused, not misread.

const latin = new TextDecoder('latin1'); // one character per byte, whatever the byte
const encoder = new TextEncoder();

const WORD = /[A-Za-z_][A-Za-z0-9_]*/y;
const NUMBER = /\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/y;
const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
// ISO 10303-11's reserved words, edition 2: none of them names a declaration, an attribute or an item.
const RESERVED = new Set(`ABS ABSTRACT ACOS AGGREGATE ALIAS AND ANDOR ARRAY AS ASIN ATAN BAG BASED_ON BEGIN BINARY BLENGTH BOOLEAN BY CASE CONSTANT CONST_E COS DERIVE DIV ELSE END END_ALIAS END_CASE END_CONSTANT END_ENTITY END_FUNCTION END_IF END_LOCAL END_PROCEDURE END_REPEAT END_RULE END_SCHEMA END_SUBTYPE_CONSTRAINT END_TYPE ENTITY ENUMERATION ESCAPE EXISTS EXP EXTENSIBLE FALSE FIXED FOR FORMAT FROM FUNCTION GENERIC GENERIC_ENTITY HIBOUND HIINDEX IF IN INSERT INTEGER INVERSE LENGTH LIKE LIST LOBOUND LOCAL LOG LOG10 LOG2 LOGICAL LOINDEX MOD NOT NUMBER NVL ODD OF ONEOF OPTIONAL OR OTHERWISE PI PROCEDURE QUERY REAL REFERENCE REMOVE RENAMED REPEAT RETURN ROLESOF RULE SCHEMA SELECT SELF SET SIN SIZEOF SKIP SQRT STRING SUBTYPE SUBTYPE_CONSTRAINT SUPERTYPE TAN THEN TO TOTAL_OVER TRUE TYPE TYPEOF UNIQUE UNKNOWN UNTIL USE USEDIN VALUE VALUE_IN VALUE_UNIQUE VAR WHERE WHILE WITH XOR`.split(' '));
const SECTIONS = new Set(['DERIVE', 'INVERSE', 'UNIQUE', 'WHERE', 'END_ENTITY']);
const BLOCKS = { FUNCTION: 1, PROCEDURE: 1, RULE: 1, END_FUNCTION: -1, END_PROCEDURE: -1, END_RULE: -1 };
const key = (name) => name.toUpperCase();
// What starts an attribute or a section, never a rule's body: a rule that begins with one is a declaration out of place.
const NOT_A_RULE = new Set(['DERIVE', 'INVERSE', 'UNIQUE', 'WHERE', 'OPTIONAL', 'LIST', 'SET', 'BAG', 'ARRAY', 'INTEGER', 'REAL', 'NUMBER', 'LOGICAL', 'BOOLEAN', 'STRING', 'BINARY']);
const EOL = /[\r\n]/g;

/** The tokens of an EXPRESS text: words, numbers, strings and single characters (`:=`, and the instance comparisons `:=:` and `:<>:`, are one), each `{ text, u, word, from, to }`; remarks, `(* … *)` nested and `--` to the line's end, are passed over. */
function tokenize(text, fail) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c <= ' ') { i++; continue; }
    if (c === '(' && text[i + 1] === '*') {
      let depth = 1, j = i + 2;
      while (depth) {
        const open = text.indexOf('(*', j), close = text.indexOf('*)', j);
        if (close < 0) fail('a remark left open', i);
        if (open >= 0 && open < close) { depth++; j = open + 2; } else { depth--; j = close + 2; }
      }
      i = j;
      continue;
    }
    if (c === '-' && text[i + 1] === '-') { EOL.lastIndex = i; i = EOL.test(text) ? EOL.lastIndex : text.length; continue; } // a line ends at CR or LF
    let to, word = false;
    if (c === "'") {
      for (to = i + 1; ;) {
        const q = text.indexOf("'", to);
        if (q < 0) fail('a string left open', i);
        to = q + 1;
        if (text[to] !== "'") break;
        to++; // '' is a quote inside the string
      }
    } else if (c === '"') {
      to = text.indexOf('"', i + 1) + 1;
      if (!to) fail('a string left open', i);
    } else if ((WORD.lastIndex = i, WORD.test(text))) { to = WORD.lastIndex; word = true; }
    else if ((NUMBER.lastIndex = i, NUMBER.test(text))) to = NUMBER.lastIndex;
    else to = i + (text.startsWith(':<>:', i) ? 4 : text.startsWith(':=:', i) ? 3 : text.startsWith(':=', i) ? 2 : 1);
    const t = text.slice(i, to);
    out.push({ text: t, u: word ? key(t) : t, word, from: i, to });
    i = to;
  }
  return out;
}

/**
 * The schema of an EXPRESS file: the reading the writer itself uses, as plain data. `{ name, from, to, entities, types }`: `entities` and `types` are Maps in the file's order, keyed by the name in capitals (`IFCWALL`, as a STEP file writes it), each holding the declaration with its name as written.
 * An entity: `{ name, from, to, abstract, supertypes, attributes, derived, inverse, unique, where }`. `supertypes` are names; `attributes` its own explicit attributes in order, each `{ name, from, to, optional, type, redeclares }`; `derived` each `{ name, from, to, type, redeclares }`; `inverse` each `{ name, from, to, aggregate, bounds, entity, attribute, redeclares }`, `aggregate` `'set'`, `'bag'` or null; `unique` and `where` the rules' labels, null for a rule with none. `redeclares` is null or `{ entity, attribute }`, from `SELF\IfcX.Attr`.
 * A type: `{ name, from, to, kind, where }` and, by kind, `items` (`'enumeration'`, each `{ name, from, to }`), `members` (`'select'`, names) or `underlying` (`'defined'`).
 * A type as data: `{ kind: 'named', name }`, `{ kind: 'simple', name }` (`INTEGER`, `REAL`, `NUMBER`, `LOGICAL`, `BOOLEAN`, `STRING`, `BINARY`, with `precision`, `width` and `fixed` when written), or an aggregate `{ kind: 'list' | 'set' | 'bag' | 'array', bounds, unique, optional, of }`, `bounds` `[low, high]` (a number, null for `?`, the source of any other expression) or null when none is written.
 * Spans: `from` and `to` of a declaration run from ENTITY or TYPE to the `;` after its END; of an attribute or an item, its name. Throws a SyntaxError on bytes it does not read, or on a schema that names what it does not declare.
 * @param {Uint8Array} bytes
 */
export function schema(bytes) {
  const text = latin.decode(bytes);
  const fail = (what, at) => { throw new SyntaxError(`${what}, at byte ${at}`); };
  const toks = tokenize(text, fail);
  let p = 0;
  const peek = (k = 0) => toks[p + k];
  const is = (u) => toks[p]?.u === u;
  const next = (what) => toks[p++] ?? fail(`the file ends ${what ? `where ${what} was expected` : 'inside a declaration'}`, text.length);
  const expect = (u) => { const t = next(u); if (t.u !== u) fail(`${u} expected, ${t.text} found`, t.from); return t; };
  const id = () => {
    const t = next('a name');
    if (!t.word || !NAME.test(t.text) || RESERVED.has(t.u)) fail(`${t.text} is not a name`, t.from);
    return t;
  };
  const ids = () => { expect('('); const out = [id()]; while (is(',')) { p++; out.push(id()); } expect(')'); return out; };
  // Step over an expression, to the `stop` at depth 0; the source of what was stepped over.
  const over = (...stop) => {
    const first = peek();
    for (let depth = 0; ;) {
      const t = peek() ?? next();
      if (depth === 0 && stop.includes(t.u)) return first === t ? '' : text.slice(first.from, toks[p - 1].to);
      if ('([{'.includes(t.u)) depth++;
      else if (')]}'.includes(t.u)) depth--;
      p++;
    }
  };
  const bound = (stop) => {
    const s = over(stop);
    if (!s) fail('a bound with no value', peek().from);
    return s === '?' ? null : /^\d+$/.test(s) ? Number(s) : s;
  };
  const type = () => {
    const t = next('a type');
    switch (t.u) {
      case 'LIST': case 'SET': case 'BAG': case 'ARRAY': {
        const kind = t.u.toLowerCase();
        let bounds = null;
        if (is('[')) { p++; bounds = [bound(':')]; p++; bounds.push(bound(']')); p++; }
        else if (kind === 'array') fail('an ARRAY with no bounds', t.from);
        expect('OF');
        const optional = kind === 'array' && is('OPTIONAL') && !!++p;
        const unique = (kind === 'array' || kind === 'list') && is('UNIQUE') && !!++p;
        return { kind, bounds, unique, optional, of: type() };
      }
      case 'INTEGER': case 'NUMBER': case 'LOGICAL': case 'BOOLEAN': return { kind: 'simple', name: t.u };
      case 'REAL': case 'STRING': case 'BINARY': {
        const out = { kind: 'simple', name: t.u };
        if (is('(')) { p++; out[t.u === 'REAL' ? 'precision' : 'width'] = bound(')'); p++; }
        if (t.u !== 'REAL' && is('FIXED')) { p++; out.fixed = true; }
        return out;
      }
      default: p--; return { kind: 'named', name: id().text };
    }
  };
  // An attribute's name, or `SELF\IfcX.Attr` when it redeclares one it inherits.
  const attribute = () => {
    if (!is('SELF')) { const t = id(); return { name: t.text, from: t.from, to: t.to, redeclares: null }; }
    p++; expect('\\');
    const entity = id().text;
    expect('.');
    const t = id();
    if (is('RENAMED')) fail('RENAMED is not read', peek().from);
    return { name: t.text, from: t.from, to: t.to, redeclares: { entity, attribute: t.text } };
  };
  // UNIQUE and WHERE rules: an optional label, then a body stepped over. A body holds no `:` outside brackets, nor starts
  // as a type or a section does: either is an attribute or a section after the rules, refused, not read as a rule.
  // ponytail: `b : IfcLabel;` after WHERE reads as a rule labelled b, a name alone being a body EXPRESS allows.
  const rules = (out, ...ends) => {
    while (!ends.some(is)) {
      let label = null;
      if (peek()?.word && peek(1)?.u === ':') { label = id().text; p++; }
      const first = peek();
      if (NOT_A_RULE.has(first?.u)) fail(`${first.text} where a rule's body was expected: a declaration out of place`, first.from);
      if (!over(';', ':')) fail('a rule with no body', peek().from);
      if (is(':')) fail('a : in a rule\'s body: a declaration out of place', peek().from);
      p++;
      out.push(label);
    }
  };

  const entities = new Map(), types = new Map();
  const declare = (into, d) => {
    if (entities.has(key(d.name)) || types.has(key(d.name))) fail(`${d.name} is declared twice`, d.from);
    into.set(key(d.name), d);
  };
  const entity = () => {
    const from = next().from, name = id().text;
    let abstract = false, supertypes = [];
    if (is('ABSTRACT')) { p++; abstract = true; }
    if (is('SUPERTYPE')) { p++; if (is('OF')) { p++; expect('('); over(')'); p++; } }
    if (is('SUBTYPE')) { p++; expect('OF'); supertypes = ids().map((t) => t.text); }
    expect(';');
    const e = { name, from, to: 0, abstract, supertypes, attributes: [], derived: [], inverse: [], unique: [], where: [] };
    while (!SECTIONS.has(peek()?.u)) {
      const names = [attribute()];
      while (is(',')) { p++; names.push(attribute()); }
      expect(':');
      const optional = is('OPTIONAL') && !!++p, t = type();
      expect(';');
      for (const a of names) e.attributes.push({ ...a, optional, type: t });
    }
    if (is('DERIVE')) for (p++; !SECTIONS.has(peek()?.u);) {
      const a = attribute();
      expect(':');
      e.derived.push({ ...a, type: type() });
      expect(':=');
      if (!over(';')) fail('a derived attribute with no expression', peek().from);
      p++;
    }
    if (is('INVERSE')) for (p++; !SECTIONS.has(peek()?.u);) {
      const a = attribute();
      expect(':');
      let aggregate = null, bounds = null;
      if (is('SET') || is('BAG')) {
        aggregate = next().u.toLowerCase();
        if (is('[')) { p++; bounds = [bound(':')]; p++; bounds.push(bound(']')); p++; }
        expect('OF');
      }
      const target = id().text;
      expect('FOR');
      let inverted = id().text;
      if (is('.')) { p++; inverted = id().text; } // `FOR IfcX.Attr`: the entity is the one already named
      expect(';');
      e.inverse.push({ ...a, aggregate, bounds, entity: target, attribute: inverted });
    }
    if (is('UNIQUE')) { p++; rules(e.unique, 'WHERE', 'END_ENTITY'); }
    if (is('WHERE')) { p++; rules(e.where, 'END_ENTITY'); }
    expect('END_ENTITY');
    e.to = expect(';').to;
    declare(entities, e);
  };
  const typeDeclaration = () => {
    const from = next().from, name = id().text;
    expect('=');
    let t;
    if (is('ENUMERATION')) { p++; expect('OF'); t = { kind: 'enumeration', items: ids().map(({ text, from, to }) => ({ name: text, from, to })) }; }
    else if (is('SELECT')) { p++; t = { kind: 'select', members: ids().map((x) => x.text) }; }
    else if (is('EXTENSIBLE') || is('GENERIC_ENTITY')) fail(`${peek().text} is not read`, peek().from);
    else t = { kind: 'defined', underlying: type() };
    expect(';');
    const where = [];
    if (is('WHERE')) { p++; rules(where, 'END_TYPE'); }
    expect('END_TYPE');
    declare(types, { name, from, to: expect(';').to, ...t, where });
  };

  if (!is('SCHEMA')) fail('not an EXPRESS schema: no SCHEMA', toks[0]?.from ?? 0);
  const from = next().from, name = id().text;
  if (peek()?.u[0] === "'") p++; // a version id
  expect(';');
  for (;;) {
    const t = peek() ?? fail('the file is cut short: no END_SCHEMA', text.length);
    if (t.u === 'END_SCHEMA') break;
    if (t.u === 'ENTITY') entity();
    else if (t.u === 'TYPE') typeDeclaration();
    else if (t.u in BLOCKS) {
      // Nested functions and procedures are counted, so the END that closes this block is found.
      for (let depth = 0; ;) { depth += BLOCKS[next().u] ?? 0; if (!depth) break; }
      expect(';');
    } else if (t.u === 'CONSTANT' || t.u === 'SUBTYPE_CONSTRAINT') {
      const end = `END_${t.u}`;
      while (next().u !== end);
      expect(';');
    } else fail(t.u === 'USE' || t.u === 'REFERENCE' ? `${t.text} FROM, a schema taking another's declarations, is not read` : `${t.text} is not a declaration`, t.from);
  }
  p++;
  const to = expect(';').to;
  if (p < toks.length) fail('text after END_SCHEMA: one schema a file is read', toks[p].from);

  // What the schema names, it declares: so every question below has an answer.
  const s = { name, from, to, entities, types };
  const declares = (n, a) => { const x = entities.get(key(n)); return [...x.attributes, ...x.derived, ...x.inverse].some((b) => !b.redeclares && key(b.name) === key(a)); };
  const named = (t, at) => {
    if (t.kind === 'named' && !entities.has(key(t.name)) && !types.has(key(t.name))) fail(`${t.name} is not declared`, at);
    if (t.of) named(t.of, at);
  };
  for (const t of types.values()) {
    if (t.kind === 'defined') named(t.underlying, t.from);
    if (t.kind === 'select') for (const m of t.members) named({ kind: 'named', name: m }, t.from);
    if (t.kind === 'enumeration') unique(t.items, `${t.name}'s items`, fail);
    for (let n = t, seen = new Set(); n?.kind === 'defined' && n.underlying.kind === 'named'; n = types.get(key(n.underlying.name))) {
      if (seen.has(n)) fail(`${t.name} is defined through a cycle of defined types, back to ${n.name}`, t.from);
      seen.add(n);
    }
  }
  for (const e of entities.values()) {
    for (const n of e.supertypes) if (!entities.has(key(n))) fail(`${e.name} is a subtype of ${n}, which is no entity`, e.from);
  }
  for (const e of entities.values()) {
    const above = supertypes(s, e.name);
    if (above.some((n) => key(n) === key(e.name))) fail(`${e.name} is its own supertype`, e.from);
    const own = [...e.attributes, ...e.derived, ...e.inverse];
    unique(own.filter((a) => !a.redeclares), `${e.name}'s attributes`, fail);
    for (const a of own) {
      if (a.type) named(a.type, a.from);
      if (!a.redeclares) { if (above.some((n) => declares(n, a.name))) fail(`${e.name}.${a.name} is inherited already`, a.from); continue; }
      // SELF\X.a: X is a supertype, and exactly one of X and its supertypes declares a.
      const x = a.redeclares.entity, by = above.some((n) => key(n) === key(x)) ? [x, ...supertypes(s, x)].filter((n) => declares(n, a.name)) : [];
      if (by.length !== 1) fail(by.length ? `SELF\\${x}.${a.name} is declared by ${by.join(' and ')}: which is redeclared is not said` : `SELF\\${x}.${a.name} redeclares no attribute ${e.name} inherits`, a.from);
    }
    for (const v of e.inverse) {
      if (!entities.has(key(v.entity)) || !attributes(s, v.entity).some((a) => key(a.name) === key(v.attribute))) fail(`${e.name}.${v.name} inverts ${v.entity}.${v.attribute}, which is not there`, v.from);
    }
  }
  return freeze(s);
}

// The schema and every answer are frozen, so an answer, shared with the schema or with a later answer, cannot be changed
// under another caller. A Map's own entries are not frozen by JavaScript; they are the caller's to leave alone.
const freeze = (x) => {
  if (x === null || typeof x !== 'object' || Object.isFrozen(x)) return x;
  Object.freeze(x);
  for (const v of x instanceof Map ? x.values() : Object.values(x)) freeze(v);
  return x;
};
// An answer is worked out once a schema and a question, then given again: a caller may ask per instance.
const memo = (f) => {
  const all = new WeakMap();
  return (s, name, ...rest) => {
    if (typeof name !== 'string') return f(s, name, ...rest);
    if (!all.has(s)) all.set(s, new Map());
    const k = `${key(name)} ${JSON.stringify(rest)}`, m = all.get(s);
    if (!m.has(k)) m.set(k, freeze(f(s, name, ...rest)));
    return m.get(k);
  };
};

const unique = (list, what, fail) => {
  const seen = new Set();
  for (const x of list) { if (seen.has(key(x.name))) fail(`${what} hold ${x.name} twice`, x.from); seen.add(key(x.name)); }
};

/** An entity's supertypes, nearest first (its direct ones, then theirs), by name as written; undefined for a name that is no entity. Any case finds it. */
export const supertypes = memo((s, name) => {
  const e = s.entities.get(key(name));
  if (!e) return undefined;
  const out = [], queue = [e];
  for (const x of queue) { // the loop walks what it pushes: breadth first
    for (const n of x.supertypes) {
      if (out.some((o) => key(o) === key(n))) continue;
      const y = s.entities.get(key(n));
      out.push(y.name);
      queue.push(y);
    }
  }
  return out;
});

/** Whether `name` is the entity `of` or one of its subtypes, in any case. */
export function isKindOf(s, name, of) {
  return s.entities.has(key(name)) && (key(name) === key(of) || supertypes(s, name).some((n) => key(n) === key(of)));
}

/** An entity's subtypes, in the file's order, by name as written: the direct ones, or with `all` every one below it. */
export const subtypes = memo((s, name, { all = false } = {}) => {
  if (!s.entities.has(key(name))) return undefined;
  const out = [];
  for (const e of s.entities.values()) {
    if (all ? key(e.name) !== key(name) && isKindOf(s, e.name, name) : e.supertypes.some((n) => key(n) === key(name))) out.push(e.name);
  }
  return out;
});

/**
 * An entity's explicit attributes in STEP physical-file order: its supertypes' first, from the root down, then its own. Each `{ name, entity, optional, type, derived }`: `entity` declares it; `derived` is true where a subtype on the way down redeclares it as derived, a place that still stands in the file and holds `*`. An explicit attribute redeclared explicit keeps its place, with the type and OPTIONAL of the redeclaration. A redeclaration `SELF\X.a` is of the `a` X declares or inherits, so two supertypes may each give an `a`. Undefined for a name that is no entity.
 * ponytail: several supertypes are taken depth first, left to right, each once, as one instance of the entity; that this is Part 21's order for several supertypes is not checked against any file, since no IFC schema has an entity with two.
 */
export const attributes = memo((s, name) => {
  const e = s.entities.get(key(name));
  if (!e) return undefined;
  const out = [], seen = new Set();
  const at = ({ name, redeclares }) => out.find((a) => key(a.name) === key(name) && isKindOf(s, redeclares.entity, a.entity));
  const visit = (e) => {
    if (seen.has(e)) return;
    seen.add(e);
    for (const n of e.supertypes) visit(s.entities.get(key(n)));
    for (const a of e.attributes) {
      if (a.redeclares) { if (at(a)) Object.assign(at(a), { optional: a.optional, type: a.type }); }
      else out.push({ name: a.name, entity: e.name, optional: a.optional, type: a.type, derived: false });
    }
    for (const d of e.derived) if (d.redeclares && at(d)) at(d).derived = true;
  };
  visit(e);
  return out;
});

/**
 * What a type finally is, through its chain of defined types: `{ kind: 'enumeration', name, items, chain }` with the items' names, `{ kind: 'select', name, members, flat, chain }` with its members and, in `flat`, every member a select inside it holds, selects left out, each once; `{ kind: 'entity', name, chain }`; or a simple type or an aggregate as data (see `schema`) with its `chain`. `chain` is the names of the defined types walked through, from the one asked; empty when the name asked is itself the enumeration, the select or the entity. Undefined for a name that is not declared. Any case finds it. `type` is a name, or a type as data, as `attributes` and `schema` give one: a named type is resolved by its name, any other answers itself with an empty `chain`.
 */
export const resolve = memo((s, name) => {
  if (typeof name !== 'string') {
    if (typeof name?.kind !== 'string') throw new TypeError('a type is a name or a type as data');
    return name.kind === 'named' ? resolve(s, name.name) : freeze({ ...name, chain: [] });
  }
  const chain = [];
  for (let n = name; ;) {
    const t = s.types.get(key(n));
    if (!t) { const e = s.entities.get(key(n)); return e ? { kind: 'entity', name: e.name, chain } : undefined; }
    if (t.kind === 'enumeration') return { kind: 'enumeration', name: t.name, items: t.items.map((i) => i.name), chain };
    if (t.kind === 'select') {
      const flat = [], seen = new Set();
      const walk = (t) => {
        for (const m of t.members) {
          if (seen.has(key(m))) continue;
          seen.add(key(m));
          const x = s.types.get(key(m));
          if (x?.kind === 'select') walk(x); else flat.push(s.entities.get(key(m))?.name ?? x.name);
        }
      };
      walk(t);
      return { kind: 'select', name: t.name, members: t.members, flat, chain };
    }
    chain.push(t.name);
    if (t.underlying.kind !== 'named') return { ...t.underlying, chain };
    n = t.underlying.name;
  }
});

/** The names the writer writes, by path, and the declarations it locates. */
const names = (s) => {
  const at = new Map();
  for (const e of s.entities.values()) {
    at.set(`/${e.name}`, e);
    e.attributes.forEach((a, i) => at.set(`/${e.name}/${i}`, a));
  }
  for (const t of s.types.values()) {
    at.set(`/${t.name}`, t);
    t.items?.forEach((x, i) => at.set(`/${t.name}/${i}`, x));
  }
  return at;
};

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its shared code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && v.every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const pointer = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  return path === '' || (path.startsWith('/') && !/~(?![01])/.test(path));
};
const refuse = (code, reason) => ({ ok: false, code, reason });

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function expressWriter({ claims = (location) => /\.exp$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let nodes, whole;
      try { whole = schema(bytes); nodes = names(whole); } catch (e) { return refuse('open-unreadable', e.message); }
      nodes.set('', whole);
      const find = (path) => {
        if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        return nodes.get(path) ?? refuse('edit-target-absent', `no declaration, attribute or item at ${JSON.stringify(path)}`);
      };
      return {
        ok: true,
        document: {
          locate(path) {
            const n = find(path);
            return n.ok === false ? n : { ok: true, start: n.from, end: n.to };
          },
          write(path, value) {
            if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
            const n = find(path);
            if (n.ok === false) return n;
            if (!/^\/[^/]+\/\d+$/.test(path)) return refuse('edit-unrepresentable', `${JSON.stringify(path)} is a schema or a declaration: located, not written`);
            if (value === n.name) return { ok: true, edit: { start: n.from, end: n.to, bytes: Uint8Array.prototype.slice.call(bytes, n.from, n.to) } };
            if (typeof value !== 'string' || !NAME.test(value) || RESERVED.has(key(value))) return refuse('edit-unrepresentable', `${JSON.stringify(value)} is not an EXPRESS name`);
            if (n.redeclares) return refuse('edit-unrepresentable', `${JSON.stringify(path)} redeclares ${n.redeclares.entity}.${n.name}: rename it where it is declared`);
            // Read back: the whole schema, read again, holds the name at the same path; a name twice in a scope, or one an inverse or a redeclaration used, is refused there.
            // ponytail: a rename is not followed into the rules, formulas and functions that use the name; they are stepped over, never read.
            const o = encoder.encode(value), after = new Uint8Array(bytes.length - (n.to - n.from) + o.length);
            after.set(bytes.subarray(0, n.from));
            after.set(o, n.from);
            after.set(bytes.subarray(n.to), n.from + o.length);
            let back;
            try { back = names(schema(after)).get(path); } catch {}
            if (back?.name !== value) return refuse('edit-read-back', `${JSON.stringify(path)} would not read back as ${JSON.stringify(value)}`);
            return { ok: true, edit: { start: n.from, end: n.to, bytes: o } };
          }
        }
      };
    }
  };
}
