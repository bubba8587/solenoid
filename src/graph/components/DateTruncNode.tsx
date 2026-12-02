import { useState } from "react";
import { DATE_TRUNC_UNIT_META } from "../nodeClasses";
import type { DateTruncNode as DateTruncNodeType, DateTruncUnit } from "../nodeClasses";
import { processGraph } from "../process";
import { InlineInputs } from "./inlineInput";
import { NodeShell, ArgSelect, ValueDisplay, useNodeField, type NodeProps } from "./nodeKit";
import { SegToggle } from "./SegToggle";

const UNITS = (Object.keys(DATE_TRUNC_UNIT_META) as DateTruncUnit[]).map((u) => ({
  value: u, label: DATE_TRUNC_UNIT_META[u].label, title: DATE_TRUNC_UNIT_META[u].description,
}));
const DIRECTION = [
  { value: "floor" as const, label: "floor", title: "Start of the current period (lubridate floor_date)" },
  { value: "ceiling" as const, label: "ceiling", title: "Start of the next period; dates already on a boundary are unchanged (ceiling_date)" },
];

export function DateTruncComponent({ data, emit }: NodeProps<DateTruncNodeType>) {
  const [unit, setUnit] = useNodeField(data, "unit");
  const [dir, setDir] = useState<"floor" | "ceiling">(data.ceiling ? "ceiling" : "floor");
  return (
    <NodeShell node={data} emit={emit}>
      <SegToggle value={dir} options={DIRECTION}
        onChange={(d) => { setDir(d); data.ceiling = d === "ceiling"; void processGraph(data.id); }} />
      <ArgSelect value={unit} onChange={setUnit} options={UNITS} />
      <InlineInputs node={data} emit={emit} />
      <ValueDisplay value={data.cachedResult} />
    </NodeShell>
  );
}
