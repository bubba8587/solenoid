// [[B3]] sameNodeEverywhere: one row of a table opened whole, from a Dashboard, Report or page table.
import { createPortal } from "react-dom";
import type { FrameValue } from "../frame";
import type { FormatAnnotation } from "../formatAnnotationStore";
import { PopupShell } from "./PopupShell";
import { cellUnitOf, fmtCell } from "./FrameDisplay";
import "./RecordPeek.css";

/** Every column of one row as a label and its value in the column's format, titled by the row's first text cell. */
export function RecordPeek({ frame, row, annFor, onClose }: {
  frame: FrameValue;
  row: number;
  annFor: (col: FrameValue["columns"][number]) => FormatAnnotation | undefined;
  onClose: () => void;
}) {
  const named = frame.columns.find((c) => c.type === "string" && typeof c.values[row] === "string" && c.values[row] !== "");
  const title = named ? String(named.values[row]) : `Row ${row + 1}`;
  return createPortal(
    <PopupShell title={title} onClose={onClose} cardClassName="sol-recordpeek">
      <dl className="sol-recordpeek__grid">
        {frame.columns.map((c) => (
          <div key={c.name} className="sol-recordpeek__field">
            <dt>{c.name}</dt>
            <dd>{c.values[row] == null || c.values[row] === "" ? "—" : fmtCell(c.values[row] ?? null, c.type, annFor(c), cellUnitOf(c))}</dd>
          </div>
        ))}
      </dl>
    </PopupShell>,
    document.body,
  );
}
