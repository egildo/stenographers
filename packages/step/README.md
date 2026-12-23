# @stenographers/step

Write one edited value back into the STEP file it was read from, over its old bytes, or add or remove one instance
whole, and touch nothing else. STEP here is ISO 10303-21, the clear-text encoding an IFC file is written in. A
value is spelled, and a new instance placed, as IfcOpenShell writes them, so a file IfcOpenShell wrote is written
again by it, after an edit made here, with no byte changed. FreeCAD and
ifcmerge call a file kept this way *Native IFC*.

The member knows the format and nothing of IFC: no schema, no attribute names, no property sets. Going from a wall
to the value of one of its properties is the caller's work, on its own model; the writer is given the address the
walk ends at.

## Install

```sh
npm install @stenographers/step
```

## What it is made of

One entry, `@stenographers/step/writer`:

- `stepWriter({ claims })`: Provenance's STEP writer, by shape (`claims`, `open` giving `locate` and `write`, and
  the features `add` and `remove`). `claims` answers for `.ifc`, `.stp`, `.step` and `.p21` unless given.
- `instances(bytes)`: the file's instances, each with its number, keyword, span and attributes, and each value with
  its kind, span, source and value: the reading the writer itself uses, so a caller pairs its model with the same
  bytes and needs no second parser.
- `real(x)` and `string(s)`: the two spellings.

**The file.** `ISO-10303-21;`, a `HEADER;` section, one `DATA;` section, `END-ISO-10303-21;`. An instance is
`#12=KEYWORD(attribute, …);`. Between any two tokens there may be spaces, line breaks and `/* comments */`, and an
instance may run over several lines: all of it is read and none of it is touched. The bytes are read one character
each, so a span is a byte span.

**Paths.** A JSON Pointer. Every instance is a root, and a path never leaves its instance.

| Path | Names |
| --- | --- |
| `""` | the file; located, not written |
| `/#19` | the instance numbered 19, from `#` to `;`; located, added and removed, not written |
| `/#19/0` | its first attribute; positions count from 0, as IfcOpenShell's `entity[0]` does |
| `/#15/0/1` | the second member of a list |
| `/#19/2/IFCREAL` | the value inside a typed value: the step is the type's keyword |

A reference (`#13`) is a leaf: a path does not go through it, so one value has one path; it is itself a value,
read and written like any other. A number is a good name
while a session lasts and a poor one across a run of the tool that owns the model, which may make an instance again
under a new number; naming an instance by a key of its own (IFC's GlobalId) is the next version.

**Values.**

| In the file | Read as | Written from |
| --- | --- | --- |
| `$` | `null` | `null` |
| `.T.` `.F.` | `true`, `false` | a boolean |
| `2150.` | a number | a number or a bigint over a real; a number where there is no old number |
| `12` | a bigint | a bigint or a whole number over an integer; a bigint where there is no old number |
| `'text'` | a string | a string, except over an enumeration |
| `.NOTDEFINED.` | the string `NOTDEFINED` | over an enumeration, a string that is a valid name |
| `(0.,1.5)` | an array | an array, each member by these rules |
| `IFCREAL(2150.)` | a `Map` of one entry, `IFCREAL` to `2150` | a `Map` of one entry whose key is a keyword |
| `#13` | a `Map` of one entry, `"#"` to `13` | a `Map` of one entry, `"#"` to a whole number from 1, a number or a bigint |
| `*`, `"0F"` | no value | never |

The old token decides where the value's own type cannot. JavaScript has one string for STEP's string and its
enumeration, and a caller may hold a whole number as a number or as a bigint. So a number or a bigint written over
a real is a real, and over an integer an integer; a string written over an enumeration is an enumeration, or is
refused when it is not a name. Where no old token helps, the value's type decides.

Writing `2160` at `/#19/2/IFCREAL` keeps the type; writing a `Map` at `/#19/2` sets it, also over `$`.

A reference is written wherever a value is: over a reference, over `$` or any other value, as a member of a list
written whole, inside a new instance. `"#"` is not a keyword, so the `Map` that is a reference is never taken for a
typed value. The member does not check that the instance named is in the file: it may be added by an edit staged
beside this one, which the member does not see. Keeping references whole is the caller's work.

Writing the value a token already holds, by meaning, answers its own bytes: a real another tool spelled `1.0`
stays `1.0`. The same inside a list written whole: a member that keeps its value keeps its bytes.

**Adding and removing an instance.** `add` at `/#19` takes a `Map` of one entry, the keyword to the list of the
instance's attributes, each by the rules a value has where no old token decides: a number is a real, a bigint an
integer, a string a string, a boolean `.T.` or `.F.`, `null` is `$`, an array a list, a keyword `Map` a typed value,
a `"#"` `Map` a reference. It writes `#19=KEYWORD(…);` and the file's line ending (its first break) where
IfcOpenShell writes number 19: before the first instance numbered higher, or before the `ENDSEC` that closes
`DATA;` when none is. IfcOpenShell writes its instances in number order whatever order they were made or read in,
and gives a new one the highest number plus one. In a file whose instances are not in number order, the same rule
goes by reading order: before the first instance, as read, numbered higher. IfcOpenShell sorts such a file at its
next save anyway.

`remove` at `/#19` takes the instance from `#` to `;`, with the line ending after it when the instance has a line of
its own; a complex instance is removed whole like any other. It does not look for the references that name the
instance: they may be written over, or their instances removed, by edits staged beside this one. Keeping references
whole is again the caller's work, the only one who sees every staged edit.

Each `add` and `remove` is worked out on the bytes as opened. Two instances added at one spot are two splices at
the same offset, and land in the order they are applied: Provenance applies them in the order they were staged, so
a caller stages new instances in number order. A member of a list is added or removed by writing the list whole.

**Spelling.** IfcOpenShell's, checked against IfcOpenShell 0.8.5 and against every real and string of a model it
wrote (51,519 reals, 11,735 strings).

- A real is C's `%.17g`, the fraction's trailing zeros dropped and the point kept: `2100.`, `0.5`,
  `4.3499999999999996`. The exponent form comes when the decimal exponent is below -4 or at least 17: `1.5E-05`,
  `1.E+17`. Negative zero is `-0.`. The digits are computed exactly, so a tie is rounded to even as C rounds it
  (`1125899906842624.25` is `…624.2`), where JavaScript's `toPrecision` rounds it up.
- An integer is its digits. IfcOpenShell holds 32 bits; this is said, not enforced.
- A string is in `'`. Printable ASCII is written as it is, a `'` doubled and a `\` doubled. Every other character
  goes in a run, `\X2\` and four hexadecimal digits each, closed by `\X0\`; a run that holds a character beyond
  U+FFFF is `\X4\` with eight digits each. `più` is `'pi\X2\00F9\X0\'`. Reading also takes `\X\hh` and `\S\c`.
- A list is `(a,b,c)`, with no space; a typed value `KEYWORD(v)`; an enumeration `.NAME.`.

A file from another author keeps every byte but the value written, its spaces and comments included, because the
splice is the value's token alone. The value itself is spelled IfcOpenShell's way.

**Refusals.** The shared codes, and one of its own: `instance-complex` for a path into a complex instance
(`#1=(A(…)B(…));`), whether to write, add or remove there. A path below a scalar, to a position past the end, or to
an instance that is not there is `edit-target-absent`. An infinity, a NaN, a fraction over an integer, a string that
is no name over an enumeration, a reference whose number is not a whole number from 1, a write over a derived
attribute (`*`), and a write to the file or to a whole instance are `edit-unrepresentable`. Every write is read
again with the member's own reader before it is answered, and is `edit-read-back` when it would not read as the
value given (a bigint no double holds, written over a real).

`add` is `edit-target-exists` at an instance, a value or the file already there; `path-malformed` at a first step
that is not `#` and a whole number from 1 with no leading zero; `edit-target-absent` below an instance that is not
there; `edit-parent-scalar` below a scalar or a reference; and `edit-unrepresentable` for a value that is not a
keyword `Map` over an array, for an attribute the format cannot hold, and anywhere below an instance, since a list
is written whole and an instance's attributes are its own. `remove` is `edit-target-absent` at an instance that is
not there and `edit-unrepresentable` at the file or anywhere below an instance: a list's member goes by writing the
list whole, an attribute by writing `$`. An instance to add is read again and is `edit-read-back` when it would not
read as given; a removal ends where a token ends, so what is left reads as it did. At `open`, `open-unreadable`: no
`DATA;` section, a second one, a string or a comment left open, a number that names two instances, a value nested over
500 deep, a file cut short.

## What it does not do

- **Name an instance by a key.** Paths are rooted at a number. The key (IFC's GlobalId) and `shifted`, for an edit
  that stays staged while the model's own tool runs, are the next version.
- **Keep the model whole.** It adds and removes instances and writes references, and checks none of them against
  the others: a reference to an instance that is not there, an instance no one names any more, an attribute missing
  for its entity, are all the caller's to avoid. The schema, which IfcOpenShell knows, is not known here.
- **Add or remove a member at a place in a list.** The list is written whole.
- **Add an attribute to an instance**, or remove one. An attribute is written; `$` empties it.
- **Write an enumeration where there was none**, or a binary anywhere. A string over `$` is a string, and so is a
  string in a new instance. A derived attribute (`*`) cannot be written in a new instance either.
- **Add a complex instance** (`#1=(A(…)B(…));`). One is removed whole.
- **Amend an edit staged inside a new instance.** `amend` is not declared.
- **Address the header**, or read the author's own way of spelling reals from the file.
- **Know IFC.** `IFCREAL(12)` is written if a caller asks for a bigint inside an `IFCREAL` over `$`.

## Conformance

It declares `add` and `remove`, and passes all seven laws of
[`@stenographers/stenography`](../stenography/spec.md) 0.4.0 over two fixtures, with no law known to fail:
`native.ifc`, 30 instances written by IfcOpenShell 0.8.5 holding every kind of value, and `awkward.ifc`, written by
hand with what other tools write and Part 21 allows. The suite removes instances and adds them back; where IfcOpenShell
would put them is in this package's own tests.
