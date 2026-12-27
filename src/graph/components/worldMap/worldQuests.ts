// [[A1]] visualGraphCalculator: what somebody wants done, in a year and on a map. Pure.
import type { HexMapPayload, HexMapQuest } from "../../chartValue";

export const questOpen = (q: Pick<HexMapQuest, "from" | "to">, year: number): boolean => q.from <= year && (q.to === null || year < q.to);

/** Whether a tile is on this map: a map cut from the world may hold only one end of a quest. */
export const onMap = (p: HexMapPayload, tile: number): boolean => tile >= 0 && tile < p.cols * p.rows;

/** Those open in a year with an end on this map, the author's own first and then the newest. */
export function questsIn(p: HexMapPayload, year: number): HexMapQuest[] {
  if (p.town || p.plan) return [];
  return (p.quests ?? []).filter((q) => questOpen(q, year) && (onMap(p, q.tile) || onMap(p, q.goal)))
    .sort((a, b) => Number(b.own) - Number(a.own) || b.from - a.from || a.name.localeCompare(b.name));
}

export interface QuestMark { tile: number; open: boolean }

/** A mark a tile where something is asked, the open one's told apart. */
export function questMarks(p: HexMapPayload, quests: readonly HexMapQuest[], open: string | null): QuestMark[] {
  const out = new Map<number, boolean>();
  for (const q of quests) if (onMap(p, q.tile)) out.set(q.tile, out.get(q.tile) === true || q.name === open);
  return [...out].map(([tile, isOpen]) => ({ tile, open: isOpen }));
}

/** From where a quest is asked to where it leads, when this map has both. */
export const questWay = (p: HexMapPayload, q: HexMapQuest | undefined): number[] | null => (q && q.tile !== q.goal && onMap(p, q.tile) && onMap(p, q.goal) ? [q.tile, q.goal] : null);
