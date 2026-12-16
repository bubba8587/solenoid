// [[error-values#Producers and provenance]] (an error chip flies to its origin)
// Mirrors FrameDisplay's classes, so the collapse-to-chip CSS applies unchanged.
import { useSyncExternalStore } from "react";
import { CubeChip } from "./CubeChip";
import { frameFormatStore } from "../frameFormatStore";
import { cubeRowCount, isCubeValue, type CubeValue } from "../frame";
import { cubeCellShown, CellImage } from "./cubeCell";
import { cellImageSrc } from "../recordLayout";
import { isSolError, type SolError } from "../errorValue";
import { errorTip } from "./ErrorChip";
import { flyToNode } from "../flyToNode";
import type { CubeEditBinding } from "../cubePopupStore";

export function CubeDisplay({ cube, label, full, peek, edit }: {
  cube: CubeValue | SolError | null;
  label?: string;
  edit?: CubeEditBinding;
  /** A full grid must use `tableLayout: auto`: a fixed full-width table in a max-content card grows without bound. */
  full?: boolean;
  peek?: boolean;
}) {
  // Its cells follow the Decimal places setting ([[C118]] formatTravelsWithValue), which this store announces.
  useSyncExternalStore(frameFormatStore.subscribe, frameFormatStore.version);
  if (isSolError(cube)) {
    return (
      <div
        className={`solenoid-node__display-value solenoid-node__display-value--error${cube.origin ? " sol-error-chip--clickable" : ""}`}
        title={errorTip(cube)}
        onClick={cube.origin ? () => flyToNode(cube.origin!.nodeId) : undefined}
        onPointerDown={cube.origin ? (e) => e.stopPropagation() : undefined}
        onMouseDown={cube.origin ? (e) => e.stopPropagation() : undefined}
      >
        {cube.code}
      </div>
    );
  }
  if (!cube || !isCubeValue(cube) || cube.columns.length === 0) {
    return <div className="solenoid-node__display-value solenoid-node__display-value--empty">—</div>;
  }
  const rows = cubeRowCount(cube);
  const maxR = full ? Math.min(rows, 100) : Math.min(rows, peek ? 5 : 3);
  const maxC = full ? cube.columns.length : Math.min(cube.columns.length, 3);
  const extraCols = !full && cube.columns.length > maxC;

  return (
    <div className="solenoid-node__display-value solenoid-table-display" style={{ padding: "4px 8px", userSelect: "text" }}>
      <table className="solenoid-table-display__grid" style={{ borderCollapse: "collapse", width: "100%", tableLayout: full ? "auto" : "fixed" }}>
        <thead>
          <tr>
            {cube.columns.slice(0, maxC).map((c, j) => (
              <th key={j} title={c.name} style={{ padding: full ? "2px 8px" : "1px 4px", textAlign: "left", fontSize: full ? 13 : 11, fontWeight: 600, color: "light-dark(var(--text), var(--node-accent, var(--text-dim)))", borderRight: "1px solid var(--border)", whiteSpace: "nowrap", ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }) }}>
                {c.name}
              </th>
            ))}
            {extraCols && <th style={{ fontSize: 10, color: "var(--text-muted)", width: 14 }}>…</th>}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: maxR }, (_, i) => (
            <tr key={i}>
              {cube.columns.slice(0, maxC).map((c, j) => (
                <td key={j} style={{ padding: full ? "2px 8px" : "1px 4px", textAlign: "left", fontSize: full ? 12 : 11, fontFamily: "var(--font-mono)", color: "var(--text)", borderRight: "1px solid var(--border)", whiteSpace: "nowrap", ...(full ? {} : { overflow: "hidden", textOverflow: "ellipsis" }) }}>
                  {(() => { const img = cellImageSrc(c.cells[i]); return img ? <CellImage src={img} /> : cubeCellShown(c.cells[i] ?? null, c.type, c.format); })()}
                </td>
              ))}
              {extraCols && <td style={{ color: "var(--text-muted)", fontSize: 10 }}>…</td>}
            </tr>
          ))}
          {rows > maxR && (
            <tr>
              <td colSpan={maxC + (extraCols ? 1 : 0)} style={{ textAlign: "center", color: "var(--text-muted)", fontSize: 10 }}>…</td>
            </tr>
          )}
        </tbody>
      </table>
      {!full && !peek && (
        <div className="solenoid-table-display__chip">
          <CubeChip value={cube} label={label} size="sm"  edit={edit} />
        </div>
      )}
    </div>
  );
}
