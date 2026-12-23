// tree/specs/computation/distribution-pack.md: the Location Needs and Distribution Plan cards.
import { useSyncExternalStore } from "react";
import {
  KIT_COLUMNS, LOCATION_COLUMNS, NEED_COLUMNS, SHIPMENT_COLUMNS, STOCK_COLUMNS, type DistributionPlanNode, type LocationNeedsNode,
} from "../nodes/distributionPlan";
import { InlineInputs } from "./inlineInput";
import { InlineOutputRows, NodeShell, ValueDisplay, type NodeProps } from "./nodeKit";
import { CardSection, useRowsInUse } from "./CardSection";
import { FrameChip } from "./FrameChip";
import { MeasuredSocketRow } from "./NodeSocket";
import { collapseStore } from "../collapseStore";
import { nodeDisplayName } from "../catalogUtils";
import { previewed } from "../listPreview";
import { isFrameValue, type FrameValue } from "../frame";
import type { SolError } from "../errorValue";
import { LocationBars } from "./LocationBars";

type Emit = NodeProps<LocationNeedsNode>["emit"];

function TableOutput({ node, emit, socketKey, value }: { node: LocationNeedsNode | DistributionPlanNode; emit: Emit; socketKey: string; value: FrameValue | SolError | null }) {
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

const NEEDS_WHOLE = new Set(["locations", "kit", ...LOCATION_COLUMNS, ...KIT_COLUMNS]);

export function LocationNeedsComponent({ data, emit }: NodeProps<LocationNeedsNode>) {
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const needs = previewed(() => data.cachedResult);
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} fullWiredKeys={NEEDS_WHOLE} />
      {!collapsed && <div className="solenoid-node__section-divider" />}
      <TableOutput node={data} emit={emit} socketKey="needs" value={needs} />
      <LeftOut label="Unmatched kit rows" count={data.cachedUnmatched}
        title="Kit rows whose &quot;Goes to&quot; isn't one of your locations or location types, so nobody gets them." />
    </NodeShell>
  );
}

const TABLES = ["needs", "stock", "shipments"];
const RULES = ["shipping", "cushion", "today"];
const PLAN_WHOLE = new Set([...TABLES, ...NEED_COLUMNS, ...STOCK_COLUMNS, ...SHIPMENT_COLUMNS, ...RULES]);

export function DistributionPlanComponent({ data, emit }: NodeProps<DistributionPlanNode>) {
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const needSet = useRowsInUse(data, NEED_COLUMNS);
  const stockSet = useRowsInUse(data, STOCK_COLUMNS);
  const shipSet = useRowsInUse(data, SHIPMENT_COLUMNS);
  const tables = previewed(() => ({ plan: data.cachedResult, locations: data.cachedLocations, orders: data.cachedOrders }));
  const columns = (label: string, open: boolean, keys: string[]) => (
    <CardSection label={label} collapsible defaultOpen={open} sockets={{ node: data, emit, keys }}>
      <InlineInputs node={data} emit={emit} keys={keys} fullWiredKeys={PLAN_WHOLE} />
    </CardSection>
  );
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : TABLES} fullWiredKeys={PLAN_WHOLE} />
      {!collapsed && <>
        {columns("Location needs columns", needSet, NEED_COLUMNS)}
        {columns("Warehouse stock columns", stockSet, STOCK_COLUMNS)}
        {columns("Shipments columns", shipSet, SHIPMENT_COLUMNS)}
        <CardSection label="Timing">
          <InlineInputs node={data} emit={emit} keys={RULES} fullWiredKeys={PLAN_WHOLE} />
        </CardSection>
      </>}
      <LocationBars names={data.plotNames} dates={data.plotDates} counts={data.plotCounts} />
      {(["plan", "locations", "orders"] as const).map((k) => <TableOutput key={k} node={data} emit={emit} socketKey={k} value={tables[k]} />)}
      <InlineOutputRows node={data} emit={emit} rows={[
        { key: "complete", label: "Complete locations", value: data.cachedComplete },
        { key: "atRisk", label: "At-risk locations", value: data.cachedAtRisk },
        { key: "late", label: "Late locations", value: data.cachedLate },
      ]} />
      <LeftOut label="Unmatched shipments" count={data.cachedUnmatched}
        title={"Shipments of something that location doesn't need, or to a location that isn't in \"Location Needs\". They aren't counted, so check the spelling."} />
      <LeftOut label="Items not in stock table" count={data.cachedUnstocked}
        title={"Items a location needs that aren't in \"Warehouse Stock\". They count as none in stock, so check the spelling."} />
    </NodeShell>
  );
}
