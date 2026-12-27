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

const { HexWorldNode, WorldHistoryNode, WorldMapNode } = await import("../../src/graph/nodes/world");
const { notesToCube } = await import("../../src/graph/vaultCube");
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

describe("a world and its vault, around the loop ([[worldbuilding-pack#The vault and the map]])", () => {
  const land = new HexWorldNode().data({ cols: [50], rows: [34] }).world;
  const read = () => notesToCube([...files].filter(([p]) => p.endsWith(".md")).map(([p, text]) => ({ path: p.slice("/v/".length), text })), { mdbaseFor: () => ({}), obsidian: {} } as never);
  const notes = () => [...files.keys()].filter((p) => p.endsWith(".md")).length;
  const around = async () => {
    const past = new WorldHistoryNode();
    const { world, realms } = past.data({ world: [land], years: [300], realms: [5], notes: [files.size ? read() : null] });
    const { notes: rows } = new WorldMapNode().data({ world: [world] });
    const out = new WriteObsidianNode({ target: "properties", createNotes: true });
    out.enabled = true;
    // The cable turns the table into the Cube that Rows takes.
    const table = rows as unknown as { columns: { name: string; type: string; values: unknown[] }[] };
    out.data({ rows: [{ __cube: true, columns: table.columns.map((c) => ({ name: c.name, type: c.type, cells: c.values })) } as never] });
    await out.run();
    return { refused: past.cachedRefused, status: out.statusMessage, realms: realms as unknown as { columns: { name: string; values: unknown[] }[] } };
  };

  it("written, renamed and moved in the vault, read back and written again: no note doubled, no word lost", async () => {
    files.clear();
    const first = await around();
    const count = notes();
    expect(first.status).toContain(`${count} of them new`);
    expect(count).toBeGreaterThan(10);
    // A second run with nothing changed touches nothing.
    expect((await around()).status).toMatch(/^0 changes/);
    expect(notes()).toBe(count);

    const realm = [...files.keys()].find((p) => p.includes("/Realms/") && files.get(p)!.includes("capital:"))!;
    const text = files.get(realm)!;
    files.delete(realm);
    files.set("/v/Lore/Avenmoor.md", `${text}They keep bees.\n`);
    const { refused, realms } = await around();
    expect(refused).toBeNull();
    expect(notes()).toBe(count);
    expect(realms.columns.find((c) => c.name === "Realm")!.values).toContain("Avenmoor");
    expect(files.get("/v/Lore/Avenmoor.md")).toMatch(/made: [^]*They keep bees\.\n$/);
    expect([...files.values()].some((t) => t.includes("[[Avenmoor]]"))).toBe(true);
  });
});
