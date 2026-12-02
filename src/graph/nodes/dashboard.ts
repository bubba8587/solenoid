// [[C100]] chartIsAValue: a board of boxes in snapped and loose groups ([[dashboards-and-html-pages#Dashboards]]).
import { GraphNode, GraphConnection } from "../graphModel";
import { getOwningEditor } from "../activeGraph";
import { trueAnyIn } from "./shared";
import { boardNames, copyBoard, readBoard, type BoardLayout } from "../dashboardLayout";
import { dropInputCables } from "../components/cablePrune";
import type { SolenoidConnection } from "../schemes";

/** A box's look past its color: each absent is the default (a label, a frame, a centered value). */
export interface BoxStyle { label?: false; frame?: false; align?: "left" }

export class DashboardNode extends GraphNode {
  static socketDocs: Record<string, string> = {};
  /** Shows its values as they are: a wired amount keeps its unit, so `$697,500` never prints as `697500` ([[C25]] firstClassUnits). */
  unitAware = true;

  /** Persisted, and read in the constructor, so a saved cable finds its socket before the first compute. */
  board: BoardLayout;
  collapsed: boolean;
  /** The board's layout handles are off, so a reader never drags a box by mistake. */
  boardLocked: boolean;
  /** A palette slot per box name, for the box's tint. */
  boxColors: Record<string, string>;
  /** A box holding a Frame shows it as cards when its name is here; a table otherwise. */
  boxViews: Record<string, "cards">;
  /** A box's look, by name: its label hidden, its frame off, a lone value set left. */
  boxStyles: Record<string, BoxStyle>;
  width = 200; height = 96;

  private _values = new Map<string, unknown>();

  constructor(init?: { label?: string; board?: unknown; collapsed?: boolean; boardLocked?: boolean; boxColors?: Record<string, string>; boxViews?: Record<string, "cards">; boxStyles?: Record<string, BoxStyle> }) {
    super(init?.label ?? "Dashboard");
    this.board = readBoard(init?.board);
    this.boxColors = { ...init?.boxColors };
    this.boxViews = { ...init?.boxViews };
    this.boxStyles = Object.fromEntries(Object.entries(init?.boxStyles ?? {}).map(([k, v]) => [k, { ...v }]));
    this.collapsed = init?.collapsed ?? false;
    this.boardLocked = init?.boardLocked === true;
    for (const key of this.refKeys()) this.addInput(key, trueAnyIn(key));
  }

  /** One input per box, in reading order. */
  refKeys(): string[] {
    return boardNames(this.board);
  }

  refValue(key: string): unknown {
    return this._values.get(key);
  }

  /** Departing inputs lose their cables before their sockets go ([[input-cable-pruning#The ordering rule]]).
   *  `renames` (new name → old name) carries a renamed box's cable over to its new socket. */
  async setBoard(next: BoardLayout, renames: ReadonlyMap<string, string> = new Map()): Promise<void> {
    const ed = getOwningEditor(this.id);
    const carried = [...renames].flatMap(([to, from]) => (ed?.getConnections() ?? [])
      .filter((c) => c.target === this.id && c.targetInput === from)
      .map((c) => ({ to, source: c.source, sourceOutput: c.sourceOutput })));
    this.board = copyBoard(next);
    const wanted = this.refKeys();
    const removed = Object.keys(this.inputs).filter((k) => !wanted.includes(k));
    await dropInputCables(this.id, removed);
    for (const k of removed) { this.removeInput(k); this._values.delete(k); }
    const colors: Record<string, string> = {};
    const views: Record<string, "cards"> = {};
    const styles: Record<string, BoxStyle> = {};
    for (const k of wanted) {
      const from = renames.get(k) ?? "";
      const c = this.boxColors[k] ?? this.boxColors[from];
      if (c) colors[k] = c;
      if (this.boxViews[k] ?? this.boxViews[from]) views[k] = "cards";
      const st = this.boxStyles[k] ?? this.boxStyles[from];
      if (st && Object.keys(st).length) styles[k] = { ...st };
    }
    this.boxColors = colors;
    this.boxViews = views;
    this.boxStyles = styles;
    for (const k of wanted) if (!this.inputs[k]) this.addInput(k, trueAnyIn(k));
    for (const c of carried) {
      const source = ed?.getNode(c.source);
      if (!ed || !source || !this.inputs[c.to]) continue;
      if (ed.getConnections().some((x) => x.target === this.id && x.targetInput === c.to)) continue;
      await ed.addConnection(new GraphConnection(source, c.sourceOutput, this, c.to) as SolenoidConnection);
    }
  }

  data(inputs?: Record<string, unknown[]>): Record<string, never> {
    this._values = new Map(this.refKeys().map((k) => [k, inputs?.[k] !== undefined ? (inputs[k][0] ?? null) : undefined]));
    return {};
  }
}
