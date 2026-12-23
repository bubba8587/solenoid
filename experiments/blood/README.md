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
- Rewriting the date text made both languages far faster: the core's formatter builds a small string per token. That is
  about 4x (native) to 5x (wasm) waiting in `format_date_serial`, with no answer moved (`rust/src/tuned.rs`).
- Not measured: a whole card or a whole graph, build times side by side, module size.

## Run it

Needs Blood 0.0.19 and Clang 16 or newer. Outputs go wherever `OUT` says, outside the repository.

```sh
export OUT=/tmp/sol-blood BLOOD_DB=/tmp/sol-blood/db SOL_BLOOD_DIR=/tmp/sol-blood CARGO_TARGET_DIR=/tmp/sol-blood/target
mkdir -p $OUT
(cd blood && blood build . --emit staticlib --opt 3 -o $OUT/libsol.a)
(cd blood && BLOOD_CC=$PWD/../clang-shim.sh blood build . --emit cdylib --opt 3 --target wasm32-unknown-unknown -o $OUT/sol.wasm)
(cd rust && RUSTFLAGS="-C target-cpu=x86-64-v3" cargo build --release --bin duel)
(cd rust && cargo build --release --lib --target wasm32-unknown-unknown)
$CARGO_TARGET_DIR/release/duel
node wasm.mjs $OUT/sol.wasm $CARGO_TARGET_DIR/wasm32-unknown-unknown/release/sol_duel.wasm
```

`clang-shim.sh` is there because Blood writes WebAssembly code Clang 18 can't read, though its docs ask for Clang 16+.
