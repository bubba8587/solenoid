# Bleeding edge, 2026-12-26

Every dependency at its newest release and the newest platform features tried out, rebased onto `develop` @ `aecd34646` by `.github/workflows/bleeding-edge.yml`. The branch keeps its own commits across runs: dependency bumps, fixes and experiments made here ride along on every rebase. The weekly reading of the release notes (what breaks, what's new, what's worth using) is in [ANALYSIS.md](ANALYSIS.md).

**11 of 17 checks fail.** Today 4 direct dependencies moved (0 across a major), 18 transitive. rustc 1.101.0 (4fe83d837 2026-12-22), Node v26.15.0.

## This branch on its base

Rebased from `aecd34646` onto `develop` @ `aecd34646`: 69 commits carried, one bump added.

- `b9ab7cd4e` Bleeding edge 2026-10-30: every dependency at its newest, on rust-port
- `0ec3db926` Bleeding edge: the experiments ledger
- `4ec30aaa7` Bleeding edge: its leaves and specs, on this branch only, and ready-to-port verdicts
- `6800e138f` Bleeding edge: uuids for its leaves, and the renumbering in its spec
- `d2c72abd9` Bleeding edge: four platform features ported to rust-port
- `3700ab896` Bleeding edge: focusgroup ported too
- `c77f4f209` Bleeding edge: a ready finding ports as it stands
- `5ac9a1735` Bleeding edge: the wasm-bindgen 0.2.130 port is on rust-port
- `b321d00f2` Bleeding edge: a finding is one commit, ported with port.mjs
- `d28e43fd4` Bleeding edge: the report lists the toolchain that moved since the last run, with its release notes
- `e04d51080` Bleeding edge: the toolchain and dependency features in use, from their release notes
- `5501d9242` B26 edgeReadsReleaseNotes: every bump on bleeding-edge is read through its release notes
- `e08946098` Bleeding edge: the release notes read for the 23 dependencies ahead of rust-port
- `2a46c6cbb` Bleeding edge report 2026-11-01: 0 failing checks, on develop
- `8287eecd0` Bleeding edge analysis 2026-11-01
- `a0b35ef03` Bleeding edge 2026-11-02: dependencies to their newest
- `247422efd` Bleeding edge 2026-11-04: dependencies to their newest
- `d0e0671d9` Bleeding edge 2026-11-05: dependencies to their newest
- `75fe195fa` Bleeding edge 2026-11-06: dependencies to their newest
- `c87ffe8c8` Bleeding edge 2026-11-07: dependencies to their newest
- `262c7a322` Bleeding edge 2026-11-08: dependencies to their newest
- `5236a7c19` Bleeding edge report 2026-11-08: 0 failing checks, on develop
- `03a6804dc` Bleeding edge 2026-11-09: dependencies to their newest
- `04eaf9558` Bleeding edge 2026-11-10: dependencies to their newest
- `a842b18df` Bleeding edge 2026-11-11: dependencies to their newest
- `dcade23ba` Bleeding edge 2026-11-12: dependencies to their newest
- `f0e288e2a` Bleeding edge: Rust 1.100 read against the crates, with its sweep script and an allocation probe
- `4560dee36` Bleeding edge: the Rust 1.100 report names the checks that ran
- `ec9fe8109` Bleeding edge: stable Rust, and no crate cooldown here
- `17fc4fbeb` Bleeding edge: the Rust 1.100 findings after develop's pin moved
- `872bee1c9` Bleeding edge: the Rust 1.100 findings are ported to develop
- `7af52e41e` Bleeding edge 2026-11-14: dependencies to their newest
- `2d574d229` Bleeding edge 2026-11-15: dependencies to their newest
- `0b86dbec4` Bleeding edge 2026-11-16: dependencies to their newest
- `db87b59bb` Bleeding edge 2026-11-17: dependencies to their newest
- `a4acd2fab` Bleeding edge 2026-11-18: dependencies to their newest
- `1e3593a88` Bleeding edge 2026-11-19: dependencies to their newest
- `9ae98d122` Bleeding edge 2026-11-20: dependencies to their newest
- `dbf8e5b3a` Bleeding edge 2026-11-21: dependencies to their newest
- `3376b6ab2` Bleeding edge 2026-11-22: dependencies to their newest
- `8cf0a1679` Bleeding edge 2026-11-23: dependencies to their newest
- `350458c6e` Bleeding edge 2026-11-24: dependencies to their newest
- `fc50e43f8` Bleeding edge 2026-11-25: dependencies to their newest
- `1ce83bbf0` Bleeding edge 2026-11-26: dependencies to their newest
- `acba1da66` Bleeding edge 2026-11-27: dependencies to their newest
- `64efac24d` Bleeding edge 2026-11-29: dependencies to their newest
- `6a0cb0405` Bleeding edge 2026-11-30: dependencies to their newest
- `ba2157e34` Bleeding edge 2026-12-02: dependencies to their newest
- `a25b0d516` Bleeding edge 2026-12-03: dependencies to their newest
- `73eb6a461` Bleeding edge 2026-12-04: dependencies to their newest
- `80fdce073` Bleeding edge 2026-12-05: dependencies to their newest
- `1d76de8b1` Bleeding edge 2026-12-06: dependencies to their newest
- `76c552528` Bleeding edge 2026-12-07: dependencies to their newest
- `4dc8f10fe` Bleeding edge 2026-12-08: dependencies to their newest
- `2ae12f40f` Bleeding edge 2026-12-10: dependencies to their newest
- `cac91de95` Bleeding edge 2026-12-11: dependencies to their newest
- `7234b8ed3` Bleeding edge 2026-12-13: dependencies to their newest
- `3f42ea421` Bleeding edge 2026-12-15: dependencies to their newest
- `b058724a9` Bleeding edge 2026-12-16: dependencies to their newest
- `9f487e340` Bleeding edge 2026-12-16: dependencies to their newest
- `0ad13d19b` Bleeding edge 2026-12-17: dependencies to their newest
- `c62688ab5` Bleeding edge 2026-12-18: dependencies to their newest
- `f86cb7aac` Bleeding edge 2026-12-19: dependencies to their newest
- `9cb79123e` Bleeding edge 2026-12-20: dependencies to their newest
- `495953970` Bleeding edge 2026-12-21: dependencies to their newest
- `6479d0a23` Bleeding edge 2026-12-22: dependencies to their newest
- `7d8d63c06` Bleeding edge 2026-12-23: dependencies to their newest
- `a653ca0cf` Bleeding edge 2026-12-24: dependencies to their newest
- `83099cc7d` Bleeding edge 2026-12-25: dependencies to their newest

<details><summary>29 npm direct dependencies ahead of develop</summary>

| Package | On base | Here |
|---|---|---|
| `@anthropic-ai/sdk` | ^1.5.0 | ^1.25.0 |
| `@fontsource-variable/atkinson-hyperlegible-mono` | ^5.3.0 | ^6.0.0 |
| `@fontsource-variable/atkinson-hyperlegible-next` | ^5.3.0 | ^6.0.0 |
| `@lezer/common` | ^1.5.5 | ^1.5.7 |
| `@lezer/javascript` | ^1.5.6 | ^1.5.8 |
| `@tanstack/react-virtual` | 3.15.0 | 3.15.4 |
| `@types/node` | ^26.6.5 | ^26.6.12 |
| `@types/react` | ^19.2.18 | ^19.3.4 |
| `@types/react-dom` | ^19.2.7 | ^19.3.0 |
| `@vitejs/plugin-react` | ^6.2.1 | ^6.4.0 |
| `colord` | ^2.10.0 | ^2.14.1 |
| `dompurify` | ^3.4.16 | ^3.5.2 |
| `elkjs` | ^0.12.0 | ^0.12.2 |
| `katex` | ^0.19.0 | ^0.19.2 |
| `magic-string` | 0.30.21 | 1.5.3 |
| `marked` | ^18.1.3 | ^18.4.4 |
| `obsidian` | ^1.14.4 | ^1.16.0 |
| `papaparse` | ^5.7.0 | ^5.7.2 |
| `puppeteer-core` | ^26.1.0 | ^26.3.0 |
| `react` | ^19.3.0 | ^19.3.1 |
| `react-dom` | ^19.3.0 | ^19.3.1 |
| `react-is` | ^19.3.0 | ^19.3.1 |
| `recharts` | ^3.10.1 | ^3.11.3 |
| `rollup-plugin-license` | ^3.7.1 | ^3.8.0 |
| `three` | 0.186.1 | 0.188.0 |
| `tsrs` | 0.20.1-ts7.1.0-beta | 7.1.0 |
| `typescript-eslint` | ^8.72.2 | ^8.77.0 |
| `vite` | ^8.3.4 | ^8.4.6 |
| `vitest` | ^5.1.0 | ^5.1.2 |

</details>

## Checks

| | Check | Time |
|---|---|---|
| ❌ | Engine module builds (npm run build:wasm) | 36s |
| ✅ | Site snapshots regenerate (node scripts/prerender-site.mjs) | 26s |
| ✅ | Typecheck | 1s |
| ❌ | Unit tests | 32s |
| ✅ | Site build | 4s |
| ✅ | Headless CLI build | 3s |
| ❌ | Obsidian plugin build | 34s |
| ❌ | crates/solenoid-core: clippy | 38s |
| ❌ | crates/solenoid-core: tests | 43s |
| ❌ | crates/solenoid-graph: clippy | 36s |
| ❌ | crates/solenoid-graph: tests | 40s |
| ❌ | crates/solenoid-parquet: clippy | 23s |
| ❌ | crates/solenoid-parquet: tests | 37s |
| ✅ | crates/solenoid-schedule: clippy | 2s |
| ✅ | crates/solenoid-schedule: tests | 3s |
| ❌ | crates/solenoid-core: clippy (wasm) | 60s |
| ❌ | Desktop shell compiles (src-tauri) | 0s |

Setup steps that failed:

- ❌ cargo: src-tauri lockfile

## Direct dependencies that moved today

| | Package | Where | From | To | Notes |
|---|---|---|---|---|---|
|  | `arrow-array` | solenoid-parquet | 60.2.0 | 60.3.0 | [releases](https://github.com/apache/arrow-rs/releases) |
|  | `arrow-cast` | solenoid-parquet | 60.2.0 | 60.3.0 | [releases](https://github.com/apache/arrow-rs/releases) |
|  | `arrow-schema` | solenoid-parquet | 60.2.0 | 60.3.0 | [releases](https://github.com/apache/arrow-rs/releases) |
|  | `parquet` | solenoid-parquet | 60.2.0 | 60.3.0 | [releases](https://github.com/apache/arrow-rs/releases) |

<details><summary>18 transitive changes</summary>

| Package | Where | From | To |
|---|---|---|---|
| `@isaacs/nonrecursive-glob-match` | npm | 1.1.11 | 1.1.13 |
| `arrow-bit-utils` | solenoid-parquet | (new) | 60.3.0 |
| `arrow-buffer` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `arrow-cmp` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `arrow-data` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `arrow-ipc` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `arrow-ord` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `arrow-select` | solenoid-parquet | 60.2.0 | 60.3.0 |
| `fast-deep-equal` | npm | 3.1.3 | 3.1.5 |
| `flatbuffers` ⚠️ | solenoid-parquet | 25.12.19 | 26.12.11 |
| `g2gen` | solenoid-core | 1.2.2 | 1.2.3 |
| `g2p` | solenoid-core | 1.2.2 | 1.2.3 |
| `g2poly` | solenoid-core | 1.2.2 | 1.2.3 |
| `minimatch` | npm | 11.0.23 | 11.0.27 |
| `proc-macro2` | solenoid-core | 1.0.107 | 1.0.109 |
| `proc-macro2` | solenoid-graph | 1.0.107 | 1.0.109 |
| `proc-macro2` | solenoid-parquet | 1.0.107 | 1.0.109 |
| `proc-macro2` | solenoid-schedule | 1.0.107 | 1.0.109 |

</details>

## Security audits

- npm: 4 moderate, 4 total
- crates/solenoid-core: none
- crates/solenoid-graph: none
- crates/solenoid-parquet: none
- crates/solenoid-schedule: none
- src-tauri: RUSTSEC-2026-0628 calamine 0.38.0: calamine: crafted .xls / .xlsb / .ods files cause panics and unbounded allocations (DoS)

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
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m calamine v0.41.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m fancy-regex v0.22.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m quick-xml v0.43.0
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m wasm-bindgen-futures v0.4.81
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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
  pid: 9335,
  stdout: null,
  stderr: null
}

Node.js v26.15.0
```

</details>

<details><summary>❌ Unit tests</summary>

`npx vitest run`

```
[22m[39m[solenoid] undo delta missed its target; loading it whole {"fields":[],"cables":{"missing":[],"extra":[]},"cableOrder":"same","order":"same","off":[{"got":{"id":"Group_3","type":"GroupNode","name":"Group_3","x":1346,"y":274,"init":{"label":"C · Matrix widens to a frame","members":["TableInput_1","TableInfo_3","Display_5","Display_6","GetColumn_1","Display_7"],"color":"purple","collapsed":false,"width":904,"height":697,"lockedPosition":false}},"want":"{\"id\":\"Group_3\",\"type\":\"GroupNode\",\"name\":\"Group_3\",\"x\":1346,\"y\":274,\"init\":{\"label\":\"C · Matrix widens to a frame\",\"members\":[\"Note_4\",\"TableInput_1\",\"TableInfo_3\",\"Display_5\",\"Display_6\",\"GetColumn_1\",\"Display_7\"],\"color\":\"purple\",\"collapsed\":false,\"width\":904,\"height\":697,\"lockedPosition\":false}}"}]}

[90mstderr[2m | tests/graph/graphDeltaChain.test.ts[2m > [22m[2ma run of edits undone and redone by delta[2m > [22m[2mseed dimensional-flow
[22m[39m[solenoid] undo delta missed its target; loading it whole {"fields":[],"cables":{"missing":[],"extra":[]},"cableOrder":"same","order":"same","off":[{"got":{"id":"Group_4","type":"GroupNode","name":"Group_4","x":481,"y":274,"init":{"label":"D · Transpose to a column","members":["Note_5","ListInput_2","TableTranspose_1"],"color":"teal","collapsed":false,"width":845,"height":515,"lockedPosition":false}},"want":"{\"id\":\"Group_4\",\"type\":\"GroupNode\",\"name\":\"Group_4\",\"x\":481,\"y\":274,\"init\":{\"label\":\"D · Transpose to a column\",\"members\":[\"Note_5\",\"ListInput_2\",\"TableTranspose_1\",\"Display_8\"],\"color\":\"teal\",\"collapsed\":false,\"width\":845,\"height\":515,\"lockedPosition\":false}}"}]}

[90mstderr[2m | tests/graph/graphDeltaChain.test.ts[2m > [22m[2ma run of edits undone and redone by delta[2m > [22m[2mseed script-tour
[22m[39m[solenoid] undo delta missed its target; loading it whole {"fields":[],"cables":{"missing":[],"extra":[]},"cableOrder":"same","order":"same","off":[{"got":{"id":"Group_4","type":"GroupNode","name":"Group_4","x":-130,"y":181,"init":{"label":"Friday the 13ths","members":["Script_6","Display_5"],"color":"teal","collapsed":false,"width":860,"height":349,"lockedPosition":false}},"want":"{\"id\":\"Group_4\",\"type\":\"GroupNode\",\"name\":\"Group_4\",\"x\":-130,\"y\":181,\"init\":{\"label\":\"Friday the 13ths\",\"members\":[\"ValueInput_4\",\"Script_6\",\"Display_5\"],\"color\":\"teal\",\"collapsed\":false,\"width\":860,\"height\":349,\"lockedPosition\":false}}"}]}

[90mstderr[2m | tests/graph/draftFlush.test.ts[2m > [22m[2mopen drafts flush before a capture[2m > [22m[2mcommits every registered draft once, and a failing one never blocks the rest
[22m[39m[solenoid] draft flush failed Error: boom
    at [90m/home/runner/work/solenoid/solenoid/[39mtests/graph/draftFlush.test.ts:9:44
    at flushDrafts [90m(/home/runner/work/solenoid/solenoid/[39msrc/graph/draftFlush.ts:11:11[90m)[39m
    at [90m/home/runner/work/solenoid/solenoid/[39mtests/graph/draftFlush.test.ts:11:12
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:1695:35
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:2864:26
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3402:20
    at new Promise (<anonymous>)
    at runWithCancel [90m(file:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3397:10[90m)[39m
    at [90mfile:///home/runner/work/solenoid/solenoid/[39mnode_modules/[4mvitest[24m/dist/chunks/run.zBhXlcZQ.js:3381:20
    at new Promise (<anonymous>)


[31m⎯⎯⎯⎯⎯⎯⎯[39m[1m[41m Failed Tests 3 [49m[22m[31m⎯⎯⎯⎯⎯⎯⎯[39m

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

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/3]⎯[22m[39m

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

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[2/3]⎯[22m[39m

[41m[1m FAIL [22m[49m [30m[42m shared [49m[39m tests/graph/wasmStamp.test.ts[2m > [22mthe module is current with the crates it links (run npm run build:wasm)
[31m[1mAssertionError[22m: expected '58e3f581bbfadf8af9cc1d262f2239667c41c…' to be '62623ac8c6954b9ce04905ead09e478579796…' // Object.is equality[39m

Expected: [32m"62623ac8c6954b9ce04905ead09e4785797962315cc765700f6df577e313ce44"[39m
Received: [31m"58e3f581bbfadf8af9cc1d262f2239667c41c37e5cfa5765d0623a42ff1b0bcd"[39m

[36m [2m❯[22m tests/graph/wasmStamp.test.ts:[2m11:19[22m[39m
    [90m  9|[39m   [35mconst[39m root [33m=[39m path[33m.[39m[34mresolve[39m(__dirname[33m,[39m [32m"../.."[39m)[33m;[39m
    [90m 10|[39m   const stamped = fs.readFileSync(path.join(root, (MODULE as { out: st…
    [90m 11|[39m   [34mexpect[39m(stamped)[33m.[39m[34mtoBe[39m([34msourceStamp[39m(root))[33m;[39m
    [90m   |[39m                   [31m^[39m
    [90m 12|[39m })[33m;[39m
    [90m 13|[39m

[31m[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[3/3]⎯[22m[39m
```

</details>

<details><summary>❌ Obsidian plugin build</summary>

`npm run plugin:build`

```
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m calamine v0.41.0
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m fancy-regex v0.22.0
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m quick-xml v0.43.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m wasm-bindgen-futures v0.4.81
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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
  pid: 12699,
  stdout: null,
  stderr: null
}

Node.js v26.15.0
```

</details>

<details><summary>❌ crates/solenoid-core: clippy</summary>

`cargo clippy --manifest-path crates/solenoid-core/Cargo.toml --all-targets -- -D warnings`

```
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m    Checking[0m uuid v1.30.0
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m   Compiling[0m serde_derive v1.0.230
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m    Checking[0m bit-vec v0.8.0
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m fancy-regex v0.22.0
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m lru v0.18.5
[1m[92m    Checking[0m quick-xml v0.43.0
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m zeroize_derive v1.5.0
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m    Checking[0m logos v0.15.1
[1m[92m   Compiling[0m g2gen v1.2.3
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m g2p v1.2.3
[1m[92m    Checking[0m rqrr v0.11.0
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m zip v9.10.1
[1m[92m    Checking[0m calamine v0.41.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `calamine::CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&calamine::CellErrorType`
    [1m[94m= [0m[1mnote[0m: `calamine::CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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
[1m[92m   Compiling[0m typed-path v0.13.0
[1m[92m   Compiling[0m g2poly v1.2.3
[1m[92m   Compiling[0m uuid v1.30.0
[1m[92m   Compiling[0m cfb v0.17.0
[1m[92m   Compiling[0m g2gen v1.2.3
[1m[92m   Compiling[0m zip v9.10.1
[1m[92m   Compiling[0m jiff v0.2.46
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m regex-automata v0.4.19
[1m[92m   Compiling[0m atoi_simd v0.18.1
[1m[92m   Compiling[0m bit-set v0.8.0
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m calamine v0.41.0
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m fancy-regex v0.22.0
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m g2p v1.2.3
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m lru v0.18.5
[1m[92m   Compiling[0m quick-xml v0.43.0
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m rqrr v0.11.0
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m uuid v1.30.0
[1m[92m    Checking[0m typed-path v0.13.0
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m    Checking[0m itoa v1.0.19
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m    Checking[0m bit-vec v0.8.0
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m   Compiling[0m serde_derive v1.0.230
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m fancy-regex v0.22.0
[1m[92m    Checking[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m quick-xml v0.43.0
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m zeroize_derive v1.5.0
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m zip v9.10.1
[1m[92m    Checking[0m calamine v0.41.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-graph: tests</summary>

`cargo test --manifest-path crates/solenoid-graph/Cargo.toml`

```
[1m[92m   Compiling[0m bit-vec v0.8.0
[1m[92m   Compiling[0m uuid v1.30.0
[1m[92m   Compiling[0m regex-syntax v0.8.12
[1m[92m   Compiling[0m web-time v1.1.0
[1m[92m   Compiling[0m typed-path v0.13.0
[1m[92m   Compiling[0m regex-automata v0.4.19
[1m[92m   Compiling[0m zip v9.10.1
[1m[92m   Compiling[0m logos-derive v0.15.1
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m cfb v0.17.0
[1m[92m   Compiling[0m bit-set v0.8.0
[1m[92m   Compiling[0m jiff v0.2.46
[1m[92m   Compiling[0m atoi_simd v0.18.1
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m getrandom v0.3.4
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m ryu v1.0.23
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m calamine v0.41.0
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m netcore v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[92m   Compiling[0m fancy-regex v0.22.0
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m quick-xml v0.43.0
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m base64 v0.23.1
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m netcore-engine v0.1.0 (https://github.com/bubba8587/netcore-rs?rev=68e667f650dda9a3e2534b633af7da076ba4e2a1#68e667f6)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-parquet: clippy</summary>

`cargo clippy --manifest-path crates/solenoid-parquet/Cargo.toml --all-targets -- -D warnings`

```
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m uuid v1.30.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m zip v9.10.1
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m lexical-write-float v1.0.6
[1m[92m    Checking[0m lexical-parse-float v1.0.6
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m brotli-decompressor v6.4.2
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m twox-hash v2.1.5
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m fancy-regex v0.22.0
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m calamine v0.41.0
[1m[92m    Checking[0m lz4_flex v0.14.2
[1m[92m    Checking[0m brotli v9.1.6
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m lexical-core v1.0.6
[1m[92m    Checking[0m arrow-ipc v60.3.0
[1m[92m    Checking[0m zstd v0.14.6
[1m[92m    Checking[0m arrow-ord v60.3.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m quick-xml v0.43.0
[1m[92m    Checking[0m atoi v3.1.1
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m   Compiling[0m seq-macro v0.3.6
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m fastrand v2.5.0
[1m[92m    Checking[0m arrow-cast v60.3.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m    Checking[0m parquet v60.3.0
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
    [1m[94m|[0m

[1mSome errors have detailed explanations: E0004, E0599.[0m
[1mFor more information about an error, try `rustc --explain E0004`.[0m
[1m[91merror[0m: could not compile `solenoid-core` (lib) due to 2 previous errors
```

</details>

<details><summary>❌ crates/solenoid-parquet: tests</summary>

`cargo test --manifest-path crates/solenoid-parquet/Cargo.toml`

```
[1m[92m   Compiling[0m zip v9.10.1
[1m[92m   Compiling[0m flatbuffers v26.12.11
[1m[92m   Compiling[0m cfb v0.17.0
[1m[92m   Compiling[0m lexical-write-float v1.0.6
[1m[92m   Compiling[0m logos v0.15.1
[1m[92m   Compiling[0m lexical-parse-float v1.0.6
[1m[92m   Compiling[0m serde v1.0.230
[1m[92m   Compiling[0m brotli-decompressor v6.4.2
[1m[92m   Compiling[0m zmij v1.0.23
[1m[92m   Compiling[0m codepage v0.1.3
[1m[92m   Compiling[0m quick-xml v0.42.0
[1m[92m   Compiling[0m csv-core v0.1.13
[1m[92m   Compiling[0m fast-float2 v0.2.4
[1m[92m   Compiling[0m ryu-js v1.0.4
[1m[92m   Compiling[0m jiff-tzdb v1.0.0
[1m[92m   Compiling[0m tinyvec v1.13.3
[1m[92m   Compiling[0m byteorder v1.5.1
[1m[92m   Compiling[0m foldhash v0.2.0
[1m[92m   Compiling[0m twox-hash v2.1.5
[1m[92m   Compiling[0m jiff-core v1.1.1
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m   Compiling[0m lz4_flex v0.14.2
[1m[92m   Compiling[0m calamine v0.41.0
[1m[92m   Compiling[0m jiff v1.1.1
[1m[92m   Compiling[0m unicode-normalization v0.1.26
[1m[92m   Compiling[0m brotli v9.1.6
[1m[92m   Compiling[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m   Compiling[0m csv v1.4.0
[1m[92m   Compiling[0m zstd v0.14.6
[1m[92m   Compiling[0m lexical-core v1.0.6
[1m[92m   Compiling[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m   Compiling[0m arrow-ipc v60.3.0
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m   Compiling[0m snap v1.1.2
[1m[92m   Compiling[0m fancy-regex v0.22.0
[1m[92m   Compiling[0m arrow-ord v60.3.0
[1m[92m   Compiling[0m sha1 v0.11.0
[1m[92m   Compiling[0m sha2 v0.11.3
[1m[92m   Compiling[0m md-5 v0.11.0
[1m[92m   Compiling[0m atoi v3.1.1
[1m[92m   Compiling[0m quick-xml v0.43.0
[1m[92m   Compiling[0m rustc-hash v2.1.5
[1m[92m   Compiling[0m fastrand v2.5.0
[1m[92m   Compiling[0m qrcodegen v1.8.0
[1m[92m   Compiling[0m strsim v0.11.1
[1m[92m   Compiling[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[92m   Compiling[0m parquet v60.3.0
[1m[92m   Compiling[0m arrow-cast v60.3.0
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0m/home/runner/work/solenoid/solenoid/crates/solenoid-core/src/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&CellErrorType`
    [1m[94m= [0m[1mnote[0m: `CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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
[1m[92m    Checking[0m aho-corasick v1.1.5
[1m[92m    Checking[0m jiff-core v0.1.8
[1m[92m   Compiling[0m unicode-general-category v1.1.0
[1m[92m    Checking[0m debug_unsafe v0.1.4
[1m[92m    Checking[0m fnv v1.0.7
[1m[92m    Checking[0m bit-vec v0.8.0
[1m[92m   Compiling[0m libm v0.2.16
[1m[92m    Checking[0m typed-path v0.13.0
[1m[92m    Checking[0m itoa v1.0.19
[1m[92m   Compiling[0m serde_json v1.0.157
[1m[92m    Checking[0m uuid v1.30.0
[1m[92m    Checking[0m regex-automata v0.4.19
[1m[92m    Checking[0m zeroize v1.9.2
[1m[92m    Checking[0m bit-set v0.8.0
[1m[92m    Checking[0m atoi_simd v0.18.1
[1m[92m    Checking[0m jiff v0.2.46
[1m[92m    Checking[0m logos v0.15.1
[1m[92m    Checking[0m quick-xml v0.42.0
[1m[92m    Checking[0m codepage v0.1.3
[1m[92m    Checking[0m csv-core v0.1.13
[1m[92m    Checking[0m jiff-tzdb v1.0.0
[1m[92m    Checking[0m tinyvec v1.13.3
[1m[92m    Checking[0m jiff-core v1.1.1
[1m[92m    Checking[0m ryu-js v1.0.4
[1m[92m    Checking[0m fast-float2 v0.2.4
[1m[92m    Checking[0m byteorder v1.5.1
[1m[92m    Checking[0m foldhash v0.2.0
[1m[92m    Checking[0m ryu v1.0.23
[1m[92m    Checking[0m csv v1.4.0
[1m[92m    Checking[0m jiff v1.1.1
[1m[92m    Checking[0m solenoid-schedule v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-schedule)
[1m[92m    Checking[0m interim v0.2.1 (/home/runner/work/solenoid/solenoid/crates/vendor/interim)
[1m[92m    Checking[0m unicode-normalization v0.1.26
[1m[92m    Checking[0m fancy-regex v0.22.0
[1m[92m    Checking[0m sha1 v0.11.0
[1m[92m    Checking[0m sha2 v0.11.3
[1m[92m    Checking[0m md-5 v0.11.0
[1m[92m    Checking[0m quick-xml v0.43.0
[1m[92m    Checking[0m rustc-hash v2.1.5
[1m[92m    Checking[0m base64 v0.23.1
[1m[92m    Checking[0m qrcodegen v1.8.0
[1m[92m    Checking[0m strsim v0.11.1
[1m[92m   Compiling[0m wasm-bindgen-macro v0.2.131
[1m[92m    Checking[0m js-sys v0.3.108
[1m[92m    Checking[0m zip v9.10.1
[1m[92m    Checking[0m web-time v1.1.0
[1m[92m    Checking[0m cfb v0.17.0
[1m[92m    Checking[0m calamine v0.41.0
[1m[92m    Checking[0m solenoid-core v0.1.0 (/home/runner/work/solenoid/solenoid/crates/solenoid-core)
[1m[91merror[E0599][0m[1m: no method named `to_zoned` found for struct `jiff::Timestamp` in the current scope[0m
  [1m[94m--> [0msrc/relative_date.rs:81:72
   [1m[94m|[0m
[1m[94m81[0m [1m[94m|[0m     let base = Timestamp::from_millisecond(local.floor() as i64).ok()?.to_zoned(TimeZone::UTC);
   [1m[94m|[0m                                                                        [1m[91m^^^^^^^^[0m
   [1m[94m|[0m
[1m[96mhelp[0m: there is a method `to_owned` with a similar name, but with different arguments
  [1m[94m--> [0m/rustc/4fe83d837d4fb63f0c49e9bf5c74ea07cb8ced25/library/alloc/src/borrow.rs:27:0

[1m[91merror[E0004][0m[1m: non-exhaustive patterns: `&_` not covered[0m
   [1m[94m--> [0msrc/xlsx.rs:224:31
    [1m[94m|[0m
[1m[94m224[0m [1m[94m|[0m     let (code, shown) = match e {
    [1m[94m|[0m                               [1m[91m^[0m [1m[91mpattern `&_` not covered[0m
    [1m[94m|[0m
[1m[92mnote[0m: `calamine::CellErrorType` defined here
   [1m[94m--> [0m/home/runner/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/calamine-0.41.0/src/lib.rs:136:1
    [1m[94m|[0m
[1m[94m136[0m [1m[94m|[0m pub enum CellErrorType {
    [1m[94m|[0m [1m[92m^^^^^^^^^^^^^^^^^^^^^^[0m
    [1m[94m= [0m[1mnote[0m: the matched value is of type `&calamine::CellErrorType`
    [1m[94m= [0m[1mnote[0m: `calamine::CellErrorType` is marked as non-exhaustive, so a wildcard `_` is necessary to match exhaustively
[1m[96mhelp[0m: ensure that all possible cases are being handled by adding a match arm with a wildcard pattern or an explicit pattern as shown
    [1m[94m|[0m
[1m[94m232[0m [92m~ [0m        CellErrorType::GettingData => (ErrorCode::Uncalc, "#GETTING_DATA")[92m,[0m
[1m[94m233[0m [92m~         &_ => todo!()[0m,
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

