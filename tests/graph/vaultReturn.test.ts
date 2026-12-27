// [[B1]] obsidianBet, [[vault-read#Coming back to the app]]: a folder of notes is read again when one of them has changed, and not otherwise.
import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, { text: string; at: number }>();
let reads = 0, there = true;
vi.mock("../../src/graph/fileBridge", async (orig) => ({
  ...(await orig<object>()),
  hasFs: () => true,
  joinPath: async (...parts: string[]) => parts.join("/"),
  pathExists: async () => there,
  listVaultMarkdownFiles: async (root: string) => (!there ? [] : [...files.keys()]).filter((p) => p.startsWith(`${root}/`)).map((p) => p.slice(root.length + 1)),
  listMarkdownFiles: async () => { throw new Error("none"); },
  readVaultFile: async (root: string, p: string) => { const f = files.get(`${root}/${p}`); reads++; if (!f || f.text === "LOCKED") throw new Error("gone"); return f.text; },
  statVaultFile: async (root: string, p: string) => ({ mtimeMs: files.get(`${root}/${p}`)?.at ?? null, birthtimeMs: null }),
}));
vi.mock("../../src/graph/demoVault", async (orig) => ({ ...(await orig<object>()), getVaultRoot: () => "/v", isDemoVaultPath: () => false }));

const { VaultFolderNode } = await import("../../src/graph/nodes/connection");
const { connectionStore } = await import("../../src/graph/connectionStore");

async function read(node: InstanceType<typeof VaultFolderNode>) {
  node.data({});
  await vi.waitFor(() => expect(connectionStore.getState(node.id).status).toBe("ok"));
}

describe("coming back to the app", () => {
  beforeEach(() => { files.clear(); files.set("/v/World/Ashport.md", { text: "Salt.", at: 1 }); files.set("/v/Other.md", { text: "Not here.", at: 1 }); reads = 0; there = true; });

  it("finds a note changed, added or gone in the folder it reads, without reading any", async () => {
    const node = new VaultFolderNode({ folder: "World" });
    expect(await node.filesChanged()).toBe(false);
    await read(node);
    const before = reads;
    expect(await node.filesChanged()).toBe(false);
    files.get("/v/Other.md")!.at = 2;
    expect(await node.filesChanged()).toBe(false);
    files.get("/v/World/Ashport.md")!.at = 2;
    expect(await node.filesChanged()).toBe(true);
    files.get("/v/World/Ashport.md")!.at = 1;
    files.set("/v/World/New.md", { text: "", at: 5 });
    expect(await node.filesChanged()).toBe(true);
    files.delete("/v/World/New.md");
    files.delete("/v/World/Ashport.md");
    expect(await node.filesChanged()).toBe(true);
    expect(reads).toBe(before);
  });

  it("leaves a card on a timer to its timer", async () => {
    const node = new VaultFolderNode({ folder: "World", refreshMinutes: 5 });
    await read(node);
    files.get("/v/World/Ashport.md")!.at = 9;
    expect(await node.filesChanged()).toBe(false);
    connectionStore.forget(node.id);
  });

  it("keeps what it read when the vault can't be reached, and says so if asked to read it", async () => {
    const node = new VaultFolderNode({ folder: "World" });
    await read(node);
    there = false;
    await expect(node.filesChanged()).rejects.toThrow(/can't be found/);
    expect(node.data({}).cube).not.toBeNull();
    const asked = new VaultFolderNode({ folder: "World" });
    asked.data({});
    await vi.waitFor(() => expect(connectionStore.getState(asked.id)).toMatchObject({ status: "error", message: expect.stringMatching(/can't be found/) }));
  });

  it("isn't stirred by a note it can't read, nor by looking while it reads", async () => {
    files.set("/v/World/Broken.md", { text: "LOCKED", at: 3 });
    const node = new VaultFolderNode({ folder: "World" });
    node.data({});
    expect(await node.filesChanged()).toBe(false);
    await vi.waitFor(() => expect(connectionStore.getState(node.id).status).toBe("ok"));
    const before = reads;
    expect(await node.filesChanged()).toBe(false);
    expect(reads).toBe(before);
  });
});
