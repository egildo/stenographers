// Provenance's XML writer, by shape (nothing here imports Provenance). The file is UTF-8 XML 1.0 with namespaces, a BOM allowed: the subset an IDS file (buildingSMART's Information Delivery Specification) is written in. A path is a JSON Pointer over the element tree: each step is a child element's position among its parent's child elements, from 0, and a last step `@name` names an attribute by its name as written (`/1/0/@xsi:schemaLocation`); `""` is the root element. The value at an attribute is its value; at a leaf, an element with no child elements and a start and an end tag, its text. A write is a splice of the bytes inside the attribute's quotes or between the leaf's tags, escaped in the author's quote and line ending. Bytes are counted here and nowhere else.
// ponytail: UTF-8 only, no DTD, only the five predefined entities. A name is any run of non-delimiters, not checked against XML's name characters, so a file with a bad name reads where a strict parser refuses it.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // the BOM stays in the text and counts its 3 bytes
// XML 1.0's Char, negated: what no file may hold.
const NOT_CHAR = /[^\t\n\r\x20-퟿-�\u{10000}-\u{10FFFF}]/u;
// One token: a comment, a PI, CDATA, a DOCTYPE with no internal subset, an end tag, a start tag (quoted values keep a `>` inside them from closing it), text.
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^[>]*>|<\/([^ \t\r\n>]+)[ \t\r\n]*>|<([^ \t\r\n/>!?="'<&]+)((?:[ \t\r\n]+[^ \t\r\n=/>"'<&]+[ \t\r\n]*=[ \t\r\n]*(?:"[^"]*"|'[^']*'))*)[ \t\r\n]*(\/?)>|[^<]+/y;
const ATTRIBUTE = /[ \t\r\n]+([^ \t\r\n=]+)[ \t\r\n]*=[ \t\r\n]*(["'])(.*?)\2/gsd;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const XML_NS = new Map([['xml', 'http://www.w3.org/XML/1998/namespace']]);

const lines = (s) => s.replace(/\r\n?/g, '\n');
const unescape = (s) => s.replace(/&(?:#(\d+);|#x([\da-fA-F]+);|(lt|gt|amp|quot|apos);)?/g, (m, d, x, name) => {
  if (name) return ENTITIES[name];
  const c = d ? parseInt(d, 10) : x ? parseInt(x, 16) : NaN;
  const ch = c <= 0x10ffff ? String.fromCodePoint(c) : '';
  if (!ch || NOT_CHAR.test(ch)) throw new SyntaxError(`${m || 'a bare &'} is not a reference XML 1.0 reads`);
  return ch;
});
const attributeValue = (s) => {
  if (s.includes('<')) throw new SyntaxError('an attribute value holds <');
  return unescape(lines(s).replace(/[\t\n]/g, ' '));
};

/**
 * The root element of an XML file: the reading the writer itself uses. Each element is plain data: `name` as written, `ns` and `local` resolved (`ns` null in no namespace), `path` its writer path, `from` and `to` the bytes of the whole element, `attributes` by name as written (xmlns and xmlns:* left out), each `{ value, path, from, to }` with its value normalized and unescaped and its span inside the quotes, `scope` the prefixes in scope (`''` the default namespace), `children` its child elements, `content` the bytes between its tags (null for `<a/>`), and `text` a leaf's text, unescaped, CRLF and CR read as LF ('' for `<a/>`, undefined when it has child elements). Offsets are byte offsets into the bytes given, a BOM counted.
 * Throws a SyntaxError on bytes it does not read.
 * @param {Uint8Array} bytes
 */
export function root(bytes) {
  let text;
  try { text = decoder.decode(bytes); } catch { throw new SyntaxError('the file is not UTF-8'); }
  let i = text.startsWith('﻿') ? 1 : 0, i0 = i, b = 3 * i;
  // Bytes counted forward only: the scan meets every offset it keeps in increasing order, so counting is O(n) for the file.
  const at = (k) => { b += encoder.encode(text.slice(i0, k)).length; i0 = k; return b; };
  const stack = [];
  let top;
  for (const start = i; i < text.length;) {
    TOKEN.lastIndex = i;
    const m = TOKEN.exec(text);
    if (!m) throw new SyntaxError(`unreadable markup at character ${i}`);
    const [t, endName, name, attrs, empty] = m, s = i, parent = stack.at(-1);
    i = TOKEN.lastIndex;
    if (t.startsWith('<?')) {
      if (!/^<\?xml[ \t\r\n]/.test(t)) continue;
      if (s !== start) throw new SyntaxError('the XML declaration is not at the start');
      if (!/version[ \t\r\n]*=[ \t\r\n]*(["'])1\.0\1/.test(t)) throw new SyntaxError('not XML 1.0');
      const encoding = /encoding[ \t\r\n]*=[ \t\r\n]*(["'])(.*?)\1/.exec(t)?.[2];
      if (encoding !== undefined && encoding.toLowerCase() !== 'utf-8') throw new SyntaxError(`encoding ${encoding} is not read, only UTF-8`);
    } else if (t.startsWith('<!--') || t.startsWith('<!DOCTYPE')) {
      continue;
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
      const e = { name, ns: null, local: '', path: parent ? `${parent.path}/${parent.children.length}` : '', from: at(s), to: 0, attributes: new Map(), scope: parent?.scope ?? XML_NS, children: [], content: null, text: '' };
      const base = s + 1 + name.length, seen = new Set();
      for (const a of attrs.matchAll(ATTRIBUTE)) {
        const [, n, , raw] = a;
        // ponytail: a duplicate is found by the name as written; one expanded name under two prefixes is not caught.
        if (seen.has(n)) throw new SyntaxError(`<${name}> has ${n} twice`);
        seen.add(n);
        if (n === 'xmlns' || n.startsWith('xmlns:')) {
          if (e.scope === (parent?.scope ?? XML_NS)) e.scope = new Map(e.scope);
          e.scope.set(n.slice(6), attributeValue(raw));
        } else {
          e.attributes.set(n, { value: attributeValue(raw), path: `${e.path}/@${n}`, from: at(base + a.indices[3][0]), to: at(base + a.indices[3][1]) });
        }
      }
      const k = name.indexOf(':'), uri = e.scope.get(k < 0 ? '' : name.slice(0, k));
      if (k >= 0 && uri === undefined) throw new SyntaxError(`the prefix of <${name}> is not declared`);
      [e.ns, e.local] = [uri || null, name.slice(k + 1)];
      for (const n of e.attributes.keys()) if (n.includes(':') && !e.scope.has(n.slice(0, n.indexOf(':')))) throw new SyntaxError(`the prefix of ${n} is not declared`);
      // An element with a child element has no text: mixed content is read without its text.
      if (parent) { parent.children.push(e); parent.text = undefined; } else top = e;
      if (empty) e.to = at(i);
      else { e.content = { from: at(i), to: 0 }; stack.push(e); }
    } else if (!parent) {
      if (/[^ \t\r\n]/.test(t)) throw new SyntaxError('text outside the root element');
    } else if (parent.text !== undefined) {
      parent.text += unescape(lines(t));
    }
  }
  if (stack.length) throw new SyntaxError(`<${stack.at(-1).name}> is not closed`);
  if (!top) throw new SyntaxError('no root element');
  return top;
}

/** Every element and attribute under an element, by path. */
const index = (e, into = new Map()) => {
  into.set(e.path, e);
  for (const a of e.attributes.values()) into.set(a.path, a);
  for (const c of e.children) index(c, into);
  return into;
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
export function xmlWriter({ claims = (location) => /\.(xml|ids)$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let nodes;
      try { nodes = index(root(bytes)); } catch (e) { return refuse('open-unreadable', e.message); }
      const eol = /\r\n|\n|\r/.exec(decoder.decode(bytes))?.[0] ?? '\n';
      // ponytail: a position names an element while a session lasts; `shifted`, or a key, is the next version, as step says of instance numbers.
      const find = (path) => {
        if (!pointer(path)) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        return nodes.get(path) ?? refuse('edit-target-absent', `no element or attribute at ${JSON.stringify(path)}`);
      };
      const splice = (start, end, out) => ({ ok: true, edit: { start, end, bytes: typeof out === 'string' ? encoder.encode(out) : out } });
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
            if (typeof value !== 'string') return refuse('edit-unrepresentable', 'a value in XML is a string');
            const element = 'children' in n;
            if (element && n.children.length) return refuse('edit-unrepresentable', `${JSON.stringify(path)} has child elements: located, not written`);
            if (element && !n.content) return refuse('edit-unrepresentable', `${JSON.stringify(path)} is written <a/>: its text would rewrite its tag`);
            const { from, to } = element ? n.content : n;
            if (value === (element ? n.text : n.value)) return splice(from, to, bytes.slice(from, to));
            // ponytail: a leaf holding a comment, CDATA or a PI is located, and written only with its own value.
            if (element && bytes.subarray(from, to).includes(0x3c)) return refuse('edit-unrepresentable', `${JSON.stringify(path)} holds a comment, CDATA or a PI: written, its markup would be lost`);
            if (NOT_CHAR.test(value)) return refuse('edit-unrepresentable', 'the value holds a character XML 1.0 does not allow');
            let out;
            if (element) {
              // CR before LF: a CR becomes a reference first, so the line ending written for an LF is not escaped again.
              out = value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll(']]>', ']]&gt;').replaceAll('\r', '&#13;').replaceAll('\n', eol);
            } else {
              const quote = bytes[from - 1] === 0x27 ? "'" : '"';
              const escapes = { '&': '&amp;', '<': '&lt;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;', [quote]: quote === '"' ? '&quot;' : '&apos;' };
              out = value.replace(/[&<\t\n\r"']/g, (c) => escapes[c] ?? c);
            }
            // Read back: the whole file, read again with the edit in, holds the value at the same path.
            // ponytail: a write reads the whole file again, O(n) per write; read a one-tag snippet, as step does, when files grow large.
            const o = encoder.encode(out), after = new Uint8Array(bytes.length - (to - from) + o.length);
            after.set(bytes.subarray(0, from));
            after.set(o, from);
            after.set(bytes.subarray(to), from + o.length);
            let back;
            try { back = index(root(after)).get(path); } catch {}
            if (!back || (element ? back.text : back.value) !== value) return refuse('edit-read-back', `${JSON.stringify(path)} would not read back as the value given`);
            return splice(from, to, o);
          }
        }
      };
    }
  };
}
