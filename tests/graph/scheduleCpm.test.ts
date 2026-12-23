// [[C69]] ganttPackages, [[C70]] oneScheduleRule, [[C71]] noBarEditing, [[schedule-and-gantt#The tasks cube]], [[schedule-and-gantt#The Schedule node]]
import { describe, it, expect } from "vitest";
import { scheduleTasks } from "./scheduleOnCard";
import { parseDateToSerial, formatDateSerial } from "../../src/graph/nodes/dateSerial";
import { isSolError } from "../../src/graph/errorValue";
import { solDate } from "../../src/graph/dateValue";
import { cubeFromColumns, isFrameValue, frameFromCells, type CubeValue, type CubeCell } from "../../src/graph/frame";
import { unnestCube } from "./coreVerbs";


const d = (iso: string) => parseDateToSerial(iso);
const iso = (serial: unknown) => formatDateSerial(serial as number, "YYYY-MM-DD");
const MON = d("2026-01-05");

function tasks(rows: [string, number | null, string[] | string | null][], extra?: { project?: string[] }): CubeValue {
  const cols: { name: string; cells: CubeCell[]; type?: "string" | "number" }[] = [
    { name: "Task", cells: rows.map((r) => r[0]), type: "string" },
    { name: "Duration", cells: rows.map((r) => r[1]), type: "number" },
    { name: "Predecessors", cells: rows.map((r) => r[2]) },
  ];
  if (extra?.project) cols.push({ name: "Project", cells: extra.project, type: "string" });
  return cubeFromColumns(cols);
}

const col = (c: CubeValue, name: string) => c.columns.find((x) => x.name === name)!.cells;

describe("scheduleTasks — the CPM pass over a cube", () => {
  it("the kitchen: a diamond, a holiday inside a task, float on the parallel branches, a closing milestone", () => {
    const c = tasks([
      ["Demolition", 2, []],
      ["Plumbing rough-in", 3, ["Demolition"]],
      ["Electrical rough-in", 2, ["Demolition"]],
      ["Drywall", 2, ["Plumbing rough-in", "Electrical rough-in"]],
      ["Paint", 2, ["Drywall"]],
      ["Cabinets", 4, ["Drywall"]],
      ["Countertops", 5, ["Cabinets", "Paint"]],
      ["Final inspection", 0, ["Countertops"]],
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true, holidays: [d("2026-01-19")] });
    expect(col(r.cube, "Start").map(iso)).toEqual([
      "2026-01-05", "2026-01-07", "2026-01-07", "2026-01-12", "2026-01-14", "2026-01-14", "2026-01-21", "2026-01-27",
    ]);
    // Cabinets spans the 19 Jan holiday: Wed 14, Thu 15, Fri 16, Tue 20.
    expect(col(r.cube, "Finish").map(iso)).toEqual([
      "2026-01-06", "2026-01-09", "2026-01-08", "2026-01-13", "2026-01-15", "2026-01-20", "2026-01-27", "2026-01-27",
    ]);
    expect(col(r.cube, "Float")).toEqual([0, 0, 1, 0, 2, 0, 0, 0]);
    expect(col(r.cube, "Critical")).toEqual([true, true, false, true, false, true, true, true]);
    expect(r.projectFinish).toEqual(solDate(d("2026-01-27")));
    // Original columns first (Predecessors rewritten in its structured form), then the four appended.
    expect(r.cube.columns.map((x) => x.name).slice(0, 7)).toEqual(["Task", "Duration", "Predecessors", "Start", "Finish", "Float", "Critical"]);
    expect(r.cube.columns.map((x) => x.name).slice(7)).toEqual(["Free Float", "Early Start", "Early Finish", "Late Start", "Late Finish", "Driving", "Late"]);
    expect(col(r.cube, "Driving")).toEqual([null, "Demolition", "Demolition", "Plumbing rough-in", "Drywall", "Drywall", "Cabinets", "Countertops"]);
    expect(col(r.cube, "Predecessors")[3]).toEqual(col(c, "Predecessors")[3]);
  });

  it("a text Predecessors cell is ONE name (never split); names match trimmed, case-insensitively; blank is none", () => {
    const r = scheduleTasks(tasks([["Demolition", 2, null], ["Plumbing", 1, " demolition "]]), { start: MON, workingDays: true });
    expect(col(r.cube, "Start").map(iso)).toEqual(["2026-01-05", "2026-01-07"]);
    const err = (() => { try { scheduleTasks(tasks([["A", 1, []], ["B", 1, "A, C"]]), { start: MON, workingDays: true }); } catch (e) { return e; } return null; })();
    expect(isSolError(err) && err.message).toMatch(/"A, C"/); // the comma string is one (unknown) name
  });

  it("two roots start together; calendar mode counts weekends", () => {
    const r = scheduleTasks(tasks([["A", 3, []], ["B", 1, []], ["C", 1, ["A", "B"]]]), { start: d("2026-01-09"), workingDays: false });
    expect(col(r.cube, "Start").map(iso)).toEqual(["2026-01-09", "2026-01-09", "2026-01-12"]);
    expect(col(r.cube, "Float")).toEqual([0, 2, 0]);
  });

  it("a start on a weekend rolls to Monday in working mode; a blank duration is a milestone", () => {
    const r = scheduleTasks(tasks([["Kickoff", null, []], ["A", 1, ["Kickoff"]]]), { start: d("2026-01-10"), workingDays: true });
    expect(col(r.cube, "Start").map(iso)).toEqual(["2026-01-12", "2026-01-12"]);
    expect(col(r.cube, "Finish").map(iso)).toEqual(["2026-01-12", "2026-01-12"]);
  });

  it("errors name the task: a cycle, an unknown predecessor, a bad duration, a duplicate", () => {
    const err = (c: CubeValue) => {
      try { scheduleTasks(c, { start: MON, workingDays: true }); } catch (e) { return isSolError(e) ? e : null; }
      return null;
    };
    expect(err(tasks([["A", 1, ["B"]], ["B", 1, ["A"]]]))?.message).toMatch(/loop/);
    expect(err(tasks([["A", 1, ["Z"]]]))?.message).toMatch(/"Z"/);
    expect(err(tasks([["A", -1, []]]))?.message).toMatch(/"A"/);
    expect(err(tasks([["A", 1, []], ["A", 1, []]]))?.message).toMatch(/twice/);
    expect(err(tasks([["A", 1, ["B"]], ["B", 1, ["A"]]]))?.code).toBe("#VALUE!");
  });

  it("gantt: excludes weekends + holidays, sections per Project, crit + milestone tags, exclusive end dates", () => {
    const c = tasks([["A", 2, []], ["B", 1, ["A"]], ["Done", 0, ["B"]]], { project: ["Prep", "Prep", "Wrap"] });
    const r = scheduleTasks(c, { start: MON, workingDays: true, holidays: [d("2026-01-06")] });
    expect(r.gantt.split("\n")).toEqual([
      "gantt",
      "    dateFormat YYYY-MM-DD",
      "    axisFormat %d %b",
      "    excludes weekends, 2026-01-06",
      "    section Prep",
      "    A :crit, t0, 2026-01-05, 2026-01-08",
      "    B :crit, t1, 2026-01-08, 2026-01-09",
      "    section Wrap",
      "    Done :milestone, crit, t2, 2026-01-08, 0d",
    ]);
  });

  it("typed links: a nested Task · Type · Lag table; the one rule's columns; nesting as the WBS", () => {
    const deps = (rows: [string, string, number][]) => cubeFromColumns([
      { name: "Task", cells: rows.map((r) => r[0]), type: "string" },
      { name: "Type", cells: rows.map((r) => r[1]), type: "string" },
      { name: "Lag", cells: rows.map((r) => r[2]), type: "number" },
    ]);
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "C"], type: "string" },
      { name: "Duration", cells: [4, 2, 1], type: "number" },
      { name: "Predecessors", cells: [null, deps([["A", "SS", 1]]), deps([["B", "FS", -1]])] },
      { name: "Deadline", cells: [d("2026-01-07"), null, null], type: "date" },
      { name: "Manual", cells: [false, false, true], type: "logical" },
      { name: "Start", cells: [null, null, d("2026-01-06")], type: "date" },
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true });
    expect(col(r.cube, "Start").map(iso)).toEqual(["2026-01-05", "2026-01-06", "2026-01-06"]);
    expect(col(r.cube, "Late")).toEqual([true, false, false]);
    expect(col(r.cube, "Float")[0]).toBe(-1);
    // The typed Start column is replaced in place by the scheduled one; no duplicate.
    expect(r.cube.columns.filter((x) => x.name === "Start").length).toBe(1);
    expect(r.diagnostics.columns.map((x) => x.name)).toEqual(["Check", "Task", "Detail"]);
    expect(r.diagnostics.columns[0].values).toContain("Manual");
    expect(r.diagnostics.columns[0].values).toContain("Past deadline");

    const nested = cubeFromColumns([
      { name: "Task", cells: ["Phase 1", "Wrap"], type: "string" },
      { name: "Tasks", cells: [tasks([["A", 2, []], ["B", 3, ["A"]]]), null] },
      { name: "Duration", cells: [null, 1], type: "number" },
      { name: "Predecessors", cells: [null, ["Phase 1"]] },
    ]);
    const n = scheduleTasks(nested, { start: MON, workingDays: true });
    expect(col(n.cube, "Summary")).toEqual([true, false]);
    expect(col(n.cube, "Duration")).toEqual([5, 1]); // the phase's working days, filled in
    expect(col(n.cube, "Finish").map(iso)).toEqual(["2026-01-09", "2026-01-12"]);
    const inner = col(n.cube, "Tasks")[0] as CubeValue;
    expect(col(inner, "Start").map(iso)).toEqual(["2026-01-05", "2026-01-07"]);
    expect(col(inner, "WBS")).toEqual(["1.1", "1.2"]);
    expect(n.output.tasks.map((t) => t.name)).toEqual(["Phase 1", "A", "B", "Wrap"]);
    expect(n.gantt).toContain("      A :");
    // A level with no Duration column at all (only names + children) gets one appended.
    const phasesOnly = cubeFromColumns([
      { name: "Task", cells: ["Phase 1", "Phase 2"], type: "string" },
      { name: "Tasks", cells: [tasks([["A", 2, []]]), tasks([["B", 3, []]])] },
      { name: "Predecessors", cells: [null, ["Phase 1"]] },
    ]);
    const po = scheduleTasks(phasesOnly, { start: MON, workingDays: true });
    expect(col(po.cube, "Duration")).toEqual([2, 3]);
    expect(col(po.cube, "Start").map(iso)).toEqual(["2026-01-05", "2026-01-07"]);
  });

  it("round-trips: schedule cube → Unnest Predecessors → the Links frame → the same dates", () => {
    // A list-cell plan scheduled once; then its Predecessors list unnested into a flat
    // Links frame and fed back beside a predecessor-free tasks table. Same dates out.
    const plan = tasks([["A", 2, []], ["B", 3, ["A"]], ["C", 1, ["A"]], ["D", 2, ["B", "C"]]]);
    const r1 = scheduleTasks(plan, { start: MON, workingDays: true });
    const links = unnestCube(r1.cube, "Predecessors");
    if (!isFrameValue(links)) throw new Error("expected a flat Links frame from unnest");
    const tasksNoPred = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "C", "D"], type: "string" },
      { name: "Duration", cells: [2, 3, 1, 2], type: "number" },
    ]);
    const r2 = scheduleTasks(tasksNoPred, { start: MON, workingDays: true, links });
    expect(col(r2.cube, "Start").map(iso)).toEqual(col(r1.cube, "Start").map(iso));
    expect(col(r2.cube, "Finish").map(iso)).toEqual(col(r1.cube, "Finish").map(iso));
  });

  it("Work and Units set a blank duration; an inactive row keeps its place with no dates", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "Skip", "C"], type: "string" },
      { name: "Duration", cells: [null, 1, 1, 1], type: "number" },
      { name: "Work", cells: [16, null, null, null], type: "number" },
      { name: "Units", cells: [2, null, null, null], type: "number" },
      { name: "Active", cells: [true, true, false, true], type: "logical" },
      { name: "Predecessors", cells: [[], ["A"], ["B"], ["B"]] },
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true });
    expect(col(r.cube, "Task")).toEqual(["A", "B", "Skip", "C"]);
    expect(col(r.cube, "Start").map((v) => (v == null ? null : iso(v)))).toEqual(["2026-01-05", "2026-01-06", null, "2026-01-07"]);
    expect(col(r.cube, "Critical")).toEqual([true, true, null, true]);
    expect(r.output.tasks.map((t) => t.name)).toEqual(["A", "B", "C"]);
    // Nothing may wait on an inactive row.
    const bad = cubeFromColumns([
      { name: "Task", cells: ["A", "B"], type: "string" }, { name: "Duration", cells: [1, 1], type: "number" },
      { name: "Active", cells: [false, true], type: "logical" }, { name: "Predecessors", cells: [[], ["A"]] },
    ]);
    expect(() => scheduleTasks(bad, { start: MON, workingDays: true })).toThrow(/"A"/);
  });

  it("a recurring row (Repeat, Every) becomes a phase of occurrences a week apart", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["Kickoff", "Standup", "Wrap"], type: "string" },
      { name: "Duration", cells: [1, 0.5, 1], type: "number" },
      { name: "Repeat", cells: [null, 3, null], type: "number" },
      { name: "Every", cells: [null, 7, null], type: "number" },
      { name: "Predecessors", cells: [[], ["Kickoff"], ["Standup"]] },
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true });
    const inner = col(r.cube, "Tasks")[1] as CubeValue;
    expect(col(inner, "Task")).toEqual(["Standup 1", "Standup 2", "Standup 3"]);
    expect(col(inner, "Start").map(iso)).toEqual(["2026-01-06", "2026-01-13", "2026-01-20"]);
    expect(col(r.cube, "Summary")).toEqual([false, true, false]);
    expect(col(r.cube, "Start").map(iso)[2]).toBe("2026-01-21"); // Wrap follows the last occurrence
  });

  it("a recurring row's first occurrence keeps an elapsed lag on its predecessor", () => {
    const pred = (repeat: number | null) => cubeFromColumns([
      { name: "Task", cells: ["Pour", "Inspect"], type: "string" },
      { name: "Duration", cells: [5, 1], type: "number" },
      { name: "Repeat", cells: [null, repeat], type: "number" },
      { name: "Predecessors", cells: [[], cubeFromColumns([
        { name: "Task", cells: ["Pour"], type: "string" }, { name: "Type", cells: ["FS"], type: "string" },
        { name: "Lag", cells: [2], type: "number" }, { name: "Elapsed", cells: [true], type: "logical" },
      ])] },
    ]);
    const once = scheduleTasks(pred(null), { start: MON, workingDays: true });
    expect(iso(col(once.cube, "Start")[1])).toBe("2026-01-12"); // Friday's finish plus the weekend
    const inner = col(scheduleTasks(pred(2), { start: MON, workingDays: true }).cube, "Tasks")[1] as CubeValue;
    expect(iso(col(inner, "Start")[0])).toBe("2026-01-12");
  });

  it("a Repeat above 1,000 is #OVERFLOW! naming the cap", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["Standup"], type: "string" },
      { name: "Duration", cells: [0.5], type: "number" },
      { name: "Repeat", cells: [1e9], type: "number" },
    ]);
    expect(() => scheduleTasks(c, { start: MON, workingDays: true })).toThrow(/"Standup".*the most is 1,000/);
  });

  it("a weekend code WORKDAY.INTL doesn't know is an error, on the card and on a row", () => {
    expect(() => scheduleTasks(tasks([["A", 1, null]]), { start: MON, workingDays: true, weekendCode: 99 })).toThrow(/Weekend must be a code/);
    const row = cubeFromColumns([
      { name: "Task", cells: ["A"], type: "string" },
      { name: "Duration", cells: [1], type: "number" },
      { name: "Weekend", cells: [99], type: "number" },
    ]);
    expect(() => scheduleTasks(row, { start: MON, workingDays: true })).toThrow(/"A".*Weekend must be a code/);
  });

  it("a done checkbox in Complete reads TRUE as 100% and FALSE as 0%", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B"], type: "string" },
      { name: "Duration", cells: [1, 1], type: "number" },
      { name: "Complete", cells: [true, false], type: "logical" },
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true });
    expect(r.output.tasks.map((t) => t.complete)).toEqual([100, 0]);
  });

  it("an empty tasks cube schedules nothing and finishes on the start", () => {
    const r = scheduleTasks(tasks([]), { start: MON, workingDays: true });
    expect(col(r.cube, "Start")).toEqual([]);
    expect(r.projectFinish).toEqual(solDate(MON));
  });

  it("a flat Links frame adds typed, lagged predecessors on top of any in-cell ones", () => {
    // A and B carry no predecessors in the cube; the links frame supplies B-after-A (FS)
    // and C-with-A (SS + 1 day lag) — merged into each task's list before scheduling.
    const plan = tasks([["A", 2, []], ["B", 1, []], ["C", 1, []]]);
    const links = {
      __frame: true as const,
      columns: [
        { name: "Successor", type: "string" as const, values: ["B", "C"] },
        { name: "Predecessor", type: "string" as const, values: ["A", "A"] },
        { name: "Type", type: "string" as const, values: ["FS", "SS"] },
        { name: "Lag", type: "number" as const, values: [0, 1] },
      ],
    };
    const r = scheduleTasks(plan, { start: MON, workingDays: true, links });
    // A: Mon–Tue. B (FS) starts Wed. C (SS +1) starts the day after A starts = Tue.
    expect(col(r.cube, "Start").map(iso)).toEqual(["2026-01-05", "2026-01-07", "2026-01-06"]);
    // The merged links land in the Predecessors column, so a Gantt downstream draws them.
    const preds = col(r.cube, "Predecessors");
    // One typed link makes the whole column tables, so Unnest reads it whole.
    expect(col(preds[0] as CubeValue, "Predecessor")).toEqual([]);
    expect(col(preds[1] as CubeValue, "Predecessor")).toEqual(["A"]);
    expect(col(preds[2] as CubeValue, "Type")).toEqual(["SS"]);
    // An unknown successor is the schedule's #VALUE! naming it.
    expect(() => scheduleTasks(plan, {
      start: MON, workingDays: true,
      links: { __frame: true as const, columns: [
        { name: "Successor", type: "string" as const, values: ["Ghost"] },
        { name: "Predecessor", type: "string" as const, values: ["A"] },
      ] },
    })).toThrow(/Ghost/);
  });

  it("with no Duration column, a known column (a date, Complete) is never read as the duration", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B"], type: "string" },
      { name: "Start", cells: [MON, null], type: "date" },
      { name: "Complete", cells: [50, 0], type: "number" },
      { name: "Work", cells: [16, 8], type: "number" },
      { name: "Predecessors", cells: [[], ["A"]] },
    ]);
    const r = scheduleTasks(c, { start: MON, workingDays: true });
    expect(col(r.cube, "Finish").map(iso)).toEqual(["2026-01-06", "2026-01-07"]);
    const noWork = cubeFromColumns([
      { name: "Task", cells: ["A"], type: "string" },
      { name: "Deadline", cells: [MON + 30], type: "date" },
      { name: "Days of work", cells: [3], type: "number" },
    ]);
    expect(col(scheduleTasks(noWork, { start: MON, workingDays: true }).cube, "Finish").map(iso)).toEqual(["2026-01-07"]);
  });

  it("a blank Active cell, null or empty text, keeps the row in the schedule", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "C"], type: "string" },
      { name: "Duration", cells: [1, 1, 1], type: "number" },
      { name: "Active", cells: [null, "", "no"], type: "string" },
    ]);
    expect(scheduleTasks(c, { start: MON, workingDays: true }).output.tasks.map((t) => t.name)).toEqual(["A", "B"]);
  });

  it("whitespace is blank; an unreadable or error Active cell is the row's fault, never a quiet drop", () => {
    const run = (active: CubeCell) => scheduleTasks(cubeFromColumns([
      { name: "Task", cells: ["A", "B"], type: "string" },
      { name: "Duration", cells: [1, 1], type: "number" },
      { name: "Active", cells: [true, active] },
    ]), { start: MON, workingDays: true });
    expect(run("  ").output.tasks.map((t) => t.name)).toEqual(["A", "B"]);
    const caught = (active: CubeCell) => { try { run(active); return null; } catch (e) { return e as { code: string; message: string }; } };
    expect(caught("maybe")?.code).toBe("#VALUE!");
    expect(caught(NaN)?.message).toContain('"B"');
    expect(caught({ __solError: true, code: "#REF!", message: "x" } as never)?.code).toBe("#REF!");
  });
});

describe("a Work column beside a stray number column", () => {
  it("reads Work for the duration; Cost is passthrough, never the duration", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A"] as CubeCell[] },
      { name: "Cost", cells: [500] as CubeCell[] },
      { name: "Work", cells: [16] as CubeCell[] },
    ]);
    const alone = cubeFromColumns([{ name: "Task", cells: ["A"] as CubeCell[] }, { name: "Work", cells: [16] as CubeCell[] }]);
    const finish = (x: CubeValue) => scheduleTasks(x, { start: MON, workingDays: true }).output.tasks[0];
    expect(finish(c)).toEqual(finish(alone));
  });
});

describe("a Predecessors column is one kind", () => {
  it("a plan mixing plain and typed links comes out as a table in every row, so Unnest reads it", () => {
    const ss = cubeFromColumns([{ name: "Task", cells: ["A"] }, { name: "Type", cells: ["SS"] }, { name: "Lag", cells: [1] }]);
    const plan = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "C"] },
      { name: "Duration", cells: [2, 1, 1] },
      { name: "Predecessors", cells: [[], ["A"], ss] as CubeCell[] },
    ]);
    const r1 = scheduleTasks(plan, { start: MON, workingDays: true });
    expect(col(r1.cube, "Predecessors").every((cell) => !Array.isArray(cell))).toBe(true);
    const links = unnestCube(r1.cube, "Predecessors") as CubeValue;
    const r2 = scheduleTasks(cubeFromColumns([{ name: "Task", cells: ["A", "B", "C"] }, { name: "Duration", cells: [2, 1, 1] }]),
      { start: MON, workingDays: true, links: frameFromCells(links.columns.map((c) => c.name), links.columns[0].cells.map((_, i) => links.columns.map((c) => c.cells[i]))) });
    expect(col(r2.cube, "Start").map(iso)).toEqual(col(r1.cube, "Start").map(iso));
  });
});

describe("a task's own Hours", () => {
  it("convert its Work and its hour Duration, not the project's hours per day", () => {
    const plan = (cols: { name: string; cells: CubeCell[] }[]) => scheduleTasks(cubeFromColumns([{ name: "Task", cells: ["A"] }, { name: "Hours", cells: [4] }, ...cols]), { start: MON, workingDays: true }).output.tasks[0];
    const fourDays = plan([{ name: "Duration", cells: [4] }]);
    expect(plan([{ name: "Work", cells: [16] }])).toEqual(fourDays);
    expect(plan([{ name: "Duration", cells: [{ __unitCell: true, value: 16 * 3600, dim: { time: 1 } } as unknown as CubeCell] }])).toEqual(fourDays);
    expect(plan([{ name: "Work", cells: [16] }])).not.toEqual(scheduleTasks(cubeFromColumns([{ name: "Task", cells: ["A"] }, { name: "Hours", cells: [4] }, { name: "Duration", cells: [2] }]), { start: MON, workingDays: true }).output.tasks[0]);
  });
});

describe("a Links frame row whose successor is inactive", () => {
  it("is skipped, as the same link in the inactive row's own Predecessors cell is", () => {
    const c = cubeFromColumns([
      { name: "Task", cells: ["A", "B", "Skip"], type: "string" },
      { name: "Duration", cells: [1, 1, 1], type: "number" },
      { name: "Active", cells: [true, true, false], type: "logical" },
    ]);
    const links = { __frame: true as const, columns: [
      { name: "Successor", type: "string" as const, values: ["Skip"] },
      { name: "Predecessor", type: "string" as const, values: ["A"] },
    ] };
    const r = scheduleTasks(c, { start: MON, workingDays: true, links });
    expect(r.output.tasks.map((t) => t.name)).toEqual(["A", "B"]);
    expect(col(r.cube, "Start")[2]).toBeNull();
  });
});
