// tree/specs/computation/worldbuilding-pack.md: the Hex World, World History, World Map and Journey cards.
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  LAND_SHAPE_OPTIONS, MAP_LAYER_OPTIONS, NOTES_OF_OPTIONS, PLACE_SCALE_OPTIONS, SEA_TRAVEL_OPTIONS,
  type HexWorldNode, type JourneyNode, type LandShape, type NotesOf, type PlaceScale, type SeaTravel, type WorldHistoryNode, type WorldMapNode, type WorldPlaceNode,
} from "../nodes/world";
import { isChartValue, type ChartValue, type HexMapLayer } from "../chartValue";
import { isSolError, type SolError } from "../errorValue";
import { isCubeValue, isFrameValue, type CubeValue, type FrameValue } from "../frame";
import { InlineInputs, useConnectedInputs } from "./inlineInput";
import { ArgSelect, InlineOutputRows, NodeShell, ValueDisplay, type NodeProps } from "./nodeKit";
import { CardSection, useRowsInUse } from "./CardSection";
import { CardOpenButton } from "./CardOpenButton";
import { SegToggle } from "./SegToggle";
import { FrameChip } from "./FrameChip";
import { CubeChip } from "./CubeChip";
import { MeasuredSocketRow } from "./NodeSocket";
import { ChartFigure } from "./chartView";
import { collapseStore } from "../collapseStore";
import { nodeDisplayName } from "../catalogUtils";
import { previewed } from "../listPreview";
import { processEdited } from "../process";
import { worldSurfaceStore } from "../worldSurfaceStore";
import { applyWorldAction, landShapeHeight, worldRelief } from "./worldNav";
import { CloseIcon } from "./CloseIcon";
import type { GraphNode } from "../graphModel";
import type { Emit } from "./nodeKit";
import "./WorldNodes.css";

const useCollapsed = (id: string) => useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(id));

/** A pick saved on the card and applied at once. */
function usePick<K extends string, T extends string>(data: GraphNode & Record<K, T>, field: K): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(data[field]);
  useEffect(() => setValue(data[field]), [data, field, data[field]]); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, (next) => { (data as Record<K, T>)[field] = next; setValue(next); void processEdited(data.id); }];
}

/** An output by its name, with its table's chip where it is one. */
function OutputRow({ node, emit, socketKey, value }: { node: GraphNode; emit: Emit; socketKey: string; value?: FrameValue | CubeValue | SolError | null }) {
  const out = node.outputs[socketKey]!;
  return (
    <MeasuredSocketRow side="output" socketKey={socketKey} nodeId={node.id} emit={emit} payload={out.socket}>
      <span className="solenoid-node__io-label">{out.label}</span>
      {isFrameValue(value) ? <FrameChip value={value} label={`${nodeDisplayName(node)}: ${out.label}`} />
        : isCubeValue(value) ? <CubeChip value={value} label={`${nodeDisplayName(node)}: ${out.label}`} /> : value && isSolError(value) ? <ValueDisplay value={value} /> : null}
    </MeasuredSocketRow>
  );
}

/** The card's own map, or why there is none. */
function MapFigure({ chart, width, height, onAction }: { chart: ChartValue | SolError | null; width: number; height: number; onAction?: Parameters<typeof ChartFigure>[0]["worldAction"] }) {
  if (isChartValue(chart)) return <ChartFigure value={chart} width={width} height={height} worldAction={onAction} />;
  return <ValueDisplay value={chart} />;
}

/** A count said only when there is one. */
function Tally({ label, count, title }: { label: string; count: number | null; title: string }) {
  if (!count) return null;
  return (
    <div className="solenoid-node__io-row" title={title}>
      <span className="solenoid-node__io-label">{label}</span>
      <span className="solenoid-node__io-wired">{count.toLocaleString("en-US")}</span>
    </div>
  );
}

/** What the author asked for that this world can't do, each with its reason. */
/** How many notes were read, and what each that couldn't be used as it is says why. */
function Refused({ read, lines }: { read: string | null; lines: string[] | null }) {
  if (!lines && !read) return null;
  return (
    <div className={lines ? "world-refused" : "world-refused world-refused--none"}>
      <span>{[read, lines && (lines.length === 1 ? "1 to look at" : `${lines.length} to look at`)].filter(Boolean).join(". ")}</span>
      {lines && <ul className="nowheel">{lines.map((why) => <li key={why}>{why}</li>)}</ul>}
    </div>
  );
}

const landHeight = (chart: ChartValue | SolError | null, width: number, extra: number): number =>
  (isChartValue(chart) && chart.payload?.kind === "hexmap" ? landShapeHeight(chart.payload, width) + extra : 170);

const SIZE = ["seed", "cols", "rows", "land"];
const CLIMATE = ["tileKm", "north", "south", "warmth", "wetness"];
const NOTES = ["notes"];
const WORLD_WHOLE = new Set([...SIZE, ...CLIMATE, ...NOTES]);

/** The picture a land is made from, or the way to give it one. */
function LandPicture({ id, name }: { id: string; name: string | null }) {
  const [said, setSaid] = useState("");
  const pick = async () => setSaid(await worldRelief(id)?.pick() ?? "");
  return (
    <div className="world-picture nodrag">
      <button type="button" title="Makes the land from a heightmap, light where it is high, or from a map or a coast that is drawn, in any colors" onClick={() => void pick()}>{name === null ? "Use a Picture" : name || "A picture"}</button>
      {name !== null && <button type="button" title="Go back to a made-up land" aria-label="Take the picture off" onClick={() => { setSaid(""); worldRelief(id)?.clear(); }}><CloseIcon size={11} /></button>}
      {said && <span role="status">{said}</span>}
    </div>
  );
}

export function HexWorldComponent({ data, emit }: NodeProps<HexWorldNode>) {
  const collapsed = useCollapsed(data.id);
  const climateUsed = useRowsInUse(data, CLIMATE);
  const [shape, setShape] = usePick<"shape", LandShape>(data, "shape");
  const err = isSolError(data.cachedResult) ? data.cachedResult : null;
  const w = (data.width ?? 340) - 22;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {!collapsed && isChartValue(data.cachedChart) && <CardOpenButton label="Open World" onOpen={() => worldSurfaceStore.open(data.id)} />}
      {!collapsed && !data.relief && <ArgSelect value={shape} onChange={setShape} options={LAND_SHAPE_OPTIONS} />}
      {!collapsed && <LandPicture id={data.id} name={data.relief ? data.reliefName : null} />}
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : SIZE} fullWiredKeys={WORLD_WHOLE} />
      {!collapsed && (
        <CardSection label="Scale and climate" collapsible defaultOpen={climateUsed} sockets={{ node: data, emit, keys: CLIMATE }}>
          <InlineInputs node={data} emit={emit} keys={CLIMATE} fullWiredKeys={WORLD_WHOLE} />
        </CardSection>
      )}
      {!collapsed && <InlineInputs node={data} emit={emit} keys={NOTES} fullWiredKeys={WORLD_WHOLE} />}
      {!collapsed && <MapFigure chart={err ?? data.cachedChart} width={w} height={landHeight(data.cachedChart, w, 0)} />}
      <Tally label="Painted tiles" count={data.cachedPainted} title="Tiles painted by hand" />
      <Refused read={data.cachedRead} lines={data.cachedRefused} />
      <Tally label="Painted tiles off the map" count={data.cachedOff} title="Painted when the map was bigger. They come back if it grows again, unless you paint again first." />
      <MeasuredSocketRow side="output" socketKey="world" nodeId={data.id} emit={emit} payload={data.outputs.world!.socket}>
        <span className="solenoid-node__io-label">{data.outputs.world!.label}</span>
      </MeasuredSocketRow>
      <OutputRow node={data} emit={emit} socketKey="tiles" />
    </NodeShell>
  );
}

const HISTORY_TABLES = ["realms", "settlements", "rulers", "religions", "events", "finds", "quests", "census"] as const;
const HISTORY_WHOLE = new Set(["world", "starts", "events", "places", "notes", "seed", "years", "realms", "conflict"]);

export function WorldHistoryComponent({ data, emit }: NodeProps<WorldHistoryNode>) {
  const tables = previewed(() => ({ realms: data.cachedRealms, settlements: data.cachedSettlements, rulers: data.cachedRulers, religions: data.cachedReligions, events: data.cachedEvents, finds: data.cachedFinds, quests: data.cachedQuests, census: data.cachedCensus, tiles: data.cachedTiles }));
  const err = isSolError(data.cachedResult) ? data.cachedResult : null;
  const [standing, ever, towns, wars] = data.cachedCounts ?? [];
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} fullWiredKeys={HISTORY_WHOLE} />
      <div className="solenoid-node__section-divider" />
      {err ? <ValueDisplay value={err} /> : (
        <>
          <Tally label="Realms at the end" count={standing ?? null} title="Realms still standing in the last year" />
          <Tally label="Realms in all" count={ever ?? null} title="Every realm there has been" />
          <Tally label="Settlements at the end" count={towns ?? null} title="Settlements still standing in the last year" />
          <Tally label="Wars" count={wars ?? null} title="Wars fought" />
          <Refused read={data.cachedRead} lines={data.cachedRefused} />
        </>
      )}
      <MeasuredSocketRow side="output" socketKey="world" nodeId={data.id} emit={emit} payload={data.outputs.world!.socket}>
        <span className="solenoid-node__io-label">{data.outputs.world!.label}</span>
      </MeasuredSocketRow>
      {HISTORY_TABLES.map((k) => <OutputRow key={k} node={data} emit={emit} socketKey={k} value={tables[k]} />)}
      <OutputRow node={data} emit={emit} socketKey="tiles" value={tables.tiles} />
    </NodeShell>
  );
}

const MAP_TABLES = ["tiles", "realms", "settlements", "notes"];
const MAP_WHOLE = new Set(["world", "route"]);

export function WorldMapComponent({ data, emit }: NodeProps<WorldMapNode>) {
  const collapsed = useCollapsed(data.id);
  const [layer, setLayer] = usePick<"layer", HexMapLayer>(data, "layer");
  const [notesOf, setNotesOf] = usePick<"notesOf", NotesOf>(data, "notesOf");
  const w = (data.width ?? 340) - 22;
  const lived = isChartValue(data.cachedChart) && data.cachedChart.payload?.kind === "hexmap" && data.cachedChart.payload.years > 0;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {!collapsed && isChartValue(data.cachedChart) && <CardOpenButton label="Open World" onOpen={() => worldSurfaceStore.open(data.id)} />}
      {!collapsed && <ArgSelect value={layer} onChange={setLayer} options={MAP_LAYER_OPTIONS} />}
      <InlineInputs node={data} emit={emit} fullWiredKeys={MAP_WHOLE} />
      {collapsed ? null : (
        <MeasuredSocketRow side="output" socketKey="chart" nodeId={data.id} emit={emit} payload={data.outputs.chart!.socket} hero>
          <MapFigure chart={data.cachedChart} width={w} height={landHeight(data.cachedChart, w, lived ? 84 : 24)} onAction={(a) => applyWorldAction(data.id, a)} />
        </MeasuredSocketRow>
      )}
      <InlineOutputRows node={data} emit={emit} rows={[{ key: "year", label: "Year", value: data.cachedYear }]} />
      {MAP_TABLES.map((k) => <OutputRow key={k} node={data} emit={emit} socketKey={k} />)}
      {!collapsed && (
        <CardSection label={data.kept.length ? `Notes, ${data.kept.length} kept` : "Notes"} collapsible defaultOpen={data.notesOf === "all"}>
          <SegToggle value={notesOf} onChange={setNotesOf} options={NOTES_OF_OPTIONS} />
        </CardSection>
      )}
    </NodeShell>
  );
}

const PLACE_WHOLE = new Set(["world", "across", "cols", "floor", "year"]);
const PLACE_KEYS: Record<PlaceScale, string[]> = {
  country: ["world", "place"], province: ["world", "place", "across", "cols"], town: ["world", "place"], property: ["world", "place", "floor", "year"],
};
const PLACE_REST = ["across", "cols", "floor", "year"];

export function WorldPlaceComponent({ data, emit }: NodeProps<WorldPlaceNode>) {
  const { tiles, finds } = previewed(() => ({ tiles: data.cachedTiles, finds: data.cachedFinds }));
  const collapsed = useCollapsed(data.id);
  const [scale, setScale] = usePick<"scale", PlaceScale>(data, "scale");
  // A row another scale reads stays while something is connected to it, so no cable ends in the air.
  const connected = useConnectedInputs(data.id);
  const keys = [...PLACE_KEYS[scale], ...PLACE_REST.filter((k) => connected.has(k) && !PLACE_KEYS[scale].includes(k))];
  const w = (data.width ?? 340) - 22;
  const lived = isChartValue(data.cachedChart) && data.cachedChart.payload?.kind === "hexmap" && data.cachedChart.payload.years > 0;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {!collapsed && isChartValue(data.cachedChart) && <CardOpenButton label="Open World" onOpen={() => worldSurfaceStore.open(data.id)} />}
      {!collapsed && <ArgSelect value={scale} onChange={setScale} options={PLACE_SCALE_OPTIONS} />}
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : keys} fullWiredKeys={PLACE_WHOLE} />
      {!collapsed && <MapFigure chart={isSolError(data.cachedResult) ? data.cachedResult : data.cachedChart} width={w} height={landHeight(data.cachedChart, w, lived ? 84 : 0)} />}
      <MeasuredSocketRow side="output" socketKey="world" nodeId={data.id} emit={emit} payload={data.outputs.world!.socket}>
        <span className="solenoid-node__io-label">{data.outputs.world!.label}</span>
      </MeasuredSocketRow>
      <OutputRow node={data} emit={emit} socketKey="finds" value={finds} />
      <OutputRow node={data} emit={emit} socketKey="tiles" value={tiles} />
    </NodeShell>
  );
}

const JOURNEY_WHOLE = new Set(["world"]);

export function JourneyComponent({ data, emit }: NodeProps<JourneyNode>) {
  const collapsed = useCollapsed(data.id);
  const [sea, setSea] = usePick<"sea", SeaTravel>(data, "sea");
  const route = previewed(() => data.cachedResult);
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} fullWiredKeys={JOURNEY_WHOLE} />
      {!collapsed && <SegToggle value={sea} onChange={setSea} options={SEA_TRAVEL_OPTIONS} />}
      <OutputRow node={data} emit={emit} socketKey="route" value={route} />
      <InlineOutputRows node={data} emit={emit} rows={[
        { key: "distance", label: "Distance (km)", value: data.cachedDistance },
        { key: "days", label: "Days", value: data.cachedDays },
      ]} />
    </NodeShell>
  );
}
