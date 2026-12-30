// tree/specs/computation/distribution-pack.md: the Distribution Plan and Plan Changes cards.
import { useEffect, useState, useSyncExternalStore } from "react";
import { STOCK_COUNT_OPTIONS, type DistributionPlanNode, type PlanChangesNode, type StockCount } from "../nodes/distributionPlan";
import { SegToggle } from "./SegToggle";
import { processEdited } from "../process";
import { InlineInputs, useConnectedInputs } from "./inlineInput";
import { InlineOutputRows, NodeShell, ValueDisplay, type NodeProps } from "./nodeKit";
import { CardSection } from "./CardSection";
import { FrameChip } from "./FrameChip";
import { MeasuredSocketRow } from "./NodeSocket";
import { MoreList } from "./MoreButton";
import { collapseStore } from "../collapseStore";
import { nodeDisplayName } from "../catalogUtils";
import { previewed } from "../listPreview";
import { isFrameValue, type FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import { LocationBars } from "./LocationBars";
import { appThemeStore } from "../appTheme";
import { stripStyle } from "./probabilityPlot";
import { SupplyBox } from "./SupplyBox";
import { SUPPLY_STATUSES } from "./supplyStatus";

type Emit = NodeProps<DistributionPlanNode>["emit"];

function TableOutput({ node, emit, socketKey, value }: { node: DistributionPlanNode | PlanChangesNode; emit: Emit; socketKey: string; value: FrameValue | SolError | null }) {
  const out = node.outputs[socketKey]!;
  return (
    <MeasuredSocketRow side="output" socketKey={socketKey} nodeId={node.id} emit={emit} payload={out.socket}>
      <span className="solenoid-node__io-label">{out.label}</span>
      {isFrameValue(value) ? <FrameChip value={value} label={`${nodeDisplayName(node)}: ${out.label}`} />
        : value ? <ValueDisplay value={value} /> : <span className="solenoid-node__io-wired">—</span>}
    </MeasuredSocketRow>
  );
}

/** A count of rows the card left out, drawn only when there are any. */
function LeftOut({ label, count, title }: { label: string; count: number | null; title: string }) {
  if (!count) return null;
  return (
    <div className="solenoid-node__io-row" title={title}>
      <span className="solenoid-node__io-label">{label}</span>
      <span className="solenoid-node__io-wired">{count}</span>
    </div>
  );
}

const TABLES = ["needs", "stock", "purchases", "shipments", "shipTimes"];
const RULES = ["shipping", "cushion", "window", "today"];
const PLAN_WHOLE = new Set([...TABLES, ...RULES]);

export function DistributionPlanComponent({ data, emit }: NodeProps<DistributionPlanNode>) {
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const tables = previewed(() => ({ plan: data.cachedResult, locations: data.cachedLocations, sends: data.cachedSends, orders: data.cachedOrders }));
  const wired = useConnectedInputs(data.id);
  const [counted, setCounted] = useState(data.counted);
  useEffect(() => setCounted(data.counted), [data.counted]);
  async function count(next: StockCount) {
    data.counted = next;
    setCounted(next);
    await processEdited(data.id);
  }
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : TABLES} fullWiredKeys={PLAN_WHOLE} />
      {!collapsed && <>
        {wired.has("stock") && wired.has("shipments") && <SegToggle value={counted} options={STOCK_COUNT_OPTIONS} onChange={(v) => void count(v)} />}
        <CardSection label="Timing">
          <InlineInputs node={data} emit={emit} keys={RULES} fullWiredKeys={PLAN_WHOLE} />
        </CardSection>
      </>}
      <LocationBars names={data.plotNames} dates={data.plotDates} counts={data.plotCounts} />
      {(["plan", "locations", "sends", "orders"] as const).map((k) => <TableOutput key={k} node={data} emit={emit} socketKey={k} value={tables[k]} />)}
      <InlineOutputRows node={data} emit={emit} rows={[
        { key: "complete", label: "Complete locations", value: data.cachedComplete },
        { key: "atRisk", label: "At-risk locations", value: data.cachedAtRisk },
        { key: "late", label: "Late locations", value: data.cachedLate },
      ]} />
      <LeftOut label="Locations without items" count={data.cachedEmpty}
        title={"Locations in \"Location Needs\" with no item amounts yet, so they aren't in the plan."} />
      <LeftOut label="Overdue supplier orders" count={data.cachedOverdue}
        title={"Orders past their arrival day. If one came in, delete its row and add it to \"Warehouse Stock\". If it's late, put in the new day."} />
      <LeftOut label="Supplier orders without a day" count={data.cachedUndated}
        title={"Orders with no arrival day. The plan can't tell if they'll make it, so it counts them as here today."} />
      <LeftOut label="Items with more sent than in stock" count={data.cachedOversent}
        title={"More went out than \"Warehouse Stock\" says you had. If you got more in, add it to the count."} />
      <LeftOut label="Unmatched supplier orders" count={data.cachedUnasked}
        title={"Orders for an item that isn't in \"Location Needs\" or \"Warehouse Stock\". They aren't counted, so check the spelling."} />
      <LeftOut label="Unmatched shipping times" count={data.cachedUntimed}
        title={"Rows in \"Shipping Times\" for a location that isn't in \"Location Needs\". They don't do anything, so check the spelling."} />
      <LeftOut label="Unmatched shipments" count={data.cachedUnmatched}
        title={"Shipments of something that location doesn't need, or to a location that isn't in \"Location Needs\". They aren't counted, so check the spelling."} />
      <LeftOut label="Items not in stock table" count={data.cachedUnstocked}
        title={"Items a location needs that aren't in \"Warehouse Stock\". They count as none in stock, so check the spelling."} />
    </NodeShell>
  );
}

const CHANGES_WHOLE = new Set(["before", "after"]);
/** The most changes the card lists; the table has them all. */
const LISTED = 8;

/** A location's status in one plan as a swatch, an empty outline where it isn't in that plan. */
function Swatch({ status, mode }: { status: number | null; mode: "dark" | "light" }) {
  return (
    <svg width={10} height={10} style={{ flex: "none", display: "block" }}>
      <title>{status === null ? "Not in this plan" : SUPPLY_STATUSES[status]}</title>
      {status === null
        ? <rect x={0.5} y={0.5} width={9} height={9} rx={2} fill="none" stroke="var(--border-strong)" />
        : <SupplyBox status={status} mode={mode} x={0} y={0} width={10} height={10} rx={2.5} />}
    </svg>
  );
}

export function PlanChangesComponent({ data, emit }: NodeProps<PlanChangesNode>) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const mode = appThemeStore.getMode();
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const { table, summary, lines, old, now } = previewed(() => ({
    table: data.cachedResult, summary: data.cachedSummary, lines: data.cachedLines ?? [], old: data.cachedOld ?? [], now: data.cachedNew ?? [],
  }));
  const more = lines.length - LISTED;
  const change = (line: string, i: number) => (
    <div key={i} style={{ display: "flex", gap: 7 }}>
      <span style={{ display: "flex", gap: 3, alignItems: "center", height: "1.4em", flex: "none" }}>
        <Swatch status={old[i] ?? null} mode={mode} />
        <span style={{ color: "var(--text-dim)" }}>→</span>
        <Swatch status={now[i] ?? null} mode={mode} />
      </span>
      <span>{line}</span>
    </div>
  );
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} fullWiredKeys={CHANGES_WHOLE} />
      {!collapsed && typeof summary === "string" && (
        <div style={{ ...stripStyle, height: "auto", width: "auto", padding: "6px 8px", display: "flex", flexDirection: "column", gap: 6, fontSize: 11, lineHeight: 1.4 }}>
          {lines.length === 0 && <div style={{ color: "var(--text-muted)" }}>No changes</div>}
          {lines.slice(0, LISTED).map(change)}
          {more > 0 && <div><MoreList n={more} fs={1.1} title="Show every change">{lines.map(change)}</MoreList></div>}
        </div>
      )}
      <TableOutput node={data} emit={emit} socketKey="changes" value={table} />
      <MeasuredSocketRow side="output" socketKey="summary" nodeId={data.id} emit={emit} payload={data.outputs.summary!.socket}>
        <span className="solenoid-node__io-label">Summary</span>
        {summary !== null && typeof summary !== "string" ? <ValueDisplay value={summary} /> : <span className="solenoid-node__io-wired">{summary === null ? "—" : "Text"}</span>}
      </MeasuredSocketRow>
    </NodeShell>
  );
}
