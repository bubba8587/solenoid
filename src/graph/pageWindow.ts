// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
// An HTML Page in a window of its own (desktop): the one place its scripts run. The window is sealed (`page_window.rs`);
// this side opens it, sends it the page again whenever what it draws changes, and decides where a link it hands back
// goes. Nothing else comes back from it.
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isDesktop, isAndroidApp, openExternal } from "./fileBridge";
import { getOwningEditor } from "./activeGraph";
import { HtmlPageNode } from "./nodes/htmlPage";
import { nodeNameStore } from "./nodeNameStore";
import { cableValueStore } from "./cableValueStore";
import { appThemeStore } from "./appTheme";
import { formatAnnotationStore } from "./formatAnnotationStore";
import { frameFormatStore } from "./frameFormatStore";
import { settingsStore } from "./settingsStore";
import { docMetaStore } from "./docMetaStore";
import { scriptGate, requestScript } from "./scriptGate";
import { networkAllowed } from "./connectionStore";
import { foreignCardStore } from "./foreignCardStore";
import { sanitizeNoteHtml } from "./noteHtml";
import { dirOf, pageLink, withoutScripts } from "./htmlPageText";
import { resolveRefAnnotation } from "./components/inlineRefDisplay";
import { registerNodeForget, registerNodeForgetAll } from "./nodeStoreRegistry";
import { documentStore } from "./documentStore";
import { isGraphRebuilding } from "./process";
import { pushNotice } from "./noticeStore";
import { buildPagePayload, encodePayload } from "./pageWindowPayload";

/** Page windows are the desktop's: a phone has one window. */
export const pageWindowsAvailable = (): boolean => isDesktop() && !isAndroidApp();

interface Shown { id: string; name: string | undefined; sent: string; anchor?: string; net: boolean }

/** Each open window by its label: the page it shows (by name too, so an undo's reload finds it) and what it was last sent. */
const _windows = new Map<string, Shown>();
let _labels = 0;
let _wired = false;
/** The document the open windows belong to. */
let _doc: string | null = null;
let _timer: ReturnType<typeof setTimeout> | undefined;

const idOf = (s: Shown): string => (s.name ? nodeNameStore.byName(s.name) : undefined) ?? s.id;

function pageNode(id: string): HtmlPageNode | undefined {
  const n = getOwningEditor(id)?.getNode(id);
  return n instanceof HtmlPageNode ? n : undefined;
}

/** Whether a page's scripts run in its window: the card runs them, and a document someone else wrote has been let to. */
function runsScripts(node: HtmlPageNode): boolean {
  return node.runScripts && requestScript(node.id, node);
}

/** The app's theme as the window takes it: every variable the app set on its root, and light or dark. */
function theme() {
  const root = document.documentElement;
  const vars: Record<string, string> = {};
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--")) vars[name] = root.style.getPropertyValue(name);
  }
  return { mode: appThemeStore.getMode(), vars };
}

export async function payloadFor(node: HtmlPageNode, anchor?: string): Promise<string> {
  const scripts = runsScripts(node);
  const body = node.render ? (scripts ? withoutScripts(node.render.body) : sanitizeNoteHtml(node.render.body, node.id)) : "";
  const editor = getOwningEditor(node.id);
  const payload = await buildPagePayload(node, {
    body,
    scripts: scripts && node.render ? node.render.scripts : [],
    annotation: (key) => resolveRefAnnotation(node.id, key),
    sourceOf: (key) => editor?.getConnections().find((c) => c.target === node.id && c.targetInput === key)?.source,
    theme: theme(),
  });
  return encodePayload(anchor === undefined ? payload : { ...payload, anchor });
}

let _pushing = false;
let _again = false;

async function pushAll(): Promise<void> {
  if (_pushing) { _again = true; return; }
  _pushing = true;
  try {
    do {
      _again = false;
      for (const [label, shown] of [..._windows]) {
        const node = pageNode(idOf(shown));
        if (!node) continue;
        shown.id = node.id;
        const net = networkAllowed(node.id);
        if (net !== shown.net) {
          shown.net = net;
          await invoke("page_window_open", { label, title: node.label?.trim() || "HTML Page", net, focus: false }).catch(() => {});
        }
        const anchor = shown.anchor;
        const text = await payloadFor(node, anchor);
        // A followed link turned the window to another page meanwhile: that page's push is the next round's.
        if (shown.id !== node.id) { _again = true; continue; }
        if (text === shown.sent && anchor === undefined) continue;
        shown.sent = text;
        if (shown.anchor === anchor) shown.anchor = undefined;
        const alive = await invoke<boolean>("page_window_push", { label, payload: text }).catch(() => false);
        if (!alive) _windows.delete(label);
      }
    } while (_again);
  } finally {
    _pushing = false;
  }
}

function schedule(): void {
  if (_windows.size === 0 || _timer !== undefined) return;
  _timer = setTimeout(() => { _timer = undefined; void pushAll(); }, 30);
}

/** Where a link the window followed goes: a place on another page the graph shows (the window turns to it), or the web
 *  outside the app; a page whose scripts run reaches the web only when its document may. */
function followed(label: string, url: string): void {
  const shown = _windows.get(label);
  const node = shown && pageNode(idOf(shown));
  if (!shown || !node) return;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return; }
  const own = parsed.protocol === "solpage:" || parsed.hostname === "solpage.localhost";
  let href: string;
  try { href = own ? decodeURIComponent(parsed.pathname.replace(/^\/+/, "")) + parsed.hash : url; } catch { return; }
  const link = pageLink(href, own ? dirOf(node.fileName.trim()) : "");
  if (!link) return;
  if ("web" in link) {
    if (runsScripts(node) && !networkAllowed(node.id)) { pushNotice(`The page tried to open ${link.web}; this document has no network`, "warn"); return; }
    void openExternal(link.web);
    return;
  }
  if (!("page" in link)) return;
  const target = getOwningEditor(node.id)?.getNodes().find((n) => n instanceof HtmlPageNode && n.fileName.trim().replace(/\\/g, "/") === link.page);
  if (!target) { pushNotice(`No HTML Page in this graph shows ${link.page}`); return; }
  shown.id = target.id;
  shown.name = nodeNameStore.get(target.id);
  shown.anchor = link.anchor;
  shown.sent = "";
  shown.net = networkAllowed(target.id);
  void invoke("page_window_open", { label, title: (target as HtmlPageNode).label?.trim() || "HTML Page", net: shown.net, focus: false });
  schedule();
}

function wire(): void {
  if (_wired) return;
  _wired = true;
  for (const store of [cableValueStore, appThemeStore, formatAnnotationStore, frameFormatStore, settingsStore, docMetaStore, foreignCardStore, scriptGate]) store.subscribe(schedule);
  void listen<{ label: string; url: string }>("page-window-nav", (e) => followed(e.payload.label, e.payload.url));
  void listen<{ label: string }>("page-window-closed", (e) => { _windows.delete(e.payload.label); });
}

function close(label: string): void {
  _windows.delete(label);
  void invoke("page_window_close", { label });
}

/** Opens the page in its window, or brings that window forward. */
export async function openPageWindow(nodeId: string): Promise<void> {
  const node = pageNode(nodeId);
  if (!node || !pageWindowsAvailable()) return;
  wire();
  _doc = documentStore.currentId();
  const label = [..._windows].find(([, s]) => idOf(s) === nodeId)?.[0] ?? `page-${++_labels}`;
  try {
    await invoke("page_window_open", { label, title: node.label?.trim() || "HTML Page", net: networkAllowed(nodeId), focus: true });
  } catch (e) {
    pushNotice(`Couldn't open the page's window: ${String(e)}`, "warn");
    return;
  }
  const shown = _windows.get(label);
  if (shown) shown.net = networkAllowed(nodeId);
  else _windows.set(label, { id: nodeId, name: nodeNameStore.get(nodeId), sent: "", net: networkAllowed(nodeId) });
  schedule();
}

/** A card gone takes its window; an undo's reload keeps it, its name finding the page again. Another document closes
 *  them all, even one with a page of the same name. */
registerNodeForget((id) => {
  if (isGraphRebuilding()) return;
  for (const [label, s] of [..._windows]) if (idOf(s) === id) close(label);
});
registerNodeForgetAll(() => {
  if (isGraphRebuilding() && documentStore.currentId() === _doc) return;
  for (const label of [..._windows.keys()]) close(label);
});
