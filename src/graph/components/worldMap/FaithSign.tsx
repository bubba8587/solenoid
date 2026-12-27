// [[components#The design system]]: a faith's sign, the same wherever it is named: a charge in a ring, in the color it has on
// the map. One that broke from another keeps its sign in a color of its own.
import { memo, useMemo } from "react";
import type { HexMapFaith } from "../../chartValue";
import { CHARGES } from "./arms";
import { hash } from "./hexMapShapes";
import { realmColor, type MapMode } from "./hexMapPalette";
import { rootOf } from "./worldFaiths";

/** Charges a faith would take, and not a king. */
const SIGNS = ["sun", "star", "crescent", "flame", "tree", "eagle", "bell", "cup", "lily", "mountain", "key", "horn"].filter((s) => s in CHARGES);

const given = new WeakMap<readonly HexMapFaith[], number[]>();
/** Which sign each faith has: by its name, or the next one free, so no two that began apart share one while there are any. */
function signsOf(faiths: readonly HexMapFaith[]): number[] {
  const known = given.get(faiths);
  if (known) return known;
  const out: number[] = [], taken = new Set<number>();
  faiths.forEach((f, i) => {
    if (rootOf(faiths, i + 1) !== i + 1) return;
    let n = 0;
    for (const c of f.name) n = (n * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
    let at = Math.floor(hash(n, 71) * SIGNS.length);
    for (let k = 0; taken.has(at) && k < SIGNS.length; k++) at = (at + 1) % SIGNS.length;
    taken.add(at);
    out[i] = at;
  });
  faiths.forEach((_, i) => { out[i] ??= out[rootOf(faiths, i + 1) - 1] ?? 0; });
  given.set(faiths, out);
  return out;
}

/** The sign of a faith, as a path about the middle of a box twenty across. */
export const signOf = (faiths: readonly HexMapFaith[], faith: number): string => CHARGES[SIGNS[signsOf(faiths)[faith - 1] ?? 0]].d;

export const FaithSign = memo(function FaithSign({ faiths, faith, mode, size = 16 }: { faiths: readonly HexMapFaith[]; faith: number; mode: MapMode; size?: number }) {
  const d = useMemo(() => signOf(faiths, faith), [faiths, faith]), c = realmColor(mode, faiths[faith - 1]?.color ?? 0);
  return (
    <svg className="world-sign" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx={16} cy={16} r={14.5} fill={c.fill} stroke={c.line} strokeWidth={Math.max(1.2, 32 / size)} />
      <path d={d} transform={`translate(16 16) scale(${size < 22 ? 0.92 : 0.82})`} fill={c.line} />
    </svg>
  );
});
