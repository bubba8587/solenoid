// [[B13]] aiInScope
// `node scripts/agent-edit-rig.mjs [--shots <folder>]`: the desktop app and the Claude plugin's launcher together, a
// person on one side and an AI app on the other ([[mcp-server#Trying it whole]]). Linux, with the app built for development
// (`npm run desktop:debug`), `npm run claude-plugin:build` and `npm run build:cli` run, Xvfb and WebKitWebDriver (webkit2gtk-driver).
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
let client;
try {
  const launch = async () => {
    const c = new Client({ name: "rig", version: "1" });
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(repo, "dist-claude-plugin/solenoid/server/launcher.mjs")], env }));
    return c;
  };
  client = await launch();
  const tool = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, { timeout: 100_000 });
    return { refused: !!r.isError, text: r.content.map((c) => c.text).join("\n") };
  };
  const SHOP = 'Price: ValueInputNode label="Price" value="25"\nQty: ValueInputNode label="Quantity" value="4"\nTotal: ArithmeticNode label="Total" op="mul" a<-Price.value b<-Qty.value\nShow: DisplayNode label="To pay" in<-Total.result\n---\n{"v":2}\n';
  const early = await tool("list_graphs");
  check("with no Solenoid ever opened, it says what to do", early.refused && /Install the newest Solenoid/.test(early.text));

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
      })().then((v) => done({ v }), (e) => done({ e: String(e) + " " + String(e && e.stack) }));` });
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

  // The first call asks the person.
  const first = tool("save_graph", { file: "Shop", graph: SHOP });
  await until("the person is asked", "return /Let Claude use Solenoid/.test(confirmStore.get()?.message ?? '')");
  await shot("0-ask");
  await app(`const { answerConfirm } = await at("confirmStore"); answerConfirm(true); return true;`);
  const saved = await first;
  check("the person is asked once, then the graph is made", !saved.refused, saved.text);
  if (!/on screen/.test(saved.text)) await app(`act(); noticeStore.get().find((n) => n.message.includes("Shop")).action.onClick(); return true;`);
  await until("it is on screen", `return !!card("Total")`);
  await wait(2500);
  check("and its file is in the Claude folder", fs.existsSync(file));
  await shot("1-open");

  // What is open, and what is selected.
  await app(`const n = card("Total"); n.selected = true; return true;`);
  const listed = await tool("list_graphs");
  check("it knows which graph is open and what is selected, at once", listed.text.includes("Open in Solenoid now: Shop (selected: Total)"), listed.text.split("\n")[0]);
  const read = await tool("read_graph");
  check("\"this graph\" reads without a name", !read.refused && read.text.includes("Total: ArithmeticNode"));
  await app(`act(); const n = card("Price"); n.value = "26"; n.edited?.(); await processGraph(); return true;`);
  check("an edit made this instant is read, saved or not", /Price: ValueInputNode[^\n]*value="26"/.test((await tool("read_graph")).text));
  await app(`act(); const n = card("Price"); n.value = "25"; n.edited?.(); await processGraph(); return true;`);
  await tool("read_graph");

  // An edit shows on the canvas, as one step.
  const camera = await app("return JSON.stringify(getView().transform)");
  const t0 = Date.now();
  const edit = await tool("edit_graph", { file: "Shop", change: { Price: { value: "30" } }, cards: ['Tax: ArithmeticNode label="Tax" op="mul" a<-Total.result lit:b=0.08'] });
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
  const both = await tool("edit_graph", { file: "Shop", change: { Tax: { "lit:b": 0.1 } } });
  await wait(3500);
  check("both sides' edits stand, on canvas", !both.refused && await app(`return card("Qty").value === "10" && card("Tax").literals.b === 0.1`));
  check("and on file", cardIn("Qty").init.value === "10" && cardIn("Tax").literals.b === 0.1);
  check("with no question asked", await app("return confirmStore.get() === null"));

  // The person deletes the card the edit is about, before it is saved.
  await tool("read_graph");
  const clash = tool("edit_graph", { file: "Shop", change: { Tax: { label: "Sales tax" } } });
  await app(`act(); await getEditor().removeNode(nodeNameStore.byName("Tax")); await processGraph(); const { scheduleAutosave } = await at("persistence"); scheduleAutosave(); return true;`);
  const said = await clash;
  await wait(3500);
  check("a card deleted under an edit stays deleted, with no question", await app(`return !card("Tax") && confirmStore.get() === null`), said.refused ? "refused by the server" : await app("return noticeStore.get().at(-1)?.message"));
  check("on file too", !cardIn("Tax"));
  await shot("3-clash");

  // A graph it makes while the person works is offered, and opens from the notice.
  await tool("save_graph", { file: "Bakery", graph: 'Loaves: ValueInputNode label="Loaves" value="40"\n---\n{"v":2}\n' });
  check("a new graph never takes the screen from the person's own", await app(`return !!card("Total") && noticeStore.get().some((n) => n.message.includes("“Bakery”"))`));
  await app(`act(); noticeStore.get().find((n) => n.message.includes("Bakery")).action.onClick(); return true;`);
  await until("and opens", `return !!card("Loaves")`);
  check("the launcher follows to the graph now open", (await tool("list_graphs")).text.startsWith("Open in Solenoid now: Bakery"));
  const other = await tool("edit_graph", { file: "shop", change: { Price: { label: "Unit price" } } });
  check("a graph that isn't open is edited all the same", !other.refused, other.text.split("\n")[0]);
  await app(`act(); await documentStore.open(documentStore.list().find((d) => d.name === "Shop").id); return true;`);
  await until("and shows it once opened", `return card("Price")?.label === "Unit price"`);
  await wait(1500);
  const undone = await tool("undo_edits");
  check("undo_edits takes its own edits back", !undone.refused && await app(`return card("Price").label === "Price"`), undone.text.split("\n")[0]);

  // The Navigator lists a graph file no document holds, and drops one taken out of Solenoid.
  fs.copyFileSync(file, path.join(graphs, "Copied in.json"));
  const rows = `return [...document.querySelectorAll(".solenoid-files__row")].map((r) => r.textContent + (r.className.includes("--file") ? "*" : "")).join(" | ")`;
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
  fs.mkdirSync(path.join(home, "Private"));
  fs.writeFileSync(path.join(home, "Private/Secret plan.md"), "---\nstatus: hidden\n---\nhi\n");
  fs.symlinkSync(path.join(home, "Private"), path.join(vault, "Linked"));
  check("a link in the vault leads nowhere outside it", !/Secret plan|hidden/.test((await tool("run_graph", { graph: 'T: VaultFolderNode folder="Linked"\n---\n{"v":2}\n' })).text));
  fs.unlinkSync(path.join(vault, "Linked"));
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
  await tool("save_graph", { file: "../../x", graph: 'A: ValueInputNode value="1"\n---\n{"v":2}\n' });
  await wait(2000);
  check("a name can't lead out of the Claude folder", fs.existsSync(path.join(graphs, "x.json")) && !fs.existsSync(path.join(home, "x.json")) && !fs.existsSync(path.join(home, "Documents/x.json")));

  // What the person allowed stays allowed, except for what an edit can reach.
  await app(`act(); const text = JSON.stringify({ v: 2, nodes: [], connections: [] }); await documentStore.newBlank("Claude"); documentStore.rename(documentStore.currentId(), "Trust"); return true;`);
  fs.writeFileSync(path.join(home, "own.txt"), 'Rate: ValueInputNode label="Rate" value="2"\nOther: ValueInputNode label="Other" value="5"\nJs: ScriptNode label="Js" expr="(x) => x * 10" x<-Rate.value\n---\n{"v":2}\n');
  const own = JSON.parse(execFileSync(process.execPath, [path.join(repo, "dist-cli/solenoid.mjs"), "validate", path.join(home, "own.txt"), "--json"], { encoding: "utf8" }));
  await app(`act(); const { loadGraph, scheduleAutosave } = await at("persistence"); await loadGraph(args[0]); act(); documentStore.captureCurrent(); scheduleAutosave(); return true;`, own);
  await wait(4500);
  const trust = "Trust";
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
  await app(`act(); await documentStore.open(documentStore.list().find((d) => d.name === "Shop").id); return true;`);
  await wait(2000);

  // Typing while an edit lands.
  await tool("read_graph");
  await app(`act(); const el = getView().nodeElement(nodeNameStore.byName("Price")).querySelector("input,textarea"); el.focus(); window.__typing = el; const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set; set.call(el, "77"); el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await tool("edit_graph", { file: "Shop", change: { Show: { label: "Due" } } });
  await until("an edit lands while the person types", `return card("Show").label === "Due"`);
  check("the field being typed in keeps its text and the focus", await app(`return document.activeElement === window.__typing && window.__typing.value === "77"`), await app(`const a = document.activeElement; return [window.__typing.value, window.__typing.isConnected, a && a.tagName, a && a.className].join(" ")`));
  await shot("4-typing");
  // What the person does while an edit's own pass waits on a file.
  const folder = path.join(home, "data");
  fs.mkdirSync(folder);
  for (const [f, n] of [["a.csv", 1], ["b.csv", 2]]) fs.writeFileSync(path.join(folder, f), `N\n${n}\n`);
  const during = (name, take) => app(`
    act(); const { settingsStore } = await at("settingsStore"); settingsStore.set("csvFolder", args[0]);
    documentStore.addGraph({ v: 2, nodes: [{ id: "File", name: "File", type: "LocalFileNode", x: 0, y: 0, init: { fileName: "a.csv" } }, { id: "Typed", name: "Typed", type: "ValueInputNode", x: 400, y: 0, init: { value: "1" } }], connections: [] }, args[1], "Claude");
    const id = documentStore.list().find((d) => d.name === args[1]).id;
    await documentStore.open(id); await new Promise((r) => setTimeout(r, 1500));
    documentStore.captureCurrent({ keepDrafts: true });
    const next = structuredClone(documentStore.graphOf(id)); next.nodes.find((n) => n.id === "File").init.fileName = "b.csv";
    const f = await at("fileBridge"); let slow = 0;
    const late = (read) => async (...a) => { slow++; await new Promise((r) => setTimeout(r, 300)); f.setFsProvider(null); const p = read(...a); f.setFsProvider(held); return p; };
    const now = (read) => (...a) => { f.setFsProvider(null); const p = read(...a); f.setFsProvider(held); return p; };
    const held = { readBinary: late(f.readBinaryFilePath), readTextFile: late(f.readTextFilePath), exists: now(f.pathExists), stat: now(f.statPath), readDir: now(f.readDirPath), join: now(f.joinPath), dirname: now(f.dirOfPath) };
    f.setFsProvider(held);
    const taken = args[2] === "takeEdit" ? documentStore.takeEdit(id, next) : documentStore.takeFile(id, next, documentStore.fileWork().find((d) => d.id === id).fileStamp); let done = false; void taken.then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 150));
    const midway = !done; const n = card("Typed"); n.value = "99"; n.edited?.(); void processGraph();
    await taken; f.setFsProvider(null); await new Promise((r) => setTimeout(r, 300));
    documentStore.captureCurrent({ keepDrafts: true });
    let unsaved = true;
    for (let i = 0; i < 40 && unsaved; i++) { await new Promise((r) => setTimeout(r, 100)); const at = documentStore.fileWork().find((d) => d.id === id).filePath; unsaved = !/"value":\\s*"99"/.test(await f.readTextFilePath(at).catch(() => "")); }
    const saved = documentStore.graphOf(id).nodes.find((n) => n.id === "Typed").init.value, typed = card("Typed").value, file = card("File").fileName;
    await flowHistory.undo(); const back = [card("Typed").value, card("File").fileName];
    await flowHistory.undo(); return JSON.stringify({ written: !unsaved, slow: slow > 0, midway, typed, file, saved, back, first: [card("Typed").value, card("File").fileName] });`, folder, name, take);
  for (const [name, take, what] of [["Slow", "takeEdit", "an edit"], ["Slower", "takeFile", "a changed file"]]) {
    const got = await during(name, take);
    check(`a value typed while ${what} waits on a read stays, as a step of its own, and reaches the file`, got === '{"written":true,"slow":true,"midway":true,"typed":"99","file":"b.csv","saved":"99","back":["1","b.csv"],"first":["1","a.csv"]}', got);
  }

  // A file the person can read and the AI app may not, under a name the demo vault has too.
  fs.writeFileSync(path.join(folder, "expenses.csv"), "Mine\n7\n");
  await tool("save_graph", { file: "Files", graph: 'Mine: LocalFileNode fileName="expenses.csv"\n---\n{"v":2}\n' });
  await app(`act(); await documentStore.open(documentStore.list().find((d) => d.name === "Files").id); return true;`);
  await until("the file is on screen", `return card("Mine")?.cachedResult?.columns?.[0]?.name === "Mine"`);
  const unread = await tool("run_graph");
  check("a folder not allowed is never the demo vault, and the card isn't called broken", !/Home Depot|vendor/.test(unread.text) && /Mine \(the person hasn't allowed Claude to read the data folder/.test(unread.text) && /own screen Mine has its data/.test(unread.text), unread.text.split("\n").slice(0, 3).join(" / "));
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeReadsData", true); return true;`);
  const allowedRead = await tool("run_graph");
  check("and once allowed it reads the person's own file", /"Mine":\s*7/.test(allowedRead.text) && !/Not run/.test(allowedRead.text), allowedRead.text.replace(/\s+/g, " "));
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeReadsData", false); return true;`);

  // A card that goes online has its answer on screen, and a run takes it while it is asked the same thing.
  await tool("save_graph", { file: "Online", graph: 'Town: ValueInputNode op="string" value="Boise"\nPlace: GeocodeNode place<-Town.value\nLat: GetColumnNode str:name="Lat" frame<-Place.found\n---\n{"v":2}\n' });
  const found = await app(`act(); await documentStore.open(documentStore.list().find((d) => d.name === "Online").id); await new Promise((r) => setTimeout(r, 1200));
    const { docMetaStore } = await at("docMetaStore"); const { connectionStore } = await at("connectionStore");
    const n = card("Place"); n.data = () => ({ found: { __frame: true, columns: [{ name: "Place", type: "string", values: ["Boise"] }, { name: "Lat", type: "number", values: [43.6] }] } });
    connectionStore.setState(n.id, { status: "ok" }); await processGraph(n.id); return JSON.stringify(card("Lat").cachedResult ?? null);`);
  const online = await tool("run_graph", { out: ["Place", "Lat"] });
  check("a run takes an online card's answer from the screen", /43\.6/.test(online.text) && !/Not run/.test(online.text), `${found} ${online.text.replace(/\s+/g, " ").slice(0, 200)}`);
  const moved = await tool("edit_graph", { change: { Town: { value: "Paris" } } });
  check("but never for another question", /Not run: Place/.test(moved.text) && !/→ .*43\.6/.test(moved.text), moved.text.replace(/\s+/g, " ").slice(0, 260));

  // A run of edits comes back whole, though its new cards were measured between them.
  await tool("save_graph", { file: "Runs", graph: SHOP });
  await app(`act(); await documentStore.open(documentStore.list().find((d) => d.name === "Runs").id); return true;`);
  await wait(1000);
  await tool("edit_graph", { cards: ['Tax: ArithmeticNode op="mul" a<-Total.result lit:b=0.08'] }); await wait(1500);
  await tool("edit_graph", { cards: ['Tip: ArithmeticNode op="mul" a<-Total.result lit:b=0.2'] }); await wait(1500);
  await tool("undo_edits");
  check("undo_edits takes the whole run back", await app(`return !card("Tax") && !card("Tip") && !!card("Total")`));

  // Two graphs of one name, one of them a file no document holds; and two calls at once naming it.
  const plan = (n) => `P: ValueInputNode value="${n}"\n---\n{"v":2}\n`;
  await tool("save_graph", { file: "Q1/Plan", graph: plan(1) }); await wait(2500);
  fs.writeFileSync(path.join(graphs, "Plan.json"), fs.readFileSync(path.join(graphs, "Q1/Plan.json"), "utf8").replace('"value":"1"', '"value":"7"').replace('"value": "1"', '"value": "7"'));
  await until("the file is seen", `const { diskFiles } = await at("diskFiles"); return diskFiles.list().some((f) => f.name === "Plan")`, 12000);
  const plans = await Promise.all([tool("read_graph", { file: "Claude/Plan" }), tool("read_graph", { file: "Plan" })]);
  check("the nearer name is the one meant, and two calls at once share it", plans.every((r) => /value="7"/.test(r.text)) && await app(`return documentStore.list().filter((d) => d.name.startsWith("Plan")).length === 2`), plans.map((r) => r.text.split("\n")[0]).join(" | "));

  // The person moves the document out of reach, or turns Claude off, while an edit is worked out.
  await app(`const { runAgentJob } = await at("agent/agentEngine"); void runAgentJob({ do: "formula", formula: "SUM(MAP(SEQUENCE(1500), LAMBDA(a, SUM(MAP(SEQUENCE(1500), LAMBDA(b, SQRT(a*b)))))))" }); return true;`);
  const late = tool("edit_graph", { change: { Price: { value: "77" } } });
  await wait(60);
  await app(`act(); const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeConnects", "off"); return true;`);
  const lateAnswer = await late;
  check("an edit under way when Claude is turned off doesn't land", lateAnswer.refused && await app(`return card("Price").value === "25"`), lateAnswer.text.split("\n")[0]);

  // The question waits for a dialog the person has open, and outlives one put over it.
  await app(`const { settingsStore } = await at("settingsStore"); settingsStore.set("claudeConnects", "ask"); const { requestConfirm } = await at("confirmStore"); window.__own = "open"; void requestConfirm("Mine?").then((v) => { window.__own = v; }); return true;`);
  const asked = tool("list_graphs"); await wait(500);
  const waits = await app(`return confirmStore.get().message + window.__own`);
  await app(`const { answerConfirm, requestConfirm } = await at("confirmStore"); answerConfirm(true); await new Promise((r) => setTimeout(r, 50)); void requestConfirm("Another?"); return true;`);
  const over = await app(`return [window.__own, confirmStore.get().message].join()`);
  await app(`const { answerConfirm } = await at("confirmStore"); answerConfirm(false); await new Promise((r) => setTimeout(r, 50)); answerConfirm(true); return true;`);
  check("its question never answers another, nor another it", waits === "Mine?open" && over === "true,Another?" && !(await asked).refused, `${waits} / ${over}`);

  // A graph that never ends stops, and the window never stutters.
  const slow = client.callTool({ name: "calculate", arguments: { formula: "SUM(MAP(SEQUENCE(30000), LAMBDA(a, SUM(MAP(SEQUENCE(30000), LAMBDA(b, SQRT(a*b)))))))" } }, { timeout: 2500 }).catch(() => "stopped");
  await wait(600);
  const gap = await app(`let worst = 0, last = performance.now(); const until = last + 1200; await new Promise((done) => { const tick = () => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; n < until ? setTimeout(tick, 4) : done(); }; tick(); }); return Math.round(worst);`);
  await slow;
  check("a runaway formula leaves the window free", gap < 150, `longest gap ${gap} ms`);
  const t1 = Date.now(), sum = await tool("calculate", { formula: "1+1" });
  check("and the next question is answered", sum.text === "2", `${Date.now() - t1} ms`);

  // With Solenoid closed, the next call opens it.
  await wd("DELETE", session); session = null;
  await wait(1500);
  const t2 = Date.now(), opened = await tool("list_graphs");
  check("a call with Solenoid closed opens it", !opened.refused && /Shop/.test(opened.text), `${Date.now() - t2} ms`);
  await client.close(); client = await launch();
  check("a second launcher finds it open", !(await tool("list_graphs")).refused);
  if (process.argv.includes("--logs")) console.log((await app("return window.__logs")).filter((l) => /undo (delta|total)/.test(l)).join("\n").slice(0, 6000));
} catch (e) { check("the rig ran", false, e.stack); } finally {
  await client?.close().catch(() => {});
  if (session) await wd("DELETE", session).catch(() => {});
  try { process.kill(JSON.parse(fs.readFileSync(path.join(home, ".local/share/com.solenoid.app/agent.json"), "utf8")).pid); } catch { /* it closed with the session */ }
  for (const p of started.reverse()) p.kill();
  await wait(1000);
  try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } catch { console.log(`left behind: ${home}`); }
}
console.log(`${results.filter(Boolean).length} of ${results.length}`);
process.exitCode = results.every(Boolean) ? 0 : 1;
