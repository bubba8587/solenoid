// [[B19]] spreadsheetHabits; tree/specs/computation/inventory-pack.md § The card
import { useSyncExternalStore } from "react";
import type { InventorySimulatorNode as Node } from "../nodes/inventory";
import { InlineInputs, useConnectedInputs } from "./inlineInput";
import { InlineOutputRows, NodeShell, ValueDisplay, type NodeProps } from "./nodeKit";
import { CardSection, useRowsInUse } from "./CardSection";
import { CardOpenButton } from "./CardOpenButton";
import { FrameChip } from "./FrameChip";
import { MeasuredSocketRow } from "./NodeSocket";
import { collapseStore } from "../collapseStore";
import { nodeDisplayName } from "../catalogUtils";
import { previewed } from "../listPreview";
import { isFrameValue } from "../frame";
import { readChipPopupStyle } from "./chipStyle";
import { inventoryRules } from "../inventoryRulesStore";
import { inventoryRuleSteps, maxGiven, pointGiven } from "./InventoryRulesPopup";
import { StockStrip } from "./StockStrip";

const COSTS = ["order_cost", "holding", "shortage"];
const STOCK = ["max", "review", "start"];
const WHOLE = new Set(["demand", "lead", "amount", "point", "target", ...COSTS, ...STOCK]);
const OUTPUTS = ["reorder", "filled", "cycles", "average", "cost"] as const;

export function InventorySimulatorComponent({ data, emit }: NodeProps<Node>) {
  useSyncExternalStore(inventoryRules.subscribe, inventoryRules.version);
  const connected = useConnectedInputs(data.id);
  const costsUsed = useRowsInUse(data, COSTS);
  const stockUsed = useRowsInUse(data, STOCK);
  // A given reorder point leaves the target with nothing to find; it stays, under a caption saying so (DESIGN.md § Card sections).
  const given = pointGiven(data, connected);
  const refill = data.mode === "upto";
  const row = (key: string, idle?: string) => (
    <div style={idle ? { opacity: 0.45 } : undefined} title={idle}><InlineInputs node={data} emit={emit} keys={[key]} fullWiredKeys={WHOLE} /></div>
  );
  // Collapsed, one InlineInputs carries every input, so the card draws one pill.
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const days = previewed(() => data.cachedResult);
  const shown = {
    reorder: data.cachedPoint, filled: data.cachedFilled, cycles: data.cachedCycles, average: data.cachedAverage, cost: data.cachedCost,
  };
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} keys={collapsed ? undefined : ["demand", "lead"]} fullWiredKeys={WHOLE} />
      {!collapsed && <>
      {row("amount", maxGiven(data, connected) ? "Not used while “Max stock” is set" : undefined)}
      <InlineInputs node={data} emit={emit} keys={["point", ...(given ? [] : ["target"])]} fullWiredKeys={WHOLE} />
      {given && (
        <CardSection label="Reorder point search only">
          <div style={{ opacity: 0.45 }}><InlineInputs node={data} emit={emit} keys={["target"]} fullWiredKeys={WHOLE} /></div>
        </CardSection>
      )}
      <CardSection label="Costs" collapsible defaultOpen={costsUsed} sockets={{ node: data, emit, keys: COSTS }}>
        <InlineInputs node={data} emit={emit} keys={COSTS} fullWiredKeys={WHOLE} />
      </CardSection>
      <CardSection label="Stock" collapsible defaultOpen={stockUsed || refill} sockets={{ node: data, emit, keys: STOCK }}>
        {row("max", refill ? undefined : "Only used with “Refill to max stock”")}
        <InlineInputs node={data} emit={emit} keys={["review", "start"]} fullWiredKeys={WHOLE} />
      </CardSection>
      </>}
      <CardOpenButton label="Edit Rules" onOpen={(el) => inventoryRules.open({ node: data, title: `${nodeDisplayName(data)}: Rules`, accent: readChipPopupStyle(el).accent })} />
      <div className="solenoid-pipeline">
        <div className="solenoid-pipeline__list nowheel">
          {inventoryRuleSteps(data, given).map((st, i) => (
            <div key={st.name} className="solenoid-pipeline__step solenoid-edit-frame__edit" title={`${st.name}: ${st.value}`}>
              <span className="solenoid-pipeline__num">{i + 1}</span>
              <span className="solenoid-pipeline__name">{st.name}</span>
              <span className="solenoid-edit-frame__value">{st.value}</span>
            </div>
          ))}
        </div>
      </div>
      <StockStrip per={data.salesPer} stock={data.plotStock} short={data.plotShort} point={data.plotPoint} />
      <MeasuredSocketRow side="output" socketKey="days" nodeId={data.id} emit={emit} payload={data.outputs.days!.socket}>
        <span className="solenoid-node__io-label">{data.outputs.days!.label}</span>
        {isFrameValue(days) ? <FrameChip value={days} label={nodeDisplayName(data)} />
          : days ? <ValueDisplay value={days} /> : <span className="solenoid-node__io-wired">—</span>}
      </MeasuredSocketRow>
      <InlineOutputRows node={data} emit={emit}
        rows={OUTPUTS.map((key) => ({ key, label: data.outputs[key]?.label ?? "", value: shown[key] }))} />
    </NodeShell>
  );
}
