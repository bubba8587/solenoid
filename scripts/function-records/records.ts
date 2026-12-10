// A function record on disk (tree/specs/computation/function-records.md § What a record holds): one row per case,
// read as its groups.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Case { formula: string; env: string[]; excel: string; ours: string; expect: string; truth: string; verdict: string; cite: string }
export interface Group { group: string; axis: string; cite: string[]; cases: Case[] }

export const RECORDS = "fixtures/functions";

/** A case's identity: its formula without the spaces between tokens, which mean nothing in the shared syntax (it has
 *  no space operator), and its bindings in order. */
export const keyOf = (formula: string, env: readonly string[]) =>
  JSON.stringify([formula.replace(/"[^"]*"|\s+/g, (s) => (s.startsWith('"') ? s : "")), [...env].sort()]);

/** A case as the record file holds it: one row, naming its group where the record has more than one. */
export interface Row extends Omit<Case, "expect"> { group?: string; expect?: string }

/** The group every harvested case belongs to, and the one a row without a `group` is in. */
export const EXAMPLES = "Examples";

/** What a group varies, read off its name: "1. text" sweeps one argument; "Examples" and "Sweep" are harvested. */
const axisOf = (group: string) => (/^\d+\. /.test(group) ? "argument" : "examples");

/** A record file's rows as its groups, in first-seen order. */
export function groupsOf(rows: readonly Row[]): Group[] {
  const groups = new Map<string, Group>();
  for (const { group = EXAMPLES, expect = "", ...c } of rows) {
    let g = groups.get(group);
    if (!g) groups.set(group, (g = { group, axis: axisOf(group), cite: [], cases: [] }));
    g.cases.push({ ...c, expect });
  }
  return [...groups.values()];
}

/** A record's groups as its file's rows: one row per case, a `group` key only where the record has another group and
 *  an `expect` only where a rule gives one. */
export function rowsOf(record: readonly Group[]): Row[] {
  const named = record.length > 1 || record.some((g) => g.group !== EXAMPLES);
  // `expect` is written only where a written rule settles the case (truth "rule" or "reference").
  return record.flatMap((g) =>
    g.cases.map(({ expect, ...c }) => ({ ...(named ? { group: g.group } : {}), ...c, ...(expect ? { expect } : {}) })),
  );
}

export function readRecord(root: string, fn: string): Group[] | null {
  const p = join(root, RECORDS, `${fn}.json`);
  return existsSync(p) ? groupsOf(JSON.parse(readFileSync(p, "utf8")) as Row[]) : null;
}

/** A record as text, one case to a line, so a diff names the cases that changed. */
export function recordText(record: Group[]): string {
  const rows = rowsOf(record);
  return rows.length ? `[\n${rows.map((r) => JSON.stringify(r)).join(",\n")}\n]\n` : "[]\n";
}
