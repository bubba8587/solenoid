# Bleeding edge, 2026-12-19

Every dependency at its newest release and the newest platform features tried out, rebased onto `develop` @ `b53368a07` by `.github/workflows/bleeding-edge.yml`. The branch keeps its own commits across runs: dependency bumps, fixes and experiments made here ride along on every rebase. The weekly reading of the release notes (what breaks, what's new, what's worth using) is in [ANALYSIS.md](ANALYSIS.md).

**11 of 17 checks fail.** Today 3 direct dependencies moved (0 across a major), 25 transitive. rustc 1.100.1 (20ddd0171 2026-11-25), Node v26.15.0.

## This branch on its base

Rebased from `b53368a07` onto `develop` @ `b53368a07`: 68 commits carried, one bump added.

- `a59041a60` Bleeding edge 2026-10-30: every dependency at its newest, on rust-port
- `7f2a88749` Bleeding edge: the experiments ledger
- `6f793e255` Bleeding edge: its leaves and specs, on this branch only, and ready-to-port verdicts
- `ea38b193a` Bleeding edge: uuids for its leaves, and the renumbering in its spec
- `da18df1c9` Bleeding edge: four platform features ported to rust-port
- `6670bc8ef` Bleeding edge: focusgroup ported too
- `fe622dc4c` Bleeding edge: a ready finding ports as it stands
- `1f2b0d771` Bleeding edge: the wasm-bindgen 0.2.130 port is on rust-port
- `0770f6e71` Bleeding edge: a finding is one commit, ported with port.mjs
- `36a44909d` Bleeding edge 2026-10-31: dependencies to their newest
- `a43d05d7b` Bleeding edge: the report lists the toolchain that moved since the last run, with its release notes
- `fc683967c` Bleeding edge: the toolchain and dependency features in use, from their release notes
- `4c175f7d8` B26 edgeReadsReleaseNotes: every bump on bleeding-edge is read through its release notes
- `6a1ea9969` Bleeding edge: the release notes read for the 23 dependencies ahead of rust-port
- `d546d6b8e` Bleeding edge report 2026-11-01: 0 failing checks, on develop
- `7c48a5635` Bleeding edge analysis 2026-11-01
- `a1ebb40bd` Bleeding edge 2026-11-02: dependencies to their newest
- `79dfa44f1` Bleeding edge 2026-11-03: dependencies to their newest
- `84b3ae4c4` Bleeding edge 2026-11-04: dependencies to their newest
- `bdc84d50a` Bleeding edge 2026-11-05: dependencies to their newest
- `f2e480bdb` Bleeding edge 2026-11-06: dependencies to their newest
- `6558a8950` Bleeding edge 2026-11-07: dependencies to their newest
- `cbcee0919` Bleeding edge 2026-11-08: dependencies to their newest
- `7752ce30d` Bleeding edge report 2026-11-08: 0 failing checks, on develop
- `9e9b0d72a` Edge: React Flow 13.0.0-next.3, its split stores
- `ceb7e80a0` Bleeding edge 2026-11-09: dependencies to their newest
- `97b3038be` Bleeding edge 2026-11-10: dependencies to their newest
- `04372aa74` Bleeding edge 2026-11-11: dependencies to their newest
- `3d80e6804` Bleeding edge 2026-11-12: dependencies to their newest
- `a1cca2421` Bleeding edge: Rust 1.100 read against the crates, with its sweep script and an allocation probe
- `311351420` Bleeding edge: the Rust 1.100 report names the checks that ran
- `6d23971ce` Bleeding edge: stable Rust, and no crate cooldown here
- `5f6707fe0` Bleeding edge: the Rust 1.100 findings after develop's pin moved
- `3de481aa2` Bleeding edge: the Rust 1.100 findings are ported to develop
- `16d2f5d17` Bleeding edge 2026-11-13: dependencies to their newest
- `7746d23ef` Bleeding edge 2026-11-14: dependencies to their newest
- `a0c81955d` Bleeding edge 2026-11-15: dependencies to their newest
- `5441ceaa8` Bleeding edge 2026-11-16: dependencies to their newest
- `ebf661add` Bleeding edge 2026-11-17: dependencies to their newest
- `3d89336dc` Bleeding edge 2026-11-18: dependencies to their newest
- `cf7acd321` Bleeding edge 2026-11-19: dependencies to their newest
- `5d6fe5eb5` Bleeding edge 2026-11-20: dependencies to their newest
- `7fcbca230` Bleeding edge 2026-11-21: dependencies to their newest
- `7a8433680` Bleeding edge 2026-11-22: dependencies to their newest
- `102c417c5` Bleeding edge 2026-11-23: dependencies to their newest
- `bfb28f1b3` Bleeding edge 2026-11-24: dependencies to their newest
- `dce0c1b73` Bleeding edge 2026-11-25: dependencies to their newest
- `ed62fe862` Bleeding edge 2026-11-26: dependencies to their newest
- `8831f243f` Bleeding edge 2026-11-27: dependencies to their newest
- `d261922a1` Bleeding edge 2026-11-28: dependencies to their newest
- `a93d53d85` Bleeding edge 2026-11-29: dependencies to their newest
- `fdf932888` Bleeding edge 2026-11-30: dependencies to their newest
- `1923804a1` Bleeding edge 2026-12-02: dependencies to their newest
- `78e70d77f` Bleeding edge 2026-12-03: dependencies to their newest
- `7d2d77618` Bleeding edge 2026-12-04: dependencies to their newest
- `592d92448` Bleeding edge 2026-12-05: dependencies to their newest
- `3652ed3fc` Bleeding edge 2026-12-06: dependencies to their newest
- `26bbd0592` Bleeding edge 2026-12-07: dependencies to their newest
- `7d8f734c7` Bleeding edge 2026-12-08: dependencies to their newest
- `0d14e471a` Bleeding edge 2026-12-10: dependencies to their newest
- `700d294e6` Bleeding edge 2026-12-11: dependencies to their newest
- `df954a11c` Bleeding edge 2026-12-12: dependencies to their newest
- `c57bfaa8d` Bleeding edge 2026-12-13: dependencies to their newest
- `a357a0914` Bleeding edge 2026-12-15: dependencies to their newest
- `57e0c6351` Bleeding edge 2026-12-16: dependencies to their newest
- `8324d7c44` Bleeding edge 2026-12-16: dependencies to their newest
- `588a1a1b7` Bleeding edge 2026-12-17: dependencies to their newest
- `15a088332` Bleeding edge 2026-12-18: dependencies to their newest

**Findings: 1 of 1 port onto `develop` alone** (cherry-picked with `port.mjs`, generated files rebuilt, typecheck and unit tests run there). Whether a finding is ready also takes the engine check in its spec row.

- ✅ `9e9b0d72a` Edge: React Flow 13.0.0-next.3, its split stores

<details><summary>39 npm direct dependencies ahead of develop</summary>

| Package | On base | Here |
|---|---|---|
| `@anthropic-ai/sdk` | ^1.5.0 | ^1.23.0 |
| `@fontsource-variable/atkinson-hyperlegible-mono` | ^5.3.0 | ^5.3.1 |
| `@fontsource-variable/atkinson-hyperlegible-next` | ^5.3.0 | ^5.3.1 |
| `@lezer/common` | ^1.5.5 | ^1.5.7 |
| `@lezer/javascript` | ^1.5.6 | ^1.5.8 |
| `@tanstack/react-virtual` | 3.15.0 | 3.15.4 |
| `@tauri-apps/api` | ^2.12.2 | ^2.13.0 |
| `@tauri-apps/cli` | ^2.12.1 | ^2.13.1 |
| `@tauri-apps/plugin-dialog` | ^2.8.1 | ^2.9.0 |
| `@tauri-apps/plugin-fs` | ^2.6.0 | ^2.8.0 |
| `@tauri-apps/plugin-opener` | ^2.7.0 | ^2.7.3 |
| `@types/node` | ^26.6.5 | ^26.6.12 |
| `@types/react` | ^19.2.18 | ^19.3.4 |
| `@types/react-dom` | ^19.2.7 | ^19.3.0 |
| `@vitejs/plugin-react` | ^6.2.1 | ^6.3.1 |
| `@xyflow/react` | ^13.0.1 | 13.1.0 |
| `@xyflow/system` | 1.0.0 | 1.0.2 |
| `colord` | ^2.10.0 | ^2.14.1 |
| `dompurify` | ^3.4.16 | ^3.5.1 |
| `elkjs` | ^0.12.0 | ^0.12.2 |
| `eslint` | ^9.39.5 | ^10.17.0 |
| `eslint-plugin-obsidianmd` | ^0.5.1 | ^0.6.0 |
| `katex` | ^0.19.0 | ^0.19.1 |
| `magic-string` | 0.30.21 | 1.5.1 |
| `marked` | ^18.1.3 | ^18.4.2 |
| `obsidian` | ^1.14.4 | ^1.16.0 |
| `papaparse` | ^5.7.0 | ^5.7.2 |
| `postcss` | 8.5.32 | 8.5.35 |
| `puppeteer-core` | ^25.13.0 | ^26.3.0 |
| `react` | ^19.3.0 | ^19.3.1 |
| `react-dom` | ^19.3.0 | ^19.3.1 |
| `react-is` | ^19.3.0 | ^19.3.1 |
| `recharts` | ^3.10.1 | ^3.11.3 |
| `rollup-plugin-license` | ^3.7.1 | ^3.7.2 |
| `three` | 0.186.1 | 0.187.0 |
| `tsrs` | 0.20.1-ts7.1.0-beta | 7.1.0 |
| `typescript-eslint` | ^8.72.2 | ^8.76.0 |
| `vite` | ^8.3.4 | ^8.4.4 |
| `vitest` | ^5.1.0 | ^5.1.2 |

</details>

## Checks

| | Check | Time |
|---|---|---|
| ❌ | Engine module builds (npm run build:wasm) | 35s |
| ✅ | Site snapshots regenerate (node scripts/prerender-site.mjs) | 17s |
| ✅ | Typecheck | 1s |
| ❌ | Unit tests | 27s |
| ✅ | Site build | 3s |
| ✅ | Headless CLI build | 2s |
| ❌ | Obsidian plugin build | 31s |
| ❌ | crates/solenoid-core: clippy | 34s |
| ❌ | crates/solenoid-core: tests | 39s |
| ❌ | crates/solenoid-graph: clippy | 32s |
| ❌ | crates/solenoid-graph: tests | 37s |
| ❌ | crates/solenoid-parquet: clippy | 24s |
| ❌ | crates/solenoid-parquet: tests | 38s |
| ✅ | crates/solenoid-schedule: clippy | 2s |
| ✅ | crates/solenoid-schedule: tests | 3s |
| ❌ | crates/solenoid-core: clippy (wasm) | 54s |
| ❌ | Desktop shell compiles (src-tauri) | 0s |

Setup steps that failed:

- ❌ cargo: src-tauri lockfile

## Direct dependencies that moved today

| | Package | Where | From | To | Notes |
|---|---|---|---|---|---|
|  | `@anthropic-ai/sdk` | npm | 1.22.0 | 1.23.0 | [releases](https://github.com/anthropics/anthropic-sdk-typescript/releases) |
|  | `@tanstack/react-virtual` | npm | 3.15.3 | 3.15.4 | [releases](https://github.com/TanStack/virtual/releases) |
|  | `tsrs` | npm | 7.1.0-rc.5 | 7.1.0 | [releases](https://github.com/oxc-project/tsrs/releases) |

<details><summary>25 transitive changes</summary>

| Package | Where | From | To |
|---|---|---|---|
| `@cacheable/memory` | npm | 2.2.0 | 2.2.2 |
| `@cacheable/utils` | npm | 2.5.0 | 2.5.2 |
| `@tanstack/virtual-core` | npm | 3.22.1 | 3.22.2 |
| `@tsrs/darwin-arm64` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/darwin-x64` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/linux-arm64-gnu` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/linux-arm64-musl` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/linux-x64-gnu` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/linux-x64-musl` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/win32-arm64` | npm | 7.1.0-rc.5 | 7.1.0 |
| `@tsrs/win32-x64` | npm | 7.1.0-rc.5 | 7.1.0 |
| `block-buffer` | solenoid-core | 0.12.2 | 0.12.3 |
| `block-buffer` | solenoid-graph | 0.12.2 | 0.12.3 |
| `block-buffer` | solenoid-parquet | 0.12.2 | 0.12.3 |
| `cacheable` | npm | 2.5.0 | 2.6.0 |
| `file-entry-cache` | npm | 11.1.5 | 11.1.7 |
| `flat-cache` | npm | 6.1.23 | 6.1.25 |
| `hashery` ⚠️ | npm | 1.5.1 | 3.0.6 |
| `hashery (in @keyv/bigmap)` | npm | (new) | 1.5.1 |
| `hookified` ⚠️ | npm | 1.15.1 | 3.3.0 |
| `hookified (in @keyv/bigmap)` | npm | (new) | 1.15.1 |
| `hookified (in qified)` | npm | 2.2.0 | (gone) |
| `minimatch` | npm | 11.0.18 | 11.0.19 |
| `qified` ⚠️ | npm | 0.10.1 | 0.13.4 |
| `ws` | npm | 8.23.3 | 8.23.4 |

</details>

## Security audits

- npm: 4 moderate, 4 total
- crates/solenoid-core: none
- crates/solenoid-graph: none
- crates/solenoid-parquet: none
- crates/solenoid-schedule: none
- src-tauri: RUSTSEC-2026-0628 calamine 0.38.0: calamine: crafted .xls / .xlsb / .ods files cause panics and unbounded allocations (DoS); RUSTSEC-2026-0650 serde_json 1.0.154: Parsing Value from untrusted input can overflow stack; RUSTSEC-2026-0659 serde_json 1.0.154: Deserialization of `bool` in a map key can produce non-UTF-8 error message; RUSTSEC-2026-0649 serde_json 1.0.154: Deserializing RawValue from Map skips JSON validation

## Failure logs

<details><summary>❌ cargo: src-tauri lockfile</summary>

`cargo update --manifest-path src-tauri/Cargo.toml`

```
[1m[92m    Updating[0m crates.io index
[1m[91merror[0m: failed to select a version for `reqwest`.
    ... required by package `solenoid v1.6.2 (/home/runner/work/solenoid/solenoid/src-tauri)`
versions that meet the requirements `^0.13` are: 0.13.5, 0.13.4, 0.13.3, 0.13.2, 0.13.1, 0.13.0

package `solenoid` depends on `reqwest` with feature `rustls-tls` but `reqwest` does not have that feature.
help: available features: __native-tls, __native-tls-alpn, __rustls, __rustls-aws-lc-rs, __tls, blocking, brotli, charset, cookies, default, default-tls, deflate, form, gzip, h2, hickory-dns, http2, http3, json, multipart, native-tls, native-tls-no-alpn, native-tls-vendored, native-tls-vendored-no-alpn, query, rustls, rustls-native-certs, rustls-no-provider, socks, stream, system-proxy, webpki-roots, zstd


failed to select a version for `reqwest` which could resolve this conflict
```

</details>

<details><summary>❌ Engine module builds (npm run build:wasm)</summary>

`npm run build:wasm`

```
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m calamine v0.40.0
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m fancy-regex v0.21.0
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m wasm-bindgen-futures v0.4.80
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
node:internal/errors:999
  const err = new Error(message);
              ^

Error: Command failed: cargo build --profile release --target wasm32-unknown-unknown --manifest-path crates/solenoid-graph/Cargo.toml --target-dir crates/solenoid-graph/target
    at genericNodeError (node:internal/errors:999:15)
    at wrappedFn (node:internal/errors:544:14)
    at checkExecSyncError (node:child_process:999:11)
    at execFileSync (node:child_process:1035:15)
    at run (file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:12:28)
    at build (file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:75:3)
    at file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:93:1
    at #evaluateSync (node:internal/modules/esm/module_job:702:24)
    at ModuleJobSync.runSync (node:internal/modules/esm/module_job:717:43)
    at node:internal/modules/esm/loader:383:11 {
  status: 101,
  signal: null,
  output: [ null, null, null ],
  pid: 7835,
  stdout: null,
  stderr: null
}

Node.js v26.15.0
```

</details>

<details><summary>❌ Unit tests</summary>

`npx vitest run`

```
    at [90m/home/runner/work/solenoid/solenoid/[39mtests/graph/draftFlush.test.ts:11:12
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:1695:35
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:2864:26
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3402:20
    at new Promise (<anonymous>)
    at runWithCancel [90m(file:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3397:10[90m)[39m
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3381:20
    at new Promise (<anonymous>)


[31m⎯⎯⎯⎯⎯⎯⎯[39m[1m[41m Failed Tests 4 [49m[22m[31m⎯⎯⎯⎯⎯⎯⎯[39m

[41m[1m FAIL [22m[49m [30m[46m isolated [49m[39m tests/graph/noteMarkdown.test.ts[2m > [22mrenderNoteMarkdown — Obsidian inline forms[2m > [22ma comment that opens a line hides only itself, never the text after it
[31m[1mAssertionError[22m: expected '<p>visible </p>\n' to be '<p> visible </p>\n' // Object.is equality[39m

[32m- Expected[39m
[31m+ Received[39m

[32m- <p>[7m [27mvisible </p>[39m
[31m+ <p>visible </p>[39m


[36m [2m❯[22m tests/graph/noteMarkdown.test.ts:[2m68:55[22m[39m
    [90m 66|[39m
    [90m 67|[39m   it("a comment that opens a line hides only itself, never the text af…
    [90m 68|[39m     expect(renderNoteMarkdown("%%a%% visible %%b%%")).toBe("<p> visibl…
    [90m   |[39m                                                       [31m^[39m
    [90m 69|[39m     expect(renderNoteMarkdown("%%todo%% Buy milk\n\nSome text %%x%%"))…
    [90m 70|[39m     expect(renderNoteMarkdown("a\n%%\nhidden\nlines\n%%\nb")).toBe("<p…

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/4]⎯[22m[39m

[41m[1m FAIL [22m[49m [30m[42m shared [49m[39m tests/graph/cargoLabels.test.ts[2m > [22mevery Rust test file of the core and the graph core has a plain-English name
[31m[1mAssertionError[22m: add a line to LABELS in scripts/cargo-test.mjs: expected [ Array(1) ] to deeply equal [][39m

[32m- Expected[39m
[31m+ Received[39m

[32m- [][39m
[31m+ [[39m
[31m+   "solenoid-core/tests/alloc_probe.rs",[39m
[31m+ ][39m

[36m [2m❯[22m tests/graph/cargoLabels.test.ts:[2m16:69[22m[39m
    [90m 14|[39m     }
    [90m 15|[39m   }
    [90m 16|[39m   expect(missing, "add a line to LABELS in scripts/cargo-test.mjs").to…
    [90m   |[39m                                                                     [31m^[39m
    [90m 17|[39m })[33m;[39m
    [90m 18|[39m

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/4]⎯[22m[39m

[41m[1m FAIL [22m[49m [30m[42m shared [49m[39m tests/graph/errorValue.test.ts[2m > [22mSolError origin (provenance Tier 1)[2m > [22mtags many distinct errors in time linear in the cells ([[engineering#Performance]])
[31m[1mAssertionError[22m: expected 8.789198743584647 to be less than 8[39m
[36m [2m❯[22m tests/graph/errorValue.test.ts:[2m184:64[22m[39m
    [90m182|[39m     [35mconst[39m n [33m=[39m [34m40_000[39m[33m;[39m
    [90m183|[39m     [35mlet[39m out[33m![39m[33m:[39m { result[33m:[39m [33mSolError[39m[] }[33m;[39m
    [90m184|[39m     expect(growthAt4x((count) => { out = tagged(count); }, n)).toBeLes…
    [90m   |[39m                                                                [31m^[39m
    [90m185|[39m     expect(out.result[out.result.length - 1].origin?.nodeName).toBe("R…
    [90m186|[39m     [34mexpect[39m(out[33m.[39mresult[[34m0[39m])[33m.[39mnot[33m.[39m[34mtoBe[39m(out[33m.[39mresult[[34m1[39m])[33m;[39m

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[3/4]⎯[22m[39m

[41m[1m FAIL [22m[49m [30m[42m shared [49m[39m tests/graph/wasmStamp.test.ts[2m > [22mthe module is current with the crates it links (run npm run build:wasm)
[31m[1mAssertionError[22m: expected 'b7ebe1a15da9fc3c6d63d2748de54063fdc18…' to be '8f4e1d411c6eb47b7484f6648032f63635bde…' // Object.is equality[39m

Expected: [32m"8f4e1d411c6eb47b7484f6648032f63635bdeaea0563854369d07a39f6425712"[39m
Received: [31m"b7ebe1a15da9fc3c6d63d2748de54063fdc18ac4224d1ea69c0488f2997a84fb"[39m

[36m [2m❯[22m tests/graph/wasmStamp.test.ts:[2m11:19[22m[39m
    [90m  9|[39m   [35mconst[39m root [33m=[39m path[33m.[39m[34mresolve[39m(__dirname[33m,[39m [32m"../.."[39m)[33m;[39m
    [90m 10|[39m   const stamped = fs.readFileSync(path.join(root, (MODULE as { out: st…
    [90m 11|[39m   [34mexpect[39m(stamped)[33m.[39m[34mtoBe[39m([34msourceStamp[39m(root))[33m;[39m
    [90m   |[39m                   [31m^[39m
    [90m 12|[39m })[33m;[39m
    [90m 13|[39m

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[4/4]⎯[22m[39m
```

</details>

<details><summary>❌ Obsidian plugin build</summary>

`npm run plugin:build`

```
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m calamine v0.40.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m fancy-regex v0.21.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m wasm-bindgen-futures v0.4.80
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
node:internal/errors:999
  const err = new Error(message);
              ^

Error: Command failed: cargo build --profile ship --target wasm32-unknown-unknown --manifest-path crates/solenoid-graph/Cargo.toml --target-dir crates/solenoid-graph/target --features plugin
    at genericNodeError (node:internal/errors:999:15)
    at wrappedFn (node:internal/errors:544:14)
    at checkExecSyncError (node:child_process:999:11)
    at execFileSync (node:child_process:1035:15)
    at run (file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:12:28)
    at build (file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:75:3)
    at file:///home/runner/work/solenoid/solenoid/scripts/build-wasm.mjs:93:1
    at #evaluateSync (node:internal/modules/esm/module_job:702:24)
    at ModuleJobSync.runSync (node:internal/modules/esm/module_job:717:43)
    at node:internal/modules/esm/loader:383:11 {
  status: 101,
  signal: null,
  output: [ null, null, null ],
  pid: 11100,
  stdout: null,
  stderr: null
}

Node.js v26.15.0
```

</details>

<details><summary>❌ crates/solenoid-core: clippy</summary>

`cargo clippy --manifest-path crates/solenoid-core/Cargo.toml --all-targets -- -D warnings`

```
[1m[92m   Compiling[0m serde_derive v1.0.230
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m    Checking[0m bit-vec v0.8.0
[1m[92m    Checking[0m web-time v1.1.0
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m fancy-regex v0.21.0
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m lru v0.18.5
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m zeroize_derive v1.5.0
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m   Compiling[0m g2gen v1.2.2
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m g2p v1.2.2
[1m[92m    Checking[0m rqrr v0.11.0
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m zip v9.10.0
[1m[92m    Checking[0m calamine v0.40.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `calamine::CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&calamine::CellErrorType`
    [1m[94m= [0m[1mnote[0m: `calamine::CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
[1m[33mwarning[0m: build failed, waiting for other jobs to finish...
[1m[91merror[0m: could not compile `solenoid-core` (lib test) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-core: tests</summary>

`cargo test --manifest-path crates/solenoid-core/Cargo.toml`

```
[1m[92m   Compiling[0m g2poly v1.2.2
[1m[92m   Compiling[0m debug_unsafe v0.1.4
[1m[92m   Compiling[0m uuid v1.29.3
[1m[92m   Compiling[0m bit-vec v0.8.0
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m   Compiling[0m bit-set v0.8.0
[1m[92m   Compiling[0m cfb v0.17.0
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m zip v9.10.0
[1m[92m   Compiling[0m atoi_simd v0.18.1
[1m[92m   Compiling[0m g2gen v1.2.2
[1m[92m   Compiling[0m jiff v0.2.46
[1m[92m   Compiling[0m regex-automata v0.4.19
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m calamine v0.40.0
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m fancy-regex v0.21.0
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m g2p v1.2.2
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m lru v0.18.5
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m rqrr v0.11.0
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
[1m[33mwarning[0m: build failed, waiting for other jobs to finish...
[1m[91merror[0m: could not compile `solenoid-core` (lib test) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-graph: clippy</summary>

`cargo clippy --manifest-path crates/solenoid-graph/Cargo.toml --all-targets -- -D warnings`

```
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m    Checking[0m web-time v1.1.0
[1m[92m    Checking[0m itoa v1.0.19
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m uuid v1.29.3
[1m[92m   Compiling[0m serde_derive v1.0.230
[1m[92m    Checking[0m typed-path v0.13.0
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m fancy-regex v0.21.0
[1m[92m    Checking[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m zeroize_derive v1.5.0
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m zip v9.10.0
[1m[92m    Checking[0m calamine v0.40.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-graph: tests</summary>

`cargo test --manifest-path crates/solenoid-graph/Cargo.toml`

```
[1m[92m   Compiling[0m web-time v1.1.0
[1m[92m   Compiling[0m typed-path v0.13.0
[1m[92m   Compiling[0m itoa v1.0.19
[1m[92m   Compiling[0m debug_unsafe v0.1.4
[1m[92m   Compiling[0m jiff-core v0.1.8
[1m[92m   Compiling[0m bit-vec v0.8.0
[1m[92m   Compiling[0m bit-set v0.8.0
[1m[92m   Compiling[0m jiff v0.2.46
[1m[92m   Compiling[0m atoi_simd v0.18.1
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m   Compiling[0m zip v9.10.0
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m cfb v0.17.0
[1m[92m   Compiling[0m regex-automata v0.4.19
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m getrandom v0.3.4
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m calamine v0.40.0
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m fancy-regex v0.21.0
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-parquet: clippy</summary>

`cargo clippy --manifest-path crates/solenoid-parquet/Cargo.toml --all-targets -- -D warnings`

```
[1m[92m    Checking[0m uuid v1.29.3
[1m[92m    Checking[0m itoa v1.0.19
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m zip v9.10.0
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m lexical-write-float v1.0.6
[1m[92m    Checking[0m lexical-parse-float v1.0.6
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m brotli-decompressor v6.4.2
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m twox-hash v2.1.5
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m fancy-regex v0.21.0
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m calamine v0.40.0
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m lz4_flex v0.14.2
[1m[92m    Checking[0m brotli v9.1.6
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m lexical-core v1.0.6
[1m[92m    Checking[0m arrow-ipc v60.2.0
[1m[92m    Checking[0m zstd v0.14.5
[1m[92m    Checking[0m arrow-ord v60.2.0
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m atoi v3.1.1
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m   Compiling[0m seq-macro v0.3.6
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m arrow-cast v60.2.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m    Checking[0m parquet v60.2.0
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-parquet: tests</summary>

`cargo test --manifest-path crates/solenoid-parquet/Cargo.toml`

```
[1m[92m   Compiling[0m zip v9.10.0
[1m[92m   Compiling[0m regex-automata v0.4.19
[1m[92m   Compiling[0m jiff v0.2.46
[1m[92m   Compiling[0m flatbuffers v25.12.19
[1m[92m   Compiling[0m lexical-write-float v1.0.6
[1m[92m   Compiling[0m lexical-parse-float v1.0.6
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m brotli-decompressor v6.4.2
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m twox-hash v2.1.5
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m lz4_flex v0.14.2
[1m[92m   Compiling[0m calamine v0.40.0
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m brotli v9.1.6
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m zstd v0.14.5
[1m[92m   Compiling[0m lexical-core v1.0.6
[1m[92m   Compiling[0m fancy-regex v0.21.0
[1m[92m   Compiling[0m arrow-ipc v60.2.0
[1m[92m   Compiling[0m snap v1.1.2
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m arrow-ord v60.2.0
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m atoi v3.1.1
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m parquet v60.2.0
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m arrow-cast v60.2.0
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
[1m[33mwarning[0m: build failed, waiting for other jobs to finish...
```

</details>

<details><summary>❌ crates/solenoid-core: clippy (wasm)</summary>

`cargo clippy --manifest-path crates/solenoid-core/Cargo.toml --target wasm32-unknown-unknown -- -D warnings`

```
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m    Checking[0m aho-corasick v1.1.5
[1m[92m    Checking[0m uuid v1.29.3
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m    Checking[0m fnv v1.0.7
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m    Checking[0m bit-vec v0.8.0
[1m[92m    Checking[0m typed-path v0.13.0
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m itoa v1.0.19
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m fancy-regex v0.21.0
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m   Compiling[0m wasm-bindgen-macro v0.2.130
[1m[92m    Checking[0m js-sys v0.3.107
[1m[92m    Checking[0m zip v9.10.0
[1m[92m    Checking[0m web-time v1.1.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m calamine v0.40.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/20ddd01716a87c0fcf06ae4752d85a4abc15bcdf/library/alloc/src/borrow.rs:48:4

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:219:31
    [1m[94m|[0m
[1m[94m219[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `calamine::CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.40.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&calamine::CellErrorType`
    [1m[94m= [0m[1mnote[0m: `calamine::CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m227[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m228[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ Desktop shell compiles (src-tauri)</summary>

`cargo check --manifest-path src-tauri/Cargo.toml`

```
[1m[92m    Updating[0m crates.io index
[1m[91merror[0m: failed to select a version for `reqwest`.
    ... required by package `solenoid v1.6.2 (/home/runner/work/solenoid/solenoid/src-tauri)`
versions that meet the requirements `^0.13` are: 0.13.5, 0.13.4, 0.13.3, 0.13.2, 0.13.1, 0.13.0

package `solenoid` depends on `reqwest` with feature `rustls-tls` but `reqwest` does not have that feature.
help: available features: __native-tls, __native-tls-alpn, __rustls, __rustls-aws-lc-rs, __tls, blocking, brotli, charset, cookies, default, default-tls, deflate, form, gzip, h2, hickory-dns, http2, http3, json, multipart, native-tls, native-tls-no-alpn, native-tls-vendored, native-tls-vendored-no-alpn, query, rustls, rustls-native-certs, rustls-no-provider, socks, stream, system-proxy, webpki-roots, zstd


failed to select a version for `reqwest` which could resolve this conflict
```

</details>

