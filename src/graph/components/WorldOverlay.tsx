// [[A1]] visualGraphCalculator; the World surface over the canvas ([[worldbuilding-pack#The World surface]]).
import { lazy, Suspense, useSyncExternalStore } from "react";
import { worldSurfaceStore } from "../worldSurfaceStore";
import { cableValueStore } from "../cableValueStore";
import { getOwningEditor } from "../activeGraph";
import { nodeDisplayName } from "../catalogUtils";
import { processEdited } from "../process";
import { HexWorldNode, WorldMapNode } from "../nodeClasses";
import { isChartValue } from "../chartValue";
import { applyWorldAction, worldMaker, worldNames, worldNotes } from "./worldNav";

const WorldSurface = lazy(() => import("./worldMap/WorldSurface").then((m) => ({ default: m.WorldSurface })));

export function WorldOverlay() {
  const id = useSyncExternalStore(worldSurfaceStore.subscribe, worldSurfaceStore.openNodeId);
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const node = id ? getOwningEditor(id)?.getNode(id) : undefined;
  if (!(node instanceof WorldMapNode || node instanceof HexWorldNode)) return null;
  const chart = node.cachedChart;
  if (!isChartValue(chart) || chart.payload?.kind !== "hexmap") return null;
  const maker = worldMaker(node.id);
  return (
    <Suspense fallback={null}>
      <WorldSurface
        payload={chart.payload}
        title={nodeDisplayName(node)}
        onClose={() => worldSurfaceStore.close()}
        onAction={node instanceof WorldMapNode ? (a) => applyWorldAction(node.id, a) : undefined}
        names={maker ? worldNames(node.id, chart.payload) : undefined}
        notes={worldNotes(node.id, chart.payload)}
        paint={maker ? { value: maker.paint, onChange: async (next) => { maker.paint = next; await processEdited(maker.id); } } : undefined}
      />
    </Suspense>
  );
}
