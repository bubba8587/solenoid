// [[B11]], [[engineering#Untrusted content]], [[vault-read#Which notes are read]]
import { dayOf } from "../dateValue";
import { GraphInput, GraphNode, GraphOutput, GraphSocket } from "../graphModel";
import { frameIn, frameOut, strListOut, strIn, strComboIn, numOut, numListIn, numListOut, strOut, dateOut, dateIn, dateListOut, cubeOut, chartOut, readInput, readTextInput } from "./shared";
import { serialToJsDate } from "./dateSerial";
import { geocodeUrl, parseGeocode, pickGeocodeMatch, geocodeFrame, geocodeTable, MAX_LOOKUPS, LOOKUP_GAP_MS, type GeocodeMatch } from "../geocodeProvider";
import { weatherUrl, parseWeather, forecastChart, placeToday, type TempUnit, type WeatherResult } from "../weatherProvider";
import { holidaysUrl, holidaysOnCore } from "../holidaysProvider";
import { fxLatestUrl, parseFxRate, fxRangeUrl, parseFxSeries, fxSeriesFrame, type FxRate } from "../fxProvider";
import { notesToCube, type VaultNote, type VaultTypeSources } from "../vaultCube";
import { parseMdbaseCollection, mdbaseTypeFor, type MdbaseCollection } from "../mdbaseTypes";
import { parseObsidianTypes } from "../obsidianTypes";
import { parsePluginColumnTypes, parsePluginColumnUnits, parsePluginNestedTables, type PluginColumnTypes, type PluginColumnUnits, type PluginNestedTables } from "../pluginColumnTypes";
import { PLUGIN_DATA_PATH } from "../pluginDataPath";
import { parseDailyNotesConfig } from "../dailyNotesConfig";
import { type TypeMap } from "../vaultTypes";
import { applyFcUnit } from "../unitBridge";
import { isUnitCell, magnitudeOf, unitError } from "../unitValue";
import { dimEqual, isDimensionless } from "../dimension";
import { shapeOfFrameValue, type Shape } from "../frameShape";
import { refreshConnection, connectionStore, ownAndWired, requestNetwork, fetchInBackground, type ConnectionState } from "../connectionStore";
import { isDesktop, hasFs, readFileText, readDataText, readFileBytes, listLocalFilesMatching, joinPath, listVaultMarkdownFiles, pathExists, listMarkdownFiles, readVaultFile, statVaultFile, isInsideVault, dirOfPath, fileNameFromPath } from "../fileBridge";
import { isFullPath, isPickedFile } from "../pickedFiles";
import { getVaultRoot, getCsvFolder, isDemoVaultPath } from "../demoVault";
import { fetchText, fetchBytes } from "../httpBridge";
import { placesOf, routeBlocks, routeUrl, readRouteReply, repeatedNames, routesFrame, MAX_REQUESTS, REQUEST_GAP_MS, type Place, type RouteMatrix } from "../roadProvider";
import type { FrameHint } from "../frameHint";
import type { FrameShapeContext } from "./frameShapeHook";
import { frameFromCells, frameFromRecords, frameFromRows, frameFromColumnar, frameRowCount, cubeRowCount, cubeFromColumns, retypeColumns, type FrameColumn, type FrameValue, type CubeValue, type FrameColType } from "../frame";
import { readParquetFrame, csvToFrame, BrokenCsv, xlsxToFrame, xlsxTables, isFrameRef, readFrame } from "../frameBackend";
import type { XlsxTableInfo } from "../engineWasm";
import { isFilePattern } from "../fileGlob";
import { AppendNode } from "./frame";
import { solError, isSolError, type SolError } from "../errorValue";
import { planFileToPlan, csvPlanToCube } from "../planImport";
import type { ChartValue } from "../chartValue";
import { delimiterHint, isCsvDelimiter, type CsvDelimiter } from "../csvDelimiter";
import { isDateOrder, type DateOrder } from "../dateOrder";

// ─── External-data connection nodes ─────────────────────────────────────────────

export function jsonToFrame(text: string): FrameValue {
  const data = JSON.parse(text);
  if (Array.isArray(data)) {
    if (data.length === 0) return { __frame: true, columns: [] };
    const first = data[0];
    if (Array.isArray(first)) return frameFromRows(data as unknown[][]);
    if (first !== null && typeof first === "object") return frameFromRecords(data as Record<string, unknown>[]);
    return frameFromRows((data as unknown[]).map((v) => [v]));
  }
  if (data !== null && typeof data === "object") {
    return frameFromColumnar(data as Record<string, unknown>);
  }
  throw new Error("Unsupported JSON shape");
}

/** Column type picks as saved: by name, each one of the four types, anything else dropped. */
function pickedColumnTypes(raw: unknown): Record<string, FrameColType> {
  const out: Record<string, FrameColType> = {};
  if (raw && typeof raw === "object") {
    for (const [name, t] of Object.entries(raw)) if (t === "number" || t === "string" || t === "date" || t === "logical") out[name] = t;
  }
  return out;
}

function remoteTextToFrame(text: string, contentType: string, url: string, order = "", shortYears = false, delimiter: CsvDelimiter = "comma"): FrameValue {
  const looksJson =
    /json/i.test(contentType) ||
    /\.json(\?|$)/i.test(url) ||
    /^\s*[[{]/.test(text);
  return looksJson ? jsonToFrame(text) : csvToFrame(text, order, shortYears, delimiter);
}

/** An Excel workbook by its name or address (`.xlsx`, `.xlsm`). */
export function isWorkbookName(name: string): boolean {
  return /\.(xlsx|xlsm)(?=$|[?#])/i.test(name.trim());
}

/** A zip's first bytes, which every workbook starts with: a workbook behind an address with no extension. */
function looksLikeZip(text: string): boolean {
  return text.startsWith("PK\u0003\u0004");
}

/** A workbook's Table (`tree/specs/computation/live-connections.md` § Excel workbooks): the one `tableName` names, or
 *  the only one there is. `tables` lists every Table for the card's picker; `prompt` asks for a pick among several. */
export function readWorkbookTable(bytes: Uint8Array, tableName: string): { frame: FrameValue | SolError | null; tables: XlsxTableInfo[]; prompt?: string } {
  const tables = xlsxTables(bytes);
  if (isSolError(tables)) return { frame: tables, tables: [] };
  const name = tableName.trim() || (tables.length === 1 ? tables[0].name : "");
  if (!name && tables.length > 1) return { frame: null, tables, prompt: `Pick a Table: ${tables.map((t) => t.name).join(", ")}` };
  return { frame: xlsxToFrame(bytes, name), tables };
}

// ─── WEB SOURCE ─────────────────────────────────────────────────────────────────

export class WebSourceNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    frame: "Rows are never saved into the project file. Reopening the document fetches from the URL again.",
  };
  label: string;
  url: string;
  /** An Excel workbook's Table to read; blank reads the only one. */
  tableName: string;
  /** The fetched workbook's Tables, for the picker. */
  xlsxTables: XlsxTableInfo[] = [];
  refreshMinutes: number;
  /** The CSV's date order: a column of dates written in numbers alone reads as dates in it. */
  dateOrder: DateOrder;
  /** A two-digit year is Excel's: 3/15/27 is 2027. Off, a date needs a four-digit year ([[C44]] dateSerials). */
  shortYears: boolean;
  /** What parts a CSV's cells. */
  delimiter: CsvDelimiter;
  /** Column types the user picked in the popup, by column name, over the ones the source reads as. */
  columnTypes: Record<string, FrameColType> = {};
  /** The types the source read as before `columnTypes`, so picking that type again drops the pick. */
  readTypes: Record<string, FrameColType> = {};
  cachedResult: FrameValue | null = null;
  width = 260; height = 200;

  private lastKey: string | undefined;
  private inflightKey: string | undefined;

  constructor(init?: { label?: string; url?: string; refreshMinutes?: number; dateOrder?: DateOrder; shortYears?: boolean; delimiter?: CsvDelimiter; columnTypes?: Record<string, FrameColType>; tableName?: string }) {
    super("WebSource");
    this.label = init?.label ?? "Web Source";
    this.url = init?.url ?? "";
    this.tableName = typeof init?.tableName === "string" ? init.tableName : "";
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.dateOrder = isDateOrder(init?.dateOrder) ? init.dateOrder : "";
    this.shortYears = init?.shortYears === true;
    this.delimiter = isCsvDelimiter(init?.delimiter) ? init.delimiter : "comma";
    this.columnTypes = pickedColumnTypes(init?.columnTypes);
    this.addOutput("frame", frameOut("Frame"));
  }

  data(): { frame: FrameValue | null } {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const ref = this.url.trim();
    const key = connectionStore.key(this.id, `${ref}\u0000${this.dateOrder}\u0000${this.shortYears}\u0000${this.delimiter}\u0000${JSON.stringify(this.columnTypes)}\u0000${this.tableName}`);
    if (key === this.lastKey) { this.inflightKey = key; return { frame: this.cachedResult }; }
    if (ref !== "" && !requestNetwork(this.id, undefined, ref)) return { frame: this.cachedResult };
    if (this.inflightKey !== key) {
      this.inflightKey = key;
      fetchInBackground(this.id, this.fetchFrame(ref, key));
    }
    return { frame: this.cachedResult };
  }

  private async fetchFrame(ref: string, key: string): Promise<{ frame: FrameValue | null }> {
    if (ref === "") {
      this.cachedResult = null;
      this.lastKey = key;
      connectionStore.setState(this.id, { status: "idle" });
      return { frame: null };
    }
    connectionStore.setState(this.id, { status: "loading" });
    try {
      let bytes: Uint8Array | null = null;
      let asRead: FrameValue | null = null;
      if (isWorkbookName(ref)) {
        bytes = (await fetchBytes(ref, { from: this.id })).bytes;
      } else {
        const { text: body, contentType } = await fetchText(ref, { from: this.id });
        // A workbook behind an address with no extension (a share link) is fetched again as the bytes it is.
        if (looksLikeZip(body)) bytes = (await fetchBytes(ref, { from: this.id })).bytes;
        else asRead = remoteTextToFrame(body, contentType, ref, this.dateOrder, this.shortYears, this.delimiter);
      }
      if (this.inflightKey !== key) return { frame: this.cachedResult };
      this.xlsxTables = [];
      if (bytes) {
        const book = readWorkbookTable(bytes, this.tableName);
        this.xlsxTables = book.tables;
        if (!book.frame || isSolError(book.frame)) {
          this.cachedResult = null;
          this.lastKey = key;
          connectionStore.setState(this.id, book.prompt ? { status: "idle", message: book.prompt } : { status: "error", message: (book.frame as SolError).message });
          return { frame: null };
        }
        asRead = book.frame;
      }
      if (!asRead) throw new Error("Nothing to read");
      this.readTypes = Object.fromEntries(asRead.columns.map((c) => [c.name, c.type]));
      const hint = bytes ? null : delimiterHint(asRead.columns[0]?.name, this.delimiter);
      const frame = retypeColumns(asRead, this.columnTypes, this.dateOrder, this.shortYears);
      this.cachedResult = frame;
      this.lastKey = key;
      connectionStore.setState(this.id, {
        status: "ok",
        rows: frameRowCount(frame),
        cols: frame.columns.length,
        fetchedAt: Date.now(),
        ...(hint ? { message: hint } : {}),
      });
      return { frame };
    } catch (e) {
      if (this.inflightKey !== key) return { frame: this.cachedResult };
      this.cachedResult = null;
      this.lastKey = key;
      const msg = e instanceof Error ? e.message : String(e);
      connectionStore.setState(this.id, { status: "error", message: msg });
      return { frame: null };
    }
  }
}

// ─── Shared fetch + status (IMPORT nodes) ───────────────────────────────────────
async function fetchParsed<T>(
  nodeId: string,
  url: string,
  parse: (text: string, contentType: string) => T,
  size: (v: T) => { rows: number; cols: number },
): Promise<T | null> {
  if (url === "") { connectionStore.setState(nodeId, { status: "idle" }); return null; }
  if (!requestNetwork(nodeId, undefined, url)) return null;
  connectionStore.setState(nodeId, { status: "loading" });
  try {
    const { text, contentType } = await fetchText(url, { from: nodeId });
    const v = parse(text, contentType);
    const { rows, cols } = size(v);
    connectionStore.setState(nodeId, { status: "ok", rows, cols, fetchedAt: Date.now() });
    return v;
  } catch (e) {
    connectionStore.setState(nodeId, { status: "error", message: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

function htmlTableToFrame(html: string, index1: number): FrameValue {
  if (typeof DOMParser === "undefined") throw new Error("HTML parsing needs a browser environment.");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const tables = doc.querySelectorAll("table");
  const idx = Math.max(1, Math.floor(index1 || 1)) - 1;
  const table = tables[idx] as HTMLTableElement | undefined;
  if (!table) throw new Error(`No table #${index1} on the page; found ${tables.length}.`);
  const rows = [...table.rows].map((tr) => [...tr.cells].map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim()));
  if (rows.length === 0) return { __frame: true, columns: [] };
  const firstIsHeader = table.tHead != null || [...table.rows[0].cells].every((c) => c.tagName === "TH");
  const headers = firstIsHeader ? rows[0] : [];
  const body = firstIsHeader ? rows.slice(1) : rows;
  return frameFromCells(headers, body);
}

function xpathToList(html: string, query: string): string[] {
  if (typeof DOMParser === "undefined") throw new Error("XML parsing needs a browser environment.");
  const q = query.trim();
  if (q === "") return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  // 7 is XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, written as a literal so the global is never referenced.
  const res = doc.evaluate(q, doc, null, 7, null);
  const out: string[] = [];
  for (let i = 0; i < res.snapshotLength; i++) {
    out.push((res.snapshotItem(i)?.textContent ?? "").replace(/\s+/g, " ").trim());
  }
  return out;
}

// ─── IMPORT HTML (Nth table on a page → Frame) ──────────────────────────────────

export class ImportHtmlNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    frame: "The first row becomes headers only when the page marks it as a header row.",
  };
  label: string;
  url: string;
  tableIndex: number; // 1-based
  cachedResult: FrameValue | null = null;
  width = 260; height = 220;
  private lastKey: string | undefined;
  private inflightKey: string | undefined;
  private inflight: Promise<{ frame: FrameValue | null }> | undefined;

  constructor(init?: { label?: string; url?: string; tableIndex?: number }) {
    super("ImportHtml");
    this.label = init?.label ?? "Import HTML";
    this.url = init?.url ?? "";
    this.tableIndex = init?.tableIndex ?? 1;
    this.addOutput("frame", frameOut("Frame"));
  }

  async data(): Promise<{ frame: FrameValue | null }> {
    const key = connectionStore.key(this.id, `${this.url.trim()}#t=${this.tableIndex}`);
    if (key === this.lastKey) return { frame: this.cachedResult };
    if (this.inflightKey !== key || !this.inflight) {
      this.inflightKey = key;
      this.inflight = this.run(this.url.trim(), key);
    }
    return this.inflight;
  }

  private async run(url: string, key: string): Promise<{ frame: FrameValue | null }> {
    const frame = await fetchParsed(this.id, url, (text) => htmlTableToFrame(text, this.tableIndex), (f) => ({
      rows: frameRowCount(f),
      cols: f.columns.length,
    }));
    this.cachedResult = frame;
    this.lastKey = key;
    return { frame };
  }
}

// ─── IMPORT XML (XPath on a page → text list) ───────────────────────────────────

export class ImportXmlNode extends GraphNode {
  label: string;
  url: string;
  query: string;
  cachedResult: string[] | null = null;
  width = 260; height = 210;
  private lastKey: string | undefined;
  private inflightKey: string | undefined;
  private inflight: Promise<{ values: string[] | null }> | undefined;

  constructor(init?: { label?: string; url?: string; query?: string }) {
    super("ImportXml");
    this.label = init?.label ?? "Import XML";
    this.url = init?.url ?? "";
    this.query = init?.query ?? "";
    this.addOutput("values", strListOut("Values"));
  }

  async data(): Promise<{ values: string[] | null }> {
    const key = connectionStore.key(this.id, `${this.url.trim()}#q=${this.query}`);
    if (key === this.lastKey) return { values: this.cachedResult };
    if (this.inflightKey !== key || !this.inflight) {
      this.inflightKey = key;
      this.inflight = this.run(this.url.trim(), key);
    }
    return this.inflight;
  }

  private async run(url: string, key: string): Promise<{ values: string[] | null }> {
    const values = await fetchParsed(this.id, url, (text) => xpathToList(text, this.query), (l) => ({
      rows: l.length,
      cols: 1,
    }));
    this.cachedResult = values;
    this.lastKey = key;
    return { values };
  }
}

/** A Text column of numbers alone: identifiers the reader kept as written (`identifiers` in `csv.rs`). */
function digitText(c: FrameColumn): boolean {
  const filled = c.type === "string" ? c.values.filter((v) => v !== null) : [];
  return filled.length > 0 && filled.every((v) => typeof v === "string" && Number.isFinite(Number(v)));
}

/** Every file read and stacked into one table, a first column naming each row's file ([[B11]] maximalMerge):
 *  columns meet by name as Append's do, and a file that doesn't read is named in `failed` while the rest load.
 *  Null once `stale` says a newer read took over. */
async function readFilesAsOne(folder: string, files: string[], stale: () => boolean, order: string, shortYears: boolean, delimiter: CsvDelimiter, types: Record<string, FrameColType> = {}, tableName = ""): Promise<{ frame: FrameValue | SolError; perFile: CubeValue | null; failed: string[]; readTypes: Record<string, FrameColType>; tables: XlsxTableInfo[] } | null> {
  const readTypes: Record<string, FrameColType> = {};
  // Every Table the workbooks among the files hold, by name, for the card's picker.
  const tables: XlsxTableInfo[] = [];
  const workbookTable = (bytes: Uint8Array) => {
    const book = readWorkbookTable(bytes, tableName);
    for (const t of book.tables) if (!tables.some((k) => k.name.toLowerCase() === t.name.toLowerCase())) tables.push(t);
    return workbookFrame(book);
  };
  const sources: Array<{ file: string; table: FrameValue }> = [];
  const frames: FrameValue[] = [];
  const read: Array<{ file: string; table: FrameValue }> = [];
  const failed: string[] = [];
  for (const rel of files) {
    try {
      const asRead = /\.parquet$/i.test(rel) ? await readParquetFrame(folder, rel)
        : isWorkbookName(rel) ? workbookTable(await readFileBytes(folder, rel))
          : csvToFrame(await readDataText(folder, rel), order, shortYears, delimiter);
      if (isSolError(asRead)) failed.push(`${rel} (${asRead.message})`);
      else sources.push({ file: rel, table: asRead });
    } catch (e) {
      failed.push(`${rel} (${e instanceof Error ? e.message : String(e)})`);
    }
    if (stale()) return null;
  }
  // A column of identifiers in one file (ZIPs, some with a leading zero) is identifiers in all of them.
  const ids: Record<string, FrameColType> = {};
  for (const { table } of sources) for (const c of table.columns) if (digitText(c)) ids[c.name] = "string";
  for (const { file, table } of sources) {
    for (const c of table.columns) readTypes[c.name] ??= ids[c.name] ?? c.type;
    // Each file is retyped from its own source text before stacking, which keeps no `raw`.
    const f = retypeColumns(table, { ...ids, ...types }, order, shortYears);
    const name = f.columns.some((c) => c.name === "File") ? "Source file" : "File";
    read.push({ file, table: f });
    frames.push({ ...f, columns: [{ name, type: "string", values: Array<string>(frameRowCount(f)).fill(file) }, ...f.columns] });
  }
  if (frames.length === 0) return { frame: solError("#REF!", `None of the ${files.length} files read: ${failed[0]}`), perFile: null, failed, readTypes, tables };
  // The same files unstacked, a row each: its name and its table, for a transform that runs once per file.
  const perFile = cubeFromColumns([
    { name: "File", cells: read.map((r) => r.file), type: "string" },
    { name: "Table", cells: read.map((r) => r.table) },
  ]);
  if (frames.length === 1) return { frame: frames[0], perFile, failed, readTypes, tables };
  const stack = new AppendNode({ valueKeys: frames.map((_, i) => `f${i}`) });
  const out = (await (stack as unknown as { data(inputs: Record<string, unknown[]>): unknown }).data(Object.fromEntries(frames.map((f, i) => [`f${i}`, [f]])))) as { frame: unknown };
  const frame = isFrameRef(out.frame) ? await readFrame(out.frame) : out.frame;
  return stale() ? null : { frame: frame as FrameValue | SolError, perFile, failed, readTypes, tables };
}

/** A workbook's read as one file of many: a pick asked for is that file's error. */
function workbookFrame(book: ReturnType<typeof readWorkbookTable>): FrameValue | SolError {
  return book.frame ?? solError("#REF!", book.prompt ?? "No Table");
}

// ─── LOCAL FILE (a file in the Settings target folder) ──────────────────────────
export class LocalFileNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    frame: "Reads the named file. Rows are never saved into the project file. Empty for a Project XML, GanttProject or Primavera file, which reads as a Plan.",
    plan: "A project plan: Project XML, GanttProject, Primavera XER, or a CSV with Predecessors like 3FS+2d. Tasks nest as the outline. Empty otherwise.",
    files: "With a pattern, the files one by one: a row per file, its name and its table. A Composite set to By row runs once per file; Unnest stacks them. Empty for a single file.",
  };
  label: string;
  fileName: string;
  /** The CSV's date order: a column of dates written in numbers alone reads as dates in it. */
  dateOrder: DateOrder;
  /** A two-digit year is Excel's: 3/15/27 is 2027. Off, a date needs a four-digit year ([[C44]] dateSerials). */
  shortYears: boolean;
  /** What parts a CSV's cells. */
  delimiter: CsvDelimiter;
  /** Column types the user picked in the popup, by column name, over the ones the file reads as. */
  columnTypes: Record<string, FrameColType> = {};
  /** The types the file read as before `columnTypes`, so picking that type again drops the pick. */
  readTypes: Record<string, FrameColType> = {};
  /** An Excel workbook's Table to read (with a pattern, in every file); blank reads the only one. */
  tableName: string;
  /** The workbook's Tables, for the picker. */
  xlsxTables: XlsxTableInfo[] = [];
  cachedPlan: CubeValue | null = null;
  /** A pattern's files unstacked: a row per file, its name and its table. */
  cachedFiles: CubeValue | null = null;
  planNotes: string[] = [];
  refreshMinutes: number;
  cachedResult: FrameValue | SolError | null = null;
  width = 260; height = 210;

  private lastKey: string | undefined;
  private inflightKey: string | undefined;
  private inflight: Promise<{ frame: FrameValue | SolError | null; plan: CubeValue | null }> | undefined;

  constructor(init?: { label?: string; fileName?: string; refreshMinutes?: number; dateOrder?: DateOrder; shortYears?: boolean; delimiter?: CsvDelimiter; columnTypes?: Record<string, FrameColType>; tableName?: string }) {
    super("LocalFile");
    this.label = init?.label ?? "Local File";
    this.fileName = init?.fileName ?? "";
    this.tableName = typeof init?.tableName === "string" ? init.tableName : "";
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.dateOrder = isDateOrder(init?.dateOrder) ? init.dateOrder : "";
    this.shortYears = init?.shortYears === true;
    this.delimiter = isCsvDelimiter(init?.delimiter) ? init.delimiter : "comma";
    if (init?.columnTypes && typeof init.columnTypes === "object") {
      this.columnTypes = pickedColumnTypes(init.columnTypes);
    }
    this.addOutput("frame", frameOut("Frame"));
    this.addOutput("plan", cubeOut("Plan"));
    this.addOutput("files", cubeOut("Files"));
  }

  private static isParquet(name: string): boolean {
    return name.toLowerCase().endsWith(".parquet");
  }

  private static isPlanFile(name: string): boolean {
    return /\.(xml|gan|xer)$/i.test(name);
  }

  async data(): Promise<{ frame: FrameValue | SolError | null; plan: CubeValue | null; files: CubeValue | null }> {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const folder = getCsvFolder();
    const name = this.fileName.trim();
    const key = connectionStore.key(this.id, `${folder}\u0000${name}\u0000${this.dateOrder}\u0000${this.shortYears}\u0000${this.delimiter}\u0000${JSON.stringify(this.columnTypes)}\u0000${this.tableName}`);
    if (key === this.lastKey) return { frame: this.cachedResult, plan: this.cachedPlan, files: this.cachedFiles };
    if (this.inflightKey !== key || !this.inflight) {
      this.inflightKey = key;
      this.inflight = this.load(folder, name, key);
    }
    const out = await this.inflight;
    return { ...out, files: this.cachedFiles };
  }

  private async load(folder: string, name: string, key: string): Promise<{ frame: FrameValue | SolError | null; plan: CubeValue | null }> {
    const parquet = LocalFileNode.isParquet(name);
    const workbook = isWorkbookName(name);
    const stale = () => this.inflightKey !== key;
    const superseded = { frame: null, plan: null };
    this.cachedPlan = null;
    this.cachedFiles = null;
    this.planNotes = [];
    if (!workbook) this.xlsxTables = [];
    const fail = (message: string, status: "idle" | "error" = "error", err?: SolError) => {
      if (stale()) return superseded;
      const out = status === "error" && (err || parquet || workbook) ? (err ?? solError("#REF!", message)) : null;
      this.cachedResult = out;
      this.lastKey = key;
      connectionStore.setState(this.id, { status, message });
      return { frame: out, plan: null };
    };
    // A CSV reads wherever files do (the desktop app, the demo vault, the headless runner's folder); Parquet needs
    // the desktop's reader.
    if (parquet || isFullPath(name) ? !isDesktop() : (!hasFs() && !isDemoVaultPath(folder))) {
      return fail("Desktop app only");
    }
    // A file the user picked outside the data folder ([[live-connections#A file outside the data folder]]).
    const away = isFullPath(name);
    if (away && !isPickedFile(name)) return fail("This file is outside your data folder. Pick it again to let Solenoid read it.");
    if (folder === "" && !away) return fail("Set a target folder in Settings", "idle");
    if (name === "") return fail("Pick a file", "idle");
    if (away) { folder = await dirOfPath(name); name = fileNameFromPath(name); }
    if (!isInsideVault(name)) return fail("The file must be inside the data folder");
    connectionStore.setState(this.id, { status: "loading" });
    try {
      if (isFilePattern(name) && !away) {
        const files = await listLocalFilesMatching(folder, name);
        if (stale()) return superseded;
        if (files.length === 0) return fail(`No CSV, Parquet or Excel file matches ${name}`);
        const read = await readFilesAsOne(folder, files, stale, this.dateOrder, this.shortYears, this.delimiter, this.columnTypes, this.tableName);
        if (!read) return superseded;
        this.xlsxTables = read.tables;
        this.readTypes = read.readTypes;
        // Nothing read because the workbooks hold several Tables and none is picked: the card asks, as one workbook does.
        if (isSolError(read.frame) && !this.tableName.trim() && read.tables.length > 1) {
          return fail(`Pick a Table: ${read.tables.map((t) => t.name).join(", ")}`, "idle");
        }
        if (isSolError(read.frame)) return fail(read.frame.message, "error", read.frame);
        this.lastKey = key;
        this.cachedResult = read.frame;
        this.cachedFiles = read.perFile;
        connectionStore.setState(this.id, {
          status: "ok", rows: frameRowCount(read.frame), cols: read.frame.columns.length, fetchedAt: Date.now(),
          files: files.length - read.failed.length,
          ...(read.failed.length ? { message: `${read.failed.length} didn't read: ${read.failed.slice(0, 3).join("; ")}${read.failed.length > 3 ? "; …" : ""}` } : {}),
        });
        return { frame: read.frame, plan: null };
      }
      if (parquet) {
        const frame = await readParquetFrame(folder, name);
        if (isSolError(frame)) return fail(frame.message, "error", frame);
        if (stale()) return superseded;
        this.lastKey = key;
        this.cachedResult = frame;
        connectionStore.setState(this.id, { status: "ok", rows: frameRowCount(frame), cols: frame.columns.length, fetchedAt: Date.now() });
        return { frame, plan: null };
      }
      if (workbook) {
        const book = readWorkbookTable(await readFileBytes(folder, name), this.tableName);
        if (stale()) return superseded;
        this.xlsxTables = book.tables;
        if (!book.frame) return fail(book.prompt ?? "Pick a Table", "idle");
        if (isSolError(book.frame)) return fail(book.frame.message, "error", book.frame);
        this.readTypes = Object.fromEntries(book.frame.columns.map((c) => [c.name, c.type]));
        const frame = retypeColumns(book.frame, this.columnTypes, this.dateOrder, this.shortYears);
        this.lastKey = key;
        this.cachedResult = frame;
        this.cachedPlan = csvPlanToCube(frame);
        connectionStore.setState(this.id, { status: "ok", rows: frameRowCount(frame), cols: frame.columns.length, fetchedAt: Date.now() });
        return { frame, plan: this.cachedPlan };
      }
      if (LocalFileNode.isPlanFile(name)) {
        const text = await readDataText(folder, name);
        if (stale()) return superseded;
        const plan = planFileToPlan(text);
        if (!plan) throw new Error("Not a Project XML, GanttProject or Primavera file");
        this.lastKey = key;
        this.cachedResult = null;
        this.cachedPlan = plan.cube;
        this.planNotes = plan.unsupported;
        connectionStore.setState(this.id, {
          status: "ok", rows: cubeRowCount(plan.cube), cols: plan.cube.columns.length, fetchedAt: Date.now(),
          ...(plan.unsupported.length ? { message: `Not carried over: ${plan.unsupported.join("; ")}` } : {}),
        });
        return { frame: null, plan: plan.cube };
      }
      const asRead = csvToFrame(await readDataText(folder, name), this.dateOrder, this.shortYears, this.delimiter);
      const hint = delimiterHint(asRead.columns[0]?.name, this.delimiter);
      if (stale()) return superseded;
      this.readTypes = Object.fromEntries(asRead.columns.map((c) => [c.name, c.type]));
      const frame = retypeColumns(asRead, this.columnTypes, this.dateOrder, this.shortYears);
      this.lastKey = key;
      this.cachedResult = frame;
      this.cachedPlan = csvPlanToCube(frame);
      connectionStore.setState(this.id, {
        status: "ok",
        rows: frameRowCount(frame),
        cols: frame.columns.length,
        fetchedAt: Date.now(),
        ...(hint ? { message: hint } : {}),
      });
      return { frame, plan: this.cachedPlan };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return fail(message, "error", e instanceof BrokenCsv ? solError("#REF!", message) : undefined);
    }
  }
}

// ─── GEOCODE (place names → lat / lon / timezone, a row each) ────────────────────
export class GeocodeNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    place: "A place name, or a list of them such as a table's column. Add the state or country to say which one: Paris, Texas.",
    found: "A row per place: [Place], [Lat], [Lon], [Time zone], the IANA name such as America/Boise. A list adds [Searched], each name as it came in, to join on. Weather and Road Routes read it as it stands.",
  };
  label: string;
  stringLiterals: Record<string, string> = {};
  pickedLabel = "";
  width = 240; height = 200;
  /** One name's matches, for the card's pick list; a list takes each name's top match. */
  matches: GeocodeMatch[] = [];
  /** The Place frame the last pass gave, which the card shows. */
  cachedResult: FrameValue | SolError | null = null;
  private _lastFetchKey: string | undefined;
  private _isList = false;
  /** Every name looked up since the last refresh, so a list that gains a place asks for that one alone. */
  private _found = new Map<string, GeocodeMatch[]>();
  private _foundStamp = "";
  private _failed: { key: string; message: string } | null = null;

  constructor(init?: { label?: string; pickedLabel?: string }) {
    super("Geocode");
    this.label = init?.label ?? "Geocode";
    this.pickedLabel = init?.pickedLabel ?? "";
    this.addInput("place", strComboIn("Place"));
    this.addOutput("found", frameOut("Place"));
  }

  frameShape(): Shape {
    return shapeOfFrameValue(this._isList ? geocodeTable([], new Map(), "") : geocodeFrame(null));
  }

  data(inputs: { place?: unknown[] }): { found: FrameValue | SolError | null } {
    const answer = (found: FrameValue | SolError | null) => { this.cachedResult = found; return { found }; };
    const raw = readInput<unknown>(inputs.place, this.stringLiterals.place ?? "");
    this._isList = Array.isArray(raw);
    const asked = (Array.isArray(raw) ? raw.flat() : [raw]).map((v) => (typeof v === "string" ? v.trim() : isSolError(v) ? v : ""));
    const names = [...new Set(asked.filter((v): v is string => typeof v === "string" && v !== ""))];
    const stamp = `${connectionStore.gen()}:${connectionStore.token(this.id)}`;
    const key = connectionStore.key(this.id, JSON.stringify(names));
    if (names.length === 0 || names.length > MAX_LOOKUPS) {
      this._lastFetchKey = key;
      this.matches = [];
      if (connectionStore.getState(this.id).status !== "idle") connectionStore.setState(this.id, { status: "idle" });
      if (names.length > 0) return answer(solError("#DOMAIN!", `${names.length} different places: Geocode looks up at most ${MAX_LOOKUPS}, to keep within the free service's limits`));
      return answer(this._isList ? geocodeTable(asked, this._found, "") : null);
    }
    if (key !== this._lastFetchKey && requestNetwork(this.id)) {
      // Commit the key only once the fetch launches, so a gated pass asks again.
      this._lastFetchKey = key;
      this._failed = null;
      if (stamp !== this._foundStamp) { this._foundStamp = stamp; this._found = new Map(); }
      fetchInBackground(this.id, this.lookUp(key, names, this._found));
    }
    const failure = this._failed?.key === key ? this._failed.message : null;
    // Until every name has landed, the last whole table stands.
    if (key !== this._lastFetchKey || (failure === null && names.some((n) => !this._found.has(n)))) return { found: this.cachedResult };
    if (this._isList) { this.matches = []; return answer(geocodeTable(asked, this._found, failure ?? "")); }
    this.matches = this._found.get(names[0]) ?? [];
    const m = pickGeocodeMatch(this.matches, this.pickedLabel);
    return answer(m ? geocodeFrame(m) : null);
  }

  private async lookUp(key: string, names: string[], found: Map<string, GeocodeMatch[]>): Promise<void> {
    const missing = names.filter((n) => !found.has(n));
    let failure: string | null = null;
    let landed = 0;
    const say = () => connectionStore.setState(this.id, { status: "loading", message: missing.length > 1 ? `Looking up ${landed} of ${missing.length}…` : undefined });
    const ask = async (name: string) => {
      try {
        const { text } = await fetchText(geocodeUrl(name));
        found.set(name, parseGeocode(text));
        landed++;
        if (this._lastFetchKey === key && failure === null) say();
      } catch (e) {
        failure ??= e instanceof Error ? e.message : String(e);
      }
    };
    say();
    const asks: Promise<void>[] = [];
    for (const name of missing) {
      if (asks.length > 0) await new Promise((r) => setTimeout(r, LOOKUP_GAP_MS));
      if (this._lastFetchKey !== key || failure !== null) break;
      asks.push(ask(name));
    }
    await Promise.all(asks);
    if (this._lastFetchKey !== key) return;
    if (failure !== null) {
      this._failed = { key, message: failure };
      connectionStore.setState(this.id, { status: "error", message: failure });
      return;
    }
    const none = names.filter((n) => found.get(n)?.length === 0);
    connectionStore.setState(this.id, none.length === names.length
      ? { status: "error", message: "No match" }
      : { status: "ok", rows: names.length, cols: 1, fetchedAt: Date.now(), message: none.length > 0 ? `${none.length} of ${names.length} not found: ${none.slice(0, 3).join("; ")}${none.length > 3 ? "…" : ""}` : undefined });
  }
}

// ─── WEATHER (Open-Meteo forecast: a Daily frame + Now scalars) ─────────────────
export class WeatherNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    place: "[name], [lat], [lon], in that order whatever the headers, as Geocode outputs; the first row is the place.",
    daily: "One row per day: date, rain mm, rain %, high, low, ET₀, condition. Past and future in one frame; split with a Frame Filter against TODAY.",
    temp: "The current temperature, carrying its °C/°F unit downstream.",
    chart: "Forecast figure showing daily highs, lows, rain, and sky conditions with today marked, ready for a Dashboard or Display.",
  };
  static frameHints: Record<string, FrameHint> = {
    place: { columns: [
      { name: "Place", type: "string", cells: ["Boise", "Austin", "Paris"] },
      { name: "Lat", type: "number", cells: [43.62, 30.27, 48.86] },
      { name: "Lon", type: "number", cells: [-116.2, -97.74, 2.35] },
    ] },
  };
  label: string;
  unit: TempUnit;
  pastDays: number;
  forecastDays: number;
  refreshMinutes: number;
  width = 240; height = 280;
  cached: WeatherResult | null = null;
  /** The forecast figure the last pass made, which the card previews. */
  cachedChart: ChartValue | null = null;
  private _lastKey: string | undefined;

  constructor(init?: { label?: string; unit?: TempUnit; pastDays?: number; forecastDays?: number; refreshMinutes?: number }) {
    super("Weather");
    this.label = init?.label ?? "Weather";
    this.unit = init?.unit === "F" ? "F" : "C";
    this.pastDays = init?.pastDays ?? 0;
    this.forecastDays = init?.forecastDays ?? 7;
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.addInput("place", frameIn("Place"));
    this.addOutput("daily", frameOut("Daily"));
    this.addOutput("temp", numOut("Now"));
    this.addOutput("condition", strOut("Condition"));
    this.addOutput("chart", chartOut("Forecast"));
  }

  frameShape(): Shape {
    return shapeOfFrameValue(parseWeather("{}", this.unit).daily);
  }

  async data(inputs: { place?: unknown[] }): Promise<{ daily: FrameValue | SolError | null; temp: unknown; condition: string | null; chart: ChartValue | null }> {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const frame = await readFrame(inputs.place?.[0]);
    // An error answers for the card: a fetch still out is dropped, and the last place's chart goes with it.
    const failed = (err: SolError) => {
      connectionStore.key(this.id, "");
      this._lastKey = undefined;
      this.cachedChart = null;
      connectionStore.setState(this.id, { status: "idle" });
      return { daily: err, temp: err, condition: null, chart: null };
    };
    if (isSolError(frame)) return failed(frame);
    let at: Place | undefined;
    try {
      at = frame ? placesOf(frame, "Place")?.[0] : undefined;
    } catch (e) {
      return failed(isSolError(e) ? e : solError("#VALUE!", e instanceof Error ? e.message : String(e)));
    }
    const have = at !== undefined;
    const key = at
      ? connectionStore.askKey(this.id, this.refreshMinutes, `${this.unit},${this.pastDays},${this.forecastDays}`, `${at[0]},${at[1]}`)
      : connectionStore.key(this.id, "");
    if (key !== this._lastKey) {
      if (!have) {
        this._lastKey = key;
        this.cached = null;
        connectionStore.setState(this.id, { status: "idle" });
      } else if (at && requestNetwork(this.id)) {
        this._lastKey = key;
        fetchInBackground(this.id, this.fetchWeather(at[0], at[1]));
      }
    }
    const c = this.cached;
    const fcUnit = this.unit === "F" ? "degF" : "degC";
    this.cachedChart = c ? forecastChart(c.daily, this.unit, placeToday(c.utcOffsetSeconds), this.label) : null;
    return {
      daily: c?.daily ?? null,
      temp: c?.nowTemp != null ? applyFcUnit(c.nowTemp, fcUnit) : null,
      condition: c?.nowCondition ?? null,
      chart: this.cachedChart,
    };
  }

  private async fetchWeather(lat: number, lon: number): Promise<void> {
    const key = this._lastKey;
    connectionStore.setState(this.id, { status: "loading" });
    try {
      const { text } = await fetchText(weatherUrl(lat, lon, this.unit, this.pastDays, this.forecastDays));
      if (this._lastKey !== key) return;
      this.cached = parseWeather(text, this.unit);
      connectionStore.setState(this.id, { status: "ok", rows: frameRowCount(this.cached.daily), cols: this.cached.daily.columns.length, fetchedAt: Date.now() });
    } catch (e) {
      if (this._lastKey !== key) return;
      this.cached = null;
      connectionStore.setState(this.id, { status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
}

// ─── ROAD ROUTES (OSRM over OpenStreetMap: road distance and drive time, every From to every To) ─────────────────
export class RoadRoutesNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    from: "A place per row: [name], [lat], [lon], in that order whatever the headers, as Geocode outputs.",
    to: "A place per row: [name], [lat], [lon], in that order whatever the headers.",
    routes: "Every From row with every To row, From's columns first, then Road Distance (mi) and Drive Time (min), one way. A pair no road joins is #N/A. Rows are never saved into the project file.",
  };
  static frameHints: Record<string, FrameHint> = {
    from: { columns: [
      { name: "Depot", type: "string", cells: ["Austin", "Houston", "Dallas"] },
      { name: "Lat", type: "number", cells: [30.27, 29.76, 32.78] },
      { name: "Lon", type: "number", cells: [-97.74, -95.37, -96.8] },
    ] },
    to: { columns: [
      { name: "Stop", type: "string", cells: ["Waco", "Bryan", "Victoria"] },
      { name: "Lat", type: "number", cells: [31.55, 30.67, 28.81] },
      { name: "Lon", type: "number", cells: [-97.15, -96.37, -97.0] },
    ] },
  };
  label: string;
  refreshMinutes: number;
  width = 250; height = 220;
  cachedResult: FrameValue | SolError | null = null;
  /** What the card says of names a side holds more than once. */
  repeats: string[] = [];
  private _lastKey: string | undefined;
  /** The routes that landed last, for which places, and what the status row said of them. */
  private _matrix: { key: string; m: RouteMatrix; state: ConnectionState } | null = null;
  private _failed: { key: string; error: SolError } | null = null;

  constructor(init?: { label?: string; refreshMinutes?: number }) {
    super("Road Routes");
    this.label = init?.label ?? "Road Routes";
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.addInput("from", frameIn("From"));
    this.addInput("to", frameIn("To"));
    this.addOutput("routes", frameOut("Routes"));
  }

  frameShape(_outKey: string, ctx: FrameShapeContext): Shape | null {
    const f = ctx.inputShape("from"), t = ctx.inputShape("to");
    if (!f || !t) return null;
    return { ...f, columns: [...f.columns, ...t.columns, { name: "Road Distance", type: "number" }, { name: "Drive Time", type: "number" }] };
  }

  async data(inputs: Record<string, unknown[] | undefined>): Promise<{ routes: FrameValue | SolError | null }> {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const answer = (routes: FrameValue | SolError | null) => { this.cachedResult = routes; return { routes }; };
    // Nothing to route, or an error: a fetch still out is dropped, so it can't land as "ok" under this answer.
    const settled = (routes: SolError | null) => {
      connectionStore.key(this.id, "");
      this._lastKey = undefined;
      connectionStore.setState(this.id, { status: "idle" });
      this.repeats = [];
      return answer(routes);
    };
    const from = await readFrame(inputs.from?.[0]);
    const to = await readFrame(inputs.to?.[0]);
    if (isSolError(from)) return settled(from);
    if (isSolError(to)) return settled(to);
    if (!from || !to) return settled(null);
    let fp: Place[] | null, tp: Place[] | null;
    try {
      fp = placesOf(from, "From");
      tp = placesOf(to, "To");
    } catch (e) {
      return settled(isSolError(e) ? e : solError("#VALUE!", e instanceof Error ? e.message : String(e)));
    }
    if (!fp || !tp) return settled(null);
    const places = [fp, tp];
    if (fp.length === 0 || tp.length === 0) return settled(null);
    const blocks = routeBlocks(fp.length, tp.length);
    if (blocks.length > MAX_REQUESTS) {
      return settled(solError("#DOMAIN!", `${fp.length} × ${tp.length} routes take ${blocks.length} requests of the free route server, which allows one a second: Road Routes asks it at most ${MAX_REQUESTS}`));
    }
    this.repeats = [repeatedNames(from, "From"), repeatedNames(to, "To")].filter((r) => r !== null);
    const key = connectionStore.askKey(this.id, this.refreshMinutes, "", JSON.stringify(places));
    // The standing table is of the places it was asked for, not the ones wired in now.
    if (connectionStore.isHeld(this.id)) return { routes: this.cachedResult };
    if (key !== this._lastKey && this._matrix?.key === key) {
      // The places are back to the ones whose routes are here, after an error or a blank upstream or a change undone.
      this._lastKey = key;
      connectionStore.setState(this.id, this._matrix.state);
    } else if (key !== this._lastKey && requestNetwork(this.id)) {
      // Commit the key only once the fetch launches, so a gated pass asks again.
      this._lastKey = key;
      fetchInBackground(this.id, this.fetchRoutes(key, fp, tp, blocks, from.columns.length + to.columns.length + 2));
    }
    if (this._failed?.key === key) return answer(this._failed.error);
    // Until this key's routes land, the last table stands: it is whole, if old.
    if (this._matrix?.key !== key) return { routes: this.cachedResult };
    return answer(routesFrame(from, to, this._matrix.m));
  }

  private async fetchRoutes(key: string, from: Place[], to: Place[], blocks: ReturnType<typeof routeBlocks>, cols: number): Promise<void> {
    const n = to.length;
    const m: RouteMatrix = { miles: Array(from.length * n).fill(null), minutes: Array(from.length * n).fill(null), fromSnap: Array(from.length).fill(0), toSnap: Array(n).fill(0) };
    try {
      for (let b = 0; b < blocks.length; b++) {
        if (this._lastKey !== key) return;
        connectionStore.setState(this.id, { status: "loading", message: blocks.length > 1 ? `Routing ${b + 1} of ${blocks.length}…` : undefined });
        if (b > 0) await new Promise((r) => setTimeout(r, REQUEST_GAP_MS));
        if (this._lastKey !== key) return;
        const { from: [f0, f1], to: [t0, t1] } = blocks[b];
        const { text } = await fetchText(routeUrl(from.slice(f0, f1), to.slice(t0, t1)));
        const r = readRouteReply(text);
        for (let i = f0; i < f1; i++) {
          m.fromSnap[i] = r.fromSnap[i - f0] ?? 0;
          for (let j = t0; j < t1; j++) {
            m.miles[i * n + j] = r.miles[i - f0]?.[j - t0] ?? null;
            m.minutes[i * n + j] = r.minutes[i - f0]?.[j - t0] ?? null;
          }
        }
        for (let j = t0; j < t1; j++) m.toSnap[j] = r.toSnap[j - t0] ?? 0;
      }
      if (this._lastKey !== key) return;
      this._matrix = { key, m, state: { status: "ok", rows: from.length * n, cols, fetchedAt: Date.now() } };
      this._failed = null;
      connectionStore.setState(this.id, this._matrix.state);
    } catch (e) {
      if (this._lastKey !== key) return;
      const message = isSolError(e) ? e.message : e instanceof Error ? e.message : String(e);
      this._failed = { key, error: isSolError(e) ? e : solError("#ERROR!", message) };
      connectionStore.setState(this.id, { status: "error", message });
    }
  }
}

// ─── HOLIDAYS (Nager.Date: a year's public holidays as a frame + a date list) ────
export class HolidaysNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    frame: "One row per holiday: date, English name, local name.",
    dates: "Every holiday's date. Skipped by NETWORKDAYS and WORKDAY.",
    next: "Whole days until the next holiday, counting from today.",
  };
  label: string;
  country: string;
  region: string;
  year: number;
  refreshMinutes: number;
  width = 240; height = 250;
  /** The last reply's text, read afresh against the region on each pass. */
  cached: string | null = null;
  private _lastKey: string | undefined;

  constructor(init?: { label?: string; country?: string; region?: string; year?: number; refreshMinutes?: number }) {
    super("Holidays");
    this.label = init?.label ?? "Holidays";
    this.country = init?.country ?? "";
    this.region = init?.region ?? "";
    this.year = init?.year ?? 0;
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.addOutput("frame", frameOut("Holidays"));
    this.addOutput("dates", dateListOut("Dates"));
    this.addOutput("next", numOut("Days to next"));
  }

  frameShape(): Shape {
    return shapeOfFrameValue(holidaysOnCore("[]", "", 0).frame);
  }

  private static todaySerial(): number {
    const d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000 + 25569;
  }

  /** The holidays that apply in the card's region, and the days to the next. */
  applicable(): { frame: FrameValue; next: number | null } {
    return holidaysOnCore(this.cached ?? "[]", this.region, HolidaysNode.todaySerial());
  }

  data(): { frame: FrameValue; dates: number[]; next: number | null } {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const country = this.country.trim();
    const year = this.year || new Date().getFullYear();
    const key = connectionStore.key(this.id, country ? `${country},${year}` : "");
    if (key !== this._lastKey) {
      if (country === "") {
        this._lastKey = key;
        this.cached = null;
        connectionStore.setState(this.id, { status: "idle" });
      } else if (requestNetwork(this.id)) {
        this._lastKey = key;
        fetchInBackground(this.id, this.fetchHolidays(year, country));
      }
    }
    const { frame, next } = this.applicable();
    return { frame, dates: (frame.columns[0]?.values ?? []) as number[], next };
  }

  private async fetchHolidays(year: number, country: string): Promise<void> {
    const key = this._lastKey;
    connectionStore.setState(this.id, { status: "loading" });
    try {
      const { text } = await fetchText(holidaysUrl(year, country));
      if (this._lastKey !== key) return;
      this.cached = text;
      const rows = frameRowCount(holidaysOnCore(text, "", 0).frame);
      connectionStore.setState(this.id, rows === 0
        ? { status: "error", message: "No holidays" }
        : { status: "ok", rows, cols: 3, fetchedAt: Date.now() });
    } catch (e) {
      if (this._lastKey !== key) return;
      this.cached = null;
      connectionStore.setState(this.id, { status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
}

// ─── CURRENCY / FX (Frankfurter: convert an amount, forward the target currency) ──
export type FxMode = "spot" | "history";

export const FX_MODE_META: Record<FxMode, { label: string }> = {
  spot:    { label: "Spot" },
  history: { label: "History" },
};

const FX_INPUTS: Record<FxMode, string[]> = {
  spot:    ["amount", "from", "to"],
  history: ["from", "to", "from_date", "to_date"],
};
const FX_OUTPUTS: Record<FxMode, string[]> = {
  spot:    ["converted", "rate", "asof"],
  history: ["frame"],
};

function fxSerialToIso(serial: number): string {
  return serialToJsDate(serial).toISOString().slice(0, 10);
}
function isoDaysFromNow(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

/** The amount in the To currency, #UNIT! when it carries another currency than From ([[C25]] firstClassUnits), an error passed on ([[C24]] arraySemantics); null waits for the rate. */
function convertAmount(amount: unknown, from: string, to: string, rate: number | null, held: boolean): unknown {
  if (amount == null || amount === "") return null;
  if (isSolError(amount)) return amount;
  if (isUnitCell(amount) && !isDimensionless(amount.dim)) {
    if (!dimEqual(amount.dim, { currency: 1 })) return unitError("The amount must be money or a plain number.");
    if (amount.display && amount.display !== from) return unitError(held
      ? `The amount is in ${amount.display.toUpperCase()}, but this rate is from ${from.toUpperCase()}. Refresh to get the new one.`
      : `The amount is in ${amount.display.toUpperCase()}, but From is ${from.toUpperCase() || "blank"}.`);
  }
  const n = magnitudeOf(amount);
  if (!Number.isFinite(n)) return null;
  return rate == null ? null : applyFcUnit(n * rate, to);
}

export class FxNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    amount: "How much, in the From currency: one amount or a list.",
    from: "The currency to convert out of.",
    to: "The currency to convert into.",
    from_date: "The history range's start. Blank means 90 days back.",
    to_date: "The history range's end. Blank means today.",
    converted: "The amount in the To currency, carrying that currency downstream.",
    rate: "Units of To per one From, on the as-of date.",
    asof: "The date these ECB reference rates are from.",
    frame: "One row per business day in the range: the date and the rate.",
  };
  /** Receives the amount's currency tag so a mismatch with From is caught. */
  unitAware = true;
  label: string;
  mode: FxMode;
  literals: Record<string, number> = { amount: 1 };
  stringLiterals: Record<string, string> = { from: "", to: "", from_date: "", to_date: "" };
  refreshMinutes: number;
  width = 240; height = 250;
  cached: FxRate | null = null;
  cachedSeries: FrameValue | null = null;
  private _ratePair: [from: string, to: string] | null = null;
  private _lastKey: string | undefined;

  constructor(init?: { label?: string; mode?: FxMode; refreshMinutes?: number }) {
    super("Fx");
    this.label = init?.label ?? "Currency";
    this.mode = init?.mode ?? "spot";
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    for (const k of FX_INPUTS[this.mode]) this.addInput(k, this.makeInput(k));
    for (const k of FX_OUTPUTS[this.mode]) this.addOutput(k, this.makeOutput(k));
    if (this.mode === "history") this.seedDefaultRange();
  }

  private makeInput(key: string): GraphInput<GraphSocket> {
    switch (key) {
      case "amount":    return numListIn("Amount");
      case "from":      return strIn("From");
      case "to":        return strIn("To");
      case "from_date": return dateIn("From date");
      default:          return dateIn("To date");
    }
  }
  private makeOutput(key: string): GraphOutput<GraphSocket> {
    switch (key) {
      case "converted": return numListOut("Converted");
      case "rate":      return numOut("Rate");
      case "asof":      return dateOut("As of");
      default:          return frameOut("Rates");
    }
  }

  frameShape(): Shape {
    return shapeOfFrameValue(fxSeriesFrame());
  }

  keysDroppedBySwitch(next: FxMode): { inputs: string[]; outputs: string[] } {
    return {
      inputs: FX_INPUTS[this.mode].filter((k) => !FX_INPUTS[next].includes(k)),
      outputs: FX_OUTPUTS[this.mode].filter((k) => !FX_OUTPUTS[next].includes(k)),
    };
  }

  setMode(next: FxMode): void {
    if (next === this.mode) return;
    this.mode = next;
    for (const k of Object.keys(this.inputs)) if (!FX_INPUTS[next].includes(k)) this.removeInput(k);
    for (const k of Object.keys(this.outputs)) if (!FX_OUTPUTS[next].includes(k)) this.removeOutput(k);
    for (const k of FX_INPUTS[next]) if (!this.inputs[k]) this.addInput(k, this.makeInput(k));
    for (const k of FX_OUTPUTS[next]) if (!this.outputs[k]) this.addOutput(k, this.makeOutput(k));
    if (next === "history") this.seedDefaultRange();
    this._lastKey = undefined;
  }

  private seedDefaultRange(): void {
    if (!this.stringLiterals.to_date) this.stringLiterals.to_date = isoDaysFromNow(0);
    if (!this.stringLiterals.from_date) this.stringLiterals.from_date = isoDaysFromNow(-90);
  }

  data(inputs: Record<string, unknown[] | undefined>): Record<string, unknown> {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    return this.mode === "history" ? this.dataHistory(inputs) : this.dataSpot(inputs);
  }

  private dataSpot(inputs: Record<string, unknown[] | undefined>): { converted: unknown; rate: number | null; asof: number | null } {
    const amount = readInput<unknown>(inputs.amount, this.literals.amount ?? 1);
    const fromRaw = readInput(inputs.from as (string | string[])[] | undefined, this.stringLiterals.from ?? "");
    const toRaw = readInput(inputs.to as (string | string[])[] | undefined, this.stringLiterals.to ?? "");
    const from = (typeof fromRaw === "string" ? fromRaw : "").trim().toUpperCase();
    const to = (typeof toRaw === "string" ? toRaw : "").trim().toUpperCase();
    const have = from !== "" && to !== "";
    const key = have
      ? connectionStore.askKey(this.id, this.refreshMinutes, ...ownAndWired("spot", [[inputs.from, from], [inputs.to, to]]))
      : connectionStore.key(this.id, "");
    if (key !== this._lastKey) {
      if (!have) {
        this._lastKey = key;
        this.cached = null;
        connectionStore.setState(this.id, { status: "idle" });
      } else if (requestNetwork(this.id)) {
        this._lastKey = key;
        fetchInBackground(this.id, this.fetchRate(from, to));
      }
    }
    const rate = this.cached?.rate ?? null;
    // A list of amounts converts item by item at the one rate.
    // In the currencies the rate is for: another pair's waits for its fetch, or for the next refresh.
    const [rateFrom, rateTo] = (rate !== null && this._ratePair ? this._ratePair : [from, to]).map((c) => c.toLowerCase());
    const held = connectionStore.isHeld(this.id);
    const converted = Array.isArray(amount)
      ? amount.map((a) => convertAmount(a, rateFrom, rateTo, rate, held))
      : convertAmount(amount, rateFrom, rateTo, rate, held);
    const asof = this.cached && Number.isFinite(this.cached.serial) ? this.cached.serial : null;
    return { converted, rate, asof };
  }

  private dataHistory(inputs: Record<string, unknown[] | undefined>): { frame: FrameValue } {
    const fromRaw = readInput(inputs.from as (string | string[])[] | undefined, this.stringLiterals.from ?? "");
    const toRaw = readInput(inputs.to as (string | string[])[] | undefined, this.stringLiterals.to ?? "");
    const from = (typeof fromRaw === "string" ? fromRaw : "").trim().toUpperCase();
    const to = (typeof toRaw === "string" ? toRaw : "").trim().toUpperCase();
    const start = this.readDate(inputs.from_date, this.stringLiterals.from_date, -90);
    const end = this.readDate(inputs.to_date, this.stringLiterals.to_date, 0);
    const have = from !== "" && to !== "" && start !== "" && end !== "";
    const key = have
      ? connectionStore.askKey(this.id, this.refreshMinutes, ...ownAndWired("history", [[inputs.from, from], [inputs.to, to], [inputs.from_date, start], [inputs.to_date, end]]))
      : connectionStore.key(this.id, "");
    if (key !== this._lastKey) {
      if (!have) {
        this._lastKey = key;
        this.cachedSeries = null;
        connectionStore.setState(this.id, { status: "idle" });
      } else if (requestNetwork(this.id)) {
        this._lastKey = key;
        fetchInBackground(this.id, this.fetchSeries(from, to, start, end));
      }
    }
    return { frame: this.cachedSeries ?? fxSeriesFrame() };
  }

  private readDate(wired: unknown[] | undefined, literal: string | undefined, dayOffset: number): string {
    if (wired && wired.length > 0) {
      const day = dayOf(wired[0]);
      return day !== null ? fxSerialToIso(day) : "";
    }
    const iso = (literal ?? "").trim();
    return iso !== "" ? iso : isoDaysFromNow(dayOffset);
  }


  private async fetchRate(from: string, to: string): Promise<void> {
    const key = this._lastKey;
    connectionStore.setState(this.id, { status: "loading" });
    try {
      const { text } = await fetchText(fxLatestUrl(from, to));
      if (this._lastKey !== key) return;
      const parsed = parseFxRate(text, to);
      this.cached = parsed;
      this._ratePair = [from, to];
      connectionStore.setState(this.id, parsed.rate == null
        ? { status: "error", message: `No ${from}→${to} rate` }
        : { status: "ok", rows: 1, cols: 1, fetchedAt: Date.now() });
    } catch (e) {
      if (this._lastKey !== key) return;
      this.cached = null;
      connectionStore.setState(this.id, { status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private async fetchSeries(from: string, to: string, start: string, end: string): Promise<void> {
    const key = this._lastKey;
    connectionStore.setState(this.id, { status: "loading" });
    try {
      const { text } = await fetchText(fxRangeUrl(from, to, start, end));
      if (this._lastKey !== key) return;
      const series = parseFxSeries(text, to);
      this.cachedSeries = series;
      const rows = frameRowCount(series);
      connectionStore.setState(this.id, rows === 0
        ? { status: "error", message: `No ${from}→${to} history` }
        : { status: "ok", rows, cols: 2, fetchedAt: Date.now() });
    } catch (e) {
      if (this._lastKey !== key) return;
      this.cachedSeries = null;
      connectionStore.setState(this.id, { status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
}

// ─── VAULT FOLDER (an Obsidian folder of notes → ONE cube) ───────────────────────

function nameGlobToRegExp(glob: string): RegExp {
  let re = "";
  for (const ch of glob) {
    if (ch === "*") re += ".*";
    else if (ch === "?") re += ".";
    else if (".+^${}()|[]\\".includes(ch)) re += "\\" + ch;
    else re += ch;
  }
  return new RegExp(`^${re}$`, "i");
}

function mdbaseHintFor(collections: Map<string, MdbaseCollection>, folder: string, vaultRelPath: string): TypeMap {
  if (collections.size === 0) return {};
  const readRootRel = folder && vaultRelPath.startsWith(`${folder}/`) ? vaultRelPath.slice(folder.length + 1) : vaultRelPath;
  let best: { key: string; coll: MdbaseCollection } | null = null;
  for (const [key, coll] of collections) {
    const inside = key === "" || readRootRel === key || readRootRel.startsWith(`${key}/`);
    if (!inside) continue;
    if (!best || key.length > best.key.length) best = { key, coll };
  }
  if (!best) return {};
  const collRel = best.key ? readRootRel.slice(best.key.length + 1) : readRootRel;
  return mdbaseTypeFor(best.coll, collRel);
}

export class VaultFolderNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    folder: "The vault subfolder to read. Blank reads the whole vault.",
    glob: "A file-name filter such as 2026-*. Blank keeps every note.",
    cube: "One row per note: the file columns, then every frontmatter key, with lists and nested tables kept in the cells. A note's checklist items, tables and inline fields join them when ticked. Notes are never saved into the project file.",
  };
  label: string;
  folder: string;
  glob: string;
  includeBody: boolean;
  /** The body as data: a note's checklist items, its pipe tables, and its inline `key:: value` fields. */
  includeTasks: boolean;
  includeTables: boolean;
  includeFields: boolean;
  /** A `backlinks` column: the notes anywhere in the vault that link to each note. Reads every note in the vault. */
  includeBacklinks: boolean;
  nameFormat: string;
  refreshMinutes: number;
  width = 260; height = 240;
  cached: CubeValue | null = null;
  private _lastKey: string | undefined;
  private _folder = "";
  private _glob = "";
  /** The notes last read, each with when it was last changed. */
  private _files: string | null = null;
  private _reading = 0;
  private _lookAgain = false;

  constructor(init?: {
    label?: string; folder?: string; glob?: string; includeBody?: boolean; includeTasks?: boolean; includeTables?: boolean;
    includeFields?: boolean; includeBacklinks?: boolean; nameFormat?: string; refreshMinutes?: number;
  }) {
    super("VaultFolder");
    this.label = init?.label ?? "Vault Folder";
    this.folder = init?.folder ?? "";
    this.glob = init?.glob ?? "";
    this.includeBody = init?.includeBody ?? false;
    this.includeTasks = init?.includeTasks ?? false;
    this.includeTables = init?.includeTables ?? false;
    this.includeFields = init?.includeFields ?? false;
    this.includeBacklinks = init?.includeBacklinks ?? false;
    this.nameFormat = init?.nameFormat ?? "";
    this.refreshMinutes = init?.refreshMinutes ?? 0;
    this.addInput("folder", strIn("Folder"));
    this.addInput("glob", strIn("Filter"));
    this.addOutput("cube", cubeOut("Notes"));
  }

  data(inputs?: { folder?: (string | null)[]; glob?: (string | null)[] }): { cube: CubeValue | null } {
    connectionStore.autoRefresh(this.id, this.refreshMinutes);
    const folder = readTextInput(inputs?.folder, this.folder, "Folder").replace(/^\/+|\/+$/g, "");
    const glob = readTextInput(inputs?.glob, this.glob, "Filter");
    const vault = getVaultRoot();
    const reads = [this.includeBody, this.includeTasks, this.includeTables, this.includeFields, this.includeBacklinks].map((on) => (on ? 1 : 0)).join("");
    const key = connectionStore.askKey(this.id, this.refreshMinutes, ...ownAndWired(`${vault}\u0000${this.nameFormat}\u0000${reads}`, [[inputs?.folder, folder], [inputs?.glob, glob]]));
    if (key !== this._lastKey) {
      this._lastKey = key;
      this._folder = folder;
      this._glob = glob;
      if (!hasFs() && !isDemoVaultPath(vault)) {
        this.cached = null;
        connectionStore.setState(this.id, { status: "error", message: "Reading a vault is available in the desktop app only" });
      } else if (vault.trim() === "") {
        this.cached = null;
        connectionStore.setState(this.id, { status: "idle" });
      } else if (folder !== "" && !isInsideVault(folder)) {
        this.cached = null;
        connectionStore.setState(this.id, { status: "error", message: `"${folder}" is not inside the vault` });
      } else {
        fetchInBackground(this.id, this.load(key));
      }
    }
    return { cube: this.cached };
  }

  private async listed(): Promise<{ readRoot: string; files: string[] }> {
    const vault = getVaultRoot().trim(), folder = this._folder;
    const readRoot = folder ? await joinPath(vault, ...folder.split("/")) : vault;
    const globRe = this._glob ? nameGlobToRegExp(this._glob) : null;
    const files = (await listVaultMarkdownFiles(readRoot)).filter((p) => !p.split("/").includes("_types"));
    // A folder that can't be reached lists as an empty one: a drive that isn't there must not read as a vault with no notes.
    if (files.length === 0 && hasFs() && !isDemoVaultPath(vault) && !(await pathExists(readRoot))) throw new Error(`${folder || "The vault"} can't be found on this computer right now`);
    return { readRoot, files: globRe ? files.filter((p) => globRe.test(p.split("/").pop() ?? p)) : files };
  }

  /** Whether a note has come, gone or changed since they were read (`vaultReturn.ts`). A card on a timer keeps to it. */
  async filesChanged(): Promise<boolean> {
    if (this._files === null || !hasFs() || this.refreshMinutes > 0) return false;
    // A read under way is let finish, and looked at again when it has.
    if (this._reading > 0) { this._lookAgain = true; return false; }
    const { readRoot, files } = await this.listed(), before = this._files, stamps: string[] = [];
    for (let i = 0; i < files.length; i += 64) {
      stamps.push(...await Promise.all(files.slice(i, i + 64).map(async (f) => `${f}\u0000${(await statVaultFile(readRoot, f))?.mtimeMs ?? ""}`)));
    }
    return this._files === before && stamps.join("\n") !== before;
  }

  /** A load that a newer key overtook lands nowhere, so a slow read never overwrites a fresh one. */
  private async load(key: string): Promise<void> {
    connectionStore.setState(this.id, { status: "loading" });
    const current = () => this._lastKey === key;
    this._reading++;
    try {
      const vault = getVaultRoot().trim();
      const folder = this._folder;
      const { readRoot, files } = await this.listed();
      const stamps: string[] = [];

      const rel = (p: string) => (folder ? `${folder}/${p}` : p);
      const notes: VaultNote[] = [];
      for (const f of files) {
        let text: string;
        // A note renamed or deleted between the listing and its read is simply gone.
        // Asked first, so a change while it is read is one still to come.
        const st = await statVaultFile(readRoot, f);
        stamps.push(`${f}\u0000${st?.mtimeMs ?? ""}`);
        try { text = await readVaultFile(readRoot, f); } catch { continue; }
        notes.push({ path: rel(f), text, mtimeMs: st?.mtimeMs ?? null, birthtimeMs: st?.birthtimeMs ?? null });
      }

      const collections = await this.discoverMdbase(readRoot, files);
      const obsidian = await this.readObsidianTypes(vault);
      const { columns, columnUnits, nested } = await this.readColumnPicks(vault);
      const sources: VaultTypeSources = { mdbaseFor: (p) => mdbaseHintFor(collections, folder, p), obsidian, columns, columnUnits, nested };
      const nameFormat = this.nameFormat.trim() || (await this.defaultNameFormat(vault, folder));
      const cube = notesToCube(notes, sources, {
        nameFormat, includeBody: this.includeBody, includeTasks: this.includeTasks, includeTables: this.includeTables, includeFields: this.includeFields,
        backlinksFrom: this.includeBacklinks ? await this.wholeVault(vault, folder, notes) : undefined,
      });

      if (!current()) return;
      this.cached = cube;
      this._files = stamps.join("\n");
      connectionStore.setState(this.id, { status: "ok", rows: cubeRowCount(cube), cols: cube.columns.length, fetchedAt: Date.now() });
    } catch (e) {
      if (!current()) return;
      this.cached = null;
      connectionStore.setState(this.id, { status: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      this._reading--;
      if (this._reading === 0 && this._lookAgain) {
        this._lookAgain = false;
        if (current() && await this.filesChanged().catch(() => false)) void refreshConnection(this.id);
      }
    }
  }

  /** Every note in the vault, for the links they hold: the folder's own notes as already read, the rest read now. */
  private async wholeVault(vault: string, folder: string, read: readonly VaultNote[]): Promise<{ path: string; text: string }[]> {
    if (folder === "") return [...read];
    const have = new Map(read.map((n) => [n.path, n.text]));
    const out: { path: string; text: string }[] = [];
    for (const path of (await listVaultMarkdownFiles(vault)).filter((p) => !p.split("/").includes("_types"))) {
      let text = have.get(path);
      // A note that left between the listing and its read links to nothing.
      if (text === undefined) { try { text = await readVaultFile(vault, path); } catch { continue; } }
      out.push({ path, text });
    }
    return out;
  }

  private async discoverMdbase(readRoot: string, files: string[]): Promise<Map<string, MdbaseCollection>> {
    const folders = new Set<string>([""]);
    for (const f of files) {
      let seg = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "";
      while (seg) {
        folders.add(seg);
        seg = seg.includes("/") ? seg.slice(0, seg.lastIndexOf("/")) : "";
      }
    }
    const out = new Map<string, MdbaseCollection>();
    for (const folder of folders) {
      let yamlText: string;
      try {
        yamlText = await readVaultFile(readRoot, folder ? `${folder}/mdbase.yaml` : "mdbase.yaml");
      } catch {
        continue;
      }
      let typeTexts: string[] = [];
      try {
        const typesDir = folder ? await joinPath(readRoot, ...folder.split("/"), "_types") : await joinPath(readRoot, "_types");
        const names = await listMarkdownFiles(typesDir);
        typeTexts = await Promise.all(names.map((n) => readFileText(typesDir, n)));
      } catch {
        typeTexts = [];
      }
      out.set(folder, parseMdbaseCollection(yamlText, typeTexts));
    }
    return out;
  }

  private async readColumnPicks(vault: string): Promise<{ columns: PluginColumnTypes; columnUnits: PluginColumnUnits; nested: PluginNestedTables }> {
    try {
      const text = await readVaultFile(vault, PLUGIN_DATA_PATH);
      return { columns: parsePluginColumnTypes(text), columnUnits: parsePluginColumnUnits(text), nested: parsePluginNestedTables(text) };
    } catch {
      return { columns: {}, columnUnits: {}, nested: {} };
    }
  }

  private async readObsidianTypes(vault: string): Promise<TypeMap> {
    try {
      return parseObsidianTypes(await readVaultFile(vault, ".obsidian/types.json"));
    } catch {
      return {};
    }
  }

  private async defaultNameFormat(vault: string, folder: string): Promise<string> {
    try {
      const cfg = parseDailyNotesConfig(await readVaultFile(vault, ".obsidian/daily-notes.json"));
      return cfg.folder === folder ? cfg.format : "";
    } catch {
      return "";
    }
  }
}
