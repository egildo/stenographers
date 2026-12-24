// The CSS stenographer. PostCSS reads the sheet, and nothing here prints one of its nodes: its printer escapes whatever could close a `<style>`, so every byte written is the caller's or copied from the text. A path is a JSON Pointer down the sheet: a rule's step is its selector, an at-rule's its name and prelude (`@media print`), a declaration's its property as written, a statement's its whole text; comments are dropped from a step and white space in it is one space. `""` is the sheet, and its value the text. A step found twice under one parent names nothing. Bytes are counted here and nowhere else.
import { parse } from 'postcss';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // the mark stays in the text and counts its 3 bytes

// CSS Syntax's tokens, as far as quotes, comments and brackets go: a run of white space and comments (group 1), a string, a `url()` without quotes (group 2 its bracket), a name, a comment left open, any other character. White space is these five characters: a no-break space is a letter.
const WS = '[ \\t\\n\\r\\f]', COMMENT = '\\/\\*[^]*?\\*\\/', NL = '\\n\\r\\f';
const quoted = (q) => `${q}[^${q}\\\\${NL}]*(?:\\\\(?:\\r\\n|[^])[^${q}\\\\${NL}]*)*${q}`;
const ESCAPE = `\\\\(?:[\\da-f]{1,6}(?:\\r\\n|${WS})?|[^${NL}\\da-f])`, NAME = `[#@]?(?:[-\\w\\x80-\\uffff]+|${ESCAPE})+`;
const TOKEN = new RegExp(`((?:${WS}+|${COMMENT})+)|${quoted('"')}|${quoted("'")}|url\\((?!${WS}*["'])[^)\\\\]*(?:\\\\[^][^)\\\\]*)*(\\)?)|${NAME}|\\/\\*[^]*|[^]`, 'gi');
const COMMENTS = new RegExp(COMMENT, 'g'), ESCAPES = new RegExp(ESCAPE, 'gi'), LEAD = new RegExp(`(?:${WS}+|${COMMENT})*`, 'y');
const breaks = (s) => /[\n\r\f]/.test(s);

/** A text without its comments; `blank` spells what is left of a run of white space and comments. */
const bare = (s, blank) => s.replace(TOKEN, (t, run) => (run === undefined ? t : blank(run.replace(COMMENTS, ''))));
// The white space that ends a hexadecimal escape (`10px\\9 `) is no part of a text the escape ends.
const unhung = (s) => s.replace(/(\\[\da-f]{1,6})(?:\r\n|[ \t\n\r\f])$/i, '$1');
const collapse = (s) => unhung(/\/\*|[\t\n\r\f]| {2}/.test(s) ? bare(s, (run) => run && ' ') : s);

/** Whether every quote, comment and bracket opened in a text is closed in it, and its `url()`s are whole: what CSS Syntax asks of any value. PostCSS forgives what a browser does not: there a line break ends a string, and what follows the declaration goes with it. */
function closed(s) {
  const open = [];
  for (const { 0: t, 1: run, 2: url } of s.matchAll(TOKEN)) {
    if (run !== undefined) continue;
    if (url && /["'(]|[^ \t\n\r\f][ \t\n\r\f]+[^ \t\n\r\f]/.test(t.slice(4, -1).replace(ESCAPES, 'x'))) return false;
    if (url === '' || t.startsWith('/*') || ['"', "'", '\\'].includes(t)) return false;
    const pair = ['()', '[]', '{}'].find((p) => p.includes(t));
    if (pair?.[0] === t) open.push(pair[1]);
    else if (pair && open.pop() !== t) return false;
  }
  return !open.length && s.isWellFormed();
}

const DEPTH = 500; // blocks within blocks: real sheets have a handful, and every walk here is a recursion

/**
 * A sheet as plain data, the reading the writer uses: the root, whose `nodes` are its rules, at-rules and statements in order, each `{ step, from, to }` with its span in the text (its semicolon left out), and `start` and `end`, the span with the comments that are its own: those alone on the lines directly above, and those after it on its line. A block has `nodes` and `inner`, the offset after its `{`. A declaration has its `value`, `!important` included and comments dropped, `at`, the value's span, and `ended`, whether a semicolon ends it. A statement (`@import url(x)`) has the value null, and `ended`. Comments are not nodes.
 * Throws PostCSS's CssSyntaxError on a sheet it cannot read, a RangeError on one nested past 500 blocks.
 * @param {string} text the sheet, with its byte order mark if it has one
 */
export function sheet(text) {
  const top = parse(text, { map: false }); // a source map named in a comment is not fetched
  const mark = top.source.input.hasBOM ? 1 : 0; // PostCSS counts from after it
  // Fills a block with its children, and answers where the last thing in it ends.
  const fill = (block, n, depth) => {
    if (depth > DEPTH) throw new RangeError(`its blocks are nested more than ${DEPTH} deep`);
    const last = n.nodes.findLast((c) => c.type !== 'comment');
    let at = block.inner, above; // where the comments alone on the lines directly above begin
    block.nodes = [];
    for (const c of n.nodes) {
      const from = c.source.start.offset + mark, gap = text.slice(at, from);
      const beside = /^[ \t]*$/.test(gap), below = /^[ \t]*(?:\r\n|[\n\r\f])[ \t]*$/.test(gap);
      if (c.type === 'comment') {
        const before = block.nodes.at(-1), to = c.source.end.offset + mark;
        if (beside && before?.end === at) before.end = to;
        else if (above === undefined || !(beside || below)) above = breaks(gap) || from === mark ? from : undefined;
        at = to;
        continue;
      }
      const node = read(c, from, c !== last || n.raws.semicolon === true, depth);
      node.start = below ? above ?? from : from;
      above = undefined;
      at = node.end;
      block.nodes.push(node);
    }
    return at;
  };
  const read = (c, from, ended, depth) => {
    if (c.type === 'decl') {
      const end = c.source.end.offset + mark, to = end - (ended ? 1 : 0);
      const step = text.slice(from, from + c.prop.length + (/[*_]$/.test(c.raws.before) ? 1 : 0)); // `*zoom`: PostCSS puts the star in the gap
      // The value without the white space and the comments at its ends, which stay where they are when it is written.
      LEAD.lastIndex = from + step.length + c.raws.between.length;
      LEAD.exec(text);
      const first = Math.min(LEAD.lastIndex, to);
      const raw = text.slice(first, to), tail = /(?:\*\/|[ \t\n\r\f])$/.test(raw) ? [...raw.matchAll(TOKEN)].at(-1) : undefined;
      const value = unhung(tail?.[1] === undefined ? raw : raw.slice(0, tail.index));
      return { step, from, to, start: from, end, ended, value: value.includes('/*') ? bare(value, (run) => run || ' ') : value, at: { from: first, to: first + value.length } };
    }
    const rule = c.type === 'rule', prelude = rule ? c.raws.selector?.raw ?? c.selector : c.raws.params?.raw ?? c.params;
    const step = rule ? collapse(prelude) : `@${c.name}${prelude && ` ${collapse(prelude)}`}`;
    if (!c.nodes) {
      // PostCSS gives an at-rule with neither prelude nor semicolon no end.
      const end = c.source.end ? c.source.end.offset + mark : from + step.length;
      return { step, from, to: end - (ended ? 1 : 0), start: from, end, ended, value: null };
    }
    const block = { step, from, to: 0, start: from, end: 0, inner: from + (rule ? 0 : 1 + c.name.length + c.raws.afterName.length) + prelude.length + c.raws.between.length + 1, nodes: [] };
    // Only white space and stray semicolons stand between the last thing in a block and its bracket.
    block.to = block.end = text.indexOf('}', fill(block, c, depth + 1)) + 1;
    return block;
  };
  const root = { step: '', from: text.startsWith('\uFEFF') ? 1 : 0, to: text.length, inner: mark, nodes: [] };
  fill(root, top, 0);
  return root;
}

/** What a node holds: a declaration's text, null for a statement, a Map of its children for a block; undefined when a step in it is there twice, which no Map holds. */
function valueOf(n) {
  if (!n.nodes) return n.value;
  const map = new Map(n.nodes.map((c) => [c.step, valueOf(c)]));
  return map.size < n.nodes.length || [...map.values()].includes(undefined) ? undefined : map;
}
// The order things stand in, of a node or a value: a statement, a declaration, a block.
const kind = (x) => (x instanceof Map || x?.nodes ? 2 : x === null || x?.value === null ? 0 : 1);
const same = (a, b) => a === b || (a instanceof Map && b instanceof Map && a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k))));
/** Everything a sheet holds but one node, to compare a sheet before a write with the sheet after it. */
const others = (n, but) => n.nodes.filter((c) => c !== but).map((c) => [c.step, c.nodes ? others(c, but) : c.value]);
/** Whether CSS can hold a value under a step: text closed in itself, the step never empty, the value only for a custom property. */
const fits = (step, v) => step !== '' && closed(step) && (v === null || (v instanceof Map ? [...v].every(([k, x]) => fits(k, x)) : typeof v === 'string' && closed(v) && (v !== '' || step.startsWith('--'))));

// Stenography's refusal rule: a wrong-typed path or value is the caller's bug and throws; a data problem is a refusal with its code.
const isEditData = (v) => v === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof v) || (Array.isArray(v) && [...v].every(isEditData)) || (v instanceof Map && [...v].every(([k, x]) => typeof k === 'string' && isEditData(x)));
const checkValue = (value) => { if (!isEditData(value)) throw new TypeError('a value is EditData: a scalar, an array or a Map, never a plain object'); };
const steps = (path) => {
  if (typeof path !== 'string') throw new TypeError(`a path is a string, not ${typeof path}`);
  if (path === '') return [];
  if (!path.startsWith('/') || /~(?![01])/.test(path)) return undefined;
  return path.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
};
const refuse = (code, reason) => ({ ok: false, code, reason });
const unfit = () => refuse('edit-unrepresentable', 'a step is not empty; a declaration is a string that closes every quote, comment and bracket it opens; a block is a Map of them, and of blocks');

/** The sheet, or a root with nothing in it that says why there is none. */
const attempt = (text) => {
  try { return sheet(text); } catch (e) { return { step: '', from: text.startsWith('\uFEFF') ? 1 : 0, to: text.length, broken: e.reason ? `${e.reason}, line ${e.line}` : e.message }; }
};
const find = (root, path) => {
  const s = steps(path);
  if (s === undefined) return refuse('path-malformed', `${JSON.stringify(path)} is not a JSON Pointer`);
  if (root.broken && s.length) return refuse('sheet-malformed', `the sheet does not read (${root.broken}): it is written whole, at ""`);
  let n = root;
  for (const step of s) {
    const found = n.nodes?.filter((c) => c.step === step) ?? [];
    if (found.length > 1) return refuse('edit-target-repeated', `${JSON.stringify(step)} is there ${found.length} times`);
    if (!found.length) return refuse('edit-target-absent', `no ${JSON.stringify(step)} in ${n.step ? JSON.stringify(n.step) : 'the sheet'}`);
    n = found[0];
  }
  return n;
};
const above = (path) => path.slice(0, path.lastIndexOf('/'));

/**
 * @param {{ claims?: (location: string) => boolean }} [options]
 */
export function cssWriter({ claims = (location) => /\.css$/i.test(location) } = {}) {
  return {
    claims,
    open(bytes) {
      let text;
      try { text = decoder.decode(bytes); } catch { return refuse('open-unreadable', 'the file is not UTF-8'); }
      const tree = attempt(text);
      const eol = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n';
      const byte = (i) => encoder.encode(text.slice(0, i)).length;
      const splice = (from, to, out) => ({ ok: true, edit: { start: byte(from), end: byte(to), bytes: encoder.encode(out) } });

      // Style is read off the text beside a node. Where the white space before an offset begins, and that white space:
      const back = (i) => { while (i > 0 && ' \t\n\r\f'.includes(text[i - 1])) i--; return i; };
      const gap = (i) => text.slice(back(i), i);
      const indentAt = (i) => { while (i > 0 && !breaks(text[i - 1])) i--; let to = i; while (' \t'.includes(text[to])) to++; return text.slice(i, to); };
      const seek = (n, test) => { for (const c of n.nodes) { const found = test(c, n) || (c.nodes && seek(c, test)); if (found) return found; } };
      // One level of indent: that of the first thing in a block that begins a line. The sheet's first indented line is often a licence comment's.
      const unit = () => seek(tree, (c, n) => n !== tree && breaks(gap(c.from)) && indentAt(c.from).slice(indentAt(n.from).length)) ?? '  ';
      const colonIn = (n) => n?.nodes.filter((c) => c.at).map((c) => text.slice(c.from + c.step.length, c.at.from).replace(new RegExp(`${COMMENT}${WS}*`, 'g'), '')).findLast((s) => !breaks(s));
      // How a new thing in `parent` is spelled: as the last block beside it that holds a declaration, else as the sheet's first.
      const spelling = (parent) => {
        const holds = (n) => n.nodes?.some((c) => c.at) && n;
        const like = parent.nodes.findLast(holds) ?? seek(tree, holds), [first, second = first] = like?.nodes ?? [];
        const colon = colonIn(parent) ?? colonIn(like) ?? ': ', step = unit();
        const open = like ? gap(like.inner - 1) : ' ', many = !like || breaks(gap(first.start)), habit = like?.nodes.at(-1).ended !== false;
        const spell = (name, v, indent) => {
          if (!(v instanceof Map)) return v === null ? name : `${name}${colon}${v}`;
          const lines = many || [...v.values()].some((x) => x instanceof Map), inner = indent + step;
          const body = [...v].map(([k, x], i) => (lines ? eol + inner : gap((i ? second : first).start)) + spell(k, x, inner) + (x instanceof Map || (!habit && i === v.size - 1) ? '' : ';'));
          return `${name}${breaks(open) ? eol + indent : open}{${body.join('')}${!v.size ? '' : lines ? eol + indent : gap(like.to - 1)}}`;
        };
        return { spell, step };
      };

      // The splices that put new things, `[step, value]`, in a block. Each goes after the last of its kind, or of a kind that stands before its own, and takes that one's gap; `gone` are those that leave in the same write.
      const put = (parent, things, gone) => {
        const { nodes } = parent, top = parent === tree, { spell, step } = spelling(parent), edits = [], close = top ? tree.to : parent.to - 1;
        const after = [0, 1, 2].map((k) => nodes.findLast((c) => kind(c) === k) ?? nodes.findLast((c) => kind(c) < k));
        // An `@import` counts only before every `@namespace` and rule, and a `@namespace` before every rule: each goes after the last of the statements that open the sheet and may stand before it.
        const opening = (names) => { const i = nodes.findIndex((c) => kind(c) || !names.test(c.step)); return nodes.slice(0, i < 0 ? undefined : i).at(-1); };
        const imports = top && opening(/^@(charset|layer|import)(?![-\w])/i), spaces = top && opening(/^@(charset|layer|import|namespace)(?![-\w])/i);
        const place = ([k, v]) => (!top || kind(v) ? after[kind(v)] : /^@import(?![-\w])/i.test(k) ? imports : /^@namespace(?![-\w])/i.test(k) ? spaces : after[0]);
        for (const [anchor, group] of Map.groupBy(things.toSorted((a, b) => kind(a[1]) - kind(b[1])), place)) {
          // Two edits that put things at one place are applied in any order. In the sheet that could leave an `@import` after its first rule, or a semicolon loose between two, and a browser drops what follows either: such a splice takes in what stands before it, so that the other overlaps it or comes after.
          const held = anchor?.from ?? back(close) - 1;
          if (top && held >= tree.from && (anchor?.ended === false || (kind(group[0][1]) === 0 && (after[2] === anchor || (anchor && anchor === imports && anchor === spaces && /^@import/i.test(group[0][0])))))) edits.push({ from: held, to: held, out: '' });
          const near = anchor ?? nodes[0], indent = near ? indentAt(near.start) : top ? '' : indentAt(parent.from) + step;
          const spelled = group.map(([k, v]) => spell(k, v, indent) + (v instanceof Map ? '' : ';'));
          if (!near) {
            // Nothing to stand beside: a line of its own, over the white space the block or the sheet ends with.
            const from = back(close);
            edits.push({ from, to: close, out: top ? (from > tree.from ? eol + eol : '') + spelled.join(eol + eol) + eol : spelled.map((s) => eol + indent + s).join('') + eol + indentAt(parent.from) });
          } else if (!anchor) {
            // Before the first, a rule in every case: a declaration in its block, an `@import` in the sheet.
            const at = back(near.start), first = String.fromCodePoint(text.codePointAt(at));
            // A `@namespace` takes in the character after it, so that an `@import` put here too comes before it.
            if (top && /^@namespace/i.test(group[0][0])) edits.push({ from: at, to: at + first.length, out: (at === tree.from ? spelled.join(eol) + eol + eol : spelled.map((s) => gap(near.start) + s).join('')) + first });
            else edits.push(at === tree.from ? { from: at, to: at, out: spelled.join(eol) + eol + eol } : { from: at, to: at, out: spelled.map((s) => gap(near.start) + s).join('') });
          } else {
            // Beside the first thing in the sheet, or beside another kind of thing in it, there is no gap to copy.
            const copied = !top || (back(anchor.start) > tree.from && group.every(([, v]) => kind(v) === kind(anchor)));
            const out = spelled.map((s, i) => (copied ? gap(anchor.start) : kind(group[i][1]) === 2 ? eol + eol : eol) + s).join('');
            const loose = anchor.ended === false; // the last in its block, with no semicolon: it takes one, and the new last goes without, unless a comment follows (`drop`)
            if (loose && !gone?.includes(anchor)) edits.push({ from: anchor.to, to: anchor.to, out: ';' });
            edits.push({ from: anchor.end, to: anchor.end, out: loose && kind(group.at(-1)[1]) < 2 && back(close) <= anchor.end ? out.slice(0, -1) : out });
          }
        }
        return edits;
      };

      // The splices that take things out of a block, each with its comments and the gap before it, or after it when it stands first in the sheet. A block left with nothing closes up, and one whose last thing had no semicolon goes on so, unless a comment stands where the semicolon was: a browser may read it into a custom property's value. `come` says that others take their place.
      const drop = (parent, gone, come) => {
        const cuts = gone.map((n) => ({ from: back(n.start), to: n.end, out: '' }));
        if (parent === tree) {
          if (cuts[0].from === tree.from) while (' \t\n\r\f'.includes(text[cuts[0].to])) cuts[0].to++;
          return cuts;
        }
        const close = parent.to - 1, left = [...cuts, { from: close }].map((c, i) => text.slice(cuts[i - 1]?.to ?? parent.inner, c.from)).join('');
        if (come) return cuts;
        if (!/[^ \t\n\r\f]/.test(left)) return [{ from: parent.inner, to: close, out: '' }];
        const last = parent.nodes.findLast((c) => !gone.includes(c));
        return parent.nodes.at(-1).ended === false && last?.ended && /;[ \t\n\r\f]*$/.test(left) ? [...cuts, { from: last.to, to: last.to + 1, out: '' }] : cuts;
      };

      // The splices that make a block hold a Map: what it holds already keeps its bytes and its comments. `fresh` takes what is new in it.
      const rewrite = (n, value, edits, fresh) => {
        const held = new Map(n.nodes.map((c) => [c.step, c]));
        const come = [...value].filter(([k, v]) => !held.has(k) || kind(held.get(k)) !== kind(v));
        const gone = n.nodes.filter((c) => !value.has(c.step) || kind(value.get(c.step)) !== kind(c));
        for (const [k, v] of value) {
          const c = held.get(k);
          if (!c || kind(c) !== kind(v)) continue;
          if (c.nodes) rewrite(c, v, edits, fresh);
          else if (c.value !== v) { edits.push({ ...c.at, out: v }); fresh.push([k, v]); }
        }
        if (come.length) for (const e of put(n, come, gone)) edits.push(e);
        if (gone.length) for (const e of drop(n, gone, come.length > 0)) edits.push(e);
        fresh.push(...come);
      };

      // The one splice several make together, once the sheet they give is read again: the path holds the value (undefined: nothing), and every other path what it held. `was` is the node there before.
      const finish = (path, was, value, fresh, edits) => {
        if (!fresh.every(([k, v]) => fits(k, v))) return unfit();
        edits.sort((a, b) => a.from - b.from || a.to - b.to);
        const { from } = edits[0];
        let out = '', to = from;
        for (const e of edits) { out += text.slice(to, e.from) + e.out; to = e.to; }
        const after = attempt(text.slice(0, from) + out + text.slice(to)), n = find(after, path);
        const held = value === undefined ? n.code === 'edit-target-absent' : n.ok !== false && same(valueOf(n), value);
        if (!held || JSON.stringify(others(tree, was)) !== JSON.stringify(others(after, n))) return refuse('edit-read-back', `the sheet would not read back with ${JSON.stringify(path)} as given and all else as it was`);
        return splice(from, to, out);
      };

      return {
        ok: true,
        document: {
          locate(path) {
            const n = find(tree, path);
            return n.ok === false ? n : { ok: true, start: byte((n.at ?? n).from), end: byte((n.at ?? n).to) };
          },
          write(path, value) {
            checkValue(value);
            const n = find(tree, path);
            if (n.ok === false) return n;
            const { from, to } = n.at ?? n;
            if (n === tree) {
              if (typeof value !== 'string' || !value.isWellFormed()) return refuse('edit-unrepresentable', "the sheet's value is its text");
              // Read again, a mark at the very start is the file's and not the text's.
              return !from && value.startsWith('\uFEFF') ? refuse('edit-read-back', 'the text begins with a byte order mark') : splice(from, to, value);
            }
            const old = valueOf(n);
            if (same(old, value)) return splice(from, to, text.slice(from, to));
            if (kind(n) !== kind(value)) return refuse('edit-unrepresentable', `${JSON.stringify(n.step)} is ${['a statement, which holds no value', 'a declaration, whose value is a string', 'a block, whose value is a Map'][kind(n)]}`);
            if (old === undefined) return refuse('edit-target-repeated', `${JSON.stringify(n.step)} holds a step twice: write what is in it`);
            const edits = [], fresh = [];
            if (n.nodes) rewrite(n, value, edits, fresh);
            else {
              const at = from === to ? from - 1 : from; // an empty value takes in what stands before it, or what is added at the same place could come first
              edits.push({ from: at, to, out: text.slice(at, from) + value });
              fresh.push([n.step, value]);
            }
            return finish(path, n, value, fresh, edits);
          },
          add(path, value) {
            checkValue(value);
            const there = find(tree, path), exists = () => refuse('edit-target-exists', `${JSON.stringify(path)} is already there`);
            if (there.ok !== false) return exists();
            if (!['edit-target-absent', 'edit-target-repeated'].includes(there.code)) return there;
            const parent = find(tree, above(path));
            if (parent.ok === false) return parent;
            if (!parent.nodes) return refuse('edit-parent-scalar', `${JSON.stringify(parent.step)} holds no entries`);
            if (there.code === 'edit-target-repeated') return exists();
            if (parent === tree && kind(value) === 1) return refuse('edit-unrepresentable', 'a declaration stands in a block, and a block is a Map');
            const thing = [steps(path).at(-1), value];
            return finish(path, undefined, value, [thing], put(parent, [thing]));
          },
          remove(path) {
            const n = find(tree, path);
            if (n.ok === false) return n;
            if (n === tree) return refuse('edit-unrepresentable', 'the sheet is not removed from itself');
            return finish(path, n, undefined, [], drop(find(tree, above(path)), [n]));
          },
          // An operation applied inside a block a caller has staged: a copy of its Map, changed at the place named.
          amend(staged, operation) {
            const a = steps(staged.path), b = steps(operation.path);
            if (a === undefined || b === undefined || b.length <= a.length || a.some((s, i) => s !== b[i])) return { inside: false };
            const no = (reason) => ({ inside: true, ok: false, reason });
            if (!(staged.value instanceof Map)) return no('what is staged is not a block, and holds no entries');
            const value = new Map(staged.value), step = b.at(-1), { op } = operation;
            let at = value;
            for (const s of b.slice(a.length, -1)) {
              if (!(at.get(s) instanceof Map)) return no(`no block ${JSON.stringify(s)} in what is staged`);
              at = at.set(s, new Map(at.get(s))).get(s);
            }
            if (at.has(step) !== (op !== 'add')) return no(`${JSON.stringify(step)} is ${op === 'add' ? 'already' : 'not'} in what is staged`);
            if (op === 'remove') at.delete(step);
            else if (!fits(step, operation.value) || (op === 'set' && kind(at.get(step)) !== kind(operation.value))) return no(unfit().reason);
            else at.set(step, operation.value);
            return { inside: true, ok: true, value };
          }
        }
      };
    }
  };
}
