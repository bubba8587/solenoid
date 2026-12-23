# Solenoid's kernels in Blood, timed against the core

An experiment, not a plan: five pieces of `crates/solenoid-core` ported to [Blood](https://blood-lang.org) 0.0.19 and
run against the core itself. Nothing in the app, the build or CI reads this folder.

## What is ported

| Card or function | From | Blood |
|---|---|---|
| SUM (`ExactSum`) | `exact_sum.rs` | `blood/exact_sum.blood` |
| SORT (`stable_sort_by`, `num_order`) | `sort.rs` | `blood/sort.blood` |
| GAUSSIANSMOOTH, on typed cells with blanks | `grid_filters.rs` | `blood/smooth.blood` |
| Dates as text (`format_date_serial`) | `date_serial.rs` | `blood/dates.blood` |
| XIRR's solver | `finance_ops.rs` | `blood/xirr.blood` |

Left out: SUM's snap to 0 (`Written`), GAUSSIANSMOOTH's size guards, every error message. The harness calls the core
at the same points, so neither side does work the other skips.

`libm`'s `pow` and `exp` are ported too, since a different `pow` or `exp` moves the last digits. With them, every answer
is the core's to the bit, on NaN, infinities, blanks, overflow, dates outside the calendar and cash flows with no rate.

## Times (2026-12-23, cloud VM, Xeon 2.1 GHz)

Medians in ms, from one round of 20 runs each, the two sides taking turns. "Blood / Rust" is the range over every round,
three native and two in WebAssembly; under 1 is Blood ahead.

| | Rust native | Blood native | Blood / Rust | Rust wasm | Blood wasm | Blood / Rust |
|---|---|---|---|---|---|---|
| SUM, 800,000 rows | 8.9 | 8.3 | 0.91 to 0.97 | 9.9 | 7.0 | 0.70 |
| SORT, 800,000 rows | 112 | 111 | 0.99 to 1.02 | 137 | 141 | 0.99 to 1.03 |
| GAUSSIANSMOOTH, 512 x 512, 3 times | 154 | 145 | 0.94 to 1.21 (noisy; best runs tie) | 200 | 262 | 1.31 to 1.45 |
| Dates as text, 100,000, line for line | 26.5 | 69.1 | 2.5 to 2.6 | 41.6 | 85.0 | 2.0 |
| Dates as text, both rewritten for speed | 6.4 | 7.2 | 1.06 to 1.13 | 7.7 | 9.5 | 1.21 to 1.25 |
| XIRR, 2,000 of 24 flows, `libm`'s `pow` | 9.1 | 8.8 | 0.97 to 1.05 | 10.6 | 10.7 | 0.99 to 1.01 |
| XIRR, Blood's own `pow` | 9.0 | 5.3 | 0.58 to 0.61 | 10.8 | 6.1 | 0.56 to 0.57 |

- Rust wasm is built as the app's `ship` profile is (`opt-level = 2`, LTO), without `wasm-opt`. `opt-level = 3` with
  SIMD, as Blood has by default, left the ratios about where they are, except the line-for-line date text, where Blood
  fell to 3.0 to 3.5 times Rust's time (noisy rounds).
- Blood checks integer overflow in these builds; the core's release builds don't.
- Blood's native code went through Clang 18, Rust's through its own LLVM 23, so a newer Clang could move Blood's times.
- XIRR on Blood's `pow` is a different algorithm, not a faster language, and moves 1,208 of 2,000 rates by up to 7E-14.
- Rewriting the date text made both languages far faster: the core's formatter builds a small string per token. The
  rewrite is on `develop` now, with no answer moved.
- Not measured: a whole card or a whole graph, build times side by side.

## SORT and GAUSSIANSMOOTH with everything Blood has

The table above is line for line, which shows the compiler and none of the language's own tools. `blood/fast.blood` and
`threads/threads.blood` use them: the standard library's radix sort, `simd<f64, 4>` lanes, and `PoolTasks` threads.
`rust/src/fast.rs` does the same things in Rust. Every answer is still the core's to the bit, on 1 and 4 threads.

| Medians in ms | Core today | Rust, fast | Blood, fast | Blood / Rust, both fast |
|---|---|---|---|---|
| SORT, native, 1 thread | 97 | 20 | 19 | 0.98 to 0.99 |
| SORT, native, 4 threads | | 17 | 19 | 1.08 to 1.14 |
| SORT, wasm | 137 | 30 | 25 | 0.84 (one round) |
| GAUSSIANSMOOTH, native, 1 thread | 146 | 32 | 28 | 0.79 to 0.95 |
| GAUSSIANSMOOTH, native, 4 threads | | 23 | 22 | 0.92 to 1.07 |
| GAUSSIANSMOOTH, wasm | 211 | 36 | 44 | 1.19 to 1.23 |

- **The gain is the algorithm, in either language**: 4 to 6 times faster than the core, single thread, in WebAssembly too.
- What Blood brings is that the sort is one call (`std.slice.sort_f64_stable`), with the core's exact order: NaN last,
  both zeros equal, ties kept. Rust's own stable `sort_by` takes 84 ms native; the radix sort in `fast.rs` is ours.
- Threads barely help past the fast versions, and the app can't use them: it runs in WebAssembly, where Blood has none.
- Tried on a mixed load of these kernels: `--lto thin`, `--lto full` and `@overflow(wrap)` in the inner loop were all
  within the noise. `blood profile --prove` shows 12 of 28 bounds and overflow checks left in that loop.
- Not tried: `--pgo` (needs Clang's profiling library, not installed here) and fused multiply-add (moves answers).

## Beyond speed, tried on the date math

`blood test` runs six tests in about 10 seconds with the build. What each tool did:

- **A proof by counting** (`verify`'s `Model`): `civil_from_days` matches a calendar stepped a day at a time over all
  146,098 days of a 400-year cycle, verdict `Proved`. That it repeats over the rest of the range is sampled, not proved.
- **Planted bugs** came back as the smallest case: serial 36526 as `YY` gives `0`, not `00`; and a wrong leap year stops
  at step 36,524, 29 February 2100.
- **`ensures`** on a weekday function with a real mistake (division rounding the wrong way before 1970) blamed the
  function by name on the first seed. It is checked as it runs, not proved.
- **Refined types** (`type Month = i64 where self >= 1 && self <= 12`) refuse a plain number at compile time, but the
  compiler can only prove the rule for unsigned bases: a signed 13 and a signed 3 are both sent to a checked constructor.
- **`needs` and `caps`**: a program that writes a file doesn't build until its package lists `.Fs`. Threads are held to
  the same rule. Rust has nothing like it built in.

Rust can do the counting test in a plain loop and the shrinking with a library (`proptest`); contracts, capability
limits and one replay token across all of it are the parts it lacks.

**Rough edges met:** a package with a threaded export doesn't build for WebAssembly even marked `@target`, hence
`threads/`; an executable can't sit in a package that exports C functions, and the error says only "unsupported
generics"; the Clang mismatch below.

## Run it

Needs Blood 0.0.19 and Clang 16 or newer. Outputs go wherever `OUT` says, outside the repository.

```sh
export OUT=/tmp/sol-blood BLOOD_DB=/tmp/sol-blood/db SOL_BLOOD_DIR=/tmp/sol-blood CARGO_TARGET_DIR=/tmp/sol-blood/target
mkdir -p $OUT
blood pkg lock && blood check && blood test --release
blood build sol.bl_sum --emit staticlib --opt 3 -o $OUT/libsol.a
blood build solt.bl_sort_threads --emit staticlib --opt 3 --rt-prefix solt -o $OUT/libsolt.a
(BLOOD_CC=$PWD/clang-shim.sh blood build sol.bl_sum --emit cdylib --opt 3 --target wasm32-unknown-unknown -o $OUT/sol.wasm)
(cd rust && RUSTFLAGS="-C target-cpu=x86-64-v3" cargo build --release --bin duel)
(cd rust && cargo build --release --lib --target wasm32-unknown-unknown)
$CARGO_TARGET_DIR/release/duel
node wasm.mjs $OUT/sol.wasm $CARGO_TARGET_DIR/wasm32-unknown-unknown/release/sol_duel.wasm
```

`clang-shim.sh` is there because Blood writes WebAssembly code Clang 18 can't read, though its docs ask for Clang 16+.
