// [[C100]] chartIsAValue
import { useState, type ReactNode } from "react";
import type { ChartValue } from "../chartValue";
import { chartPopup } from "../chartPopupStore";
import { useHostNodeId } from "./nodeContext";
import type { ChartShape } from "./chartView";
import type { ChartOptions } from "../nodes/chartOptions";
import "./ExpressionNode.css";
import { stopDragStart } from "../coarse";
import { LeftOutSlot, moreText } from "./figureRoom";
import { ExpandIcon } from "./MoreButton";

type ExpandProps = {
  title: string;
  /** What the figure left out for room: the button says how many, and is the one way to all of them. */
  more?: number;
  value?: ChartValue;
  op: ChartShape;
  axes: boolean;
  series: { i: number; v: number }[];
  opts?: ChartOptions;
  signColors?: { pos: string; neg: string };
  labels?: (string | number)[];
};

/** A figure and its Expand button, which wears the count of what the figure left out. */
export function ExpandableFigure({ children, ...button }: ExpandProps & { children: ReactNode }) {
  const [more, setMore] = useState(0);
  return (
    <>
      <LeftOutSlot.Provider value={setMore}>{children}</LeftOutSlot.Provider>
      <ChartExpandButton {...button} more={more} />
    </>
  );
}

export function ChartExpandButton({ title, op, axes, series, opts, signColors, labels, value, more = 0 }: ExpandProps) {
  const hostId = useHostNodeId();
  return (
    <button
      type="button"
      className={`solenoid-expr__expand${more > 0 ? " solenoid-expr__expand--more" : ""}`}
      title="Expand"
      onPointerDown={stopDragStart}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const accent = (e.currentTarget.closest(".solenoid-node") as HTMLElement | null)
          ?.style.getPropertyValue("--node-accent")?.trim() || undefined;
        if (value) chartPopup.open({ title, value, accent, pinNodeId: hostId ?? undefined });
        else chartPopup.open({ title, op, axes, series, opts, signColors, labels, accent, pinNodeId: hostId ?? undefined });
      }}
    >
      <ExpandIcon>{more > 0 ? moreText(more) : undefined}</ExpandIcon>
    </button>
  );
}
