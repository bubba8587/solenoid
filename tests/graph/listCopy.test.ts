// [[C58]] tableInputRawText, [[table-popup#Copy and export]], [[literal-input-editors#List Input is not one of them]]
import { describe, expect, it } from "vitest";
import { clipboardCells, clipboardLines, linesToListLiteral, listCopyText, listLiteralItems, listLiteralLines, pasteIntoListLiteral } from "../../src/graph/listLiterals";
import { ListInputNode } from "../../src/graph/nodes/list";
import { parseCsvRows, parseListLine } from "../../src/graph/csv";
import { mulberry32 } from "../../src/graph/monteCarlo";

const ADDRESSES = ["12 Main St, Denver, CO", "45 Elm Ave, Tulsa, OK"];

describe("copying a list", () => {
  it("pastes as the same items into either kind of list field, whatever commas and quotes they hold", () => {
    for (const items of [ADDRESSES, ["1,234.50", "7"], ['6" pipe', '"elbow", brass'], ["a", "b"], ["a", "", "b"]]) {
      const copied = listCopyText(items);
      expect(listLiteralLines(linesToListLiteral(clipboardLines(copied) ?? copied)).split("\n")).toEqual(items);
      expect(listLiteralLines(pasteIntoListLiteral("", 0, 0, copied)!).split("\n")).toEqual(items);
    }
  });
});

describe("a text row of List Input", () => {
  const listOf = (v0: string) => {
    const n = new ListInputNode({ dataType: "string" });
    n.stringLiterals.v0 = v0;
    return n.data({}).list;
  };

  it("reads a line as an item, whatever it holds", () => {
    for (const items of [["Dallas, TX", "Austin, TX"], ["Dallas, TX"], ["a; b", "c"], ["a; b"], ["a | b"], ['say "hi"', "x"]]) {
      expect(listOf(linesToListLiteral(items.join("\n")))).toEqual(items);
    }
    expect(listOf(linesToListLiteral("a\n\nb\n\n"))).toEqual(["a", null, "b"]);
    expect(linesToListLiteral("\n")).toBe("");
  });

  it("shows a row saved as comma-separated text as the items it reads as", () => {
    for (const saved of ["cat, mat, on", '"Dallas, TX","Austin, TX"', "a,,b,", "a; b"]) {
      expect(listLiteralLines(saved).split("\n").map((t) => t || null)).toEqual(listOf(saved));
    }
  });
});

// [[compute-pass#Arrival coercion]] § Quotes in a typed list
describe("quotes in a typed list", () => {
  it("one pair around an item comes off, and what doesn't wrap an item is its own text", () => {
    for (const [text, items] of [
      ['"Dallas, TX", "Austin, TX"', ["Dallas, TX", "Austin, TX"]], ['"Dallas, TX","Austin, TX"', ["Dallas, TX", "Austin, TX"]],
      ['a, ""b""', ["a", '"b"']], ['""a, b"", c', ['"a, b"', "c"]], ['"""b"""', ['"b"']], ['"say ""hi"", ok"', ['say "hi", ok']],
      ['5, "big" deal, 6""', ["5", '"big" deal', '6""']], ['a, "b, c', ["a", '"b', "c"]],
    ] as const) expect(listLiteralItems(text), text).toEqual(items);
  });

  it("a line of valid CSV reads as a CSV file's does, and any items come back from the literal made of them", () => {
    const rnd = mulberry32(20261230), SOUP = ['"', '"', ",", " ", "a", "7", "é"];
    const pick = () => Array.from({ length: Math.floor(rnd() * 6) }, () => SOUP[Math.floor(rnd() * SOUP.length)]).join("");
    for (let i = 0; i < 3000; i++) {
      const cells = [...Array.from({ length: 1 + Math.floor(rnd() * 4) }, pick), "z"];
      const line = cells.map((c) => (/[",]/.test(c) || rnd() < 0.3 ? `"${c.replace(/"/g, '""')}"` : c)).join(",");
      expect([parseListLine(line), parseCsvRows(line)], line).toEqual([cells, [cells]]);
      const items = cells.map((c) => c.trim());
      expect(listLiteralLines(linesToListLiteral(items.join("\n"))).split("\n"), JSON.stringify(items)).toEqual(items);
    }
  });
});

describe("cells copied from a spreadsheet", () => {
  it("splits on tabs and line breaks alone, with a quoted cell whole", () => {
    expect(clipboardCells("a, b\tc\r\nd\t\r\n")).toEqual([["a, b", "c"], ["d", ""]]);
    expect(clipboardCells('"12 Main St\nDenver, CO"\t"say ""hi"""\nx')).toEqual([["12 Main St\nDenver, CO", 'say "hi"'], ["x"]]);
    expect(clipboardCells('"hi" they said\nx')).toEqual([['"hi" they said'], ["x"]]);
  });

  it("paste into a list field as its items, over the selection", () => {
    const column = `${ADDRESSES.join("\r\n")}\r\n`;
    expect(listLiteralItems(pasteIntoListLiteral("", 0, 0, column)!)).toEqual(ADDRESSES);
    expect(listLiteralItems(pasteIntoListLiteral("a, b, c", 3, 4, column)!)).toEqual(["a", ...ADDRESSES, "c"]);
    expect(listLiteralItems(pasteIntoListLiteral("", 0, 0, '"12 Main St\nDenver"\nx')!)).toEqual(["12 Main St Denver", "x"]);
  });

  it("leave one plain line to paste as typed", () => {
    expect(pasteIntoListLiteral("", 0, 0, "a, b")).toBeNull();
    expect(pasteIntoListLiteral("", 0, 0, "one\r\n")).toBeNull();
  });
});
