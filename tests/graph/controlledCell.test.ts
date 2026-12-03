// [[C24]] arraySemantics, [[error-values#Producers and provenance]], [[table-popup#Formatted and Source]]
import { describe, expect, it } from "vitest";
import { controlledCellText, cellFormatStyle } from "../../src/graph/components/controlledCell";
import type { FormatAnnotation } from "../../src/graph/formatAnnotationStore";

const auto = { format: "auto", unit: "none" } as FormatAnnotation;
const none = () => ({ unit: "none" as const });

describe("controlledCellText", () => {
  it("shows the code of a date the column type reads as an error, never [object Object]", () => {
    expect(controlledCellText("3/4/2026", "date", auto, none)).toBe("#AMBIGUOUS!");
  });
  it("formats a readable date and leaves a blank blank", () => {
    expect(controlledCellText("2026-01-02", "date", auto, none)).toBe("02-Jan-2026");
    expect(controlledCellText("", "date", auto, none)).toBe("");
  });
  it("applies precision, grouping, negative style, scale, and custom unit on number columns", () => {
    const ann: FormatAnnotation = {
      format: "decimal",
      decimalDigits: 1,
      decimalMode: "places",
      grouping: false,
      negativeStyle: "redparen",
      scaleMode: "k",
      unit: "custom",
      customUnit: " widgets",
    };
    expect(controlledCellText(-12345, "number", ann, () => ({ unit: "custom", customUnit: " widgets" }))).toBe("(12.3K widgets)");
  });
});

describe("cellFormatStyle", () => {
  it("applies bold, italic, mono, and align to non-chip string columns", () => {
    const ann: FormatAnnotation = { format: "auto", unit: "none", bold: true, italic: true, textMono: true, textAlign: "center" };
    expect(cellFormatStyle(ann, "string", "hello")).toEqual({
      fontWeight: 700,
      fontStyle: "italic",
      fontFamily: "var(--font-mono)",
      textAlign: "center",
    });
    expect(cellFormatStyle({ ...ann, chip: true }, "string", "hello")).toBeUndefined();
  });

  it("colors negative numbers red when negativeStyle is red or redparen", () => {
    const red: FormatAnnotation = { format: "auto", unit: "none", negativeStyle: "red" };
    const redParen: FormatAnnotation = { format: "decimal", unit: "none", negativeStyle: "redparen" };
    expect(cellFormatStyle(red, "number", -5)).toEqual({ color: "var(--sol-error)" });
    expect(cellFormatStyle(red, "number", "-5")).toEqual({ color: "var(--sol-error)" });
    expect(cellFormatStyle(red, "number", 5)).toBeUndefined();
    expect(cellFormatStyle(redParen, "number", -10)).toEqual({ color: "var(--sol-error)" });
  });
});
