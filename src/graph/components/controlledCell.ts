// [[C118]] formatTravelsWithValue, [[error-values#Producers and provenance]]
import type { CSSProperties } from "react";
import type { Cell } from "../tablePopupStore";
import { isSolError } from "../errorValue";
import { coerceFrameCell } from "../frame";
import { formatNumberWithAnnotation, isDateStyle, applyLogicalStyle, applyTextCase, annotationRendersNegativeRed, type FormatAnnotation, type FormatStyleId } from "../formatAnnotationStore";

/** Inline CSS style a column's format annotation contributes to a cell: text bold/italic/mono/align, and red negatives. */
export function cellFormatStyle(
  ann: FormatAnnotation | undefined,
  type: "number" | "string" | "date" | "logical",
  rawValue: unknown,
  dateOrder = "",
): CSSProperties | undefined {
  if (!ann) return undefined;
  const style: CSSProperties = {};
  let has = false;
  if (type === "string" && !ann.chip) {
    if (ann.bold) { style.fontWeight = 700; has = true; }
    if (ann.italic) { style.fontStyle = "italic"; has = true; }
    if (ann.textMono) { style.fontFamily = "var(--font-mono)"; has = true; }
    if (ann.textAlign) { style.textAlign = ann.textAlign; has = true; }
  } else if (type === "number") {
    const n = typeof rawValue === "number"
      ? rawValue
      : typeof rawValue === "string" && rawValue.trim() !== ""
        ? coerceFrameCell("number", rawValue, dateOrder)
        : null;
    if (typeof n === "number" && annotationRendersNegativeRed(ann, n)) {
      style.color = "var(--sol-error)";
      has = true;
    }
  }
  return has ? style : undefined;
}

/** A cell as the popup's Formatted view writes it: raw text coerced by its column type, then put through the column's format. A value the type reads as an error shows its code. */
export function controlledCellText(
  raw: Cell | undefined,
  type: "number" | "string" | "date" | "logical",
  ann: FormatAnnotation,
  numberUnit: () => Pick<FormatAnnotation, "unit" | "customUnit">,
  dateOrder = "",
): string {
  if (raw === null || raw === undefined || raw === "") return "";
  if (isSolError(raw)) return raw.code;
  if (type === "logical" || typeof raw === "boolean") {
    const b = typeof raw === "boolean" ? raw : coerceFrameCell("logical", String(raw));
    return typeof b === "boolean" ? applyLogicalStyle(b, ann.logicalStyle) : b === null ? "" : "NaN";
  }
  const v: Cell = typeof raw === "string" && (type === "number" || type === "date")
    ? coerceFrameCell(type, raw, dateOrder)
    : raw;
  if (v === null) return "";
  if (isSolError(v)) return v.code;
  if (typeof v === "number" && type === "date") {
    const fmt: FormatStyleId = isDateStyle(ann.format) ? ann.format : "date_dmy";
    return formatNumberWithAnnotation(v, { ...ann, format: fmt, unit: "none" });
  }
  if (typeof v === "number" && type === "number") {
    const fmt: FormatStyleId = isDateStyle(ann.format) ? "auto" : ann.format;
    return formatNumberWithAnnotation(v, { ...ann, format: fmt, ...numberUnit() });
  }
  if (type === "string") return applyTextCase(String(v), ann.textCase);
  return String(v);
}
