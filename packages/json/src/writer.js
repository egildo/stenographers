// Provenance's JSON writer, by shape (nothing here imports Provenance). The file is JSON (RFC 8259) in UTF-8, and comments and trailing commas are read too, as in a `tsconfig.json`; none is ever written, but a trailing comma already there is kept up. A path is a JSON Pointer as RFC 6901 has it. A value is a scalar, an array or a Map; an integer past the safe range is a bigint.
// The platform's `JSON.parse` judges the text, and the scan after it only finds places. An edit is proved on the smallest piece it can break, the value written or the container an entry joins or leaves: JSON's grammar has no context, so a value put in the place of a value changes the reading of nothing around it.

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // a byte order mark stays in the text, where it counts its own three bytes
const DEPTH = 500; // containers inside one another: past it a file is refused, where a recursion would meet the stack's limit
// A string, or what is left of one never closed; no failing match, so no text makes these expressions start again and again.
const STRING = '"[^"\\\\]*(?:\\\\[^][^"\\\\]*)*"?';
const COMMENT = new RegExp(`${STRING}|//[^\\r\\n]*|/\\*[^]*?(?:\\*/|($))`, 'g');
const COMMA = new RegExp(`${STRING}|[[{]\\s*,|,(?=\\s*[}\\]])`, 'g'); // a comma right after a bracket trails nothing
const SCALAR = /[^\s,\]}]+/y;
const BLANKS = /[ \t]*/y;
const INDEX = /^(0|[1-9]\d*)$/;

const breaks = (s) => /[\r\n]/.test(s);
/** Where the white space that ends at `i` begins. */
const before = (text, i) => { while (i > 0 && text.charCodeAt(i - 1) <= 32) i--; return i; };

/** The root value, `bare` (the text with each comment and the byte order mark blank, of the same length, so a place in one is a place in the other) and the comments: where each `ends` by where it starts, where it `starts` by where its last character ends. */
function read(text) {
  const ends = new Map(), starts = new Map();
  let bare = text.replace(/^\uFEFF/, ' ');
  try { JSON.parse(bare); } catch {
    bare = bare.replace(COMMENT, (m, open, at) => {
      if (m[0] === '"' || open !== undefined) return m; // a comment never closed is left for JSON.parse to refuse
      ends.set(at, at + m.length);
      starts.set(before(text, at + m.length), at);
      return m.replace(/[^\r\n]/g, ' ');
    });
    JSON.parse(bare.replace(COMMA, (m) => (m === ',' ? ' ' : m)));
  }
  let i = 0;
  const skip = () => { while (bare.charCodeAt(i) <= 32) i++; };
  const string = () => {
    const from = i;
    let escaped = false;
    for (let c; (c = bare.charCodeAt(++i)) !== 34;) if (c === 92) { escaped = true; i++; }
    i++;
    return escaped ? JSON.parse(bare.slice(from, i)) : bare.slice(from + 1, i - 1);
  };
  const scalar = () => {
    if (bare[i] === '"') return string();
    SCALAR.lastIndex = i;
    const [s] = SCALAR.exec(bare), v = JSON.parse(s);
    i += s.length;
    return /^-?\d+$/.test(s) && !Number.isSafeInteger(v) ? BigInt(s) : v;
  };
  const node = (depth) => {
    const n = { name: undefined, start: i, named: i, from: i, to: i, value: undefined, list: undefined, nodes: undefined };
    if (bare[i] !== '{' && bare[i] !== '[') n.value = scalar();
    else {
      if (depth === DEPTH) throw new SyntaxError(`more than ${DEPTH} containers inside one another, at character ${i}`);
      const list = n.list = bare[i] === '[', nodes = n.nodes = [];
      for (i++, skip(); bare[i] !== '}' && bare[i] !== ']'; skip()) {
        if (bare[i] === ',') { i++; continue; }
        const start = i, name = list ? undefined : string(), named = i;
        if (!list) { skip(); i++; skip(); } // the colon
        nodes.push(Object.assign(node(depth + 1), { name, start, named }));
      }
      i++;
      const v = list ? nodes.map((c) => c.value) : new Map(nodes.map((c) => [c.name, c.value]));
      if ((list || v.size === nodes.length) && nodes.every((c) => c.value !== undefined)) n.value = v;
    }
    n.to = i;
    return n;
  };
  skip();
  return { top: node(0), bare, ends, starts };
}

/**
 * The root value of a JSON text, comments and trailing commas read: the reading the writer itself uses. A value has its span, `from` and `to`, and its `value`: a scalar, an integer past the safe range a bigint, an array, or a Map from name to value; undefined when an object in it holds a name twice. An array or an object has `nodes`, its entries in order, and `list`, true for an array. An entry has `start`, where it begins; a member's is its name's, and it has its `name` and `named`, where the name ends. Offsets are the text's own, a byte order mark counted.
 * Throws a SyntaxError on text that is not JSON, or that nests more than 500 deep.
 * @param {string} text
 */
export const tree = (text) => read(text).top;

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its code.
const steps = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  if (path === '') return [];
  if (!path.startsWith('/') || /~(?![01])/.test(path)) return undefined;
  return path.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
};
const refuse = (code, reason) => ({ ok: false, code, reason });
const DEEP = `it would nest more than ${DEPTH} containers`;
/** Why JSON cannot hold a value with `room` containers inside one another, undefined when it can. A value too deep ends the walk, and so one that holds itself does. */
const unfit = (v, room) => {
  if (v === null || ['string', 'bigint', 'boolean'].includes(typeof v)) return undefined;
  if (typeof v === 'number') return Number.isFinite(v) ? undefined : 'JSON has no NaN and no Infinity';
  if (!Array.isArray(v) && !(v instanceof Map && [...v.keys()].every((k) => typeof k === 'string'))) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object');
  if (room < 1) return DEEP;
  let why;
  for (const x of v.values()) { why = unfit(x, room - 1) ?? why; if (why === DEEP) break; }
  return why;
};
/** One value: a number and a bigint compare by what they are worth, zero by its sign, a Map in any order. */
const same = (a, b) => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (a instanceof Map) return b instanceof Map && a.size === b.size && [...a].every(([k, x]) => b.has(k) && same(x, b.get(k)));
  const numbers = [a, b].every((x) => typeof x === 'number' || typeof x === 'bigint');
  return numbers ? a == b && Object.is(a, -0) === Object.is(b, -0) : a === b;
};
const names = new WeakMap(); // an object's entries by name, counted at the first step into it
/** A value's entries at a step: one, none, or as many as hold the name. */
const under = (n, step) => {
  if (n.list) return INDEX.test(step) ? n.nodes.slice(Number(step), Number(step) + 1) : [];
  if (n.nodes && !names.has(n)) names.set(n, Map.groupBy(n.nodes, (c) => c.name));
  return names.get(n)?.get(step) ?? [];
};
const once = (f) => { let done = false, v; return () => (done ? v : (done = true, v = f())); };
const opened = new WeakMap(); // a document's root value, for `shifted`

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function jsonWriter({ claims = (location) => /\.jsonc?$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let text, doc;
      try { text = decoder.decode(bytes); } catch { return refuse('open-unreadable', 'the file is not UTF-8'); }
      try { doc = read(text); } catch (e) { return refuse('open-unreadable', e.message); }
      const { top, bare, ends, starts } = doc;
      // Bytes are counted from the last place asked, so places asked in the file's order cost one pass over it.
      let i0 = 0, b0 = 0;
      const byte = (i) => {
        b0 += Math.sign(i - i0) * encoder.encode(text.slice(Math.min(i, i0), Math.max(i, i0))).length;
        i0 = i;
        return b0;
      };
      /** The values from the root down to a path, or the refusal. */
      const find = (s, path) => {
        if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
        const chain = [top];
        for (const step of s) {
          const found = under(chain.at(-1), step);
          if (found.length > 1) return refuse('edit-target-repeated', `${JSON.stringify(step)} is there ${found.length} times`);
          if (!found.length) return refuse('edit-target-absent', `${JSON.stringify(path)} names no value: there is no ${JSON.stringify(step)}`);
          chain.push(found[0]);
        }
        return chain;
      };

      // Where things stand. White space is blank in the text; a comment is blank in `bare` alone.
      /** Whether an entry begins on a later line than what stands before it, a comment aside. */
      const lined = (c) => {
        for (let i = c.start - 1; bare.charCodeAt(i) <= 32; i--) if (breaks(bare[i])) return true;
        return false;
      };
      const gap = (c) => text.slice(before(text, c.start), c.start);
      const blanks = (i) => { BLANKS.lastIndex = i; return BLANKS.exec(text)[0]; };
      const indent = (i) => { while (i > 0 && !breaks(text[i - 1])) i--; return blanks(i); };
      /** The place of the comma after an entry, or -1. */
      const comma = (c) => { let i = c.to; while (bare.charCodeAt(i) <= 32) i++; return bare[i] === ',' ? i : -1; };
      /** Where an entry's own text begins: at the comments alone on the lines directly above it, else at itself. */
      const own = (c) => {
        for (let at = c.start; ;) {
          const end = before(text, at), from = starts.get(end);
          if (from === undefined || text.slice(end, at).match(/\r\n|\n|\r/g)?.length !== 1 || !breaks(text.slice(before(text, from), from))) return at;
          at = from;
        }
      };
      /** The place after the comments that follow `i` on its line, stopping before a `//` when `inline`. */
      const past = (i, inline) => {
        for (;;) {
          const from = i + blanks(i).length, end = ends.get(from);
          if (end === undefined || (inline && text[from + 1] === '/')) return i;
          i = end;
        }
      };
      /** Where an entry's own text ends: after its comma, and the comments after that when they end the line or the container. */
      const tail = (c) => {
        const i = Math.max(comma(c) + 1, c.to), end = past(i);
        return /[\r\n\]}]/.test(text[end + blanks(end).length]) ? end : i;
      };

      // Style: the nearest thing of the kind, then the document's first.
      const eol = /\r\n|\n|\r/.exec(text)?.[0]; // a text with none has nothing on lines to copy
      const isFull = (n) => n?.nodes?.length > 0;
      const full = once(() => {
        const all = [], walk = (n) => { if (isFull(n)) { all.push(n); n.nodes.forEach(walk); } };
        walk(top);
        return all;
      });
      const unit = once(() => {
        const n = full().find((c) => lined(c.nodes[0])), inner = n && indent(n.nodes[0].start);
        const outer = n && [n.to - 1, n.from].map(indent).find((o) => o !== inner && inner.startsWith(o));
        return outer === undefined ? '  ' : inner.slice(outer.length);
      });
      const pads = [false, true].map((list) => once(() => { const n = full().find((c) => c.list === list && !lined(c.nodes[0])); return n ? gap(n.nodes[0]) : ''; }));
      const colonOf = (c) => /^[ \t]*:[ \t]*$/.exec(text.slice(c.named, c.from))?.[0];
      const inline = once(() => { const n = full().find((c) => c.nodes[1] && !lined(c.nodes[1])); return n && gap(n.nodes[1]); });
      const firstColon = once(() => { const n = full().find((c) => !c.list); return (n && colonOf(n.nodes[0])) ?? `:${inline() ?? ' '}`; });
      const blank = () => inline() ?? (firstColon() === ':' ? '' : ' '); // after a comma on one line
      const colon = (n) => (isFull(n) && !n.list ? colonOf(n.nodes.at(-1)) : undefined) ?? firstColon();
      const layouts = [new Map(), new Map()];
      /** How a new container under `up` is laid out: like the full one it replaces, else like the last of its kind beside it, the last of any, the one it joins, the document's first. */
      const layout = (old, up, list) => {
        const known = isFull(old) ? undefined : layouts[Number(list)], near = up?.nodes ?? [];
        if (known?.has(up)) return known.get(up);
        const like = isFull(old) ? old : near.findLast((c) => isFull(c) && c.list === list) ?? near.findLast(isFull) ?? (isFull(up) ? up : full()[0]);
        const style = { like, lines: like ? lined(like.nodes[0]) : breaks(text), colon: colon(up) };
        known?.set(up, style);
        return style;
      };
      const between = (parts, inset, { like, lines }, list) => {
        const line = `${eol}${inset}${unit()}`, pad = like?.list === list ? gap(like.nodes[0]) : pads[Number(list)]();
        return lines ? `${line}${parts.join(`,${line}`)}${eol}${inset}` : `${pad}${parts.join(`,${blank()}`)}${pad}`;
      };
      const label = (name, colon) => (name === undefined ? '' : `${JSON.stringify(name)}${colon}`);
      const spell = (v, inset, style) => {
        if (typeof v === 'bigint') return String(v);
        if (typeof v === 'number') {
          const s = Object.is(v, -0) ? '-0' : JSON.stringify(v);
          return /^-?\d+$/.test(s) && !Number.isSafeInteger(v) ? String(BigInt(v)) : s; // every digit, as it is read again
        }
        if (typeof v !== 'object' || v === null) return JSON.stringify(v);
        const list = Array.isArray(v), inner = style.lines ? inset + unit() : '';
        const parts = Array.from(v instanceof Map ? v : v.entries(), ([k, x]) => label(list ? undefined : k, style.colon) + spell(x, inner, style));
        const inside = parts.length ? between(parts, inset, style, list) : '';
        return list ? `[${inside}]` : `{${inside}}`;
      };
      /** A new value's text, under `up`, on the line where `at` stands. */
      const fresh = (v, old, up, at) => {
        const style = typeof v === 'object' && v !== null ? layout(old, up, Array.isArray(v)) : undefined;
        return spell(v, style?.lines ? indent(at) : '', style);
      };

      const joined = (splices, from, to) => {
        let out = '';
        for (const s of splices) { out += text.slice(from, s.from) + s.out; from = s.to; }
        return out + text.slice(from, to);
      };
      /** The splices, in the file's order, that leave a container the entries `stays` says, each with its `change`, and put new ones after its last. */
      const reshape = (n, up, stays, change, come, into) => {
        const put = (from, to, out) => into.push({ from, to, out });
        const { nodes, list } = n, last = nodes.at(-1);
        if (!last) {
          if (!come.length) return;
          const style = { ...layout(undefined, up, list) };
          style.lines ||= breaks(text.slice(n.from, n.to));
          const inset = style.lines ? indent(n.from) : '';
          return put(before(text, n.to - 1), n.to - 1, between(come.map(([name, v]) => label(name, style.colon) + spell(v, inset + unit(), style)), inset, style, list));
        }
        const kept = nodes.map(stays), final = kept.lastIndexOf(true), trailing = comma(last) >= 0, apart = lined(last) ? eol + indent(last.start) : nodes[1] ? gap(last) : blank();
        const news = come.map(([name, v]) => label(name, colon(n)) + fresh(v, undefined, n, last.start)).join(`,${apart}`) + (trailing ? ',' : '');
        let from, to; // what goes: an entry's own text, or that of several side by side
        const cut = () => {
          if (from === undefined) return;
          const b = before(text, from), end = to + blanks(to).length, slashes = text[starts.get(b) + 1] === '/';
          // What stands before it is followed by the line's end or the closing bracket, which no `//` may swallow; anything else on the line moves up to where it stood.
          if (breaks(text[end]) || (/[\]}]/.test(text[end]) && !slashes)) put(b, to, ''); else put(from, end, '');
          from = undefined;
        };
        nodes.forEach((c, i) => {
          if (!kept[i]) {
            const at = own(c);
            if (from === undefined || to !== before(text, at)) { cut(); from = at; }
            to = tail(c);
            return;
          }
          cut();
          change(c, i);
          if (i === final && c !== last && !trailing && !come.length) put(comma(c), comma(c) + 1, '');
        });
        if (come.length && from !== undefined) put(from, to, news);
        else if (come.length) {
          const flat = !lined(last), at = flat ? past(Math.max(comma(last) + 1, last.to), true) : tail(last);
          if (!trailing && !flat) put(last.to, last.to, ',');
          put(at, at, (!trailing && flat ? ',' : '') + apart + news);
        } else if (before(text, from) === n.from + 1 && !text.slice(to, n.to - 1).trim()) put(n.from + 1, n.to - 1, '');
        else cut();
      };
      /** The splices that make a value hold another: a container keeps the bytes of every entry that is not changed, a list compared by index, and of a name given twice keeps the last. */
      const rework = (n, up, v, into) => {
        const list = Array.isArray(v);
        if (!n.nodes || (list ? !n.list : n.list || !(v instanceof Map))) {
          if (!same(n.value, v)) into.push({ from: n.from, to: n.to, out: fresh(v, n, up, n.from) });
          return;
        }
        const had = new Map(n.nodes.map((c, i) => [list ? i : c.name, c]));
        reshape(n, up,
          (c, i) => (list ? i < v.length : v.has(c.name) && had.get(c.name) === c),
          (c, i) => rework(c, n, list ? v[i] : v.get(c.name), into),
          list ? v.slice(n.nodes.length).map((x) => [undefined, x]) : [...v].filter(([k]) => !had.has(k)), into);
      };
      /** The splices as one, once the value they fall in is read again and `reads` says it is right. */
      const answer = (n, splices, path, reads) => {
        const from = splices.length ? splices[0].from : n.from, to = splices.length ? splices.at(-1).to : n.to;
        const out = joined(splices, from, to);
        if (splices.length) {
          const piece = text.slice(n.from, from) + out + text.slice(to, n.to);
          let back;
          try { back = tree(piece); } catch { /* refused below */ }
          if (!back || !reads(back, piece)) return refuse('edit-read-back', `${JSON.stringify(path)} would not read back as asked`);
        }
        return { ok: true, edit: { start: byte(from), end: byte(to), bytes: encoder.encode(out) } };
      };
      /** Whether entries read again are the old ones, by name and by their very text. */
      const untouched = (nodes, piece, old) => nodes.length === old.length
        && nodes.every((c, i) => c.name === old[i].name && piece.slice(c.from, c.to) === text.slice(old[i].from, old[i].to));

      const document = {
        locate(path) {
          const chain = find(steps(path), path);
          return chain.ok === false ? chain : { ok: true, start: byte(chain.at(-1).from), end: byte(chain.at(-1).to) };
        },
        write(path, value) {
          const s = steps(path), why = unfit(value, DEPTH - (s?.length ?? 0)), chain = find(s, path);
          if (chain.ok === false) return chain;
          const n = chain.at(-1), splices = [];
          if (why && !same(n.value, value)) return refuse('edit-unrepresentable', why);
          rework(n, chain.at(-2), value, splices);
          return answer(n, splices, path, (back) => same(back.value, value));
        },
        // A list's step is an index, before whose entry the new one goes, or `-` for its end.
        add(path, value) {
          const s = steps(path), why = unfit(value, DEPTH - (s?.length ?? 0));
          if (s?.length === 0) return refuse('edit-target-exists', 'the document has its value: write it');
          const chain = find(s?.slice(0, -1), path);
          if (chain.ok === false) return chain;
          const n = chain.at(-1), { nodes, list } = n, step = s.at(-1);
          if (!nodes) return refuse('edit-parent-scalar', `${JSON.stringify(path)} is below a value that holds no other`);
          if (!list && under(n, step).length) return refuse('edit-target-exists', `${JSON.stringify(step)} is there already`);
          const i = !list || step === '-' ? nodes.length : INDEX.test(step) ? Number(step) : Infinity, next = nodes[i];
          if (i > nodes.length) return refuse('edit-target-absent', `${JSON.stringify(step)} is no place in a list of ${nodes.length}`);
          if (why) return refuse('edit-unrepresentable', why);
          const splices = [];
          if (!next) reshape(n, chain.at(-2), () => true, () => {}, [[list ? undefined : step, value]], splices);
          else {
            const at = own(next), w = lined(next) ? eol + indent(next.start) : i ? gap(next) : nodes[1] && !lined(nodes[1]) ? gap(nodes[1]) : blank();
            splices.push({ from: at, to: at, out: `${fresh(value, undefined, n, next.start)},${w}` });
          }
          return answer(n, splices, path, (back, piece) => same(back.nodes[i]?.value, value) && back.nodes[i].name === (list ? undefined : step) && untouched(back.nodes.toSpliced(i, 1), piece, nodes));
        },
        // An entry goes with one comma, the comments alone on the lines directly above it and those that end its line.
        remove(path) {
          const chain = find(steps(path), path);
          if (chain.ok === false) return chain;
          if (chain.length === 1) return refuse('edit-unrepresentable', 'a document has a value: it is written, not removed');
          const [n, up, gone] = [chain.at(-2), chain.at(-3), chain.at(-1)], splices = [];
          reshape(n, up, (c) => c !== gone, () => {}, [], splices);
          return answer(n, splices, path, (back, piece) => untouched(back.nodes, piece, n.nodes.filter((c) => c !== gone)));
        },
        // An operation inside a value a caller has staged: JSON Patch's on the value alone, every container on the way copied.
        amend(staged, operation) {
          const a = steps(staged.path), b = steps(operation.path);
          if (!a || !b || b.length <= a.length || a.some((s, i) => s !== b[i])) return { inside: false };
          let reason;
          const inside = (v, [step, ...rest]) => {
            const list = Array.isArray(v), add = !rest.length && operation.op === 'add';
            if (!list && !(v instanceof Map)) { reason = `${JSON.stringify(step)} is below a value that holds no other`; return v; }
            const copy = list ? [...v] : new Map(v), at = !list ? step : step === '-' ? v.length : INDEX.test(step) ? Number(step) : -1;
            const there = list ? at >= 0 && at < v.length : v.has(at);
            if (add ? (list ? at < 0 || at > v.length : there) : !there) { reason = `${JSON.stringify(step)} is ${there ? 'there already' : 'not there'}`; return v; }
            if (list) copy.splice(at, add ? 0 : 1, ...(rest.length ? [inside(v[at], rest)] : operation.op === 'remove' ? [] : [operation.value]));
            else if (operation.op === 'remove' && !rest.length) copy.delete(at);
            else copy.set(at, rest.length ? inside(v.get(at), rest) : operation.value);
            return copy;
          };
          const value = inside(staged.value, b.slice(a.length));
          return reason === undefined ? { inside: true, ok: true, value } : { inside: true, ok: false, reason };
        },
        // An index names another item once its list has another length, or is no list.
        shifted(path, newer) {
          let a = top, b = opened.get(newer);
          if (!b) throw new TypeError('`newer` is a document this writer opened');
          for (const step of steps(path) ?? []) {
            if ((a.list || b.list) && step !== '-' && (a.list !== b.list || a.nodes.length !== b.nodes.length)) return true;
            [[a], [b]] = [under(a, step), under(b, step)];
            if (!a || !b) return false;
          }
          return false;
        }
      };
      opened.set(document, top);
      return { ok: true, document };
    }
  };
}
