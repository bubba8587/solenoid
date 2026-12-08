// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
// What the app sends a page window: everything it draws, as text. The window holds no graph, so each value travels
// with the format it shows in, a table's column formats baked into its columns, and the app's theme as its variables.
import type { HtmlPageNode } from "./nodes/htmlPage";
import type { RunnableScript } from "./nodes/htmlPage";
import type { FormatAnnotation } from "./formatAnnotationStore";
import { isFrameValue } from "./frame";
import { isFrameRef, readFrame } from "./frameBackend";
import { frameFormatStore } from "./frameFormatStore";
import { toTemplateValue } from "./templateValue";

export interface PagePayload {
  title: string;
  /** The page's scoped CSS and its body, slots in place; sanitized unless the page's scripts run. */
  css: string;
  body: string;
  scripts: RunnableScript[];
  slots: Record<string, { value: unknown; ann?: FormatAnnotation }>;
  /** Each value as a script reads it (`solenoid.values`): a table as rows, a date as its ISO text. */
  values: Record<string, unknown>;
  theme: { mode: string; vars: Record<string, string | null> };
  error?: { code: string; message: string };
  /** The page's file, for the links a window hands back. */
  fileName: string;
  /** The place on the page a link opened it at, sent once. */
  anchor?: string;
}

/** A value whole: a lazy table read in full, its formats from the card that shows it. */
async function materialize(v: unknown, sourceId: string | undefined): Promise<unknown> {
  let out = v;
  if (isFrameRef(out)) out = await readFrame(out);
  else if (isFrameValue(out) && out.__ref) out = await readFrame(out.__ref);
  if (!isFrameValue(out)) return out;
  const { __ref: _r, ...whole } = out;
  return {
    ...whole,
    columns: out.columns.map((c) => ({ ...c, format: (sourceId ? frameFormatStore.get(sourceId, c.name) : undefined) ?? c.format })),
  };
}

export async function buildPagePayload(node: HtmlPageNode, opts: {
  body: string;
  scripts: RunnableScript[];
  annotation: (key: string) => FormatAnnotation | undefined;
  sourceOf: (key: string) => string | undefined;
  theme: PagePayload["theme"];
}): Promise<PagePayload> {
  const slots: PagePayload["slots"] = {};
  const values: PagePayload["values"] = {};
  for (const key of node.refKeys()) {
    const raw = node.refValue(key);
    if (raw === undefined) continue;
    const value = await materialize(raw, opts.sourceOf(key));
    slots[key] = { value, ann: opts.annotation(key) };
    values[key] = toTemplateValue(value);
  }
  return {
    title: node.label?.trim() || "HTML Page",
    css: node.render?.css ?? "",
    body: opts.body,
    scripts: opts.scripts,
    slots,
    values,
    theme: opts.theme,
    error: node.error ? { code: node.error.code, message: node.error.message } : undefined,
    fileName: node.fileName.trim(),
  };
}

/** JSON that keeps the numbers JSON has no word for. */
export function encodePayload(p: PagePayload): string {
  return JSON.stringify(p, (_k, v: unknown) =>
    typeof v === "number" && !Number.isFinite(v) ? { __num: Number.isNaN(v) ? "NaN" : v > 0 ? "Infinity" : "-Infinity" } : v);
}

export function decodePayload(text: string): PagePayload {
  return JSON.parse(text, (_k, v: unknown) => {
    if (typeof v === "object" && v !== null && "__num" in v && Object.keys(v).length === 1) return Number((v as { __num: string }).__num);
    return v;
  }) as PagePayload;
}
