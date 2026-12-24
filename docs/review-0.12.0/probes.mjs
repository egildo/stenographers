// Manual companion to the review. Run from the checkout after building stenography.
// --strict sets a failing exit status for the proposed defect regressions only.
import '../../packages/markdown/test/dom.js'
import { markdownWriter, outline } from '@stenographers/markdown/writer'
import { parseMarkdown } from '@stenographers/markdown/parse'
import { jsonWriter, tree } from '@stenographers/json/writer'
import { csvWriter } from '@stenographers/csv/writer'
import { cssWriter } from '@stenographers/css/writer'
import { htmlWriter } from '@stenographers/html/writer'
import { stepWriter, instances } from '@stenographers/step/writer'
import { archive, pack, content } from '@stenographers/zip/writer'
import { check } from '@stenographers/stenography/check'

const file = s => Buffer.from(s)
const text = b => Buffer.from(b).toString()
const open = (w, s) => {
  const r = w.open(file(s))
  if (!r.ok) throw Error(r.reason)
  return r.document
}
// These fixtures use different starts. No tie policy is needed.
function apply(s, ...answers) {
  let b = file(s)
  for (const r of answers) if (!r.ok) throw Error(r.reason)
  for (const {start, end, bytes} of answers.map(r => r.edit).sort((a,b) => b.start - a.start)) {
    b = Buffer.concat([b.subarray(0,start), bytes, b.subarray(end)])
  }
  return text(b)
}

let failures = 0
async function probe(label, run) {
  try {
    const {ok, detail} = await run()
    if (ok === false) failures++
    console.log(ok === undefined ? 'OBSERVE' : ok ? 'PASS' : 'FAIL', label, detail)
  } catch (e) {
    failures++
    console.log('ERROR', label, e.message)
  }
}

await probe('01  original list coordinates', () => {
  const s = '["mon","wed","fri"]', d = open(jsonWriter(),s)
  return {detail: apply(s,d.add('/1','tue'),d.write('/2','FRI'))}
})
await probe('01  colliding CSV destinations', () => {
  const s = 'id,title\na,One\nb,Two\n', w = csvWriter(), d = open(w,s)
  const row = title => new Map([['id','c'],['title',title]])
  const r = w.open(file(apply(s,d.write('/a',row('One')),d.write('/b',row('Two')))))
  return {detail: {opened:r.ok, target:r.ok ? r.document.locate('/c') : r.code}}
})
await probe('02  unaffected sibling address', () => {
  const s = '# A\n\n## B\n\n## C\n\nText.\n'
  const r = open(markdownWriter(),s).write('/A/B',[['<h1>B</h1>','## B',false]])
  if (!r.ok) return {ok:r.code === 'edit-read-back',detail:r.code}
  const out = apply(s,r), runs = outline(parseMarkdown(out),out).runs
  return {ok:runs.has('/A/C'), detail:[...runs.keys()]}
})
const step = stepWriter()
await probe('03  neighbouring STEP identifier', () => {
  const s = 'DATA;#9007199254740993=X(1);ENDSEC;', r = step.open(file(s))
  if (!r.ok) return {ok:r.code === 'open-unreadable',detail:r.code}
  const wrong = r.document.write('/#9007199254740992/0',2)
  const own = r.document.locate('/#9007199254740993/0')
  return {ok:!wrong.ok && own.ok,detail:{wrongTargetAccepted:wrong.ok,exactTargetFound:own.ok}}
})
await probe('03  exact reference read-back', () => {
  const s = 'DATA;#1=X($);ENDSEC;', id = 9007199254740993n
  const r = open(step,s).write('/#1/0',new Map([['#',id]]))
  if (!r.ok) return {ok:true,detail:r.code}
  const actual = instances(file(apply(s,r)))[0].attributes[0].value.get('#')
  return {ok:BigInt(actual) === id,detail:actual}
})
await probe('04  reuse buffer during compression', async () => {
  const bytes = file('abc'.repeat(500)), before = Buffer.from(bytes)
  const pending = pack([{name:'x',bytes}])
  bytes.fill(97)
  const z = await pending, [entry] = archive(z).entries
  try {
    const saved = await content(z,entry)
    return {ok:before.equals(saved),detail:{method:entry.method,bytes:saved.length}}
  } catch (e) { return {ok:false,detail:e.message} }
})

// Extend a correct base writer with deliberately defective optional methods.
function audit(features) {
  const base = jsonWriter()
  let calls = 0
  const writer = {...base, open(b) {
    const r = base.open(b)
    if (!r.ok) return r
    const d = r.document
    for (const k of ['add','remove','amend','shifted']) delete d[k]
    for (const k of features) {
      if (k === 'shifted') d[k] = () => true
      else if (k === 'remove') d[k] = () => {
        calls++
        return {ok:true,edit:{start:0,end:0,bytes:new Uint8Array()}}
      }
      else d[k] = () => { calls++; throw Error('unimplemented') }
    }
    return r
  }}
  const findings = check({
    writer, features, corpus:[file('[1,2]')],
    read(b) {
      const xs = tree(text(b)).value
      return {paths:xs.map((_,i) => '/' + i), at:p => xs[p.slice(1)]}
    },
    edits:() => [{path:'/1',value:3}],
    equal:(a,b) => Object.is(a,b) || (a === 1 && b === 1n)
  })
  const flagged = findings.filter(f => f.failures.length).map(f => f.law)
  return {ok:flagged.length > 0,detail:{calls,flagged}}
}
await probe('05  checker detects inert removal', () => audit(['remove','shifted']))
await probe('05  checker detects unusable methods', () => audit(['add','amend']))

await probe('06  ZIP filename', async () => {
  const name = '\uFEFFsheet.xml'
  const z = await pack([{name,bytes:file('abc')}])
  const actual = archive(z).entries[0].name
  return {ok:actual === name,detail:{firstCodePoint:actual.codePointAt(0)}}
})
await probe('06  STEP literal versus escape', () => {
  const read = value => instances(file("DATA;#1=X('" + value + "');ENDSEC;"))[0].attributes[0].value
  const literal = read('\uFEFFOak'), escaped = read('\\X2\\FEFF\\X0\\Oak')
  return {ok:literal === escaped && literal === '\uFEFFOak', detail:[literal.length,escaped.length]}
})
function refusal(ask) {
  const r = ask()
  return {ok:r?.ok === false && r.code === 'edit-unrepresentable' && !!r.reason, detail:r}
}
await probe('07  CSV key type', () => refusal(() =>
  open(csvWriter(),'id,v\na,10\n').add('/b',new Map([['id',1n]]))))
await probe('07  STEP real overflow', () => refusal(() =>
  open(step,'DATA;#1=X(1.);ENDSEC;').write('/#1/0',10n ** 400n)))
await probe('08  significant HTML whitespace', () => {
  const s = '<body><main id=a>\u00a0<p>two</p></main></body>'
  const r = open(htmlWriter(),s).write('/a',[['<p>New</p>',null,false],['<p>two</p>','<p>two</p>',true]])
  if (!r.ok) return {ok:true,detail:r.code}
  const out = apply(s,r)
  return {ok:out.split('\u00a0').length === 2,detail:out.replaceAll('\u00a0','[NBSP]')}
})
await probe('09  CSS statement order', () => {
  const s = '@namespace svg url(http://www.w3.org/2000/svg);\nsvg|a { color: red }'
  const r = open(cssWriter(),s).add('/@import "theme.css"',null)
  if (!r.ok) return {ok:true,detail:r.code}
  const out = apply(s,r)
  return {ok:out.includes('@import') && out.indexOf('@import') < out.indexOf('@namespace'),detail:JSON.stringify(out)}
})
await probe('10  JSON numeric policy', () => {
  const s = '9007199254740993.0', r = open(jsonWriter(),s).write('',9007199254740992n)
  return {detail:{read:tree(s).value,after:r.ok ? apply(s,r) : r.code}}
})
await probe('11  CSV encoding work', () => {
  const n = 65536, id = i => String(i).padStart(6,'0')
  const s = 'id,v\n' + Array.from({length:n},(_,i) => id(i)+',é\n').join('')
  const d = open(csvWriter(),s), original = TextEncoder.prototype.encode
  let calls = 0, emitted = 0
  try {
    TextEncoder.prototype.encode = function (...args) {
      const b = original.apply(this,args)
      calls++
      emitted += b.length
      return b
    }
    for (let k=1; k<=256; k++) if (!d.write('/'+id(n-k)+'/v','B').ok) throw Error('refused')
  } finally { TextEncoder.prototype.encode = original }
  return {detail:{size:Buffer.byteLength(s),calls,emitted}}
})
await probe('12  STEP section delimiter', () => {
  const outcomes = ['ENDSEC;','ENDSEC /* note */ ;','ENDSEC','ENDSECTION;'].map(end => {
    const r = step.open(file('DATA;#1=X(1);'+end))
    return r.ok ? r.document.write('/#1/0',2).ok : r.code
  })
  return {ok:outcomes.slice(0,2).every(x => x === true) &&
    outcomes.slice(2).every(x => x === 'open-unreadable'),detail:outcomes}
})
console.log(failures, 'proposed regression checks failed on', process.version)
if (failures && process.argv.includes('--strict')) process.exitCode = 1
