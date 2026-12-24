// The laws, checked against a member's host: plain data in, findings out (spec.md, "The laws"). `run` turns them
// into node:test tests; this file has no test runner of its own, so the suite can check itself.

import { FEATURES, below, parent, steps, type EditData, type Feature, type Splice, type Writer, type WriteResult, type WriterDocument } from "./index.ts";

export type Law = "shape" | "deterministic" | "identity" | "read-back" | "locality" | "independent" | "refusal";
export const LAWS: readonly Law[] = ["shape", "deterministic", "identity", "read-back", "locality", "independent", "refusal"];

/** What a member hands over. */
export interface Host {
  writer: Writer;
  /** The optional members it has; checked against the shape. */
  features: readonly Feature[];
  /** Its own documents, each of which `open` must take. */
  corpus: readonly Uint8Array[];
  /** The values in a document, by path: what the laws read with. `undefined` when the bytes do not read. */
  read(bytes: Uint8Array): { paths: readonly string[]; at(path: string): EditData | undefined } | undefined;
  /** Writes that must succeed in a document; `at` names the path the value reads back at when the write moves it (default `path`). */
  edits(bytes: Uint8Array): readonly { path: string; value: EditData; at?: string }[];
  /** Entries `add` must put in a document, each by the path it is then read at. Needed where `add` is declared and `remove` is not. */
  adds?(bytes: Uint8Array): readonly { path: string; value: EditData }[];
  /** The strings a document holds that no path reads (its comments, its definitions), each as often as it stands there: those outside every value in `edits`, since a value written whole replaces what stood inside it. */
  rest?(bytes: Uint8Array): readonly string[];
  /** The member's meaning; default structural. */
  equal?(a: EditData, b: EditData): boolean;
  /** Bytes `open` must refuse as `open-unreadable`; default invalid UTF-8. */
  unreadable?: Uint8Array;
  /** Laws the member knowingly fails, each with its reason: reported as skips while they fail. */
  known?: Partial<Record<Law, string>>;
}

export type Finding = { law: Law; failures: string[]; skip?: string };

type View = NonNullable<ReturnType<Host["read"]>>;

/** A value written at `path`, to be read at `at`; with no value, the path was removed. */
type Written = { path: string; value?: EditData; at?: string };

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** A document as another tool would save it; `undefined` where it is saved so already. */
const SAVED: Record<string, (bytes: Uint8Array) => Uint8Array | undefined> = {
  "a byte order mark": b => b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? undefined : new Uint8Array([0xef, 0xbb, 0xbf, ...b]),
  "CRLF line ends": b => b.includes(13) || !b.includes(10) ? undefined : new Uint8Array([...b].flatMap(x => x === 10 ? [13, 10] : [x])),
  "no last line break": b => { let n = b.length; while (b[n - 1] === 10 || b[n - 1] === 13) n--; return n === b.length ? undefined : b.slice(0, n); },
};
/** Values no host vouches for: each may be refused, and none thrown at or written wrong. */
const UNVOUCHED: Record<string, EditData> = { "1n": 1n, "a lone surrogate": "\ud800" };

export function check(host: Host): Finding[] {
  const failures = new Map<Law, string[]>(LAWS.map(l => [l, []]));
  const fail = (law: Law, message: string): void => { failures.get(law)!.push(message); };
  const equal = host.equal ?? same;
  const coded = <R extends { ok: boolean; code?: unknown }>(where: string, r: R): R => {
    if (!r.ok && (typeof r.code !== "string" || !KEBAB.test(r.code))) fail("refusal", `${where}: refused with no kebab-case code`);
    return r;
  };
  const guard = (law: Law, where: string, f: () => void) => {
    try { f(); } catch (e) { fail(law, `${where}: threw ${(e as Error)?.message ?? e}`); }
  };

  // shape
  const w = host.writer;
  for (const m of ["claims", "open"] as const) if (typeof w[m] !== "function") fail("shape", `writer.${m} is not a function`);
  const load = (at: string, bytes: Uint8Array) => {
    const copy = new Uint8Array(bytes); // a Buffer's slice() would be the same memory
    let doc: WriterDocument | undefined, view: ReturnType<Host["read"]>, edits: ReturnType<Host["edits"]> = [];
    guard("shape", `${at}: open`, () => {
      const r = coded(`${at}: open`, w.open(copy));
      if (r.ok) doc = r.document; else fail("shape", `${at}: open refused it`);
    });
    if (doc) guard("shape", `${at}: the host`, () => {
      view = host.read(bytes);
      if (view) edits = host.edits(bytes); else fail("shape", `${at}: the host could not read it`);
    });
    return { at, bytes, copy, doc, view, edits };
  };
  const opened = host.corpus.map((bytes, i) => load(`document ${i}`, bytes));
  const small = opened.filter(o => o.edits.length).sort((a, b) => a.bytes.length - b.bytes.length)[0];
  if (small) for (const [how, save] of Object.entries(SAVED)) {
    const bytes = save(small.bytes);
    if (bytes) opened.push(load(`${small.at} with ${how}`, bytes));
  }
  const first = opened.find(o => o.doc)?.doc;
  if (first) {
    for (const m of ["locate", "write"] as const) if (typeof first[m] !== "function") fail("shape", `document.${m} is not a function`);
    for (const f of FEATURES) {
      const has = typeof first[f] === "function", declared = host.features.includes(f);
      if (has !== declared) fail("shape", `${f}: ${has ? "present but not declared" : "declared but absent"}`);
    }
  } else fail("shape", "no document in the corpus opened");

  const tried = { remove: 0, add: 0, amend: 0 };
  for (const { at, bytes, copy, doc, view, edits } of opened) guard("shape", `${at}: the host`, () => {
    if (!doc || !view) return;
    const was = new Map(view.paths.map(p => [p, view.at(p)]));
    const rest = (b: Uint8Array) => tally(host.rest?.(b) ?? []), whole = rest(bytes);

    // The bytes with `edit` applied, once it is a splice of them.
    const applied = (where: string, from: Uint8Array, edit: Splice) => {
      if (wellFormed(edit, from.length)) return apply(from, [edit]);
      fail("read-back", `${where}: the splice lies outside the bytes`);
      return undefined;
    };
    // Whether `now` is the document with `written` in it and nothing else changed: each value reads back, every listed
    // path unrelated to them all reads as before unless it has `moved`, being a position, and what `kept` counts is there.
    const holds = (where: string, now: Uint8Array, written: readonly Written[], { laws: [back, others] = ALONE, kept = whole, moved = (_path: string): boolean => false } = {}): boolean => {
      const count = () => failures.get(back)!.length + failures.get(others)!.length, before = count();
      guard(back, where, () => {
        const after = host.read(now);
        if (!after) return fail(back, `${where}: the document no longer reads`);
        for (const { path, value, at = path } of written) {
          const read = after.at(at);
          if (value === undefined) {
            if ((read !== undefined || after.paths.some(p => below(p, path))) && !moved(path)) fail(back, `${where}: it is still there`);
          } else if (read === undefined || !equal(read, value)) fail(back, `${where}: ${named(path)} does not read back as written${at === path ? "" : ` at ${at}`}`);
        }
        for (const [p, old] of was) {
          if (old === undefined || written.some(e => related(p, e.path))) continue;
          const read = after.at(p);
          if ((read === undefined || !equal(read, old)) && !moved(p)) fail(others, `${where}: ${named(p)} does not read as before`);
        }
        const left = kept.size ? rest(now) : kept;
        for (const [s, n] of kept) if (left.get(s) !== n) fail(others, `${where}: ${JSON.stringify(s)} is there ${left.get(s) ?? 0} times, not ${n}`);
      });
      return count() === before;
    };

    // The listed values right under a path's parent, in order, `but` the one at a path.
    const under = (v: View, path: string, but?: string) => v.paths.filter(p => p !== but && parent(p) === parent(path)).map(p => v.at(p) ?? null);
    // Where the member says that an entry is a position, `moved` lets every value of its list read as another. What stands
    // beside the entry must still be there, all of it and in order.
    const stands = (where: string, now: Uint8Array, path: string, put: boolean) => guard("locality", where, () => {
      const after = host.read(now);
      if (after && !equal(under(after, path, put ? path : undefined), under(view, path, put ? undefined : path))) fail("locality", `${where}: the entries beside it are not as before`);
    });

    // deterministic: a second opening answers the same; the caller's bytes are left as they were
    guard("deterministic", at, () => {
      const again = w.open(new Uint8Array(bytes));
      if (!again.ok) return fail("deterministic", `${at}: a second open refused`);
      for (const p of view.paths) if (!sameResult(doc.locate(p), again.document.locate(p))) fail("deterministic", `${at}: locate ${named(p)} answers differently`);
      for (const e of edits) if (!sameResult(doc.write(e.path, e.value), again.document.write(e.path, e.value))) fail("deterministic", `${at}: write ${named(e.path)} answers differently`);
    });

    // identity: writing what a path holds answers its bytes
    for (const [p, value] of was) guard("identity", `${at}: ${named(p)}`, () => {
      if (value === undefined) return fail("identity", `${at}: the host lists ${named(p)} but reads nothing there`);
      const r = coded(`${at}: ${named(p)}`, doc.write(p, value));
      if (!r.ok) return fail("identity", `${at}: writing ${named(p)}'s own value was refused as ${r.code}`);
      if (!bytesEqual(r.edit.bytes, bytes.subarray(r.edit.start, r.edit.end))) fail("identity", `${at}: writing ${named(p)}'s own value changes its bytes`);
    });

    // read-back and locality: per edit
    const splices: (Written & { edit: Splice; alone: boolean })[] = [];
    for (const e of edits) {
      const where = `${at}: writing ${named(e.path)}`;
      guard("read-back", where, () => {
        const r = coded(where, doc.write(e.path, e.value));
        if (!r.ok) return fail("read-back", `${where} was refused as ${r.code}`);
        const now = applied(where, bytes, r.edit);
        if (!now) return;
        splices.push({ ...e, edit: r.edit, alone: holds(where, now, [e]) });
        const own = doc.locate(e.path), up = parent(e.path), outer = up === undefined ? undefined : doc.locate(up);
        if (!(own.ok && inside(r.edit, own)) && !(outer?.ok && inside(r.edit, outer))) fail("locality", `${where}: the splice lies outside its own span and its parent's`);
      });
    }
    // per value no host vouches for
    for (const path of spread(new Set(edits.map(e => e.path)))) for (const [name, value] of Object.entries(UNVOUCHED)) {
      const where = `${at}: writing ${name} at ${named(path)}`;
      guard("refusal", where, () => {
        const r = coded(where, doc.write(path, value)), now = r.ok && applied(where, bytes, r.edit);
        if (now) holds(where, now, [{ path, value }]);
      });
    }
    // an amendment: a staged value with one of the edits inside it, the staged one left as it was
    // (where no edit stands inside a value the host reads, the first entry that does is set to what it holds)
    const inner = (e: { path: string; value: EditData }): { path: string; up: string; value: EditData; set: EditData; want: EditData }[] => {
      const up = parent(e.path), step = steps(e.path)?.at(-1), value = up === undefined ? undefined : view.at(up);
      if (up === undefined || step === undefined || value === undefined) return [];
      if (value instanceof Map) return value.has(step) ? [{ path: e.path, up, value, set: e.value, want: new Map([...value, [step, e.value]]) }] : [];
      if (!Array.isArray(value) || !/^(0|[1-9]\d*)$/.test(step) || Number(step) >= value.length) return [];
      return [{ path: e.path, up, value, set: e.value, want: value.map((v: EditData, i) => i === Number(step) ? e.value : v) }];
    };
    const amended = !doc.amend ? [] : edits.flatMap(inner);
    if (doc.amend && !amended.length) amended.push(...[...was].flatMap(([path, value]) => value === undefined ? [] : inner({ path, value })).slice(0, 1));
    for (const { path, up, value, set, want } of amended) {
      const where = `${at}: amending ${named(up)} at ${path}`;
      guard("read-back", where, () => {
        const staged = { path: up, value }, before = structuredClone(value), r = doc.amend!(staged, { op: "set", path, value: set });
        if (!r.inside) return fail("read-back", `${where}: answered as outside it`);
        if (!r.ok) return fail("read-back", `${where} was refused: ${r.reason}`);
        tried.amend++;
        if (!equal(r.value, want)) fail("read-back", `${where}: it does not hold the value set`);
        if (staged.path !== up || !same(staged.value, before)) fail("deterministic", `${where}: the staged value was changed`);
        if (doc.amend!({ path, value: set }, { op: "set", path: up, value }).inside) fail("read-back", `${where}: its parent is answered as inside it`);
      });
    }
    // an entry the host gives to add
    if (doc.add) for (const e of host.adds?.(bytes) ?? []) {
      const where = `${at}: adding ${e.path}`;
      guard("read-back", where, () => {
        const r = coded(where, doc.add!(e.path, e.value));
        if (!r.ok) return fail("read-back", `${where} was refused as ${r.code}`);
        const now = applied(where, bytes, r.edit);
        if (!now) return;
        tried.add++;
        const o = w.open(new Uint8Array(now));
        if (!o.ok) return fail("read-back", `${where}: the document no longer opens`);
        if (holds(where, now, [e], { moved: p => doc.shifted?.(p, o.document) ?? false })) stands(where, now, e.path, true);
      });
    }
    // and per entry, removed and then added back. A removal may take what is attached to its entry, a comment say, so
    // `rest` is not asked of it; an adding is compared with the document as first opened, where no position has moved.
    // `cuts` keeps those right alone, with the value of each that is right added back too.
    const cuts: (Written & { r: WriteResult; cut: Uint8Array; left: WriterDocument })[] = [];
    if (doc.remove) for (const path of spread(new Set(view.paths.flatMap(p => [p, parent(p) ?? ""]).filter(p => p !== "")))) {
      const where = `${at}: removing ${path}`, back = `${at}: adding ${path} back`;
      guard("read-back", where, () => {
        const r = coded(where, doc.remove!(path)), cut = r.ok && applied(where, bytes, r.edit);
        if (!cut) return;
        tried.remove++;
        if (bytesEqual(cut, bytes)) return fail("read-back", `${where}: it is still there`);
        const o = w.open(new Uint8Array(cut));
        if (!o.ok) return fail("read-back", `${where}: the document no longer opens`);
        const value = view.at(path), entry: typeof cuts[number] = { path, r, cut, left: o.document };
        if (holds(where, cut, [{ path }], { kept: new Map(), moved: p => doc.shifted?.(p, o.document) ?? false })) cuts.push(entry);
        if (doc.shifted?.(path, o.document) && view.paths.includes(path)) stands(where, cut, path, false);
        if (value === undefined || !o.document.add) return;
        tried.add++;
        const a = coded(back, o.document.add(path, value));
        if (!a.ok) return fail("read-back", `${back} was refused as ${a.code}`);
        const now = applied(back, cut, a.edit);
        if (now && holds(back, now, [{ path, value }], { kept: rest(cut) })) entry.value = value;
      });
    }

    // independent: the splices of writes for unrelated paths do not overlap. In order, two do when the later starts
    // before the earlier ends, or where it starts.
    let apart = true;
    splices.sort((a, b) => a.edit.start - b.edit.start || a.edit.end - b.edit.end).forEach((x, i) => {
      for (let j = i + 1, y; (y = splices[j]) && (y.edit.start < x.edit.end || y.edit.start === x.edit.start); j++) {
        if (related(x.path, y.path)) continue;
        apart = false;
        fail("independent", `${at}: the splices for ${named(x.path)} and ${named(y.path)} overlap`);
      }
    });
    // And edits right alone are right together: each is joined at least once, the deepest first, with others unrelated
    // to it. Two that land on one path are not joined: the name they share is the caller's.
    const alone = splices.filter(x => x.alone).sort((a, b) => b.path.split("/").length - a.path.split("/").length);
    for (let left = alone; apart && left.length;) {
      const joined: typeof alone = [];
      for (const x of [...left, ...alone]) if (!joined.some(y => related(x.path, y.path) || related(x.at ?? x.path, y.at ?? y.path))) joined.push(x);
      left = left.filter(x => !joined.includes(x));
      if (joined.length > 1) holds(`${at}: ${joined.length} edits together`, apply(bytes, joined.map(x => x.edit)), joined, { laws: ["independent", "independent"] });
    }

    // And entries are removed and added back two by two, the nearest first: a caller sees two that overlap, and any others
    // are right together. One whose place in a list the other's removal moves is not added back: only the member can say
    // what its path names by then.
    const both = (where: string, from: Uint8Array, a: WriteResult, b: WriteResult, written: readonly Written[], kept = new Map<string, number>()) => {
      if (!a.ok || !b.ok || (a.edit.start < b.edit.end && b.edit.start < a.edit.end)) return;
      const now = apply(from, [a.edit, b.edit]), o = w.open(new Uint8Array(now));
      if (o.ok) holds(where, now, written, { laws: ["independent", "independent"], kept, moved: p => doc.shifted?.(p, o.document) ?? false });
      else fail("independent", `${where}: the document no longer opens`);
    };
    const pairs = cuts.flatMap((x, i) => cuts.slice(0, i).map((y, j) => ({ x, y, gap: i - j }))).filter(({ x, y }) => !related(x.path, y.path));
    for (const { x, y } of pairs.sort((a, b) => a.gap - b.gap).slice(0, 100)) guard("independent", `${at}: ${x.path} and ${y.path}`, () => {
      both(`${at}: removing ${x.path} and ${y.path}`, bytes, x.r, y.r, [{ path: x.path }, { path: y.path }]);
      if (!x.left.add || x.value === undefined || doc.shifted?.(x.path, y.left) || doc.shifted?.(y.path, x.left)) return;
      const r = x.left.remove!(y.path);
      both(`${at}: adding ${x.path} back and removing ${y.path}`, x.cut, x.left.add(x.path, x.value), r, [x, { path: y.path }]);
      const cut = r.ok ? apply(x.cut, [r.edit]) : x.cut, o = w.open(new Uint8Array(cut));
      if (r.ok && o.ok && y.value !== undefined) both(`${at}: adding ${x.path} and ${y.path} back`, cut, o.document.add!(x.path, x.value), o.document.add!(y.path, y.value), [x, y], rest(cut));
    });

    if (!bytesEqual(bytes, copy)) fail("deterministic", `${at}: the bytes handed to open were changed`);
  });
  if (host.features.includes("remove")) {
    if (!tried.remove) fail("read-back", "remove is declared, and nothing in the corpus could be removed");
    else if (host.features.includes("add") && !tried.add) fail("read-back", "add is declared, and the host reads no value at an entry removed, to add back");
  } else if (host.features.includes("add") && !tried.add) fail("read-back", "add is declared, and the host's `adds` give nothing that could be added");
  if (host.features.includes("amend") && !tried.amend) fail("read-back", "amend is declared, and the host reads no value with an entry in it to amend");

  // refusal: wrong types throw a TypeError; data problems refuse with the shared code
  const sample = opened.find(o => o.edits.length);
  if (!sample?.doc) fail("refusal", "no document with an edit to try refusals on");
  else {
    const doc = sample.doc, e = sample.edits[0]!;
    throwsType(() => doc.write(e.path, { not: "EditData" } as unknown as EditData), "a plain object as the value");
    throwsType(() => doc.write(e.path, [, 1] as unknown as EditData), "an array with a hole as the value");
    throwsType(() => doc.write(42 as unknown as string, e.value), "a number as the path");
    refuses(() => doc.write("no-leading-slash", e.value), "path-malformed", "a path with no leading /");
    refuses(() => doc.write("/~2", e.value), "path-malformed", "a path with ~2");
    refuses(() => doc.write("/stenography-absent/stenography-absent", e.value), "edit-target-absent", "a path that names nothing");
  }
  const { unreadable = new Uint8Array([0xff, 0xfe, 0xfd]) } = host;
  if (unreadable instanceof Uint8Array) refuses(() => w.open(unreadable), "open-unreadable", "unreadable bytes");
  else fail("refusal", "the host's unreadable is not a Uint8Array");

  return LAWS.map(law => {
    const found = failures.get(law)!, skip = host.known?.[law];
    if (skip && !found.length) return { law, failures: [`nothing fails, and the host lists it as known to fail: ${JSON.stringify(skip)}`] };
    return { law, failures: found, ...(skip ? { skip } : {}) };
  });

  function throwsType(f: () => unknown, what: string) {
    try { f(); fail("refusal", `${what}: did not throw`); } catch (e) { if (!(e instanceof TypeError)) fail("refusal", `${what}: threw ${(e as Error)?.name}, not a TypeError`); }
  }
  function refuses(f: () => { ok: boolean; code?: string }, code: string, what: string) {
    try {
      const r = f();
      if (r.ok) fail("refusal", `${what}: was not refused`);
      else if (r.code !== code) fail("refusal", `${what}: refused as ${r.code ?? "no code"}, not ${code}`);
    } catch (e) { fail("refusal", `${what}: threw ${(e as Error)?.message ?? e}`); }
  }
}

const ALONE: readonly [Law, Law] = ["read-back", "locality"];
/** A path as a finding names it: the root's is empty. */
const named = (path: string) => path || "the root";
const related = (a: string, b: string) => a === b || below(a, b) || below(b, a);
/** How many times each string is there. */
function tally(strings: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of strings) out.set(s, (out.get(s) ?? 0) + 1);
  return out;
}
/** All of a few paths, or a hundred of many, evenly from the first to the last. */
const spread = (paths: ReadonlySet<string>): string[] => {
  const all = [...paths];
  return all.length <= 100 ? all : Array.from({ length: 100 }, (_, i) => all[Math.round(i * (all.length - 1) / 99)]!);
};

function apply(bytes: Uint8Array, splices: readonly Splice[]): Uint8Array {
  let out = bytes;
  for (const s of [...splices].sort((a, b) => b.start - a.start || b.end - a.end)) {
    const next = new Uint8Array(out.length - (s.end - s.start) + s.bytes.length);
    next.set(out.subarray(0, s.start)); next.set(s.bytes, s.start); next.set(out.subarray(s.end), s.start + s.bytes.length);
    out = next;
  }
  return out;
}
const inside = (s: Splice, span: { start: number; end: number }) => span.start <= s.start && s.end <= span.end;
const wellFormed = (s: Splice, length: number) => Number.isInteger(s.start) && Number.isInteger(s.end) && 0 <= s.start && s.start <= s.end && s.end <= length && s.bytes instanceof Uint8Array;
const bytesEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

function sameResult(a: { ok: boolean }, b: { ok: boolean }): boolean {
  return JSON.stringify(a, (_, v) => (v instanceof Uint8Array ? [...v] : typeof v === "bigint" ? `${v}n` : v)) ===
    JSON.stringify(b, (_, v) => (v instanceof Uint8Array ? [...v] : typeof v === "bigint" ? `${v}n` : v));
}

/** Structural equality of two values: arrays by position, maps by key, scalars by `Object.is` (so `1n` is not `1`). */
export function same(a: EditData, b: EditData): boolean {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]!));
  if (a instanceof Map) return b instanceof Map && a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k)!));
  return Object.is(a, b);
}
