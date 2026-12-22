// [[C132]] workspaceTree, [[workspace-tree#Where the tree comes from]]
// On the desktop every kept document is a file under the Documents folder: autosave writes through to it, a rename or
// move in the tree is one on disk, and a file changed outside the app comes back in.
import { describe, it, expect, vi, beforeEach } from "vitest";

const _mem = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => _mem.get(k) ?? null,
  setItem: (k: string, v: string) => { _mem.set(k, v); },
  removeItem: (k: string) => { _mem.delete(k); },
  clear: () => { _mem.clear(); },
  key: (i: number) => [..._mem.keys()][i] ?? null,
  get length() { return _mem.size; },
};

let clockTick = 1_000_000;
/** Another program writing a file: its text and a new time. */
const outside = (p: string, text: string) => { disk.files.set(p, text); disk.times.set(p, Date.now() + ++clockTick * 1000); };
const disk = { files: new Map<string, string>(), times: new Map<string, number>(), refuse: false, dirs: new Set<string>(), fail: false, onCheck: null as null | ((path: string) => boolean) };
vi.mock("../../src/graph/fileBridge", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/fileBridge")>()),
  isDesktop: () => true,
  isAndroidApp: () => false,
  documentsDir: async () => "/home/u/Documents",
  joinPath: async (...parts: string[]) => parts.join("/"),
  ensureDir: async (p: string) => { disk.dirs.add(p); },
  dirOfPath: async (p: string) => p.slice(0, p.lastIndexOf("/")),
  pathExists: async (p: string) => { if (disk.onCheck?.(p)) disk.onCheck = null; return disk.files.has(p) || [...disk.files.keys()].some((f) => f.startsWith(`${p}/`)); },
  fileTime: async (p: string) => disk.times.get(p) ?? null,
  readTextFilePath: async (p: string) => { const t = disk.files.get(p); if (t === undefined) throw new Error("gone"); return t; },
  readBinaryFilePath: async (p: string) => new TextEncoder().encode(disk.files.get(p)!),
  writeBinaryFilePath: async (p: string, b: Uint8Array) => { disk.files.set(p, new TextDecoder().decode(b)); },
  renamePath: async (a: string, b: string) => {
    if (disk.refuse) throw new Error("in use");
    disk.files.set(b, disk.files.get(a)!); disk.times.set(b, disk.times.get(a)!); disk.files.delete(a); disk.times.delete(a);
  },
  moveFolderOnDisk: async (root: string, from: string, to: string) => {
    if (disk.refuse) throw new Error("in use");
    for (const [p, t] of [...disk.files]) if (p.startsWith(`${root}/${from}/`)) { disk.files.delete(p); disk.files.set(`${root}/${to}/${p.slice(`${root}/${from}/`.length)}`, t); }
  },
  writeTextFilePath: async (p: string, text: string) => {
    if (disk.fail) throw new Error("read-only");
    disk.files.set(p, text);
    disk.times.set(p, ++clockTick);
  },
}));
const live: { g: unknown } = { g: { version: 1, nodes: [], connections: [] } };
vi.mock("../../src/graph/persistence", async (orig) => ({
  ...(await orig<typeof import("../../src/graph/persistence")>()),
  serializeGraph: () => live.g,
  loadGraph: async (g: unknown) => { live.g = g; return true; },
}));

const { documentStore } = await import("../../src/graph/documentStore");
const { settingsStore } = await import("../../src/graph/settingsStore");
const { noticeStore } = await import("../../src/graph/noticeStore");
const { confirmStore, answerConfirm, dismissConfirm } = await import("../../src/graph/confirmStore");
const { CURRENT_SAVE_VERSION } = await import("../../src/graph/persistenceCore");
const { syncFiles, fileStem, checkFiles, renameDocument, moveDocument, renameFolder, flushToFiles } = await import("../../src/graph/desktopDocs");

const fileOf = (name: string) => documentStore.fileWork().find((d) => d.name === name)?.filePath;

beforeEach(() => { live.g = { version: 1, nodes: [], connections: [] }; disk.times.clear(); disk.refuse = false; disk.files.clear(); disk.dirs.clear(); disk.fail = false; disk.onCheck = null; });

describe("every kept desktop document is a file", () => {
  it("a document gets <Documents>/Solenoid/<folder>/<name>.json, numbered past a taken name, and the setting keeps the root", async () => {
    settingsStore.set("docsFolder", "");
    documentStore.saveAs("Budget");
    disk.files.set("/home/u/Documents/Solenoid/Untitled.json", "{}");
    documentStore.saveAs("Untitled");
    await syncFiles();
    expect(fileOf("Budget")).toBe("/home/u/Documents/Solenoid/Budget.json");
    expect(fileOf("Untitled")).toBe("/home/u/Documents/Solenoid/Untitled 2.json");
    expect(settingsStore.get("docsFolder")).toBe("/home/u/Documents/Solenoid");
    expect(JSON.parse(disk.files.get("/home/u/Documents/Solenoid/Budget.json")!).savedAt).toBeTypeOf("number");
  });

  it("a document in a folder lands in that folder, created", async () => {
    settingsStore.set("docsFolder", "/data/docs");
    documentStore.saveAs("Q3");
    const id = documentStore.fileWork().find((d) => d.name === "Q3")!.id;
    documentStore.moveToFolder(id, "Finance/2026");
    await syncFiles();
    expect(fileOf("Q3")).toBe("/data/docs/Finance/2026/Q3.json");
    expect(disk.dirs.has("/data/docs/Finance/2026")).toBe(true);
  });

  it("an edit writes through once; a document already caught up isn't rewritten", async () => {
    settingsStore.set("docsFolder", "/data/docs");
    documentStore.saveAs("Live");
    await syncFiles();
    const path = fileOf("Live")!;
    disk.files.delete(path);
    await syncFiles();
    expect(disk.files.has(path)).toBe(false);
    const id = documentStore.fileWork().find((d) => d.name === "Live")!.id;
    documentStore.rename(id, "Live");
    documentStore.markFileSaved(id, 0);
    await syncFiles();
    expect(disk.files.has(path)).toBe(true);
  });

  it("an edit made while the pass picks a new document's file name stays unsaved, and goes next pass", async () => {
    settingsStore.set("docsFolder", "/data/docs");
    live.g = { version: 1, nodes: [{ id: "a", type: "ConstantNode", x: 0, y: 0, init: {} }], connections: [] };
    documentStore.saveAs("Fresh");
    const id = documentStore.currentId()!;
    let clock = Date.now() + 10_000;
    const now = vi.spyOn(Date, "now").mockImplementation(() => ++clock);
    try {
      // The edit lands while the pass is still finding the new document a free name.
      disk.onCheck = (path) => {
        if (!path.endsWith("/Fresh.json")) return false;
        live.g = { version: 1, nodes: [{ id: "b", type: "ConstantNode", x: 0, y: 0, init: {} }], connections: [] };
        documentStore.captureCurrent();
        return true;
      };
      await syncFiles();
      const after = documentStore.fileWork().find((d) => d.id === id)!;
      expect(after.updatedAt).toBeGreaterThan(after.fileSavedAt ?? 0);
      await syncFiles();
      expect(disk.files.get(after.filePath!)).toContain('"b"');
    } finally {
      now.mockRestore();
      live.g = { version: 1, nodes: [], connections: [] };
    }
  });

  it("a failed write leaves the document unbound and unsaved", async () => {
    settingsStore.set("docsFolder", "/data/docs");
    documentStore.saveAs("Stuck");
    disk.fail = true;
    await syncFiles();
    expect(fileOf("Stuck")).toBeUndefined();
    disk.fail = false;
    await syncFiles();
    expect(fileOf("Stuck")).toBe("/data/docs/Stuck.json");
  });

  it("an example stays out of the folder until it is kept", async () => {
    settingsStore.set("docsFolder", "/data/docs");
    const before = disk.files.size;
    expect(documentStore.fileWork().every((d) => d.name !== "Getting started")).toBe(true);
    await syncFiles();
    expect([...disk.files.keys()].filter((p) => p.includes("Getting started")).length).toBe(0);
    expect(disk.files.size).toBeGreaterThanOrEqual(before);
  });
});

const graphOf = (...ids: string[]) => ({ v: CURRENT_SAVE_VERSION, nodes: ids.map((id) => ({ id, type: "NoteNode", x: 0, y: 0, init: { label: id } })), connections: [] });
const nodesOf = (text: string) => (JSON.parse(text).nodes as { id: string }[]).map((n) => n.id);
const docCalled = (name: string) => documentStore.fileWork().find((d) => d.name === name)!;
const notices = () => noticeStore.get().map((n) => n.message);
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A saved document named `name`, open, holding one card, and its file. */
async function opened(name: string, folder = ""): Promise<{ id: string; path: string }> {
  settingsStore.set("docsFolder", "/data/docs");
  live.g = graphOf("mine");
  documentStore.saveAs(name);
  const id = documentStore.currentId()!;
  if (folder) documentStore.moveToFolder(id, folder);
  await syncFiles();
  return { id, path: docCalled(name).filePath! };
}
/** The open document edited on the canvas, a moment after its last save. */
function edit(...ids: string[]): void {
  const at = Date.now() + ++clockTick;
  const now = vi.spyOn(Date, "now").mockReturnValue(at);
  live.g = graphOf(...ids);
  documentStore.captureCurrent();
  now.mockRestore();
}

describe("a file changed outside the app ([[workspace-tree#A file changed outside the app]])", () => {
  it("comes in when there are no edits here, on the canvas too, and is never written over", async () => {
    const { id, path } = await opened("Watched");
    outside(path, JSON.stringify(graphOf("theirs", "more")));
    await syncFiles();
    await checkFiles([id]);
    expect(live.g).toMatchObject({ nodes: [{ id: "theirs" }, { id: "more" }] });
    expect(nodesOf(disk.files.get(path)!)).toEqual(["theirs", "more"]);
    expect(notices()).toContain("Reloaded “Watched”: its file changed outside Solenoid.");
    // What comes in is someone else's until the user says otherwise.
    expect(docCalled("Watched").graph.meta?.foreign).toBe(true);
    // And an edit afterwards saves over it as usual, with no question.
    edit("theirs", "more", "again");
    await syncFiles();
    expect(nodesOf(disk.files.get(path)!)).toEqual(["theirs", "more", "again"]);
    expect(confirmStore.get()).toBeNull();
  });

  it("a document that isn't open takes its file's version too", async () => {
    const { id, path } = await opened("Closed");
    await opened("Other");
    outside(path, JSON.stringify(graphOf("theirs")));
    await checkFiles([id]);
    expect(docCalled("Closed").graph.nodes.map((n) => n.id)).toEqual(["theirs"]);
    expect(live.g).toMatchObject({ nodes: [{ id: "mine" }] });
  });

  for (const [choice, file, copy] of [["confirm", ["theirs"], false], ["alt", ["theirs"], true], ["cancel", ["mine", "edit"], false]] as const) {
    it(`edited on both sides, it waits for an answer: ${choice}`, async () => {
      const name = `Both ${choice}`;
      const { path } = await opened(name);
      edit("mine", "edit");
      outside(path, JSON.stringify(graphOf("theirs")));
      await syncFiles();
      expect(nodesOf(disk.files.get(path)!)).toEqual(["theirs"]);
      expect(confirmStore.get()?.message).toContain(name);
      // Nothing is written while the question is up.
      await syncFiles();
      expect(nodesOf(disk.files.get(path)!)).toEqual(["theirs"]);
      answerConfirm(choice);
      await settle(); await settle(); await syncFiles(); await settle();
      await syncFiles();
      expect(nodesOf(disk.files.get(path)!)).toEqual([...file]);
      const kept = docCalled(`${name} (my edits)`);
      expect(!!kept).toBe(copy);
      if (kept) expect(kept.graph.nodes.map((n) => n.id)).toEqual(["mine", "edit"]);
    });
  }

  it("Escape keeps both versions", async () => {
    const { path } = await opened("Escaped");
    edit("mine", "edit");
    outside(path, JSON.stringify(graphOf("theirs")));
    await syncFiles();
    dismissConfirm();
    await settle(); await settle(); await syncFiles();
    expect(docCalled("Escaped (my edits)")).toBeTruthy();
  });

  it("a file touched but not changed asks nothing and loads nothing", async () => {
    const { id, path } = await opened("Touched");
    const before = live.g;
    outside(path, disk.files.get(path)!);
    await checkFiles([id]);
    expect(live.g).toBe(before);
    edit("mine", "edit");
    await syncFiles();
    expect(nodesOf(disk.files.get(path)!)).toEqual(["mine", "edit"]);
  });

  it("a half-written file is left alone and read once it is whole", async () => {
    const { id, path } = await opened("Partial");
    outside(path, '{"v":1,"nodes":[');
    edit("mine", "edit");
    await syncFiles();
    expect(disk.files.get(path)).toBe('{"v":1,"nodes":[');
    expect(notices().some((m) => m.includes("Partial"))).toBe(false);
    // Still not a graph on the next look: said once, with a way to write over it.
    await checkFiles([id]);
    await checkFiles([id]);
    const said = noticeStore.get().filter((n) => n.message.includes("Partial"));
    expect(said.length).toBe(1);
    said[0].action!.onClick();
    await syncFiles();
    expect(nodesOf(disk.files.get(path)!)).toEqual(["mine", "edit"]);
  });
});

describe("a rename or move in the tree is one on disk ([[D103]] folderOnDisk)", () => {
  it("a document's file takes its new name, and a taken one is numbered", async () => {
    const { id, path } = await opened("Old");
    disk.files.set("/data/docs/New.json", "someone else's");
    await renameDocument(id, "New");
    expect(disk.files.has(path)).toBe(false);
    expect(docCalled("New").filePath).toBe("/data/docs/New 2.json");
    expect(disk.files.get("/data/docs/New.json")).toBe("someone else's");
  });

  it("a file the disk won't move leaves the row as it was, and says so", async () => {
    await opened("Kept", "Shut");
    const { id, path } = await opened("Locked");
    disk.refuse = true;
    await renameDocument(id, "Freed");
    expect(docCalled("Locked").filePath).toBe(path);
    expect(notices()).toContain("Couldn't move the file for “Locked”: in use");
    expect(await renameFolder("Shut", "Open")).toBe("Shut");
    expect(docCalled("Kept")).toMatchObject({ folder: "Shut", filePath: "/data/docs/Shut/Kept.json" });
  });

  it("a file outside the Documents folder keeps its name and place", async () => {
    const { id } = await opened("Elsewhere");
    documentStore.bindToPath(id, "/desktop/plan.json");
    disk.files.set("/desktop/plan.json", "{}");
    await renameDocument(id, "Renamed");
    await moveDocument(id, "Sub");
    expect(docCalled("Renamed").filePath).toBe("/desktop/plan.json");
  });

  it("a move takes the images beside it along, and won't write over a different one", async () => {
    const { id } = await opened("Pictures");
    live.g = { ...graphOf("mine"), nodes: [{ id: "i", type: "ImageNode", x: 0, y: 0, init: { assetPath: "images/a.png" } }] };
    documentStore.captureCurrent();
    disk.files.set("/data/docs/images/a.png", "A");
    await moveDocument(id, "Trip");
    expect(docCalled("Pictures").filePath).toBe("/data/docs/Trip/Pictures.json");
    expect(disk.files.get("/data/docs/Trip/images/a.png")).toBe("A");
    disk.files.set("/data/docs/Full/images/a.png", "B");
    await moveDocument(id, "Full");
    expect(docCalled("Pictures").folder).toBe("Trip");
    expect(disk.files.get("/data/docs/Full/images/a.png")).toBe("B");
  });

  it("a folder moves whole and its documents follow their files", async () => {
    const { id } = await opened("Inside", "Finance/2026");
    expect(await renameFolder("Finance", "Money")).toBe("Money");
    expect(documentStore.fileWork().find((d) => d.id === id)!.filePath).toBe("/data/docs/Money/2026/Inside.json");
    expect(disk.files.has("/data/docs/Money/2026/Inside.json")).toBe(true);
    expect([...disk.files.keys()].some((p) => p.includes("/Finance/"))).toBe(false);
  });
});

describe("leaving the library", () => {
  it("writes the last edits first, keeps the file, and names a document it couldn't write", async () => {
    const { id, path } = await opened("Leaving");
    edit("mine", "last");
    expect(await flushToFiles([id])).toEqual([]);
    await documentStore.remove(id);
    expect(nodesOf(disk.files.get(path)!)).toEqual(["mine", "last"]);
    const next = await opened("Stubborn");
    edit("mine", "last");
    disk.fail = true;
    expect(await flushToFiles([next.id])).toEqual(["Stubborn"]);
  });
});

describe("fileStem", () => {
  it("keeps a name a file can carry on every system", () => {
    expect(fileStem("Q3: draft/final?")).toBe("Q3 draft final");
    expect(fileStem("plan.json")).toBe("plan");
    expect(fileStem("  ")).toBe("Untitled");
    expect(fileStem("..")).toBe("Untitled");
    expect(fileStem(".plan")).toBe("plan");
    expect(fileStem("notes.")).toBe("notes");
    expect(fileStem("CON")).toBe("CON doc");
    expect(fileStem("nul.txt")).toBe("nul.txt doc");
    expect(fileStem("Console")).toBe("Console");
  });
});
