// The STEP stenographer. A STEP file is ISO 10303-21, the text an IFC model is written in: one `DATA;` section of instances, `#12=KEYWORD(attribute, …);`, with spaces, line breaks and `/* comments */` allowed between any two tokens. The grain is the value: a write replaces one token and no other byte, spelled as IfcOpenShell spells it, so a file it wrote is written again by it with nothing changed. An instance is added or removed whole. Whether what a reference names is there is the caller's, who alone sees every staged edit.

// The bytes are read one character each, so an index is a byte offset, and go back by the decoder's own inverse: `latin1` is windows-1252 to the platform, one to one over the 256 bytes. What is newly spelled is ASCII.
const latin = new TextDecoder('latin1');
const PAGE = latin.decode(Uint8Array.from({ length: 256 }, (_, i) => i)); // a byte's character
const raw = (text) => {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < out.length; i++) { const c = text.charCodeAt(i); out[i] = c < 128 ? c : PAGE.indexOf(text[i]); }
  return out;
};
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true }); // a string's own bytes: U+FEFF first in one is a character of it, not a file's mark

const REFERENCE = /#\d+/y;
const REAL = /[+-]?\d+\.\d*(?:E[+-]?\d+)?/y;
const INTEGER = /[+-]?\d+/y;
const ENUMERATION = /\.[A-Z_][A-Z0-9_]*\./y;
const KEYWORD = /!?[A-Za-z_][A-Za-z0-9_]*/y;
const WORD = /[A-Za-z0-9_-]+/y;
const NAME = /^[A-Z_][A-Z0-9_]*$/;
const INDEX = /^(0|[1-9]\d*)$/;
const DEEP = 500; // how far values nest: far past any use, and well inside what a call stack holds

/** A string's value from the text between its quotes. `\S\` is read as ISO 8859-1 whatever page `\P.\` names. */
const unescaped = (s) => s.replace(/''|\\\\|\\S\\([\s\S])|\\X\\([0-9A-F]{2})|\\X2\\((?:[0-9A-F]{4})+)\\X0\\|\\X4\\((?:[0-9A-F]{8})+)\\X0\\|\\P[A-I]\\/g, (m, s, x, x2, x4) => {
  if (m === "''") return "'";
  if (m === '\\\\') return '\\';
  if (s !== undefined) return String.fromCharCode(s.charCodeAt(0) + 128);
  if (x !== undefined) return String.fromCharCode(parseInt(x, 16));
  if (x2 !== undefined) return x2.match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
  if (x4 !== undefined) return x4.match(/.{8}/g).map((h) => (parseInt(h, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(h, 16)) : '�')).join('');
  return '';
});

/**
 * The instances of a STEP file, in the file's order: the reading the writer itself uses. Each has its `number`, its `keyword`, its span (`from` at `#`, `to` after `;`) and its `attributes`, made when first asked for; a complex instance (`#1=(A(…)B(…));`) has a span and neither keyword nor attributes. A value has a `kind` (`unset`, `derived`, `enumeration`, `real`, `integer`, `string`, `binary`, `reference`, `list` with `members`, `typed` with `keyword` and `inner`), its span, its `source` (its bytes as written) and its `value`, decoded when asked for: `$` null, `.T.` and `.F.` booleans, any other enumeration its name, a real a number, an integer a bigint, a string a string, a reference a Map of one entry, `#` to its number, a list an array, a typed value a Map of one entry; a derived value (`*`), a binary, and anything holding one have no value. Throws a SyntaxError on text that is not one `DATA;` section of instances.
 * @param {Uint8Array} bytes
 */
export function instances(bytes) {
  return [...parse(bytes).byNumber.values()];
}

/** The instances by number, in the file's order, `end`, the offset of the `ENDSEC` that closes `DATA;`, and the text. */
function parse(bytes) {
  const text = latin.decode(bytes);
  const fail = (what, at) => { throw new SyntaxError(`${what}, at byte ${at}`); };
  // The number a reference token names. One past what a double holds exactly would be read as its neighbour, and is refused.
  const numbered = (from, to) => {
    const n = Number(text.slice(from + 1, to));
    if (n > Number.MAX_SAFE_INTEGER) fail(`${text.slice(from, to)}, a number past ${Number.MAX_SAFE_INTEGER}`, from);
    return n;
  };
  const past = (re, i) => { re.lastIndex = i; return re.test(text) ? re.lastIndex : 0; }; // the offset after a token at i, or 0
  const read = (n) => {
    switch (n.kind) {
      case 'unset': return null;
      case 'enumeration': { const s = text.slice(n.from + 1, n.to - 1); return s === 'T' ? true : s === 'F' ? false : s; }
      case 'real': return Number(n.source);
      case 'integer': return BigInt(n.source);
      case 'string': return unescaped(utf8.decode(bytes.subarray(n.from + 1, n.to - 1)));
      case 'reference': return new Map([['#', Number(text.slice(n.from + 1, n.to))]]);
      case 'list': { const v = n.members.map(read); return v.includes(undefined) ? undefined : v; }
      case 'typed': { const v = read(n.inner); return v === undefined ? undefined : new Map([[n.keyword, v]]); }
    }
  };
  class Node {
    constructor(kind, from, to) { this.kind = kind; this.from = from; this.to = to; }
    get value() { return read(this); }
    get source() { return text.slice(this.from, this.to); }
  }
  // One grammar, used twice. The whole file is walked first, so what does not read is refused here, and no value is kept: each is the one `walked`. An instance's values are made when they are asked for.
  let making = false;
  const walked = { to: 0 };
  const node = (kind, from, to) => { if (making) return new Node(kind, from, to); walked.to = to; return walked; };
  class Instance {
    #at; #attributes;
    constructor(number, keyword, from, to, at) { this.number = number; this.keyword = keyword; this.from = from; this.to = to; this.#at = at; }
    get attributes() { return this.#at && (this.#attributes ??= value(this.#at).members); }
  }
  // The offset of the next token: spaces, line breaks and comments passed over.
  const skip = (i) => {
    for (;;) {
      const c = text.charCodeAt(i);
      if (c <= 32) i++;
      else if (c === 47 && text.charCodeAt(i + 1) === 42) { const end = text.indexOf('*/', i + 2); if (end < 0) fail('a comment left open', i); i = end + 2; }
      else return i;
    }
  };
  // The offset after the string or binary that opens at i; a quote doubled is inside it.
  const quoted = (i, q) => {
    for (let j = i + 1; ; j++) {
      j = text.indexOf(q, j);
      if (j < 0) fail('a string left open', i);
      if (text[j + 1] !== q) return j + 1;
      j++;
    }
  };
  const value = (i, depth = 0) => {
    if (depth > DEEP) fail(`a value nested over ${DEEP} deep`, i);
    const c = text[i];
    if (c === '$') return node('unset', i, i + 1);
    if (c === '*') return node('derived', i, i + 1);
    if (c === "'") return node('string', i, quoted(i, "'"));
    if (c === '"') return node('binary', i, quoted(i, '"'));
    if (c === '(') {
      const members = [];
      let j = skip(i + 1);
      for (let first = true; text[j] !== ')'; first = false) {
        if (!first) { if (text[j] !== ',') fail('a list left open', i); j = skip(j + 1); }
        const m = value(j, depth + 1);
        if (making) members.push(m);
        j = skip(m.to);
      }
      const n = node('list', i, j + 1);
      if (making) n.members = members.slice(); // cut to size: an array that grew keeps room for many more, and most lists hold two or three
      return n;
    }
    let j;
    if ((j = past(REFERENCE, i))) { if (j - i > 16) numbered(i, j); return node('reference', i, j); }
    if ((j = past(ENUMERATION, i))) return node('enumeration', i, j);
    if ((j = past(REAL, i))) return node('real', i, j);
    if ((j = past(INTEGER, i))) return node('integer', i, j);
    if (!(j = past(KEYWORD, i))) fail('no value', i);
    const keyword = text.slice(i, j);
    j = skip(j);
    if (text[j] !== '(') fail('a keyword with no value', i);
    const inner = value(skip(j + 1), depth + 1);
    j = skip(inner.to);
    if (text[j] !== ')') fail('a typed value holds one value', i);
    const n = node('typed', i, j + 1);
    if (making) { n.keyword = keyword; n.inner = inner; }
    return n;
  };
  // The offset after the next `DATA;`, from i on, or -1: strings and comments are passed over, so a header may say DATA.
  const section = (i) => {
    for (;;) {
      i = skip(i);
      if (i >= text.length) return -1;
      if (text[i] === "'" || text[i] === '"') { i = quoted(i, text[i]); continue; }
      const j = past(WORD, i);
      if (j && text.slice(i, j) === 'DATA' && text[skip(j)] === ';') return skip(j) + 1;
      i = j || i + 1;
    }
  };

  let i = section(0);
  if (i < 0) fail('no DATA; section', 0);
  const byNumber = new Map();
  for (;;) {
    i = skip(i);
    const close = past(WORD, i);
    if (text.slice(i, close) === 'ENDSEC') {
      if (text[skip(close)] !== ';') fail('a DATA; section left open', i);
      break;
    }
    const from = i;
    if (!(i = past(REFERENCE, from))) fail('no instance', from);
    const number = numbered(from, i);
    if (byNumber.has(number)) fail(`#${number} names two instances`, from);
    i = skip(i);
    if (text[i] !== '=') fail('an instance number with no =', from);
    i = skip(i + 1);
    let keyword, list;
    if (text[i] === '(') {
      // A complex instance: read to its closing parenthesis, located and not entered.
      let depth = 0;
      do {
        i = skip(i);
        const c = text[i];
        if (c === undefined) fail('an instance left open', from);
        if (c === "'" || c === '"') { i = quoted(i, c); continue; }
        if (c === '(') depth++; else if (c === ')') depth--;
        i++;
      } while (depth > 0);
    } else {
      const j = past(KEYWORD, i);
      if (!j) fail('an instance with no keyword', from);
      keyword = text.slice(i, j);
      list = skip(j);
      if (text[list] !== '(') fail('an instance with no attributes', from);
      i = value(list).to;
    }
    i = skip(i);
    if (text[i] !== ';') fail('an instance left open', from);
    byNumber.set(number, new Instance(number, keyword, from, ++i, list));
  }
  const end = i;
  if (section(i) >= 0) fail('a second DATA; section', i);
  making = true;
  return { byNumber, end, text };
}

/** The 17 significant digits of a positive double and its decimal exponent, as C's `%.17g` rounds them: JavaScript's own, but where the double lies half way, which JavaScript rounds up and C to the even digit. */
const digits = (x) => {
  const [m, X] = x.toExponential(16).split('e'), d = m.replace('.', '');
  return [d[16] % 2 && /^.{18}50*e/.test(x.toExponential(100)) ? d.slice(0, 16) + (d[16] - 1) : d, Number(X)];
};

/** A real's bytes, as IfcOpenShell spells it: C's `%.17g`, the fraction's trailing zeros dropped and the point kept. `undefined` for an infinity or NaN. */
export const real = (x) => {
  if (!Number.isFinite(x)) return undefined;
  if (x === 0) return Object.is(x, -0) ? '-0.' : '0.';
  const [d, X] = digits(Math.abs(x)), sign = x < 0 ? '-' : '', short = d.replace(/0+$/, '');
  if (X < -4 || X >= 17) return `${sign}${short[0]}.${short.slice(1)}E${X < 0 ? '-' : '+'}${String(Math.abs(X)).padStart(2, '0')}`;
  return X < 0 ? `${sign}0.${'0'.repeat(-X - 1)}${short}` : `${sign}${d.slice(0, X + 1)}.${d.slice(X + 1).replace(/0+$/, '')}`;
};

/** A string's bytes, as IfcOpenShell spells it: printable ASCII as it is, `'` and `\` doubled, every other character in a `\X2\` run, or a `\X4\` run when one of them is beyond U+FFFF. */
export const string = (t) => {
  let out = "'", run = [];
  const flush = () => {
    if (!run.length) return;
    const wide = run.some((c) => c > 0xffff);
    out += (wide ? '\\X4\\' : '\\X2\\') + run.map((c) => c.toString(16).toUpperCase().padStart(wide ? 8 : 4, '0')).join('') + '\\X0\\';
    run = [];
  };
  for (const ch of t) {
    const c = ch.codePointAt(0);
    if (c < 0x20 || c > 0x7e) { run.push(c); continue; }
    flush();
    out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch;
  }
  flush();
  return out + "'";
};

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const steps = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  if (path === '') return [];
  if (!path.startsWith('/') || /~(?![01])/.test(path)) return undefined;
  return path.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
};
const refuse = (code, reason) => ({ ok: false, code, reason });

/** Whether a token already holds `v`, by meaning: `1.0` holds 1, an integer holds a whole number given as a number or a bigint, an enumeration holds its name, a reference its number. */
const agree = (n, v) => {
  if (isReference(v)) return n.kind === 'reference' && isNumber(v.get('#')) && BigInt(n.source.slice(1)) === BigInt(v.get('#'));
  if (Array.isArray(v)) return n.kind === 'list' && n.members.length === v.length && v.every((x, i) => agree(n.members[i], x));
  if (v instanceof Map) return n.kind === 'typed' && v.size === 1 && v.has(n.keyword) && agree(n.inner, v.get(n.keyword));
  const old = n.value;
  if (typeof v === 'number' || typeof v === 'bigint') return (n.kind === 'real' || n.kind === 'integer') && old == v && Object.is(Number(old), Number(v));
  return old === v;
};
const isReference = (v) => v instanceof Map && v.size === 1 && v.has('#');
const isNumber = (x) => (typeof x === 'number' && Number.isSafeInteger(x) && x > 0) || (typeof x === 'bigint' && x > 0n && x <= Number.MAX_SAFE_INTEGER); // an instance's number

/** A value's bytes, or the refusal. The old token decides where the value's own type cannot: a number over an integer is an integer, a string over an enumeration is an enumeration. */
const spell = (v, old) => {
  if (v === null) return '$';
  if (typeof v === 'boolean') return v ? '.T.' : '.F.';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return refuse('edit-unrepresentable', 'STEP has no infinity and no NaN');
    if (old?.kind !== 'integer') return real(v);
    return Number.isInteger(v) ? String(BigInt(v)) : refuse('edit-unrepresentable', `${v} has a fraction, and the old value is an integer`);
  }
  if (typeof v === 'bigint') return old?.kind !== 'real' ? String(v) : real(Number(v)) ?? refuse('edit-unrepresentable', 'an integer past what a real holds');
  if (typeof v === 'string') {
    if (old?.kind !== 'enumeration') return string(v);
    return NAME.test(v) ? `.${v}.` : refuse('edit-unrepresentable', `${JSON.stringify(v)} is not an enumeration's name`);
  }
  if (Array.isArray(v)) {
    const out = [];
    for (const [i, x] of v.entries()) {
      const o = old?.kind === 'list' ? old.members[i] : undefined;
      const s = o && agree(o, x) ? o.source : spell(x, o); // a member that keeps its value keeps its bytes
      if (typeof s !== 'string') return s;
      out.push(s);
    }
    return `(${out.join(',')})`;
  }
  const [[k, x]] = v.size === 1 ? v : [['']];
  if (k === '#') return isNumber(x) ? `#${BigInt(x)}` : refuse('edit-unrepresentable', 'a reference is a Map of one entry, # to a whole number from 1 that a double holds exactly');
  if (!NAME.test(k)) return refuse('edit-unrepresentable', 'a typed value is a Map of one entry whose key is a keyword');
  const s = spell(x, old?.kind === 'typed' && old.keyword === k ? old.inner : undefined);
  return typeof s === 'string' ? `${k}(${s})` : s;
};

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function stepWriter({ claims = (location) => /\.(ifc|stp|step|p21)$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let byNumber, end, text;
      try { ({ byNumber, end, text } = parse(bytes)); } catch (e) { return refuse('open-unreadable', e.message); }
      const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n'; // a new instance takes the file's first line ending
      const splice = (start, end, out) => ({ ok: true, edit: { start, end, bytes: raw(out) } });
      // A path's target (`s` its steps): the file, an instance, a value, or the refusal.
      const find = (path, s = steps(path)) => {
        if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        if (s.length === 0) return { from: 0, to: bytes.length, whole: 'the file' };
        const instance = byNumber.get(Number(s[0].slice(1)));
        if (!instance || s[0] !== `#${instance.number}`) return refuse('edit-target-absent', `no instance ${JSON.stringify(s[0])}`);
        if (s.length === 1) return { from: instance.from, to: instance.to, whole: 'an instance' };
        if (!instance.attributes) return refuse('instance-complex', `${s[0]} is a complex instance: located, not entered`);
        let n = { kind: 'list', members: instance.attributes };
        for (const step of s.slice(1)) {
          n = n.kind === 'list' && INDEX.test(step) ? n.members[Number(step)] : n.kind === 'typed' && step === n.keyword ? n.inner : undefined;
          if (!n) return refuse('edit-target-absent', `${JSON.stringify(path)} names no value`);
        }
        return n;
      };
      return {
        ok: true,
        document: {
          locate(path) {
            const t = find(path);
            return t.ok === false ? t : { ok: true, start: t.from, end: t.to };
          },
          write(path, value) {
            if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
            const t = find(path);
            if (t.ok === false) return t;
            if (t.whole) return refuse('edit-unrepresentable', `${t.whole} is located, not written: write one of its values`);
            if (agree(t, value)) return splice(t.from, t.to, t.source);
            if (t.kind === 'derived') return refuse('edit-unrepresentable', 'a derived attribute (*) holds no value of its own');
            const out = spell(value, t);
            if (typeof out !== 'string') return out;
            // Read the new bytes with the member's own reader before answering, as deep in lists as they will stand.
            let list = out, given = value, back;
            for (const _ of steps(path).slice(1)) { list = `(${list})`; given = [given]; }
            try { back = instances(raw(`DATA;#1=X${list};ENDSEC;`))[0].attributes; } catch { /* refused below */ }
            if (!back || !agree({ kind: 'list', members: back }, given)) return refuse('edit-read-back', `${out} would not read back as the value given`);
            return splice(t.from, t.to, out);
          },
          // An instance, `/#N`, written `#N=KEYWORD(…);` and the line ending before the first instance numbered higher, or before ENDSEC: where IfcOpenShell writes it. Whether the references it holds name instances that are there is the caller's.
          add(path, value) {
            if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
            const s = steps(path);
            if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
            if (s.length !== 1) {
              const t = find(path, s);
              if (t.ok !== false) return refuse('edit-target-exists', `${JSON.stringify(path)} is there already`);
              if (t.code !== 'edit-target-absent') return t;
              const up = find(path, s.slice(0, -1));
              if (up.ok === false) return up;
              if (!up.whole && up.kind !== 'list' && up.kind !== 'typed') return refuse('edit-parent-scalar', `${JSON.stringify(path)} is below a value that holds no other`);
              return refuse('edit-unrepresentable', 'only an instance is added: a list is written whole, and an instance\'s attributes are its own');
            }
            if (!/^#[1-9]\d*$/.test(s[0])) return refuse('path-malformed', `${JSON.stringify(s[0])} is not an instance's name: # and a whole number from 1`);
            if (find(path, s).ok !== false) return refuse('edit-target-exists', `${s[0]} is there already`);
            const [[keyword, attributes]] = value instanceof Map && value.size === 1 ? value : [['']];
            if (!NAME.test(keyword) || !Array.isArray(attributes)) return refuse('edit-unrepresentable', 'an instance is a Map of one entry, its keyword to the list of its attributes');
            const list = spell(attributes);
            if (typeof list !== 'string') return list;
            const out = `${s[0]}=${keyword}${list};`;
            let back;
            try { back = instances(raw(`DATA;${out}ENDSEC;`))[0]; } catch { /* refused below */ }
            if (`#${back?.number}` !== s[0] || back.keyword !== keyword || !agree({ kind: 'list', members: back.attributes }, attributes)) return refuse('edit-read-back', `${out} would not read back as the instance given`);
            let at = end;
            for (const i of byNumber.values()) if (i.number > back.number) { at = i.from; break; } // by reading order, in a file whose instances are not in number order
            return splice(at, at, out + eol);
          },
          // An instance, `/#N`, from # to ; with its line ending when it has a line of its own. Whether another instance still names it is the caller's.
          remove(path) {
            const t = find(path);
            if (t.ok === false) return t;
            if (t.whole !== 'an instance') return refuse('edit-unrepresentable', 'only an instance is removed: a list is written whole, an attribute is written $');
            let to = t.to;
            const BREAK = /\r\n|\n|\r/y;
            BREAK.lastIndex = to;
            if (/[\r\n]/.test(text[t.from - 1] ?? '') && BREAK.test(text)) to = BREAK.lastIndex;
            // Nothing to read back. The reader stands between two tokens at each end of the cut, after a `;`, a space or a closed comment and before whatever comes next, so what is left is read as it was.
            return splice(t.from, to, '');
          }
        }
      };
    }
  };
}
