// [[B13]] aiInScope, [[mcp-server#The tools]]
// An AI app's calls answered in the app: on the document as it stands on screen, worked out in the worker.
import { requestConfirm } from "../confirmStore";
import { connectionStore } from "../connectionStore";
import { diskBacked, stampOf } from "../desktopDocs";
import { diskFiles, type DiskFile } from "../diskFiles";
import { documentStore } from "../documentStore";
import { sameLanding } from "../flow/flowHistoryDigest";
import { readTextFilePath } from "../fileBridge";
import { nodeNameStore } from "../nodeNameStore";
import { pushNotice } from "../noticeStore";
import { showOutsideChange } from "../outsideChange";
import type { SavedGraph } from "../persistence";
import { getEditor, getEngine } from "../process";
import { LocalFileNode, VaultFolderNode } from "../nodes/connection";
import { ScriptNode } from "../nodes/script";
import { settingsStore } from "../settingsStore";
import { readableFolders, runAgentJob, warmAgentEngine } from "./agentEngine";
import type { AgentReply, Seen } from "./agentWorker";
import type { EditRequest } from "./editGraph";
import { resolveFrameRefs, type LiveCard } from "./runGraph";
import { TOOLS, type ToolAnswer, type ToolInput, type ToolName } from "./tools";

/** The tree folder an AI app keeps to, beside whatever document is open. */
export const AGENT_FOLDER = "Claude";
const MAX_TRIES = 3;

const say = (text: string): ToolAnswer => ({ ok: true, text });
const refuse = (text: string): ToolAnswer => ({ ok: false, text });
const replied = ({ ok, text, notes }: AgentReply): ToolAnswer => ({ ok, text: [...notes, text].filter(Boolean).join("\n\n") });

// ── Which graph ──

interface Place { id: string; name: string; open: boolean; /** In the AI app's folder. */ shared: boolean }
const inFolder = (folder: string): boolean => folder === AGENT_FOLDER || folder.startsWith(`${AGENT_FOLDER}/`);

/** The document open, wherever it is kept, and those in the AI app's folder. */
function places(): Place[] {
  const current = documentStore.currentId();
  const docs = documentStore.list().filter((d) => d.id === current || inFolder(d.folder));
  // An example on screen is no document of the person's yet, but it is what they are looking at.
  if (current && !docs.some((d) => d.id === current)) docs.unshift({ id: current, name: documentStore.currentName(), folder: "", current: true, updatedAt: 0, unsaved: false });
  return docs.map((d) => ({ id: d.id, name: inFolder(d.folder) ? `${d.folder}/${d.name}`.slice(AGENT_FOLDER.length + 1) : d.name, open: d.id === current, shared: inFolder(d.folder) }));
}
const unopened = () => diskFiles.list().filter((f) => inFolder(f.folder)).map((f) => ({ ...f, name: `${f.folder}/${f.name}`.slice(AGENT_FOLDER.length + 1) }));

function openTold(): string {
  const open = places().find((p) => p.open);
  if (!open) return "No graph is open.";
  const selected = (getEditor()?.getNodes() ?? []).filter((n) => (n as { selected?: boolean }).selected === true).map((n) => nodeNameStore.get(n.id)).filter((n) => n !== undefined);
  return `Open in Solenoid now: ${open.name}${selected.length ? ` (selected: ${selected.join(", ")})` : ""}`;
}

const listTold = (): string => {
  const rest = [...places().filter((p) => !p.open).map((p) => p.name), ...unopened().map((f) => f.name)].sort((a, b) => a.localeCompare(b));
  return rest.length ? `In the ${AGENT_FOLDER} folder:\n${rest.join("\n")}` : `No other graphs are in the ${AGENT_FOLDER} folder. The person can move one there in the Navigator to share it.`;
};

/** The graph a person's words name: the one open when they name none; with or without its folder, whatever the case. */
async function placeOf(said: string | undefined): Promise<Place | null> {
  if (!said?.trim()) return places().find((p) => p.open) ?? null;
  const bare = (n: string) => n.replace(/\\/g, "/").replace(/\.json$/i, "").trim().toLowerCase();
  const own = `${AGENT_FOLDER.toLowerCase()}/`, whole = bare(said), inOwn = whole.startsWith(own), want = inOwn ? whole.slice(own.length) : whole;
  const all: (Place | DiskFile)[] = [...places().filter((p) => !inOwn || p.shared), ...unopened()];
  const exact = all.filter((p) => bare(p.name) === want), hits = exact.length ? exact : all.filter((p) => bare(p.name).split("/").pop() === want);
  if (hits.length !== 1) return null;
  const [hit] = hits;
  if (!("path" in hit)) return hit;
  // A file no document holds gets its document, and the canvas stays where it was. Two calls at once share it.
  const adopting = taking.get(hit.path) ?? adopt(hit).finally(() => { taking.delete(hit.path); });
  taking.set(hit.path, adopting);
  const id = await adopting;
  return places().find((p) => p.id === id) ?? null;
}
const taking = new Map<string, Promise<string>>();
async function adopt(file: DiskFile): Promise<string> {
  const text = await readTextFilePath(file.path), graph = JSON.parse(text) as SavedGraph, stamp = await stampOf(file.path, text, graph);
  return documentStore.documentAt(file.path)?.id ?? documentStore.addGraph(graph, file.name.split("/").pop()!, file.folder, { path: file.path, stamp }).id;
}
const unknown = (said: string | undefined): ToolAnswer => refuse(said ? `No one graph here is called "${said}". The one open is reached by leaving file out.\n${openTold()}\n${listTold()}` : openTold());

/** What the document open has worked out that a run may not: the cards that have their data, and what each one that
 *  went online or ran a script was given and answered. A card reading files is named only: its rows are allowed in Settings. */
async function onScreen(p: Place, now: string): Promise<Seen> {
  const editor = getEditor(), engine = getEngine();
  if (!p.open || !editor || !engine) return {};
  const saved = new Map((JSON.parse(now) as SavedGraph).nodes.map((n) => [n.id, n]));
  const seen: Required<Seen> = { onScreen: [], live: [], updating: {} };
  for (const node of editor.getNodes()) {
    const name = nodeNameStore.get(node.id), card = name === undefined ? undefined : saved.get(name);
    const state = connectionStore.getState(node.id);
    if (card && state.status === "loading") seen.updating[card.id] = state.message?.replace(/…$/, "") ?? "";
    if (!card || (state.status !== "ok" && !(node instanceof ScriptNode))) continue;
    if (!(node instanceof ScriptNode)) seen.onScreen.push(card.id);
    if (node instanceof LocalFileNode || node instanceof VaultFolderNode || !engine.isCached(node.id)) continue;
    try {
      const [inputs, outputs] = await Promise.all([engine.fetchInputs(node.id), engine.fetch(node.id)].map(async (v) => resolveFrameRefs(await v)));
      seen.live.push(structuredClone({ card, inputs, outputs }) as LiveCard);
    } catch { /* a pass began, or a value that can't leave the page: the run says the card has no answer */ }
  }
  return seen;
}

/** A document's graph now, edits not yet saved included. */
function textOf(p: Place): string | null {
  if (p.open && !documentStore.captureCurrent({ keepDrafts: true })) return null;
  const graph = documentStore.graphOf(p.id);
  return graph ? JSON.stringify(graph) : null;
}

// ── What was read and written, by document ──

const shown = new Map<string, string>();
/** The graph as the person last had it before a run of edits, and as the last edit left it. */
const edits = new Map<string, { before: string; after: string; undone: boolean }>();

/** Works `ask` out on the document as it stands and puts what it answers there, again if the person changed it
 *  meanwhile. */
async function change(p: Place, verb: string, ask: (now: string) => Omit<EditRequest, "now">, signal: AbortSignal, done: (now: string, after: string) => void): Promise<ToolAnswer> {
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const now = textOf(p);
    if (now === null) return refuse(`Nothing was ${verb}: "${p.name}" can't be read just now.`);
    const reply = await runAgentJob({ do: "edit", onScreen: await onScreen(p, now), request: { ...ask(now), now } }, signal);
    if (!reply.ok || !reply.graph) {
      if (reply.ok || /the person/.test(reply.text)) shown.set(p.id, now);
      return refuse(`Nothing was ${verb}.\n${reply.text}`);
    }
    if (signal.aborted) return refuse(`Nothing was ${verb}: cancelled.`);
    // The person may have opened another, moved this one out of the folder or turned Claude off while it was worked out.
    const still = places().find((q) => q.id === p.id);
    if (!still || settingsStore.get("claudeConnects") !== "on") return refuse(`Nothing was ${verb}: "${p.name}" is no longer open in Solenoid or in the ${AGENT_FOLDER} folder, or the person has turned Claude off.`);
    p = still;
    if (textOf(p) !== now) continue;
    const graph = JSON.parse(reply.graph) as SavedGraph, was = JSON.parse(now) as SavedGraph;
    if (!(await documentStore.takeEdit(p.id, graph))) return refuse(`Nothing was ${verb}: Solenoid is busy with another graph. Try again in a moment.`);
    if (p.open) showOutsideChange(p.name, was, graph, { by: "Claude" });
    const after = textOf(p) ?? reply.graph;
    shown.set(p.id, after);
    done(now, after);
    return replied(reply);
  }
  return refuse(`Nothing was ${verb}: the person is changing "${p.name}" right now. Try again in a moment.`);
}

// ── The tools ──

type Answers = { [T in ToolName]: (input: ToolInput<T>, signal: AbortSignal) => Promise<ToolAnswer> };

const ANSWERS: Answers = {
  async list_graphs() {
    const { vault, data } = readableFolders();
    const may = `Cards can read ${vault ? `the Obsidian vault${data ? " and the data folder" : ", not the data folder"}` : data ? "the data folder, not the Obsidian vault" : "neither the Obsidian vault nor the data folder; the person can allow them under Settings ▸ Claude"}.`;
    return say([openTold(), listTold(), may].join("\n\n"));
  },

  async read_graph({ file, cards }, signal) {
    const p = await placeOf(file), now = p && textOf(p);
    if (!p || now === null) return unknown(file);
    const read = await runAgentJob({ do: "read", graph: now, only: cards?.length ? cards : undefined }, signal);
    if (!read.ok) return replied(read);
    shown.set(p.id, now);
    return say([p.open ? openTold() : `${p.name}, not open`, read.text].join("\n\n"));
  },

  async edit_graph({ file, ask, dry_run, ...asked }, signal) {
    const p = await placeOf(file);
    if (!p) return unknown(file);
    if (dry_run) {
      const now = textOf(p);
      if (now === null) return refuse(`"${p.name}" can't be read just now.`);
      const tried = await runAgentJob({ do: "edit", onScreen: await onScreen(p, now), request: { base: shown.get(p.id) ?? now, now, ...asked, then: ask } }, signal);
      return replied({ ...tried, text: `Nothing was changed: this is ${tried.ok ? "what the edit would do. Send it again without dry_run to make it" : "why the edit would be refused"}.\n\n${tried.text}` });
    }
    const r = await change(p, "saved", (now) => ({ base: shown.get(p.id) ?? now, ...asked, then: ask }), signal, (now, after) => {
      // Ten edits in a row leave one way back: to the graph as the person last had it.
      const last = edits.get(p.id);
      edits.set(p.id, { before: last && !last.undone && sameLanding(JSON.parse(now) as SavedGraph, JSON.parse(last.after) as SavedGraph) ? last.before : now, after, undone: false });
    });
    return r.ok ? say(`${p.name} is changed${places().some((q) => q.id === p.id && q.open) ? ", on screen" : ""}.\n\n${r.text}`) : r;
  },

  async undo_edits({ file }, signal) {
    const p = await placeOf(file), last = p && edits.get(p.id);
    if (!p) return unknown(file);
    if (!last) return refuse(`"${p.name}" has no edits of yours to undo since Solenoid opened.`);
    const r = await change(p, "undone", () => ({ base: last.after, back: last.before }), signal, (now, after) => { edits.set(p.id, { before: now, after, undone: !last.undone }); });
    return r.ok ? say(`${last.undone ? `Your edits to "${p.name}" are back.` : `Your edits to "${p.name}" are undone. Calling this again brings them back.`}\n\n${r.text}`) : r;
  },

  async save_graph({ graph, file }, signal) {
    const checked = await runAgentJob({ do: "check", graph }, signal);
    if (!checked.ok || !checked.graph) return refuse(`Nothing was saved.\n${checked.text}`);
    const parts = file.replace(/\.json$/i, "").split(/[\\/]/).map((s) => s.trim()).filter((s) => s && s !== "." && s !== "..");
    const wanted = parts.pop();
    if (!wanted) return refuse("Give the graph a name.");
    if (parts[0]?.toLowerCase() === AGENT_FOLDER.toLowerCase()) parts.shift();
    if (settingsStore.get("claudeConnects") !== "on") return refuse("Nothing was saved: the person has turned Claude off.");
    const known = new Set([...places().filter((p) => p.shared), ...unopened()].map((p) => p.name.toLowerCase()));
    const taken = (name: string) => known.has([...parts, name].join("/").toLowerCase());
    // A file no document holds has its name too.
    let free = wanted;
    for (let n = 2; taken(free); n++) free = `${wanted} ${n}`;
    const { id, name } = documentStore.addGraph(JSON.parse(checked.graph) as SavedGraph, free, [AGENT_FOLDER, ...parts].join("/"));
    shown.set(id, checked.graph);
    // Over an example nobody has touched it takes the screen; over the person's own work it waits to be asked for.
    if (documentStore.captureCurrent({ keepDrafts: true }) && documentStore.onUntouchedExample()) await documentStore.open(id);
    const show = documentStore.currentId() === id;
    if (!show) pushNotice(`Claude made “${name}”.`, "info", 20_000, { label: "Open", onClick: () => { void documentStore.open(id); } });
    return say(`Saved as "${name}" in the ${AGENT_FOLDER} folder${taken(wanted) ? `, since "${wanted}" was taken` : ""}. ${show ? "It's on screen." : "Solenoid offers to open it."}${checked.text === "OK" ? "" : `\n\n${checked.text}`}`);
  },

  async run_graph({ graph, file, cards, out, set }, signal) {
    const typed = set && Object.fromEntries(Object.entries(set).map(([k, v]) => [k, String(v)]));
    if (graph !== undefined) return cards?.length || file ? refuse("Give a graph, or a file with cards to ask it, one of the two.") : replied(await runAgentJob({ do: "run", graph, out, set: typed }, signal));
    const p = await placeOf(file), now = p && textOf(p);
    if (!p || now === null) return unknown(file);
    const seen = await onScreen(p, now);
    return replied(await runAgentJob(cards?.length ? { do: "edit", onScreen: seen, request: { base: now, now, cards, set: typed, out, ask: true } } : { do: "run", onScreen: seen, graph: now, out, set: typed }, signal));
  },

  calculate: async ({ formula, set }, signal) => replied(await runAgentJob({ do: "formula", formula, set: set && Object.fromEntries(Object.entries(set).map(([k, v]) => [k, JSON.stringify(v)])) }, signal)),
  check_graph: async ({ graph }, signal) => replied(await runAgentJob({ do: "check", graph }, signal)),
  find_cards: async ({ search }, signal) => replied(await runAgentJob({ do: "find", words: search }, signal)),
  read_cards: async ({ names }, signal) => replied(await runAgentJob({ do: "cards", names }, signal)),
  read_guide: async (_input, signal) => replied(await runAgentJob({ do: "guide" }, signal)),
};

// ── The way in ──

let asking: Promise<boolean> | null = null;
/** Asked once, at the first call; Settings ▸ Claude changes it after. A no holds until the app starts again. */
let saidNo = false;

async function allowed(toFront: () => Promise<unknown>): Promise<boolean> {
  const set = settingsStore.get("claudeConnects");
  if (set !== "ask" || saidNo) return set === "on";
  asking ??= (async () => {
    await toFront().catch(() => undefined);
    const yes = await requestConfirm({
      message: `Let Claude use Solenoid?\nIt can read and change the graph that's open and the ones in your ${AGENT_FOLDER} folder. Undo takes a change back.`,
      confirmLabel: "Allow",
      unprompted: true,
    });
    if (yes) settingsStore.set("claudeConnects", "on"); else saidNo = true;
    asking = null;
    return yes;
  })();
  return asking;
}

/** Answers one call from the launcher, held to `TOOLS` whatever the launcher checked. */
export async function answerAgent(call: { tool?: unknown; input?: unknown }, signal: AbortSignal, toFront: () => Promise<unknown>): Promise<ToolAnswer> {
  if (!diskBacked()) return refuse("Only the desktop app answers.");
  const name = call.tool as ToolName;
  if (typeof call.tool !== "string" || !Object.prototype.hasOwnProperty.call(TOOLS, call.tool)) return refuse(`This Solenoid has no tool "${String(call.tool)}". The plugin may be newer than the app.`);
  if (!(await allowed(toFront))) return refuse("The person hasn't allowed Claude to use Solenoid. They can, under Settings ▸ Claude in Solenoid.");
  const input = TOOLS[name].input.safeParse(call.input ?? {});
  if (!input.success) return refuse(input.error.issues.map((i) => `${i.path.join(".") || name}: ${i.message}`).join("\n"));
  try {
    warmAgentEngine();
    return await (ANSWERS[name] as (i: unknown, s: AbortSignal) => Promise<ToolAnswer>)(input.data, signal);
  } catch (e) {
    console.error(`[solenoid] ${name} failed`, e);
    return refuse(e instanceof Error ? e.message : String(e));
  }
}
