// [[B11]] maximalMerge
import type { FooterStat } from "./tableFooterStats";
import type { GetColumnNode, AddColumnNode, SplitFrameNode } from "../nodeClasses";
import type { GetColumnReadAs, AddColumnAddAs, SplitColType } from "../nodeClasses";
import { processEdited } from "../process";
import { getOwningView, getOwningEditor } from "../activeGraph";
import { retypeOutputCables, retypeInputCables } from "../fcReconcile";

/** The socket is swapped in place: remove and add churns the socket set and leaves duplicate DOM ("Found more than one"). */
export async function applyGetColumnReadAs(node: GetColumnNode, readAs: GetColumnReadAs): Promise<void> {
  if (node.readAs === readAs) return;
  node.setReadAs(readAs);
  const editor = getOwningEditor(node.id);
  const view = getOwningView(node.id);
  if (editor && view) await retypeOutputCables(editor, view, node.id, "values");
  if (view) await view.rerenderNode(node.id);
  await processEdited(node.id, [], { topology: true });
}

/** Get Column's Summary statistic: its socket retyped (a date or a number) and the cables and Format Controllers on it
 *  with it, as a Read as change does. */
export async function applyGetColumnStat(node: GetColumnNode, stat: FooterStat | ""): Promise<void> {
  if (node.stat === stat) return;
  node.setStat(stat);
  const editor = getOwningEditor(node.id);
  const view = getOwningView(node.id);
  if (editor && view) await retypeOutputCables(editor, view, node.id, "summary");
  if (view) await view.rerenderNode(node.id);
  await processEdited(node.id, [], { topology: true });
}

export async function applyAddColumnAddAs(node: AddColumnNode, addAs: AddColumnAddAs): Promise<void> {
  if (node.addAs === addAs) return;
  node.setAddAs(addAs);
  const editor = getOwningEditor(node.id);
  const view = getOwningView(node.id);
  if (editor) await retypeInputCables(editor, view, node.id, "values");
  if (view) await view.rerenderNode(node.id);
  await processEdited(node.id, [], { topology: true });
}

export async function applySplitColType(node: SplitFrameNode, colType: SplitColType): Promise<void> {
  if (node.colType === colType) return;
  node.setColType(colType);
  const editor = getOwningEditor(node.id);
  const view = getOwningView(node.id);
  if (editor && view) await retypeOutputCables(editor, view, node.id, "matrix");
  if (view) await view.rerenderNode(node.id);
  await processEdited(node.id, [], { topology: true });
}
