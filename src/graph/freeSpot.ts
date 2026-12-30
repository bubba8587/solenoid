// [[C114]] cardsView, [[mcp-server#Editing a saved graph]]
const GAP = 80;
const STEP = 40;
export const NEW_W = 240;
export const NEW_H = 220;

export type Box = { x: number; y: number; w: number; h: number };
const hits = (a: Box, b: Box) => a.x < b.x + b.w + 20 && b.x < a.x + a.w + 20 && a.y < b.y + b.h + 20 && b.y < a.y + a.h + 20;

/** The first clear spot for a card, or a block of `size`, scanning down the column right of `from`, then the next columns
 *  over; deterministic. */
export function freeSpotRightOf(from: Box, taken: readonly Box[], size: { w: number; h: number } = { w: NEW_W, h: NEW_H }): { x: number; y: number } {
  for (let col = 0; col < 12; col++) {
    const x = from.x + from.w + GAP + col * (NEW_W + GAP);
    for (let i = 0; i < 40; i++) {
      const cand = { x, y: from.y + i * STEP, w: size.w, h: size.h };
      if (!taken.some((b) => hits(cand, b))) return { x: cand.x, y: cand.y };
    }
  }
  return { x: from.x + from.w + GAP, y: from.y };
}
