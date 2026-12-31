// [[C100]] chartIsAValue, [[chart-figure-catalog#US Map]]
// Where the US Map's permanent labels go: each at the first of its places that covers no other label and no pin, the
// first ones asked for winning. All in map units, so a pan moves labels with the map and only a zoom places them anew.

export interface LabelBox { x: number; y: number; w: number; h: number }
/** A label's size, and the middles it may take, best first. */
export interface LabelAsk { w: number; h: number; at: readonly (readonly [number, number])[] }

/** Boxes found by where they are, so placing thousands never compares each with all. */
class Taken {
  private cells = new Map<string, LabelBox[]>();
  constructor(private size: number) {}
  private *over(b: LabelBox): Generator<string> {
    for (let x = Math.floor(b.x / this.size); x <= Math.floor((b.x + b.w) / this.size); x++)
      for (let y = Math.floor(b.y / this.size); y <= Math.floor((b.y + b.h) / this.size); y++) yield `${x},${y}`;
  }
  add(b: LabelBox): void {
    for (const k of this.over(b)) { const cell = this.cells.get(k); if (cell) cell.push(b); else this.cells.set(k, [b]); }
  }
  hits(b: LabelBox): boolean {
    for (const k of this.over(b)) for (const o of this.cells.get(k) ?? []) if (o.x < b.x + b.w && b.x < o.x + o.w && o.y < b.y + b.h && b.y < o.y + o.h) return true;
    return false;
  }
}

/** Each label's middle, or null where it has no room. */
export function placeLabels(asks: readonly LabelAsk[], blocked: readonly LabelBox[]): ([number, number] | null)[] {
  // Cells the size of the largest label: with none there is nothing to place, and no size to go by.
  const size = asks.reduce((m, a) => Math.max(m, a.w, a.h), 0);
  if (size <= 0) return asks.map(() => null);
  const taken = new Taken(size);
  for (const b of blocked) taken.add(b);
  return asks.map(({ w, h, at }) => {
    for (const [x, y] of at) {
      const box = { x: x - w / 2, y: y - h / 2, w, h };
      if (taken.hits(box)) continue;
      taken.add(box);
      return [x, y];
    }
    return null;
  });
}

type Ring = readonly (readonly [number, number])[];
/** The stretches of a line inside a ring: along x at height `v`, or along y at `v` with `down`. */
function chords(ring: Ring, v: number, down: boolean): [number, number][] {
  const [along, across] = down ? [1, 0] : [0, 1], cuts: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (a[across] > v !== b[across] > v) cuts.push(a[along] + ((v - a[across]) / (b[across] - a[across])) * (b[along] - a[along]));
  }
  cuts.sort((p, q) => p - q);
  return Array.from({ length: cuts.length >> 1 }, (_, i): [number, number] => [cuts[2 * i], cuts[2 * i + 1]]);
}

export interface NameSpot { x: number; y: number; /** The room across and down there. */ w: number; h: number }
/** How much wider than tall a name is, for weighing room across against room down. */
const WIDE = 3;
/** The roomiest place for a name in an outline, so Idaho's sits in its broad south and Michigan's on land. */
export function nameSpot(ring: Ring): NameSpot {
  const ys = ring.map((p) => p[1]), top = Math.min(...ys), tall = Math.max(...ys) - top;
  let best: NameSpot = { x: ring[0][0], y: top, w: 0, h: 0 }, most = -1;
  for (let i = 1; i < 16; i++) for (const [a, b] of chords(ring, top + (tall * i) / 16, false)) {
    const x = (a + b) / 2, at = top + (tall * i) / 16;
    const down = chords(ring, x, true).find(([p, q]) => p <= at && at <= q);
    if (!down) continue;
    const y = (down[0] + down[1]) / 2, across = chords(ring, y, false).find(([p, q]) => p <= x && x <= q);
    if (!across) continue;
    const spot = { x: (across[0] + across[1]) / 2, y, w: across[1] - across[0], h: down[1] - down[0] };
    const room = Math.min(spot.w, spot.h * WIDE);
    if (room > most) { most = room; best = spot; }
  }
  return best;
}

/** Each state's two letters, by its Census number. */
export const POSTAL: Readonly<Record<string, string>> = {
  "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", 10: "DE", 11: "DC", 12: "FL", 13: "GA", 15: "HI", 16: "ID",
  17: "IL", 18: "IN", 19: "IA", 20: "KS", 21: "KY", 22: "LA", 23: "ME", 24: "MD", 25: "MA", 26: "MI", 27: "MN", 28: "MS", 29: "MO", 30: "MT",
  31: "NE", 32: "NV", 33: "NH", 34: "NJ", 35: "NM", 36: "NY", 37: "NC", 38: "ND", 39: "OH", 40: "OK", 41: "OR", 42: "PA", 44: "RI", 45: "SC",
  46: "SD", 47: "TN", 48: "TX", 49: "UT", 50: "VT", 51: "VA", 53: "WA", 54: "WV", 55: "WI", 56: "WY",
};
