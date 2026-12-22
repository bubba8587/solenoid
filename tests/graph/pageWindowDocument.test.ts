// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
import { describe, it, expect, vi, beforeEach } from "vitest";

const said = vi.hoisted(() => [] as string[]);
const doc = vi.hoisted(() => ({ id: "one" }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (cmd: string) => { said.push(cmd); } }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../../src/graph/fileBridge", async (real) => ({ ...(await real<object>()), isDesktop: () => true, isAndroidApp: () => false }));
vi.mock("../../src/graph/documentStore", async (real) => ({ ...(await real<object>()), documentStore: { currentId: () => doc.id } }));

import { GraphEditor } from "../../src/graph/graphEditor";
import { DataflowEngine } from "../../src/graph/dataflowEngine";
import type { Schemes } from "../../src/graph/schemes";
import { setEditorRefs, beginGraphRebuild, endGraphRebuild } from "../../src/graph/process";
import { forgetAllNodes } from "../../src/graph/nodeStoreRegistry";
import { HtmlPageNode } from "../../src/graph/nodes/htmlPage";
import { openPageWindow } from "../../src/graph/pageWindow";

const reload = () => { beginGraphRebuild(); try { forgetAllNodes(); } finally { endGraphRebuild(); } };

beforeEach(async () => {
  doc.id = "one";
  const editor = new GraphEditor<Schemes>();
  setEditorRefs(editor, new DataflowEngine<Schemes>(), {} as never);
  const page = new HtmlPageNode({ fileName: "p.html" });
  await editor.addNode(page as never);
  await openPageWindow(page.id);
  said.length = 0;
});

describe("a page's window when the graph is loaded again", () => {
  it("stays through an undo's reload of the same document", () => {
    reload();
    expect(said).not.toContain("page_window_close");
  });

  it("closes when another document opens", () => {
    doc.id = "two";
    reload();
    expect(said).toContain("page_window_close");
  });
});
