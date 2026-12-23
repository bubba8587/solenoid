
import type { ShapeColumn } from "../frameShape";

export interface ColumnPickerSpec {
  key: string;
  frameInput: string;
  exclude?: string;
  /** The type of column a list of names picks from, which the columns popup offers as switches. */
  only?: ShapeColumn["type"];
}

interface HasColumnPickers {
  columnPickers(): ColumnPickerSpec[];
}

export function columnPickersOf(n: unknown): ColumnPickerSpec[] {
  const f = (n as Partial<HasColumnPickers> | null)?.columnPickers;
  return typeof f === "function" ? f.call(n) : [];
}
