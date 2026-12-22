// [[C132]] workspaceTree, [[workspace-tree#Files opened from the system]], [[live-connections#A file outside the data folder]]
import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";

const _mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => _mem.get(k) ?? null,
  setItem: (k: string, v: string) => { _mem.set(k, v); },
  removeItem: (k: string) => { _mem.delete(k); },
};
const files = new Map<string, Uint8Array>();
const asked: string[] = [];
let dialog: string | null = null;
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: async () => dialog }));
vi.mock("../../src/graph/fileBridge", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/fileBridge")>()),
  isDesktop: () => true,
  hasFs: () => true,
  isAndroidApp: () => false,
  dirOfPath: async (p: string) => p.slice(0, Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"))),
  readFileBytes: async (dir: string, name: string) => { asked.push(`${dir}|${name}`); const b = files.get(`${dir}|${name}`); if (!b) throw new Error("not found"); return b; },
}));
let folder = "";
vi.mock("../../src/graph/demoVault", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/demoVault")>()),
  getCsvFolder: () => folder,
}));
const { documentOnFile, isDataFile } = await import("../../src/graph/openData");
const { allowPickedFile, isFullPath, isPickedFile } = await import("../../src/graph/pickedFiles");
const { chooseFile } = await import("../../src/graph/chooseFile");
const { validateSavedGraph } = await import("../../src/graph/persistenceCore");
const { LocalFileNode } = await import("../../src/graph/nodes/connection");
const { connectionStore } = await import("../../src/graph/connectionStore");

const book = new Uint8Array(fs.readFileSync("demo-vault/Data/sales-targets.xlsx"));
beforeEach(() => { files.clear(); asked.length = 0; _mem.clear(); folder = ""; });

describe("a table opened from the system", () => {
  it("opens as a document holding one Local File card on it", () => {
    const g = documentOnFile("C:\\Users\\u\\Desktop\\Q3 targets.xlsx");
    expect(validateSavedGraph(g).ok).toBe(true);
    expect(g.nodes.map((n) => [n.type, n.init])).toEqual([["LocalFileNode", { label: "Q3 targets", fileName: "C:\\Users\\u\\Desktop\\Q3 targets.xlsx" }]]);
    folder = "C:\\Data";
    expect(documentOnFile("C:\\Data\\2026\\t.csv").nodes[0].init!.fileName).toBe("2026/t.csv");
  });

  it("knows a table from a document", () => {
    expect(["a.xlsx", "a.XLSM", "a.csv", "a.parquet"].every(isDataFile)).toBe(true);
    expect(isDataFile("a.json")).toBe(false);
  });
});

describe("Local File on a file outside the data folder", () => {
  it("reads one the user picked, with no data folder set", async () => {
    files.set("C:\\Users\\u\\Desktop|targets.xlsx", book);
    allowPickedFile("C:\\Users\\u\\Desktop\\targets.xlsx");
    const node = new LocalFileNode({ fileName: "c:\\users\\u\\desktop\\targets.xlsx", tableName: "Targets" });
    files.set("c:\\users\\u\\desktop|targets.xlsx", book);
    expect((await node.data()).frame).toMatchObject({ __frame: true });
  });

  it("never opens one a document only names", async () => {
    allowPickedFile("/home/u/mine/a.xlsx");
    for (const fileName of ["/home/u/taxes.xlsx", "/home/u/mine/../taxes.xlsx", "C:\\Users\\u\\taxes.xlsx", "\\\\server\\share\\a.xlsx", "//server/share/a.xlsx", "../a.xlsx"]) {
      const node = new LocalFileNode({ fileName });
      folder = "/data";
      const { frame } = await node.data();
      expect(frame, fileName).toMatchObject({ __solError: true });
      expect(connectionStore.getState(node.id).status, fileName).toBe("error");
    }
    expect(asked).toEqual([]);
  });

  it("a pick outside the folder in the card's dialog is one the card may read; other fields still refuse it", async () => {
    dialog = "/home/u/Desktop/a.xlsx";
    const ask = { title: "Choose a file", root: "/data", list: async () => [] };
    expect(await chooseFile(ask)).toBeNull();
    expect(isPickedFile(dialog)).toBe(false);
    expect(await chooseFile({ ...ask, anywhere: true })).toBe(dialog);
    expect(isPickedFile(dialog)).toBe(true);
    dialog = "/data/sub/b.xlsx";
    expect(await chooseFile({ ...ask, anywhere: true })).toBe("sub/b.xlsx");
    expect(isPickedFile(dialog)).toBe(false);
  });

  it("a full path starts at the top of a disk", () => {
    expect(["C:\\a.csv", "c:/a.csv", "/home/a.csv"].every(isFullPath)).toBe(true);
    expect(["a.csv", "sub/a.csv", "\\\\srv\\a.csv", "//srv/a.csv", "", "C:a.csv"].some(isFullPath)).toBe(false);
  });
});
