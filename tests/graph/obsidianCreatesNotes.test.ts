// [[B1]] obsidianBet, [[reports-and-notes#Write to Obsidian]]: rows whose note isn't there yet.
import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();
vi.mock("../../src/graph/fileBridge", async (orig) => ({
  ...(await orig<object>()),
  hasFs: () => true,
  joinPath: async (...parts: string[]) => parts.join("/"),
  dirOfPath: async (p: string) => p.slice(0, p.lastIndexOf("/")),
  ensureDir: async () => {},
  pathExists: async (p: string) => files.has(p),
  vaultFileExists: async (v: string, p: string) => files.has(`${v}/${p}`),
  readVaultFile: async (v: string, p: string) => {
    const t = files.get(`${v}/${p}`);
    if (t === undefined || t === "LOCKED") throw new Error("can't read");
    return t;
  },
  writeTextFilePath: async (p: string, text: string) => { files.set(p, text); },
}));
vi.mock("../../src/graph/demoVault", async (orig) => ({ ...(await orig<object>()), getVaultRoot: () => "/v", isDemoVaultPath: () => false }));

const { WriteObsidianNode } = await import("../../src/graph/nodes/obsidian");

const rows = (paths: string[]) => ({ __cube: true, columns: [{ name: "path", cells: paths }, { name: "people", type: "number", cells: paths.map((_, i) => i + 1) }] });
async function run(createNotes: boolean, paths: string[]) {
  const node = new WriteObsidianNode({ target: "properties", createNotes });
  node.enabled = true;
  node.data({ rows: [rows(paths) as never] });
  await node.run();
  return node;
}

describe("Create notes", () => {
  beforeEach(() => { files.clear(); files.set("/v/World/Ashport.md", "---\nmood: grim\n---\nMy own words.\n"); });

  it("makes the note a row has none for, and patches the one it has", async () => {
    const node = await run(true, ["World/Ashport.md", "World/New Town.md"]);
    expect(node.statusMessage).toContain("1 of them new");
    expect(files.get("/v/World/New Town.md")).toMatch(/^---\npeople: 2\n---/);
    expect(files.get("/v/World/Ashport.md")).toBe("---\nmood: grim\npeople: 1\n---\nMy own words.\n");
  });
  it("off, a missing note stays missing and is reported", async () => {
    const node = await run(false, ["World/New Town.md"]);
    expect(node.status).toBe("error");
    expect(files.has("/v/World/New Town.md")).toBe(false);
  });
  it("never writes over a note that is there and can't be read, or outside the vault", async () => {
    files.set("/v/Locked.md", "LOCKED");
    await run(true, ["Locked.md", "../out.md"]);
    expect(files.get("/v/Locked.md")).toBe("LOCKED");
    expect([...files.keys()].some((k) => k.includes("out.md"))).toBe(false);
  });
});

describe("note-start", () => {
  it("is what a new note starts with, and never touches one that is there", async () => {
    files.clear();
    files.set("/v/World/Old.md", "---\nmood: grim\n---\nMine.\n");
    const node = new WriteObsidianNode({ target: "properties", createNotes: true });
    node.enabled = true;
    const cube = { __cube: true, columns: [{ name: "path", cells: ["World/Old.md", "World/New.md"] }, { name: "people", type: "number", cells: [1, 2] }, { name: "note-start", type: "string", cells: ["No.", "Once upon a time.\n"] }] };
    node.data({ rows: [cube as never] });
    await node.run();
    expect(files.get("/v/World/Old.md")).toBe("---\nmood: grim\npeople: 1\n---\nMine.\n");
    expect(files.get("/v/World/New.md")).toMatch(/^---\npeople: 2\n---\n+Once upon a time\.\n$/);
  });
});

describe("note-keys", () => {
  it("names what a row may change in a note that is there; the rest is only for one it makes", async () => {
    files.clear();
    files.set("/v/World/Old.md", "---\nkind: port\npeople: 1\nyear: 4\n---\n");
    const node = new WriteObsidianNode({ target: "properties", createNotes: true });
    node.enabled = true;
    const col = (name: string, type: string, ...cells: unknown[]) => ({ name, type, cells });
    node.data({ rows: [{ __cube: true, columns: [col("path", "string", "World/Old.md", "World/New.md"), col("kind", "string", null, "town"), col("people", "number", 2, 3), col("year", "number", null, null), col("note-keys", "string", "people", null)] } as never] });
    await node.run();
    expect(files.get("/v/World/Old.md")).toBe("---\nkind: port\npeople: 2\nyear: 4\n---\n");
    expect(files.get("/v/World/New.md")).toMatch(/^---\nkind: town\npeople: 3\n---/);
    // A row with none named leaves the note it made alone the second time.
    await node.run();
    expect(node.statusMessage).toMatch(/^0 changes/);
  });
});
