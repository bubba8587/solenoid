// [[C23]] calcModes, [[C77]]
import { GraphEditor } from "../graphEditor";
import { GraphConnection, GraphInput, GraphNode, GraphOutput, GraphSocket } from "../graphModel";
import { DataflowEngine } from "../dataflowEngine";
import type { Schemes, SolenoidNode, SolenoidConnection } from "../schemes";
import { AdoptiveSocket, MutableSocket, SolenoidSocket, latticeRank, typeAtRank, type SocketDataType } from "../sockets";
import { resolveTrigModes } from "../trigMode";
import { resolveSwitchNames } from "../sourceNames";
import { reconcileFcTypes, reconcileTypesAfterEdit } from "../fcReconcile";
import { readTypeKeys } from "../settleFacts";
import { getOwningEditor, getOwningView } from "../activeGraph";
import { savedNodeBody, restoreNodeState, savedSideTables, restoreSideTables, type SavedNodeBody, type SideTables } from "../savedNodeBody";
import { forgetNodeDeep } from "../nodeStoreRegistry";
import { nodeNameStore } from "../nodeNameStore";
import { isSolError, solError, type SolError } from "../errorValue";
import { coerceNumber as toNumber } from "../valueKinds";
import {
  mulberry32, sampleUncertain, summarizeSamples, parseCorrelations, correlationCholesky, sampleCorrelated,
  DEFAULT_MC_SAMPLES, DEFAULT_MC_SEED, type DistributionKind,
} from "../monteCarlo";
import { isFrameValue, frameRowCount, frameFromRows, isCubeValue, cubeRowCount, cubeFromColumns, type CubeCell } from "../frame";
import { isFrameRef, readFrame } from "../frameBackend";
import { isGraphRebuilding } from "../process";
import { session } from "../passSession";
import { restateAlert } from "../alertStore";
import { compositeStaleStore } from "../compositeStaleStore";
import { connectionStore, isManyQuestions, whenConnectionsSettled } from "../connectionStore";
import { formatScalar } from "../components/format";
import type { NodeCtor } from "../nodeCtorRegistry";
import { PlaceholderNode, placeholderFor } from "./placeholder";
import { FormatControllerNode } from "./formatController";
import { deriveMissingNodeSockets, remapNodeRefs, mapNodeRefs, type NodeRefs } from "../persistenceCore";
import { restoreLiterals } from "../literalFields";

type PortTier = "basic" | "advanced";
type PortExposure = "hidden" | "exposed";

interface CompositeInputPort {
  id: string;
  label: string;
  exposure: PortExposure;
  tier: PortTier;
  internalNodeId: string;
  default?: unknown;
}

interface CompositeOutputPort {
  id: string;
  label: string;
  tier: PortTier;
  internalNodeId: string;
}

/** An internal node snapshot, carrying its composite-scoped `name` ([[C77]] compositeIsSubgraph). */
export interface CompositeSavedNode extends SavedNodeBody {
  id: string;
  name?: string;
  x?: number;
  y?: number;
}

interface CompositeSavedConnection {
  source: string;
  sourceOutput: string;
  target: string;
  targetInput: string;
}

export interface CompositeInternalSnapshot extends SideTables {
  nodes: CompositeSavedNode[];
  connections: CompositeSavedConnection[];
}

export type CompositeRunMode = "single" | "manual" | "pipeline" | "scenarios" | "data-table" | "simulation" | "goal-seek" | "montecarlo" | "by-row";

interface CompositeGoalSeek {
  inputPortId: string;
  outputPortId: string;
  target: number;
  maxIterations?: number;
  tolerance?: number;
  boundsLo?: number;
  boundsHi?: number;
}

interface CompositeMonteCarlo {
  samples: number;
  seed: number;
  correlations?: string;
}

export type CompositeStopOp = "gt" | "ge" | "lt" | "le" | "eq" | "ne";

/** Where a Pipeline's chain breaks ([[composite-nodes#Manual refresh and Pipeline]]). */
export type PipelineFault = { kind: "unwired" | "dead-end" | "branch" | "cycle" | "off-chain"; node: GraphNode };

/** The type of one value per pass: a value's list, a list's table, and for tables a Cube holding one in each row. */
export function seriesTypeOf(t: SocketDataType): SocketDataType {
  if (t === "frame" || t === "cube") return "cube";
  const rank = latticeRank(t);
  return (rank === 0 || rank === 1 ? typeAtRank(t, (rank + 1) as 1 | 2) : null) ?? "trueany";
}

/** One value per pass as the value a socket carries: the list of them, or, where the passes answered tables, a Cube
 *  of one column named for the output with a table in each row, which Unnest stacks. */
async function seriesValue(series: unknown[], label: string): Promise<unknown> {
  const tables = await Promise.all(series.map((v) => (isFrameRef(v) ? readFrame(v) : v)));
  const some = tables.some((v) => isFrameValue(v) || isCubeValue(v));
  if (!some || !tables.every((v) => v === null || v === undefined || isFrameValue(v) || isCubeValue(v))) return series;
  return cubeFromColumns([{ name: label.trim() || "Table", cells: tables.map((v) => (v ?? null) as CubeCell) }]);
}

export function byRowValues(v: unknown): unknown[] {
  if (v === null || v === undefined) return [];
  if (isCubeValue(v)) {
    const n = cubeRowCount(v);
    const out: unknown[] = [];
    for (let i = 0; i < n; i++) out.push(cubeFromColumns(v.columns.map((c) => ({ name: c.name, type: c.type, ...(c.format ? { format: c.format } : {}), cells: [c.cells[i] ?? null] }))));
    return out;
  }
  if (isFrameValue(v)) {
    const n = frameRowCount(v);
    const headers = v.columns.map((c) => c.name);
    const out: unknown[] = [];
    for (let i = 0; i < n; i++) out.push(frameFromRows([v.columns.map((c) => c.values[i] ?? null)], headers));
    return out;
  }
  if (Array.isArray(v)) return [...v];
  return [v];
}

export const BY_ROW_MAX_ROWS = 500;

/** A wired exposed port wins even when it carries a blank; only an unwired or hidden one takes the default ([[D86]] blankRoles). */
function portSource(
  port: CompositeInputPort,
  marker: { defaultValue: number | null } | undefined,
  inputs: Record<string, unknown[] | undefined>,
): unknown {
  const wired = port.exposure === "exposed" ? inputs[port.id] : undefined;
  if (wired && wired.length > 0) return wired[0];
  return marker?.defaultValue ?? port.default ?? null;
}

export function stopConditionMet(raw: unknown, op: CompositeStopOp, value: number): boolean {
  if (raw === null || raw === undefined) return false; // Number(null) is 0, so guard first
  const n = typeof raw === "boolean" ? (raw ? 1 : 0) : Number(raw);
  if (!Number.isFinite(n)) return false;
  switch (op) {
    case "gt": return n > value;
    case "ge": return n >= value;
    case "lt": return n < value;
    case "le": return n <= value;
    case "eq": return n === value;
    case "ne": return n !== value;
  }
}

interface CompositeScenario {
  id: string;
  name: string;
  overrides: Record<string, unknown>;
}

type CompositeDataTableValues = Record<string, unknown[]>;

export class CompositeInputNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    value: "When the composite's outer input is connected, the outside value is used and the seed value here is ignored.",
  };

  label: string;
  value: unknown = null;
  externallyWired = false;
  goalDriver = false;
  solvedValue: number | SolError | null = null;
  modeNote: { tag: string; text: string } | null = null;
  defaultValue: number | null = null;
  uncertainty: number | null = null;
  distribution: DistributionKind = "normal";
  width = 140;
  height = 70;
  constructor(init?: { label?: string; defaultValue?: number | null; uncertainty?: number | null; distribution?: DistributionKind }) {
    super("Composite Input");
    this.label = init?.label ?? "Input";
    this.defaultValue = init?.defaultValue ?? null;
    this.uncertainty = init?.uncertainty ?? null;
    this.distribution = init?.distribution === "uniform" ? "uniform" : "normal";
    // Per-instance, not the shared trueAnySocket, so the container can retype it outside the adoption fixpoint.
    this.addOutput("value", new GraphOutput(new MutableSocket("trueany"), this.label));
  }
  data(): { value: unknown } {
    return { value: this.value };
  }
}

export class CompositeOutputNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    value: "Whatever arrives here becomes the composite's matching outer output. A multi-run mode collects one entry per run.",
  };

  label: string;
  /** Named cachedResult so the error guard's short-circuit mirrors an error into it. */
  cachedResult: unknown = null;
  goalTarget: number | null = null;
  width = 140;
  height = 70;
  constructor(init?: { label?: string }) {
    super("Composite Output");
    this.label = init?.label ?? "Output";
    this.addInput("value", new GraphInput(new MutableSocket("trueany"), this.label));
  }
  data(inputs: Record<string, unknown[]>): { value: unknown } {
    const v = inputs.value?.[0] ?? null;
    this.cachedResult = v;
    return { value: v };
  }
}

const SOLVE_FETCH_ROUNDS = 4;


function nestedNodeIds(editor: GraphEditor<Schemes>, out: string[] = []): string[] {
  for (const n of editor.getNodes()) {
    out.push(n.id);
    const inner = (n as unknown as { internalEditor?: GraphEditor<Schemes> }).internalEditor;
    if (inner) nestedNodeIds(inner, out);
  }
  return out;
}

export class CompositeNode extends GraphNode {
  label: string;
  width: number;
  height: number;
  inputPorts: CompositeInputPort[];
  outputPorts: CompositeOutputPort[];
  internalEditor: GraphEditor<Schemes>;
  internalEngine: DataflowEngine<Schemes>;
  private _hydrating = false;
  cachedOutputs: Record<string, unknown> = {};
  runMode: CompositeRunMode;
  scenarios: CompositeScenario[];
  dataTableValues: CompositeDataTableValues;
  simulationSteps: number;
  stopWhenPortId: string;
  stopWhenOp: CompositeStopOp;
  stopWhenValue: number;
  byRowPortId: string;
  /** By-Row runs as its inputs change, in place of holding until Solve. */
  byRowLive: boolean;
  /** Whether the output types were last adopted for one value per pass. */
  private adoptedSeries: boolean | undefined;
  private lastByRowCapTotal: number | null = null;
  /** How many passes the last By-Row run made, and of how many items where the cap cut it short. */
  byRowLastRuns: { ran: number; of: number } | null = null;
  goalSeek: CompositeGoalSeek | null;
  monteCarlo: CompositeMonteCarlo | null;
  goalSeekResult: number | SolError | null = null;
  simLastSteps: number | null = null;

  solveRequested = false;
  /** Set by the composite directly around this one, for this one only: a sibling elsewhere, fetched concurrently by the
   *  engine, never sees it. `aroundSolving`: it is solving, so this one solves too, held or not. `aroundMultiRun`: it is
   *  running a multi-run's many passes, so this one skips `computeTheRest` (a loose card would run once per pass). */
  private aroundSolving = 0;
  private aroundMultiRun = 0;
  solveInsideOnly = false;
  lastSolveKey: string | null = null;
  stale = false;
  private unsettled = false;
  internalEditSeq = 0;
  runSeq = 0;
  private _lastRunMode: CompositeRunMode | null = null;
  private _lastHeavy = false;
  /** The pass key of the one plain pass `cachedOutputs` holds, or null when they hold anything else (blanks, a multi-run). */
  private lastPassKey: string | null = null;
  private _refIds = new WeakMap<object, number>();
  private _refSeq = 0;
  internalPositions: Record<string, { x: number; y: number }> = {};

  private _pending: CompositeInternalSnapshot | null = null;
  private _savedIds = new Map<string, string>();

  constructor(init?: {
    label?: string;
    width?: number;
    height?: number;
    inputPorts?: CompositeInputPort[];
    outputPorts?: CompositeOutputPort[];
    internal?: CompositeInternalSnapshot;
    runMode?: CompositeRunMode;
    scenarios?: CompositeScenario[];
    dataTableValues?: CompositeDataTableValues;
    simulationSteps?: number;
    stopWhenPortId?: string;
    stopWhenOp?: CompositeStopOp;
    stopWhenValue?: number;
    byRowPortId?: string;
    byRowLive?: boolean;
    goalSeek?: CompositeGoalSeek;
    monteCarlo?: CompositeMonteCarlo;
  }) {
    super("Composite");
    this.label = init?.label ?? "Composite";
    this.width = init?.width ?? 240;
    this.height = init?.height ?? 140;
    this.inputPorts = (init?.inputPorts ?? []).map((p) => ({ ...p }));
    this.outputPorts = (init?.outputPorts ?? []).map((p) => ({ ...p }));
    this.runMode = init?.runMode ?? "single";
    this.scenarios = (init?.scenarios ?? []).map((s) => ({ ...s, overrides: { ...s.overrides } }));
    this.dataTableValues = Object.fromEntries(
      Object.entries(init?.dataTableValues ?? {}).map(([k, v]) => [k, [...v]]),
    );
    this.simulationSteps = init?.simulationSteps ?? 10;
    this.stopWhenPortId = init?.stopWhenPortId ?? "";
    this.stopWhenOp = init?.stopWhenOp ?? "eq";
    this.stopWhenValue = init?.stopWhenValue ?? 1;
    this.byRowPortId = init?.byRowPortId ?? "";
    this.byRowLive = init?.byRowLive === true;
    this.goalSeek = init?.goalSeek ? { ...init.goalSeek } : null;
    this.monteCarlo = init?.monteCarlo ? { ...init.monteCarlo } : null;
    this.internalEditor = new GraphEditor<Schemes>();
    this.internalEditor.addPipe((ctx) => {
      const t = (ctx as { type?: string }).type;
      if (t === "nodecreated" || t === "noderemoved" || t === "connectioncreated" || t === "connectionremoved") {
        this.markInternalEdit();
        if (!this._hydrating && (t === "connectioncreated" || t === "connectionremoved")) {
          this.settleInternalTypes();
        }
      }
      return ctx;
    });
    this.internalEngine = new DataflowEngine<Schemes>();
    this.internalEditor.use(this.internalEngine);
    this._pending = init?.internal ? { ...init.internal, nodes: [...init.internal.nodes], connections: [...init.internal.connections] } : null;

    for (const p of this.inputPorts) {
      if (p.exposure === "exposed") this.addInput(p.id, new GraphInput(new AdoptiveSocket(), p.label));
    }
    for (const p of this.outputPorts) {
      this.addOutput(p.id, new GraphOutput(new AdoptiveSocket(), p.label));
    }
  }

  get isHydrated(): boolean {
    return this._pending === null;
  }

  /** Not called from the constructor: the class registry imports the catalog, which imports this file. */
  async hydrate(reg: Map<string, NodeCtor>): Promise<void> {
    const pending = this._pending;
    if (!pending) return;
    this._pending = null;
    this._hydrating = true;
    const built = new Map<string, GraphNode>();
    const unknownIds = new Set(pending.nodes.filter((sn) => !reg.has(sn.type)).map((sn) => sn.id));
    const phSockets = deriveMissingNodeSockets(unknownIds, pending.connections);
    for (const sn of pending.nodes) {
      const Ctor = reg.get(sn.type);
      let node: GraphNode;
      if (!Ctor) {
        node = placeholderFor(sn, phSockets.get(sn.id));
      } else {
        node = new Ctor({ ...sn.init });
        restoreLiterals(node, sn);
        // A nested composite computes inside this one's pass, so it cannot wait for a drill-in to build.
        if (node instanceof CompositeNode) await node.hydrate(reg);
      }
      built.set(sn.id, node);
      this._savedIds.set(node.id, sn.id);
      if (sn.name) nodeNameStore.claim(node.id, sn.name, sn.type, this.id);
      restoreNodeState(node.id, sn);
      await this.internalEditor.addNode(node as SolenoidNode);
      if (typeof sn.x === "number" && typeof sn.y === "number") {
        this.internalPositions[node.id] = { x: sn.x, y: sn.y };
      }
    }
    for (const sc of pending.connections) {
      const s = built.get(sc.source);
      const t = built.get(sc.target);
      if (!s || !t) continue;
      try {
        await this.internalEditor.addConnection(
          new GraphConnection(s, sc.sourceOutput, t, sc.targetInput) as SolenoidConnection,
        );
      } catch {
        // Skip incompatible/duplicate connections.
      }
    }
    const liveOf = new Map([...built].map(([savedId, n]) => [savedId, n.id]));
    restoreSideTables(pending, (id) => liveOf.get(id));
    const isLive = (id: string) => !!this.internalEditor.getNode(id);
    for (const node of built.values()) {
      remapNodeRefs(node as unknown as NodeRefs, liveOf, isLive);
      if (node instanceof PlaceholderNode) remapNodeRefs(node.savedInit, liveOf, isLive);
    }
    for (const p of this.inputPorts) {
      const mapped = built.get(p.internalNodeId);
      if (mapped) p.internalNodeId = mapped.id;
    }
    for (const p of this.outputPorts) {
      const mapped = built.get(p.internalNodeId);
      if (mapped) p.internalNodeId = mapped.id;
    }
    this._hydrating = false;
    for (const n of this.internalEditor.getNodes()) if (n instanceof FormatControllerNode) n.dockSelf(this.internalEditor);
    this.settleInternalTypes();
  }

  async restoreInternal(snap: CompositeInternalSnapshot, reg: Map<string, NodeCtor>): Promise<void> {
    for (const n of this.internalEditor.getNodes()) forgetNodeDeep(n);
    for (const c of [...this.internalEditor.getConnections()]) {
      await this.internalEditor.removeConnection(c.id);
    }
    for (const n of [...this.internalEditor.getNodes()]) {
      await this.internalEditor.removeNode(n.id);
    }
    this.internalPositions = {};
    for (const p of [...this.inputPorts, ...this.outputPorts]) p.internalNodeId = this.savedInternalId(p.internalNodeId);
    this._savedIds.clear();
    this._pending = { ...snap, nodes: [...snap.nodes], connections: [...snap.connections] };
    await this.hydrate(reg);
  }

  snapshotInternal(): CompositeInternalSnapshot {
    if (!this.isHydrated) return this._pending!;
    const sid = (id: string) => this.savedInternalId(id);
    const nodes: CompositeSavedNode[] = this.internalEditor.getNodes().map((n) => {
      const body = savedNodeBody(n);
      // `value` is the last injected input, not state, so it stays out of the save.
      if (n instanceof CompositeInputNode) delete body.init.value;
      const sn: CompositeSavedNode = { id: sid(n.id), ...body, init: mapNodeRefs(body.init, sid) };
      const name = nodeNameStore.get(n.id);
      if (name) sn.name = name;
      const pos = this.internalPositions[n.id];
      if (pos) { sn.x = pos.x; sn.y = pos.y; }
      return sn;
    });
    const connections: CompositeSavedConnection[] = this.internalEditor.getConnections().map((c) => ({
      source: sid(c.source),
      sourceOutput: c.sourceOutput as string,
      target: sid(c.target),
      targetInput: c.targetInput as string,
    }));
    return { nodes, connections, ...savedSideTables((id) => !!this.internalEditor.getNode(id), sid) };
  }

  /** The steps from the first input port's marker to the first output port's, in order, and the first card that
   *  breaks the one chain ([[composite-nodes#Manual refresh and Pipeline]]). Other input markers may feed any step. */
  pipelineChain(): { steps: GraphNode[]; fault: PipelineFault | null } {
    const steps: GraphNode[] = [];
    const start = this.inputPorts[0] && this.internalEditor.getNode(this.inputPorts[0].internalNodeId);
    const endId = this.outputPorts[0]?.internalNodeId;
    if (!start || !endId) return { steps, fault: null };
    const consumers = new Map<string, Set<string>>();
    for (const c of this.internalEditor.getConnections()) {
      let set = consumers.get(c.source);
      if (!set) consumers.set(c.source, (set = new Set()));
      set.add(c.target);
    }
    const seen = new Set<string>([start.id]);
    let cur: GraphNode = start;
    for (;;) {
      const next = [...(consumers.get(cur.id) ?? [])];
      if (next.length === 0) return { steps, fault: { kind: cur === start ? "unwired" : "dead-end", node: cur } };
      if (next.length > 1) return { steps, fault: { kind: "branch", node: cur } };
      if (next[0] === endId) break;
      const n = this.internalEditor.getNode(next[0]);
      if (!n) return { steps, fault: { kind: "dead-end", node: cur } };
      if (seen.has(n.id)) return { steps, fault: { kind: "cycle", node: n } };
      seen.add(n.id);
      steps.push(n);
      cur = n;
    }
    const off = this.internalEditor.getNodes().find(
      (n) => !seen.has(n.id) && n.id !== endId && !(n instanceof CompositeInputNode) && !(n instanceof FormatControllerNode),
    );
    return { steps, fault: off ? { kind: "off-chain", node: off } : null };
  }

  savedInternalId(liveId: string): string {
    return this._savedIds.get(liveId) ?? liveId;
  }

  addInputPort(spec: Omit<CompositeInputPort, "id"> & { id?: string }): string {
    const id = spec.id ?? `in_${this.inputPorts.length}_${Math.random().toString(36).slice(2, 7)}`;
    this.inputPorts.push({ ...spec, id });
    if (spec.exposure === "exposed") this.addInput(id, new GraphInput(new AdoptiveSocket(), spec.label));
    return id;
  }

  syncPortLabels(): void {
    const labelOf = (nodeId: string, placeholder: string, current: string): string => {
      const n = this.internalEditor.getNode(nodeId) as { label?: string } | undefined;
      if (!n) return current;
      return n.label?.trim() ? n.label : placeholder;
    };
    for (const p of this.inputPorts) {
      p.label = labelOf(p.internalNodeId, "Input", p.label);
      const inp = this.inputs[p.id];
      if (inp) inp.label = p.label;
    }
    for (const p of this.outputPorts) {
      p.label = labelOf(p.internalNodeId, "Output", p.label);
      const out = this.outputs[p.id];
      if (out) out.label = p.label;
    }
  }

  private syncMarkerSocketTypes(): void {
    const typeOf = (s: GraphSocket | undefined): SocketDataType =>
      (s as { dataType?: SocketDataType } | undefined)?.dataType ?? "trueany";
    for (const port of this.inputPorts) {
      const sock = this.internalEditor.getNode(port.internalNodeId)?.outputs?.value?.socket;
      if (sock instanceof MutableSocket) sock.setType(typeOf(this.inputs[port.id]?.socket));
    }
    const conns = this.internalEditor.getConnections();
    for (const port of this.outputPorts) {
      const sock = this.internalEditor.getNode(port.internalNodeId)?.inputs?.value?.socket;
      if (!(sock instanceof MutableSocket)) continue;
      const feed = conns.find((c) => c.target === port.internalNodeId && c.targetInput === "value");
      const srcSock = feed ? this.internalEditor.getNode(feed.source)?.outputs?.[feed.sourceOutput]?.socket : undefined;
      sock.setType(typeOf(srcSock));
    }
  }

  private inputModeNote(port: CompositeInputPort, m: CompositeInputNode): { tag: string; text: string } | null {
    switch (this.runMode) {
      case "montecarlo":
        return (m.uncertainty ?? 0) > 0 ? { tag: "± spread", text: `${formatScalar(m.uncertainty!)} · ${m.distribution}` } : null;
      case "by-row":
        return this.byRowPortId === port.id ? { tag: "by row", text: "one run per row" } : null;
      case "scenarios":
        return this.scenarios.some((s) => port.id in s.overrides) ? { tag: "scenarios", text: "varies" } : null;
      case "data-table": {
        const n = this.dataTableValues[port.id]?.length ?? 0;
        return n > 0 ? { tag: "data table", text: `${n} value${n === 1 ? "" : "s"}` } : null;
      }
      default:
        return null;
    }
  }

  addOutputPort(spec: Omit<CompositeOutputPort, "id"> & { id?: string }): string {
    const id = spec.id ?? `out_${this.outputPorts.length}_${Math.random().toString(36).slice(2, 7)}`;
    this.outputPorts.push({ ...spec, id });
    this.addOutput(id, new GraphOutput(new AdoptiveSocket(), spec.label));
    return id;
  }

  removeInputPort(id: string): void {
    if (!this.inputPorts.some((p) => p.id === id)) return;
    this.inputPorts = this.inputPorts.filter((p) => p.id !== id);
    if (this.inputs[id]) this.removeInput(id);
    for (const s of this.scenarios) delete s.overrides[id];
    delete this.dataTableValues[id];
    if (this.goalSeek?.inputPortId === id) this.goalSeek = null;
    if (this.byRowPortId === id) this.byRowPortId = "";
  }

  removeOutputPort(id: string): void {
    if (!this.outputPorts.some((p) => p.id === id)) return;
    this.outputPorts = this.outputPorts.filter((p) => p.id !== id);
    if (this.outputs[id]) this.removeOutput(id);
    delete this.cachedOutputs[id];
    if (this.goalSeek?.outputPortId === id) this.goalSeek = null;
  }

  addScenario(): string {
    const id = `sc_${this.scenarios.length}_${Math.random().toString(36).slice(2, 7)}`;
    this.scenarios.push({ id, name: `Scenario ${this.scenarios.length + 1}`, overrides: {} });
    return id;
  }

  removeScenario(id: string): void {
    this.scenarios = this.scenarios.filter((s) => s.id !== id);
  }

  renameScenario(id: string, name: string): void {
    const s = this.scenarios.find((sc) => sc.id === id);
    if (s) s.name = name;
  }

  setScenarioOverride(id: string, portId: string, value: unknown): void {
    const s = this.scenarios.find((sc) => sc.id === id);
    if (!s) return;
    if (value === undefined) delete s.overrides[portId];
    else s.overrides[portId] = value;
  }

  setDataTableValues(portId: string, values: unknown[]): void {
    if (values.length === 0) delete this.dataTableValues[portId];
    else this.dataTableValues[portId] = values;
  }

  setGoalSeek(patch: Partial<CompositeGoalSeek>): void {
    const base: CompositeGoalSeek = this.goalSeek ?? {
      inputPortId: this.inputPorts.find((p) => p.exposure === "exposed")?.id ?? "",
      outputPortId: this.outputPorts[0]?.id ?? "",
      target: 0,
    };
    this.goalSeek = { ...base, ...patch };
  }

  setMonteCarlo(patch: Partial<CompositeMonteCarlo>): void {
    const base: CompositeMonteCarlo = this.monteCarlo ?? { samples: DEFAULT_MC_SAMPLES, seed: DEFAULT_MC_SEED };
    this.monteCarlo = { ...base, ...patch };
  }

  private uncertainInputPorts(): CompositeInputPort[] {
    return this.inputPorts.filter((p) => {
      const m = this.internalEditor.getNode(p.internalNodeId) as CompositeInputNode | undefined;
      return !!m && typeof m.uncertainty === "number" && m.uncertainty > 0;
    });
  }

  // ─── Compute ─────────────────────────────────────────────────────────────

  private seedInternalLoopErrors(): void {
    this.internalEngine.seedLoops(
      "Part of a circular dependency: the calculation feeds itself. Switch the container to Simulation mode to run it as a feedback loop.",
    );
  }

  private async runPass(
    inputs: Record<string, unknown[]>,
    overrides?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    for (const port of this.inputPorts) {
      const marker = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode | undefined;
      if (!marker) continue;
      const override = overrides?.[port.id];
      marker.value = override !== undefined
        ? override
        : portSource(port, marker, inputs);
    }
    this.internalEngine.reset();
    this.seedInternalLoopErrors();
    const row: Record<string, unknown> = {};
    for (const port of this.outputPorts) {
      const marker = this.internalEditor.getNode(port.internalNodeId) as CompositeOutputNode | undefined;
      if (!marker) { row[port.id] = null; continue; }
      try {
        const res = await this.internalEngine.fetch(marker.id) as { value?: unknown };
        row[port.id] = res.value ?? null;
      } catch {
        row[port.id] = null;
      }
    }
    return row;
  }

  /** After a run, whatever its mode, every card no output pulled computes too, as the main canvas computes every card:
   *  a loose card, and a nested composite with nothing wired out (and so all of its own insides). It reads the last pass's
   *  engine, whose cache already holds what the outputs pulled, so a multi-run pays for this once, not per run. */
  private async computeTheRest(): Promise<void> {
    for (const n of this.internalEditor.getNodes()) {
      if (n instanceof CompositeInputNode || n instanceof CompositeOutputNode) continue;
      try { await this.internalEngine.fetch(n.id); } catch { /* an error card shows its own error */ }
    }
    this.readInnerTypes();
  }

  /** Every card inside computed: an output the wiring leaves a wildcard takes the type of the value it carried, as on
   *  the main canvas ([[C136]] typesKnownAfterCalc, [[socket-lattice#Requirements]]), drawn again in an open drill-in. */
  private readInnerTypes(): void {
    const nodes = this.internalEditor.getNodes();
    const keys = readTypeKeys(nodes);
    if (!keys.length || !this.internalEditor.core().readTypes(JSON.stringify(keys))) return;
    queueMicrotask(() => {
      reconcileTypesAfterEdit(this.internalEditor, nodes[0] ? getOwningView(nodes[0].id) : null);
      this.adoptBoundaryTypes();
    });
  }

  private async collectMultiple(
    inputs: Record<string, unknown[]>,
    overridesList: Array<Record<string, unknown>>,
  ): Promise<Record<string, unknown>> {
    const rows: Record<string, unknown>[] = [];
    for (const overrides of overridesList) rows.push(await this.runPass(inputs, overrides));
    const outputs: Record<string, unknown> = {};
    for (const port of this.outputPorts) {
      const series = await seriesValue(rows.map((r) => r[port.id]), port.label);
      outputs[port.id] = series;
      const marker = this.internalEditor.getNode(port.internalNodeId);
      if (marker instanceof CompositeOutputNode) marker.cachedResult = series;
    }
    return outputs;
  }

  /** Whether the outputs are one value per pass (`collectMultiple`): a configured Scenarios, Data Table or By-Row. */
  private answersSeries(): boolean {
    if (this.runMode === "by-row") return this.byRowConfigured();
    if (this.runMode === "scenarios") return this.scenarios.length > 0;
    if (this.runMode === "data-table") {
      return this.inputPorts.some((p) => p.exposure === "exposed" && (this.dataTableValues[p.id]?.length ?? 0) > 0);
    }
    return false;
  }

  private async runSimulation(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    for (const port of this.inputPorts) {
      const marker = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode | undefined;
      if (!marker) continue;
      marker.value = portSource(port, marker, inputs);
    }
    this.internalEngine.reset();
    this.simLastSteps = null;

    const loop = this.internalEngine.loopMembers();
    if (loop.size === 0) return this.runPass(inputs);

    const conns = this.internalEditor.getConnections();
    const incomingByTarget = new Map<string, typeof conns>();
    for (const c of conns) {
      if (!loop.has(c.target)) continue;
      (incomingByTarget.get(c.target) ?? incomingByTarget.set(c.target, []).get(c.target)!).push(c);
    }

    const staticInputs = new Map<string, Record<string, unknown[]>>();
    for (const id of loop) {
      const nodeInputs: Record<string, unknown[]> = {};
      for (const c of incomingByTarget.get(id) ?? []) {
        if (loop.has(c.source)) continue;
        const srcOut = await this.internalEngine.fetch(c.source) as Record<string, unknown>;
        (nodeInputs[c.targetInput] ??= []).push(srcOut?.[c.sourceOutput] ?? null);
      }
      staticInputs.set(id, nodeInputs);
    }

    const stopFeed = this.resolveStopFeed(conns);

    const loopOrder = this.internalEditor.getNodes().map((n) => n.id).filter((id) => loop.has(id));
    // Only an output fed straight from a member reads the rounds back, so only those members keep a snapshot: every
    // member's every round held a long run's tables alive until the solve ended.
    const outputMarkers = new Set(this.outputPorts.map((p) => p.internalNodeId));
    const seriesMembers = new Set(conns.filter((c) => outputMarkers.has(c.target) && c.targetInput === "value" && loop.has(c.source)).map((c) => c.source));
    const steps = Math.max(1, Math.round(this.simulationSteps));
    const fullSeries: Record<string, Record<string, unknown>>[] = [];
    const state = new Map<string, Record<string, unknown>>();
    for (let step = 0; step < steps; step++) {
      for (const id of loopOrder) {
        const nodeInputs: Record<string, unknown[]> = { ...staticInputs.get(id) };
        for (const c of incomingByTarget.get(id) ?? []) {
          if (!loop.has(c.source)) continue;
          const srcOut = state.get(c.source);
          if (srcOut === undefined) continue;
          (nodeInputs[c.targetInput] ??= []).push(srcOut[c.sourceOutput] ?? null);
        }
        state.set(id, await this.internalEngine.compute(id, nodeInputs));
      }
      const snapshot: Record<string, Record<string, unknown>> = {};
      for (const id of seriesMembers) snapshot[id] = state.get(id)!;
      fullSeries.push(snapshot);
      if (stopFeed && (await this.stopSignalTrue(stopFeed, state, loop))) break;
    }
    this.simLastSteps = fullSeries.length;

    for (const id of loop) {
      const finalOut = state.get(id) ?? {};
      this.internalEngine.seed(id, finalOut);
    }

    const outputs: Record<string, unknown> = {};
    for (const port of this.outputPorts) {
      const marker = this.internalEditor.getNode(port.internalNodeId);
      if (!marker) { outputs[port.id] = null; continue; }
      const feed = conns.find((c) => c.target === marker.id && c.targetInput === "value");
      if (feed && loop.has(feed.source)) {
        const series = fullSeries.map((snap) => snap[feed.source]?.[feed.sourceOutput] ?? null);
        if (marker instanceof CompositeOutputNode) marker.cachedResult = series;
        outputs[port.id] = series;
      } else {
        try {
          const res = await this.internalEngine.fetch(marker.id) as { value?: unknown };
          outputs[port.id] = res.value ?? null;
        } catch {
          outputs[port.id] = null;
        }
      }
    }
    return outputs;
  }

  private resolveStopFeed(conns: ReturnType<GraphEditor<Schemes>["getConnections"]>) {
    if (!this.stopWhenPortId) return null;
    const port = this.outputPorts.find((p) => p.id === this.stopWhenPortId);
    if (!port) return null;
    const marker = this.internalEditor.getNode(port.internalNodeId);
    if (!marker) return null;
    return conns.find((c) => c.target === marker.id && c.targetInput === "value") ?? null;
  }

  /** The reset is required, or a prior round's cached observer value leaks into this one. */
  private async stopSignalTrue(
    feed: NonNullable<ReturnType<CompositeNode["resolveStopFeed"]>>,
    state: Map<string, Record<string, unknown>>,
    loop: Set<string>,
  ): Promise<boolean> {
    let raw: unknown;
    if (loop.has(feed.source)) {
      raw = state.get(feed.source)?.[feed.sourceOutput] ?? null;
    } else {
      this.internalEngine.reset();
      for (const id of loop) {
        this.internalEngine.seed(id, state.get(id) ?? {});
      }
      try {
        const res = await this.internalEngine.fetch(feed.source) as Record<string, unknown>;
        raw = res?.[feed.sourceOutput] ?? null;
      } catch {
        raw = null;
      }
    }
    return stopConditionMet(raw, this.stopWhenOp, this.stopWhenValue);
  }

  async data(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    this.runSeq++;
    this.syncPortLabels();
    this.syncMarkerSocketTypes();
    // A switch between one answer and one per pass retypes the outputs, whichever control made it.
    const series = this.answersSeries();
    if (series !== this.adoptedSeries) {
      this.adoptedSeries = series;
      if (this.adoptBoundaryTypes()) {
        const editor = getOwningEditor(this.id);
        if (editor) queueMicrotask(() => reconcileTypesAfterEdit(editor, getOwningView(this.id)));
      }
    }
    const gsDriverId = this.runMode === "goal-seek" ? this.goalSeek?.inputPortId : undefined;
    for (const port of this.inputPorts) {
      const m = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode | undefined;
      if (!m) continue;
      m.externallyWired = port.exposure === "exposed" && inputs[port.id]?.[0] !== undefined;
      m.goalDriver = port.id === gsDriverId;
      if (!m.goalDriver) m.solvedValue = null;
      m.modeNote = this.inputModeNote(port, m);
    }
    const gsTargetId = this.runMode === "goal-seek" ? this.goalSeek?.outputPortId : undefined;
    for (const port of this.outputPorts) {
      const m = this.internalEditor.getNode(port.internalNodeId) as CompositeOutputNode | undefined;
      if (m) m.goalTarget = port.id === gsTargetId ? (this.goalSeek?.target ?? null) : null;
    }
    resolveTrigModes(this.internalEditor);
    resolveSwitchNames(this.internalEditor);
    const heavy = this.isHeavyMode();
    const fromHeavy = this._lastHeavy;
    this._lastHeavy = heavy;
    if (heavy && this.runMode !== this._lastRunMode) this.lastSolveKey = null;
    this._lastRunMode = this.runMode;
    if (heavy) {
      const key = this.solveKey(inputs);
      if (this.solveRequested || this.aroundSolving > 0) {
        const solveInputs = this.solveRequested && this.solveInsideOnly ? {} : inputs;
        const started = performance.now();
        const { outputs, settled } = await this.withInner("aroundSolving", () => this.solveSettled(solveInputs));
        // Inside a multi-run this solves once per pass; only a solve of its own times itself, so the store doesn't churn.
        if (this.aroundMultiRun === 0) compositeStaleStore.ran(this.id, performance.now() - started);
        this.cachedOutputs = outputs;
        // Key on the real inputs, not solveInputs, to match the hold branch.
        this.lastSolveKey = this.solveKey(inputs);
        this.lastPassKey = this.refreshes() && solveInputs === inputs ? this.passKey(inputs) : null;
        this.solveRequested = false;
        this.solveInsideOnly = false;
        this.unsettled = !settled || this.gatedInside();
        this.stale = this.unsettled;
        compositeStaleStore.set(this.id, this.stale);
        return outputs;
      }
      // A Refresh asked of a composite inside reaches it through one pass of this one, whose own outputs stay held.
      if (this.innerSolvePending()) {
        await this.runPass(inputs);
        await this.computeTheRest();
        // Each waiting card has had its pass; one that never ran (on a loop, unwired) must not hold this one live forever.
        this.clearInnerSolveRequests();
      }
      if (this.lastSolveKey === null) {
        // Every output key, blank: the engine refuses a result missing a key.
        const blank: Record<string, unknown> = Object.fromEntries(Object.keys(this.outputs).map((k) => [k, null]));
        this.cachedOutputs = blank;
        this.lastPassKey = null;
        this.goalSeekResult = null;
        for (const port of this.inputPorts) {
          const m = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode | undefined;
          if (m) m.solvedValue = null;
        }
        this.stale = true;
        compositeStaleStore.set(this.id, true);
        return blank;
      }
      this.stale = this.unsettled || key !== this.lastSolveKey;
      compositeStaleStore.set(this.id, this.stale);
      return this.cachedOutputs;
    }
    // Live: nothing to hold, so a Solve asked of it (before a switch out of a heavy mode, say) has nothing left to do.
    this.solveRequested = false;
    this.solveInsideOnly = false;
    // A switch out of a held mode asks for the pass a Refresh just ran: the held outputs answer it.
    const key = this.passKey(inputs);
    if (fromHeavy && !this.unsettled && key === this.lastPassKey) {
      this.stale = false;
      compositeStaleStore.set(this.id, false);
      return this.cachedOutputs;
    }
    const outputs = await this.runActiveMode(inputs);
    this.cachedOutputs = outputs;
    this.lastPassKey = key;
    this.stale = false;
    compositeStaleStore.set(this.id, false);
    return outputs;
  }

  /** A fetch that lands mid-solve runs it again; chained live cards (a Geocode feeding a Weather) land one link per round. */
  private async solveSettled(inputs: Record<string, unknown[]>): Promise<{ outputs: Record<string, unknown>; settled: boolean }> {
    const ids = nestedNodeIds(this.internalEditor);
    let landed = connectionStore.landedCount(ids);
    let outputs = await this.runActiveMode(inputs);
    for (let round = 0; round < SOLVE_FETCH_ROUNDS; round++) {
      await whenConnectionsSettled(ids);
      const now = connectionStore.landedCount(ids);
      if (now === landed) return { outputs, settled: true };
      landed = now;
      outputs = await this.runActiveMode(inputs);
    }
    await whenConnectionsSettled(ids);
    return { outputs, settled: connectionStore.landedCount(ids) === landed };
  }

  /** A live card inside waits for this document's network permission, so a solve can't finish. */
  gatedInside(): boolean {
    return nestedNodeIds(this.internalEditor).some((id) => connectionStore.getState(id).status === "gated");
  }

  /** Manual refresh, and Pipeline, which runs as it does ([[composite-nodes#Manual refresh and Pipeline]]): one pass on Refresh. */
  refreshes(): boolean {
    return this.runMode === "manual" || this.runMode === "pipeline";
  }

  private byRowConfigured(): boolean {
    return this.inputPorts.some((p) => p.id === this.byRowPortId);
  }

  /** Whether a run is many passes of the inside: every held multi-run, and By-Row set to run live. */
  private runsMany(): boolean {
    if (this.runMode === "by-row") return this.byRowConfigured();
    return this.isHeavyMode() && !this.refreshes();
  }

  isHeavyMode(): boolean {
    if (this.refreshes()) return true;
    if (this.runMode === "simulation") return true;
    if (this.runMode === "scenarios") return this.scenarios.length > 0;
    if (this.runMode === "goal-seek") return !!this.goalSeek;
    if (this.runMode === "montecarlo") return this.uncertainInputPorts().length > 0;
    if (this.runMode === "by-row") return !this.byRowLive && this.byRowConfigured();
    if (this.runMode === "data-table") {
      return this.inputPorts.some(
        (p) => p.exposure === "exposed" && (this.dataTableValues[p.id]?.length ?? 0) > 0,
      );
    }
    return false;
  }

  /** Whether a composite inside this one, at any depth, has a Solve or Refresh waiting. */
  innerSolvePending(): boolean {
    return this.innerComposites().some((c) => c.solveRequested || c.innerSolvePending());
  }

  private clearInnerSolveRequests(): void {
    for (const c of this.innerComposites()) {
      c.solveRequested = false;
      c.solveInsideOnly = false;
      c.clearInnerSolveRequests();
    }
  }

  private innerComposites(): CompositeNode[] {
    return this.internalEditor.getNodes().filter((n): n is CompositeNode & Schemes["Node"] => n instanceof CompositeNode) as CompositeNode[];
  }

  /** Runs `fn` with `key` raised on each composite directly inside this one; theirs raise it on theirs in turn. */
  private async withInner<T>(key: "aroundSolving" | "aroundMultiRun", fn: () => Promise<T>): Promise<T> {
    const inner = this.innerComposites();
    for (const c of inner) c[key]++;
    try { return await fn(); } finally { for (const c of inner) c[key]--; }
  }

  requestSolve(insideOnly = false): void {
    this.solveRequested = true;
    this.solveInsideOnly = insideOnly && !this.refreshes();
  }

  markInternalEdit(): void { this.internalEditSeq++; }

  /** Every internal cable change settles here, opened in a drill-in or not ([[B11]] maximalMerge). */
  settleInternalTypes(): boolean {
    reconcileFcTypes(this.internalEditor, null);
    return this.adoptBoundaryTypes();
  }

  adoptBoundaryTypes(): boolean {
    const conns = this.internalEditor.getConnections();
    let changed = false;
    for (const port of this.outputPorts) {
      const outSock = this.outputs[port.id]?.socket;
      if (!(outSock instanceof MutableSocket)) continue;
      let want: SocketDataType = "trueany";
      const marker = this.internalEditor.getNode(port.internalNodeId);
      if (marker) {
        const feed = conns.find((c) => c.target === marker.id && c.targetInput === "value");
        const src = feed ? this.internalEditor.getNode(feed.source) : undefined;
        const s = feed ? src?.outputs?.[feed.sourceOutput]?.socket : undefined;
        if (s instanceof SolenoidSocket) want = this.answersSeries() ? seriesTypeOf(s.dataType) : s.dataType;
      }
      if (outSock.dataType !== want) { outSock.setType(want); changed = true; }
    }
    return changed;
  }

  /** What one plain pass reads: the inputs (a primitive by value, an object by a per-composite reference token), the
   *  input markers' seeds and spreads, the edits inside and the live data inside. */
  private passParts(inputs: Record<string, unknown[]>): Record<string, unknown> {
    const token = (v: unknown): unknown => {
      if (v === null || typeof v !== "object") return v;
      let id = this._refIds.get(v as object);
      if (id === undefined) { id = ++this._refSeq; this._refIds.set(v as object, id); }
      return `#ref${id}`;
    };
    const inputTokens: Record<string, unknown> = {};
    for (const [k, arr] of Object.entries(inputs)) {
      inputTokens[k] = Array.isArray(arr) ? arr.map(token) : token(arr);
    }
    return {
      inputs: inputTokens,
      seeds: this.inputPorts.map((p) => (this.internalEditor.getNode(p.internalNodeId) as CompositeInputNode | undefined)?.defaultValue ?? null),
      uncertainty: this.inputPorts.map((p) => {
        const m = this.internalEditor.getNode(p.internalNodeId) as CompositeInputNode | undefined;
        return m ? [m.uncertainty ?? null, m.distribution] : null;
      }),
      edits: this.internalEditSeq,
      live: connectionStore.liveStamp(nestedNodeIds(this.internalEditor)),
    };
  }

  /** One plain pass's key: its parts, the recalc generation and whether the pass samples (Sketch), so F9 or an exact
   *  pass never reuses an older answer. */
  private passKey(inputs: Record<string, unknown[]>): string {
    const { gen, mode, forceExact } = session();
    return JSON.stringify({ ...this.passParts(inputs), gen, sketch: mode === "sketch" && forceExact === 0 });
  }

  private solveKey(inputs: Record<string, unknown[]>): string {
    return JSON.stringify({
      ...this.passParts(inputs),
      mode: this.runMode,
      goalSeek: this.goalSeek,
      monteCarlo: this.monteCarlo,
      scenarios: this.scenarios,
      dataTableValues: this.dataTableValues,
      simulationSteps: this.simulationSteps,
      stopWhenPortId: this.stopWhenPortId,
      stopWhenOp: this.stopWhenOp,
      stopWhenValue: this.stopWhenValue,
      byRowPortId: this.byRowPortId,
    });
  }

  private async runActiveMode(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    if (this.runMode !== "by-row") this.clearByRowCap();
    // A configured multi-run (every heavy mode but Manual refresh, which is one pass) runs its inside many times.
    const multi = this.runsMany();
    const ids = multi || this.isHeavyMode() ? nestedNodeIds(this.internalEditor) : [];
    const run = () => multi
      ? this.withInner("aroundMultiRun", () => connectionStore.oneQuestion(ids, () => this.runModePasses(inputs)))
      : this.runModePasses(inputs);
    const outputs = ids.length > 0
      ? await connectionStore.withoutHolding(ids, run)
      : await run();
    if (this.aroundMultiRun === 0) {
      await this.computeTheRest();
      if (multi) for (const c of this.innerComposites()) await c.computeTheRestAfterMultiRun();
    }
    return outputs;
  }

  /** A composite inside a multi-run ran in every pass but skipped its loose cards there; the run over, they compute once,
   *  from its last pass, at every depth. One that holds and never ran has nothing to read, so it stays as it is. */
  async computeTheRestAfterMultiRun(): Promise<void> {
    if (this.isHeavyMode() && this.lastSolveKey === null) return;
    await this.computeTheRest();
    for (const c of this.innerComposites()) await c.computeTheRestAfterMultiRun();
  }

  private async runModePasses(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    if (this.runMode === "simulation") {
      return this.runSimulation(inputs);
    } else if (this.runMode === "scenarios" && this.scenarios.length > 0) {
      return this.collectMultiple(inputs, this.scenarios.map((s) => s.overrides));
    } else if (this.runMode === "data-table") {
      const axes = this.inputPorts
        .filter((p) => p.exposure === "exposed" && (this.dataTableValues[p.id]?.length ?? 0) > 0)
        .map((p) => ({ portId: p.id, values: this.dataTableValues[p.id] }));
      if (axes.length > 0) {
        const combos = axes.reduce<unknown[][]>(
          (acc, axis) => acc.flatMap((combo) => axis.values.map((v) => [...combo, v])),
          [[]],
        );
        const overridesList = combos.map((combo) => {
          const o: Record<string, unknown> = {};
          axes.forEach((axis, i) => { o[axis.portId] = combo[i]; });
          return o;
        });
        return this.collectMultiple(inputs, overridesList);
      }
      return this.runPass(inputs);
    } else if (this.runMode === "goal-seek" && this.goalSeek) {
      return this.runGoalSeek(inputs, this.goalSeek);
    } else if (this.runMode === "montecarlo") {
      return this.runMonteCarlo(inputs);
    } else if (this.runMode === "by-row") {
      return this.runByRow(inputs);
    }
    return this.runPass(inputs);
  }

  /** The By-Row cap's warning goes once By-Row no longer runs over the cap: the rows fit, emptied, or another mode runs. */
  private clearByRowCap(): void {
    if (this.lastByRowCapTotal !== null) restateAlert(this.id, null);
    this.lastByRowCapTotal = null;
  }

  private async runByRow(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    const port = this.inputPorts.find((p) => p.id === this.byRowPortId);
    if (!port) { this.clearByRowCap(); return this.runPass(inputs); }
    const marker = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode | undefined;
    const source = portSource(port, marker, inputs);
    let rows = byRowValues(source);
    this.byRowLastRuns = rows.length === 0 ? null : { ran: Math.min(rows.length, BY_ROW_MAX_ROWS), of: rows.length };
    if (rows.length === 0) { this.clearByRowCap(); return this.runPass(inputs); }
    if (rows.length > BY_ROW_MAX_ROWS) {
      const total = rows.length;
      if (total !== this.lastByRowCapTotal) {
        const name = (this.label ?? "").trim() || "Composite";
        restateAlert(this.id, isGraphRebuilding() ? null : {
          label: name,
          kind: "warning",
          message: `${name}: By-Row ran the first ${BY_ROW_MAX_ROWS} of ${total} rows (the rest were skipped)`,
        });
      }
      this.lastByRowCapTotal = total;
      rows = rows.slice(0, BY_ROW_MAX_ROWS);
    } else {
      this.clearByRowCap();
    }
    return this.collectMultiple(inputs, rows.map((r) => ({ [port.id]: r })));
  }

  private async runMonteCarlo(inputs: Record<string, unknown[]>): Promise<Record<string, unknown>> {
    const uncertainPorts = this.uncertainInputPorts();
    if (uncertainPorts.length === 0) return this.runPass(inputs);
    const cfg = this.monteCarlo ?? { samples: DEFAULT_MC_SAMPLES, seed: DEFAULT_MC_SEED };
    const draws = Math.max(1, Math.round(cfg.samples));
    const rng = mulberry32((cfg.seed | 0) >>> 0);

    const meanOf = (port: CompositeInputPort, marker: CompositeInputNode): number | SolError | null => {
      const wired = port.exposure === "exposed" && port.id in inputs ? inputs[port.id]?.[0] : undefined;
      const raw = wired === undefined ? (marker.defaultValue ?? port.default ?? 0) : wired;
      if (isSolError(raw)) return raw;
      const n = toNumber(raw);
      return Number.isFinite(n) ? n : null;
    };
    const means = uncertainPorts.map((port) => meanOf(port, this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode));
    if (means.some((m) => typeof m !== "number")) {
      // One plain pass, so the cards inside read this run's inputs rather than whatever the engine kept from the last.
      await this.runPass(inputs);
      const fill = means.find(isSolError) ?? null;
      const outputs: Record<string, unknown> = {};
      for (const port of this.outputPorts) {
        outputs[port.id] = fill;
        const marker = this.internalEditor.getNode(port.internalNodeId);
        if (marker instanceof CompositeOutputNode) marker.cachedResult = fill;
      }
      return outputs;
    }
    const specs = uncertainPorts.map((port, i) => {
      const marker = this.internalEditor.getNode(port.internalNodeId) as CompositeInputNode;
      return { port, marker, mean: means[i] as number, spread: marker.uncertainty as number, kind: marker.distribution };
    });

    const corrText = cfg.correlations?.trim() ?? "";
    const resolvePort = (name: string): string | undefined =>
      specs.find((s) => s.port.id === name || s.port.label.trim() === name)?.port.id;
    const pairs = corrText
      ? parseCorrelations(corrText).pairs
          .map((p) => ({ a: resolvePort(p.a), b: resolvePort(p.b), rho: p.rho }))
          .filter((p): p is { a: string; b: string; rho: number } => !!p.a && !!p.b && p.a !== p.b)
      : [];
    const chol = pairs.length ? correlationCholesky(specs.map((s) => s.port.id), pairs) : null;

    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < draws; i++) {
      const overrides: Record<string, unknown> = {};
      if (chol) {
        const vals = sampleCorrelated(specs.map((s) => ({ mean: s.mean, spec: { kind: s.kind, spread: s.spread } })), chol, rng);
        specs.forEach((s, k) => { overrides[s.port.id] = vals[k]; });
      } else {
        for (const s of specs) overrides[s.port.id] = sampleUncertain(s.mean, { kind: s.kind, spread: s.spread }, rng);
      }
      rows.push(await this.runPass(inputs, overrides));
    }

    const outputs: Record<string, unknown> = {};
    for (const port of this.outputPorts) {
      const values = rows.map((r) => r[port.id]);
      const summary = values.find(isManyQuestions) ?? summarizeSamples(values.map(toNumber));
      outputs[port.id] = summary;
      const marker = this.internalEditor.getNode(port.internalNodeId);
      if (marker instanceof CompositeOutputNode) marker.cachedResult = summary;
    }
    return outputs;
  }

  private async runGoalSeek(inputs: Record<string, unknown[]>, gs: CompositeGoalSeek): Promise<Record<string, unknown>> {
    const objective = async (x: number): Promise<number> => {
      const row = await this.runPass(inputs, { [gs.inputPortId]: x });
      return toNumber(row[gs.outputPortId]) - gs.target;
    };
    const driverPort = this.inputPorts.find((p) => p.id === gs.inputPortId);
    const driverMarker = driverPort ? this.internalEditor.getNode(driverPort.internalNodeId) as CompositeInputNode | undefined : undefined;
    const seedRaw = inputs[gs.inputPortId]?.[0] ?? driverMarker?.defaultValue ?? driverPort?.default ?? 0;
    if (isSolError(seedRaw)) {
      this.goalSeekResult = seedRaw;
      if (driverMarker) driverMarker.solvedValue = seedRaw;
      const row = await this.runPass(inputs);
      row[gs.outputPortId] = seedRaw;
      return row;
    }
    const seed = Number.isFinite(toNumber(seedRaw)) ? toNumber(seedRaw) : 0;
    const solvedRaw = await solveGoalSeek(objective, seed, {
      maxIterations: gs.maxIterations,
      tolerance: gs.tolerance,
      boundsLo: gs.boundsLo,
      boundsHi: gs.boundsHi,
    });
    if (solvedRaw === null) {
      const row = await this.runPass(inputs);
      const reached = row[gs.outputPortId];
      const err = isManyQuestions(reached) ? reached
        : solError("#CONV!", `Goal seek couldn't drive "${gs.inputPortId}" to make "${gs.outputPortId}" reach ${gs.target}`);
      this.goalSeekResult = err;
      if (driverMarker) driverMarker.solvedValue = err;
      row[gs.outputPortId] = err;
      return row;
    }
    const solved = Number(solvedRaw.toPrecision(12));
    this.goalSeekResult = solved;
    if (driverMarker) driverMarker.solvedValue = solved;
    const row = await this.runPass(inputs, { [gs.inputPortId]: solved });
    row[gs.outputPortId] = solved;
    return row;
  }
}

async function solveGoalSeek(
  f: (x: number) => Promise<number>,
  x0: number,
  opts?: { maxIterations?: number; tolerance?: number; boundsLo?: number; boundsHi?: number },
): Promise<number | null> {
  const FTOL = opts?.tolerance != null && opts.tolerance > 0 ? opts.tolerance : 1e-7;
  const XTOL = 1e-9;
  const MAX = opts?.maxIterations != null && opts.maxIterations >= 1 ? Math.round(opts.maxIterations) : 80;
  const LO = opts?.boundsLo;
  const HI = opts?.boundsHi;
  const hasBounds = LO != null && HI != null && Number.isFinite(LO) && Number.isFinite(HI) && LO < HI;
  const clamp = (x: number): number => (hasBounds ? Math.min(HI!, Math.max(LO!, x)) : x);

  let a = clamp(x0);
  let fa = await f(a);
  if (!Number.isFinite(fa)) return null;
  if (Math.abs(fa) <= FTOL) return a;
  let b = a + (a === 0 ? 1 : Math.abs(a) * 1e-3);
  let fb = await f(b);

  for (let i = 0; i < MAX && Number.isFinite(fb); i++) {
    if (Math.abs(fb) <= FTOL) return b;
    const denom = fb - fa;
    if (denom === 0) break;
    const c = clamp(b - (fb * (b - a)) / denom);
    if (!Number.isFinite(c)) break;
    const step = Math.abs(c - b);
    a = b; fa = fb;
    b = c; fb = await f(c);
    if (step < XTOL) { if (Number.isFinite(fb) && Math.abs(fb) <= FTOL) return c; break; }
  }

  let lo = hasBounds ? LO! : x0;
  let flo = await f(lo);
  if (!Number.isFinite(flo)) return null;
  let hi = hasBounds ? HI! : x0 + (x0 === 0 ? 1 : Math.abs(x0));
  let fhi = await f(hi);
  let span = Math.abs(hi - lo) || 1;
  for (let i = 0; !hasBounds && i < 60 && (!Number.isFinite(fhi) || Math.sign(flo) === Math.sign(fhi)); i++) {
    span *= 2;
    hi = x0 + (i % 2 === 0 ? span : -span);
    fhi = await f(hi);
  }
  if (!Number.isFinite(fhi) || Math.sign(flo) === Math.sign(fhi)) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = await f(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) <= FTOL || Math.abs(hi - lo) < XTOL) return mid;
    if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else { hi = mid; }
  }
  return (lo + hi) / 2;
}
