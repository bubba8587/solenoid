import {
  ReorderPointNode as ReorderPointNodeType,
  OrderQuantityNode as OrderQuantityNodeType,
  OneTimeOrderNode as OneTimeOrderNodeType,
} from "../nodeClasses";
import { NodeShell, InlineOutputRows, type NodeProps } from "./nodeKit";
import { InlineInputs } from "./inlineInput";
import { makeNodeComponent } from "./standardNode";

export function ReorderPointComponent({ data, emit }: NodeProps<ReorderPointNodeType>) {
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <InlineInputs node={data} emit={emit} />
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
