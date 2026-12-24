# @stenographers/step

**Write an edited value of a STEP file, such as an IFC model, back over its old bytes, and touch nothing else.**

`house.ifc`, a building model cut down to two properties of a door:

```step
ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-11-09T14:53:39',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#19=IFCPROPERTYSINGLEVALUE('Head',$,IFCREAL(2100.),$); /* to the lintel */
#21=IFCPROPERTYSINGLEVALUE('Finish',$,IFCLABEL('oak'),$);
ENDSEC;
END-ISO-10303-21;
```

The head of the door goes up by five centimetres:

```js
document.write('/#19/2/IFCREAL', 2150);
```

```step
ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-11-09T14:53:39',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#19=IFCPROPERTYSINGLEVALUE('Head',$,IFCREAL(2150.),$); /* to the lintel */
#21=IFCPROPERTYSINGLEVALUE('Finish',$,IFCLABEL('oak'),$);
ENDSEC;
END-ISO-10303-21;
```

`2150` became `2150.`, since the value it replaces is a real. Numbers and text are spelled as [IfcOpenShell](https://ifcopenshell.org) spells them, so when that library next saves a file it wrote, this edit is the only difference.

## Install

```sh
npm install @stenographers/step
```

Node 22 or later. The module imports nothing, so a browser loads it as it is.

## Quick start

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { stepWriter } from '@stenographers/step/writer';

const file = readFileSync('house.ifc');
const opened = stepWriter().open(file);
if (!opened.ok) throw new Error(opened.reason);
const { document } = opened;

const answer = document.write('/#19/2/IFCREAL', 2150);
if (!answer.ok) throw new Error(answer.reason);

const { start, end, bytes } = answer.edit;
writeFileSync('house.ifc', Buffer.concat([file.subarray(0, start), bytes, file.subarray(end)]));
```

An answer is either an edit, the bytes to put in place of `start` to `end` of the file as opened, or a refusal:

```js
console.log(document.write('/#20/0', 'Sill'));
```

```output
{ ok: false, code: 'edit-target-absent', reason: 'no instance "#20"' }
```

This shape, the paths (JSON Pointers, [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901)) and the shared refusal codes are those of every stenographer. [`@stenographers/stenography`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/stenography) explains them once.

## The file and its paths

STEP here is the clear text of ISO 10303-21. The file's `DATA` section is a list of *instances*, each a number, a keyword and its attributes: `#19=IFCPROPERTYSINGLEVALUE(…);`. The writer answers for `.ifc`, `.stp`, `.step` and `.p21` unless `claims` says otherwise.

| Path | Names |
| --- | --- |
| `/#19/0` | the first attribute of instance 19, counted from 0 |
| `/#15/0/1` | the second member of a list |
| `/#19/2/IFCREAL` | the value inside a typed value, by the type's keyword |
| `/#19` | the instance: it can be located, added and removed, not written |
| `""` | the file: it can only be located |

A path never follows a reference into another instance. The numbers are good for one session: a tool that makes the model again may give the same door another number.

## Values

| In the file | As a value | Note |
| --- | --- | --- |
| `$` | `null` | |
| `.T.` and `.F.` | `true` and `false` | |
| `2150.` | `2150`, a number | |
| `12` | `12n`, a bigint | |
| `'oak'` | `'oak'` | |
| `.NOTDEFINED.` | `'NOTDEFINED'` | only over another enumeration |
| `(0.,1.5)` | `[0, 1.5]` | written whole |
| `IFCREAL(2150.)` | `new Map([['IFCREAL', 2150]])` | sets the type too |
| `#13` | `new Map([['#', 13]])` | |
| `*` and `"0F"` | none | no value writes a derived attribute or a binary, and a `*` cannot be written over |

The old value settles what JavaScript cannot tell apart. Over a real, a number and a bigint are both written as a real, and over an integer both as an integer. Over an enumeration, a string is its name. Where there is no old value to go by, a number is a real, a bigint an integer and a string a string.

A value that already says the same keeps its spelling: `1.0` from another tool stays `1.0`.

## Adding and removing an instance

```js
const glazed = new Map([['IFCPROPERTYSINGLEVALUE', ['Glazed', null, new Map([['IFCBOOLEAN', true]]), null]]]);
const { edit } = document.add('/#20', glazed);
console.log(new TextDecoder().decode(edit.bytes));
```

```output
#20=IFCPROPERTYSINGLEVALUE('Glazed',$,IFCBOOLEAN(.T.),$);
```

A new instance goes where IfcOpenShell would write it, before the first with a higher number, and otherwise at the end of the section. Several can be asked of one file as opened, since the spans of different instances never overlap. Where two go to the same place, put the lower number first. `remove('/#20')` takes the instance and, if it has a line of its own, the line.

**The writer checks no reference.** It cannot see the other edits that wait beside this one, so a reference to an instance that is not there, and an instance that nothing names any more, are the program's to avoid.

## What it refuses

Beside the shared codes it has `instance-complex`, for a path into an instance that has several keywords (`#1=(A(…)B(…));`). Such an instance can only be located and removed. A NaN, an infinity and a fraction over an integer are `edit-unrepresentable`.

A file does not open when it has no `DATA` section or more than one, when one number names two instances or is past 9007199254740991, the last a JavaScript number holds exactly, when values nest more than 500 deep, or when a string, a comment or the file itself is cut short.

## What it does not do

- It knows no IFC: which attribute is a door's height, or how many attributes a door has, is the schema's to say. [`@stenographers/express`](https://codeberg.org/egildo/stenographers/src/branch/main/packages/express) reads the schema.
- It adds no attribute to an instance and no member to a list, except by writing the list whole. That drops any comment between the members.
- It does not write the header.
- It checks no range. IfcOpenShell holds an integer in 32 bits, and a larger one is written as asked.

## The reading underneath

`instances(bytes)` gives every instance with its number, keyword, span and attributes, and every attribute with its kind, span, source and value, so that a program can find the path it needs. `attributes` is worked out when first asked for, and a copy made with spread or `JSON.stringify` lacks it. `real(x)` and `string(s)` give the two spellings: `4.35` is `4.3499999999999996`, and `più` is `'pi\X2\00F9\X0\'`.

## Status

Passes all seven laws of the stenographers' suite, over a file IfcOpenShell 0.8.5 wrote and one written by hand with what other tools do. Before 1.0 a minor version may break something: the [changelog](https://codeberg.org/egildo/stenographers/src/branch/main/packages/step/CHANGELOG.md) lists breaks first.

## License

[MIT](LICENSE)
