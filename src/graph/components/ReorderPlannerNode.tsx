// tree/specs/computation/inventory-pack.md § Reorder Planner
import { useSyncExternalStore } from "react";
import { PRODUCT_COLUMNS, SALES_COLUMNS, type ReorderPlannerNode as Node } from "../nodes/inventory";
import { InlineInputs } from "./inlineInput";
import { InlineOutputRows, NodeShell, ValueDisplay, type NodeProps } from "./nodeKit";
import { CardSection, useRowsInUse } from "./CardSection";
import { FrameChip } from "./FrameChip";
import { MeasuredSocketRow } from "./NodeSocket";
import { collapseStore } from "../collapseStore";
import { nodeDisplayName } from "../catalogUtils";
import { previewed } from "../listPreview";
import { isFrameValue } from "../frame";
import { CoverageBars } from "./CoverageBars";

const TABLES = ["products", "sales"];
const RULES = ["target", "cover", "history", "today"];
const WHOLE = new Set([...TABLES, ...PRODUCT_COLUMNS, ...SALES_COLUMNS, ...RULES]);

export function ReorderPlannerComponent({ data, emit }: NodeProps<Node>) {
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const productsSet = useRowsInUse(data, PRODUCT_COLUMNS);
  const salesSet = useRowsInUse(data, SALES_COLUMNS);
  const orders = previewed(() => data.cachedResult);
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : TABLES} fullWiredKeys={WHOLE} />
      {!collapsed && <>
        <CardSection label="Product columns" collapsible defaultOpen={productsSet} sockets={{ node: data, emit, keys: PRODUCT_COLUMNS }}>
          <InlineInputs node={data} emit={emit} keys={PRODUCT_COLUMNS} fullWiredKeys={WHOLE} />
        </CardSection>
        <CardSection label="Sales columns" collapsible defaultOpen={salesSet} sockets={{ node: data, emit, keys: SALES_COLUMNS }}>
          <InlineInputs node={data} emit={emit} keys={SALES_COLUMNS} fullWiredKeys={WHOLE} />
        </CardSection>
        <CardSection label="Order rules">
          <InlineInputs node={data} emit={emit} keys={RULES} fullWiredKeys={WHOLE} />
        </CardSection>
      </>}
      <CoverageBars names={data.plotNames} left={data.plotLeft} lead={data.plotLead} status={data.plotStatus} />
      <MeasuredSocketRow side="output" socketKey="orders" nodeId={data.id} emit={emit} payload={data.outputs.orders!.socket}>
        <span className="solenoid-node__io-label">{data.outputs.orders!.label}</span>
        {isFrameValue(orders) ? <FrameChip value={orders} label={nodeDisplayName(data)} />
          : orders ? <ValueDisplay value={orders} /> : <span className="solenoid-node__io-wired">—</span>}
      </MeasuredSocketRow>
      <InlineOutputRows node={data} emit={emit} rows={[
        { key: "count", label: "Products to order", value: data.cachedCount },
        { key: "total", label: "Order total", value: data.cachedTotal },
      ]} />
      {!!data.cachedUnlisted && (
        <div className="solenoid-node__io-row" title="Products in your sales that aren't in your products table, so they aren't on the order list.">
          <span className="solenoid-node__io-label">Unlisted products sold</span>
          <span className="solenoid-node__io-wired">{data.cachedUnlisted}</span>
        </div>
      )}
    </NodeShell>
  );
}
