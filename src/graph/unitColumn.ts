// [[C25]] firstClassUnits

import { type ColumnUnit, fromUnit, tagDim, isUnitCell, sameColumnUnit } from "./unitValue";
import { displayMagnitudeOf, exactFcUnitId } from "./unitBridge";
import { fcUnitToUnit } from "./dimension";
import { unitById, type FormatAnnotation } from "./formatAnnotationStore";
import { formatDim } from "./dimension";
import { CONVERT_SYMBOLS } from "./nodes/convertUnits";

const CURRENCY_SYMBOL: Record<string, string> = { "$": "usd", "€": "eur", "£": "gbp", "¥": "jpy" };

export function parseColumnUnitFromHeader(header: string): { clean: string; unit?: ColumnUnit } {
  const name = (header ?? "").trim();
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
  if (!m) return { clean: name };
  const clean = m[1].trim();
  const spec = m[2].trim();
  const cu = columnUnitFromSpec(spec);
  return cu ? { clean: clean || name, unit: cu } : { clean: name };
}

export function columnUnitFromSpec(spec: string): ColumnUnit | null {
  const s = spec.trim();
  for (const [sym, id] of Object.entries(CURRENCY_SYMBOL)) {
    if (s.includes(sym)) {
      const u = fcUnitToUnit(id)!;
      return { dim: u.dim, display: id };
    }
  }
  const token = s.replace(/[0#,.\s]/g, "");
  if (token === "") return null;
  const u = fcUnitToUnit(token);
  if (!u) return null;
  return { dim: u.dim, display: token };
}

export function columnUnitFromAnnotation(unit: string | undefined, customUnit?: string): ColumnUnit | null {
  if (!unit || unit === "none") return null;
  if (unit === "custom") {
    const raw = (customUnit ?? "").trim();
    if (!raw) return null;
    return { dim: { [`custom:${raw.toLowerCase()}`]: 1 }, display: raw };
  }
  return columnUnitFromSpec(unit);
}

/** Stamps unit tags saved by the Solenoid Properties plugin onto unitless number columns of a Frame. */
export function stampPluginFrameUnits<T extends { columns: readonly { name: string; type: string; unit?: ColumnUnit }[] }>(
  frame: T,
  units: Readonly<Record<string, string>> | undefined,
): T {
  if (!units || Object.keys(units).length === 0) return frame;
  let changed = false;
  const columns = frame.columns.map((c) => {
    if (c.type !== "number" || c.unit) return c;
    const raw = units[c.name];
    if (!raw) return c;
    const cu = raw.startsWith("custom:")
      ? columnUnitFromAnnotation("custom", raw.slice(7))
      : columnUnitFromAnnotation(raw);
    if (!cu) return c;
    changed = true;
    return { ...c, unit: cu };
  });
  return changed ? { ...frame, columns } : frame;
}

export function columnUnitLabel(cu: ColumnUnit): string {
  if (cu.display) return cu.display;
  return formatDim(cu.dim);
}

export function tagFrameCellUnit(v: unknown, cu: ColumnUnit): unknown {
  if (typeof v !== "number" || !Number.isFinite(v)) return v;
  const u = cu.display ? fcUnitToUnit(cu.display) : null;
  return u ? fromUnit(v, u, cu.display) : tagDim(v, cu.dim);
}

export function matrixCellsFromList(cells: readonly unknown[]): { mags: unknown[]; unit: ColumnUnit | undefined } {
  const mags = cells.map((c) => (isUnitCell(c) ? displayMagnitudeOf(c) : c));
  let unit: ColumnUnit | undefined;
  for (const c of cells) {
    if (!isUnitCell(c)) continue;
    const cu: ColumnUnit = { dim: c.dim, display: c.display };
    if (unit === undefined) unit = cu;
    else if (!sameColumnUnit(unit, cu)) return { mags, unit: undefined };
  }
  return { mags, unit };
}

/** The unit a cell's number is written with: an FC unit by its own id, one the FC lists under another id by that id
 *  (`h` is written `hr`), a Convert unit by its symbol, and any other the column's text as written. */
export function cellUnitAnnotation(id: string | undefined): Pick<FormatAnnotation, "unit" | "customUnit"> {
  if (!id || id === "none") return { unit: "none" };
  if (unitById(id).label) return { unit: id };
  const u = fcUnitToUnit(id);
  const fc = u && exactFcUnitId(u);
  return fc ? { unit: fc } : { unit: "custom", customUnit: ` ${CONVERT_SYMBOLS[id] ?? id}` };
}
