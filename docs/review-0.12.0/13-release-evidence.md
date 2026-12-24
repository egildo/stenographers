# Make the release prove which runtimes, packages and buildingSMART files it actually exercised

**Proposed release gate · all packages · reproducible coverage difference · v0.12.0**

The strongest production evidence in this repository is the work that happens outside the seven laws. The schema reader predicts the shape of real IFC instances. XML insertions go through xmllint. Repacked archives go through unrelated readers. The [tag workflow](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/.github/workflows/publish.yml#L10-L30) checks out the mirror, installs the lockfile, runs the workspace tests on Node 24 and proceeds to publication. It contains no step provisioning those sibling datasets or asserting which independent readers ran.

## Two green runs with different meanings

With the datasets available beside the checkout on macOS and Node 25.6.1, `npm test` passed all 424 tests with zero test-level skips. The EXPRESS integration discovered 468 files, read 390 and checked **2,976,872 instances**. The other 78 files were Git LFS pointers. The ZIP comparison checked 71 BCF archives and 385 entries. The XML insertion test reported 1,109 insertions across 81 markups. A zero skip count at the runner level already hides some input-level omissions.

To reproduce the other environment, point the four roots to a nonexistent directory and select the integration tests.

```sh
missing="$(mktemp -d)/absent"
IFC_SCHEMAS="$missing" IFC_SAMPLES="$missing" \
IDS_OFFICIAL="$missing" BCF_OFFICIAL="$missing" \
node --test --test-name-pattern='official|from, against' \
  packages/express/test/official.test.js \
  packages/zip/test/official.test.js packages/zip/test/pack.test.js \
  packages/xml/test/make.test.js packages/xml/test/stenography.test.js
```

This selected run exited successfully. Four tests skipped and one passed with “0 official files and one built here”. This is expected local behaviour. It is also a demonstration that a successful exit code cannot certify corpus coverage. Some exact count checks are conditional on default paths, including [EXPRESS](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/express/test/official.test.js#L26-L45) and [IDS](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/xml/test/stenography.test.js#L59-L80). Setting environment variables in CI alone leaves a partial checkout hard to detect.

## A second distinction at the runtime boundary

On Node 22.0.0, all ten primary workspace imports succeeded after building stenography. Running `node --test packages/stenography/test/check.test.ts` failed with `ERR_UNKNOWN_FILE_EXTENSION` before any assertion. The [package script](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/package.json) runs `tsc` under a [noEmit configuration](https://codeberg.org/egildo/stenographers/src/commit/91de463b56575953b730995962602a2cd8dd5565/packages/stenography/tsconfig.json), then executes TypeScript source directly. [Node’s TypeScript history](https://nodejs.org/api/typescript.html) places unflagged type stripping on the 22 line at 22.18.0. This establishes a contributor workflow mismatch. It says nothing adverse about the already emitted JavaScript on 22.0.0.

I also ran `npm pack --workspaces` after the build and installed all ten tarballs into an empty project outside the checkout. All 16 exported paths imported on Node 22.0.0, 24.7.0 and 25.6.1. On each runtime, packing and reading a 1,500-byte compressible entry returned the original payload. This is a useful baseline for a consumer smoke test. It covers module loading and one ZIP operation. The full workspace run above was on 25.6.1 only.

## A release should carry a small evidence record

Keep the fast suite runnable offline. Give the candidate release a separate, required integration job. Record each dataset revision, expected inventory, explicitly permitted exclusions and the actual counts. Fetch or mount the permitted upstream inputs at test time and respect their distribution terms. Preserve the existing treatment of known bad samples, but fail on an unexpected missing file, LFS stub, unknown schema or absent required reader. A deliberately smaller pinned corpus with stable coverage is more useful than an unbounded “whatever is installed” gate.

Use [npm pack](https://docs.npmjs.com/cli/v11/commands/npm-pack/) to test what consumers install. Install the candidate tarballs outside the workspace and exercise their exported paths on the minimum supported runtime and the publication runtime. Run a small browser fixture for Markdown DOM conversion, CSS bundling and ZIP streams. A browser smoke test need only exercise the runtime differences. Store the package versions, test counts, reader versions and corpus summary with the commit that passed, and require that commit before publication.

## Acceptance criteria

- [ ] A contributor can still run local tests without external corpora. The release job fails clearly when one required corpus, reader or expected sample is missing. Test the failure path.
- [ ] Print separate counts for discovered, processed and excluded inputs with reasons. Make the current 78 LFS pointers an explicit inventory decision.
- [ ] Document a supported contributor Node floor or compile the tests to JavaScript. Check the advertised consumer runtime against packed artifacts independently.
- [ ] Make candidate validation available before tagging. Reuse its results only for the same commit and artifacts, and keep publication credentials confined to the publishing job.
