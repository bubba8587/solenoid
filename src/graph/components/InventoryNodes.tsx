import {
  ReorderPointNode as ReorderPointNodeType,
  OrderQuantityNode as OrderQuantityNodeType,
  OneTimeOrderNode as OneTimeOrderNodeType,
} from "../nodeClasses";
import { DEMAND_DISTRIBUTION_OPTIONS } from "../nodes/inventory";
import { ArgSelect, NodeShell, InlineOutputRows, useNodeField, type NodeProps } from "./nodeKit";
import { InlineInputs } from "./inlineInput";
import { makeNodeComponent } from "./standardNode";

export function ReorderPointComponent({ data, emit }: NodeProps<ReorderPointNodeType>) {
  const [distribution, setDistribution] = useNodeField(data, "demandDistribution");
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
      <div className="solenoid-node__section-caption">Demand distribution</div>
      <ArgSelect value={distribution} onChange={setDistribution} options={DEMAND_DISTRIBUTION_OPTIONS} />
      <InlineOutputRows
        node={data}
        emit={emit}
        rows={[
          { key: "reorder", label: "Reorder point", value: data.cachedReorder },
          { key: "safety",  label: "Safety stock",  value: data.cachedSafety },
        ]}
      />
    </NodeShell>
  );
}

export const OrderQuantityComponent = makeNodeComponent<OrderQuantityNodeType>((n) => n.cachedResult);
export const OneTimeOrderComponent = makeNodeComponent<OneTimeOrderNodeType>((n) => n.cachedResult);
