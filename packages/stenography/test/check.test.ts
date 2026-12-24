// The suite checks itself on toy formats: `key=value` lines addressed as `/key`, a list of words addressed by position,
// and words addressed by themselves. A writer that is right passes every law; each fault, put in alone, fails its own.

import { test } from "node:test";
import assert from "node:assert/strict";
import { check, type Host, type Law } from "../src/check.ts";
import { below, parent, steps, type EditData, type Refusal, type Writer, type WriterDocument } from "../src/index.ts";

const enc = new TextEncoder(), utf8 = new TextDecoder("utf-8", { fatal: true }), latin = new TextDecoder("latin1");
const no = (code: string, reason: string): Refusal => ({ ok: false, code, reason });
const failures = (host: Host, law: Law) => check(host).find(f => f.law === law)!.failures;
const passes = (host: Host) => { for (const f of check(host)) assert.deepEqual(f.failures, [], f.law); };

/** Bytes as text of one character a byte, so that an index is an offset; or the refusal. */
function decode(bytes: Uint8Array): string | Refusal {
  try { utf8.decode(bytes); } catch { return no("open-unreadable", "not UTF-8"); }
  return latin.decode(bytes);
}
/** The refusal of a path or a value that needs no document to refuse it. */
function wrong(path: string, value?: EditData): Refusal | undefined {
  if (typeof path !== "string") throw new TypeError("a path is a string");
  if (value && typeof value === "object" && (Array.isArray(value) ? value.includes(undefined as never) : !(value instanceof Map))) throw new TypeError("a value is EditData");
  if (steps(path) === undefined) return no("path-malformed", `${path} is not a pointer`);
  if (value !== undefined && (typeof value !== "string" || /[\r\n\p{Cs}]/u.test(value))) return no("edit-unrepresentable", "a value is one line of text");
  return undefined;
}

type Token = { key: string; start: number; end: number; value: string };
/** The `key=value` lines; a byte order mark is no part of the first key. */
const lines = (text: string): Token[] => [...text.matchAll(/^(?:\xef\xbb\xbf)?([^#=\r\n]+)=(.*)$/gm)].map(m => {
  const end = m.index + m[0].length;
  return { key: m[1]!, start: end - m[2]!.length, end, value: m[2]! };
});
const comments = (bytes: Uint8Array): string[] => latin.decode(bytes).match(/#.*/g) ?? [];

type Fault =
  | "whole" // the file is written again, its comments lost
  | "doubled" // and so, its comments written twice
  | "markless" // offsets are counted in decoded text, which has no byte order mark
  | "throws" // a bigint is thrown at
  | "holey" // an array with a hole is refused as a value the format cannot hold, not thrown at
  | "surrogate" // a lone surrogate is written
  | "scribbles"; // the bytes given to `open` are written into

function toyWriter(fault?: Fault): Writer {
  return {
    claims: (location) => location.endsWith(".kv"),
    open(bytes) {
      const text = fault === "markless" ? utf8.decode(bytes) : decode(bytes);
      if (typeof text !== "string") return text;
      if (fault === "scribbles") bytes[0] = 0x21;
      const find = (path: string) => path === "" ? { key: "", start: 0, end: bytes.length, value: "" } : lines(text).find(l => `/${l.key}` === path) ?? no("edit-target-absent", `no ${path}`);
      return {
        ok: true,
        document: {
          locate(path) {
            const t = wrong(path) ?? find(path);
            return "ok" in t ? t : { ok: true, start: t.start, end: t.end };
          },
          write(path, value) {
            if (fault === "throws" && typeof value === "bigint") throw new TypeError("no bigint");
            if (fault === "holey" && Array.isArray(value)) return no("edit-unrepresentable", "a value is one line of text");
            const t = (fault === "surrogate" && value === "\ud800" ? undefined : wrong(path, value)) ?? find(path);
            if ("ok" in t) return t;
            if (fault !== "whole" && fault !== "doubled") return { ok: true, edit: { start: t.start, end: t.end, bytes: enc.encode(value as string) } };
            const kept = fault === "whole" ? [] : comments(bytes).flatMap(c => [c, c]);
            const all = [...kept, ...lines(text).map(l => `${l.key}=${l.key === t.key ? value : l.value}`)];
            return { ok: true, edit: { start: 0, end: bytes.length, bytes: enc.encode(all.join("\n") + "\n") } };
          },
        },
      };
    },
  };
}

const reader = (hidden?: RegExp) => (bytes: Uint8Array) => {
  const ls = lines(hidden ? latin.decode(bytes).replace(hidden, "") : latin.decode(bytes));
  return { paths: ls.map(l => `/${l.key}`), at: (p: string): EditData | undefined => ls.find(l => `/${l.key}` === p)?.value };
};
const host = (fault?: Fault, more: Partial<Host> = {}): Host => ({
  writer: toyWriter(fault),
  features: [],
  corpus: [enc.encode("# people\nname=Ada\nteam=north\n\ndays=5\n")],
  read: reader(),
  edits: () => [{ path: "/name", value: "Bruno" }, { path: "/days", value: "12" }],
  ...more,
});

test("a writer that splices only the value passes every law", () => {
  passes(host());
  passes(host(undefined, { rest: comments }));
});

test("a writer that writes the whole file again fails", () => {
  assert.ok(failures(host("whole"), "identity").length > 0);
  assert.ok(failures(host("whole"), "independent").length > 0);
});

test("what no path reads is there as many times as before, once the host lists it", () => {
  assert.deepEqual(failures(host("whole"), "locality"), []);
  assert.match(failures(host("whole", { rest: comments }), "locality")[0]!, /^document 0: writing \/name: "# people" is there 0 times, not 1$/);
  assert.match(failures(host("doubled", { rest: comments }), "locality")[0]!, /"# people" is there 2 times, not 1$/);
});

test("the suite makes documents of its own, and names each in what it finds", () => {
  const seen: string[] = [], given: string[] = [], source = enc.encode("# people\nname=Ada\ndays=5\n");
  passes(host(undefined, {
    corpus: [enc.encode("name=Ada, whose document is the longer\ndays=5\n"), source, enc.encode("#")],
    read(bytes) { seen.push(latin.decode(bytes)); return reader()(bytes); },
    edits(bytes) { given.push(latin.decode(bytes)); return bytes.length < 2 ? [] : [{ path: "/name", value: "Bruno" }]; },
  }));
  const text = latin.decode(source), own = [latin.decode(new Uint8Array([0xef, 0xbb, 0xbf, ...source])), text.replaceAll("\n", "\r\n"), text.trimEnd()];
  assert.deepEqual(given.slice(3), own);
  for (const o of own) assert.ok(seen.includes(o));
  // A document that has the trait already is not made again.
  given.length = 0;
  check(host(undefined, { corpus: [enc.encode("\ufeffname=Ada\r\ndays=5")], edits(bytes) { given.push(latin.decode(bytes)); return [{ path: "/name", value: "Bruno" }]; } }));
  assert.equal(given.length, 1);

  const found = failures(host("markless"), "identity");
  assert.ok(found.length > 0 && found.every(f => f.startsWith("document 0 with a byte order mark: ")), found.join("\n"));
});

test("a value no host vouches for is refused, and neither thrown at nor written wrong", () => {
  assert.match(failures(host("throws"), "refusal")[0]!, /^document 0: writing 1n at \/name: threw no bigint$/);
  assert.match(failures(host("surrogate"), "read-back")[0]!, /^document 0: writing a lone surrogate at \/name: \/name does not read back as written$/);
});

test("an array with a hole is no value, and is thrown at", () => {
  assert.deepEqual(failures(host("holey"), "refusal"), ["an array with a hole as the value: did not throw"]);
});

test("edits that hold alone and not together fail independent, wherever the host lists their parents", () => {
  // Reading passes over what lies between /* and */, so either value is right alone.
  const together = (corpus: string, ...edits: [string, string][]) =>
    failures(host(undefined, { corpus: [enc.encode(corpus)], read: reader(/\/\*[^]*?\*\//g), edits: () => edits.map(([path, value]) => ({ path, value })) }), "independent");
  assert.match(together("a=1\nb=2\nc=3\n", ["/a", "/*"], ["/c", "*/"])[0]!, /^document 0: 2 edits together: \/a does not read back as written$/);
  assert.ok(together("g=0\ng/x=1\ng/y=2\n", ["/g", "7"], ["/g/x", "/*"], ["/g/y", "*/"]).length > 0);
  // `/g` waits for its child's round to pass, and is then joined with what was joined already.
  assert.ok(together("g=0\ng/x=1\nz=2\n", ["/g/x", "7"], ["/g", "/*"], ["/z", "*/"]).length > 0);
  assert.deepEqual(together("a=1\nb=2\nc=3\n", ["/a", "x"], ["/b", "y"], ["/c", "z"]), []);
});

test("the bytes handed to open are compared with a copy, a Buffer's too", () => {
  assert.deepEqual(failures(host("scribbles", { corpus: [Buffer.from("# people\nname=Ada\ndays=5\n")] }), "deterministic")[0], "document 0: the bytes handed to open were changed");
});

test("a known law is a skip with its reason while it fails, and a failure once it does not", () => {
  const known = { locality: "drops comments", identity: "held long ago" };
  const f = check(host("whole", { rest: comments, known }));
  assert.equal(f.find(x => x.law === "locality")!.skip, "drops comments");
  const stale = check(host(undefined, { known })).find(x => x.law === "identity")!;
  assert.equal(stale.skip, undefined);
  assert.deepEqual(stale.failures, ['nothing fails, and the host lists it as known to fail: "held long ago"']);
});

test("a malformed host is reported", () => {
  const unreadable = [new Uint8Array([0xff])] as unknown as Uint8Array;
  assert.deepEqual(failures(host(undefined, { unreadable }), "refusal"), ["the host's unreadable is not a Uint8Array"]);
  assert.match(failures(host(undefined, { read() { throw new Error("lost"); } }), "shape")[0]!, /^document 0: the host: threw lost$/);
});

test("declared features are checked against the shape", () => {
  assert.deepEqual(failures(host(undefined, { features: ["amend"] }), "shape"), ["amend: declared but absent"]);
});

// A format whose paths are positions, as a JSON list's are: one word a line, `/0` the first.
type Slip = "first" | "nothing" | "appends" | "mute"; // `remove` takes the first word, takes none, `add` puts its word last, `remove` always refuses
type Listed = WriterDocument & { count: number };
const wordsIn = (text: string): Token[] => [...text.matchAll(/\w+/g)].map((m, i) => ({ key: `${i}`, start: m.index, end: m.index + m[0].length, value: m[0] }));
const listWriter = (slip?: Slip): Writer => ({
  claims: (location) => location.endsWith(".list"),
  open(bytes) {
    const text = decode(bytes);
    if (typeof text !== "string") return text;
    const words = wordsIn(text), eol = /\r?\n/.exec(text)?.[0] ?? "\n";
    const find = (path: string) => words.find(w => `/${w.key}` === path) ?? no("edit-target-absent", `no ${path}`);
    const splice = (start: number, end: number, out: string) => ({ ok: true, edit: { start, end, bytes: enc.encode(out) } } as const);
    const document: Listed = {
      count: words.length,
      locate(path) { const t = wrong(path) ?? find(path); return "ok" in t ? t : { ok: true, start: t.start, end: t.end }; },
      write(path, value) { const t = wrong(path, value) ?? find(path); return "ok" in t ? t : splice(t.start, t.end, value as string); },
      add(path, value) {
        const w = wrong(path, value), i = slip === "appends" ? words.length : Number(path.slice(1));
        if (w) return w;
        return i < words.length ? splice(words[i]!.start, words[i]!.start, `${value}${eol}`) : splice(words.at(-1)?.end ?? text.length, words.at(-1)?.end ?? text.length, `${words.length ? eol : ""}${value}`);
      },
      remove(path) {
        const t = slip === "mute" ? no("edit-stuck", "never") : wrong(path) ?? find(path);
        if ("ok" in t) return t;
        const i = slip === "first" ? 0 : Number(t.key);
        if (slip === "nothing") return splice(t.start, t.start, "");
        return words[i + 1] ? splice(words[i]!.start, words[i + 1]!.start, "") : splice(words[i - 1]?.end ?? words[i]!.start, words[i]!.end, "");
      },
      shifted: (path, newer) => path !== "" && (newer as Listed).count !== words.length,
    };
    return { ok: true, document };
  },
});
const list = (slip?: Slip): Host => ({
  writer: listWriter(slip),
  features: ["add", "remove", "shifted"],
  corpus: [enc.encode("ada\nbruno\ncarla\n"), enc.encode("ada\nada\n"), enc.encode("one")],
  read(bytes) { const ws = wordsIn(latin.decode(bytes)); return { paths: ws.map(w => `/${w.key}`), at: (p) => ws.find(w => `/${w.key}` === p)?.value }; },
  edits: () => [{ path: "/0", value: "dora" }],
});

test("an entry removed is gone, the others stand, and it is there when added back, in a list whose positions move too", () => {
  passes(list());
  assert.match(failures(list("nothing"), "read-back")[0]!, /^document 0: removing \/0: it is still there$/);
  assert.match(failures(list("first"), "locality")[0]!, /^document 0: removing \/1: the entries beside it are not as before$/);
  assert.match(failures(list("appends"), "read-back")[0]!, /^document 0: adding \/0 back: \/0 does not read back as written$/);
  assert.match(failures(list("mute"), "read-back")[0]!, /^remove is declared, and nothing/);
  // A list that does not say its positions move is held to them.
  const still = listWriter(), { open } = still;
  still.open = (bytes) => { const o = open(bytes); if (o.ok) delete o.document.shifted; return o; };
  assert.match(failures({ ...list(), writer: still, features: ["add", "remove"] }, "locality")[0]!, /^document 0: removing \/0: \/1 does not read as before$/);
});

/** A list's host with some methods of each document replaced, and these features. */
const patched = (features: Host["features"], patch: (d: WriterDocument, text: string) => Partial<WriterDocument>, more: Partial<Host> = {}): Host => {
  const writer = listWriter(), { open } = writer;
  writer.open = (bytes) => {
    const o = open(bytes);
    if (o.ok) { Object.assign(o.document, patch(o.document, latin.decode(bytes))); for (const f of ["add", "remove", "amend", "shifted"] as const) if (!features.includes(f)) delete o.document[f]; }
    return o;
  };
  return { ...list(), writer, features, ...more };
};

test("a removal is held to its entry by itself, whatever `shifted` says", () => {
  const removes = (patch: Parameters<typeof patched>[1]) => patched(["remove", "shifted"], patch);
  passes(removes(() => ({})));
  const inert = removes((d) => ({ remove: (p) => { const r = d.locate(p); return r.ok ? { ok: true, edit: { start: r.start, end: r.start, bytes: new Uint8Array() } } : r; }, shifted: () => true }));
  assert.match(failures(inert, "read-back")[0]!, /^document 0: removing \/0: it is still there$/);
  // The neighbour goes in its place: seen in a list of words apart, and beside two alike.
  const { claims, open } = listWriter("first");
  const wrongOne: Host = { ...list(), writer: { claims, open: (b) => { const o = open(b); if (o.ok) delete o.document.add; return o; } }, features: ["remove", "shifted"], corpus: [enc.encode("ada\nada\nbruno\n")] };
  assert.match(failures(wrongOne, "locality")[0]!, /^document 0: removing \/2: the entries beside it are not as before$/);
});

test("add is tried by itself on what the host gives, and a method nobody could try is a failure", () => {
  const adds = () => [{ path: "/0", value: "zoe" }];
  passes(patched(["add", "shifted"], () => ({}), { adds }));
  assert.deepEqual(failures(patched(["add", "shifted"], () => ({})), "read-back"), ["add is declared, and the host's `adds` give nothing that could be added"]);
  const broken = () => { throw new Error("unwritten"); };
  assert.match(failures(patched(["add", "shifted"], () => ({ add: broken }), { adds }), "read-back")[0]!, /^document 0: adding \/0: threw unwritten$/);
  // It puts its word in and takes the last one out.
  const drops = patched(["add", "shifted"], (_, text) => ({ shifted: () => true, add: (_p, v) => ({ ok: true, edit: { start: 0, end: text.length, bytes: enc.encode([v, ...wordsIn(text).slice(0, -1).map(w => w.value)].join("\n")) } }) }), { adds });
  assert.match(failures(drops, "locality")[0]!, /^document 0: adding \/0: the entries beside it are not as before$/);
});

test("amend is tried inside the values that hold the host's edits", () => {
  const whole = { read(bytes: Uint8Array) { const ws = wordsIn(latin.decode(bytes)).map(w => w.value); return { paths: ws.map((_, i) => `/${i}`), at: (p: string): EditData | undefined => p === "" ? ws : ws[Number(p.slice(1))] }; } };
  type Amend = NonNullable<WriterDocument["amend"]>;
  const amend: Amend = (s, o) => below(o.path, s.path) && o.op === "set" ? { inside: true, ok: true, value: (s.value as EditData[]).map((v, i) => i === Number(o.path.slice(1)) ? o.value : v) } : { inside: false };
  const amends = (f: Amend) => patched(["amend"], () => ({ amend: f }), whole);
  passes(amends(amend));
  assert.match(failures(amends(() => { throw new Error("unwritten"); }), "read-back")[0]!, /^document 0: amending the root at \/0: threw unwritten$/);
  assert.match(failures(amends((s, o) => below(o.path, s.path) ? { inside: true, ok: true, value: s.value } : { inside: false }), "read-back")[0]!, /it does not hold the value set$/);
  assert.match(failures(amends(() => ({ inside: false })), "read-back")[0]!, /answered as outside it$/);
  assert.match(failures(amends((s, o) => { if (!below(o.path, s.path)) return { inside: false }; (s.value as EditData[])[0] = "dora"; return { inside: true, ok: true, value: s.value }; }), "deterministic")[0]!, /the staged value was changed$/);
  assert.match(failures(patched(["amend"], () => ({ amend })), "read-back")[0]!, /^amend is declared, and the host reads no value/);
});

// A format with a comma between two entries, as a JSON object has: `[a=1,b=2]`. The first entry put in and the last one
// taken out have no comma beside them, and so their splices take in the closing bracket; those a fault names do not.
const commas = (narrow?: "add" | "remove"): Host => {
  const entries = (text: string) => [...text.matchAll(/(\w+)=(\w*)/g)].map(m => ({ key: m[1]!, from: m.index, start: m.index + m[1]!.length + 1, end: m.index + m[0].length, value: m[2]! }));
  const writer: Writer = { claims: () => true, open(bytes) {
    const text = decode(bytes);
    if (typeof text !== "string") return text;
    const all = entries(text), close = text.indexOf("]"), find = (path: string) => all.find(e => `/${e.key}` === path) ?? no("edit-target-absent", `no ${path}`);
    const splice = (start: number, end: number, out: string) => ({ ok: true, edit: { start, end, bytes: enc.encode(out) } } as const);
    const alone = (start: number, out: string, verb: string) => verb === narrow ? splice(start, close, out) : splice(start, close + 1, `${out}]`);
    return { ok: true, document: {
      locate(path) { const t = wrong(path) ?? find(path); return "ok" in t ? t : { ok: true, start: t.start, end: t.end }; },
      write(path, value) { const t = wrong(path, value) ?? find(path); return "ok" in t ? t : splice(t.start, t.end, value as string); },
      add(path, value) { const entry = `${path.slice(1)}=${value}`, at = all.at(-1)?.end; return wrong(path, value) ?? (at === undefined ? alone(close, entry, "add") : splice(at, at, `,${entry}`)); },
      remove(path) {
        const t = wrong(path) ?? find(path);
        if ("ok" in t) return t;
        const i = all.indexOf(t);
        return all.length === 1 ? alone(t.from, "", "remove") : i ? splice(all[i - 1]!.end, t.end, "") : splice(t.from, all[1]!.from, "");
      },
    } };
  } };
  return {
    writer, features: ["add", "remove"], corpus: [enc.encode("[a=1,b=2]\n"), enc.encode("[a=1,b=2,c=3]")], edits: () => [{ path: "/a", value: "7" }],
    read(bytes) {
      const text = latin.decode(bytes), all = entries(text);
      return /^(\xef\xbb\xbf)?\[(\w+=\w*(,\w+=\w*)*)?\]\r?\n?$/.test(text) ? { paths: all.map(e => `/${e.key}`), at: p => all.find(e => `/${e.key}` === p)?.value } : undefined;
    },
  };
};

test("an entry added or removed as if nothing else were, beside another, fails independent unless the two overlap", () => {
  passes(commas());
  assert.deepEqual(failures(commas("add"), "independent").filter(f => f.startsWith("document 0: ")), ["document 0: adding /b and /a back: the document no longer reads"]);
  assert.deepEqual(failures(commas("remove"), "independent").filter(f => f.startsWith("document 0: ")), ["document 0: adding /b back and removing /a: the document no longer reads"]);
  for (const narrow of ["add", "remove"] as const) for (const law of ["read-back", "locality"] as const) assert.deepEqual(failures(commas(narrow), law), []);
});

test("a long document is tried at a hundred paths, its first and its last among them", () => {
  const asked = new Set<string>(), { open, claims } = listWriter();
  const writer: Writer = { claims, open(bytes) {
    const o = open(bytes);
    if (o.ok) { const { remove } = o.document; o.document.remove = (path) => { asked.add(path); return remove!(path); }; }
    return o;
  } };
  const words = Array.from({ length: 250 }, (_, i) => `w${i}`).join("\n");
  assert.deepEqual(failures({ ...list(), writer, corpus: [enc.encode(words)], edits: () => [] }, "read-back"), []);
  assert.ok(asked.size === 100 && asked.has("/0") && asked.has("/249"), `${asked.size}`);
});

// A format whose address is its value, as a Markdown section is named by its heading: one word a line, `/word`.
const named: Writer = {
  claims: (location) => location.endsWith(".words"),
  open(bytes) {
    const text = decode(bytes);
    if (typeof text !== "string") return text;
    const find = (path: string) => wordsIn(text).find(w => `/${w.value}` === path) ?? no("edit-target-absent", `no ${path}`);
    return {
      ok: true,
      document: {
        locate(path) { const t = wrong(path) ?? find(path); return "ok" in t ? t : { ok: true, start: t.start, end: t.end }; },
        write(path, value) { const t = wrong(path, value) ?? find(path); return "ok" in t ? t : { ok: true, edit: { start: t.start, end: t.end, bytes: enc.encode(value as string) } }; },
      },
    };
  },
};
const renames = (...edits: { path: string; value: string; at?: string }[]): Host => ({
  writer: named,
  features: [],
  corpus: [enc.encode("Ada\nBruno\n")],
  // A word written twice names nothing, as a CSV row's key does.
  read(bytes) { const ws = wordsIn(latin.decode(bytes)).map(w => w.value); return { paths: ws.map(w => `/${w}`), at: (p) => (ws.filter(w => `/${w}` === p).length === 1 ? p.slice(1) : undefined) }; },
  edits: () => edits,
});

test("a write that moves its path reads back where the host names", () => {
  passes(renames({ path: "/Ada", value: "Carla", at: "/Carla" }));
  assert.deepEqual(failures(renames({ path: "/Ada", value: "Carla" }), "read-back")[0], "document 0: writing /Ada: /Ada does not read back as written");
  // What fails alone is not said again of its joining.
  assert.deepEqual(failures(renames({ path: "/Ada", value: "Carla" }, { path: "/Bruno", value: "Dora", at: "/Dora" }), "independent"), []);
});

test("two edits that land on one path are not joined: the name they share is the caller's", () => {
  passes(renames({ path: "/Ada", value: "Carla", at: "/Carla" }, { path: "/Bruno", value: "Carla", at: "/Carla" }));
  passes(renames({ path: "/Ada", value: "Carla", at: "/Carla" }, { path: "/Bruno", value: "Dora", at: "/Dora" }));
});

test("RFC 6901 syntax: steps, parent, below", () => {
  assert.deepEqual(steps("/a~1b/c~0d"), ["a/b", "c~d"]);
  assert.equal(steps("a"), undefined);
  assert.equal(steps("/~2"), undefined);
  assert.equal(parent("/a~1b/c"), "/a~1b");
  assert.equal(parent("/a"), "");
  assert.equal(parent(""), undefined);
  assert.ok(below("/a/b", "/a") && !below("/a", "/a") && !below("/ab", "/a") && below("/a", ""));
});

test("parent and below, by the path's text, say what its steps say, malformed paths included", () => {
  let paths = [""];
  for (let n = 0; n < 5; n++) paths = [...new Set(paths.flatMap(p => [p, ...["/", "~", "0", "1", "a"].map(c => p + c)]))];
  const read = new Map(paths.map(p => [p, steps(p)]));
  const spell = (s: string[]) => s.map(t => `/${t.replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
  for (const [p, s] of read) assert.equal(parent(p), s?.length ? spell(s.slice(0, -1)) : undefined, p);
  for (const [p, a] of read) for (const w of paths) if (w.length < 3) {
    const b = read.get(w);
    assert.equal(below(p, w), !!a && !!b && a.length > b.length && b.every((t, i) => a[i] === t), `${p} below ${w}`);
  }
});
