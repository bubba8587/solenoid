// [[B1]] obsidianBet, [[vault-read#Which notes are read]]
import { useFlowResizeGrip } from "../flowSurface";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { sanitizeNoteHtml, useNetworkGrant } from "../noteHtml";
import type { ImportObsidianNode as ImportObsidianNodeType } from "../nodeClasses";
import { themeAccent, resolveColor } from "../palette";
import { appThemeStore } from "../appTheme";
import { settingsStore } from "../settingsStore";
import { SwatchGrid } from "./SwatchGrid";
import { NodeSocket } from "./NodeSocket";
import { FieldRow } from "./NoteNode";
import { useDismissOnOutside } from "./useDismissOnOutside";
import { useKnapRender } from "./useKnapRender";
import { parseNoteFrontmatter } from "../noteFrontmatter";
import { hasFs, isDesktop, listVaultMarkdownFiles, readVaultFile, readVaultFileHead, statVaultFile, openExternal } from "../fileBridge";
import { getVaultRoot, isDemoVaultPath } from "../demoVault";
import { obsidianOpenUrl } from "../obsidianLinks";
import { getOwningView, getOwningEditor } from "../activeGraph";
import { processEdited } from "../process";
import { StatusDot } from "./StatusDot";
import { connectionStore, refreshConnection } from "../connectionStore";
import { bumpConnectionVersion } from "../graphSignals";
import { reconcileFcTypes } from "../fcReconcile";
import { dropStrandedFrontmatterCables } from "../noteFrontmatterSync";
import { scheduleAutosave } from "../persistence";
import { stopDragStart } from "../coarse";
import type { NodeProps } from "./nodeKit";
import type { FrontmatterFieldType } from "../noteFrontmatter";
import "./NoteNode.css";
import "./ImportObsidianNode.css";
import { PickField } from "./PickField";
import { chooseFile } from "../chooseFile";
import { renderNoteMarkdown } from "../noteMarkdown";
import { useKatexReady } from "./katexLoader";
import { measureThenWrite } from "./layoutBatch";
import { isEnter } from "../enterKey";
import { headerBand, cardVeil } from "../appTheme";

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

const MIN_W = 200;
const MIN_H = 96;
const FIELD_ROW_H = 22;
const fieldsStripHeight = (n: number) => (n > 0 ? n * FIELD_ROW_H + 6 : 0);

function baseName(rel: string): string {
  return (rel.split("/").pop() ?? rel).replace(/\.md$/i, "");
}

/** Desktop only for the file read; a loaded save shows the persisted body anywhere. */
export function ImportObsidianComponent({ data, emit }: NodeProps<ImportObsidianNodeType>) {
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const [color, setColor] = useState(data.color);
  const [collapsed, setCollapsed] = useState(data.collapsed);
  const [body, setBody] = useState(data.body);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [colorOpen, setColorOpen] = useState(false);
  const [minutes, setMinutes] = useState(data.refreshMinutes);
  const [, setFieldsVersion] = useState(0);
  const swatchRef = useRef<HTMLButtonElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(colorOpen, () => setColorOpen(false), [swatchRef, paletteRef]);

  useSyncExternalStore(connectionStore.subscribe, connectionStore.version);
  const gone = data.goneText();
  const desktop = isDesktop();
  const vault = useSyncExternalStore(settingsStore.subscribe, () => getVaultRoot());
  const canRead = hasFs() || isDemoVaultPath(vault);

  useEffect(() => { setColor(data.color); }, [data.color]);
  useEffect(() => { setCollapsed(data.collapsed); }, [data.collapsed]);
  useEffect(() => { setBody(data.body); }, [data.body]);


  // The Note's on-blur reconcile: re-derive the frontmatter sockets, then drop the cables a removed or retyped key stranded.
  async function applyBody(content: string, sourcePath: string) {
    data.setGone(null);
    data.body = content;
    data.adoptFile(sourcePath);
    await data.loadColumnPicks(vault);
    const { removed, retyped } = data.syncFields();
    await dropStrandedFrontmatterCables(data.id, removed, retyped);
    setBody(content);
    setFieldsVersion((v) => v + 1);
    const editor = getOwningEditor(data.id);
    const view = getOwningView(data.id);
    await view?.rerenderNode(data.id);
    const moved = editor && view && retyped.length ? reconcileFcTypes(editor, view) : [];
    bumpConnectionVersion();
    await processEdited(data.id, moved, { topology: true });
    scheduleAutosave();
  }

  async function pickFile(rel: string) {
    try {
      const content = await readVaultFile(vault, rel);
      await applyBody(content, rel);
    } catch { /* unreadable: the picker only offers notes that exist, so the current body stays */ }
  }

  async function reload() {
    if (!data.fileName) return;
    if (connectionStore.isHeld(data.id)) return refreshConnection(data.id);
    try { await applyBody(await readVaultFile(vault, data.fileName), data.fileName); }
    catch { await data.checkGone(); }
  }

  function pick(c: string) { setColor(c); data.color = c; void getOwningView(data.id)?.rerenderNode(data.id); scheduleAutosave(); }
  function toggleCollapse() { const v = !collapsed; setCollapsed(v); data.collapsed = v; scheduleAutosave(); }

  const fieldKeys = data.fieldKeys();
  const fieldValues = data.fieldValues();
  // +1 for the always-present `path` row.
  const minH = MIN_H + fieldsStripHeight(fieldKeys.length + 1);

  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [docDotTop, setDocDotTop] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const bodyEl = bodyRef.current, rootEl = rootRef.current;
    if (!bodyEl || !rootEl) { setDocDotTop(undefined); return; }
    measureThenWrite(
      bodyRef,
      () => {
        let y = 0;
        for (let el: HTMLElement | null = bodyEl; el && el !== rootEl; el = el.offsetParent as HTMLElement | null) y += el.offsetTop;
        return y + bodyEl.offsetHeight / 2 - 6;
      },
      setDocDotTop,
    );
  }, [collapsed, fieldKeys.length, pickerOpen, data.height, data.width, body]);

  const templateVars = useMemo(() => data.templateVariables(), [data, body]);
  // keepUnknown: an imported note has no inputs, so a tag naming no frontmatter field stays literal rather than rendering empty.
  const { text: rendered, errors: templateErrors } = useKnapRender(body, templateVars, 0, null, true);
  const renderBody = useMemo(() => parseNoteFrontmatter(rendered).body, [rendered]);
  const tex = useKatexReady(); // math re-renders once KaTeX lands
  const net = useNetworkGrant(data.id);
  const bodyHtml = useMemo(
    () => sanitizeNoteHtml(renderNoteMarkdown(renderBody || ""), data.id),
    [renderBody, tex, net],
  );

  const mode = appThemeStore.getMode();
  const themed = themeAccent(resolveColor(color), mode);
  const vars = { "--note-color": themed, "--note-header": headerBand(themed), "--note-bg": cardVeil(themed) } as React.CSSProperties;

  const Grip = useFlowResizeGrip();
  function onResize(size: { width: number; height: number }) {
    data.width = Math.max(MIN_W, size.width);
    data.height = Math.max(minH, size.height);
    void getOwningView(data.id)?.rerenderNode(data.id);
  }

  return (
    <div
      ref={rootRef}
      className={`solenoid-note${data.selected ? " solenoid-note--selected" : ""}${collapsed ? " solenoid-note--collapsed" : ""}${fieldKeys.length ? " solenoid-note--has-fields" : ""}`}
      style={{ width: data.width, height: collapsed ? undefined : Math.max(data.height, minH), ...vars }}
    >
      <div className="solenoid-note__bar">
        <button
          type="button"
          className="solenoid-note__chevron"
          title={collapsed ? "Expand" : "Collapse"}
          onClick={(e) => { e.stopPropagation(); toggleCollapse(); }}
          onPointerDown={stopDragStart}
          onMouseDown={stopDragStart}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <span className="sol-import__bar-spacer" />
        <button
          type="button"
          className="solenoid-note__swatch"
          title={pickerOpen ? "Hide the note's source" : "The note's source: which vault note, and how often it reloads"}
          onClick={(e) => { e.stopPropagation(); setPickerOpen((o) => !o); }}
          onPointerDown={stopDragStart}
          onMouseDown={stopDragStart}
        >
          {/* Lucide "folder-open" (ISC). */}
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
        {data.fileName && obsidianOpenUrl(vault, data.fileName) && (
          <button
            type="button"
            className="solenoid-note__swatch"
            title={desktop ? "Open in Obsidian" : "Open in Obsidian works in the desktop app"}
            disabled={!desktop}
            onClick={(e) => { e.stopPropagation(); void openExternal(obsidianOpenUrl(vault, data.fileName)!); }}
            onPointerDown={stopDragStart}
            onMouseDown={stopDragStart}
          >
            {/* Lucide "external-link" (ISC). */}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            </svg>
          </button>
        )}
        <button
          ref={swatchRef}
          type="button"
          className="solenoid-note__swatch"
          title="Note color"
          onClick={(e) => { e.stopPropagation(); setPickerOpen(false); /* color popup */ setColorOpen((o) => !o); }}
          onPointerDown={stopDragStart}
          onMouseDown={stopDragStart}
        >
          <svg width="13" height="13" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4">
            <circle cx="6" cy="6" r="4.5" />
          </svg>
        </button>
        {colorOpen && (
          <div ref={paletteRef} className="solenoid-note__palette" onPointerDown={stop} onMouseDown={stop}>
            <SwatchGrid value={color} onPick={pick} />
          </div>
        )}
      </div>

      {pickerOpen && (
        <div className="sol-import__picker" onPointerDown={stop} onMouseDown={stop}>
          {!canRead ? (
            <div className="sol-import__empty">Reading a vault is available in the desktop app only.</div>
          ) : vault.trim() === "" ? (
            <div className="sol-import__empty">Set the Obsidian vault folder in Settings.</div>
          ) : (
            <>
              <PickField
                value={data.fileName}
                placeholder="Choose a note…"
                example
                title={data.fileName ? `${data.fileName}: choose another note` : "Choose a note in the vault"}
                onPick={(from) => void chooseFile({
                from,
                  title: "Choose a note",
                  root: vault,
                  extensions: ["md"],
                  current: data.fileName || undefined,
                  list: () => listVaultMarkdownFiles(vault),
                  readHead: (rel, chars) => readVaultFileHead(vault, rel, chars),
                  stat: (rel) => statVaultFile(vault, rel),
                  rootLabel: "Vault",
                  recentKey: "vault-note",
                  empty: "No notes in the vault",
                }).then((rel) => { if (rel) void pickFile(rel); })}
              />
              <div className="sol-import__foot">
                <label className="sol-import__every" title="Reloads from the vault on this cadence, holding a change to a wired path until then. At 0 it reloads when the path changes.">
                  every
                  <input
                    className="sol-import__minutes"
                    type="number"
                    min={0}
                    value={minutes}
                    onChange={(e) => setMinutes(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                    onBlur={() => {
                      if (minutes === data.refreshMinutes) return;
                      data.refreshMinutes = minutes;
                      connectionStore.autoRefresh(data.id, minutes);
                      scheduleAutosave();
                      if (minutes === 0 && connectionStore.isHeld(data.id)) void processEdited(data.id);
                    }}
                    onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur(); }}
                  />
                  min
                </label>
                <button type="button" className="sol-import__reload" title="Reload from the vault" onClick={() => void reload()} disabled={!data.fileName}>Reload</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="solenoid-note__fields">
        {/* `path` out indexes against a Vault Folder cube; a path wired in loads that note instead of the picked one. */}
        {data.inputs.path && data.outputs.path && (
          <div className="solenoid-note__field-row">
            <NodeSocket side="input" socketKey="path" nodeId={data.id} emit={emit} payload={data.inputs.path.socket} />
            <span className="solenoid-note__field-key" title="Source note path">path</span>
            {connectionStore.isHeld(data.id) && <StatusDot state="stale" title="The wired path changed. Refresh to read it." />}
            <span className="solenoid-note__field-val" title={data.fileName || undefined}>{data.fileName ? baseName(data.fileName) : "—"}</span>
            <NodeSocket side="output" socketKey="path" nodeId={data.id} emit={emit} payload={data.outputs.path.socket} />
          </div>
        )}
        {fieldKeys.length > 0 && (
          fieldKeys.map((key) => {
            const t = data.fieldType(key);
            const output = data.outputs[key];
            if (!t || !output) return null;
            return (
              <FieldRow
                key={key}
                nodeId={data.id}
                emit={emit}
                fieldKey={key}
                type={t}
                value={fieldValues[key]}
                socket={output.socket}
                onPickType={(nt: FrontmatterFieldType) => { data.fieldTypes[key] = nt; void applyBody(data.body, data.fileName); }}
              />
            );
          })
        )}
      </div>

      {data.outputs.document && (
        <NodeSocket side="output" socketKey="document" nodeId={data.id} emit={emit} payload={data.outputs.document.socket} top={docDotTop} />
      )}

      {gone && !collapsed && (
        <div className="sol-import__gone" role="status" title={data.fileName || undefined}>
          <span className="sol-import__gone-dot" aria-hidden="true" />
          <span className="sol-import__gone-text">{gone}</span>
        </div>
      )}

      {!collapsed && !pickerOpen && (
        <div ref={bodyRef} className="solenoid-note__content">
          {templateErrors ? (
            <pre className="solenoid-note__rendered solenoid-note__template-error" onPointerDown={stopDragStart} onMouseDown={stopDragStart}>{templateErrors}</pre>
          ) : renderBody.trim() ? (
            <div
              className="solenoid-note__rendered sol-md nowheel"
              onPointerDown={stopDragStart}
              onMouseDown={stopDragStart}
              dangerouslySetInnerHTML={{ __html: bodyHtml }}
            />
          ) : (
            <div
              className="solenoid-note__rendered solenoid-note__rendered--empty"
              onPointerDown={stopDragStart}
              onMouseDown={stopDragStart}
            >
              {data.fileName ? "Empty note" : "Choose a vault file"}
            </div>
          )}
        </div>
      )}

      {!collapsed && Grip && (
        <Grip className="solenoid-note__resize" minWidth={MIN_W} minHeight={minH} onResize={onResize} onResizeEnd={() => scheduleAutosave()}>
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M11 5 5 11M11 9l-2 2" />
          </svg>
        </Grip>
      )}
    </div>
  );
}
