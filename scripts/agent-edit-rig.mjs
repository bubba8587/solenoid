// [[B13]] aiInScope
// `node scripts/agent-edit-rig.mjs [--shots <folder>]`: the desktop app and the MCP server on one graph file, a person
// on one side and an AI app on the other ([[mcp-server#Trying it whole]]). Linux, with the app built for development
// (`npm run desktop:debug`), `npm run build:cli` run, Xvfb and WebKitWebDriver (webkit2gtk-driver).
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const repo = path.resolve(import.meta.dirname, "..");
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "solenoid-rig-"));
const graphs = path.join(home, "Documents/Solenoid/Claude");
fs.mkdirSync(graphs, { recursive: true });
// Fresh: after an edit the running server hands out second copies of the modules it changed.
execFileSync(process.execPath, [path.join(repo, "scripts/dev-up.mjs"), "--restart"]);

const display = ":97";
const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_DATA_HOME: `${home}/.local/share`, XDG_CACHE_HOME: `${home}/.cache`, DISPLAY: display, TAURI_AUTOMATION: "true", TAURI_WEBVIEW_AUTOMATION: "true", WEBKIT_DISABLE_COMPOSITING_MODE: "1", GDK_BACKEND: "x11", no_proxy: "localhost,127.0.0.1", NO_PROXY: "localhost,127.0.0.1" };
const started = [spawn("Xvfb", [display, "-screen", "0", "1600x1000x24"], { stdio: "ignore" })];
await wait(1000);
started.push(spawn("WebKitWebDriver", ["--port=4455"], { env, stdio: "ignore" }));
await wait(1000);

const wd = async (method, url, body) => {
  const r = await fetch(`http://127.0.0.1:4455${url}`, { method, body: body && JSON.stringify(body) });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
};
const results = [];
const check = (what, ok, more = "") => { results.push(ok); console.log(`${ok ? "ok  " : "FAIL"} ${what}${more ? `  (${more})` : ""}`); };

let session;
const client = new Client({ name: "rig", version: "1" });
try {
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(repo, "dist-cli/solenoid.mjs"), "mcp", "--graphs", graphs, "--access", path.join(home, "Documents/Solenoid/Claude access.json")], env }));
  const tool = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { refused: !!r.isError, text: r.content.map((c) => c.text).join("\n") };
  };
  await tool("save_graph", { file: "Shop", graph: 'Price: ValueInputNode label="Price" value="25"\nQty: ValueInputNode label="Quantity" value="4"\nTotal: ArithmeticNode label="Total" op="mul" a<-Price.value b<-Qty.value\nShow: DisplayNode label="To pay" in<-Total.result\n---\n{"v":2}\n' });

  const { sessionId } = await wd("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: path.join(repo, "src-tauri/target/debug/solenoid"), args: [] } } } });
  session = `/session/${sessionId}`;
  await wd("POST", `${session}/timeouts`, { script: 60000 });
  /** Runs `body` in the app with its modules at hand: the same ones the canvas uses. */
  const app = async (body, ...args) => {
    const r = await wd("POST", `${session}/execute/async`, { args, script: `
      const done = arguments[arguments.length - 1], args = [...arguments].slice(0, -1);
      (async () => {
        const at = (m) => import("/src/graph/" + m + ".ts");
        const [{ documentStore }, { getEditor, getView, processGraph }, { serializeGraph }, { nodeNameStore }, { noticeStore }, { flowHistory }, { confirmStore }] = await Promise.all(["documentStore", "process", "persistence", "nodeNameStore", "noticeStore", "flow/flowHistory", "confirmStore"].map(at));
        const card = (name) => getEditor().getNode(nodeNameStore.byName(name) ?? "");
        const g = () => serializeGraph(), names = () => g().nodes.map((n) => n.id).sort().join();
        /** A person did what follows: the app counts a change as theirs only after a press or a key. */
        const act = () => window.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        return await (async (...args) => { ${body} })(...args);
      })().then((v) => done({ v }), (e) => done({ e: String(e && e.stack || e) }));` });
    if (r.e) throw new Error(r.e);
    return r.v;
  };
  const until = async (what, body, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await app(body)) return Date.now() - t0; await wait(100); }
    check(what, false, `not within ${ms} ms`);
    return null;
  };
  const shot = async (name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from(await wd("GET", `${session}/screenshot`), "base64")); } };
  for (let i = 0; ; i++) { try { if (await app("return !!getEditor() && !!documentStore.currentId()")) break; } catch { /* still starting */ } if (i > 100) throw new Error("the app didn't start"); await wait(500); }
  await app(`globalThis.__solenoidPerf = true; window.__logs = []; for (const k of ["log", "warn", "error"]) { const was = console[k]; console[k] = (...a) => { window.__logs.push(a.map(String).join(" ")); was(...a); }; } return true;`);
  await wait(1500);

  const file = path.join(graphs, "Shop.json");
  const inFile = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const cardIn = (name) => inFile().nodes.find((n) => n.id === name);
  await app(`const { importAsDocument } = documentStore; const { stampOf } = await at("desktopDocs"); const { readTextFilePath } = await at("fileBridge");
    const text = await readTextFilePath(args[0]); const graph = JSON.parse(text); await documentStore.importAsDocument(graph, "Shop", args[0], undefined, await stampOf(args[0], text, graph)); return true;`.replace("args[0]", "args[0]"), file);
  await wait(1200);
  await shot("1-open");

  // What is open, and what is selected.
  await app(`const n = card("Total"); n.selected = true; return true;`);
  await wait(2000);
  const listed = await tool("list_graphs");
  check("the server knows which graph is open and what is selected", listed.text.includes("Open in Solenoid now: Shop.json (selected: Total)"), listed.text.split("\n")[0]);
  const read = await tool("read_graph");
  check("\"this graph\" reads without a name", !read.refused && read.text.includes("Total: ArithmeticNode"));

  // An edit shows on the canvas, as one step.
  const camera = await app("return JSON.stringify(getView().transform)");
  const t0 = Date.now();
  const edit = await tool("edit_graph", { file: "Shop.json", change: { Price: { value: "30" } }, cards: ['Tax: ArithmeticNode label="Tax" op="mul" a<-Total.result lit:b=0.08'] });
  const answered = Date.now() - t0;
  await until("the edit reaches the canvas", `return !!card("Tax")`);
  check("the edit reaches the canvas", true, `answered in ${answered} ms, on screen at ${Date.now() - t0} ms`);
  check("the edit says what moved", /Total: 100 → 120/.test(edit.text) && /Tax: 9\.6/.test(edit.text), edit.text.replace(/\n+/g, " / "));
  await shot("2-edited");
  await wait(1200);
  check("the status bar counts it", /5 nodes/.test(await app(`return document.querySelector("[class*=statusbar]")?.textContent ?? document.body.innerText`)));
  check("the camera stayed", camera === await app("return JSON.stringify(getView().transform)"));
  check("the notice names the cards", /Tax/.test(await app("return noticeStore.get().map((n) => n.message).join(' | ')")), await app("return noticeStore.get().map((n) => n.message).join(' | ')"));
  if (process.argv.includes("--logs")) console.log(await app("return JSON.stringify(flowHistory.records().map((r) => r.label))"));
  await app("act(); await flowHistory.undo(); return true;");
  check("undo takes it back whole", await app(`return !card("Tax") && card("Price").value === "25"`));
  await wait(2500);
  check("and the file follows", !cardIn("Tax") && cardIn("Price").init.value === "25");
  await app("act(); await flowHistory.redo(); return true;");
  await wait(2500);
  check("redo brings it again, on file too", !!cardIn("Tax") && cardIn("Price").init.value === "30");

  // Both at once, on different cards: nobody is asked anything.
  await tool("read_graph");
  await app(`act(); const n = card("Qty"); n.value = "10"; n.edited?.(); await processGraph(); return true;`);
  const both = await tool("edit_graph", { file: "Shop.json", change: { Tax: { "lit:b": 0.1 } } });
  await wait(3500);
  check("both sides' edits stand, on canvas", !both.refused && await app(`return card("Qty").value === "10" && card("Tax").literals.b === 0.1`));
  check("and on file", cardIn("Qty").init.value === "10" && cardIn("Tax").literals.b === 0.1);
  check("with no question asked", await app("return confirmStore.get() === null"));

  // The person deletes the card the edit is about, before it is saved.
  await tool("read_graph");
  const clash = tool("edit_graph", { file: "Shop.json", change: { Tax: { label: "Sales tax" } } });
  await app(`act(); await getEditor().removeNode(nodeNameStore.byName("Tax")); await processGraph(); const { scheduleAutosave } = await at("persistence"); scheduleAutosave(); return true;`);
  const said = await clash;
  await wait(3500);
  check("a card deleted under an edit stays deleted, with no question", await app(`return !card("Tax") && confirmStore.get() === null`), said.refused ? "refused by the server" : await app("return noticeStore.get().at(-1)?.message"));
  check("on file too", !cardIn("Tax"));
  await shot("3-clash");

  // A graph the AI app saves is offered, and opens from the notice.
  await tool("save_graph", { file: "Bakery", graph: 'Loaves: ValueInputNode label="Loaves" value="40"\n---\n{"v":2}\n' });
  await until("a new graph is offered", `return noticeStore.get().some((n) => n.message.includes("“Bakery” is new"))`);
  await app(`act(); noticeStore.get().find((n) => n.message.includes("Bakery")).action.onClick(); return true;`);
  await until("and opens", `return !!card("Loaves")`);
  check("a new graph is offered and opens from the notice", (await app(`return documentStore.fileWork().find((d) => d.id === documentStore.currentId()).filePath`)).endsWith("Bakery.json"));
  await app(`act(); await documentStore.open(documentStore.documentAt(args[0]).id); return true;`, file);
  await wait(2500);
  check("the server follows to the graph now open", (await tool("list_graphs")).text.startsWith("Open in Solenoid now: Shop.json"));

  // The Navigator lists a graph file no document holds, and drops one taken out of Solenoid.
  fs.copyFileSync(file, path.join(graphs, "Copied in.json"));
  const rows = `return [...document.querySelectorAll(".solenoid-files__row")].map((r) => r.textContent + (r.className.includes("--file") ? "*" : "")).join(" | ")`;
  await app(`const { settingsStore } = await at("settingsStore"); return settingsStore.get("docsFolder");`);
  await until("a file copied in is listed", `const { diskFiles } = await at("diskFiles"); return diskFiles.list().some((f) => f.name === "Copied in" && f.folder === "Claude")`, 10000);
  check("the Navigator lists a file no document holds", await app(`const { diskFiles } = await at("diskFiles"); return diskFiles.list().map((f) => f.folder + "/" + f.name).join() === "Claude/Copied in"`), await app(rows));

  // The vault is read only once the person allows it.
  const vault = path.join(home, "Notes");
  fs.mkdirSync(path.join(vault, "Tasks"), { recursive: true });
  fs.writeFileSync(path.join(vault, "Tasks/Buy flour.md"), "---\nstatus: open\n---\nhi\n");
  const readsVault = async () => (await tool("run_graph", { graph: 'T: VaultFolderNode folder="Tasks"\n---\n{"v":2}\n' })).text.includes("Buy flour");
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("obsidianVault", args[0]); return true;`, vault);
  await wait(1500);
  check("the vault can't be read until it is allowed", !(await readsVault()));
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeReadsVault", true); return true;`);
  await wait(1800);
  check("and can once it is", await readsVault());
  if (shots) {
    const press = (label) => app(`act(); const b = [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.title ?? "").includes(args[0])); b?.click(); return !!b;`, label);
    await press("Navigator"); await wait(700); await shot("5-navigator");
    await press("Settings"); await wait(700);
    await app(`[...document.querySelectorAll(".solenoid-settings__section-title")].find((t) => t.textContent === "Claude")?.scrollIntoView({ block: "center" }); return true;`);
    await wait(300); await shot("6-settings");
    await app(`document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return true;`);
  }
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeReadsVault", false); return true;`);
  await wait(1800);
  check("and can't again after", !(await readsVault()));
  check("no tool writes where the app and server keep their own", (await tool("save_graph", { file: "_Solenoid./x.json", graph: 'A: ValueInputNode value="1"\n---\n{"v":2}\n' })).refused);

  // What the person allowed stays allowed, except for what an edit can reach.
  await app(`act(); const text = JSON.stringify({ v: 2, nodes: [], connections: [] }); await documentStore.newBlank("Claude"); documentStore.rename(documentStore.currentId(), "Trust"); return true;`);
  fs.writeFileSync(path.join(home, "own.txt"), 'Rate: ValueInputNode label="Rate" value="2"\nOther: ValueInputNode label="Other" value="5"\nJs: ScriptNode label="Js" expr="(x) => x * 10" x<-Rate.value\n---\n{"v":2}\n');
  const own = JSON.parse(execFileSync(process.execPath, [path.join(repo, "dist-cli/solenoid.mjs"), "validate", path.join(home, "own.txt"), "--json"], { encoding: "utf8" }));
  await app(`act(); const { loadGraph, scheduleAutosave } = await at("persistence"); await loadGraph(args[0]); act(); documentStore.captureCurrent(); scheduleAutosave(); return true;`, own);
  await wait(4500);
  const trust = path.relative(graphs, await app(`return documentStore.fileWork().find((d) => d.id === documentStore.currentId()).filePath`));
  const js = `const v = card("Js"); return [String(v.cachedResult), (await at("scriptGate")).scriptGate.waiting(v.id)].join()`;
  check("the person's own script runs", (await app(js)) === "20,false", await app(js));
  await tool("read_graph", { file: trust });
  await tool("edit_graph", { file: trust, change: { Other: { value: "6" } } });
  await until("an edit elsewhere lands", `return card("Other").value === "6"`);
  await wait(800);
  check("an edit elsewhere leaves the script running", (await app(js)) === "20,false" && !(await app(`return (await at("docMetaStore")).docMetaStore.isForeign()`)), await app(js));
  await tool("edit_graph", { file: trust, change: { Rate: { value: "3" } } });
  await until("an edit upstream lands", `return card("Rate").value === "3"`);
  await wait(1200);
  check("an edit the script reads makes it ask first", (await app(js)).endsWith(",true") && !(await app(js)).startsWith("30"), await app(js));
  await app(`act(); await flowHistory.undo(); return true;`);
  await wait(1500);
  check("undo gives it back its trust", (await app(js)) === "20,false", await app(js));
  await app(`act(); await documentStore.open(documentStore.documentAt(args[0]).id); return true;`, file);
  await wait(2000);

  // Typing while an edit lands.
  await tool("read_graph");
  await app(`act(); const el = getView().nodeElement(nodeNameStore.byName("Price")).querySelector("input,textarea"); el.focus(); window.__typing = el; const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set; set.call(el, "77"); el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await tool("edit_graph", { file: "Shop.json", change: { Show: { label: "Due" } } });
  await until("an edit lands while the person types", `return card("Show").label === "Due"`);
  check("the field being typed in keeps its text and the focus", await app(`return document.activeElement === window.__typing && window.__typing.value === "77"`), await app(`const a = document.activeElement; return [window.__typing.value, window.__typing.isConnected, a && a.tagName, a && a.className].join(" ")`));
  await shot("4-typing");
  if (process.argv.includes("--logs")) console.log((await app("return window.__logs")).filter((l) => /undo (delta|total)/.test(l)).join("\n").slice(0, 6000));
} catch (e) { check("the rig ran", false, e.stack); } finally {
  await client.close().catch(() => {});
  if (session) await wd("DELETE", session).catch(() => {});
  for (const p of started.reverse()) p.kill();
  await wait(1000);
  try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { console.log(`left behind: ${home}`); }
}
console.log(`${results.filter(Boolean).length} of ${results.length}`);
process.exitCode = results.every(Boolean) ? 0 : 1;
