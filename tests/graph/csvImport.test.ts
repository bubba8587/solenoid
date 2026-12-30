// [[frame-model#Reading CSV text]], [[frame-model#Type inference]], [[C58]] tableInputRawText, [[B28]] wysiwygValues
// What an import keeps of a file as it was written: identifiers, encodings, rows a broken quote would swallow, and
// cells parted only by the delimiter picked.
import { afterEach, describe, expect, it } from "vitest";
import { csvToFrame } from "../../src/graph/frameBackend";
import { unparseCsv } from "../../src/graph/csv";
import { decodeText } from "../../src/graph/textDecode";
import { DELIMITERS, type CsvDelimiter } from "../../src/graph/csvDelimiter";
import { frameFromCells, type FrameValue } from "../../src/graph/frame";
import { jsonToFrame, LocalFileNode } from "../../src/graph/nodes/connection";
import { extractInit } from "../../src/graph/nodeInit";
import { setFsProvider, type FsProvider } from "../../src/graph/fileBridge";
import { settingsStore } from "../../src/graph/settingsStore";
import { connectionStore } from "../../src/graph/connectionStore";
import { isSolError } from "../../src/graph/errorValue";
import { mulberry32 } from "../../src/graph/monteCarlo";

const files = new Map<string, Uint8Array>();
const put = (name: string, text: string) => { files.set(`/data/${name}`, new TextEncoder().encode(text)); };
afterEach(() => { files.clear(); setFsProvider(null); settingsStore.set("csvFolder", ""); });

/** A Local File card over the files `put` has written. */
async function local(init: ConstructorParameters<typeof LocalFileNode>[0]) {
  setFsProvider({
    readBinary: async (p: string) => { const b = files.get(p); if (!b) throw new Error(`no such file ${p}`); return b; },
    readDir: async () => [...files.keys()].map((p) => ({ name: p.slice(6), isDirectory: false, isFile: true })),
    join: async (...parts: string[]) => parts.join("/"),
  } as unknown as FsProvider);
  settingsStore.set("csvFolder", "/data");
  const node = new LocalFileNode(init);
  const { frame } = await node.data();
  return { node, frame, state: connectionStore.getState(node.id) };
}
const rows = (f: FrameValue) => [f.columns.map((c) => c.name), ...f.columns[0].values.map((_, i) => f.columns.map((c) => c.raw?.[i] ?? c.values[i]))];

describe("identifiers written in digits", () => {
  const READS: Array<[string[], "string" | "number"]> = [
    [["02134", "10001"], "string"],
    [["1234567890123456789", "5"], "string"],
    [["1E5", "2044"], "string"],
    [["0", "12"], "number"],
    [["0.5", "12"], "number"],
    [["10000000000000000", "5"], "number"],
    [["1E5", "1.5E+05"], "number"],
  ];
  it("stay as written in a CSV, a JSON file's text and an HTML table's cells; numbers stay numbers", () => {
    for (const [cells, type] of READS) {
      const from = {
        csv: csvToFrame(`id,n\n${cells.map((c) => `${c},1`).join("\n")}\n`).columns[0],
        json: jsonToFrame(JSON.stringify(cells.map((id) => ({ id })))).columns[0],
        html: frameFromCells(["id"], cells.map((c) => [c])).columns[0],
      };
      for (const [how, c] of Object.entries(from)) {
        expect([c.type, c.values, c.raw], `${how} ${cells.join()}`).toEqual([type, type === "string" ? cells : cells.map(Number), cells]);
      }
    }
  });

  it("a JSON file's own numbers are numbers, however long", () => {
    expect(jsonToFrame('[{"id":12345678901234567890},{"id":1e5}]').columns[0].type).toBe("number");
  });

  it("in one file of a folder are identifiers in every file, and a picked type still wins", async () => {
    put("a.csv", "Zip,N\n90210,1\n");
    put("b.csv", "Zip,N\n02134,2\n");
    const { frame, node } = await local({ fileName: "*.csv" });
    const f = frame as FrameValue;
    expect(f.columns.map((c) => [c.name, c.type, c.values])).toEqual([["File", "string", ["a.csv", "b.csv"]], ["Zip", "string", ["90210", "02134"]], ["N", "number", [1, 2]]]);
    expect(node.readTypes).toMatchObject({ Zip: "string", N: "number" });
    const picked = (await local({ fileName: "*.csv", columnTypes: { Zip: "number" } })).frame as FrameValue;
    expect(picked.columns[1]).toMatchObject({ type: "number", values: [90210, 2134] });
  });
});

describe("a quote that takes in the rows after it", () => {
  it("is Local File's #REF! naming its line, in a file that never closes it or closes it among later text", async () => {
    for (const [text, line] of [['a,b\n1,2\n"3,4\n5,6\n', 3], ['a,b\r\n1,2\r\n3,"4\r\n', 3], ['a,b\n1,"2\n3"4,5\n', 2]] as const) {
      put("x.csv", text);
      const { frame, state } = await local({ fileName: "x.csv" });
      expect(isSolError(frame) && [frame.code, frame.message], JSON.stringify(text)).toEqual(["#REF!", expect.stringContaining(`Line ${line} opens a quote`)]);
      expect(state).toMatchObject({ status: "error", message: expect.stringContaining(`Line ${line} `) });
    }
  });

  it("in one file of a folder names that file, and the rest load", async () => {
    put("a.csv", "N\n1\n");
    put("b.csv", 'N\n"2\n');
    const { frame, state } = await local({ fileName: "*.csv" });
    expect((frame as FrameValue).columns[1].values).toEqual([1]);
    expect(state.message).toMatch(/^1 didn't read: b\.csv \(Line 2 opens a quote/);
  });

  it("is never found in valid CSV, whatever its cells hold", () => {
    const rnd = mulberry32(20261230), SOUP = ['"', '""', ",", "\n", "\r\n", " ", "a", "7", ";", "\t", "|", "é"];
    const cell = () => Array.from({ length: Math.floor(rnd() * 6) }, () => SOUP[Math.floor(rnd() * SOUP.length)]).join("");
    for (let i = 0; i < 1000; i++) {
      const table = Array.from({ length: 4 }, () => [cell(), cell(), "x"]), text = unparseCsv(["p", "q", "r"], table);
      expect(() => csvToFrame(text), JSON.stringify(text)).not.toThrow();
      expect(csvToFrame(text).columns[2].values, JSON.stringify(text)).toEqual(["x", "x", "x", "x"]);
    }
  });
});

describe("a file's encoding", () => {
  const TEXT = "Name,City\nZoë,Málaga\nRené,Köln\n";
  const utf16 = (s: string, big: boolean, mark: boolean) => {
    const units = [...(mark ? "\ufeff" : "") + s].flatMap((c) => [...Array(c.length).keys()].map((i) => c.charCodeAt(i)));
    return new Uint8Array(units.flatMap((u) => (big ? [u >> 8, u & 255] : [u & 255, u >> 8])));
  };
  const latin = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  const utf8 = (s: string) => new TextEncoder().encode(s);

  it("UTF-16 with and without its mark, UTF-8 and Windows-1252 read the same through Local File", async () => {
    const as = { le: utf16(TEXT, false, true), be: utf16(TEXT, true, true), "le bare": utf16(TEXT, false, false), "be bare": utf16(TEXT, true, false), utf8: utf8(TEXT), "utf8 marked": utf8(`\ufeff${TEXT}`), "windows-1252": latin(TEXT) };
    for (const [how, bytes] of Object.entries(as)) {
      files.set("/data/x.csv", bytes);
      expect(rows((await local({ fileName: "x.csv" })).frame as FrameValue), how).toEqual([["Name", "City"], ["Zoë", "Málaga"], ["René", "Köln"]]);
    }
  });

  it("Windows-1252's own marks read, and UTF-8 with one bad byte stays UTF-8", () => {
    expect(decodeText(new Uint8Array([0x93, 0x35, 0x80, 0x94]))).toBe("“5€”");
    const bytes = utf8(TEXT), broken = new Uint8Array([...bytes, 0xff]);
    expect(decodeText(broken)).toBe(`${TEXT}\ufffd`);
  });

  it("the charset a server names is used, but never over the file's own mark; an unknown name is ignored", () => {
    expect(decodeText(new Uint8Array([0xc0, 0xe1]), "windows-1251")).toBe("Аб");
    expect(decodeText(utf16("é,1", false, true), "windows-1252")).toBe("é,1");
    expect(decodeText(utf8("é"), "no-such-charset")).toBe("é");
  });
});

describe("a file's delimiter", () => {
  const read = (text: string, delimiter?: CsvDelimiter) => rows(csvToFrame(text, "", false, delimiter));

  it("is a comma unless picked, and the card says so where the header holds another", async () => {
    put("x.csv", "a;b\n1;2\n");
    const plain = await local({ fileName: "x.csv" });
    expect((plain.frame as FrameValue).columns.map((c) => [c.name, c.values])).toEqual([["a;b", ["1;2"]]]);
    expect(plain.state).toMatchObject({ status: "ok", message: expect.stringMatching(/semicolons.*Delimiter under Options/) });
    const picked = await local({ fileName: "x.csv", delimiter: "semicolon" });
    expect((picked.frame as FrameValue).columns.map((c) => [c.name, c.values])).toEqual([["a", [1]], ["b", [2]]]);
    expect(picked.state.message).toBeUndefined();
  });

  it("splits on the one picked and no other", () => {
    for (const [name, d] of Object.entries(DELIMITERS) as Array<[CsvDelimiter, string]>) {
      const others = Object.values(DELIMITERS).filter((o) => o !== d && o !== " ").join("");
      expect(read(`a${d}b\n"x${d}y"${d}m${others}n\n`, name), name).toEqual([["a", "b"], [`x${d}y`, `m${others}n`]]);
    }
  });

  it("under Space, a run of spaces is one, those at a line's ends are none, and a quoted cell keeps its own", () => {
    expect(read("p q r\n1,234 99.00 9,99\n", "space")).toEqual([["p", "q", "r"], ["1,234", "99.00", "9,99"]]);
    expect(read('  id   name  \n   1   "Ann  Lee"\n 22   Bo   \n', "space")).toEqual([["id", "name"], ["1", "Ann  Lee"], ["22", "Bo"]]);
  });

  it("numbers stay in the US form whichever it is", () => {
    const [a, b] = csvToFrame("a;b\n1,5;1,234\n2,5;5\n", "", false, "semicolon").columns;
    expect([a.type, a.values, b.type, b.values]).toEqual(["string", ["1,5", "2,5"], "number", [1234, 5]]);
  });

  it("saves with the card, and a name that isn't one is Comma", () => {
    for (const d of Object.keys(DELIMITERS) as CsvDelimiter[]) {
      const saved = extractInit(new LocalFileNode({ fileName: "x.csv", delimiter: d }));
      expect(new LocalFileNode(saved).delimiter).toBe(d);
    }
    expect(new LocalFileNode({ delimiter: "colon" as never }).delimiter).toBe("comma");
  });
});
