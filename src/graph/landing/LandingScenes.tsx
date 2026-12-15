// [[B3]] sameNodeEverywhere, [[D62]] demoVaultResolution
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { NODE_KIND_ACCENTS, type NodeKind } from "../nodes/shared";
import { GraphConnection, GraphNode } from "../graphModel";
import type { SolenoidNode, SolenoidConnection } from "../schemes";
import { nodeNameStore } from "../nodeNameStore";
import { FrameInputNode, FilterFrameNode, SortFrameNode } from "../nodes/frame";
import { collapseStore } from "../collapseStore";
import { ValueInputNode } from "../nodes/control";
import { ListInputNode } from "../nodes/list";
import { DisplayNode } from "../nodes/display";
import { NoteNode } from "../nodes/annotation";
import { VaultFolderNode, LocalFileNode } from "../nodes/connection";
import { TaskNotesNode } from "../nodes/taskNotes";
import { WriteObsidianNode } from "../nodes/obsidian";
import { ReportNode } from "../nodes/report";
import { type SurfaceStack } from "../flow/FlowSurface";
import { SceneStage } from "./SceneStage";

const asNode = (n: GraphNode) => n as unknown as SolenoidNode;

// ── Scene build helpers ──
async function addNodes(s: SurfaceStack, nodes: GraphNode[]): Promise<void> {
  for (const n of nodes) {
    await s.editor.addNode(asNode(n));
    nodeNameStore.ensure(n.id, n.constructor.name);
  }
}

function wire(s: SurfaceStack, src: GraphNode, out: string, tgt: GraphNode, inp: string) {
  return s.editor.addConnection(
    new GraphConnection(asNode(src), out, asNode(tgt), inp) as SolenoidConnection,
  );
}

// ─── Landing scene primitives ───────────────────────────────────────────────────

// ── Reveal animation gate ──
// A layout effect, so the hidden state paints once and the reveal has a committed frame to transition from.
export function useRevealAnim(): boolean {
  const [anim, setAnim] = useState(false);
  useLayoutEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setAnim(true);
  }, []);
  return anim;
}

// ── Reveal: scroll-triggered entrance ──
export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      el.classList.add("is-in");
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.classList.add("is-in");
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -4% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`sol-reveal ${className}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}

// ─── Scene: the typed cable board (real nodes, computed once) ────────────────────
export function CableBoardScene() {
  return (
    <SceneStage
      className="sol-scene-stage--sockets"
      manualLayout
      build={async (s) => {
        const num = new ValueInputNode({ label: "Budget", value: "14500" });
        const list = new ListInputNode({ label: "Regions", dataType: "string" });
        list.stringLiterals.v0 = "North, South, East";
        const date = new ValueInputNode({ label: "Quarter end", op: "date", value: "30-Sep-2026" });
        const frame = new FrameInputNode({ label: "Sales", frameText: "Region, Revenue\nNorth, 142000\nSouth, 98500" });
        const SPAN = 245;
        const pairs: [GraphNode, string, number, number][] = [
          [num, "value", 0, 0],
          [list, "list", 0, 195],
          [date, "value", 660, 0],
          [frame, "frame", 660, 195],
        ];
        for (const [src, outKey, x, y] of pairs) {
          const disp = new DisplayNode({ label: src.label });
          await addNodes(s, [src, disp]);
          await s.view.moveNode(src.id, { x, y });
          await s.view.moveNode(disp.id, { x: x + SPAN + 50, y: y + 30 });
          await wire(s, src, outKey, disp, "in");
        }
      }}
    />
  );
}

// ─── Scene: import a note — frontmatter as typed outputs (Obsidian page) ─────────
export function NoteImportScene() {
  return (
    <SceneStage
      className="sol-scene-stage--obs-note"
      build={async (s) => {
        const note = new NoteNode({
          label: "Deep Work.md",
          height: 250,
          body:
            "---\n" +
            "rating: 4.5\n" +
            "pages: 296\n" +
            "started: 2026-07-30\n" +
            "finished: 2026-08-21\n" +
            "---\n" +
            "Every frontmatter property becomes a typed output you can connect into downstream nodes.",
        });
        const disp = new DisplayNode({ label: "rating" });
        await addNodes(s, [note, disp]);
        await wire(s, note, "rating", disp, "in");
      }}
    />
  );
}

// ─── Scene: the vault as a table (real nodes reading the demo vault) ─────────────
export function VaultTableScene() {
  return (
    <SceneStage
      className="sol-scene-stage--vault-table"
      awaitConnections
      build={async (s) => {
        const notes = new VaultFolderNode({ label: "Vault Folder", folder: "Notes" });
        const filter = new FilterFrameNode({
          label: "tags contains book",
          condConfig: { "0": { op: "listContains" } },
          valueKeys: ["frame", "column0", "value0"],
        });
        filter.stringLiterals.column0 = "tags";
        filter.stringLiterals.value0 = "book";
        const sort = new SortFrameNode({ label: "by rating", dir: "desc" });
        sort.stringLiterals.column = "rating";
        const disp = new DisplayNode({ label: "Book notes" });
        await addNodes(s, [notes, filter, sort, disp]);
        await wire(s, notes, "cube", filter, "frame");
        await wire(s, filter, "frame", sort, "frame");
        await wire(s, sort, "frame", disp, "in");
        // Collapsed to the compact preview: a full frame grows the card and zooms the scene out.
        collapseStore.set(disp.id, true);
      }}
    />
  );
}

// ─── Scene: TaskNotes (the real connection node) ─────────────────────────────────
export function TaskNotesScene() {
  return (
    <SceneStage
      className="sol-scene-stage--tasknotes"
      awaitConnections
      build={async (s) => {
        const tasks = new TaskNotesNode({ label: "TaskNotes" });
        const disp = new DisplayNode({ label: "Tasks" });
        await addNodes(s, [tasks, disp]);
        await wire(s, tasks, "tasks", disp, "in");
        collapseStore.set(disp.id, true);
      }}
    />
  );
}

// ─── Scene: Excel over CSV (a real Local File reading a bundled CSV) ─────────────
export function LocalFileScene() {
  return (
    <SceneStage
      className="sol-scene-stage--obs-csv"
      build={async (s) => {
        const file = new LocalFileNode({ label: "expenses.csv", fileName: "expenses.csv" });
        const disp = new DisplayNode({ label: "Expenses" });
        await addNodes(s, [file, disp]);
        await wire(s, file, "frame", disp, "in");
      }}
    />
  );
}

// ─── The Obsidian page's live hero graph (driven by LiveGraph, not a locked scene) ──
// Clears first, because LiveGraph's Reset calls this again on the same stack.
export async function buildReportPipeline(s: SurfaceStack): Promise<void> {
  await s.editor.clear();
  const focus = new ValueInputNode({ label: "Focus hours", value: "18.5" });
  const tasks = new ValueInputNode({ label: "Tasks done", value: "12" });
  const report = new ReportNode({
    label: "Weekly review",
    body:
      "# Weekly review\n\n" +
      "Logged **{{ focus }} h** of deep work across **{{ tasks }}** finished tasks. " +
      "Nice momentum. Keep the streak going.",
  });
  const write = new WriteObsidianNode({ label: "Write to Obsidian", target: "note" });
  write.stringLiterals.path = "Weekly review";
  const at: [GraphNode, number, number][] = [
    [focus, 20, 40],
    [tasks, 20, 230],
    [report, 360, 110],
    [write, 720, 140],
  ];
  await addNodes(s, at.map(([n]) => n));
  for (const [n, x, y] of at) await s.view.moveNode(n.id, { x, y });
  await wire(s, focus, "value", report, "focus");
  await wire(s, tasks, "value", report, "tasks");
  await wire(s, report, "document", write, "in");
}

// ─── The function wall ──────────────────────────────────────────────────────────
const FN_ROW_A = [
  "XLOOKUP", "GROUPBY", "TEXTJOIN", "NPV", "EOMONTH", "FILTER", "IFS", "REDUCE", "IMSQRT",
  "INDEX", "LEFT", "PMT", "NETWORKDAYS", "SORT", "SWITCH", "MAKEARRAY", "XIRR",
  "XMATCH", "SUBSTITUTE", "SUMIFS", "WEEKDAY", "UNIQUE", "IFERROR", "LET",
];
const FN_ROW_B = [
  "PIVOTBY", "CONCAT", "FV", "WORKDAY", "SORTBY", "AND", "MAP", "NORM.DIST", "TRIM",
  "STDEV.S", "EDATE", "DROP", "NOT", "SCAN", "LINEST", "MID", "FORECAST.LINEAR",
  "DATEDIF", "VSTACK", "OR", "BYROW", "BYCOL", "UPPER", "IMABS",
];

const FN_KIND: Record<string, NodeKind> = {
  XLOOKUP: "frame", INDEX: "frame", XMATCH: "frame", PIVOTBY: "frame", GROUPBY: "frame",
  TEXTJOIN: "string", LEFT: "string", SUBSTITUTE: "string", CONCAT: "string",
  TRIM: "string", MID: "string", UPPER: "string",
  NPV: "math", PMT: "math", SUMIFS: "math", FV: "math", "STDEV.S": "math",
  "FORECAST.LINEAR": "math", XIRR: "math", "NORM.DIST": "math", LINEST: "math",
  EOMONTH: "date", NETWORKDAYS: "date", WEEKDAY: "date", WORKDAY: "date",
  EDATE: "date", DATEDIF: "date",
  FILTER: "list", SORT: "list", UNIQUE: "list", SORTBY: "list", DROP: "list", VSTACK: "list",
  IFS: "logic", SWITCH: "logic", IFERROR: "logic", AND: "logic", NOT: "logic", OR: "logic",
  REDUCE: "lambda", MAKEARRAY: "lambda", MAP: "lambda", SCAN: "lambda", BYROW: "lambda", BYCOL: "lambda", LET: "lambda",
  IMSQRT: "complex", IMABS: "complex",
};

function FnGroup({ names, hidden }: { names: string[]; hidden?: boolean }) {
  return (
    <div className="sol-fnwall__group" aria-hidden={hidden || undefined}>
      {names.map((n) => {
        const kind = FN_KIND[n];
        return (
          <span
            key={n}
            className="sol-fnwall__fn"
            style={kind ? { "--fn-color": NODE_KIND_ACCENTS[kind] } as CSSProperties : undefined}
          >
            {n}
          </span>
        );
      })}
    </div>
  );
}

function FnRow({ names, reverse }: { names: string[]; reverse?: boolean }) {
  return (
    <div className="sol-fnwall__lane">
      <div className={`sol-fnwall__track${reverse ? " sol-fnwall__track--rev" : ""}`}>
        <FnGroup names={names} />
        <FnGroup names={names} hidden />
      </div>
    </div>
  );
}

export function FnWall() {
  return (
    <div className="sol-fnwall">
      <FnRow names={FN_ROW_A} />
      <FnRow names={FN_ROW_B} reverse />
    </div>
  );
}
