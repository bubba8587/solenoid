import type { KpiNode as KpiNodeType } from "../nodeClasses";
import { InlineInputs } from "./inlineInput";
import { NodeShell, type NodeProps } from "./nodeKit";
import { ChartFigure } from "./chartView";
import type { ChartValue } from "../chartValue";
import { formatScalar } from "./format";
import { useRefAnnotation } from "./inlineRefDisplay";
import { formatNumberWithAnnotation } from "../formatAnnotationStore";
import { kpiAnnotation, kpiTrend } from "./chartCards";
import { ErrorChip } from "./ErrorChip";
import { useSyncExternalStore } from "react";
import { collapseStore } from "../collapseStore";

export function KpiComponent({ data, emit }: NodeProps<KpiNodeType>) {
  const payload = data.cachedPayload;
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const trend = payload ? kpiTrend(payload) : { delta: null, dir: 0, arrow: "", color: "" };
  const format = kpiAnnotation(useRefAnnotation(data.id, "value"), payload?.valueUnit);
  const cv: ChartValue = {
    __chart: true, op: "kpi", values: null, payload: payload ?? undefined,
    options: data.chartOptions, title: data.chartOptions.title || data.label || "KPI",
  };
  return (
    <NodeShell node={data} emit={emit} squareCollapse>
      <InlineInputs node={data} emit={emit} />
      {/* Collapsed, the card is its one-line value below; the figure is the open card's. */}
      {!collapsed && (data.cachedError
        ? <ErrorChip err={data.cachedError} />
        : payload
        ? <ChartFigure value={cv} width={data.width - 22} height={120} valueFormat={format} />
        : <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>)}
      {/* Collapsed, the value in the color its change reads in, with the change's arrow: a glance at how it is doing. */}
      <div className="solenoid-node__collapsed-only solenoid-node__mini-value solenoid-node__mini-value--kpi"
        style={payload && trend.delta !== null ? { color: trend.color } : undefined}>
        {payload?.value != null ? `${format ? formatNumberWithAnnotation(payload.value, format) : formatScalar(payload.value)}${payload.unit ? ` ${payload.unit}` : ""}` : "—"}
        {payload?.value != null && trend.delta !== null && <span className="solenoid-node__mini-arrow">{trend.arrow}</span>}
      </div>
    </NodeShell>
  );
}
