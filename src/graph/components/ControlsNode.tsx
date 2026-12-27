// [[C100]] chartIsAValue, [[config-popups]]
import { useState, useSyncExternalStore } from "react";
import type { ControlsNode as ControlsNodeType } from "../nodes/control";
import { NodeShell, type NodeProps } from "./nodeKit";
import { nodeDisplayName } from "../catalogUtils";
import { useConnectedInputs } from "./inlineInput";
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
  const connected = useConnectedInputs(data.id);
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <CardOpenButton label="Edit Controls" onOpen={(el) => controlsEditor.open({ node: data, title: `${nodeDisplayName(data)}: Controls`, accent: readChipPopupStyle(el).accent })} />
      {isChartValue(chart) && chart.payload?.kind === "controls" && (
        <MeasuredSocketRow side="output" socketKey="controls" nodeId={data.id} emit={emit} payload={data.outputs.controls!.socket} hero>
          <ControlsView payload={chart.payload} onAction={async (a) => { await applyControlAction(data.id, a); bump((n) => n + 1); }} />
        </MeasuredSocketRow>
      )}
      {/* Each table goes in on the left and comes out filtered on the right of its own row. */}
      <ExtensibleInputs node={data} emit={emit} valueKeys={["data", ...tables]} fixedKeys={["data"]} minRows={0} addLabel="Add table" showLabels />
      {/* The Numbers table goes in on the left and comes out as set on the right. */}
      <MeasuredSocketRow side="input" socketKey="numbers" nodeId={data.id} emit={emit} payload={data.inputs.numbers!.socket} through={{ socketKey: "values", payload: data.outputs.values!.socket }}>
        <span className="solenoid-node__io-label" style={{ flex: 1, ...(connected.has("numbers") ? {} : { color: "var(--text-muted)" }) }}>Numbers</span>
      </MeasuredSocketRow>
      {/* Each choice is one row too: its options go in on the left, the picked value comes out on the right. */}
      {picks.map((c) => {
        const input = data.inputs[`options${c.id}`];
        const output = data.outputs[`pick${c.id}`];
        if (!input || !output) return null;
        return (
          <MeasuredSocketRow key={c.id} side="input" socketKey={`options${c.id}`} nodeId={data.id} emit={emit} payload={input.socket} through={{ socketKey: `pick${c.id}`, payload: output.socket }}>
            <span className="solenoid-node__io-label" style={{ flex: 1, ...(connected.has(`options${c.id}`) ? {} : { color: "var(--text-muted)" }) }}>{output.label}</span>
          </MeasuredSocketRow>
        );
      })}
      {data.controlList.map((c) => {
        const output = data.outputs[`number${c.id}`];
        return output && (
          <MeasuredSocketRow key={c.id} side="output" socketKey={`number${c.id}`} nodeId={data.id} emit={emit} payload={output.socket}>
            <span className="solenoid-node__io-label" style={{ flex: 1, textAlign: "right" }}>{output.label}</span>
          </MeasuredSocketRow>
        );
      })}
    </NodeShell>
  );
}
