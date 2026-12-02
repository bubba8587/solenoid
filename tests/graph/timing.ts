// [[B19]] spreadsheetHabits, [[engineering#Performance]]
// Timing checks that hold on any machine. A refusal that should answer at once is held to AT_ONCE_MS: far above a
// refused call on a loaded machine, far below the walk it refuses (which would run until the test's timeout). Work
// that must stay linear is held to how its time grows, not to a number of milliseconds.

export const AT_ONCE_MS = 5_000;

const timed = (f: () => void): number => {
  const t0 = performance.now();
  f();
  return performance.now() - t0;
};

/** How much longer `run` takes at four times the size: about 4 when linear, about 16 when quadratic. Warms up both
 *  sizes (including heap/WASM growth) and interleaves five paired runs so parallel worker load affects both equally. */
export function growthAt4x(run: (n: number) => void, n: number): number {
  run(n);
  run(4 * n);
  let best1 = Infinity;
  let best4 = Infinity;
  for (let i = 0; i < 5; i++) {
    best1 = Math.min(best1, timed(() => run(n)));
    best4 = Math.min(best4, timed(() => run(4 * n)));
  }
  return best4 / Math.max(best1, 0.05);
}
