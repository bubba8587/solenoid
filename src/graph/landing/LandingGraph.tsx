// [[B3]] sameNodeEverywhere
import { useEffect, useMemo, useRef, useState } from "react";
import { GraphEditor } from "../graphEditor";
import { GraphConnection, GraphNode } from "../graphModel";
import { DataflowEngine } from "../dataflowEngine";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import type { Schemes, SolenoidNode, SolenoidConnection } from "../schemes";
import { FlowSurfaceContext, FlowRevealContext } from "../flowSurface";
import { FlowSurface, idleHandlers, type SurfaceStack, type SurfaceHooks } from "../flow/FlowSurface";
import { makeFlowView } from "../flow/flowView";
import { setEditorRefs, processGraph } from "../process";
import { registerOwnedGraph } from "../activeGraph";
import { reconcileFcTypes } from "../fcReconcile";
import { collapseStore } from "../collapseStore";
import { computeStack, latestOnlyQueue } from "./landingCompute";
import { nodeNameStore } from "../nodeNameStore";
import { TableInputNode } from "../nodes/matrix";
import { InterpolateNode } from "../nodes/stats";
import { SmoothNode } from "../nodes/list";
import { SliderInputNode } from "../nodes/input";
import { SurfaceNode, ChartNode } from "../nodes/visual";
import { FrameInputNode, GetColumnNode, GroupByFrameNode, DecisionMatrixNode } from "../nodes/frame";
import { ControlsNode, ValueInputNode } from "../nodes/control";
import { ExpressionNode } from "../nodes/expression";
import { NestJoinNode } from "../nodes/cube";
import { DashboardNode } from "../nodes/dashboard";
import { ReportNode } from "../nodes/report";
import { dashboardStore } from "../dashboardStore";
import { reportStore } from "../reportStore";

const asNode = (n: GraphNode) => n as unknown as SolenoidNode;

// A field survey of two hills: noisy readings, about a fifth of the points missing.
const SURVEY_GRID = [
  "-0.5, , , 0.5, , , , 3.5, -1.9, -1.8, 3.0, 2.4, 3.4, 3.9",
  "1.3, 3.1, , , 1.4, 0.2, 0.2, 2.4, 2.0, 5.0, 2.1, , , 4.8",
  "3.4, 2.0, 4.3, 3.6, 3.8, 3.9, , 2.9, -2.1, -3.4, , 4.7, , 4.0",
  "1.7, 3.6, 8.1, 11.4, 14.0, 6.0, 3.2, , 3.0, 3.6, , 1.7, 0.9, 5.1",
  "-2.2, , 11.9, 12.9, , 15.9, , , , , , 4.0, 2.0, 2.2",
  "0.1, 4.4, , , 17.3, , 14.2, , 2.9, 3.3, 5.7, 0.8, 5.1, 6.5",
  "-0.2, 3.9, 8.7, 7.7, 13.2, , 8.7, 5.2, 7.1, 4.8, 7.5, 4.2, 4.4, 4.9",
  "1.6, -0.8, 6.0, 7.0, , 3.4, 3.0, 8.8, 2.8, , 9.5, 7.9, 7.6, 7.2",
  ", , 4.4, 1.6, -1.3, , 3.9, 8.1, , 14.1, 10.2, 11.1, 2.0, 6.7",
  "-0.4, , , 1.1, 1.0, -0.7, , 5.2, 10.2, 14.6, 9.2, 8.5, 4.7, 2.8",
  "-2.6, 1.0, -0.9, -3.5, -3.8, , , 7.2, 11.6, 12.4, 12.8, , , 0.4",
  "-2.0, 1.7, 1.7, 2.7, 1.7, , , 3.2, , 5.6, , 0.5, 8.4, ",
  "-4.3, 2.5, 3.4, 4.7, 1.6, 1.7, 6.5, 5.0, , 6.7, 2.8, 4.8, 3.5, 4.5",
  ", , -0.3, 2.4, -0.4, , 1.5, 2.4, 3.4, , 4.1, 1.0, 1.0, 4.7",
].join("\n");

const Q3_SALES_FRAME = JSON.stringify([
  { name: "Region", type: "string", cells: ["North", "North", "North", "North", "South", "South", "South", "South", "West", "West", "West", "West"] },
  { name: "Channel", type: "string", cells: ["Direct", "Partner", "Online", "Direct", "Direct", "Partner", "Online", "Partner", "Direct", "Partner", "Online", "Online"] },
  { name: "Product", type: "string", cells: ["Enterprise", "Team", "Pro", "Team", "Enterprise", "Pro", "Team", "Enterprise", "Enterprise", "Team", "Pro", "Pro"] },
  { name: "Revenue", type: "number", unit: "usd", cells: ["92000", "44500", "28000", "38500", "76000", "31000", "41500", "64000", "88000", "52000", "34500", "29000"] },
]);

const NEIGHBORHOODS_FRAME = JSON.stringify([
  { name: "Neighborhood", type: "string", values: ["Hillside", "Riverside", "Old Town", "Eastgate"] },
  { name: "Safety", type: "number", values: [9, 7, 6, 8] },
  { name: "Walkability", type: "number", values: [6, 9, 10, 5] },
  { name: "Commute", type: "number", values: [35, 20, 15, 30] },
]);

const APARTMENTS_FRAME = JSON.stringify([
  { name: "Apartment", type: "string", values: ["Ridge View 4B", "Summit Loft", "Mill Lofts 7", "Quay 12", "Ferry Flats 3", "Clocktower 5A", "Cobble Lane 1", "Market Walk 9", "Gate House 2", "Orchard Row 6"] },
  { name: "Neighborhood", type: "string", values: ["Hillside", "Hillside", "Riverside", "Riverside", "Riverside", "Old Town", "Old Town", "Old Town", "Eastgate", "Eastgate"] },
  { name: "Rent", type: "number", values: [2350, 2900, 2150, 2300, 1950, 2500, 2050, 2250, 2600, 2450] },
  { name: "Light", type: "number", values: [7, 9, 8, 9, 5, 7, 4, 6, 6, 7] },
  { name: "Size", type: "number", values: [780, 1100, 820, 760, 650, 700, 540, 690, 900, 880] },
]);

const WEIGHTS_FRAME = JSON.stringify([
  { name: "Criterion", type: "string", values: ["Safety", "Walkability", "Commute", "Rent", "Light", "Size", "Apartments"] },
  { name: "Weight", type: "number", values: [2, 1, -2, -3, 2, 1, 3] },
  { name: "At most", type: "number", values: [null, null, 40, 2400, null, null, null] },
]);

export function makeLandingStack(): SurfaceStack {
  const editor = new GraphEditor<Schemes>();
  const engine = new DataflowEngine<Schemes>();
  editor.use(engine);
  const handlers = idleHandlers();
  const view = makeFlowView(editor, {
    bumpNode: (id) => handlers.bumpNode(id),
    bumpConnections: () => handlers.bumpConnections(),
    moveNode: (id, pos) => handlers.moveNode(id, pos),
    setViewport: (v) => handlers.setViewport(v),
    getContainer: () => handlers.getContainer(),
  });
  const s: SurfaceStack = { editor, engine, view, handlers };
  let queued = false;
  editor.addPipe((ctx) => {
    const t = (ctx as { type?: string }).type;
    if (
      t === "nodecreated" || t === "noderemoved" ||
      t === "connectioncreated" || t === "connectionremoved"
    ) {
      if (!queued) {
        queued = true;
        queueMicrotask(() => {
          queued = false;
          handlers.syncTopology();
        });
      }
    }
    return ctx;
  });
  return s;
}

async function place(s: SurfaceStack, at: [GraphNode, number, number][]) {
  for (const [node] of at) {
    await s.editor.addNode(asNode(node));
    nodeNameStore.ensure(node.id, node.constructor.name);
  }
  for (const [node, x, y] of at) await s.view.moveNode(node.id, { x, y });
}

const connect = (s: SurfaceStack) =>
  (src: GraphNode, out: string, tgt: GraphNode, inp: string) =>
    s.editor.addConnection(new GraphConnection(asNode(src), out, asNode(tgt), inp) as SolenoidConnection);

async function buildDashboardAndReportGraph(s: SurfaceStack) {
  await s.editor.clear();
  const sales = new FrameInputNode({ label: "Q3 sales", frameText: Q3_SALES_FRAME, layoutHidden: true });
  const controls = new ControlsNode({
    label: "Filters",
    controlList: [
      { id: 1, kind: "filter", style: "pills", column: "Region", label: "Region", multi: true },
      { id: 2, kind: "filter", style: "pills", column: "Channel", label: "Channel", multi: false },
    ],
  });
  const total = new GetColumnNode({ label: "Total revenue", stat: "sum" });
  total.stringLiterals.name = "Revenue";
  const byProd = new GroupByFrameNode({ label: "By product", agg: "sum" });
  byProd.stringLiterals.keys = "Product";
  byProd.stringLiterals.column = "Revenue";
  const chart = new ChartNode({ label: "Revenue by product", op: "pie" });
  const brief = new ReportNode({
    label: "Q3 brief",
    body:
      "# Q3 sales brief\n\n" +
      "Filtered revenue reached **{{ total }}** across the selected regions and channels.\n\n" +
      "{{ chart }}\n\n" +
      "### Filtered orders\n\n" +
      "{{ orders }}",
  });
  const board = new DashboardNode({
    label: "Sales board",
    boxColors: { "Total revenue": "green" },
    // The filters and the headline over the orders on the left; the chart over its table on the right.
    board: {
      dir: "col",
      items: [
        {
          dir: "row",
          snap: true,
          items: [
            {
              dir: "col",
              snap: true,
              w: 2,
              items: [
                { dir: "row", snap: true, items: [{ box: "Filters", w: 1.8 }, { box: "Total revenue", w: 1 }] },
                { box: "Filtered orders" },
              ],
            },
            { dir: "col", snap: true, w: 1, items: [{ box: "Revenue by product" }, { box: "By product" }] },
          ],
        },
      ],
    },
  });

  await place(s, [
    [sales, 0, 120],
    [controls, 310, 80],
    [total, 640, 10],
    [byProd, 640, 260],
    [chart, 940, 225],
    [brief, 1340, 10],
    [board, 1340, 315],
  ]);

  const wire = connect(s);
  await wire(sales, "frame", controls, "data");
  await wire(controls, "data", total, "frame");
  await wire(controls, "data", byProd, "frame");
  await wire(byProd, "frame", chart, "values");
  await wire(total, "summary", brief, "total");
  await wire(chart, "chart", brief, "chart");
  await wire(controls, "data", brief, "orders");
  await wire(controls, "controls", board, "Filters");
  await wire(total, "summary", board, "Total revenue");
  await wire(chart, "chart", board, "Revenue by product");
  await wire(controls, "data", board, "Filtered orders");
  await wire(byProd, "frame", board, "By product");
}

async function buildSolarPaybackGraph(s: SurfaceStack) {
  await s.editor.clear();
  const savings = new ValueInputNode({ label: "Monthly savings", value: "107", unit: "usd", format: "decimal", decimalDigits: 0 });
  const cost = new ValueInputNode({ label: "Install cost", value: "14500", unit: "usd", format: "decimal", decimalDigits: 0 });
  const rise = new ValueInputNode({ label: "Rate rise / yr", value: "0.03", format: "percent", decimalDigits: 0 });
  const installed = new ValueInputNode({ label: "Installed", op: "date", value: "15-Apr-2026" });
  const net = new ExpressionNode({ label: "Net by year", expr: "12 * savings * ((1 + rise) ^ SEQUENCE(25) - 1) / rise - cost" });
  const payback = new ExpressionNode({ label: "Payback years", expr: 'COUNTIF(net, "<0") + 1' });
  const chart = new ChartNode({ label: "25 years", op: "area" });
  chart.stringLiterals.options = "title=Net savings; color=#22c55e; grid=true; curve=monotone";
  const even = new ExpressionNode({ label: "Breaks even on", expr: "EDATE(installed, years * 12)" });

  await place(s, [
    [savings, 0, 0],
    [cost, 0, 105],
    [rise, 0, 210],
    [installed, 0, 315],
    [net, 260, 0],
    [payback, 260, 340],
    [chart, 560, 0],
    [even, 560, 380],
  ]);
  collapseStore.set(savings.id, true);
  collapseStore.set(cost.id, true);
  collapseStore.set(rise.id, true);
  collapseStore.set(installed.id, true);

  const wire = connect(s);
  await wire(savings, "value", net, "savings");
  await wire(cost, "value", net, "cost");
  await wire(rise, "value", net, "rise");
  await wire(net, "result", chart, "values");
  await wire(net, "result", payback, "net");
  await wire(installed, "value", even, "installed");
  await wire(payback, "result", even, "years");
}

async function buildCubesGraph(s: SurfaceStack) {
  await s.editor.clear();
  const hoods = new FrameInputNode({ label: "Neighborhoods", frameText: NEIGHBORHOODS_FRAME, layoutHidden: true });
  const apts = new FrameInputNode({ label: "Apartments", frameText: APARTMENTS_FRAME, layoutHidden: true });
  const weights = new FrameInputNode({ label: "Weights & limits", frameText: WEIGHTS_FRAME, layoutHidden: true });
  const nest = new NestJoinNode({ label: "Apartments per neighborhood" });
  nest.stringLiterals.key = "Neighborhood";
  nest.stringLiterals.name = "Apartments";
  const rank = new DecisionMatrixNode({ label: "Best match", normalize: "max", detail: "summary" });

  await place(s, [
    [hoods, 0, 0],
    [apts, 0, 265],
    [nest, 335, 0],
    [weights, 335, 375],
    [rank, 705, 130],
  ]);

  const wire = connect(s);
  await wire(hoods, "frame", nest, "parent");
  await wire(apts, "frame", nest, "child");
  await wire(nest, "cube", rank, "frame");
  await wire(weights, "frame", rank, "weights");
}

async function buildDemoGraph(s: SurfaceStack) {
  await s.editor.clear();
  const survey = new TableInputNode({ label: "Survey grid", tableText: SURVEY_GRID });
  const interp = new InterpolateNode({ label: "Fill gaps", mode: "grid" });
  const raw = new SurfaceNode({ label: "Raw survey" });
  const smooth = new SmoothNode({ label: "Smooth", op: "gaussian", mode: "grid" });
  const sigma = new SliderInputNode({ label: "Sigma", value: 1.2, min: 0.2, max: 3, step: 0.1 });
  const surface = new SurfaceNode({ label: "Smoothed terrain" });
  const contour = new SurfaceNode({ op: "contour", label: "Contour" });

  await place(s, [
    [survey, 0, 150],
    [interp, 330, 130],
    [sigma, 330, 540],
    [raw, 650, -40],
    [smooth, 650, 400],
    [surface, 1000, -40],
    [contour, 1000, 400],
  ]);
  collapseStore.set(survey.id, true);

  const wire = connect(s);
  await wire(survey, "table", interp, "z");
  await wire(interp, "result", raw, "z");
  await wire(interp, "result", smooth, "grid");
  await wire(sigma, "value", smooth, "sigma");
  await wire(smooth, "result", surface, "z");
  await wire(smooth, "result", contour, "z");
}

export type LiveScene = {
  label: string;
  hint?: string;
  build: (s: SurfaceStack) => Promise<void>;
};

const LANDING_SCENES: LiveScene[] = [
  {
    label: "Dashboard & report",
    hint: "Live graph: filter Region or Channel on the canvas, or preview the live Sales board and Q3 brief driven by the same table.",
    build: buildDashboardAndReportGraph,
  },
  {
    label: "Solar payback",
    hint: "Live graph: edit Monthly savings ($107) or Install cost ($14,500) to recalculate currency units, the 25-year chart, and the break-even date.",
    build: buildSolarPaybackGraph,
  },
  {
    label: "Nested Cubes",
    hint: "Live graph: each neighborhood row holds its own table of apartments. Open the Cube chip to drill in, or edit the $2,400 rent cap in Weights.",
    build: buildCubesGraph,
  },
  {
    label: "3D surface",
    hint: "Live graph: a noisy survey with gaps, filled and then smoothed. Drag the Sigma slider to sharpen or soften the terrain.",
    build: buildDemoGraph,
  },
];

const LANDING_HOOKS: SurfaceHooks = {
  rfId: "landing",
  history: { undo: async () => {}, redo: async () => {} },
  deleteSelected: async () => {},
  afterMove: () => {},
  afterProgrammaticMove: () => {},
  afterNodeAdded: async () => {
    await processGraph();
  },
  afterConnect: () => {
    void processGraph();
  },
  standoffs: false,
  drawnCables: false,
  fitViewOnInit: false,
  noKeyboard: true,
  noContextMenu: true,
};

function LandingStage({
  stack,
  fitNonce,
  onFitted,
}: {
  stack: SurfaceStack;
  fitNonce: number;
  onFitted: () => void;
}) {
  const { fitView } = useReactFlow();
  const onFittedRef = useRef(onFitted);
  onFittedRef.current = onFitted;

  useEffect(() => {
    if (fitNonce === 0) return;
    let cancelled = false;
    let frames = 0;
    const finish = () => {
      if (cancelled) return;
      const ids = stack.editor.getNodes().map((n) => n.id);
      if ((ids.length > 0 && ids.every((id) => stack.view.measured?.(id))) || frames++ >= 24) {
        requestAnimationFrame(() => {
          if (cancelled) return;
          void fitView({ padding: { top: "13%", right: "4%", bottom: "5%", left: "4%" }, duration: 0 });
          requestAnimationFrame(() => {
            if (!cancelled) onFittedRef.current();
          });
        });
        return;
      }
      requestAnimationFrame(finish);
    };
    const raf = requestAnimationFrame(finish);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [fitNonce, fitView, stack]);

  return <FlowSurface stack={stack} hooks={LANDING_HOOKS} />;
}

export function LiveGraph({
  build,
  scenes,
  onSceneHint,
  showSurfaceActions = false,
}: {
  build?: (s: SurfaceStack) => Promise<void>;
  scenes?: LiveScene[];
  onSceneHint?: (hint: string) => void;
  showSurfaceActions?: boolean;
}) {
  const stack = useMemo(makeLandingStack, []);
  useEffect(() => () => stack.editor.dispose(), [stack]);
  useEffect(() => registerOwnedGraph({ editor: stack.editor, view: stack.view }), [stack]);

  const stageRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [fitNonce, setFitNonce] = useState(0);
  const [ready, setReady] = useState(false);
  const [sceneIdx, setSceneIdx] = useState(0);
  const activeBuild = scenes ? scenes[sceneIdx].build : build!;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const hint = scenes?.[sceneIdx]?.hint;
    if (hint && onSceneHint) onSceneHint(hint);
  }, [sceneIdx, scenes, onSceneHint]);

  // Each build clears the editor and then adds node by node, so two builds must never interleave.
  const builds = useMemo(latestOnlyQueue, []);

  const runBuild = (b: (s: SurfaceStack) => Promise<void>) =>
    void builds(async () => {
      setReady(false);
      await b(stack);
      reconcileFcTypes(stack.editor, stack.view);
      await computeStack(stack, true);
      setFitNonce((n) => n + 1);
    });

  useEffect(() => {
    setEditorRefs(stack.editor, stack.engine, stack.view);
    runBuild(activeBuild);
  }, [stack]);

  const selectScene = (i: number) => {
    setSceneIdx(i);
    runBuild(scenes![i].build);
  };

  const boardId = showSurfaceActions && ready
    ? stack.editor.getNodes().find((n) => n instanceof DashboardNode)?.id ?? null
    : null;
  const reportId = showSurfaceActions && ready
    ? stack.editor.getNodes().find((n) => n instanceof ReportNode)?.id ?? null
    : null;

  const cls = [
    "sol-landing__stage",
    ready ? "sol-landing__stage--ready sol-flow-reveal" : "",
    visible ? "is-visible" : "",
  ].filter(Boolean).join(" ");

  const claimGlobal = () => setEditorRefs(stack.editor, stack.engine, stack.view);
  return (
    // A click or key here makes this graph the one edits recompute; the surfaces section below has graphs of its own.
    <div ref={stageRef} className={cls} onPointerDownCapture={claimGlobal} onFocusCapture={claimGlobal}>
      <ReactFlowProvider>
        <FlowSurfaceContext.Provider value={true}>
          <FlowRevealContext.Provider value={ready}>
            <LandingStage stack={stack} fitNonce={fitNonce} onFitted={() => setReady(true)} />
          </FlowRevealContext.Provider>
        </FlowSurfaceContext.Provider>
      </ReactFlowProvider>
      <div className="sol-landing__stage-bar">
        {scenes && (
          <div className="sol-landing__stage-scenes" role="tablist" focusgroup="tablist inline" aria-label="Example graphs">
            {scenes.map((sc, i) => (
              <button
                key={sc.label}
                type="button"
                role="tab"
                aria-selected={i === sceneIdx}
                className={`sol-landing__stage-scene${i === sceneIdx ? " is-active" : ""}`}
                onClick={() => selectScene(i)}
              >
                {sc.label}
              </button>
            ))}
          </div>
        )}
        <div className="sol-landing__stage-actions">
          {boardId && (
            <button
              type="button"
              className="sol-landing__stage-action sol-landing__stage-action--primary"
              onClick={() => dashboardStore.open(boardId)}
            >
              Preview Dashboard
            </button>
          )}
          {reportId && (
            <button
              type="button"
              className="sol-landing__stage-action"
              onClick={() => reportStore.open(reportId)}
            >
              Preview Report
            </button>
          )}
          <button type="button" className="sol-landing__stage-reset" onClick={() => runBuild(activeBuild)} title="Reset the graph">
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}

export function LandingGraph({ onSceneHint }: { onSceneHint?: (hint: string) => void }) {
  return <LiveGraph scenes={LANDING_SCENES} onSceneHint={onSceneHint} showSurfaceActions />;
}
