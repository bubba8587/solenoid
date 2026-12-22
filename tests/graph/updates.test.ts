// [[B2]] webTryDesktopFull, [[desktop-updates#Tracks]], [[desktop-updates#Finding one]], [[desktop-updates#Putting it in place]]
import { beforeEach, describe, expect, it, vi } from "vitest";

const shell = vi.hoisted(() => ({ builtAs: null as string | null, found: null as null | { version: string; page: string; installs: boolean }, fail: "", calls: [] as string[] }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: { previews?: boolean }) => {
    shell.calls.push(cmd === "update_check" ? `${cmd}:${args?.previews}` : cmd);
    if (cmd === "built_as") return shell.builtAs;
    if (shell.fail && cmd !== "built_as") throw shell.fail;
    return cmd === "update_check" ? shell.found : undefined;
  },
}));
vi.mock("../../src/graph/fileBridge", () => ({ openExternal: async (url: string) => { shell.calls.push(url); } }));
vi.mock("../../src/graph/documentStore", () => ({ documentStore: { captureCurrent: () => true, fileWork: () => [{ id: "a" }] } }));
vi.mock("../../src/graph/desktopDocs", () => ({ diskBacked: () => true, flushToFiles: async (ids: string[]) => { shell.calls.push(`flush:${ids}`); } }));

async function start(builtAs: string | null) {
  vi.resetModules();
  shell.builtAs = builtAs;
  const { startUpdates, checkForUpdates } = await import("../../src/graph/updates");
  const { settingsStore, initSettings } = await import("../../src/graph/settingsStore");
  const { noticeStore } = await import("../../src/graph/noticeStore");
  initSettings();
  await startUpdates();
  shell.calls.length = 0;
  return { checkForUpdates, settingsStore, last: () => noticeStore.get().slice(-1)[0] };
}

const saved = new Map<string, string>();
beforeEach(() => {
  vi.useFakeTimers();
  saved.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v), removeItem: (k: string) => void saved.delete(k) });
  Object.assign(shell, { found: null, fail: "", calls: [] });
});

describe("the desktop app's updates", () => {
  it("starts on the track the build came from, and keeps the one picked", async () => {
    const preview = await start("1.7-preview.6");
    expect(preview.settingsStore.get("updateTrack")).toBe("preview");
    await preview.checkForUpdates();
    expect(shell.calls).toEqual(["update_check:true"]);
    preview.settingsStore.set("updateTrack", "main");
    expect((await start("1.7-preview.7")).settingsStore.get("updateTrack")).toBe("main");
    saved.clear();
    expect((await start("1.7.0")).settingsStore.get("updateTrack")).toBe("main");
  });

  it("names a release once by itself, and every time it is asked", async () => {
    const { checkForUpdates, last } = await start("1.6.1");
    shell.found = { version: "1.7.0", page: "https://example.com", installs: true };
    await checkForUpdates(true);
    const first = last()!;
    expect(first.message).toContain("1.7.0");
    await checkForUpdates(true);
    expect(last()!.id).toBe(first.id);
    await checkForUpdates();
    expect(last()!.id).not.toBe(first.id);
  });

  it("says nothing by itself when the check fails, and why when asked", async () => {
    const { checkForUpdates, last } = await start("1.6.1");
    shell.fail = "GitHub can't be reached";
    await checkForUpdates(true);
    expect(last()).toBeUndefined();
    await checkForUpdates();
    expect(last()!.message).toContain("GitHub can't be reached");
  });

  it("never asks for a build that isn't a release", async () => {
    const { checkForUpdates, last } = await start(null);
    await checkForUpdates();
    expect(shell.calls).toEqual([]);
    expect(last()!.action?.label).toBe("Releases");
  });

  it("writes every file before it restarts into the new one", async () => {
    const { checkForUpdates, last } = await start("1.6.1");
    shell.found = { version: "1.7.0", page: "https://example.com", installs: true };
    await checkForUpdates();
    last()!.action!.onClick();
    await vi.waitFor(() => expect(last()!.action?.label).toBe("Restart Now"));
    last()!.action!.onClick();
    await vi.waitFor(() => expect(shell.calls).toEqual(["update_check:false", "update_install", "flush:a", "update_restart"]));
  });
});
