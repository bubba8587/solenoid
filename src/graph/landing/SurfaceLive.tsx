// [[B3]] sameNodeEverywhere: the surfaces section draws a real board, report and page, each its showcase seed's.
import { useEffect, useMemo, useRef, useState } from "react";
import type { SurfaceStack } from "../flow/FlowSurface";
import type { SavedGraph } from "../persistence";
import { registerOwnedGraph } from "../activeGraph";
import { setEditorRefs, processGraph } from "../process";
import { whenConnectionsSettled, hasInflightConnections } from "../connectionStore";
import { useCoreReady } from "../coreReady";
import { DashboardOverlay } from "../components/DashboardOverlay";
import { ReportDocumentView } from "../components/ReportOverlay";
import { HtmlPageView } from "../components/HtmlPageOverlay";
import { makeLandingStack } from "./LandingGraph";
import { computeStack } from "./landingCompute";
import { buildSeedSurface } from "./surfaceGraph";
import { HtmlPageNode } from "../nodeClasses";

export type SurfaceKind = "dashboard" | "report" | "html";

const SOURCES: Record<SurfaceKind, { seed: string; pick: (n: SavedGraph["nodes"][number]) => boolean }> = {
  dashboard: { seed: "dashboard-showcase", pick: (n) => n.id === "board" },
  report: { seed: "report-showcase", pick: (n) => n.id === "report" },
  html: { seed: "html-showcase", pick: (n) => n.id === "q_page" },
};

/** The quarterly page's stylesheets, one set of numbers under each (demo-vault/Data/pages). */
const PAGE_STYLES = [
  { name: "Editorial", file: "pages/quarterly.css" },
  { name: "Swiss", file: "pages/quarterly-swiss.css" },
  { name: "Terminal", file: "pages/quarterly-terminal.css" },
];

/** Computes until the reads a compute starts (a page's files) have landed. */
async function settle(stack: SurfaceStack): Promise<void> {
  await computeStack(stack);
  do {
    await whenConnectionsSettled();
    await computeStack(stack);
  } while (hasInflightConnections());
}

function StyleCycler({ stack, nodeId }: { stack: SurfaceStack; nodeId: string }) {
  const [i, setI] = useState(0);
  const [busy, setBusy] = useState(false);
  const next = async () => {
    const node = stack.editor.getNode(nodeId);
    if (!(node instanceof HtmlPageNode) || busy) return;
    const n = (i + 1) % PAGE_STYLES.length;
    setBusy(true);
    node.styleFile = PAGE_STYLES[n].file;
    // Only the page moved: recompute it alone, and again once its new files are read.
    setEditorRefs(stack.editor, stack.engine, stack.view);
    await processGraph(nodeId);
    while (hasInflightConnections()) {
      await whenConnectionsSettled();
      await processGraph(nodeId);
    }
    setI(n);
    setBusy(false);
  };
  return (
    <button type="button" className="sol-surfaces__style" onClick={() => void next()} disabled={busy} title="The same page under another stylesheet">
      Style: {PAGE_STYLES[i].name} <span aria-hidden="true">→</span>
    </button>
  );
}

function View({ kind, nodeId }: { kind: SurfaceKind; nodeId: string }) {
  if (kind === "dashboard") return <DashboardOverlay embedded={nodeId} />;
  if (kind === "report") return <ReportDocumentView nodeId={nodeId} />;
  return <HtmlPageView nodeId={nodeId} />;
}

/** The live surface once it is built, `fallback` (its picture) until then. Built when the frame first scrolls into
 *  view, once per kind; a click or key inside makes this graph the one edits recompute. */
export function SurfaceLive({ kind, fallback }: { kind: SurfaceKind; fallback: React.ReactNode }) {
  const core = useCoreReady();
  const stacks = useMemo(() => new Map<SurfaceKind, SurfaceStack>(), []);
  const [built, setBuilt] = useState<Partial<Record<SurfaceKind, string>>>({});
  const [seen, setSeen] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const building = useRef(new Set<SurfaceKind>());
  const unregisters = useMemo(() => [] as (() => void)[], []);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!seen || !core || built[kind] || building.current.has(kind)) return;
    building.current.add(kind);
    const stack = makeLandingStack();
    stacks.set(kind, stack);
    const unregister = registerOwnedGraph({ editor: stack.editor, view: stack.view });
    unregisters.push(unregister);
    void (async () => {
      const id = await buildSeedSurface(stack, SOURCES[kind].seed, SOURCES[kind].pick);
      if (!id) { unregister(); return; }
      // A page reads its files through connections: settle them, and compute again with what they read.
      await settle(stack);
      setBuilt((b) => ({ ...b, [kind]: id }));
    })();
  }, [seen, core, kind, built, stacks, unregisters]);

  useEffect(() => () => {
    for (const u of unregisters) u();
    for (const s of stacks.values()) s.editor.dispose();
  }, [stacks, unregisters]);

  const nodeId = built[kind];
  const stack = stacks.get(kind);
  const claim = () => { if (stack) setEditorRefs(stack.editor, stack.engine, stack.view); };
  return (
    <div ref={frameRef} className="sol-surfaces__live" onPointerDownCapture={claim} onFocusCapture={claim}>
      {nodeId ? <div className="sol-surfaces__scroll"><View kind={kind} nodeId={nodeId} /></div> : fallback}
      {nodeId && stack && kind === "html" && <StyleCycler stack={stack} nodeId={nodeId} />}
    </div>
  );
}
