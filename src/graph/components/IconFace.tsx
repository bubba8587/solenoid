// [[B11]] maximalMerge, [[C28]] literalsIffEditable. Mechanics: tree/specs/floors/components.md § Card chrome (Icon collapse).
import { useSyncExternalStore, type ReactNode } from "react";
import { getOwningEditor } from "../activeGraph";
import { connectionVersionStore } from "../graphSignals";
import { nodeDisplayName, nodeName } from "../catalogUtils";
import { emptyFieldShown } from "../emptySlots";
import { drawnFieldOf, keyedKindOf } from "../literalFields";
import { rolesOf } from "../nodes/shared";
import { isSolError } from "../errorValue";
import { formatScalar } from "./format";
import { CollapsedInputPill } from "./CollapsedInputPill";
import { NodeSocket } from "./NodeSocket";
import { useConnectedInputs, type InlineNode } from "./inlineInput";
import { ValueDisplay, type Emit, type ShellNode } from "./nodeKit";
import type { DisplayValue } from "./valueDisplayFormat";
import "./IconFace.css";

/** What a card hands `NodeShell` to collapse into an icon box. */
export interface IconCollapse {
  icon: ReactNode;
  /** The card's answer, shown while no cable reads it, and always when it is an error. */
  value: unknown;
  /** Inputs whose typed value stands beside the icon, in reading order: one goes after it, two go either side. */
  operands?: readonly string[];
  /** The setting that says what the card does (a sort's column), captioned until the card is renamed. */
  note?: string;
  /** The label the card is born with, where that differs from its catalog name; it is no rename. */
  stock?: string;
}

const ROW_CENTER = 20;
const PAIR_OFFSET = 8;
const DOT_RADIUS = 6;
const pairTop = (i: number) => ROW_CENTER - DOT_RADIUS + (i === 0 ? -PAIR_OFFSET : PAIR_OFFSET);

/** An unwired input as its field reads: the typed value, else what the empty field stands for. */
function typedOperand(node: ShellNode & InlineNode, key: string): string {
  const field = drawnFieldOf(node, key);
  if (field === "logical") return node.literals?.[key] ? "TRUE" : "FALSE";
  const n = field === "number" ? node.literals?.[key] : undefined;
  if (n !== undefined) return formatScalar(n);
  const s = node.stringLiterals?.[key];
  if (s) return field === "text" || (field === "keyed" && keyedKindOf(node, key) === "string") ? `"${s}"` : s;
  const roles = rolesOf(node as unknown as Parameters<typeof rolesOf>[0]);
  return emptyFieldShown(node.constructor.name, key, roles?.[key], (node as { op?: string }).op)?.shown ?? "";
}

/** The icon box's sockets, drawn outside the body: two on an edge are two dots in the card's own order, since A − B is not
 *  B − A; three or more inputs share the pill. */
export function IconSockets({ node, emit }: { node: ShellNode; emit: Emit }) {
  const inputs = Object.keys(node.inputs).filter((k) => node.inputs[k]);
  const outputs = Object.keys(node.outputs).filter((k) => node.outputs[k]);
  const dots = (side: "input" | "output", keys: string[]) => keys.map((key, i) => (
    <NodeSocket
      key={`${side}:${key}`}
      side={side}
      socketKey={key}
      nodeId={node.id}
      emit={emit}
      payload={(side === "input" ? node.inputs : node.outputs)[key]!.socket}
      top={keys.length === 2 ? pairTop(i) : undefined}
    />
  ));
  return (
    <>
      {dots("output", outputs)}
      {inputs.length > 2 ? <CollapsedInputPill node={node} emit={emit} keys={inputs} /> : dots("input", inputs)}
    </>
  );
}

export function IconFace({ node, face }: { node: ShellNode; face: IconCollapse }) {
  const connected = useConnectedInputs(node.id);
  const read = useSyncExternalStore(connectionVersionStore.subscribe, () =>
    !!getOwningEditor(node.id)?.getConnections().some((c) => c.source === node.id));
  const operands = (face.operands ?? []).map((k) => (connected.has(k) ? "" : typedOperand(node as ShellNode & InlineNode, k)));
  const [before, after] = operands.length > 1 ? operands : ["", operands[0] ?? ""];
  const label = (node.label ?? "").trim();
  const renamed = label !== "" && label !== nodeName(node) && label !== face.stock;
  const caption = renamed ? label : face.note;
  return (
    <div className="solenoid-node__collapsed-only sol-icon" title={[nodeDisplayName(node), face.note].filter(Boolean).join(": ")}>
      <div className="solenoid-node__figure sol-icon__row">
        {before && <span className="sol-icon__operand">{before}</span>}
        <span className="sol-icon__glyph">{face.icon}</span>
        {after && <span className="sol-icon__operand">{after}</span>}
      </div>
      {caption && <div className="sol-icon__caption">{caption}</div>}
      {(!read || isSolError(face.value)) && <ValueDisplay value={face.value as DisplayValue} copy={false} />}
    </div>
  );
}
