// [[C100]] chartIsAValue, [[config-popups]]
import { useState, useSyncExternalStore } from "react";
import type { ControlsNode as ControlsNodeType } from "../nodes/control";
import { NodeShell, type NodeProps } from "./nodeKit";
import { nodeDisplayName } from "../catalogUtils";
import { InlineInputs } from "./inlineInput";
import { ExtensibleInputs } from "./ExtensibleInputs";
import { MeasuredSocketRow } from "./NodeSocket";
import { CardOpenButton } from "./CardOpenButton";
import { readChipPopupStyle } from "./chipStyle";
import { controlsEditor } from "../controlsEditorStore";
import { ControlsView } from "./ControlsView";
import { applyControlAction } from "./controlsNav";
import { isChartValue } from "../chartValue";

export function ControlsComponent({ data, emit }: NodeProps<ControlsNodeType>) {
  const [, bump] = useState(0);
  // The popup edits the list; the card redraws on its store, as config-popups.md asks.
  useSyncExternalStore(controlsEditor.subscribe, controlsEditor.version);
  const chart = data.cachedChart;
  const picks = data.controlList.filter((c) => c.kind === "pick");
  const tables = data.tableKeys();
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <ExtensibleInputs node={data} emit={emit} leadingKeys={["data"]} valueKeys={tables} minRows={0} addLabel="Add table" showLabels />
      {picks.length > 0 && <InlineInputs node={data} emit={emit} keys={picks.map((c) => `options${c.id}`)} />}
      <CardOpenButton label="Edit Controls" onOpen={(el) => controlsEditor.open({ node: data, title: `${nodeDisplayName(data)}: Controls`, accent: readChipPopupStyle(el).accent })} />
      {isChartValue(chart) && chart.payload?.kind === "controls" && (
        <MeasuredSocketRow side="output" socketKey="controls" nodeId={data.id} emit={emit} payload={data.outputs.controls!.socket} hero>
          <ControlsView payload={chart.payload} onAction={(a) => { void applyControlAction(data.id, a).then(() => bump((n) => n + 1)); }} />
        </MeasuredSocketRow>
      )}
      <MeasuredSocketRow side="output" socketKey="data" nodeId={data.id} emit={emit} payload={data.outputs.data!.socket}>
        <span className="solenoid-node__io-label">Filtered</span>
      </MeasuredSocketRow>
      {tables.map((k) => (
        <MeasuredSocketRow key={k} side="output" socketKey={k} nodeId={data.id} emit={emit} payload={data.outputs[k]!.socket}>
          <span className="solenoid-node__io-label">{data.outputs[k]!.label}</span>
        </MeasuredSocketRow>
      ))}
      {picks.map((c) => (
        <MeasuredSocketRow key={c.id} side="output" socketKey={`pick${c.id}`} nodeId={data.id} emit={emit} payload={data.outputs[`pick${c.id}`]!.socket}>
          <span className="solenoid-node__io-label">{data.outputs[`pick${c.id}`]!.label}</span>
        </MeasuredSocketRow>
      ))}
    </NodeShell>
  );
}
