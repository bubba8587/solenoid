// [[B3]] sameNodeEverywhere: the surfaces section draws a real board, report and page over one dataset.
import { useEffect, useMemo, useRef, useState } from "react";
import type { SurfaceStack } from "../flow/FlowSurface";
import { registerOwnedGraph } from "../activeGraph";
import { setEditorRefs, processGraph } from "../process";
import { whenConnectionsSettled, hasInflightConnections } from "../connectionStore";
import { useCoreReady } from "../coreReady";
import { DashboardOverlay } from "../components/DashboardOverlay";
import { ReportDocumentView } from "../components/ReportOverlay";
import { HtmlPageView } from "../components/HtmlPageOverlay";
import { makeLandingStack } from "./LandingGraph";
import { computeStack } from "./landingCompute";
import { buildSeedSurfaces } from "./surfaceGraph";
import { HtmlPageNode } from "../nodeClasses";

export type SurfaceKind = "dashboard" | "report" | "html";

/** One dataset under all three: the board's filters narrow what the report and the page show too (q3-surfaces.json). */
const SEED = "q3-surfaces";
const TARGETS: Record<SurfaceKind, string> = { dashboard: "Board", report: "Review", html: "Page" };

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
    try {
      node.styleFile = PAGE_STYLES[n].file;
      // Only the page moved: recompute it alone, and again once its new files are read.
      setEditorRefs(stack.editor, stack.engine, stack.view);
      await processGraph(nodeId);
      while (hasInflightConnections()) {
        await whenConnectionsSettled();
        await processGraph(nodeId);
      }
      setI(n);
    } finally {
      setBusy(false);
    }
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

/** The live surface once it is built, `fallback` (its picture) until then. The one graph behind all three is built when
 *  the frame first scrolls into view; a click or key inside makes it the one edits recompute. */
export function SurfaceLive({ kind, fallback }: { kind: SurfaceKind; fallback: React.ReactNode }) {
  const core = useCoreReady();
  const stack = useMemo(makeLandingStack, []);
  const [ids, setIds] = useState<Record<string, string> | null>(null);
  const [seen, setSeen] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setSeen(true); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => registerOwnedGraph({ editor: stack.editor, view: stack.view }), [stack]);
  useEffect(() => () => stack.editor.dispose(), [stack]);

  useEffect(() => {
    if (!seen || !core || started.current) return;
    started.current = true;
    let gone = false;
    void (async () => {
      const live = await buildSeedSurfaces(stack, SEED, Object.values(TARGETS));
      // Left the page while it built: the stack is disposed, so nothing more computes on it.
      if (!live || gone) return;
      // A page reads its files through connections: settle them, and compute again with what they read.
      await settle(stack);
      if (!gone) setIds(live);
    })();
    return () => { gone = true; };
  }, [seen, core, stack]);

  const nodeId = ids?.[TARGETS[kind]];
  const claim = () => setEditorRefs(stack.editor, stack.engine, stack.view);
  return (
    <div ref={frameRef} className="sol-surfaces__live" onPointerDownCapture={claim} onFocusCapture={claim}>
      {nodeId ? <div className="sol-surfaces__scroll"><View kind={kind} nodeId={nodeId} /></div> : fallback}
      {nodeId && kind === "html" && <StyleCycler stack={stack} nodeId={nodeId} />}
    </div>
  );
}
