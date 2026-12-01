import type { KpiNode as KpiNodeType } from "../nodeClasses";
import { InlineInputs } from "./inlineInput";
import { NodeShell, type NodeProps } from "./nodeKit";
import { ChartFigure } from "./chartView";
import type { ChartValue } from "../chartValue";
import { formatScalar } from "./format";
import { useRefAnnotation } from "./inlineRefDisplay";
import { formatNumberWithAnnotation } from "../formatAnnotationStore";
import { kpiAnnotation } from "./chartCards";
import { ErrorChip } from "./ErrorChip";

export function KpiComponent({ data, emit }: NodeProps<KpiNodeType>) {
  const payload = data.cachedPayload;
  const format = kpiAnnotation(useRefAnnotation(data.id, "value"), payload?.valueUnit);
  const cv: ChartValue = {
    __chart: true, op: "kpi", values: null, payload: payload ?? undefined,
    options: data.chartOptions, title: data.chartOptions.title || data.label || "KPI",
  };
  return (
    <NodeShell node={data} emit={emit} squareCollapse>
      <InlineInputs node={data} emit={emit} />
      {data.cachedError
        ? <ErrorChip err={data.cachedError} />
        : payload
        ? <ChartFigure value={cv} width={data.width - 22} height={120} valueFormat={format} />
        : <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>}
      <div className="solenoid-node__collapsed-only solenoid-node__mini-value">
        {payload?.value != null ? `${format ? formatNumberWithAnnotation(payload.value, format) : formatScalar(payload.value)}${payload.unit ? ` ${payload.unit}` : ""}` : "—"}
      </div>
    </NodeShell>
  );
}
