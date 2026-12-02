// [[C68]]
import { GraphNode } from "../graphModel";
import { trueAnyIn, documentOut, documentIn, cubeIn } from "./shared";
import { NoteNode } from "./annotation";
import { isDocumentValue, makeDocument, PAGE_SEPARATOR, type DocumentValue, type DocumentPage } from "../documentValue";
import {
  embedBareVariables, extractKnapVariables, hasKnapSyntax, knapErrorText, renderKnap, renderKnapPages,
} from "../knapTemplate";
import { toTemplateValue } from "../templateValue";
import { isFrameRef, readFrame } from "../frameBackend";
import { solError, isSolError, type SolError } from "../errorValue";
import { getOwningView } from "../activeGraph";
import { dropInputCables } from "../components/cablePrune";

const FIXED = new Set(["template", "records"]);
const BATCH_LOCALS = new Set(["record", "index"]);

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

export class ReportNode extends GraphNode {
  static socketDocs: Record<string, string> = {
    document: "The rendered report as markdown, every embedded value resolved. In a mail merge, one page per record.",
    template: "A Note used as the template: its tags become the inputs and its frontmatter fills the ones left blank. The report's own text waits while it is in use.",
    records: "The mail-merge rows, a frame or cube: one page per row, with record and index in scope, named by the page name.",
  };
  rawInputs: ReadonlySet<string> = new Set(["records"]);
  /** Shows its values as they are: a wired amount keeps its unit, so `$697,500` never prints as `697500` ([[C25]] firstClassUnits). */
  unitAware = true;

  body: string;        
  width: number;
  height: number;
  collapsed: boolean;
  /** Persisted, so a saved cable finds its socket before the first compute knows the template. */
  sideVars: string[];
  pageName: string;
  /** The embeds drawn as the Table popup's cards rather than a grid, by input name ([[reports-and-notes#The view of a Frame embed]]). */
  refViews: Record<string, "cards">;

  private _refKeys: string[] = [];
  private _refValues = new Map<string, unknown>();
  private _recordsFrame: unknown = undefined;
  private _computed = false;
  private _templateDoc: DocumentValue | null = null;
  private _recordsValue: unknown = null;
  private _recordsWired = false;
  private _records: Record<string, unknown>[] | null = null;
  private _pages: DocumentPage[] | null = null;
  templateVars: Record<string, unknown> = {};

  constructor(init?: {
    label?: string; body?: string;
    width?: number; height?: number; collapsed?: boolean; sideVars?: string[]; pageName?: string; refViews?: Record<string, "cards">;
  }) {
    super(init?.label ?? "Report");
    this.body = init?.body ?? "";
    this.width = init?.width ?? 200;
    this.height = init?.height ?? 96;
    this.collapsed = init?.collapsed ?? false;
    this.sideVars = Array.isArray(init?.sideVars) ? init.sideVars.filter((v) => typeof v === "string") : [];
    this.pageName = init?.pageName ?? "";
    this.refViews = { ...init?.refViews };
    this.addInput("template", documentIn("Template"));
    this.addInput("records", cubeIn("Records"));
    this.addOutput("document", documentOut("Document"));
    this.syncRefs();
  }

  refKeys(): string[] { return this._refKeys; }
  refValue(key: string): unknown {
    if (key === "template") return this._templateDoc ?? undefined;
    if (key === "records") return this._recordsFrame ?? (isFrameRef(this._recordsValue) ? undefined : this._recordsValue ?? undefined);
    return this._refValues.get(key);
  }
  get templateDoc(): DocumentValue | null { return this._templateDoc; }
  get recordsValue(): unknown { return this._recordsValue; }
  get records(): Record<string, unknown>[] | null { return this._records; }
  get pages(): DocumentPage[] | null { return this._pages; }

  activeSource(): string {
    return this._templateDoc ? (this._templateDoc.source ?? this._templateDoc.body) : this.body;
  }

  syncRefs(): { removedInputs: string[] } {
    const wanted = this._templateDoc ? [...this.sideVars] : this.hostVariables(this.body);
    if (!this._computed) for (const v of this.sideVars) if (!wanted.includes(v)) wanted.push(v);
    const removedInputs: string[] = [];
    for (const key of Object.keys(this.inputs)) {
      if (FIXED.has(key)) continue;
      if (!wanted.includes(key)) {
        this.removeInput(key);
        removedInputs.push(key);
      }
    }
    for (const key of wanted) {
      if (!this.inputs[key]) this.addInput(key, trueAnyIn(key));
    }
    this._refKeys = wanted;
    this.keepRefViews(wanted);
    return { removedInputs };
  }

  /** Shows the embed of `key` as cards, or back as a grid. */
  setRefView(key: string, cards: boolean): void {
    const { [key]: _gone, ...rest } = this.refViews;
    this.refViews = cards ? { ...rest, [key]: "cards" } : rest;
  }

  /** A view outlives only the inputs still on the card. */
  private keepRefViews(keys: readonly string[]): void {
    if (Object.keys(this.refViews).every((k) => FIXED.has(k) || keys.includes(k))) return;
    this.refViews = Object.fromEntries(Object.entries(this.refViews).filter(([k]) => FIXED.has(k) || keys.includes(k)));
  }

  private hostVariables(source: string): string[] {
    return extractKnapVariables(source).filter((k) => !FIXED.has(k) && !(this._recordsWired && BATCH_LOCALS.has(k)));
  }

  private reconcileInputs(desired: string[]): void {
    const added = desired.filter((k) => !this.inputs[k]);
    const removed = Object.keys(this.inputs).filter((k) => !FIXED.has(k) && !desired.includes(k));
    this._refKeys = desired;
    this.keepRefViews(desired);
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

  templateSource(body: string = this.activeSource()): string {
    const wired = [...this._refKeys];
    if (this._templateDoc) wired.push("template");
    if (this._recordsValue != null) wired.push("records");
    return embedBareVariables(body, wired);
  }

  private async templateVariables(refs: Record<string, unknown>, present: ReadonlySet<string>): Promise<Record<string, unknown>> {
    const vars: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(refs)) {
      if (!present.has(k)) continue;
      vars[k] = toTemplateValue(isFrameRef(v) ? await readFrame(v) : v);
    }
    return vars;
  }

  async renderedBody(): Promise<string> {
    const src = this.templateSource();
    if (this._records) {
      const r = await renderKnapPages(src, this.templateVars, this._records, this.pageName);
      return r.pages.map((p) => p.body).join(PAGE_SEPARATOR);
    }
    return (await renderKnap(src, this.templateVars)).output;
  }

  data(inputs?: Record<string, unknown[]>): { document: DocumentValue | SolError } | Promise<{ document: DocumentValue | SolError }> {
    this._computed = true;
    const tpl = inputs?.template?.[0];
    // A broken template or records passes its error on, and the template's inputs stay wired until it is fixed.
    const recErr = inputs?.records?.[0];
    const upstreamErr: SolError | null = isSolError(tpl) ? tpl : isSolError(recErr) ? recErr : null;
    if (upstreamErr) { this._pages = null; return { document: upstreamErr }; }
    this._templateDoc = isDocumentValue(tpl) ? tpl : null;
    this._recordsValue = inputs?.records?.[0] ?? null;
    if (!isFrameRef(this._recordsValue)) this._recordsFrame = undefined;
    this._recordsWired = inputs?.records !== undefined;
    const source = this.activeSource();

    const desired = this.hostVariables(source);
    if (!sameList(desired, this._refKeys)) this.reconcileInputs(desired);
    this.sideVars = this._templateDoc ? [...desired] : [];

    const tplNote = this._templateDoc ? new NoteNode({ body: source }) : null;
    const defaults = tplNote?.fieldValues() ?? {};
    this._refValues = new Map(desired.map((k) => [k, inputs?.[k] !== undefined ? (inputs[k][0] ?? null) : (defaults[k] ?? null)]));
    const refs: Record<string, unknown> = Object.fromEntries(this._refValues);
    const present = new Set(desired.filter((k) => inputs?.[k] !== undefined || k in defaults));
    if (this._templateDoc) { refs.template = this._templateDoc; present.add("template"); }
    if (this._recordsValue != null) { refs.records = this._recordsValue; present.add("records"); }

    const src = this.templateSource(source);
    const recordsIn = this._recordsValue;
    if (recordsIn == null && !hasKnapSyntax(src)) {
      this._records = null; this._pages = null;
      return { document: makeDocument(src, refs, undefined, this.id) };
    }
    return (async () => {
      if (tplNote && hasKnapSyntax(source)) {
        await tplNote.data();
        const fresh = tplNote.fieldValues();
        for (const k of desired) if (inputs?.[k] === undefined && k in fresh) { refs[k] = fresh[k]; this._refValues.set(k, fresh[k] as never); }
      }
      this.templateVars = await this.templateVariables(refs, present);
      if (this._templateDoc) this.templateVars.template = source;
      if (recordsIn != null) {
        const raw = isFrameRef(recordsIn) ? await readFrame(recordsIn) : recordsIn;
        this._recordsFrame = raw;
        const rows = toTemplateValue(raw);
        this._records = Array.isArray(rows) ? rows.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null && !Array.isArray(r)) : [];
        this.templateVars.records = this._records;
        const r = await renderKnapPages(src, this.templateVars, this._records, this.pageName);
        if (r.errors.length) { this._pages = null; return { document: solError("#SYNTAX!", knapErrorText(r.errors)) }; }
        this._pages = r.pages;
        return { document: makeDocument(r.pages.map((p) => p.body).join(PAGE_SEPARATOR), refs, undefined, this.id, { pages: r.pages, total: r.total }) };
      }
      this._records = null; this._pages = null;
      const r = await renderKnap(src, this.templateVars);
      if (r.errors.length) return { document: solError("#SYNTAX!", knapErrorText(r.errors)) };
      return { document: makeDocument(r.output, refs, undefined, this.id) };
    })();
  }
}
