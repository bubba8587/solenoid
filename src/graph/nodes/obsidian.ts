// [[vault-bridge#What every VaultBridgeFx holds to]], [[B18]] safeToShare
import { readTasks, tasksCube, readTables, tablesFrame, planTaskMark, setTaskMarks, type TaskMark } from "../noteBody";
import { GraphNode } from "../graphModel";
import { documentIn, strIn, strOut, cubeIn, frameOut, readTextInput, strListIn, keysCsv } from "./shared";
import { formatDateSerial } from "./dateSerial";
import type { ObsidianWriteMode } from "../obsidianWrite";
import { NoteNode, type EmittedValue } from "./annotation";
import { type FrontmatterFieldType } from "../noteFrontmatter";
import { isDocumentValue, type DocumentValue } from "../documentValue";
import { isSolError, type SolError } from "../errorValue";
import { withExactPass } from "../process";
import { hasFs, readVaultFile, writeTextFilePath, joinPath, listMarkdownFiles, readFileText, pathExists, vaultFileExists, ensureDir, dirOfPath, isInsideVault } from "../fileBridge";
import { settingsStore } from "../settingsStore";
import { getVaultRoot, isDemoVaultPath } from "../demoVault";
import { connectionStore, trackInflight, scheduleConnectionRecalc } from "../connectionStore";
import { planPropertyWrites, propertyPlanFrame, resolveKey, resolveKeyOrField, resolveBody, patchFrontmatter, setBody, writableKeys, holdsAdd, frontmatterTags, keepDateTime, displayValue, NOTE_BODY, NOTE_START, type PlanRow } from "../frontmatterPatch";
import { buildBaseView, baseRelPath } from "../baseView";
import { nearestMdbaseSchema, validateAgainst, parseMdbaseCollection, type MdbaseCollection, type PropConstraint } from "../mdbaseTypes";
import { isCubeValue, isFrameValue, type CubeValue, type FrameValue } from "../frame";
import { isComplexText } from "../scalarText";
import { type Shape } from "../frameShape";
import { type FrameHint } from "../frameHint";
import { type ColumnPickerSpec } from "./columnPickerHook";

import { getOwningEditor, getOwningView } from "../activeGraph";
// obsidianWrite is imported lazily inside run(), because an eager import closes an init cycle through the node barrel.

type ObsidianWriteStatus = "idle" | "writing" | "previewing" | "ok" | "error";
export type WriteObsidianTarget = "auto" | "note" | "properties" | "tasks";

export const OBSIDIAN_WRITE_MODE_OPTIONS: ReadonlyArray<{ value: ObsidianWriteMode; label: string; title: string }> = [
  { value: "overwrite", label: "Overwrite", title: "The note becomes the document" },
  { value: "append",    label: "Append",    title: "The document is added at the end of the note" },
  { value: "block",     label: "Block",     title: "The writer owns one hidden-marker block in the note; the rest of the note is yours" },
];

export const OBSIDIAN_TARGET_OPTIONS: ReadonlyArray<{ value: WriteObsidianTarget; label: string; title: string }> = [
  { value: "auto",       label: "Auto",       title: "Follow the wired input: a Document writes a note, rows write properties" },
  { value: "note",       label: "Note",       title: "Write the wired Document as one note" },
  { value: "properties", label: "Properties", title: "Write the rows' columns as each note's frontmatter, a note-body column as its body" },
  { value: "tasks",      label: "Tasks",      title: "Tick or untick each row's checklist item in its note, found by the path and line columns" },
];

/** One row of the Tasks target's rows: the note, the item's line, the mark to leave, and the item's text when the rows carry it. */
type TaskRow = { path: string } & TaskMark;

/** The Tasks target's rows as marks to set: a row needs a `path`, a whole `line` and a `done` that is TRUE or FALSE
 *  (the columns an Unnest of Vault Folder's `note-tasks` gives); a `task` column, when there, holds each row to the
 *  item it was read from. A row missing any of the three is left out. */
function taskRowsOf(cube: CubeValue): TaskRow[] {
  const col = (name: string) => cube.columns.find((c) => c.name === name)?.cells;
  const paths = col("path"), lines = col("line"), dones = col("done"), tasks = col("task");
  if (!paths || !lines || !dones) return [];
  const out: TaskRow[] = [];
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i], line = lines[i], done = dones[i], task = tasks?.[i];
    if (typeof path !== "string" || path.trim() === "" || typeof line !== "number" || !Number.isInteger(line) || line < 1 || typeof done !== "boolean") continue;
    out.push({ path, line, done, ...(typeof task === "string" ? { task } : {}) });
  }
  return out;
}

const taskPlanRow = (r: TaskRow): PlanRow =>
  ({ path: r.path, key: `line ${r.line}`, value: r.done, after: r.done ? "[x]" : "[ ]", before: "", action: "pending" });

function noteNamesOf(cube: CubeValue): Set<string> {
  const names = new Set<string>();
  for (const c of cube.columns) {
    if (c.name !== "path" && c.name !== "name") continue;
    for (const cell of c.cells) if (typeof cell === "string" && cell) names.add(cell);
  }
  return names;
}

const OBSIDIAN_OWNED = new Set(["tags", "aliases", "cssclasses"]);

/** The element family of a column's present cells, as the Solenoid Properties type ids spell it ("" is Number). */
function cellFamily(cells: unknown[], colType: CubeValue["columns"][number]["type"]): "" | "str" | "date" | "logical" | "complex" {
  const present = cells.filter((c) => c !== null && c !== undefined && c !== "");
  if (colType === "date") return "date";
  if (present.length && present.every((c) => typeof c === "boolean")) return "logical";
  if (present.every((c) => typeof c === "number")) return "";
  if (present.some((c) => typeof c === "string" && isComplexText(c.trim()))
    && present.every((c) => typeof c === "number" || (typeof c === "string" && isComplexText(c.trim())))) return "complex";
  return "str";
}

/** The type a new key registers ([[vault-bridge#VaultBridgeFx]]): a Solenoid Properties type for a list, matrix, Frame, Cube or complex
 *  number, Obsidian's own for a plain scalar; null for a key Obsidian types itself. */
export function obsidianTypeName(cube: CubeValue, key: string): string | null {
  if (OBSIDIAN_OWNED.has(key)) return null;
  const col = cube.columns.find((c) => c.name === key);
  if (!col) return "text";
  if (col.cells.some(isCubeValue)) return "solenoid-cube";
  if (col.cells.some(isFrameValue)) return "solenoid-frame";
  const arrays = col.cells.filter(Array.isArray) as unknown[][];
  if (arrays.some((a) => a.some(Array.isArray))) return `solenoid-${cellFamily(arrays.flat(2), col.type)}table`;
  if (arrays.length) return `solenoid-${cellFamily(arrays.flat(), col.type)}list`;
  switch (col.type) {
    case "number":  return "number";
    case "logical": return "checkbox";
    case "date":    return col.cells.some((c) => typeof c === "number" && !Number.isInteger(c)) ? "datetime" : "date";
    default:        return cellFamily(col.cells, col.type) === "complex" ? "solenoid-complex" : "text";
  }
}

function nowSerial(): number {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 86400000 + 25569;
}

export class WriteObsidianNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    in: "The Document to write as a note. Only Run writes; the node loads disarmed.",
    path: "The note to write: a vault-relative path, or a bare name without .md. A leading folder overrides the subfolder.",
    rows: "Rows to write as properties: a path column names each note, a note-body column writes its body, every other column its frontmatter. Set to Tasks, each row ticks or unticks one checklist item by its path, line and done columns. Only Run writes.",
    keys: "The columns to write, by name. Blank writes every column but path; a listed column is added even where it's blank.",
    plan: "One row per note and property: the current value, the value to write, and what Run would do. Empty for a Note.",
  };
  static frameHints: Record<string, FrameHint> = {
    rows: { columns: [
      { name: "path", type: "string", cells: ["Projects/Alpha.md", "Projects/Beta.md", "Projects/Gamma.md"] },
      { name: "property1", type: "string", cells: ["Active", "Paused", "Done"] },
      { name: "property2", type: "number", cells: [3, 1, 5] },
    ] },
  };
  label: string;
  subfolder: string;
  mode: ObsidianWriteMode;
  stamp: boolean;
  target: WriteObsidianTarget;
  addMissing = true;
  writeBase = false;
  /** Rows with no note yet: make one of its properties, or report it unreadable. */
  createNotes = false;
  stringLiterals: Record<string, string> = { path: "", keys: "" };
  enabled = false;
  cachedDoc: DocumentValue | SolError | null = null;
  private resolvedPath = "";
  cachedCube: CubeValue | SolError | null = null;
  cachedPlan: FrameValue | SolError | null = null;
  private planRows: PlanRow[] = [];
  private plannedKeys = "";
  private plannedTasks = false;
  /** The Tasks target's rows, one per plan row and in its order. */
  private taskRows: TaskRow[] = [];
  private _mdbaseCache = new Map<string, MdbaseCollection | null>();
  status: ObsidianWriteStatus = "idle";
  statusMessage = "";
  lastWritten = "";
  width = 262; height = 280;

  frameShape(): Shape {
    return { columns: [
      { name: "path", type: "string" }, { name: "key", type: "string" },
      { name: "before", type: "string" }, { name: "after", type: "string" }, { name: "action", type: "string" },
    ] };
  }

  constructor(init?: { label?: string; subfolder?: string; mode?: ObsidianWriteMode; stamp?: boolean; target?: WriteObsidianTarget; addMissing?: boolean; writeBase?: boolean; createNotes?: boolean }) {
    super("WriteObsidian");
    this.label = init?.label ?? "Write to Obsidian";
    this.subfolder = init?.subfolder ?? "";
    this.mode = init?.mode === "append" || init?.mode === "block" ? init.mode : "overwrite";
    this.stamp = init?.stamp === true;
    this.target = init?.target === "note" || init?.target === "properties" || init?.target === "tasks" ? init.target : "auto";
    if (init?.addMissing === false) this.addMissing = false;
    if (init?.writeBase) this.writeBase = true;
    if (init?.createNotes) this.createNotes = true;
    this.addInput("in", documentIn("Document"));
    this.addInput("path", strIn("Path"));
    this.addInput("rows", cubeIn("Rows"));
    this.addInput("keys", strListIn("Keys"));
    this.addOutput("plan", frameOut("Plan"));
  }

  columnPickers(): ColumnPickerSpec[] { return [{ key: "keys", frameInput: "rows" }]; }

  /** Auto follows the wired input and never picks Tasks: ticking a note's checklist is asked for by name. */
  resolveMode(): "note" | "properties" | "tasks" {
    if (this.target === "note") return "note";
    if (this.target === "properties") return "properties";
    if (this.target === "tasks") return "tasks";
    return isCubeValue(this.cachedCube) && !isDocumentValue(this.cachedDoc) ? "properties" : "note";
  }

  data(inputs: { in?: (DocumentValue | SolError)[]; path?: (string | null)[]; rows?: (CubeValue | SolError | null)[]; keys?: unknown[] }): { plan: FrameValue | SolError | null } {
    this.cachedDoc = inputs.in?.[0] ?? null;
    this.resolvedPath = readTextInput(inputs.path, this.stringLiterals?.path ?? "", "Path");
    const raw = inputs.rows?.[0] ?? null;
    const keys = keysCsv(inputs.keys, this.stringLiterals.keys ?? "");
    if (isSolError(keys)) { this.cachedCube = null; this.plannedKeys = ""; this.cachedPlan = keys; this.planRows = []; return { plan: keys }; }
    const tasks = this.target === "tasks";
    if (raw !== this.cachedCube || keys !== this.plannedKeys || tasks !== this.plannedTasks) { // re-plan only on new rows, keys or target, because Preview mutates planRows
      this.cachedCube = raw;
      this.plannedKeys = keys;
      this.plannedTasks = tasks;
      this.taskRows = [];
      if (isSolError(raw)) { this.cachedPlan = raw; this.planRows = []; }
      else if (!isCubeValue(raw)) { this.cachedPlan = null; this.planRows = []; }
      else if (tasks) { this.taskRows = taskRowsOf(raw); this.planRows = this.taskRows.map(taskPlanRow); this.cachedPlan = propertyPlanFrame(this.planRows); }
      else { this.planRows = planPropertyWrites(raw, keys, noteNamesOf(raw)); this.cachedPlan = propertyPlanFrame(this.planRows); }
    }
    return { plan: this.cachedPlan };
  }

  renderedTarget(): { name: string; subfolder: string } {
    const parts = this.resolvedPath.split("/").filter(Boolean);
    const name = (parts.pop() ?? "").replace(/\.md$/i, "").trim();
    const subfolder = [this.subfolder.trim().replace(/^\/+|\/+$/g, ""), ...parts].filter(Boolean).join("/");
    return { name, subfolder };
  }

  private refSources(): Map<string, string> {
    const out = new Map<string, string>();
    const ed = getOwningEditor(this.id);
    if (!ed) return out;
    const conns = ed.getConnections();
    const toMe = conns.find((c) => c.target === this.id && c.targetInput === "in");
    if (!toMe) return out;
    for (const c of conns) {
      if (c.target === toMe.source) out.set(c.targetInput, c.source);
    }
    return out;
  }

  run(): Promise<void> {
    return withExactPass(() => this.write());
  }

  private async write(): Promise<void> {
    if (this.status === "writing" || this.status === "previewing") return;
    if (!this.enabled) { this.status = "error"; this.statusMessage = "Disabled. Arm it first."; return; }
    const vault = getVaultRoot().trim();
    if (isDemoVaultPath(vault)) { this.status = "error"; this.statusMessage = "The demo vault is read-only"; return; }
    if (!hasFs()) { this.status = "error"; this.statusMessage = "Writing needs the desktop app"; return; }
    if (!vault) { this.status = "error"; this.statusMessage = "Set the vault folder in Settings"; return; }
    if (this.resolveMode() === "properties") { await this.runProperties(vault); return; }
    if (this.resolveMode() === "tasks") { await this.runTasks(vault); return; }
    await this.runNote(vault);
  }

  async preview(): Promise<void> {
    if (this.status === "writing" || this.status === "previewing") return;
    const vault = getVaultRoot().trim();
    if (!hasFs() && !isDemoVaultPath(vault)) { this.status = "error"; this.statusMessage = "Preview needs the desktop app"; return; }
    if (!vault) { this.status = "error"; this.statusMessage = "Set the vault folder in Settings"; return; }
    if (this.resolveMode() === "properties") { await this.previewProperties(vault); return; }
    if (this.resolveMode() === "tasks") { await this.previewTasks(vault); return; }
    await this.previewNote(vault);
  }

  // ─── NOTE target ──────────────────────────────────────────────────────────────
  private async previewNote(vault: string): Promise<void> {
    const { name, subfolder } = this.renderedTarget();
    const finalName = (name || this.label || "note").replace(/\.md$/i, "").trim();
    if (!finalName) { this.status = "error"; this.statusMessage = "Name the note"; return; }
    const doc = this.cachedDoc;
    if (isSolError(doc)) { this.status = "error"; this.statusMessage = doc.code; return; }
    if (!isDocumentValue(doc)) { this.status = "error"; this.statusMessage = "Nothing to write. Connect a Note or Report."; return; }
    this.status = "previewing";
    try {
      const { pageNoteNames, vaultSubfolderParts } = await import("../obsidianWrite");
      const folder = vaultSubfolderParts(subfolder).join("/");
      const rels = pageNoteNames(doc, finalName).map((base) => `${folder ? `${folder}/` : ""}${base}.md`);
      const bodies = (doc.pages ?? [{ body: doc.body }]).map((p) => p.body);
      const existing = await Promise.all(rels.map((rel) => readVaultFile(vault, rel).catch(() => null)));
      const verbOf = (on: string | null) => on === null ? "Create" : this.mode === "overwrite" ? "Overwrite" : this.mode === "append" ? "Append to" : "Rewrite the block in";
      const chars = (n: number) => `${n} char${n === 1 ? "" : "s"}`;
      this.status = "idle";
      if (rels.length === 0) { this.statusMessage = "The merge has no rows, so no note would be written"; return; }
      if (rels.length === 1) {
        const on = existing[0];
        this.statusMessage = `${verbOf(on)} ${rels[0]} (${on === null ? chars(bodies[0].length) : `${chars(on.length)} on disk`})`;
        return;
      }
      const count = doc.total && doc.total > rels.length ? `${rels.length} of ${doc.total}` : `${rels.length}`;
      const names = rels.map((r) => r.slice(folder ? folder.length + 1 : 0));
      const listed = names.slice(0, 3).join(", ") + (names.length > 3 ? ", …" : "");
      const onDisk = existing.filter((e) => e !== null).length;
      const where = `${count} notes${folder ? ` in ${folder}` : ""}`;
      this.statusMessage = onDisk === 0
        ? `Create ${where}: ${listed}`
        : `${where}: ${rels.length - onDisk} to create, ${onDisk} to ${verbOf("").toLowerCase()}: ${listed}`;
    } catch (e) {
      this.status = "error";
      this.statusMessage = e instanceof Error ? e.message : String(e);
    }
  }

  private async runNote(vault: string): Promise<void> {
    const target = this.renderedTarget();
    const name = (target.name || this.label || "note").replace(/\.md$/i, "").trim();
    const subfolder = target.subfolder;
    if (!name) { this.status = "error"; this.statusMessage = "Name the note"; return; }
    const doc = this.cachedDoc;
    if (isSolError(doc)) { this.status = "error"; this.statusMessage = doc.code; return; }
    if (!isDocumentValue(doc)) { this.status = "error"; this.statusMessage = "Nothing to write. Connect a Note or Report."; return; }
    this.status = "writing";
    try {
      const { writeDocumentToVault } = await import("../obsidianWrite");
      const res = await writeDocumentToVault(doc, {
        vault, subfolder, assetSubfolder: settingsStore.get("obsidianAssetSubfolder"),
        name, refSources: this.refSources(), mode: this.mode, blockName: this.label,
      });
      this.status = "ok";
      if (res.pages === 0) { this.statusMessage = "The merge has no rows, so no note was written"; return; }
      this.lastWritten = res.file;
      const count = doc.total && doc.total > res.pages ? `${res.pages} of ${doc.total}` : `${res.pages}`;
      const what = res.pages > 1 ? `${count} notes${subfolder ? ` in ${subfolder}` : ""}` : res.file;
      this.statusMessage = res.assets > 0 ? `Wrote ${what} + ${res.assets} asset${res.assets === 1 ? "" : "s"}` : `Wrote ${what}`;
      if (this.stamp && res.pages === 1) {
        try {
          const { documentStore } = await import("../documentStore");
          const docName = documentStore.currentName();
          const d = new Date();
          const now = formatDateSerial(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) / 86400000 + 25569, "YYYY-MM-DDTHH:mm:ss");
          const { stubLink, stubRelPath, mergeStub } = await import("../graphStub");
          const { ensureDir } = await import("../fileBridge");
          const noteText = await readVaultFile(vault, res.file);
          const patched = patchFrontmatter(noteText, { solenoid: stubLink(docName, this.label) });
          await writeTextFilePath(await joinPath(vault, ...res.file.split("/")), patched.text);
          let existing: string | null = null;
          try { existing = await readVaultFile(vault, stubRelPath(docName)); } catch { existing = null; }
          await ensureDir(await joinPath(vault, "Solenoid"));
          await writeTextFilePath(await joinPath(vault, ...stubRelPath(docName).split("/")), mergeStub(existing, docName, this.label, res.file, now));
        } catch { /* stamping never fails the write */ }
      }
    } catch (e) {
      this.status = "error";
      this.statusMessage = e instanceof Error ? e.message : String(e);
    }
  }

  // ─── PROPERTIES target ──────────────────────────────────────────────────────────
  private byPath(): Map<string, PlanRow[]> {
    const m = new Map<string, PlanRow[]>();
    for (const r of this.planRows) { const list = m.get(r.path) ?? []; list.push(r); m.set(r.path, list); }
    return m;
  }

  private async loadCollection(vault: string, folder: string): Promise<MdbaseCollection | null> {
    try {
      const yaml = await readVaultFile(vault, folder ? `${folder}/mdbase.yaml` : "mdbase.yaml");
      let types: string[] = [];
      try {
        const typesDir = folder ? await joinPath(vault, ...folder.split("/"), "_types") : await joinPath(vault, "_types");
        const names = await listMarkdownFiles(typesDir);
        types = await Promise.all(names.map((n) => readFileText(typesDir, n)));
      } catch { types = []; }
      return parseMdbaseCollection(yaml, types);
    } catch { return null; }
  }

  private schemaFor(vault: string, relPath: string): Promise<{ constraints: Record<string, PropConstraint>; required: string[] } | null> {
    return nearestMdbaseSchema(relPath, async (folder) => {
      if (!this._mdbaseCache.has(folder)) this._mdbaseCache.set(folder, await this.loadCollection(vault, folder));
      return this._mdbaseCache.get(folder)!;
    });
  }

  /** The note at `p`, empty and new where there is none and the card makes them; null when it can't be read. */
  private async noteToPatch(vault: string, p: string): Promise<{ text: string; isNew: boolean } | null> {
    try { return { text: await readVaultFile(vault, p), isNew: false }; }
    catch {
      if (!this.createNotes || !/\.md$/i.test(p) || !isInsideVault(p)) return null;
      // One that is there and can't be read is never written over.
      return await vaultFileExists(vault, p) ? null : { text: "", isNew: true };
    }
  }

  private validateRows(rows: PlanRow[], sch: { constraints: Record<string, PropConstraint>; required: string[] } | null): void {
    if (!sch) return;
    for (const r of rows) {
      if (r.action === "refused" || r.action === "unreadable" || r.key === NOTE_BODY || r.key === NOTE_START || (r.onlyNew && r.action === "unchanged")) continue;
      if (sch.required.includes(r.key) && r.value === null) { r.action = "refused"; r.reason = "required, can't be blank"; continue; }
      const c = sch.constraints[r.key];
      if (c) { const reason = validateAgainst(r.value, c); if (reason) { r.action = "refused"; r.reason = `mdbase: ${reason}`; } }
    }
  }

  private async previewProperties(vault: string): Promise<void> {
    if (!this.planRows.length) { this.status = "error"; this.statusMessage = "Nothing to write. Connect rows."; return; }
    this.status = "previewing";
    this._mdbaseCache.clear();
    let created = 0;
    try {
      for (const [p, rows] of this.byPath()) {
        const note = await this.noteToPatch(vault, p);
        if (!note) { for (const r of rows) { r.action = "unreadable"; r.before = ""; r.reason = undefined; } continue; }
        const { text } = note;
        if (note.isNew) created++;
        for (const r of rows) {
          if (r.held) { r.action = "refused"; r.reason = r.held; continue; }
          if (r.onlyNew && !note.isNew) { r.before = resolveKey(text, r.key, r.value).before; r.action = "unchanged"; r.reason = undefined; continue; }
          if (r.key === NOTE_START) { r.before = ""; r.action = note.isNew ? "add" : "unchanged"; r.reason = undefined; continue; }
          if (r.key === NOTE_BODY) { const { action, before } = resolveBody(text, r.value as string); r.before = before; r.action = action; r.reason = undefined; continue; }
          r.value = keepDateTime(text, r.key, r.key === "tags" ? frontmatterTags(text, r.value) : r.value);
          r.after = displayValue(r.value);
          const { action, before, reason } = resolveKeyOrField(text, r.key, r.value);
          r.before = before;
          r.action = action === "add" && holdsAdd(this.addMissing, this.plannedKeys, r.key, r.value) ? "unchanged" : action;
          r.reason = reason;
        }
        this.validateRows(rows, await this.schemaFor(vault, p));
      }
      this.cachedPlan = propertyPlanFrame(this.planRows);
      const n = (a: string) => this.planRows.filter((r) => r.action === a).length;
      this.status = "idle";
      this.statusMessage = `Preview: ${created ? `${created} new note${created === 1 ? "" : "s"}, ` : ""}${n("add")} to add, ${n("update")} to update, ${n("unchanged")} unchanged` +
        `${n("refused") ? `, ${n("refused")} refused` : ""}${n("unreadable") ? `, ${n("unreadable")} unreadable` : ""}`;
    } catch (e) { this.status = "error"; this.statusMessage = e instanceof Error ? e.message : String(e); }
  }

  private async runProperties(vault: string): Promise<void> {
    if (isSolError(this.cachedCube)) { this.status = "error"; this.statusMessage = this.cachedCube.code; return; }
    if (!this.planRows.length) { this.status = "error"; this.statusMessage = "Nothing to write. Connect rows."; return; }
    this.status = "writing";
    this._mdbaseCache.clear();
    let wrote = 0, changed = 0, failed = 0, created = 0, left = 0;
    const failures: string[] = [];
    const newTypes = new Map<string, string>();
    const cube = isCubeValue(this.cachedCube) ? this.cachedCube : null;
    try {
      for (const [p, rows] of this.byPath()) {
        const note = await this.noteToPatch(vault, p);
        if (!note) { failed++; if (failures.length < 3) failures.push(`${p}: unreadable`); continue; }
        const { text } = note;
        if (!note.isNew && rows.every((r) => r.onlyNew || r.key === NOTE_START)) { left++; continue; }
        const sch = await this.schemaFor(vault, p);
        const patch: Record<string, PlanRow["value"]> = {};
        let touched = 0;
        let newBody: string | null = null;
        for (const r of rows) {
          if (r.held || (r.onlyNew && !note.isNew)) continue;
          if (r.key === NOTE_START) { if (note.isNew) { newBody ??= r.value as string; touched++; } continue; }
          if (r.key === NOTE_BODY) { if (resolveBody(text, r.value as string).action === "update") { newBody = r.value as string; touched++; } continue; }
          const value = keepDateTime(text, r.key, r.key === "tags" ? frontmatterTags(text, r.value) : r.value);
          const { action } = resolveKeyOrField(text, r.key, value);
          if (action === "add" && holdsAdd(this.addMissing, this.plannedKeys, r.key, value)) continue;
          if (action === "unchanged" || action === "refused") continue;
          if (sch) {
            if (sch.required.includes(r.key) && value === null) continue;
            const c = sch.constraints[r.key];
            if (c && validateAgainst(value, c)) continue;
          }
          patch[r.key] = value;
          touched++;
          const typeName = action === "add" && cube ? obsidianTypeName(cube, r.key) : null;
          if (typeName) newTypes.set(r.key, typeName);
        }
        for (const stampKey of ["dateModified", "updated"]) {
          if (rows.some((r) => r.key === stampKey)) continue;
          const cur = resolveKey(text, stampKey, "");
          if (cur.action !== "add") patch[stampKey] = formatDateSerial(nowSerial(), /^\d{4}-\d{2}-\d{2}$/.test(cur.before) ? "YYYY-MM-DD" : "YYYY-MM-DDTHH:mm:ss");
        }
        if (touched === 0) continue;
        let out = Object.keys(patch).length ? patchFrontmatter(text, patch).text : text;
        if (newBody !== null) out = setBody(out, newBody);
        try {
          const path = await joinPath(vault, ...p.split("/"));
          if (note.isNew) { await ensureDir(await dirOfPath(path)); created++; }
          await writeTextFilePath(path, out); wrote++; changed += touched;
        }
        catch (e) { failed++; if (failures.length < 3) failures.push(`${p}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      if (this.addMissing && newTypes.size > 0) await this.registerTypes(vault, newTypes);
      if (this.writeBase && wrote > 0 && cube) {
        try {
          const folders = new Set(this.planRows.map((r) => (r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/")) : "")));
          const folder = folders.size === 1 ? [...folders][0] : "";
          await writeTextFilePath(await joinPath(vault, ...baseRelPath(folder, this.label).split("/")), buildBaseView(folder, writableKeys(cube, this.plannedKeys), this.label));
        } catch { /* the .base companion is a convenience, never a write failure */ }
      }
      this.status = failed ? "error" : "ok";
      this.statusMessage = `${changed} change${changed === 1 ? "" : "s"} across ${wrote} note${wrote === 1 ? "" : "s"}${created ? `, ${created} of them new` : ""}` +
        `${left ? `. ${left === 1 ? "1 was" : `${left} were`} there already and left alone` : ""}${failed ? `, ${failed} failed: ${failures.join("; ")}` : ""}`;
    } catch (e) { this.status = "error"; this.statusMessage = e instanceof Error ? e.message : String(e); }
  }

  // ─── TASKS target ───────────────────────────────────────────────────────────────
  private static readonly NO_TASK_ROWS = "Nothing to tick. The rows need path, line and done columns.";

  /** Each note's task rows with their place in the plan. */
  private tasksByPath(): Map<string, { row: TaskRow; plan: PlanRow }[]> {
    const m = new Map<string, { row: TaskRow; plan: PlanRow }[]>();
    this.taskRows.forEach((row, i) => { const list = m.get(row.path) ?? []; list.push({ row, plan: this.planRows[i] }); m.set(row.path, list); });
    return m;
  }

  private async previewTasks(vault: string): Promise<void> {
    if (!this.taskRows.length) { this.status = "error"; this.statusMessage = WriteObsidianNode.NO_TASK_ROWS; return; }
    this.status = "previewing";
    try {
      for (const [p, rows] of this.tasksByPath()) {
        let text: string;
        try { text = await readVaultFile(vault, p); }
        catch { for (const { plan } of rows) { plan.action = "unreadable"; plan.before = ""; plan.reason = undefined; } continue; }
        for (const { row, plan } of rows) {
          const res = planTaskMark(text, row);
          plan.before = res.before;
          plan.after = res.action === "refused" ? plan.after : res.after;
          plan.action = res.action;
          plan.reason = res.reason;
        }
      }
      this.cachedPlan = propertyPlanFrame(this.planRows);
      const n = (a: string) => this.planRows.filter((r) => r.action === a).length;
      this.status = "idle";
      this.statusMessage = `Preview: ${n("update")} to change, ${n("unchanged")} unchanged` +
        `${n("refused") ? `, ${n("refused")} refused` : ""}${n("unreadable") ? `, ${n("unreadable")} unreadable` : ""}`;
    } catch (e) { this.status = "error"; this.statusMessage = e instanceof Error ? e.message : String(e); }
  }

  private async runTasks(vault: string): Promise<void> {
    if (isSolError(this.cachedCube)) { this.status = "error"; this.statusMessage = this.cachedCube.code; return; }
    if (!this.taskRows.length) { this.status = "error"; this.statusMessage = WriteObsidianNode.NO_TASK_ROWS; return; }
    this.status = "writing";
    let wrote = 0, changed = 0, refused = 0, failed = 0;
    const failures: string[] = [];
    try {
      for (const [p, rows] of this.tasksByPath()) {
        let text: string;
        try { text = await readVaultFile(vault, p); }
        catch { failed++; if (failures.length < 3) failures.push(`${p}: unreadable`); continue; }
        const plans = rows.map(({ row }) => planTaskMark(text, row));
        refused += plans.filter((r) => r.action === "refused").length;
        const touched = plans.filter((r) => r.action === "update").length;
        if (touched === 0) continue;
        try {
          await writeTextFilePath(await joinPath(vault, ...p.split("/")), setTaskMarks(text, rows.map(({ row }) => row)));
          wrote++; changed += touched;
        } catch (e) { failed++; if (failures.length < 3) failures.push(`${p}: ${e instanceof Error ? e.message : String(e)}`); }
      }
      this.status = failed ? "error" : "ok";
      this.statusMessage = `${changed} item${changed === 1 ? "" : "s"} changed across ${wrote} note${wrote === 1 ? "" : "s"}` +
        `${refused ? `, ${refused} refused` : ""}${failed ? `, ${failed} failed: ${failures.join("; ")}` : ""}`;
    } catch (e) { this.status = "error"; this.statusMessage = e instanceof Error ? e.message : String(e); }
  }

  private async registerTypes(vault: string, newTypes: Map<string, string>): Promise<void> {
    try {
      const file = await joinPath(vault, ".obsidian", "types.json");
      let text: string | null = null;
      try { text = await readVaultFile(vault, ".obsidian/types.json"); } catch { if (await pathExists(file)) return; }
      // A file that is there but unreadable as JSON is left alone, never replaced by the few keys added here.
      const parsed = (text === null ? {} : JSON.parse(text)) as { types?: Record<string, string> };
      const types: Record<string, string> = { ...(parsed.types ?? {}) };
      let added = false;
      for (const [k, t] of newTypes) if (!(k in types)) { types[k] = t; added = true; }
      if (!added) return;
      await writeTextFilePath(file, JSON.stringify({ ...parsed, types }, null, 2) + "\n");
    } catch { /* registration is a convenience, never a write failure */ }
  }
}

const IMPORT_RESERVED: ReadonlySet<string> = new Set(["document", "path"]);

const GONE_TEXT = "Gone from the vault (renamed or deleted). Showing the last copy.";

export class ImportObsidianNode extends NoteNode {
  static socketDocs: Record<string, string> = {
    document: "The note's full text, frontmatter included.",
    path: "The note's vault-relative path. An incoming path loads that note instead of the picked one.",
  };
  fileName: string;
  refreshMinutes: number;

  constructor(init?: {
    label?: string; body?: string; color?: string; width?: number; height?: number;
    collapsed?: boolean; fieldTypes?: Record<string, FrontmatterFieldType>; fileName?: string; refreshMinutes?: number;
  }) {
    super({
      label: init?.label ?? "Import Obsidian Note",
      body: init?.body ?? "",
      color: init?.color ?? "violet",
      width: init?.width ?? 345,
      height: init?.height ?? 150,
      collapsed: init?.collapsed,
      fieldTypes: init?.fieldTypes,
    });
    this.fileName = init?.fileName ?? "";
    this.refreshMinutes = Math.max(0, Math.round(init?.refreshMinutes ?? 0));
    this.addInput("path", strIn("Path"));
    this.addOutput("path", strOut("Path"));
  }

  protected reservedOutputs(): ReadonlySet<string> { return IMPORT_RESERVED; }

  /** A note's checklist items and its tables, each an output when the note has any, as Vault Folder's `note-tasks`
   *  and `note-tables` columns hold them (`tree/specs/integrations/vault-read.md` § The body as data). */
  protected bodyFields(body: string): { key: string; value: EmittedValue; type: FrontmatterFieldType }[] {
    const out: { key: string; value: EmittedValue; type: FrontmatterFieldType }[] = [];
    const tasks = tasksCube(readTasks(body, this.body.split("\n").length - body.split("\n").length));
    if (tasks) out.push({ key: "note-tasks", value: tasks, type: "cube" });
    const tables = tablesFrame(readTables(body));
    if (tables) out.push({ key: "note-tables", value: tables, type: "frame" });
    return out;
  }

  async loadColumnPicks(vault: string): Promise<void> {
    const { readVaultFile } = await import("../fileBridge");
    const { parsePluginColumnTypes, parsePluginColumnUnits, parsePluginNestedTables } = await import("../pluginColumnTypes");
    const { PLUGIN_DATA_PATH } = await import("../pluginDataPath");
    try {
      const text = await readVaultFile(vault, PLUGIN_DATA_PATH);
      this.columnPicks = parsePluginColumnTypes(text);
      this.columnUnitPicks = parsePluginColumnUnits(text);
      this.nestedPicks = parsePluginNestedTables(text)[this.fileName] ?? {};
    } catch { this.columnPicks = {}; this.columnUnitPicks = {}; this.nestedPicks = {}; }
  }

  private _wiredPath = "";
  private _seenGen = `${connectionStore.gen()}:${connectionStore.token(this.id)}`;
  private _checked = false;

  /** Why the shown body may be stale, or null while the note is where the card read it. */
  goneText(): string | null {
    const s = connectionStore.getState(this.id);
    return s.status === "error" ? s.message ?? null : null;
  }

  setGone(text: string | null): void {
    if (this.goneText() === text) return;
    connectionStore.setState(this.id, text ? { status: "error", message: text } : { status: "idle" });
  }

  /** A read that failed: the note is gone when the vault no longer has it, and kept as shown either way. */
  async checkGone(): Promise<void> {
    if (!this.fileName) { this.setGone(null); return; }
    const { vaultFileExists } = await import("../fileBridge");
    const there = await vaultFileExists(getVaultRoot().trim(), this.fileName);
    this.setGone(there === false ? GONE_TEXT : null);
  }

  data(inputs?: { path?: (string | null)[] }): ReturnType<NoteNode["data"]> {
    const wired = readTextInput(inputs?.path, "", "Path");
    const readable = hasFs() || isDemoVaultPath(getVaultRoot());
    // A refresh (all connections, or this card's own timer) re-reads the note here, so a card that is not mounted refreshes too.
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const gen = `${connectionStore.gen()}:${connectionStore.token(this.id)}`;
    const refresh = gen !== this._seenGen;
    this._seenGen = gen;
    connectionStore.askKey(this.id, this.refreshMinutes, inputs?.path?.length ? "wired" : "", wired, this.fileName !== "" && this.goneText() === null);
    // Dedupe on the raw wired value, not fileName (which gains `.md`), or a stable input reloads forever.
    if (!wired) {
      this._wiredPath = "";
      if (refresh && readable && this.fileName) void trackInflight(this.reloadFile(), this.id);
      // An opened document checks its note is still there, without re-reading it.
      else if (!this._checked && readable && this.fileName) { this._checked = true; void this.checkGone(); }
    } else if ((wired !== this._wiredPath || refresh) && readable && !connectionStore.isHeld(this.id)) {
      this._wiredPath = wired;
      void trackInflight(this.loadFromWire(wired, refresh), this.id);
    }
    const base = super.data();
    return base instanceof Promise
      ? base.then((r) => ({ ...r, path: this.fileName }))
      : { ...base, path: this.fileName };
  }

  /** A note renamed or deleted since keeps what was loaded, and says so. */
  async reloadFile(): Promise<void> {
    try {
      const vault = getVaultRoot().trim();
      const { readVaultFile } = await import("../fileBridge");
      await this.applyFile(vault, this.fileName, await readVaultFile(vault, this.fileName));
      this.setGone(null);
    } catch { await this.checkGone(); }
  }

  private async loadFromWire(path: string, force = false): Promise<void> {
    try {
      const vault = getVaultRoot().trim();
      const { readVaultFile, listVaultMarkdownFiles } = await import("../fileBridge");
      const withMd = /\.md$/i.test(path) ? path : `${path}.md`;
      const files = await listVaultMarkdownFiles(vault);
      const base = (path.split("/").pop() ?? path).replace(/\.md$/i, "").toLowerCase();
      const rel = files.includes(withMd) ? withMd
        : files.find((f) => (f.split("/").pop() ?? f).replace(/\.md$/i, "").toLowerCase() === base) ?? null;
      if (!rel) { this.setGone(`No note named "${path}" in the vault.`); return; }
      if (rel === this.fileName && !force) { this.setGone(null); return; }
      await this.applyFile(vault, rel, await readVaultFile(vault, rel));
      this.setGone(null);
    } catch { await this.checkGone(); }
  }

  /** The label follows the note while it is the default, blank, or the previous note's name. */
  adoptFile(rel: string): void {
    const baseOf = (p: string) => (p.split("/").pop() ?? p).replace(/\.md$/i, "");
    const label = this.label.trim();
    if (rel && (label === "" || label === "Import Obsidian Note" || (this.fileName !== "" && label === baseOf(this.fileName)))) {
      this.label = baseOf(rel);
    }
    this.fileName = rel;
  }

  /** An unchanged note still re-reads its column picks, which the plugin edits without touching the note. */
  private async applyFile(vault: string, rel: string, content: string): Promise<void> {
    if (content === this.body && rel === this.fileName) {
      const before = JSON.stringify([this.columnPicks, this.columnUnitPicks, this.nestedPicks]);
      await this.loadColumnPicks(vault);
      if (JSON.stringify([this.columnPicks, this.columnUnitPicks, this.nestedPicks]) === before) return;
    } else {
      this.body = content;
      this.adoptFile(rel);
      await this.loadColumnPicks(vault);
    }
    const { removed, retyped } = this.syncFields();
    const { dropStrandedFrontmatterCables } = await import("../noteFrontmatterSync");
    await dropStrandedFrontmatterCables(this.id, removed, retyped);
    const view = getOwningView(this.id);
    await view?.rerenderNode(this.id);
    const editor = getOwningEditor(this.id);
    if (editor && retyped.length) (await import("../fcReconcile")).reconcileFcTypes(editor, view);
    scheduleConnectionRecalc(this.id);
  }
}
