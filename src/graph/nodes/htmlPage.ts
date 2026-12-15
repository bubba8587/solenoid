// [[dashboards-and-html-pages#HTML pages]], [[C68]] knapIsTheDocumentSyntax
import { GraphNode } from "../graphModel";
import { trueAnyIn } from "./shared";
import { getOwningView } from "../activeGraph";
import { dropInputCables } from "../components/cablePrune";
import { embedBareVariables, extractKnapVariables, knapErrorText, renderKnapHtml } from "../knapTemplate";
import { toTemplateValue } from "../templateValue";
import { isFrameRef, readFrame } from "../frameBackend";
import { hasFs, readFileBytes, readFileText } from "../fileBridge";
import { getCsvFolder, isDemoVaultPath } from "../demoVault";
import { connectionStore } from "../connectionStore";
import { solError, type SolError } from "../errorValue";
import { ASSET_TYPES, assetDataUri, assetRefs, attributeSlots, attributeSlotsAsText, dirOf, pageParts, pageScripts, scopeCss, slotsFor, withAssets } from "../htmlPageText";

/** The page as the last compute left it: its body with a slot per bare tag (unsanitized: the overlay sanitizes it as it
 *  draws), its CSS scoped, or what kept it from rendering. */
export interface HtmlPageRender {
  body: string;
  css: string;
  /** The scripts a page window runs, read from the data folder; none unless the card runs them. */
  scripts: RunnableScript[];
}

/** A page's script as a page window runs it: its text, or an address on the web the window loads it from. */
export type RunnableScript = { module: boolean } & ({ text: string } | { web: string });

/** The most one script file may weigh. */
export const MAX_SCRIPT_BYTES = 4 * 1024 * 1024;

/** The most one picture or font may weigh: it travels inline in the page. */
export const MAX_ASSET_BYTES = 8 * 1024 * 1024;

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** How many reads a page keeps to switch back to (a page's stylesheets, a few pages). */
const RECENT_READS = 4;

export class HtmlPageNode extends GraphNode {
  static socketDocs: Record<string, string> = {};
  /** Shows its values as they are: a wired amount keeps its unit, so `$697,500` never prints as `697500` ([[C25]] firstClassUnits). */
  unitAware = true;

  label: string;
  /** The page's HTML file, in the data folder (Settings ▸ Data). */
  fileName: string;
  /** Its stylesheet, in the same folder; blank for none. */
  styleFile: string;
  /** The page's variables as of the last compute, persisted so a saved cable finds its socket before the files are read. */
  sideVars: string[];
  /** The page's own scripts run when it opens in a window of its own (desktop only, `pageWindow.ts`). */
  runScripts: boolean;
  collapsed: boolean;
  width = 220; height = 120;

  render: HtmlPageRender | null = null;
  error: SolError | null = null;
  /** The pictures and fonts the page names that couldn't be drawn, each with why. */
  missingAssets: string[] = [];

  private _refKeys: string[];
  private _values = new Map<string, unknown>();
  private _key: string | undefined;
  private _files: { html: string; css: string } | null = null;
  /** Each script file the page names, or why it couldn't be read: read once a Refresh. */
  private _scriptFiles = new Map<string, string | { missing: string }>();
  /** Each local file the page drew on, inline, or why it couldn't be: read once a Refresh. */
  private _assets = new Map<string, string | { missing: string }>();
  /** The last few reads by key, each with its assets and scripts, so switching between stylesheets (or pages) and back
   *  reads and inlines nothing again; a Refresh moves the key on, so it still reads afresh. */
  private _recent = new Map<string, { files: { html: string; css: string }; assets: HtmlPageNode["_assets"]; scripts: HtmlPageNode["_scriptFiles"] }>();

  constructor(init?: { label?: string; fileName?: string; styleFile?: string; sideVars?: string[]; runScripts?: boolean; collapsed?: boolean }) {
    super("HtmlPage");
    this.label = init?.label ?? "HTML Page";
    this.fileName = typeof init?.fileName === "string" ? init.fileName : "";
    this.styleFile = typeof init?.styleFile === "string" ? init.styleFile : "";
    this.sideVars = Array.isArray(init?.sideVars) ? init.sideVars.filter((v): v is string => typeof v === "string") : [];
    this.runScripts = init?.runScripts === true;
    this.collapsed = init?.collapsed ?? false;
    this._refKeys = [...this.sideVars];
    for (const k of this._refKeys) this.addInput(k, trueAnyIn(k));
  }

  /** One input per variable the page reads, in first-use order. */
  refKeys(): string[] {
    return [...this._refKeys];
  }

  refValue(key: string): unknown {
    return this._values.get(key);
  }

  private reconcileInputs(desired: string[]): void {
    const added = desired.filter((k) => !this.inputs[k]);
    const removed = Object.keys(this.inputs).filter((k) => !desired.includes(k));
    this._refKeys = desired;
    this.sideVars = [...desired];
    if (added.length === 0 && removed.length === 0) return;
    queueMicrotask(() => {
      void (async () => {
        for (const k of added) if (!this.inputs[k]) this.addInput(k, trueAnyIn(k));
        await dropInputCables(this.id, removed);
        for (const k of removed) if (this.inputs[k]) this.removeInput(k);
        await getOwningView(this.id)?.rerenderNode(this.id);
      })();
    });
  }

  /** The two files, read again only when a name, the folder or a Refresh changes. */
  private async files(): Promise<{ html: string; css: string } | SolError | null> {
    const folder = getCsvFolder();
    const page = this.fileName.trim();
    const style = this.styleFile.trim();
    if (!page) return null;
    if (!hasFs() && !isDemoVaultPath(folder)) return solError("#REF!", "Local files are read in the desktop app, or from the demo vault");
    if (!folder) return solError("#REF!", "No data folder: choose one in Settings ▸ Data");
    const key = connectionStore.key(this.id, `${folder}\u0000${page}\u0000${style}`);
    if (key === this._key && this._files) return this._files;
    const hit = this._recent.get(key);
    if (hit) {
      ({ files: this._files, assets: this._assets, scripts: this._scriptFiles } = hit);
      this._key = key;
      return hit.files;
    }
    try {
      const [html, css] = await Promise.all([readFileText(folder, page), style ? readFileText(folder, style) : Promise.resolve("")]);
      this._assets = new Map();
      this._scriptFiles = new Map();
      this._files = { html, css: await this.inlined(folder, css, dirOf(style)) };
      this._key = key;
      this._recent.set(key, { files: this._files, assets: this._assets, scripts: this._scriptFiles });
      if (this._recent.size > RECENT_READS) this._recent.delete(this._recent.keys().next().value!);
      return this._files;
    } catch {
      this._files = null;
      this._key = undefined;
      return solError("#REF!", `Can't read ${page}${style ? ` or ${style}` : ""} in the data folder`);
    }
  }

  /** `text` (CSS, or `html`) with the pictures and fonts it names, relative to `dir`, inline from the data folder. */
  private async inlined(folder: string, text: string, dir: string, html = false): Promise<string> {
    const refs = assetRefs(text, dir, html);
    await Promise.all(refs.filter((p) => !this._assets.has(p)).map(async (p) => {
      try {
        const bytes = await readFileBytes(folder, p);
        this._assets.set(p, bytes.length > MAX_ASSET_BYTES
          ? { missing: `${p} is over ${MAX_ASSET_BYTES / 1024 / 1024} MB` }
          : assetDataUri(bytes, ASSET_TYPES[p.split(".").pop()!.toLowerCase()]));
      } catch {
        this._assets.set(p, { missing: `${p} isn't in the data folder` });
      }
    }));
    const inline = new Map<string, string>();
    for (const p of refs) { const a = this._assets.get(p); if (typeof a === "string") inline.set(p, a); }
    return withAssets(text, dir, inline, html);
  }

  /** The page's scripts in order, each file's text read from the data folder; one that can't be is left out. */
  private async scripts(folder: string, html: string, dir: string): Promise<RunnableScript[]> {
    const named = pageScripts(html, dir);
    await Promise.all(named.flatMap((s) => ("file" in s && !this._scriptFiles.has(s.file) ? [s.file] : [])).map(async (p) => {
      try {
        const text = await readFileText(folder, p);
        this._scriptFiles.set(p, text.length > MAX_SCRIPT_BYTES ? { missing: `${p} is over ${MAX_SCRIPT_BYTES / 1024 / 1024} MB` } : text);
      } catch {
        this._scriptFiles.set(p, { missing: `${p} isn't in the data folder` });
      }
    }));
    return named.flatMap((s): RunnableScript[] => {
      if (!("file" in s)) return [s];
      const text = this._scriptFiles.get(s.file);
      return typeof text === "string" ? [{ module: s.module, text }] : [];
    });
  }

  async data(inputs?: Record<string, unknown[]>): Promise<Record<string, never>> {
    const files = await this.files();
    const source = files && !("code" in files) ? files.html : "";
    const parts = pageParts(source);
    const desired = files && !("code" in files) ? extractKnapVariables(parts.body) : this._refKeys;
    if (!sameList(desired, this._refKeys)) this.reconcileInputs(desired);
    this._values = new Map(desired.map((k) => [k, inputs?.[k] !== undefined ? (inputs[k][0] ?? null) : undefined]));
    if (!files || "code" in files) {
      this.render = null;
      this.error = files;
      return {};
    }
    const vars: Record<string, unknown> = {};
    for (const [k, v] of this._values) if (v !== undefined) vars[k] = toTemplateValue(isFrameRef(v) ? await readFrame(v) : v);
    const wired = desired.filter((k) => this._values.get(k) !== undefined);
    const r = await renderKnapHtml(embedBareVariables(parts.body, wired), vars);
    if (r.errors.length) {
      this.render = null;
      this.error = solError("#SYNTAX!", knapErrorText(r.errors));
      return {};
    }
    this.error = null;
    const asText = new Map<string, string>();
    for (const name of attributeSlots(r.output)) asText.set(name, (await renderKnapHtml(`{{ ${name} }}`, vars)).output);
    const output = attributeSlotsAsText(r.output, (name) => asText.get(name) ?? "");
    const folder = getCsvFolder();
    const pageDir = dirOf(this.fileName.trim());
    const body = await this.inlined(folder, output, pageDir, true);
    const styles = await this.inlined(folder, parts.styles.join("\n"), pageDir);
    const scripts = this.runScripts ? await this.scripts(folder, files.html, pageDir) : [];
    this.missingAssets = [...this._assets.values(), ...(this.runScripts ? this._scriptFiles.values() : [])]
      .flatMap((a) => (typeof a === "string" ? [] : [a.missing]));
    this.render = { body: slotsFor(body), css: scopeCss([styles, files.css].join("\n")), scripts };
    return {};
  }
}
