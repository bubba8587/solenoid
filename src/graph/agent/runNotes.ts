// [[B13]] aiInScope, [[mcp-server#What a run points out]]
// What a graph's answers don't say of themselves: rows a Join repeated, rows a filter let go for holding an error, and a
// list that is one long text. Each is a wrong answer that looks right.
import { isFrameValue, frameRowCount, type FrameValue } from "../frame";
import { isSolError } from "../errorValue";
import type { GraphNode } from "../graphModel";
import { FilterFrameNode, JoinNode, ListInputNode } from "../nodeClasses";
import { columnUnitLabel } from "../unitColumn";

/** Columns named in a line, and lines in the note, before the rest are only counted. */
const MAX_NAMED = 12, MAX_LINES = 20;

function joinNote(name: string, node: JoinNode): string | null {
  const left = node.cachedReport?.left;
  if (!left?.repeated) return null;
  const twice = left.groups.filter((g) => g.reason === "repeated").flatMap((g) => g.items).slice(0, 5)
    .map((i) => (i.matches ? `${i.text || "(empty)"} matches ${i.matches}` : i.text));
  return `${name} repeats ${left.repeated} left ${left.repeated === 1 ? "row" : "rows"}: more than one right row has the same key${twice.length ? ` (${twice.join(", ")})` : ""}. Totals after it count those rows again. If that isn't meant, join on a key that names one row.`;
}

function filterNote(name: string, node: FilterFrameNode, dropped: unknown): string | null {
  if (!isFrameValue(dropped)) return null;
  const tested = new Set(Object.entries(node.stringLiterals).filter(([k]) => /^column\d+$/.test(k)).map(([, v]) => v));
  for (const col of (dropped as FrameValue).columns) {
    if (!tested.has(col.name)) continue;
    const bad = col.values.filter(isSolError);
    if (bad.length) return `${name} dropped ${bad.length} ${bad.length === 1 ? "row" : "rows"} because ${col.name} is an error there (${bad[0].code}: ${bad[0].message}), not because ${bad.length === 1 ? "it" : "they"} failed the test. Fix what makes ${col.name}.`;
  }
  return null;
}

function listNote(name: string, list: unknown): string | null {
  if (!Array.isArray(list) || list.length !== 1 || typeof list[0] !== "string") return null;
  const parts = list[0].split(",").length;
  return parts < 3 ? null : `${name} holds one item, ${JSON.stringify(list[0].slice(0, 60))}: the quotes around it keep its commas. For ${parts} items, leave the quotes out.`;
}

/** One line for each thing worth pointing out in these cards' answers, by the card's name. */
export function runNotes(cards: Iterable<[string, GraphNode, Record<string, unknown> | undefined]>): string[] {
  const out: string[] = [];
  for (const [name, node, answer] of cards) {
    const note = node instanceof JoinNode ? joinNote(name, node)
      : node instanceof FilterFrameNode ? filterNote(name, node, answer?.dropped)
      : node instanceof ListInputNode ? listNote(name, answer?.list) : null;
    if (note) out.push(note);
  }
  return out;
}

/** The units of a run's table columns, which its rows leave out: "Plan.limits: Shadow Price in mi". */
export function unitNote(answers: Record<string, unknown>): string {
  const said: string[] = [];
  for (const [card, value] of Object.entries(answers)) for (const [out, v] of Object.entries((value ?? {}) as Record<string, unknown>)) {
    if (!isFrameValue(v) || !frameRowCount(v)) continue;
    const cols = v.columns.filter((c) => c.unit).map((c) => `${c.name} in ${columnUnitLabel(c.unit!)}`);
    if (cols.length) said.push(`${card}.${out}: ${cols.slice(0, MAX_NAMED).join(", ")}${cols.length > MAX_NAMED ? ` and ${cols.length - MAX_NAMED} more` : ""}`);
  }
  return said.length ? `Units of the columns:\n${said.slice(0, MAX_LINES).join("\n")}${said.length > MAX_LINES ? `\nand ${said.length - MAX_LINES} more tables` : ""}` : "";
}
