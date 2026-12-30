// [[command-palette]]
import { SearchField } from "./components/SearchField";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFocusTrap } from "./components/useFocusTrap";
import { useEscapeToClose } from "./components/useEscapeToClose";
import { settingsStore, settingsPanel, SETTINGS_SCHEMA, type SettingField } from "./settingsStore";
import { apiKeyStore } from "./apiKeyStore";
import { AI_PROVIDER, AI_ENABLED } from "./aiKey";
import { isMobile } from "./coarse";
import { frStore } from "./frStore";
import { packsStore, allPacks, type Pack, loadCustomPacks, customPacksFolder, PACK_GROUP_ORDER } from "./packs";
import { diskBacked } from "./desktopDocs";
import { checkForUpdates, updates } from "./updates";
import { isDesktop, isAndroidApp, pickFolderDialog, openInFileManager, folderLabel } from "./fileBridge";
import { paletteStore, paletteEditorPanel, type PaletteChoice } from "./palette";
import { appThemeStore } from "./appTheme";
import { useRenderMode, renderModeStore } from "./renderMode";
import { supportsHtmlInCanvas } from "./htmlCanvasSupport";
import { docMetaStore } from "./docMetaStore";
import { networkWaits, allowNetwork } from "./connectionStore";
import { foreignCardStore } from "./foreignCardStore";
import { scriptsWait, allowScripts } from "./scriptGate";
import { SwatchGrid } from "./components/SwatchGrid";
import { CloseIcon } from "./components/CloseIcon";
import "./Settings.css";
import { isEnter } from "./enterKey";


const MOBILE_NA = "Not available in mobile mode.";
const naOnThisDevice = (field: SettingField): boolean => isMobile() && !!field.disabledOnMobile;

function Switch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`solenoid-settings__switch${on ? " solenoid-settings__switch--on" : ""}`}
      onClick={onClick}
    >
      <span className="solenoid-settings__knob" />
    </button>
  );
}

function Row({ label, help, on, onToggle, disabled, disabledNote }: {
  label: string; help?: string; on: boolean; onToggle: () => void;
  disabled?: boolean; disabledNote?: string;
}) {
  return (
    // Must stay a <label> so a click anywhere on the row reaches the switch.
    <label className={`solenoid-settings__row${disabled ? " solenoid-settings__row--disabled" : ""}`}>
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{label}</span>
        {help && <span className="solenoid-settings__row-help">{help}</span>}
        {disabled && disabledNote && <span className="solenoid-settings__muted">{disabledNote}</span>}
      </span>
      <Switch on={on} onClick={onToggle} label={label} disabled={disabled} />
    </label>
  );
}

/** A pack: its name and blurb open its entries in the Function Reference; only the switch turns it on or off. */
// The pack a link elsewhere (the Reference) opened Settings on: its group unfolds and its row scrolls into view.
let _focusPack: string | null = null;

/** Opens Settings on one pack's row. */
export function openPackSettings(packId: string): void {
  _focusPack = packId;
  settingsPanel.open();
}

function PackRow({ pack }: { pack: Pack }) {
  const show = () => { settingsPanel.close(); frStore.openPack(pack.id); };
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (_focusPack !== pack.id) return;
    _focusPack = null;
    ref.current?.scrollIntoView({ block: "center" });
  }, [pack.id]);
  return (
    <div ref={ref} className="solenoid-settings__row solenoid-settings__row--pack">
      <button type="button" className="solenoid-settings__row-text solenoid-settings__pack-link" onClick={show}
        title={`View ${pack.name} in the Function Reference`}>
        <span className="solenoid-settings__row-label">{pack.name}<span className="solenoid-settings__pack-arrow" aria-hidden="true"> ›</span></span>
        <span className="solenoid-settings__row-help">{pack.description}</span>
      </button>
      <Switch on={packsStore.isActive(pack.id)} onClick={() => packsStore.toggle(pack.id)} label={pack.name} />
    </div>
  );
}

function Toggle({ field }: { field: SettingField }) {
  const off = naOnThisDevice(field);
  return (
    <Row
      label={field.label}
      help={field.help}
      disabled={off}
      disabledNote={MOBILE_NA}
      on={settingsStore.get(field.key) as boolean}
      onToggle={() => settingsStore.toggle(field.key as Parameters<typeof settingsStore.toggle>[0])}
    />
  );
}

function SegmentRow({ field }: { field: SettingField }) {
  const value = settingsStore.get(field.key) as string;
  const off = naOnThisDevice(field);
  return (
    <div className={`solenoid-settings__row${off ? " solenoid-settings__row--disabled" : ""}`}>
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{field.label}</span>
        {field.help && <span className="solenoid-settings__row-help">{field.help}</span>}
        {off && <span className="solenoid-settings__muted">{MOBILE_NA}</span>}
      </span>
      <span className="solenoid-settings__segment" role="radiogroup" focusgroup="radiogroup inline">
        {(field.options ?? []).map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            disabled={off}
            className={`solenoid-settings__segbtn${value === o.value ? " solenoid-settings__segbtn--on" : ""}`}
            onClick={() => settingsStore.set(field.key, o.value as never)}
          >
            {o.label}
          </button>
        ))}
      </span>
    </div>
  );
}

function SliderRow({ field }: { field: SettingField }) {
  const value = Number(settingsStore.get(field.key));
  const { min, max, step } = field.range ?? { min: 0, max: 10, step: 1 };
  return (
    <label className="solenoid-settings__row solenoid-settings__row--slider">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{field.label}</span>
        {field.help && <span className="solenoid-settings__row-help">{field.help}</span>}
      </span>
      <span className="solenoid-settings__slider">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => settingsStore.set(field.key, Number(e.target.value) as never)}
        />
        <span className="solenoid-settings__slider-value">{field.show ? field.show(value) : value}</span>
      </span>
    </label>
  );
}

function FolderRow({ field }: { field: SettingField }) {
  const value = settingsStore.get(field.key) as string;
  const desktop = isDesktop();
  async function choose() {
    const picked = await pickFolderDialog(`Choose the ${field.label.toLowerCase()}`);
    if (picked) settingsStore.set(field.key, picked);
  }
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{field.label}</span>
        {field.help && <span className="solenoid-settings__row-help">{field.help}</span>}
        <span className="solenoid-settings__path" title={value ? folderLabel(value) : undefined}>{value ? folderLabel(value) : "Not set"}</span>
        {!desktop && <span className="solenoid-settings__muted">Available in the desktop app only.</span>}
      </span>
      <span className="solenoid-settings__folder-actions">
        <button type="button" className="solenoid-settings__store-btn" disabled={!desktop} onClick={choose}>Choose…</button>
        {value && desktop && <button type="button" className="solenoid-settings__store-btn" onClick={() => void openInFileManager(value)}>Open</button>}
        {value && <button type="button" className="solenoid-settings__store-btn" onClick={() => settingsStore.set(field.key, "")}>Clear</button>}
      </span>
    </div>
  );
}

function NetworkDocRow() {
  useSyncExternalStore(docMetaStore.subscribe, docMetaStore.version);
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  useSyncExternalStore(foreignCardStore.subscribe, foreignCardStore.version);
  if (!networkWaits()) return null;
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">Network for this document</span>
        <span className="solenoid-settings__row-help">This document is waiting for permission to connect.</span>
      </span>
      <span className="solenoid-settings__folder-actions">
        <button type="button" className="solenoid-settings__store-btn" onClick={() => allowNetwork()}>Allow</button>
      </span>
    </div>
  );
}

/** Android gives an app only the folders the user picks for it (`docs/android.md` § Folders on Android). */
function AndroidFilesRow() {
  if (!isAndroidApp()) return null;
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">Files on this phone</span>
        <span className="solenoid-settings__row-help">Solenoid sees only the folders you choose below. Android asks once for each and remembers it.</span>
      </span>
    </div>
  );
}

/** Desktop only: the Claude plugin reaches the app through a channel only the desktop app opens. */
function ClaudeSection() {
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  if (!diskBacked()) return null;
  const vault = settingsStore.get("obsidianVault"), data = settingsStore.get("csvFolder"), on = settingsStore.get("claudeConnects") === "on";
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Claude</div>
      <Row
        label="Let Claude use Solenoid"
        help="With the Claude plugin: read and change the graph that's open and the ones in your Claude folder."
        on={on}
        onToggle={() => settingsStore.set("claudeConnects", on ? "off" : "on")}
      />
      {on && <Toggle field={{ key: "claudeReadsVault", label: "Read the Obsidian vault", help: vault ? "Graphs Claude runs read its notes, and Claude sees what they read." : "Choose a vault folder under Obsidian first." }} />}
      {on && <Toggle field={{ key: "claudeReadsData", label: "Read the data folder", help: data ? "Graphs Claude runs read its files, and Claude sees what they read." : "Choose a target data folder under Data first." }} />}
    </div>
  );
}

/** Desktop only: a browser always has the newest, and Android updates from its own APK. */
function UpdatesSection() {
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  const builtAs = useSyncExternalStore(updates.subscribe, updates.builtAs);
  const busy = useSyncExternalStore(updates.subscribe, updates.busy);
  if (!diskBacked()) return null;
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Updates</div>
      <div className="solenoid-settings__row solenoid-settings__row--folder">
        <span className="solenoid-settings__row-text">
          <span className="solenoid-settings__row-label">Version</span>
          <span className="solenoid-settings__row-help">{builtAs ? `Solenoid ${builtAs}` : "A build made outside a release. It doesn't update itself."}</span>
        </span>
        <span className="solenoid-settings__folder-actions">
          <button type="button" className="solenoid-settings__store-btn" disabled={busy || !builtAs} onClick={() => void checkForUpdates()}>Check for Updates</button>
        </span>
      </div>
      <SegmentRow field={{
        key: "updateTrack",
        label: "Track",
        help: "Main gets finished releases. Preview also gets the builds in between, which are newer and less tested.",
        options: [{ value: "main", label: "Main" }, { value: "preview", label: "Preview" }],
      }} />
      <Toggle field={{ key: "updateCheck", label: "Check automatically", help: "Asks GitHub for the list of releases at each start and every six hours." }} />
    </div>
  );
}

function ScriptsDocRow() {
  useSyncExternalStore(docMetaStore.subscribe, docMetaStore.version);
  useSyncExternalStore(foreignCardStore.subscribe, foreignCardStore.version);
  if (!scriptsWait()) return null;
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">Scripts in this document</span>
        <span className="solenoid-settings__row-help">Someone else wrote these scripts, so they wait until you let them run.</span>
      </span>
      <span className="solenoid-settings__folder-actions">
        <button type="button" className="solenoid-settings__store-btn" onClick={() => void allowScripts()}>Run</button>
      </span>
    </div>
  );
}

function TextRow({ field }: { field: SettingField }) {
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  const value = settingsStore.get(field.key) as string;
  const [draft, setDraft] = useState(value);
  const commit = () => settingsStore.set(field.key, draft.trim() as never);
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{field.label}</span>
        {field.help && <span className="solenoid-settings__row-help">{field.help}</span>}
      </span>
      <span className="solenoid-settings__folder-actions">
        <input
          type="text"
          className="solenoid-settings__key-input"
          placeholder={typeof field.placeholder === "function" ? field.placeholder(settingsStore.get) : field.placeholder}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } }}
          onBlur={commit}
        />
      </span>
    </div>
  );
}

function PaletteSection() {
  useSyncExternalStore(paletteStore.subscribe, paletteStore.version);
  useSyncExternalStore(appThemeStore.subscribe, appThemeStore.version);
  const active = paletteStore.activeBase();
  function pick(name: PaletteChoice) {
    paletteStore.setActiveBase(name);
  }
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Appearance</div>
      <div className="solenoid-settings__row solenoid-settings__row--palette">
        <span className="solenoid-settings__row-text">
          <span className="solenoid-settings__row-label">Color palette</span>
        </span>
        <div className="solenoid-settings__palette-control">
          <div className="solenoid-settings__palette-row">
            <span className="solenoid-settings__select-wrap">
              <select
                className="solenoid-settings__select"
                value={active}
                onChange={(e) => pick(e.target.value as PaletteChoice)}
              >
                {paletteStore.names().map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
                <option value="Custom">Custom</option>
              </select>
              {/* Lucide "chevron-down" (ISC). */}
              <svg className="solenoid-settings__select-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
            <button type="button" className="solenoid-settings__palette-edit" onClick={() => paletteEditorPanel.open()}>
              Edit Custom…
            </button>
          </div>
          <SwatchGrid value={appThemeStore.getAccent()} onPick={(c) => appThemeStore.setAccent(c)} />
        </div>
      </div>
    </div>
  );
}
function RendererSection() {
  const mode = useRenderMode();
  const [supported] = useState(supportsHtmlInCanvas);
  const on = mode === "html";
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Renderer</div>
      <Row
        label="HTML-in-Canvas GPU renderer"
        help={
          supported
            ? "Faster zoom and pan on big graphs. Experimental. The DOM renderer is the fallback."
            : "Needs Chrome 157 or later. Unavailable in this browser."
        }
        on={on && supported}
        onToggle={() => { if (supported) renderModeStore.set(on ? "dom" : "html"); }}
      />
    </div>
  );
}


function PacksSection() {
  useSyncExternalStore(packsStore.subscribe, packsStore.version);
  const builtin = allPacks().filter((p) => p.builtin);
  const custom = loadCustomPacks();
  const groupNames = [...PACK_GROUP_ORDER, "Other"];
  const grouped = groupNames
    .map((g) => ({
      name: g,
      packs: builtin.filter((p) => (g === "Other" ? !PACK_GROUP_ORDER.includes(p.group ?? "") : p.group === g)),
    }))
    .filter((g) => g.packs.length > 0);
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Node Packs</div>
      {grouped.map((g) => {
        const onCount = g.packs.filter((p) => packsStore.isActive(p.id)).length;
        return (
          <details key={g.name} className="solenoid-settings__acc" open={g.packs.some((p) => p.id === _focusPack) || undefined}>
            <summary className="solenoid-settings__acc-head">
              <span className="solenoid-settings__acc-chevron" aria-hidden="true">
                <svg width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.5 L7 5 L3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className="solenoid-settings__acc-name">{g.name}</span>
              <span className="solenoid-settings__acc-count">{onCount} of {g.packs.length} on</span>
            </summary>
            <div className="solenoid-settings__acc-body">
              {g.packs.map((p) => (
                <PackRow key={p.id} pack={p} />
              ))}
            </div>
          </details>
        );
      })}

      <div className="solenoid-settings__subhead">Custom packs</div>
      {custom.length === 0 ? (
        <div className="solenoid-settings__note">
          No custom packs.
          <span className="solenoid-settings__muted"> Loading custom packs from <code>{customPacksFolder()}</code> is not yet supported.</span>
        </div>
      ) : (
        custom.map((p) => (
          <PackRow key={p.id} pack={p} />
        ))
      )}

      <button type="button" className="solenoid-settings__store-btn" disabled title="Coming soon">
        Browse Pack Store…
      </button>
    </div>
  );
}

const API_PROVIDERS = [
  { id: "fred", label: "FRED", help: "Economic data series from the St. Louis Fed. Free key at fredaccount.stlouisfed.org." },
  { id: "alphavantage", label: "Alpha Vantage", help: "Stock history. Free key at alphavantage.co." },
] as const;

function ApiKeyRow({ id, label, help }: { id: string; label: string; help: string }) {
  const [draft, setDraft] = useState("");
  const stored = apiKeyStore.has(id);
  const commit = () => {
    if (draft.trim()) { apiKeyStore.set(id, draft); setDraft(""); }
  };
  return (
    <div className="solenoid-settings__row solenoid-settings__row--folder">
      <span className="solenoid-settings__row-text">
        <span className="solenoid-settings__row-label">{label}</span>
        <span className="solenoid-settings__row-help">{help}</span>
        <span className="solenoid-settings__path">{stored ? "Key saved" : "No key"}</span>
      </span>
      <span className="solenoid-settings__folder-actions">
        <input
          type="password"
          className="solenoid-settings__key-input"
          placeholder={stored ? "Replace key…" : "Paste key…"}
          value={draft}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); commit(); } }}
          onBlur={commit}
        />
        {stored && (
          <button type="button" className="solenoid-settings__store-btn" onClick={() => apiKeyStore.remove(id)}>Clear</button>
        )}
      </span>
    </div>
  );
}

function ApiKeysSection() {
  useSyncExternalStore(apiKeyStore.subscribe, apiKeyStore.version);
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">Data connection API keys</div>
      {API_PROVIDERS.map((p) => <ApiKeyRow key={p.id} id={p.id} label={p.label} help={p.help} />)}
      <div className="solenoid-settings__note">Stored only on this device. Sent only to each provider's own API.</div>
    </div>
  );
}

function AiSection() {
  useSyncExternalStore(apiKeyStore.subscribe, apiKeyStore.version);
  return (
    <div className="solenoid-settings__section">
      <div className="solenoid-settings__section-title">AI</div>
      <ApiKeyRow
        id={AI_PROVIDER}
        label="Anthropic API key"
        help="Enables AI assistant mode in the Command Palette."
      />
      <div className="solenoid-settings__note">
        Stored only on this device and sent only to Anthropic. Enter demo instead of a key
        to preview the assistant with canned replies.
      </div>
    </div>
  );
}

function renderField(f: SettingField): ReactNode {
  return f.type === "folder" ? <FolderRow key={f.key} field={f} />
    : f.type === "segment" ? <SegmentRow key={f.key} field={f} />
    : f.type === "slider" ? <SliderRow key={f.key} field={f} />
    : f.type === "text" ? <TextRow key={f.key} field={f} />
    : <Toggle key={f.key} field={f} />;
}

function SectionFields({ fields }: { fields: SettingField[] }) {
  const out: ReactNode[] = [];
  for (let i = 0; i < fields.length; ) {
    const acc = fields[i].accordion;
    if (!acc) { out.push(renderField(fields[i])); i++; continue; }
    const run: SettingField[] = [];
    while (i < fields.length && fields[i].accordion === acc) { run.push(fields[i]); i++; }
    out.push(
      <details key={`acc-${acc}`} className="solenoid-settings__acc">
        <summary className="solenoid-settings__acc-head">
          <span className="solenoid-settings__acc-chevron" aria-hidden="true">
            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M3 1.5 L7 5 L3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span className="solenoid-settings__acc-name">{acc}</span>
        </summary>
        <div className="solenoid-settings__acc-body">{run.map(renderField)}</div>
      </details>,
    );
  }
  return <>{out}</>;
}

/** Every word typed appears somewhere in the text, in any order and case. */
function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const hay = texts.filter(Boolean).join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** The settings whose label, help or section name match, flat: a match opens no accordion it would hide in. */
function SearchResults({ query }: { query: string }) {
  const sections = SETTINGS_SCHEMA
    .map((section) => ({ title: section.title, fields: section.fields.filter((f) => matches(query, section.title, f.label, f.help, f.accordion)) }))
    .filter((s) => s.fields.length > 0);
  const packs = allPacks().filter((p) => matches(query, "node packs", p.name, p.description, p.group));
  const fixed = [
    matches(query, "appearance color palette accent theme") && <PaletteSection key="palette" />,
    matches(query, "renderer html canvas gpu") && <RendererSection key="renderer" />,
    AI_ENABLED && matches(query, "ai anthropic api key assistant") && <AiSection key="ai" />,
    matches(query, "data connection api keys fred alpha vantage") && <ApiKeysSection key="keys" />,
    diskBacked() && matches(query, "updates version release track main preview check automatically") && <UpdatesSection key="updates" />,
  ].filter(Boolean);
  if (sections.length === 0 && packs.length === 0 && fixed.length === 0) {
    return <div className="solenoid-settings__note">No setting matches “{query}”.</div>;
  }
  return (
    <>
      {sections.map((section) => (
        <div key={section.title} className="solenoid-settings__section">
          <div className="solenoid-settings__section-title">{section.title}</div>
          {section.fields.map(renderField)}
        </div>
      ))}
      {packs.length > 0 && (
        <div className="solenoid-settings__section">
          <div className="solenoid-settings__section-title">Node Packs</div>
          {packs.map((p) => <PackRow key={p.id} pack={p} />)}
        </div>
      )}
      {fixed}
    </>
  );
}

export function Settings() {
  const open = useSyncExternalStore(settingsPanel.subscribe, settingsPanel.get);
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  useSyncExternalStore(packsStore.subscribe, packsStore.version);
  const panelRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  useFocusTrap(open, panelRef);

  useEscapeToClose(() => settingsPanel.close(), open);

  if (!open) return null;
  const q = query.trim();

  return (
    <div className="solenoid-settings" onPointerDown={() => settingsPanel.close()}>
      <div ref={panelRef} className="solenoid-settings__panel" role="dialog" aria-modal="true" aria-label="Settings" onPointerDown={(e) => e.stopPropagation()}>
        <div className="solenoid-settings__header">
          <span className="solenoid-settings__title">Settings</span>
          <SearchField className="solenoid-settings__search" value={query} onChange={setQuery} placeholder="Search settings" label="Search settings" />
          <button className="solenoid-settings__close" onClick={() => settingsPanel.close()} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        {/* Section order: Appearance, Canvas, View, Data, Obsidian (the schema, in
            array order), Renderer, Packs — then the credential sections (AI, API
            keys) and the desktop's Updates trail at the bottom. */}
        <div className="solenoid-settings__body">
          {q ? <SearchResults query={q} /> : (
            <>
              <PaletteSection />
              {SETTINGS_SCHEMA.map((section) => (
                <div key={section.title} className="solenoid-settings__section">
                  <div className="solenoid-settings__section-title">{section.title}</div>
                  <SectionFields fields={section.fields} />
                  {section.title === "Data" && <AndroidFilesRow />}
                  {section.title === "Data" && <NetworkDocRow />}
                  {section.title === "Data" && <ScriptsDocRow />}
                </div>
              ))}
              <RendererSection />
              <PacksSection />
              {AI_ENABLED && <AiSection />}
              <ApiKeysSection />
              <ClaudeSection />
        <UpdatesSection />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
