// [[A1]] visualGraphCalculator; the World surface over the canvas ([[worldbuilding-pack#The World surface]]).
import { lazy, Suspense, useMemo, useSyncExternalStore } from "react";
import { worldSurfaceStore } from "../worldSurfaceStore";
import { cableValueStore } from "../cableValueStore";
import { getOwningEditor } from "../activeGraph";
import { nodeDisplayName } from "../catalogUtils";
import { processEdited } from "../process";
import { HexWorldNode, WorldMapNode, WorldRegionNode } from "../nodeClasses";
import { isChartValue } from "../chartValue";
import { isCubeValue } from "../frame";
import { openCubePopup } from "../valuePopup";
import { regionsOf } from "../worldRegion";
import { applyWorldAction, worldMaker, worldNames, worldNotes, worldShown, worldTiles, isRegion } from "./worldNav";

const WorldSurface = lazy(() => import("./worldMap/WorldSurface").then((m) => ({ default: m.WorldSurface })));

export function WorldOverlay() {
  const id = useSyncExternalStore(worldSurfaceStore.subscribe, worldSurfaceStore.openNodeId);
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const node = id ? getOwningEditor(id)?.getNode(id) : undefined;
  const shown = node && "cachedChart" in node && isChartValue(node.cachedChart) && node.cachedChart.payload?.kind === "hexmap" ? node.cachedChart.payload : null;
  const region = useMemo(() => (id && shown ? regionsOf(() => worldShown(id), () => worldTiles(id), shown) : undefined), [id, shown]);
  if (!(node instanceof WorldMapNode || node instanceof HexWorldNode || node instanceof WorldRegionNode)) return null;
  const chart = node.cachedChart;
  if (!isChartValue(chart) || chart.payload?.kind !== "hexmap") return null;
  // A region's names and ground are changed on the world it is a piece of.
  const maker = isRegion(node.id) ? null : worldMaker(node.id);
  return (
    <Suspense fallback={null}>
      <WorldSurface
        payload={chart.payload}
        title={nodeDisplayName(node)}
        onClose={() => worldSurfaceStore.close()}
        onAction={node instanceof WorldMapNode ? (a) => applyWorldAction(node.id, a) : undefined}
        names={maker ? worldNames(node.id, chart.payload) : undefined}
        region={region}
        onRow={region && isCubeValue(worldTiles(node.id)) ? (chain, tile, name) => {
          const row = region.row(chain, tile);
          if (row) openCubePopup(row, { label: name, hostId: node.id });
        } : undefined}
        notes={maker && worldNotes(node.id, chart.payload) || undefined}
        paint={maker ? { value: maker.paint, onChange: async (next) => { maker.paint = next; await processEdited(maker.id); } } : undefined}
      />
    </Suspense>
  );
}
