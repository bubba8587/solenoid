import { useSyncExternalStore } from "react";
import type { SankeyNode as SankeyNodeType } from "../nodeClasses";
import { NodeShell, type NodeProps } from "./nodeKit";
import { InlineInputs } from "./inlineInput";
import { ChartFigure } from "./chartView";
import { ExpandableFigure } from "./ChartExpandButton";
import { nodeDisplayName } from "../catalogUtils";
import { ChartChip } from "./ChartChip";
import { collapseStore } from "../collapseStore";
import type { ChartValue } from "../chartValue";

// Fills the wide card (240) minus body padding — same figure width as Chart.
const H = 170;

export function SankeyComponent({ data, emit }: NodeProps<SankeyNodeType>) {
  // The figure fills the card, whatever width tier it wears.
  const W = (data.width ?? 300) - 22;
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const p = data.cachedPayload;
  const has = !!p && p.values.some((v) => v > 0) && p.sources.length > 0;
  const chartValue: ChartValue = {
    __chart: true, op: "sankey", values: p?.values ?? [], payload: p ?? undefined,
    options: data.chartOptions, title: data.label || "Sankey",
  };
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} />
      <div className="solenoid-node__section-divider" />
      <div style={{ height: H, marginTop: 4, position: "relative" }}>
        {has && !collapsed
          ? <ExpandableFigure title={data.chartOptions.title || nodeDisplayName(data)} value={chartValue} op="line" axes series={[]}><ChartFigure value={chartValue} width={W} height={H} /></ExpandableFigure>
          : !has && <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>}
      </div>
      {has && !collapsed && data.droppedLoops > 0 && (
        <div className="solenoid-node__text-empty">
          {data.droppedLoops} looped {data.droppedLoops === 1 ? "flow" : "flows"} dropped
        </div>
      )}
      <div className="solenoid-node__collapsed-only solenoid-node__display-value solenoid-node__display-value--chip"><ChartChip value={chartValue} /></div>
    </NodeShell>
  );
}
