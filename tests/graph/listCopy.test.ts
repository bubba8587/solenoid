// [[C58]] tableInputRawText, [[table-popup#Copy and export]]
import { describe, expect, it } from "vitest";
import { clipboardCells } from "../../src/graph/clipboard";
import { listCopyText, listLiteralItems, pasteIntoListLiteral } from "../../src/graph/listLiterals";

const ADDRESSES = ["12 Main St, Denver, CO", "45 Elm Ave, Tulsa, OK"];

describe("copying a list", () => {
  it("reads back as the same items, whatever commas and quotes they hold", () => {
    for (const items of [ADDRESSES, ["1,234.50", "7"], ['6" pipe', "elbow, brass"], ["a", "b"]]) {
      expect(listLiteralItems(listCopyText(items))).toEqual(items);
    }
  });

  it("stays a plain list when no item needs quoting", () => {
    expect(listCopyText(["a", "b"])).toBe("a, b");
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
