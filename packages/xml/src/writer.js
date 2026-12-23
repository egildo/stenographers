// Provenance's XML writer, by shape (nothing here imports Provenance), over UTF-8 XML 1.0 with namespaces, a BOM allowed: what an IDS file is written in. A path is a JSON Pointer over the element tree: a step is a child element's position among its parent's child elements, from 0, and a last step `@name` names an attribute as written; `""` is the root element. A write replaces the bytes inside an attribute's quotes or between a leaf's tags.
// Beside it `root`, the reading; `make`, a new document from plain data; and `insert`, elements put into one. The three that write spell the data, read that piece alone as it will be read in its place, and splice.
// ponytail: UTF-8 only, no DTD, only the five predefined entities.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // the BOM stays in the text and counts its 3 bytes
// XML 1.0's Char, negated: what no file may hold.
const NOT_CHAR = /[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/u;
// One token: a comment, a PI, CDATA, a DOCTYPE with no internal subset, an end tag, a start tag (quoted literals and values keep a `>` inside them from closing it), text.
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[ \t\r\n]+([^ \t\r\n>["']+)(?:[ \t\r\n]+(?:SYSTEM|PUBLIC[ \t\r\n]+(?:"[-\w \r\n'()+,./:=?;!*#@$%]*"|'[-\w \r\n()+,./:=?;!*#@$%]*'))[ \t\r\n]+(?:"[^"]*"|'[^']*'))?[ \t\r\n]*>|<\/([^ \t\r\n>]+)[ \t\r\n]*>|<([^ \t\r\n/>!?="'<&]+)((?:[ \t\r\n]+[^ \t\r\n=/>"'<&]+[ \t\r\n]*=[ \t\r\n]*(?:"[^"]*"|'[^']*'))*)[ \t\r\n]*(\/?)>|[^<]+/y;
// XML's name characters, as a QName of Namespaces in XML 1.0: one colon at most, never first or last.
const START = 'A-Z_a-z\\xC0-\\xD6\\xD8-\\xF6\\xF8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}';
const NCNAME = `[${START}][${START}.0-9\\xB7\\u0300-\\u036F\\u203F\\u2040-]*`;
const QNAME = new RegExp(`^(?:${NCNAME}:)?${NCNAME}$`, 'u');
const DECLARATION = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])(1\.[0-9]+)\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])([A-Za-z][\w.-]*)\3)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\5)?[ \t\r\n]*\?>$/;
const ATTRIBUTE = /[ \t\r\n]+([^ \t\r\n=]+)[ \t\r\n]*=[ \t\r\n]*(["'])(.*?)\2/gs;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const XML = 'http://www.w3.org/XML/1998/namespace', XMLNS = 'http://www.w3.org/2000/xmlns/';
/** The prefixes in scope at an element: `get` answers one's namespace. A scope holds its own declarations and a link to the scope above, so a declaration is kept once, however much is nested in it. */
class Scope {
  constructor(up, known = new Map()) { this.up = up; this.depth = up ? up.depth + 1 : 0; this.known = known; }
  get(prefix) {
    let s = this;
    while (s && !s.known.has(prefix)) s = s.up;
    const uri = s?.known.get(prefix);
    if (s) this.known.set(prefix, uri); // kept where it was asked, so the elements of one scope walk the chain once
    return uri;
  }
}
const NO_SCOPE = new Scope(undefined, new Map([['', undefined], ['xml', XML]]));
// The longest chain of scopes `get` walks. libxml2 reads no element nested deeper than this unless told to.
const NESTED = 256;

const lines = (s) => s.replace(/\r\n?/g, '\n');
const unescape = (s) => s.replace(/&(?:#(\d+);|#x([\da-fA-F]+);|([^&;<\s]+);)?/g, (m, d, x, name) => {
  if (name !== undefined && Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
  if (m === '&') throw new SyntaxError('a bare & is not a reference');
  const c = d ? parseInt(d, 10) : x ? parseInt(x, 16) : NaN;
  const ch = c <= 0x10ffff ? String.fromCodePoint(c) : '';
  if (!ch || NOT_CHAR.test(ch)) throw new SyntaxError(`${m} is not a reference XML 1.0 reads without a DTD`);
  return ch;
});
const attributeValue = (s) => {
  if (s.includes('<')) throw new SyntaxError('an attribute value holds <');
  return unescape(lines(s).replace(/[\t\n]/g, ' '));
};

/**
 * The root element of an XML file, read as the writer reads it. Each element is plain data: `name` as written, `ns` and `local` resolved (`ns` null in no namespace), `path` its writer path, `from` and `to` the bytes of the whole element, `attributes` by name as written (xmlns and xmlns:* left out), each `{ value, path, from, to }`, its value normalized and unescaped and its span inside the quotes, `scope` the prefixes in scope, by `scope.get(prefix)` (`''` the default namespace), `children` its child elements, `content` the bytes between its tags (null for `<a/>`), and `text` a leaf's text, unescaped, CRLF and CR read as LF ('' for `<a/>`, undefined when it has child elements). Offsets are byte offsets into the bytes given, a BOM counted.
 * Throws a SyntaxError on bytes it does not read.
 * @param {Uint8Array} bytes
 */
export function root(bytes) {
  let text;
  try { text = decoder.decode(bytes); } catch { throw new SyntaxError('the file is not UTF-8'); }
  return parse(text, NO_SCOPE, bytes.length);
}
/** The root element of a text: a file's, of `size` bytes, or a piece about to go into one, read in the scope of the place it goes to. */
function parse(text, scope = NO_SCOPE, size) {
  const bad = NOT_CHAR.exec(text);
  if (bad) throw new SyntaxError(`U+${bad[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} at character ${bad.index} is a character XML 1.0 does not allow`);
  let i = text.startsWith('﻿') ? 1 : 0, i0 = 0, b = 0;
  // The byte offset of a character's, each half of a surrogate pair two bytes. Counted forward only: the scan meets the offsets it keeps in increasing order.
  const at = (k) => { for (; i0 < k; i0++) { const c = text.charCodeAt(i0); b += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c < 0xe000) ? 2 : 3; } return b; };
  const stack = [];
  let top, doctype = false;
  for (const start = i; i < text.length;) {
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(text);
    if (!m) throw new SyntaxError(text.startsWith('<!DOCTYPE', i) ? 'a DOCTYPE with an internal subset, a DTD, is not read, nor one not well-formed: a name, then SYSTEM or PUBLIC with its literals, or neither' : `unreadable markup at character ${i}`);
    const [t, doctypeName, endName, name, attrs, empty] = m, s = i, parent = stack.at(-1);
    i = TOKEN.lastIndex;
    if (t.startsWith('<?')) {
      const target = /^<\?([^ \t\r\n?]+)(?:[ \t\r\n]|\?>$)/.exec(t)?.[1];
      if (!target || !QNAME.test(target) || target.includes(':')) throw new SyntaxError(`a PI at character ${s} has no target, or not a name`);
      if (target !== 'xml') {
        if (target.toLowerCase() === 'xml') throw new SyntaxError(`<?${target} is a target XML reserves`);
        continue;
      }
      if (s !== start) throw new SyntaxError('the XML declaration is not at the start');
      const d = DECLARATION.exec(t);
      if (!d) throw new SyntaxError('the XML declaration is not well-formed: version, then encoding, then standalone yes or no');
      if (d[2] !== '1.0') throw new SyntaxError('not XML 1.0');
      if (d[4] !== undefined && d[4].toLowerCase() !== 'utf-8') throw new SyntaxError(`encoding ${d[4]} is not read, only UTF-8`);
    } else if (t.startsWith('<!--')) {
      const body = t.slice(4, -3);
      if (body.includes('--') || body.endsWith('-')) throw new SyntaxError(`a comment at character ${s} holds --`);
    } else if (doctypeName !== undefined) {
      if (top || doctype) throw new SyntaxError('a DOCTYPE stands only once, before the root element');
      if (!QNAME.test(doctypeName)) throw new SyntaxError(`a DOCTYPE of ${doctypeName}, which is not a name`);
      doctype = true;
    } else if (t.startsWith('<![CDATA[')) {
      if (!parent) throw new SyntaxError('CDATA outside the root');
      if (parent.text !== undefined) parent.text += lines(t.slice(9, -3));
    } else if (endName !== undefined) {
      if (parent?.name !== endName) throw new SyntaxError(`</${endName}> closes ${parent ? `<${parent.name}>` : 'nothing'}`);
      parent.content.to = at(s);
      parent.to = at(i);
      stack.pop();
    } else if (name !== undefined) {
      if (!parent && top) throw new SyntaxError('a second root element');
      if (!QNAME.test(name)) throw new SyntaxError(`<${name}> is not a name`);
      const above = parent?.scope ?? scope;
      const e = { name, ns: null, local: '', path: parent ? `${parent.path}/${parent.children.length}` : '', from: at(s), to: 0, attributes: new Map(), scope: above, children: [], content: null, text: '' };
      const base = s + 1 + name.length, seen = new Set();
      for (const a of attrs.matchAll(ATTRIBUTE)) {
        const [whole, n, , raw] = a, end = base + a.index + whole.length - 1;
        if (!QNAME.test(n)) throw new SyntaxError(`<${name}> has ${n}, which is not a name`);
        if (seen.has(n)) throw new SyntaxError(`<${name}> has ${n} twice`);
        seen.add(n);
        if (n === 'xmlns' || n.startsWith('xmlns:')) {
          const p = n.slice(6), uri = attributeValue(raw);
          if (p === 'xmlns' || (p === 'xml') !== (uri === XML) || uri === XMLNS || (p && !uri)) throw new SyntaxError(`${n}="${uri}" is a declaration Namespaces in XML 1.0 forbids`);
          if (e.scope === above) e.scope = new Scope(above);
          e.scope.known.set(p, uri);
        } else {
          e.attributes.set(n, { value: attributeValue(raw), path: `${e.path}/@${n}`, from: at(end - raw.length), to: at(end) });
        }
      }
      if (e.scope.depth > NESTED) throw new SyntaxError(`namespace declarations nested more than ${NESTED} deep`);
      const k = name.indexOf(':'), uri = e.scope.get(k < 0 ? '' : name.slice(0, k));
      if (k >= 0 && uri === undefined) throw new SyntaxError(`the prefix of <${name}> is not declared`);
      [e.ns, e.local] = [uri || null, name.slice(k + 1)];
      const expanded = new Set();
      for (const n of e.attributes.keys()) {
        const j = n.indexOf(':');
        if (j < 0) continue;
        const u = e.scope.get(n.slice(0, j));
        if (u === undefined) throw new SyntaxError(`the prefix of ${n} is not declared`);
        if (expanded.has(`${u} ${n.slice(j + 1)}`)) throw new SyntaxError(`<${name}> has ${n} twice, under another prefix`);
        expanded.add(`${u} ${n.slice(j + 1)}`);
      }
      // An element with a child element has no text: mixed content is read without its text.
      if (parent) { parent.children.push(e); parent.text = undefined; } else top = e;
      if (empty) e.to = at(i);
      else { e.content = { from: at(i), to: 0 }; stack.push(e); }
    } else if (!parent) {
      if (/[^ \t\r\n]/.test(t)) throw new SyntaxError('text outside the root element');
    } else {
      if (t.includes(']]>')) throw new SyntaxError(`]]> in text at character ${s}`);
      // Mixed content is read too, so its references are checked, and dropped.
      const v = unescape(lines(t));
      if (parent.text !== undefined) parent.text += v;
    }
  }
  if (stack.length) throw new SyntaxError(`<${stack.at(-1).name}> is not closed`);
  if (!top) throw new SyntaxError('no root element');
  // Every offset kept is a part of this one count: right to the last byte, or none is to be spliced at.
  if (size !== undefined && at(text.length) !== size) throw new SyntaxError(`${size} bytes, counted as ${at(text.length)}`);
  return top;
}

/** The element or attribute at a path, or undefined. A node's own path is the one asked, so a step that is no position (`01`, `length`) finds none. */
const find = (top, path) => {
  let n = top;
  for (const step of path.split('/').slice(1)) n = step.startsWith('@') ? n?.attributes?.get(step.slice(1)) : n?.children?.[step];
  return n?.path === path ? n : undefined;
};
const lineEnd = (bytes) => /\r\n|\n|\r/.exec(decoder.decode(bytes))?.[0] ?? '\n';

// How a value is spelled: an attribute's inside its quote, a text with an LF as the file's line ending. A CR goes before the LF, so the line ending is not escaped again.
const ESCAPE = { '&': '&amp;', '<': '&lt;', '"': '&quot;', "'": '&apos;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;' };
const quoted = (s, quote) => s.replace(/[&<\t\n\r]/g, (c) => ESCAPE[c]).replaceAll(quote, ESCAPE[quote]);
const texted = (s, eol) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll(']]>', ']]&gt;').replaceAll('\r', '&#13;').replaceAll('\n', eol);

// An element made from plain data, `{ name, attributes, children }`, as one line of markup: attributes in their order, an element with no children written `<a/>`. Refused: a TypeError for what is not of those types, a RangeError for what XML 1.0 cannot hold.
// ponytail: recursion, so a tree some thousands deep meets the stack's limit, itself a RangeError; a BCF is a few levels deep.
const chars = (s, what) => {
  if (!s.isWellFormed()) throw new RangeError(`${what} holds a lone surrogate, which UTF-8 does not write`);
  const bad = NOT_CHAR.exec(s);
  if (bad) throw new RangeError(`${what} holds U+${bad[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}, a character XML 1.0 does not allow`);
};
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function markup(e, eol) {
  if (!isObject(e) || typeof e.name !== 'string') throw new TypeError('an element is an object { name, attributes, children }, its name a string');
  const { name, attributes = {}, children = [] } = e;
  if (!QNAME.test(name)) throw new RangeError(`${JSON.stringify(name)} is not a name XML writes: a QName`);
  // A plain object, every key its own, enumerable and a string: a Map, a Date or an inherited key would be dropped unseen.
  const plain = isObject(attributes) && [Object.prototype, null].includes(Object.getPrototypeOf(attributes)) && Reflect.ownKeys(attributes).length === Object.keys(attributes).length;
  if (!plain) throw new TypeError(`the attributes of <${name}> are a plain object, a name to each value`);
  if (!Array.isArray(children)) throw new TypeError(`the children of <${name}> are an array of strings and elements`);
  let s = `<${name}`;
  for (const [n, v] of Object.entries(attributes)) {
    if (!QNAME.test(n)) throw new RangeError(`<${name}> has ${JSON.stringify(n)}, which is not a name XML writes: a QName`);
    if (typeof v !== 'string') throw new TypeError(`the attribute ${n} of <${name}> is a string, not ${typeof v}`);
    chars(v, `the attribute ${n} of <${name}>`);
    s += ` ${n}="${quoted(v, '"')}"`;
  }
  if (!children.length) return `${s}/>`;
  s += '>';
  // Adjacent strings are one text, escaped whole: `]]` and `>` given apart are `]]>` together.
  let t = '';
  const flush = () => {
    chars(t, `the text of <${name}>`);
    s += texted(t, eol);
    t = '';
  };
  for (const c of children) {
    if (typeof c === 'string') { t += c; continue; }
    flush();
    s += markup(c, eol);
  }
  flush();
  return `${s}</${name}>`;
}
/** An element as `root` read it is the element given: its name, attributes, namespace declarations, child elements, and a leaf's text. Mixed content's text is not read, so not compared. */
const same = (g, e) => {
  const all = Object.entries(g.attributes ?? {}), kids = (g.children ?? []).filter((c) => typeof c !== 'string');
  const declares = (n) => n === 'xmlns' || n.startsWith('xmlns:'), attrs = all.filter(([n]) => !declares(n));
  return e.name === g.name && attrs.length === e.attributes.size && attrs.every(([n, v]) => e.attributes.get(n)?.value === v)
    && all.every(([n, v]) => !declares(n) || e.scope.get(n.slice(6)) === v)
    && kids.length === e.children.length && (kids.length > 0 || e.text === (g.children ?? []).join(''))
    && kids.every((c, i) => same(c, e.children[i]));
};
/** `x`, the markup of `elements`, once it reads as them between the tags of an element in `scope`. It opens no tag it does not close, so what follows it reads as before. */
const proved = (x, elements, scope) => {
  let kids;
  try { kids = parse(`<x>${x}</x>`, scope).children; } catch (e) { throw new RangeError(`it would not read: ${e.message}`); }
  if (kids.length !== elements.length || !elements.every((g, i) => same(g, kids[i]))) throw new RangeError('it would not read back as the data given');
  return x;
};

/**
 * A new XML document from plain data: the declaration `<?xml version="1.0" encoding="UTF-8"?>`, an LF, and the element on one line, in UTF-8 with no BOM. The same data gives the same bytes.
 * The element is read again before it is given, and refused when it would not read as the data given.
 * Throws a TypeError for what is not `{ name: string, attributes?: { [name]: string }, children?: (string | element)[] }`, a RangeError for a name that is no QName, a character XML 1.0 does not
 * allow or a lone surrogate, and what `root` refuses: an undeclared prefix, an attribute twice under two prefixes, a declaration Namespaces in XML 1.0 forbids.
 * @param {{ name: string, attributes?: Record<string, string>, children?: (string | object)[] }} element
 * @returns {Uint8Array}
 */
export function make(element) {
  return encoder.encode(`<?xml version="1.0" encoding="UTF-8"?>\n${proved(markup(element, '\n'), [element], NO_SCOPE)}`);
}

/**
 * New elements put into a document, as children of the element at `path` (the writer's path), from position `at` among its child elements (its last unless given): one insertion of bytes,
 * every other byte kept, each element on one line in the file's line ending. A list gives the bytes its elements would, put in one after the other; an empty one changes nothing.
 * Put before a child element, each is followed by the whitespace that stands before that child; put after the last, preceded by the whitespace before the last; into an element with no
 * child elements, at the start of its content, with none. Into `<a/>`, which has no content, the one byte `/` is replaced: `<a/>` becomes `<a>…</a>`. Their prefixes are those in scope
 * where they go, and they are read again in that scope before the document is given.
 * Throws a SyntaxError for bytes `root` does not read; a TypeError as `make` does, or for bytes not a Uint8Array or a path not a string; a RangeError as `make` does, for a path to no
 * element, a position past the last, or a leaf holding text (it would become mixed content).
 * @param {Uint8Array} bytes
 * @param {string} path
 * @param {{ name: string, attributes?: Record<string, string>, children?: (string | object)[] } | object[]} element one, or a list
 * @param {number} [at]
 * @returns {Uint8Array} the whole document, new bytes
 */
export function insert(bytes, path, element, at) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('the document is a Uint8Array');
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  const parent = find(root(bytes), path);
  if (!parent?.children) throw new RangeError(`no element at ${JSON.stringify(path)}`);
  const kids = parent.children, n = kids.length;
  at ??= n;
  if (!Number.isInteger(at) || at < 0 || at > n) throw new RangeError(`${at} is no position among the ${n} child elements of ${JSON.stringify(path)}`);
  if (!n && /[^ \t\r\n]/.test(parent.text)) throw new RangeError(`${JSON.stringify(path)} holds text: an element there would make it mixed content`);
  const elements = Array.isArray(element) ? [...element] : [element], eol = lineEnd(bytes), next = kids[at], last = kids[n - 1];
  // The whitespace that stands before a byte offset: ASCII, so bytes and characters agree.
  const ws = (i) => { let j = i; while (j > 0 && [0x20, 0x09, 0x0a, 0x0d].includes(bytes[j - 1])) j--; return decoder.decode(bytes.subarray(j, i)); };
  const [from, before, after] = next ? [next.from, '', ws(next.from)] : last ? [last.to, ws(last.from), ''] : [parent.content?.from ?? parent.to - 2, '', ''];
  const x = proved(elements.map((e) => before + markup(e, eol) + after).join(''), elements, parent.scope);
  if (!x) return new Uint8Array(bytes);
  // Between two tags, or in place of the `/` of `<a/>`: the bytes there say so, whatever was counted.
  if (next ? bytes[from] !== 0x3c : parent.content ? bytes[from - 1] !== 0x3e : bytes[from] !== 0x2f || bytes[from + 1] !== 0x3e) throw new RangeError(`byte ${from} is not where an element can go`);
  const [to, add] = parent.content ? [from, x] : [from + 1, `>${x}</${parent.name}`];
  const o = encoder.encode(add), out = new Uint8Array(bytes.length - (to - from) + o.length);
  out.set(bytes.subarray(0, from));
  out.set(o, from);
  out.set(bytes.subarray(to), from + o.length);
  return out;
}

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its shared code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const pointer = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  return path === '' || (path.startsWith('/') && !/~(?![01])/.test(path));
};
const refuse = (code, reason) => ({ ok: false, code, reason });

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function xmlWriter({ claims = (location) => /\.(xml|ids)$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let top;
      try { top = root(bytes); } catch (e) { return refuse('open-unreadable', e.message); }
      const eol = lineEnd(bytes);
      // ponytail: a position names an element while a session lasts; `shifted`, or a key, is the next version, as step says of instance numbers.
      const node = (path) => {
        if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        return find(top, path) ?? refuse('edit-target-absent', `no element or attribute at ${JSON.stringify(path)}`);
      };
      return {
        ok: true,
        document: {
          locate(path) {
            const n = node(path);
            return n.ok === false ? n : { ok: true, start: n.from, end: n.to };
          },
          write(path, value) {
            if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
            const n = node(path);
            if (n.ok === false) return n;
            if (typeof value !== 'string') return refuse('edit-unrepresentable', 'a value in XML is a string');
            const element = 'children' in n;
            if (element && n.children.length) return refuse('edit-unrepresentable', `${JSON.stringify(path)} has child elements: located, not written`);
            if (element && !n.content) return refuse('edit-unrepresentable', `${JSON.stringify(path)} is written <a/>: its text would rewrite its tag`);
            const { from: start, to: end } = element ? n.content : n, old = element ? n.text : n.value;
            if (value === old) return { ok: true, edit: { start, end, bytes: new Uint8Array(bytes.subarray(start, end)) } };
            // ponytail: a leaf holding a comment, CDATA or a PI is located, and written only with its own value.
            if (element && bytes.subarray(start, end).includes(0x3c)) return refuse('edit-unrepresentable', `${JSON.stringify(path)} holds a comment, CDATA or a PI: written, its markup would be lost`);
            if (NOT_CHAR.test(value)) return refuse('edit-unrepresentable', 'the value holds a character XML 1.0 does not allow');
            // Read back in one tag, with the delimiters that stand at each end of it. The old bytes prove the place: they hold the old value. The new prove the piece: they hold the new one, and
            // no closing delimiter, so the reader leaves them where it left the old ones and what follows reads as before.
            const reads = (s) => (element ? parse(`<a${s}/a>`).text : parse(`<a a=${s}/>`).attributes.get('a').value);
            try {
              const was = decoder.decode(bytes.subarray(start - 1, end + 1)), open = was[0], close = was.at(-1), out = element ? texted(value, eol) : quoted(value, open);
              if (reads(was) === old && !out.includes(close) && reads(open + out + close) === value) return { ok: true, edit: { start, end, bytes: encoder.encode(out) } };
            } catch {}
            return refuse('edit-read-back', `${JSON.stringify(path)} would not read back as the value given`);
          }
        }
      };
    }
  };
}
