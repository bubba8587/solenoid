// [[B16]] oneFormulaSurface, [[C26]] opArgDistinct, [[C24]] arraySemantics
import { useEffect, useState, type ReactNode } from "react";
import { NodeShell, OpSelect, useNodeField, type NodeProps, type ShellNode } from "./nodeKit";
import { InlineInputs, type InlineNode } from "./inlineInput";
import { ExtensibleInputs, type ExtensibleNode } from "./ExtensibleInputs";
import { ResultDisplay } from "./ResultDisplay";
import { nodeOutputElemFamily } from "./valueDisplayFormat";
import { TableDisplay } from "./TableDisplay";
import { RecalcButton } from "./RecalcButton";
import { SegToggle } from "./SegToggle";
import { processGraph } from "../process";
import { previewed } from "../listPreview";
import { nodeDisplayName } from "../catalogUtils";

// Factories for the input-rows-then-one-result-box shape; a node needing more writes against NodeShell directly.
type Displayable = unknown;

/** `recalc` adds a volatile-node Recalculate button with the given tooltip. */
type StandardOpts = { recalc?: string; icon?: ReactNode; operands?: readonly string[]; stock?: string };

export function makeNodeComponent<N extends ShellNode & InlineNode>(
  value: (node: N) => Displayable,
  opts: StandardOpts = {},
): (props: NodeProps<N>) => ReactNode {
  return function StandardNode({ data, emit }: NodeProps<N>) {
    const face = opts.icon == null ? undefined : { icon: opts.icon, value: value(data), operands: opts.operands, stock: opts.stock };
    return (
      <NodeShell node={data} emit={emit} iconCollapse={face}>
        <InlineInputs node={data} emit={emit} />
        {opts.recalc != null && <RecalcButton title={opts.recalc} />}
        <ResultDisplay value={previewed(() => value(data))} label={nodeDisplayName(data)} />
      </NodeShell>
    );
  };
}

export function makeOpNodeComponent<Op extends string, N extends ShellNode & InlineNode & { op: Op }>(
  meta: Record<Op, { label: string }>,
  value: (node: N) => Displayable,
  opts: { icon?: (op: Op) => ReactNode; operands?: readonly string[] } = {},
): (props: NodeProps<N>) => ReactNode {
  const options = (Object.keys(meta) as Op[]).map((op) => ({ value: op, label: meta[op].label }));
  return function StandardOpNode({ data, emit }: NodeProps<N>) {
    const [op, setOp] = useNodeField(data, "op");
    const face = opts.icon && { icon: opts.icon(op), value: value(data), operands: opts.operands };
    return (
      <NodeShell node={data} emit={emit} iconCollapse={face}>
        <InlineInputs node={data} emit={emit} />
        <OpSelect value={op} onChange={setOp} options={options} />
        <ResultDisplay value={previewed(() => value(data))} label={nodeDisplayName(data)} />
      </NodeShell>
    );
  };
}

export function makeExtensibleNodeComponent<N extends ShellNode & ExtensibleNode>(
  value: (node: N) => Displayable,
): (props: NodeProps<N>) => ReactNode {
  return function StandardExtensibleNode({ data, emit }: NodeProps<N>) {
    return (
      <NodeShell node={data} emit={emit}>
        <ExtensibleInputs node={data} emit={emit} />
        <ResultDisplay value={previewed(() => value(data))} label={nodeDisplayName(data)} />
      </NodeShell>
    );
  };
}

type ToggleOptions<V extends string> = ReadonlyArray<{ value: V; label: string; title?: string }>;

/** `write` is the node's own setter when a mode relabels a socket; `table` renders the result as a grid instead of the value box. */
export function makeToggleNodeComponent<N extends ShellNode & InlineNode, V extends string>(
  toggle: { read: (node: N) => V; write: (node: N, next: V) => void; options: ToggleOptions<V> },
  value: (node: N) => Displayable,
  opts: { table?: boolean } = {},
): (props: NodeProps<N>) => ReactNode {
  return function StandardToggleNode({ data, emit }: NodeProps<N>) {
    const live = toggle.read(data);
    const [cur, setCur] = useState(live);
    useEffect(() => { setCur(live); }, [live]);
    return (
      <NodeShell node={data} emit={emit}>
        <SegToggle
          value={cur}
          options={toggle.options}
          onChange={(next) => { setCur(next); toggle.write(data, next); void processGraph(data.id); }}
        />
        <InlineInputs node={data} emit={emit} />
        {opts.table
          ? <TableDisplay table={value(data) as Parameters<typeof TableDisplay>[0]["table"]} label={nodeDisplayName(data)} elem={nodeOutputElemFamily(data.id)} />
          : <ResultDisplay value={previewed(() => value(data))} label={nodeDisplayName(data)} />}
      </NodeShell>
    );
  };
}
