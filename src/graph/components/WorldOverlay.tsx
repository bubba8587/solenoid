// [[A1]] visualGraphCalculator; the World surface over the canvas ([[worldbuilding-pack#The World surface]]).
import { lazy, Suspense, useMemo, useReducer, useSyncExternalStore } from "react";
import { worldSurfaceStore } from "../worldSurfaceStore";
import { cableValueStore } from "../cableValueStore";
import { getOwningEditor } from "../activeGraph";
import { nodeDisplayName } from "../catalogUtils";
import { processEdited } from "../process";
import { HexWorldNode, WorldMapNode, WorldPlaceNode } from "../nodeClasses";
import { isChartValue } from "../chartValue";
import { isCubeValue } from "../frame";
import { openCubePopup } from "../valuePopup";
import { levelsOf } from "../worldLevels";
import { applyWorldAction, worldKept, worldMaker, worldNames, worldNotes, worldShown, worldTiles, giveHistory, isRegion, worldRelief } from "./worldNav";

const WorldSurface = lazy(() => import("./worldMap/WorldSurface").then((m) => ({ default: m.WorldSurface })));

export function WorldOverlay() {
  const id = useSyncExternalStore(worldSurfaceStore.subscribe, worldSurfaceStore.openNodeId);
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const node = id ? getOwningEditor(id)?.getNode(id) : undefined;
  const shown = node && "cachedChart" in node && isChartValue(node.cachedChart) && node.cachedChart.payload?.kind === "hexmap" ? node.cachedChart.payload : null;
  const world = id ? worldShown(id) : null, tiles = id ? worldTiles(id) : null;
  // Kept while the world is the same one: a year moved on the map makes nothing under it again.
  const levels = useMemo(() => (isCubeValue(world) && shown ? levelsOf(world, tiles, shown) : undefined), [world, tiles]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, kept] = useReducer((n: number) => n + 1, 0);
  if (!(node instanceof WorldMapNode || node instanceof HexWorldNode || node instanceof WorldPlaceNode)) return null;
  const chart = node.cachedChart;
  if (!isChartValue(chart) || chart.payload?.kind !== "hexmap") return null;
  // A region's names and ground are changed on the world it is a piece of.
  const maker = isRegion(node.id) ? null : worldMaker(node.id);
  const keep = maker ? worldKept(node.id, chart.payload) : undefined;
  return (
    <Suspense fallback={null}>
      <WorldSurface
        payload={chart.payload}
        title={nodeDisplayName(node)}
        onClose={() => worldSurfaceStore.close()}
        onAction={node instanceof WorldMapNode ? (a) => applyWorldAction(node.id, a) : undefined}
        names={maker ? worldNames(node.id, chart.payload) : undefined}
        region={levels}
        way={levels && chart.payload.years > 0 ? levels : undefined}
        onRow={levels && isCubeValue(tiles) ? (chain, tile, name) => {
          const row = levels.row(chain, tile);
          if (row) openCubePopup(row, { label: name, hostId: node.id });
        } : undefined}
        onGiveHistory={node instanceof HexWorldNode ? () => void giveHistory(node) : undefined}
        notes={maker && worldNotes(node.id, chart.payload) || undefined}
        // The list has changed by the time the call is back; the card's own answer follows.
        keep={keep && { ...keep, toggle: (...thing) => { const done = keep.toggle(...thing); kept(); return done; } }}
        paint={maker ? { value: maker.paint, onChange: async (next) => { maker.paint = next; await processEdited(maker.id); } } : undefined}
        relief={maker ? worldRelief(maker.id) : undefined}
      />
    </Suspense>
  );
}
