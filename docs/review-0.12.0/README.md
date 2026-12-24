# Production review of stenographers v0.12.0

**Outcome, 24 December 2026.** Drafts 02 to 09 and 12 are mended in v0.13.0, each with a test. Drafts 01, 10, 11 and 13 are open. The rest of this folder is the review as it was written, of v0.12.0.

Review of [91de463](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565) across all ten packages, the 0.4.0 specification, test hosts and publication workflow. Each numbered file is a standalone Codeberg issue draft. Its first heading is the proposed title. The numbers below are local reading order. Nothing was filed.

**Recommendation. Hold the production-readiness claim until the writer can reliably identify the value being changed, preserve unrelated addresses, and give the caller a meaningful way to verify a batch.** The most serious examples return success. A Markdown promotion adopts a sibling, a STEP pointer selects a different instance, and a ZIP save can combine one revision’s payload with another revision’s checksum. All three are easy to miss in a diff.

## What to preserve

The small interface is a real advantage. Given original bytes and one intended change, the writer can keep the author’s spelling, prove the smallest relevant piece and refuse an edit it cannot justify. The application retains ownership of storage, reconciliation and domain checks. The right unit of verification depends on the grammar. An XML attribute can be checked between its delimiters. A Markdown heading can move the ownership of a chapter several pages away. A BCF archive has a directory that repeats entry metadata, so ZIP’s distinct copy-and-pack interface is justified.

Two precedents clarify where this project can be more demanding. [Recast](https://github.com/benjamn/recast#usage) demonstrates the value of recovering the original source through a parse and print, while [Roslyn](https://learn.microsoft.com/en-us/dotnet/csharp/roslyn-sdk/work-with-syntax) explicitly retains tokens and trivia for full fidelity. Stenographers can often leave source completely opaque outside the chosen interval. In return they need to establish two properties separately. The bytes outside the interval must survive, and the reader must continue to assign the intended meaning to those bytes. The second property is where most of these findings live.

## Proposed release order

| Draft | Why it belongs in the plan |
| --- | --- |
| [01 · Batch semantics](01-batch-semantics.md) | Settle original versus final coordinates, and show a caller verifying all destinations. |
| [02 · Markdown outline](02-markdown-outline.md) | A change of rank moves an unedited sibling. |
| [03 · STEP identity](03-step-addresses.md) | Two distinct decimal identifiers can become one address. |
| [04 · ZIP snapshots](04-zip-snapshots.md) | Buffer reuse during a save can yield an unreadable entry. Define ownership for synchronous documents too. |
| [05 · Conformance](05-conformance.md) | A no-op removal and two unusable features pass the seven laws. |
| [06 · Embedded Unicode](06-embedded-unicode.md) | Field decoding consumes the first character of a filename or quoted string. |
| [07 · Refusals](07-refusals.md) | Valid values can escape the result protocol by throwing or returning undefined. |
| [08 · HTML whitespace](08-html-whitespace.md) | The indentation algorithm duplicates significant text. |
| [09 · CSS import order](09-css-import-order.md) | An inserted import can survive PostCSS and be invalid under the cascade grammar. |
| [10 · JSON precision](10-json-numbers.md) | Decide what an exact integer request means when a decimal token was rounded. |
| [11 · Offset cost](11-offset-cost.md) | A repeatable CSV workload spends 319 MiB of cumulative encoder output on 256 one-byte writes. |
| [12 · STEP terminator](12-step-terminator.md) | A truncated section gets through both open and write. |
| [13 · Release evidence](13-release-evidence.md) | Require evidence about the inputs and runtimes actually checked before publication. |

I would start with **01 and 05** to establish how to judge the result, while fixing **02, 03 and 04** independently. Turn **06–09 and 12** into focused regression tests in their packages. Use **13** to enforce the checks on a candidate. **10** calls for an explicit compatibility decision. **11** supplies an optimization baseline. I would keep the latter off the critical path unless large batches are part of the promised workload.

For an editor, the release demonstration should change one section, preserve its neighbouring addresses, reject a colliding destination and save against a known revision. For building workflows, resolve an attribute with EXPRESS, edit its exact STEP instance, and independently exercise the XML and ZIP path by editing one BCF markup while preserving the original image entries. These are proposed integration scenarios. The review ran the existing corpus checks and the smaller reproductions below.

## Reproducing the evidence

From the repository root with dependencies installed, run the existing suite and then the separate [review probes](probes.mjs).

```sh
npm test
node docs/review-0.12.0/probes.mjs
```

On Node 25.6.1 the suite passed **424 of 424** tests with zero test-level skips. The EXPRESS integration read 390 IFC files and explicitly excluded 78 Git LFS pointers. The separate probes exposed **13 failing checks across nine drafts**. One of those checks reports `ERROR` because CSV throws. `OBSERVE` marks a contract example, policy choice or measurement with no pass criterion. The probe script reports by default. Append `--strict` to exit nonzero when any proposed regression check fails. It is intentionally outside the workspace test scripts. The checker probes inject faulty methods into fresh documents in memory. The performance probe temporarily counts encoder output and restores the original method.

All 16 exports from ten locally packed npm artifacts loaded in a separate consumer on Node 22.0.0, 24.7.0 and 25.6.1. The TypeScript source test failed on 22.0.0. The HTML and Markdown work used the repository’s Node parsers and test DOM. CSS ordering was checked against the specification and emitted source. No live browser, production filesystem race or actual publication was tested. The priority assignments are recommendations based on the consequences of successful wrong answers, with no estimate of their frequency in deployed systems.
