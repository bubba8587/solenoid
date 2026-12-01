// [[B11]] maximalMerge, [[B19]] spreadsheetHabits
import { useSyncExternalStore } from "react";
import type { DashboardNode as DashboardNodeType } from "../nodeClasses";
import { NodeShell, type NodeProps } from "./nodeKit";
import { CollapsedInputPill } from "./CollapsedInputPill";
import { CardOpenButton } from "./CardOpenButton";
import { DocumentChip } from "./DocumentChip";
import { ReportRefRow } from "./ReportNode";
import { collapseStore } from "../collapseStore";
import { cableValueStore } from "../cableValueStore";
import { dashboardStore } from "../dashboardStore";
import { getOwningView } from "../activeGraph";
import { processGraph } from "../process";
import { scheduleAutosave } from "../persistence";
import { appendBox, type BoardLayout } from "../dashboardLayout";
import "./ReportNode.css";

/** A new box's name: Box 1, Box 2…, the first no box holds, ignoring case. */
export function freshBoxName(node: DashboardNodeType): string {
  const taken = new Set(node.refKeys().map((k) => k.toLowerCase()));
  let i = 1;
  while (taken.has(`box ${i}`)) i++;
  return `Box ${i}`;
}

/** Every layout change, from the card or the board, lands through here: one undo step each. */
export async function commitDashboardLayout(node: DashboardNodeType, next: BoardLayout, renames?: ReadonlyMap<string, string>): Promise<void> {
  await node.setBoard(next, renames);
  node.edited();
  scheduleAutosave();
  await getOwningView(node.id)?.rerenderNode(node.id);
  await processGraph(node.id);
}

export function DashboardComponent({ data, emit }: NodeProps<DashboardNodeType>) {
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  useSyncExternalStore(cableValueStore.subscribe, cableValueStore.version);
  const refKeys = data.refKeys();

  return (
    <NodeShell node={data} emit={emit}>
      {collapsed ? (
        <>
          <CollapsedInputPill node={data} emit={emit} keys={refKeys} />
          {/* As a collapsed Report ends on its Document chip, this one opens the board. */}
          <div className="solenoid-node__display-value solenoid-node__display-value--chip">
            <DocumentChip size="sm" label="Dashboard" onOpen={() => dashboardStore.open(data.id)} />
          </div>
        </>
      ) : (
        <>
          <CardOpenButton label="Open Dashboard" onOpen={() => dashboardStore.open(data.id)} />
          <button type="button" className="solenoid-node__add-input" onClick={(e) => { e.stopPropagation(); void commitDashboardLayout(data, appendBox(data.board, freshBoxName(data))); }}>Add Box</button>
          {refKeys.length > 0 && <div className="solenoid-node__section-divider" />}
          {refKeys.map((key) => (
            <ReportRefRow key={key} data={data} emit={emit} refKey={key} label={key} value={data.refValue(key)} />
          ))}
        </>
      )}
    </NodeShell>
  );
}
