// [[B19]] spreadsheetHabits, [[B11]] maximalMerge, [[B2]] webTryDesktopFull, [[D62]] demoVaultResolution. Fetch/cache mechanics: tree/specs/computation/live-connections.md.
import { CardSection } from "./CardSection";
import { StatusDot } from "./StatusDot";
import { CollapsedInputPill } from "./CollapsedInputPill";
import { collapseStore } from "../collapseStore";
import type React from "react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type {
  RoadRoutesNode as RoadRoutesNodeType,
  TaskNotesNode as TaskNotesNodeType,
  WebSourceNode as WebSourceNodeType,
  LocalFileNode as LocalFileNodeType,
  ImportHtmlNode as ImportHtmlNodeType,
  ImportXmlNode as ImportXmlNodeType,
  DataFeedNode as DataFeedNodeType,
  GeocodeNode as GeocodeNodeType,
  WeatherNode as WeatherNodeType,
  HolidaysNode as HolidaysNodeType,
  FxNode as FxNodeType,
  VaultFolderNode as VaultFolderNodeType,
} from "../nodeClasses";
import { processEdited } from "../process";
import { scheduleAutosave } from "../persistence";
import { connectionStore, refreshConnection, type ConnectionState } from "../connectionStore";
import { settingsStore } from "../settingsStore";
import { hasFs, isDesktop, listLocalFiles, listVaultFolders, listVaultMarkdownFiles, openExternal, readFileHead } from "../fileBridge";
import { getVaultRoot, getCsvFolder, isDemoVaultPath } from "../demoVault";
import { isFullPath } from "../pickedFiles";
import { obsidianOpenUrl } from "../obsidianLinks";
import { apiKeyStore } from "../apiKeyStore";
import { PROVIDER_LIST, getProvider, type ProviderId } from "../dataProviders";
import { FrameDisplay } from "./FrameDisplay";
import { ArrayChip } from "./ArrayChip";
import { CubeChip } from "./CubeChip";
import { LazySelect } from "./LazySelect";
import { PickField } from "./PickField";
import { chooseFile } from "../chooseFile";
import { NodeShell, InlineOutputRows, useNodeField, type NodeProps } from "./nodeKit";
import { SegToggle } from "./SegToggle";
import { InlineInputs, useConnectedInputs, useIncomingSources } from "./inlineInput";
import { MeasuredSocketRow } from "./NodeSocket";
import { RefreshIcon } from "./RefreshIcon";
import { SkyIcon } from "./CardArt";
import { ChartFigure } from "./chartView";
import { forecastWindow } from "./forecastView";
import type { ChartValue } from "../chartValue";
import "./ConnectionNodes.css";
import { stopDragStart } from "../coarse";
import { isFilePattern } from "../fileGlob";
import { nodeDisplayName } from "../catalogUtils";
import { NAGER_COUNTRIES } from "../holidaysProvider";
import { FX_CURRENCIES } from "../fxProvider";
import { frameRowCount, cubeRowCount } from "../frame";
import { TASKNOTES_KEY_ID, TASKNOTES_PROVIDER_META, statsToFrame, type TaskNotesProvider } from "../taskNotesApi";
import { dropInputCables, dropOutputCables } from "./cablePrune";
import { dropStrandedFrontmatterCables } from "../noteFrontmatterSync";
import { getOwningView } from "../activeGraph";
import { FX_MODE_META, type FxMode } from "../nodeClasses";
import { previewed } from "../listPreview";
import { isEnter } from "../enterKey";
import { DELIMITER_OPTIONS, type CsvDelimiter } from "../csvDelimiter";
import { DateOrderToggle } from "./DateOrderToggle";
import { tablePopup } from "../tablePopupStore";
import { openFramePopup } from "../valuePopup";
import { isFrameValue, type FrameColType } from "../frame";

function statusText(s: ConnectionState): string {
  switch (s.status) {
    case "loading": return s.message || "Loading…";
    case "error":   return s.message || "Failed";
    // The size is the output's to show (a frame chip's 11×6), so the status says only when and how many files.
    case "ok":      return [s.files ? `${s.files} file${s.files === 1 ? "" : "s"}` : "", s.fetchedAt ? new Date(s.fetchedAt).toLocaleTimeString() : "Loaded"].filter(Boolean).join(" · ");
    case "gated":   return "Waiting for permission";
    default:        return s.message || "Not connected";
  }
}

// The card's own data() runs the timer, so it keeps running while the card is unmounted.
function RefreshIntervalField({ node }: { node: { id: string; refreshMinutes: number } }) {
  const [val, setVal] = useState(String(node.refreshMinutes));
  useEffect(() => { setVal(String(node.refreshMinutes)); }, [node.refreshMinutes]);
  function commit() {
    const n = Math.max(0, Math.round(Number(val) || 0));
    setVal(String(n));
    if (n === node.refreshMinutes) return;
    node.refreshMinutes = n;
    connectionStore.autoRefresh(node.id, n);
    scheduleAutosave();
    // With no cadence left to wait for, a change held back is asked for now.
    if (n === 0 && connectionStore.isHeld(node.id)) void processEdited(node.id);
  }
  return (
    <label className="sol-conn__field" title="Refreshes on this cadence, holding changes to its wired inputs until then. At 0 it refreshes when they change.">
      <span className="sol-conn__label">Auto-refresh (min)</span>
      <input
        className="sol-conn__num"
        type="number"
        min={0}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
        onPointerDown={stopDragStart}
        onMouseDown={(e) => e.stopPropagation()}
      />
    </label>
  );
}

/** What parts a CSV's cells, for a file that doesn't use commas. */
function DelimiterField<N extends { id: string; edited(): void; delimiter: CsvDelimiter }>({ node }: { node: N }) {
  const [delimiter, setDelimiter] = useNodeField(node, "delimiter");
  return (
    <label className="sol-conn__field" title="What separates the cells in a CSV. Inside double quotes it is part of the cell. With Space, several in a row count as one.">
      <span className="sol-conn__label">Delimiter</span>
      <LazySelect className="sol-conn__select" value={delimiter} onChange={(e) => setDelimiter(e.target.value as N["delimiter"])} {...stopDrag}>
        {DELIMITER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </LazySelect>
    </label>
  );
}

/** A connection card's Options fold: the refinements the read works without, ending on Auto-refresh. It opens when any
 *  of them is set (`set`) or the card refreshes on a timer (DESIGN.md § Card sections). */
/** Whether a file's two-digit years are Excel's, beside its Dates order. */
function ShortYearsField<N extends { id: string; edited(): void; shortYears: boolean }>({ node }: { node: N }) {
  const [on, setOn] = useNodeField(node, "shortYears");
  return (
    <label className="sol-conn__field" title="Reads 00 to 49 as 2000 to 2049, and 50 to 99 as 1950 to 1999. For dates in numbers alone, such as 3/4/27, pick MDY or DMY too.">
      <input
        type="checkbox" checked={on}
        onChange={(e) => setOn(e.target.checked as N["shortYears"])}
        onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
      />
      Two-digit years as 1950–2049
    </label>
  );
}

function ConnOptions({ node, set = false, children }: { node: { id: string; refreshMinutes: number }; set?: boolean; children?: ReactNode }) {
  return (
    <CardSection label="Options" collapsible defaultOpen={set || node.refreshMinutes > 0}>
      {children}
      <RefreshIntervalField node={node} />
    </CardSection>
  );
}

function ConnectionStatusRow({ nodeId, onRefresh }: { nodeId: string; onRefresh: () => void }) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version);
  const s = connectionStore.getState(nodeId);
  return (
    <>
    <div className="sol-conn__status">
      <StatusDot
        state={s.held ? "stale" : s.status === "error" ? "failed" : s.status}
        title={s.held ? "Inputs changed. Refresh to use them." : s.status === "gated" ? "Waiting for permission. Allow this document to connect in Settings ▸ Data." : s.status === "error" ? "Failed" : undefined}
      />
      <span className="sol-conn__status-text" title={s.status === "error" ? s.message : undefined}>
        {statusText(s)}
      </span>
      <button
        type="button"
        className="sol-conn__refresh"
        title="Refresh this connection"
        disabled={s.status === "loading"}
        onClick={(e) => { e.stopPropagation(); onRefresh(); }}
        onPointerDown={stopDragStart}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <RefreshIcon />
      </button>
    </div>
    {/* What a read that landed left out: files that didn't read, what a plan file couldn't carry over. */}
    {s.status === "ok" && s.message && <div className="sol-conn__note">{s.message}</div>}
    </>
  );
}

// ─── WEB SOURCE ─────────────────────────────────────────────────────────────────

/** A card that reads a file's text into a table: what its popup's type buttons change. */
interface RetypableSource {
  id: string;
  cachedResult: unknown;
  columnTypes: Record<string, FrameColType>;
  readTypes: Record<string, FrameColType>;
  edited(): void;
}

/** A type picked in the popup's header: the column reads again as it, and picking the type the source read it as
 *  drops the pick. The popup reopens on the new output. */
async function retypeAndReopen(data: RetypableSource, c: number, type: FrameColType): Promise<void> {
  const before = data.cachedResult;
  const name = isFrameValue(before) ? before.columns[c]?.name : undefined;
  if (!name) return;
  const next = { ...data.columnTypes };
  if (data.readTypes[name] === type) delete next[name];
  else next[name] = type;
  data.columnTypes = next;
  // A popup edit fires no canvas event, so the save is scheduled by hand, as a Frame Input's popup save does.
  scheduleAutosave();
  await processEdited(data.id);
  const shown = tablePopup.get();
  const after = data.cachedResult;
  if (!shown || !isFrameValue(after)) return;
  void openFramePopup(after, {
    label: shown.title, hostId: data.id, accent: shown.accent, groupColor: shown.groupColor, groupColorDark: shown.groupColorDark,
  }, { onRetypeColumn: (col, t) => void retypeAndReopen(data, col, t) });
}

/** An Excel workbook's Table to read, once a read has listed them (`tableName`; blank reads the only one). A saved
 *  pick the workbook no longer has stays listed, so the card's error can name it. */
function WorkbookTablePick({ node }: { node: { id: string; tableName: string; xlsxTables: { name: string; sheet: string }[]; edited(): void } }) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version);
  const [table, setTable] = useNodeField(node, "tableName");
  const tables = node.xlsxTables;
  if (tables.length === 0 && !table) return null;
  // A Table is matched ignoring case, as the read matches it.
  const known = tables.some((t) => t.name.toLowerCase() === table.trim().toLowerCase());
  return (
    <label className="sol-conn__field" title="The Excel Table to read. Only named Tables are read: in Excel, select the data and press Ctrl+T to make one.">
      <span className="sol-conn__label">Table</span>
      <LazySelect className="sol-conn__select" value={table || (tables.length === 1 ? tables[0].name : "")} onChange={(e) => setTable(e.target.value)} {...stopDrag}>
        {tables.length !== 1 && !table && <option value="">Pick a Table…</option>}
        {table && !known && <option value={table}>{table} (not in the workbook)</option>}
        {tables.map((t) => <option key={t.name} value={t.name}>{t.name}{t.sheet === t.name ? "" : ` · ${t.sheet}`}</option>)}
      </LazySelect>
    </label>
  );
}

export function WebSourceComponent({ data, emit }: NodeProps<WebSourceNodeType>) {
  const [url, setUrl] = useState(data.url);
  useEffect(() => { setUrl(data.url); }, [data.url]);

  function commit() {
    const next = url.trim();
    if (next !== data.url) { data.url = next; void processEdited(data.id); }
  }

  return (
    <NodeShell node={data} emit={emit}>
      <div className="sol-conn">
        <input
          className="sol-conn__url sol-placeholder-example"
          type="text"
          value={url}
          placeholder="https://…/data.csv or .xlsx"
          spellCheck={false}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        />
        <WorkbookTablePick node={data} />
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <ConnOptions node={data} set={data.delimiter !== "comma" || data.dateOrder !== "" || data.shortYears}>
          <DelimiterField node={data} />
          <div className="sol-conn__field" title="How the source writes dates in numbers alone, such as 1/2/2026. Auto reads only ISO dates as dates; MDY or DMY reads those columns as dates too.">
            <span className="sol-conn__label">Dates</span>
            <DateOrderToggle node={data} />
          </div>
          <ShortYearsField node={data} />
        </ConnOptions>
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)}
          popupOverrides={{ onRetypeColumn: (col, t) => void retypeAndReopen(data, col, t) }} />
      </div>
    </NodeShell>
  );
}

// ─── ROAD ROUTES (every From to every To by road) ──────────────────────────────

export function RoadRoutesComponent({ data, emit }: NodeProps<RoadRoutesNodeType>) {
  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} fullWiredKeys={ROUTE_WHOLE} />
      <div className="sol-conn">
        <div className="sol-conn__note">OpenStreetMap roads, routed by OSRM's free server.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        {data.repeats.map((r) => <div key={r} className="sol-conn__note">{r}</div>)}
        <ConnOptions node={data}>
          <div className="sol-conn__note">Roads change slowly: 10080 (weekly) at most keeps within the server's fair use.</div>
        </ConnOptions>
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </div>
    </NodeShell>
  );
}
const ROUTE_WHOLE = new Set(["from", "to"]);

// ─── IMPORT HTML (Nth table on a page → Frame) ──────────────────────────────────

export function ImportHtmlComponent({ data, emit }: NodeProps<ImportHtmlNodeType>) {
  const [url, setUrl] = useState(data.url);
  const [idx, setIdx] = useState(String(data.tableIndex));
  useEffect(() => { setUrl(data.url); }, [data.url]);
  useEffect(() => { setIdx(String(data.tableIndex)); }, [data.tableIndex]);

  function commit() {
    const nextUrl = url.trim();
    const nextIdx = Math.max(1, Math.round(Number(idx) || 1));
    setIdx(String(nextIdx));
    if (nextUrl !== data.url || nextIdx !== data.tableIndex) {
      data.url = nextUrl; data.tableIndex = nextIdx; void processEdited(data.id);
    }
  }

  return (
    <NodeShell node={data} emit={emit}>
      <div className="sol-conn">
        <input
          className="sol-conn__url sol-placeholder-example"
          type="text"
          value={url}
          placeholder="https://…/page.html"
          spellCheck={false}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        />
        <label className="sol-conn__field">
          <span className="sol-conn__label">Table #</span>
          <input
            className="sol-conn__num"
            type="number"
            min={1}
            value={idx}
            onChange={(e) => setIdx(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
            onPointerDown={stopDragStart}
            onMouseDown={(e) => e.stopPropagation()}
          />
        </label>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </div>
    </NodeShell>
  );
}

// ─── IMPORT XML (XPath on a page → text list) ───────────────────────────────────

export function ImportXmlComponent({ data, emit }: NodeProps<ImportXmlNodeType>) {
  const [url, setUrl] = useState(data.url);
  const [query, setQuery] = useState(data.query);
  useEffect(() => { setUrl(data.url); }, [data.url]);
  useEffect(() => { setQuery(data.query); }, [data.query]);

  function commit() {
    const nextUrl = url.trim();
    const nextQuery = query;
    if (nextUrl !== data.url || nextQuery !== data.query) {
      data.url = nextUrl; data.query = nextQuery; void processEdited(data.id);
    }
  }

  const vals = data.cachedResult;
  return (
    <NodeShell node={data} emit={emit}>
      <div className="sol-conn">
        <input
          className="sol-conn__url sol-placeholder-example"
          type="text"
          value={url}
          placeholder="https://…/page.html"
          spellCheck={false}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        />
        <input
          className="sol-conn__url sol-placeholder-example"
          type="text"
          value={query}
          placeholder='XPath, for example //h2/a'
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        />
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        {vals && vals.length > 0 && (
          <div className="sol-conn__preview" title={`${vals.length} matches`}>
            {vals.slice(0, 4).map((v, i) => <div key={i} className="sol-conn__preview-row">{v}</div>)}
            {vals.length > 4 && <div className="sol-conn__preview-more">+{vals.length - 4} more</div>}
          </div>
        )}
        <div className={`solenoid-node__collapsed-only solenoid-node__display-value solenoid-node__display-value--chip${vals?.length ? "" : " solenoid-node__display-value--empty"}`}>
          {vals?.length ? <ArrayChip value={vals} label={nodeDisplayName(data)} size="sm" elem="string" /> : "—"}
        </div>
      </div>
    </NodeShell>
  );
}

// ─── CSV CONNECTION (local folder) ──────────────────────────────────────────────

export function LocalFileComponent({ data, emit }: NodeProps<LocalFileNodeType>) {
  const folder = useSyncExternalStore(settingsStore.subscribe, getCsvFolder);
  const [files, setFiles] = useState<string[]>([]);
  const [name, setName] = useState(data.fileName);
  // A name with a wildcard reads every file it matches as one table ([[B11]] maximalMerge).
  const [pattern, setPattern] = useState(isFilePattern(data.fileName) ? data.fileName : "");
  const desktop = isDesktop();

  useEffect(() => {
    let alive = true;
    listLocalFiles(folder).then((fs) => { if (alive) setFiles(fs); }).catch(() => { if (alive) setFiles([]); });
    return () => { alive = false; };
  }, [folder]);

  useEffect(() => { setName(data.fileName); setPattern(isFilePattern(data.fileName) ? data.fileName : ""); }, [data.fileName]);

  function commitPattern(typed: string) {
    const next = typed.trim();
    setPattern(next);
    // Clearing the pattern clears only a pattern: a picked file stays picked.
    if (next === data.fileName || (next === "" && !isFilePattern(data.fileName))) return;
    pick(next);
  }

  function pick(next: string) {
    setName(next);
    data.fileName = next;
    void processEdited(data.id);
  }

  function refresh() {
    listLocalFiles(folder).then(setFiles).catch(() => setFiles([]));
    void refreshConnection(data.id);
  }

  const retypeColumn = (c: number, type: FrameColType) => retypeAndReopen(data, c, type);

  const frameOut = data.outputs.frame;
  const planRows = data.cachedPlan ? cubeRowCount(data.cachedPlan) : 0;
  const fileRows = data.cachedFiles ? cubeRowCount(data.cachedFiles) : 0;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <div className="sol-conn">
        {!desktop && !isDemoVaultPath(folder) ? (
          <div className="sol-conn__note">Local files are available in the desktop app only. Turn on the demo vault in Settings ▸ Data to try the sample files.</div>
        ) : !folder && !isFullPath(name) ? (
          <div className="sol-conn__note">No target folder set. Open Settings ▸ Data to choose one.</div>
        ) : (
          <PickField
            value={name}
            placeholder="Pick a file…"
            example
            missing={name !== "" && !isFullPath(name) && !isFilePattern(name) && !files.includes(name)}
            title={name ? `${name}: choose another file` : "Choose a CSV, Parquet or Excel file"}
            onPick={(from) => void chooseFile({
                from,
              title: "Choose a file",
              root: folder,
              anywhere: true,
              extensions: ["csv", "parquet", "xlsx", "xlsm"],
              current: name || undefined,
              list: () => listLocalFiles(folder),
              readHead: (rel, chars) => readFileHead(folder, rel, chars),
              rootLabel: "Data folder",
              recentKey: "local-file",
              empty: "No CSV, Parquet or Excel files in the data folder",
            }).then((rel) => { if (rel) pick(rel); })}
          />
        )}
        <WorkbookTablePick node={data} />
        <ConnectionStatusRow nodeId={data.id} onRefresh={refresh} />
        {folder && (desktop || isDemoVaultPath(folder)) && (
          <CardSection label="Options" collapsible defaultOpen={pattern !== "" || data.delimiter !== "comma" || data.dateOrder !== "" || data.shortYears || data.refreshMinutes > 0}>
          <label className="sol-conn__field" title="Reads every file whose name matches, stacked as one table with a File column. * stands for anything, **/ for any subfolder.">
            <span className="sol-conn__label">All matching</span>
            <input
              className="sol-conn__url sol-placeholder-example" style={FIELD_INPUT} type="text" value={pattern}
              placeholder="monthly/*.csv" spellCheck={false}
              onChange={(e) => setPattern(e.target.value)}
              onBlur={(e) => commitPattern(e.target.value)}
              onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
              onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
            />
          </label>
          <DelimiterField node={data} />
          <div className="sol-conn__field" title="How the file writes dates in numbers alone, such as 1/2/2026. Auto reads only ISO dates as dates; MDY or DMY reads those columns as dates too.">
            <span className="sol-conn__label">Dates</span>
            <DateOrderToggle node={data} />
          </div>
          <ShortYearsField node={data} />
          {desktop && <RefreshIntervalField node={data} />}
          </CardSection>
        )}
      </div>
      {frameOut && (
        <MeasuredSocketRow hero side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={frameOut.socket}>
          <div style={{ width: "100%" }}>
            <FrameDisplay
              frame={previewed(() => data.cachedResult)}
              label={nodeDisplayName(data)}
              popupOverrides={{ onRetypeColumn: (col, t) => void retypeColumn(col, t) }}
            />
          </div>
        </MeasuredSocketRow>
      )}
      <InlineOutputRows
        node={data}
        emit={emit}
        rows={[
          { key: "plan", label: "Plan", value: planRows > 0 ? `${planRows} task${planRows === 1 ? "" : "s"}` : null },
          { key: "files", label: "Files", value: fileRows > 0 ? `${fileRows} file${fileRows === 1 ? "" : "s"}` : null },
        ]}
      />
    </NodeShell>
  );
}

// ─── DATA FEED (Finance / economic data) ────────────────────────────────────────

const stopDrag = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
};

export function DataFeedComponent({ data, emit }: NodeProps<DataFeedNodeType>) {
  useSyncExternalStore(apiKeyStore.subscribe, apiKeyStore.version);
  const [provider, setProvider] = useState<ProviderId>(data.provider);
  const [input, setInput] = useState(data.stringLiterals.input ?? "");
  const [freq, setFreq] = useState(data.stringLiterals.freq ?? "");
  const [start, setStart] = useState(data.stringLiterals.start ?? "");
  const [end, setEnd] = useState(data.stringLiterals.end ?? "");
  useEffect(() => { setProvider(data.provider); }, [data.provider]);
  useEffect(() => { setInput(data.stringLiterals.input ?? ""); }, [data.stringLiterals.input]);

  const preset = getProvider(provider);

  function pickProvider(next: ProviderId) {
    setProvider(next);
    data.provider = next;
    // Refinements are provider-specific, so a stale one would build a bad URL — reset them.
    data.stringLiterals.freq = ""; data.stringLiterals.start = ""; data.stringLiterals.end = "";
    setFreq(""); setStart(""); setEnd("");
    void processEdited(data.id);
  }
  function commitInput(next: string) {
    const v = next.trim();
    setInput(v);
    if (v !== (data.stringLiterals.input ?? "")) { data.stringLiterals.input = v; void processEdited(data.id); }
  }
  function setParam(key: "freq" | "start" | "end", v: string) {
    data.stringLiterals[key] = v;
    if (key === "freq") setFreq(v); else if (key === "start") setStart(v); else setEnd(v);
    void processEdited(data.id);
  }

  return (
    <NodeShell node={data} emit={emit}>
      <div className="sol-conn">
        <LazySelect className="sol-conn__select" value={provider} onChange={(e) => pickProvider(e.target.value as ProviderId)} {...stopDrag}>
          {PROVIDER_LIST.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </LazySelect>
        {preset.quickPicks && (
          // Reset to "" after a pick, so the same quick-pick can be chosen again.
          <LazySelect className="sol-conn__select" value="" onChange={(e) => { if (e.target.value) commitInput(e.target.value); }} {...stopDrag}>
            <option value="">Common {preset.inputLabel.toLowerCase()}s…</option>
            {preset.quickPicks.map((q) => <option key={q.id} value={q.id}>{q.label} ({q.id})</option>)}
          </LazySelect>
        )}
        <input
          className="sol-conn__url sol-placeholder-example"
          type="text"
          value={input}
          placeholder={preset.placeholder}
          spellCheck={false}
          onChange={(e) => setInput(e.target.value)}
          onBlur={(e) => commitInput(e.target.value)}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          {...stopDrag}
        />
        {preset.frequencies && (
          <LazySelect className="sol-conn__select" value={freq} onChange={(e) => setParam("freq", e.target.value)} title="Frequency" {...stopDrag}>
            {preset.frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </LazySelect>
        )}
        {data.needsKey() && (
          <div className="sol-conn__note">Add a {preset.label} API key in Settings ▸ Data.</div>
        )}
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <ConnOptions node={data} set={start !== "" || end !== ""}>
          {preset.supportsDateRange && (
            <div className="sol-conn__dates">
              <input className="sol-conn__date" type="date" value={start} max={end || undefined} onChange={(e) => setParam("start", e.target.value)} title="Start date" {...stopDrag} />
              <span className="sol-conn__date-sep">→</span>
              <input className="sol-conn__date" type="date" value={end} min={start || undefined} onChange={(e) => setParam("end", e.target.value)} title="End date" {...stopDrag} />
            </div>
          )}
        </ConnOptions>
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </div>
    </NodeShell>
  );
}


// ─── GEOCODE ─────────────────────────────────────────────────────────────────────
export function GeocodeComponent({ data, emit }: NodeProps<GeocodeNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version); // re-read matches when a fetch lands

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets className="solenoid-node--geocode">
      <InlineInputs node={data} emit={emit} />
      <div className="sol-conn">
        {data.matches.length > 1 && (
          <LazySelect
            className="sol-conn__select"
            value={data.pickedLabel || data.matches[0].label}
            title="Picked match"
            onChange={(e) => { data.pickedLabel = e.target.value; void processEdited(data.id); }}
          >
            {data.matches.map((m2) => <option key={m2.label} value={m2.label}>{m2.label}</option>)}
          </LazySelect>
        )}
        <div className="sol-conn__note">Open-Meteo geocoding.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
      </div>
      <MeasuredSocketRow side="output" socketKey="found" nodeId={data.id} emit={emit} payload={data.outputs.found!.socket} hero>
        <FrameDisplay frame={previewed(() => data.cachedResult)} label={nodeDisplayName(data)} />
      </MeasuredSocketRow>
    </NodeShell>
  );
}

// ─── WEATHER ─────────────────────────────────────────────────────────────────────
const WEATHER_UNIT_OPTIONS: { value: "C" | "F"; label: string }[] = [
  { value: "C", label: "°C" },
  { value: "F", label: "°F" },
];
const FORECAST_PREVIEW_W = 216;
const FORECAST_PREVIEW_H = 128;
/** The card shows the next few days; the Forecast output carries them all. */
const FORECAST_PREVIEW_DAYS = 5;
const previews = new WeakMap<ChartValue, ChartValue>();
function preview(cv: ChartValue): ChartValue {
  if (cv.payload?.kind !== "forecast") return cv;
  let v = previews.get(cv);
  if (!v) { v = { ...cv, payload: forecastWindow(cv.payload, FORECAST_PREVIEW_DAYS) }; previews.set(cv, v); }
  return v;
}
export function WeatherComponent({ data, emit }: NodeProps<WeatherNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version); // fill the Now rows when a fetch lands
  const [past, setPast] = useState(String(data.pastDays));
  const [fwd, setFwd] = useState(String(data.forecastDays));

  function commit() {
    const nPast = Math.max(0, Math.min(92, Math.round(Number(past) || 0)));
    const nFwd = Math.max(1, Math.min(16, Math.round(Number(fwd) || 7)));
    setPast(String(nPast)); setFwd(String(nFwd));
    if (nPast !== data.pastDays || nFwd !== data.forecastDays) {
      data.pastDays = nPast; data.forecastDays = nFwd;
      void processEdited(data.id);
    }
  }
  const numField = (label: string, val: string, set: (s: string) => void) => (
    <label className="sol-conn__field">
      <span className="sol-conn__label">{label}</span>
      <input
        className="sol-conn__num" type="number" value={val}
        onChange={(e) => set(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
        onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
      />
    </label>
  );
  const daily = data.outputs.daily;
  const rows = data.cached ? frameRowCount(data.cached.daily) : 0;

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <div className="sol-conn">
        <SegToggle
          value={data.unit}
          options={WEATHER_UNIT_OPTIONS}
          onChange={(u) => { data.unit = u; void processEdited(data.id); }}
        />
      </div>
      <InlineInputs node={data} emit={emit} />
      <div className="sol-conn">
        <div className="sol-conn__note">Open-Meteo forecast.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <ConnOptions node={data} set={data.pastDays !== 0 || data.forecastDays !== 7}>
          {numField("Past days", past, setPast)}
          {numField("Forecast days", fwd, setFwd)}
        </ConnOptions>
      </div>
      {daily && (
        <MeasuredSocketRow side="output" socketKey="daily" nodeId={data.id} emit={emit} payload={daily.socket}>
          <span className="solenoid-node__io-label">DAILY</span>
          <span className="solenoid-node__output-value">{rows > 0 ? `${rows} days` : "—"}</span>
        </MeasuredSocketRow>
      )}
      <InlineOutputRows
        node={data}
        emit={emit}
        rows={[
          { key: "temp",      label: `NOW °${data.unit}`, value: data.cached?.nowTemp ?? null },
          { key: "condition", label: "CONDITION",         value: data.cached?.nowCondition || null },
        ]}
      />
      {data.outputs.chart && (
        <MeasuredSocketRow side="output" socketKey="chart" nodeId={data.id} emit={emit} payload={data.outputs.chart.socket}>
          <div className="sol-conn__figure">
            {data.cachedChart
              ? <ChartFigure value={preview(data.cachedChart)} width={FORECAST_PREVIEW_W} height={FORECAST_PREVIEW_H} />
              : <SkyIcon condition={null} />}
          </div>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}

// ─── HOLIDAYS ──────────────────────────────────────────────────────────────────────
export function HolidaysComponent({ data, emit }: NodeProps<HolidaysNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version); // fill the rows when a fetch lands
  const [year, setYear] = useState(data.year ? String(data.year) : "");
  const [region, setRegion] = useState(data.region);
  useEffect(() => { setRegion(data.region); }, [data.region]);

  function commitYear() {
    const n = Math.max(0, Math.round(Number(year) || 0));
    setYear(n ? String(n) : "");
    if (n !== data.year) { data.year = n; void processEdited(data.id); }
  }
  function commitRegion() {
    const next = region.trim();
    setRegion(next);
    if (next !== data.region) { data.region = next; void processEdited(data.id); }
  }

  const applicable = data.applicable();
  const count = frameRowCount(applicable.frame);
  const next = applicable.next;
  const frame = data.outputs.frame;
  const dates = data.outputs.dates;

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <div className="sol-conn">
        <LazySelect
          className="sol-conn__select"
          value={data.country}
          title="Country"
          onChange={(e) => { data.country = e.target.value; void processEdited(data.id); }}
        >
          <option value="">Pick a country…</option>
          {NAGER_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </LazySelect>
        <label className="sol-conn__field">
          <span className="sol-conn__label">Year</span>
          <input
            className="sol-conn__num" type="number" value={year} placeholder="[this year]"
            onChange={(e) => setYear(e.target.value)} onBlur={commitYear}
            onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
            onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
          />
        </label>
        <input
          className="sol-conn__url sol-placeholder-example" type="text" value={region} placeholder="Region, for example US-CA (optional)"
          spellCheck={false}
          onChange={(e) => setRegion(e.target.value)} onBlur={commitRegion}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
        />
        <div className="sol-conn__note">Nager.Date public holidays.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <RefreshIntervalField node={data} />
      </div>
      {frame && (
        <MeasuredSocketRow side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={frame.socket}>
          <span className="solenoid-node__io-label">HOLIDAYS</span>
          <span className="solenoid-node__output-value">{count > 0 ? `${count} days` : "—"}</span>
        </MeasuredSocketRow>
      )}
      {dates && (
        <MeasuredSocketRow side="output" socketKey="dates" nodeId={data.id} emit={emit} payload={dates.socket}>
          <span className="solenoid-node__io-label">DATES</span>
          <span className="solenoid-node__output-value">{count > 0 ? `${count} dates` : "—"}</span>
        </MeasuredSocketRow>
      )}
      <InlineOutputRows
        node={data}
        emit={emit}
        rows={[{ key: "next", label: "DAYS TO NEXT", value: next }]}
      />
    </NodeShell>
  );
}

// ─── CURRENCY / FX ─────────────────────────────────────────────────────────────────
function CurrencyRow({ data, emit, socketKey, label }: {
  data: FxNodeType; emit: NodeProps<FxNodeType>["emit"]; socketKey: "from" | "to"; label: string;
}) {
  const connected = useConnectedInputs(data.id);
  const incoming = useIncomingSources(data.id);
  const wired = connected.has(socketKey);
  const socket = data.inputs[socketKey]!.socket;
  return (
    <MeasuredSocketRow side="input" socketKey={socketKey} nodeId={data.id} emit={emit} payload={socket}>
      <span className="solenoid-node__io-label">{label}</span>
      {wired ? (
        <span className="solenoid-node__io-wired" title="Driven by the incoming cable named here">↩ {incoming.get(socketKey)?.label || "wired"}</span>
      ) : (
        <LazySelect
          className="sol-conn__select"
          value={data.stringLiterals[socketKey] ?? ""}
          title={label}
          onChange={(e) => { data.stringLiterals[socketKey] = e.target.value; void processEdited(data.id); }}
          {...stopDrag}
        >
          <option value="">Pick…</option>
          {FX_CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
        </LazySelect>
      )}
    </MeasuredSocketRow>
  );
}

function FxDateRow({ data, emit, socketKey, label }: {
  data: FxNodeType; emit: NodeProps<FxNodeType>["emit"]; socketKey: "from_date" | "to_date"; label: string;
}) {
  const connected = useConnectedInputs(data.id);
  const incoming = useIncomingSources(data.id);
  const wired = connected.has(socketKey);
  const socket = data.inputs[socketKey]!.socket;
  const [val, setVal] = useState(data.stringLiterals[socketKey] ?? "");
  useEffect(() => { setVal(data.stringLiterals[socketKey] ?? ""); }, [data.stringLiterals[socketKey]]);
  function commit() {
    const v = val.trim();
    if (v !== (data.stringLiterals[socketKey] ?? "")) { data.stringLiterals[socketKey] = v; void processEdited(data.id); }
  }
  return (
    <MeasuredSocketRow side="input" socketKey={socketKey} nodeId={data.id} emit={emit} payload={socket}>
      <span className="solenoid-node__io-label">{label}</span>
      {wired ? (
        <span className="solenoid-node__io-wired" title="Driven by the incoming cable named here">↩ {incoming.get(socketKey)?.label || "wired"}</span>
      ) : (
        <input
          className="sol-conn__num" type="date" value={val}
          onChange={(e) => setVal(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
        />
      )}
    </MeasuredSocketRow>
  );
}

const FX_MODE_OPTIONS = (Object.keys(FX_MODE_META) as FxMode[]).map((k) => ({ value: k, label: FX_MODE_META[k].label }));

// Spot ↔ History swaps sockets in place ([[B11]] maximalMerge): prune departing
// input AND output cables first.
async function pickFxMode(data: FxNodeType, next: FxMode, set: (o: FxMode) => void) {
  if (next === data.mode) return;
  const departing = data.keysDroppedBySwitch(next);
  if (departing.inputs.length > 0) await dropInputCables(data.id, departing.inputs);
  if (departing.outputs.length > 0) await dropOutputCables(data.id, departing.outputs);
  data.setMode(next);
  set(next);
  await getOwningView(data.id)?.rerenderNode(data.id);
  await processEdited(data.id, [], { topology: true });
}

export function FxComponent({ data, emit }: NodeProps<FxNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version); // fill rows when a fetch lands
  const [mode, setMode] = useState<FxMode>(data.mode);
  useEffect(() => { setMode(data.mode); }, [data.mode]);

  const rate = data.cached?.rate ?? null;
  // A preview off the typed amount; the socket carries the true, possibly wired, value.
  const preview = rate != null ? (data.literals.amount ?? 1) * rate : null;
  const seriesRows = data.cachedSeries ? frameRowCount(data.cachedSeries) : 0;
  const frame = data.outputs.frame;
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const inputKeys = mode === "spot" ? ["amount", "from", "to"] : ["from", "to", "from_date", "to_date"];

  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      {/* Collapsed, every input rides one pill; the currency and date rows would hide their sockets with them. */}
      {collapsed ? (
        <CollapsedInputPill node={data} emit={emit} keys={inputKeys.filter((k) => data.inputs[k])} />
      ) : (<>
      <div className="sol-conn">
        <SegToggle value={mode} options={FX_MODE_OPTIONS} onChange={(o) => void pickFxMode(data, o, setMode)} />
      </div>
      {mode === "spot" && <InlineInputs node={data} emit={emit} keys={["amount"]} />}
      <CurrencyRow data={data} emit={emit} socketKey="from" label="FROM" />
      <CurrencyRow data={data} emit={emit} socketKey="to" label="TO" />
      {mode === "history" && (
        <>
          <FxDateRow data={data} emit={emit} socketKey="from_date" label="FROM DATE" />
          <FxDateRow data={data} emit={emit} socketKey="to_date" label="TO DATE" />
        </>
      )}
      </>)}
      <div className="sol-conn">
        <div className="sol-conn__note">Frankfurter: ECB reference rates, once per business day.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <RefreshIntervalField node={data} />
      </div>
      {mode === "spot" ? (
        <InlineOutputRows
          node={data}
          emit={emit}
          rows={[
            { key: "converted", label: `CONVERTED ${data.stringLiterals.to || ""}`.trim(), value: preview },
            { key: "rate",      label: "RATE",  value: rate },
            { key: "asof",      label: "AS OF", value: data.cached?.date || null },
          ]}
        />
      ) : frame ? (
        <MeasuredSocketRow side="output" socketKey="frame" nodeId={data.id} emit={emit} payload={frame.socket}>
          <span className="solenoid-node__io-label">RATES</span>
          <span className="solenoid-node__output-value">{seriesRows > 0 ? `${seriesRows} days` : "—"}</span>
        </MeasuredSocketRow>
      ) : null}
    </NodeShell>
  );
}

// ─── VAULT FOLDER ────────────────────────────────────────────────────────────────
// An Obsidian folder → one cube; the vault resolves per [[D62]] demoVaultResolution.
const VAULT_CABLE_ONLY = new Set(["folder", "glob"]);
const FIELD_INPUT = { flex: 1, width: "auto", minWidth: 0 } as const;

/** What a Vault Folder reads for each note beside its properties: out of its body, and the notes that link to it. */
const VAULT_BODY_READS: { key: "includeBody" | "includeTasks" | "includeTables" | "includeFields" | "includeBacklinks"; label: string; title: string }[] = [
  { key: "includeBody", label: "Body", title: "A note-body column with each note's markdown" },
  { key: "includeTasks", label: "Tasks", title: "A note-tasks column with each note's checklist items as a table" },
  { key: "includeTables", label: "Tables", title: "A note-tables column with each note's tables as one table" },
  { key: "includeFields", label: "Fields", title: "A column for each inline field, written key:: value" },
  { key: "includeBacklinks", label: "Backlinks", title: "A backlinks column with the notes that link to each note, from the whole vault" },
];

export function VaultFolderComponent({ data, emit }: NodeProps<VaultFolderNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version); // fill the preview when a read lands
  const vault = useSyncExternalStore(settingsStore.subscribe, () => getVaultRoot()); // the one vault (demo vault when set)
  const connected = useConnectedInputs(data.id);
  const [folder, setFolder] = useState(data.folder);
  const [glob, setGlob] = useState(data.glob);
  const [nameFormat, setNameFormat] = useState(data.nameFormat);
  const [folders, setFolders] = useState<string[]>([]);
  const desktop = isDesktop();
  const canRead = hasFs() || isDemoVaultPath(vault); // the demo vault reads with no filesystem
  useEffect(() => { setFolder(data.folder); }, [data.folder]);
  useEffect(() => {
    let alive = true;
    void listVaultFolders(vault).then((f) => { if (alive) setFolders(f); });
    return () => { alive = false; };
  }, [vault]);
  function pickFolder(next: string) {
    setFolder(next);
    if (next !== data.folder) { data.folder = next; void processEdited(data.id); }
  }
  function refresh() {
    void listVaultFolders(vault).then(setFolders);
    void refreshConnection(data.id);
  }

  function commitField(next: string, current: string, set: (v: string) => void, apply: (v: string) => void) {
    const v = next.trim();
    set(v);
    if (v !== current) { apply(v); void processEdited(data.id); }
  }

  const cube = data.cached;
  const cols = cube?.columns.map((c) => c.name) ?? [];
  const firstCell = cube?.columns.find((c) => c.name === "path")?.cells[0];
  const openUrl = typeof firstCell === "string" ? obsidianOpenUrl(vault, firstCell) : null;

  return (
    <NodeShell node={data} emit={emit}>
      <InlineInputs node={data} emit={emit} keys={["folder", "glob"]} cableOnlyKeys={VAULT_CABLE_ONLY} />
      <div className="sol-conn">
        {!canRead ? (
          <div className="sol-conn__note">Reading a vault is available in the desktop app only.</div>
        ) : (
          <>
            {vault.trim() === "" && <div className="sol-conn__note">Set the Obsidian vault folder in Settings.</div>}
            <div className="sol-conn__vault">
              {/* The bundled demo vault is a snapshot in a built app, so a Refresh re-reads the same notes. */}
              <div className="sol-conn__note" style={{ flex: 1 }}>{isDemoVaultPath(vault) ? "Demo vault" : "Obsidian vault"}{data.folder ? ` · ${data.folder}` : ""}</div>
              {openUrl && (
                <button
                  type="button" className="sol-conn__refresh" title={desktop ? "Open the first note in Obsidian" : "Open in Obsidian works in the desktop app"}
                  disabled={!desktop}
                  onClick={(e) => { e.stopPropagation(); void openExternal(openUrl); }}
                  onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
                >
                  {/* Lucide "external-link" (ISC). */}
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  </svg>
                </button>
              )}
            </div>
            <PickField
              value={folder}
              placeholder="[whole vault]"
              missing={folder !== "" && !folders.includes(folder)}
              disabled={connected.has("folder")}
              title={connected.has("folder") ? "Driven by the Folder cable" : "Choose a vault folder"}
              onPick={(from) => void chooseFile({
                from,
                title: "Choose a vault folder",
                root: vault,
                kind: "folder",
                current: folder || undefined,
                rootLabel: "Whole vault",
                list: () => listVaultFolders(vault),
                files: () => listVaultMarkdownFiles(vault),
                recentKey: "vault-folder",
                blocked: vault.trim() === "" ? "Set the Obsidian vault folder in Settings." : undefined,
              }).then((rel) => { if (rel !== null) pickFolder(rel); })}
            />
            <label className="sol-conn__field" title="Only notes whose name matches. * stands for anything.">
              <span className="sol-conn__label">Filter</span>
              <input
                className="sol-conn__url sol-placeholder-example" style={FIELD_INPUT} type="text" value={connected.has("glob") ? "" : glob}
                placeholder={connected.has("glob") ? "Driven by the cable" : "2026-*"}
                spellCheck={false} disabled={connected.has("glob")}
                onChange={(e) => setGlob(e.target.value)}
                onBlur={(e) => commitField(e.target.value, data.glob, setGlob, (v) => { data.glob = v; })}
                onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
                onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
              />
            </label>
            <CardSection label="From each note">
              <div className="sol-conn__checks">
                {VAULT_BODY_READS.map(({ key, label, title }) => (
                  <label key={key} className="sol-conn__field" title={title}>
                    <input
                      type="checkbox" checked={data[key]}
                      onChange={(e) => { data[key] = e.target.checked; void processEdited(data.id); }}
                      onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </CardSection>
            <ConnectionStatusRow nodeId={data.id} onRefresh={refresh} />
            <ConnOptions node={data} set={data.nameFormat !== ""}>
              <label className="sol-conn__field" title="Reads a date out of each note's name. Blank detects the format.">
                <span className="sol-conn__label">Date in name</span>
                <input
                  className="sol-conn__url" style={FIELD_INPUT} type="text" value={nameFormat} placeholder="[auto]" spellCheck={false}
                  onChange={(e) => setNameFormat(e.target.value)}
                  onBlur={(e) => commitField(e.target.value, data.nameFormat, setNameFormat, (v) => { data.nameFormat = v; })}
                  onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
                  onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}
                />
              </label>
            </ConnOptions>
            {cols.length > 0 && (
              <div className="sol-conn__preview" title={`${cols.length} columns`}>
                {cols.slice(0, 6).map((c, i) => <div key={i} className="sol-conn__preview-row">{c}</div>)}
                {cols.length > 6 && <div className="sol-conn__preview-more">+{cols.length - 6} more</div>}
              </div>
            )}
          </>
        )}
        <div className={`solenoid-node__collapsed-only solenoid-node__display-value solenoid-node__display-value--chip${cube ? "" : " solenoid-node__display-value--empty"}`}>
          {cube ? <CubeChip value={cube} label={nodeDisplayName(data)} size="sm" accent="var(--sock-cube)" /> : "—"}
        </div>
      </div>
    </NodeShell>
  );
}

// ─── TASKNOTES ────────────────────────────────────────────────────────────────────
export function TaskNotesComponent({ data, emit }: NodeProps<TaskNotesNodeType>) {
  useSyncExternalStore(connectionStore.subscribe, connectionStore.version);
  useSyncExternalStore(apiKeyStore.subscribe, apiKeyStore.version);
  const [provider, setProvider] = useState<TaskNotesProvider>(data.provider);
  const [token, setToken] = useState(apiKeyStore.get(TASKNOTES_KEY_ID));
  useEffect(() => { setProvider(data.provider); }, [data.provider]);

  async function pickProvider(next: TaskNotesProvider) {
    if (next === data.provider) return;
    const departing = data.keysDroppedBySwitch(next);
    if (departing.inputs.length > 0) await dropInputCables(data.id, departing.inputs);
    if (departing.outputs.length > 0) await dropStrandedFrontmatterCables(data.id, departing.outputs, []);
    data.setProvider(next);
    setProvider(next);
    await getOwningView(data.id)?.rerenderNode(data.id);
    await processEdited(data.id, [], { topology: true });
  }
  function commitToken() {
    if (token.trim() !== apiKeyStore.get(TASKNOTES_KEY_ID)) {
      apiKeyStore.set(TASKNOTES_KEY_ID, token);
      void refreshConnection(data.id);
    }
  }

  const tasks = data.outputs.tasks;
  const events = data.outputs.events;
  const stats = data.outputs.stats;
  const s = data.cachedStats;
  const eventRows = data.cachedEvents ? frameRowCount(data.cachedEvents) : 0;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <div className="sol-conn">
        <LazySelect
          className="sol-conn__select"
          value={provider}
          title="Source"
          onChange={(e) => void pickProvider(e.target.value as TaskNotesProvider)}
        >
          {(Object.keys(TASKNOTES_PROVIDER_META) as TaskNotesProvider[]).map((k) => (
            <option key={k} value={k} title={TASKNOTES_PROVIDER_META[k].description}>{TASKNOTES_PROVIDER_META[k].label}</option>
          ))}
        </LazySelect>
      </div>
      {provider === "calendar" && <InlineInputs node={data} emit={emit} />}
      <div className="sol-conn">
        <input
          className="sol-conn__url sol-placeholder-example"
          type="password"
          value={token}
          placeholder="API token"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setToken(e.target.value)}
          onBlur={commitToken}
          onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
          onPointerDown={stopDragStart}
          onMouseDown={(e) => e.stopPropagation()}
        />
        <div className="sol-conn__note">TaskNotes plugin, local HTTP API.</div>
        <ConnectionStatusRow nodeId={data.id} onRefresh={() => void refreshConnection(data.id)} />
        <RefreshIntervalField node={data} />
      </div>
      {tasks && (
        <MeasuredSocketRow side="output" socketKey="tasks" nodeId={data.id} emit={emit} payload={tasks.socket}>
          <span className="solenoid-node__io-label">TASKS</span>
          <span className="solenoid-node__output-value">{data.cachedTasks ? `${data.cachedTasks.length} task${data.cachedTasks.length === 1 ? "" : "s"}` : "—"}</span>
        </MeasuredSocketRow>
      )}
      {events && (
        <MeasuredSocketRow side="output" socketKey="events" nodeId={data.id} emit={emit} payload={events.socket}>
          <span className="solenoid-node__io-label">EVENTS</span>
          <span className="solenoid-node__output-value">{data.cachedEvents ? `${eventRows} event${eventRows === 1 ? "" : "s"}` : "—"}</span>
        </MeasuredSocketRow>
      )}
      {stats && (
        <MeasuredSocketRow side="output" socketKey="stats" nodeId={data.id} emit={emit} payload={stats.socket}>
          <span className="solenoid-node__io-label">STATS</span>
          <span className="solenoid-node__output-value">{s ? `${s.total ?? 0} task${s.total === 1 ? "" : "s"}` : "—"}</span>
        </MeasuredSocketRow>
      )}
      {provider === "stats" && s && <FrameDisplay frame={statsToFrame(s)} label="Stats" />}
    </NodeShell>
  );
}
