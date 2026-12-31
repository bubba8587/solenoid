// [[C100]] chartIsAValue
import { useSyncExternalStore, type ReactNode } from "react";
import { collapseStore } from "../collapseStore";
import type { ChartBuilderNode as ChartBuilderNodeType } from "../nodeClasses";
import { CHART_BUILDER_TARGETS, CHART_TARGET_LIST, chartBuilderKeys, type ChartBuilderKey, type ChartTargetId } from "../nodes/chartOptions";
import { COLORMAP_LIST } from "../colormaps";
import { NodeShell, ArgSelect, useNodeField, type NodeProps, type Emit } from "./nodeKit";
import { InlineInputs, useConnectedInputs } from "./inlineInput";
import { MeasuredSocketRow } from "./NodeSocket";
import { processGraph } from "../process";
import { dropInputCables } from "./cablePrune";
import { stopDragStart } from "../coarse";
import { CardSection, useRowsInUse } from "./CardSection";
import { CB_PICK_FIELDS } from "../nodes/visual";
import "./ChartBuilderNode.css";

const isOnValue = (s: string | undefined) => {
  const v = (s ?? "").trim().toLowerCase();
  return v === "on" || v === "true" || v === "1" || v === "yes";
};

/** The checkboxes in a run of rows, on a two-column grid: a pick, so no socket ([[C26]] opArgDistinct). */
function TogglePicks({ node, toggles }: {
  node: ChartBuilderNodeType;
  toggles: readonly { key: string; label: string; on: boolean }[];
}) {
  // Left at the figure's own default, the field stays empty, so the options string names only what was changed.
  const isOn = (key: string, dflt: boolean) => { const v = node.stringLiterals[key] ?? ""; return v.trim() === "" ? dflt : isOnValue(v); };
  const set = (key: string, checked: boolean, dflt: boolean) => {
    node.stringLiterals[key] = checked === dflt ? "" : checked ? "on" : "off";
    void processGraph(node.id);
  };
  return (
    <div className="chart-builder__toggles">
      {toggles.map(({ key, label, on }) => (
        <label key={key} className="chart-builder__toggle" onPointerDown={stopDragStart} onMouseDown={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={isOn(key, on)} onChange={(e) => set(key, e.target.checked, on)} />
          {label}
        </label>
      ))}
    </div>
  );
}

type SelectOption = { value: string; label: string; group?: string };

/** A dropdown pick in its own row, with no socket; its value saves on the card. */
function SelectPickRow({ node, socketKey, label, options, clearValue }: {
  node: ChartBuilderNodeType;
  socketKey: string;
  label: string;
  options: readonly SelectOption[];
  clearValue?: string;
}) {
  const value = node.stringLiterals[socketKey] || clearValue || options[0].value;
  const set = (v: string) => {
    node.stringLiterals[socketKey] = v === clearValue ? "" : v;
    void processGraph(node.id);
  };
  return (
    <div className="solenoid-node__io-row chart-builder__pick">
      <span className="solenoid-node__io-label">{label}</span>
      <ArgSelect value={value} onChange={set} options={options} />
    </div>
  );
}

const targetOpts = (current: string) => CHART_TARGET_LIST
  .filter((t) => !t.hidden || t.id === current)
  .map((t) => ({ value: t.id, label: t.label, group: t.group }));

const STR_KEYS = ["title", "xlabel", "ylabel", "color", "x", "y", "lat", "lon", "secondary_y", "s", "c", "symbol", "annotate", "hover", "region", "ring", "to_lat", "to_lon", "by", "fmt", "sync_id", "window", "columns", "show", "lanes", "facet"] as const satisfies readonly ChartBuilderKey[];

const CMAP_OPTS: readonly SelectOption[] = [
  { value: "", label: "—", group: "Palette" },
  { value: "palette", label: "Theme palette", group: "Palette" },
  ...COLORMAP_LIST.map((m) => ({ value: m.name, label: m.name, group: m.family })),
  ...COLORMAP_LIST.map((m) => ({ value: `${m.name}_r`, label: `${m.name}_r`, group: "Reversed" })),
];
// Every on/off setting is a checkbox; `on` is what the figure does with the setting left out, so a fresh card shows it.
const TOGGLE_KEYS = [
  { key: "grid", label: "Grid", on: true }, { key: "brush", label: "Range slider", on: false },
  { key: "connect_nulls", label: "Connect gaps", on: false }, { key: "reversed", label: "Reverse axis", on: false },
  { key: "clamp", label: "Clamp tiles", on: false },
  { key: "cbar", label: "Colorbar", on: true },
  { key: "critical", label: "Critical path", on: true }, { key: "baseline", label: "Baseline", on: true },
  { key: "arrows", label: "Arrows", on: true }, { key: "today", label: "Today line", on: true },
  { key: "status", label: "Status line", on: true }, { key: "weekends", label: "Weekend shading", on: true },
  { key: "labels", label: "Bar labels", on: true }, { key: "histogram", label: "Resource band", on: false },
  { key: "minutes", label: "Exact times", on: false }, { key: "group_by", label: "Project groups", on: true },
  { key: "cluster", label: "Group crowded pins", on: false }, { key: "geodesic", label: "Great-circle lines", on: false },
  { key: "statelabels", label: "State names", on: false }, { key: "regionlabels", label: "Region names", on: false },
  { key: "autofit", label: "Open fitted to pins", on: true },
] as const satisfies readonly { key: ChartBuilderKey; label: string; on: boolean }[];
interface SelectRow { key: ChartBuilderKey; label: string; options: readonly SelectOption[]; clearValue: string }
const SELECT_KEYS = [
  { key: "cmap", label: "Colormap", clearValue: "", options: CMAP_OPTS },
  {
    key: "annot", label: "Cell values", clearValue: "",
    options: [{ value: "", label: "When they fit" }, { value: "on", label: "Always" }, { value: "off", label: "Hidden" }],
  },
  { key: "origin", label: "First row", clearValue: "upper", options: [{ value: "upper", label: "Top" }, { value: "lower", label: "Bottom" }] },
  {
    key: "pielabels", label: "Pie labels", clearValue: "outside",
    options: [
      { value: "outside", label: "Outside" },
      { value: "inside", label: "On slice" },
      { value: "off", label: "Off" },
    ],
  },
  {
    key: "marker", label: "Markers", clearValue: "",
    options: [
      { value: "", label: "Default" },
      { value: "off", label: "None" },
      { value: "circle", label: "Circle" },
      { value: "square", label: "Square" },
      { value: "diamond", label: "Diamond" },
      { value: "triangle", label: "Triangle" },
      { value: "cross", label: "Plus" },
      { value: "star", label: "Star" },
      { value: "wye", label: "Wye" },
    ],
  },
  {
    key: "linestyle", label: "Line style", clearValue: "",
    options: [
      { value: "", label: "Default" },
      { value: "none", label: "None" },
      { value: "solid", label: "Solid" },
      { value: "dashed", label: "Dashed" },
      { value: "dotted", label: "Dotted" },
      { value: "dashdot", label: "Dash-dot" },
    ],
  },
  {
    key: "aspect", label: "Aspect", clearValue: "auto",
    options: [
      { value: "auto", label: "Fill the plot" },
      { value: "equal", label: "Equal x and y" },
    ],
  },
  {
    key: "yscale", label: "Y scale", clearValue: "linear",
    options: [
      { value: "linear", label: "Linear" },
      { value: "log", label: "Log" },
    ],
  },
  {
    key: "radarscale", label: "Radar scale", clearValue: "axis",
    options: [
      { value: "axis", label: "Per axis" },
      { value: "shared", label: "Shared" },
    ],
  },
  {
    key: "plotby", label: "Series in", clearValue: "columns",
    options: [
      { value: "columns", label: "Columns" },
      { value: "rows", label: "Rows" },
    ],
  },
  {
    key: "stacked", label: "Stacking", clearValue: "off",
    options: [
      { value: "off", label: "Side by side" },
      { value: "stacked", label: "Stacked" },
      { value: "percent", label: "100% stacked" },
    ],
  },
  {
    key: "zoom", label: "Zoom", clearValue: "fit",
    options: [
      { value: "fit", label: "Fit the width" },
      { value: "day", label: "Days" },
      { value: "week", label: "Weeks" },
      { value: "month", label: "Months" },
      { value: "quarter", label: "Quarters" },
      { value: "year", label: "Years" },
    ],
  },
  {
    key: "tiers", label: "Header rows", clearValue: "2",
    options: [{ value: "2", label: "Two" }, { value: "1", label: "One" }],
  },
  {
    key: "layout", label: "Layout", clearValue: "gantt",
    options: [{ value: "gantt", label: "Timeline" }, { value: "calendar", label: "Month calendar" }],
  },
  {
    key: "fit", label: "Fit", clearValue: "off",
    options: [{ value: "off", label: "Zoom preset" }, { value: "page", label: "Whole plan" }],
  },
  {
    key: "collapse", label: "Outline", clearValue: "open",
    options: [
      { value: "open", label: "All levels" },
      { value: "0", label: "Top level" },
      { value: "1", label: "Two levels" },
      { value: "2", label: "Three levels" },
    ],
  },
  {
    key: "week", label: "Week numbers", clearValue: "iso",
    options: [{ value: "iso", label: "ISO, Monday first" }, { value: "us", label: "US, Sunday first" }],
  },
  {
    key: "fiscal_start", label: "Fiscal year starts", clearValue: "1",
    options: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
      .map((m, i) => ({ value: String(i + 1), label: m })),
  },
  {
    key: "period", label: "Group by", clearValue: "day",
    options: [
      { value: "day", label: "Day" },
      { value: "week", label: "ISO week" },
      { value: "month", label: "Month" },
      { value: "year", label: "Year" },
    ],
  },
  {
    key: "cardsize", label: "Tile size", clearValue: "m",
    options: [{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }],
  },
  {
    key: "cardstyle", label: "Card style", clearValue: "boxed",
    options: [{ value: "boxed", label: "Boxed" }, { value: "plain", label: "Plain" }, { value: "line", label: "One line" }],
  },
  {
    key: "curve", label: "Curve", clearValue: "linear",
    options: [
      { value: "linear", label: "Straight" },
      { value: "monotone", label: "Smooth (monotone)" },
      { value: "natural", label: "Natural spline" },
      { value: "basis", label: "Basis spline" },
      { value: "step", label: "Step" },
      { value: "stepBefore", label: "Step before" },
      { value: "stepAfter", label: "Step after" },
    ],
  },
  {
    key: "xscale", label: "X scale", clearValue: "linear",
    options: [
      { value: "linear", label: "Linear" },
      { value: "log", label: "Log" },
    ],
  },
  {
    key: "legend_pos", label: "Legend", clearValue: "bottom",
    options: [
      { value: "bottom", label: "Bottom" },
      { value: "top", label: "Top" },
      { value: "left", label: "Left" },
      { value: "right", label: "Right" },
    ],
  },
] as const satisfies readonly SelectRow[];
// A select's default is the figure's own: a Heatmap draws square cells, a 2-D histogram fills the plot with y growing upward.
const TARGET_DEFAULTS: Partial<Record<ChartTargetId, Partial<Record<ChartBuilderKey, string>>>> = {
  heatmap: { aspect: "equal" },
  radar: { plotby: "rows" },
  histogram2d: { origin: "lower" },
};
const NUM_KEYS = [
  "xmin", "xmax", "ymin", "ymax", "center", "vmin", "vmax", "linewidth", "markersize", "alpha", "fontsize",
  "maxgap", "wrap", "bar_radius", "inner_radius", "start_angle", "end_angle", "pad_angle", "tick_angle", "size_min", "size_max",
] as const satisfies readonly ChartBuilderKey[];

/** The options a chart accepts that no list above draws a row for. Any at all is a compile error, since the card would
 *  leave them out without a word. */
type Undrawn = Exclude<ChartBuilderKey, (typeof STR_KEYS | typeof NUM_KEYS)[number] | (typeof TOGGLE_KEYS | typeof SELECT_KEYS)[number]["key"]>;
const everyOptionDrawn: [Undrawn] extends [never] ? true : Undrawn = true;
void everyOptionDrawn;

// A target offering more rows than this folds its secondary ones into sections; a shorter card stays uncaptioned.
const SECTIONED_ABOVE = 10;
// Keys in no section (the title, axis labels, font size, a few one-figure settings) stay at the top.
const SECTIONS: readonly { label: string; keys: readonly ChartBuilderKey[] }[] = [
  { label: "Columns", keys: ["x", "y", "lat", "lon", "s", "c", "symbol", "annotate", "hover", "by"] },
  { label: "Style", keys: ["stacked", "color", "curve", "connect_nulls", "bar_radius", "inner_radius", "start_angle", "end_angle", "pad_angle", "linestyle", "linewidth", "marker", "markersize", "size_min", "size_max", "cluster", "alpha", "maxgap", "legend_pos", "sync_id"] },
  { label: "Layers", keys: ["statelabels", "region", "regionlabels", "ring", "to_lat", "to_lon", "geodesic", "autofit"] },
  { label: "Axes", keys: ["grid", "brush", "aspect", "xscale", "yscale", "reversed", "tick_angle", "xmin", "xmax", "ymin", "ymax", "secondary_y", "radarscale", "origin"] },
  { label: "Color scale", keys: ["cmap", "center", "vmin", "vmax", "cbar"] },
  { label: "Values", keys: ["annot", "fmt"] },
  { label: "Facet", keys: ["facet", "wrap"] },
  { label: "Timeline", keys: ["zoom", "tiers", "fit", "window", "columns", "collapse", "group_by"] },
  { label: "Shown", keys: ["critical", "baseline", "arrows", "today", "status", "weekends", "labels", "histogram", "minutes"] },
  { label: "Calendar", keys: ["week", "fiscal_start"] },
];
// Inside its section a row drops the words the caption already says; the socket keeps its full name for the collapsed card and cables.
const SECTION_LABELS: Partial<Record<ChartBuilderKey, string>> = {
  x: "X", y: "Y", s: "Size", c: "Color", annotate: "Labels", fmt: "Format",
  lat: "Latitude", lon: "Longitude", symbol: "Shape", hover: "Hover card",
  region: "Regions by", ring: "Rings (mi)", to_lat: "Line to lat", to_lon: "Line to lon",
  linestyle: "Line", facet: "By column",
  vmin: "Min", vmax: "Max", center: "Center",
};
const SECTIONED = new Set<ChartBuilderKey>(SECTIONS.flatMap((sec) => sec.keys));
// How a chart splits, and into how many a row, stay together at the end.
const SPLIT_KEYS: readonly ChartBuilderKey[] = ["show", "lanes", "facet", "wrap"];
const KIND_ORDER: readonly ChartBuilderKey[] = [
  ...[...STR_KEYS, ...TOGGLE_KEYS.map(({ key }) => key), ...SELECT_KEYS.map(({ key }) => key), ...NUM_KEYS].filter((k) => !SPLIT_KEYS.includes(k)), ...SPLIT_KEYS,
];
const TOGGLE_BY_KEY = new Map<ChartBuilderKey, (typeof TOGGLE_KEYS)[number]>(TOGGLE_KEYS.map((t) => [t.key, t]));
const SELECT_BY_KEY = new Map<ChartBuilderKey, SelectRow>(SELECT_KEYS.map((t) => [t.key, t]));
// A bar's `annot` labels its bars, off unless asked (a Heatmap's writes its cells when they fit).
const BAR_ANNOT = {
  key: "annot" as ChartBuilderKey, label: "Value labels", clearValue: "",
  options: [{ value: "", label: "Hidden" }, { value: "on", label: "Shown" }],
};
const selectFor = (key: ChartBuilderKey, target: string) =>
  key === "annot" && (target === "bar" || target === "column") ? BAR_ANNOT : SELECT_BY_KEY.get(key);

/** The rows for `keys` in order: runs of text and number keys share one InlineInputs, toggles and selects draw their own rows. */
function BuilderRows({ node, emit, keys, clearFor, short }: {
  node: ChartBuilderNodeType; emit: Emit; keys: readonly ChartBuilderKey[];
  clearFor: (key: ChartBuilderKey, clear: string) => string;
  short?: boolean;
}) {
  // A Record's Board has lanes where a split chart has panels.
  const labelOf = (key: string, full: string) => (key === "wrap" && node.target === "record" ? "Lanes per row" : short && SECTION_LABELS[key as ChartBuilderKey]) || full;
  const out: ReactNode[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length) out.push(<InlineInputs key={`in-${run[0]}`} node={node} emit={emit} keys={run}
      labelFor={(k) => labelOf(k, node.inputs[k]?.label ?? k)} />);
    run = [];
  };
  let toggles: { key: string; label: string; on: boolean }[] = [];
  const flushToggles = () => {
    if (toggles.length) out.push(<TogglePicks key={`tg-${toggles[0].key}`} node={node} toggles={toggles} />);
    toggles = [];
  };
  for (const key of keys) {
    const toggle = TOGGLE_BY_KEY.get(key);
    const select = selectFor(key, node.target);
    if (toggle) { flush(); toggles.push({ key, label: labelOf(key, toggle.label), on: toggle.on }); continue; }
    flushToggles();
    if (select) {
      flush();
      out.push(<SelectPickRow key={key} node={node} socketKey={key} label={labelOf(key, select.label)} options={select.options} clearValue={clearFor(key, select.clearValue)} />);
    } else run.push(key);
  }
  flush();
  flushToggles();
  return <>{out}</>;
}

function BuilderSection({ node, emit, label, keys, clearFor }: {
  node: ChartBuilderNodeType; emit: Emit; label: string; keys: readonly ChartBuilderKey[];
  clearFor: (key: ChartBuilderKey, clear: string) => string;
}) {
  const inUse = useRowsInUse(node, keys);
  return (
    <CardSection label={label} collapsible defaultOpen={inUse} sockets={{ node, emit, keys: keys.filter((k) => !CB_PICK_FIELDS.has(k)) }}>
      <BuilderRows node={node} emit={emit} keys={keys} clearFor={clearFor} short />
    </CardSection>
  );
}

export function ChartBuilderComponent({ data, emit }: NodeProps<ChartBuilderNodeType>) {
  const out = data.outputs.result;
  const [target, setTarget] = useNodeField(data, "target");
  async function pickTarget(next: ChartTargetId) {
    if (next === data.target) return;
    const keep = new Set<string>(chartBuilderKeys(next, data.stringLiterals["layout"]));
    await dropInputCables(data.id, (k) => k !== "result" && !keep.has(k));
    data.setTarget(next);
    setTarget(next);
  }
  const connected = useConnectedInputs(data.id);
  const collapsed = useSyncExternalStore(collapseStore.subscribe, () => collapseStore.get(data.id));
  const spec = CHART_BUILDER_TARGETS[target];
  const accepted = new Set<string>(chartBuilderKeys(target, data.stringLiterals["layout"]));
  const live = (k: ChartBuilderKey) =>
    connected.has(k) || (data.stringLiterals[k] ?? "") !== "" || data.literals[k] !== undefined;
  const acc = (keys: readonly ChartBuilderKey[]) => keys.filter((k) => accepted.has(k));
  const inert = (keys: readonly ChartBuilderKey[]) => keys.filter((k) => !accepted.has(k) && live(k));
  const inertStr = inert(STR_KEYS);
  const inertToggles = TOGGLE_KEYS.filter(({ key }) => !accepted.has(key) && live(key));
  const inertSelects = SELECT_KEYS.filter(({ key }) => !accepted.has(key) && live(key));
  const inertNum = inert(NUM_KEYS);
  const anyInert = inertStr.length > 0 || inertToggles.length > 0 || inertSelects.length > 0 || inertNum.length > 0;
  const clearFor = (key: ChartBuilderKey, clear: string) => TARGET_DEFAULTS[target]?.[key] ?? clear;
  const sectioned = accepted.size > SECTIONED_ABOVE;
  const inertLabel = target === "gantt" && (data.stringLiterals["layout"] ?? "").trim().toLowerCase() === "calendar"
    ? "the Gantt calendar" : spec.label;
  return (
    <NodeShell node={data} emit={emit} hideOutputSockets>
      <div style={{ padding: "2px 0 4px" }}>
        <ArgSelect value={target} onChange={(t) => void pickTarget(t)} options={targetOpts(target)} />
      </div>
      {collapsed ? (
        // Collapsed, one InlineInputs carries every socket the card shows; the picks have none.
        <InlineInputs node={data} emit={emit} keys={[...acc(STR_KEYS), ...acc(NUM_KEYS), ...inertStr, ...inertNum] as string[]} />
      ) : <>
      <BuilderRows node={data} emit={emit} keys={sectioned ? KIND_ORDER.filter((k) => accepted.has(k) && !SECTIONED.has(k)) : acc(KIND_ORDER)} clearFor={clearFor} />
      {sectioned && SECTIONS.map(({ label, keys }) => {
        const shown = acc(keys);
        return shown.length > 0 && <BuilderSection key={label} node={data} emit={emit} label={label} keys={shown} clearFor={clearFor} />;
      })}
      {anyInert && (
        <CardSection label={`Not used by ${inertLabel}`}>
          <div style={{ opacity: 0.45 }}>
            <InlineInputs node={data} emit={emit} keys={inertStr as string[]} />
            {inertToggles.length > 0 && <TogglePicks node={data} toggles={inertToggles} />}
            {inertSelects.map(({ key, label, options, clearValue }) => (
              <SelectPickRow key={key} node={data} socketKey={key} label={label} options={options} clearValue={clearFor(key, clearValue)} />
            ))}
            <InlineInputs node={data} emit={emit} keys={inertNum as string[]} />
          </div>
        </CardSection>
      )}
      </>}
      <div className="solenoid-node__section-divider" />
      {out && (
        <MeasuredSocketRow side="output" socketKey="result" nodeId={data.id} emit={emit} payload={out.socket}>
          <code
            title={data.cachedString || "No options set"}
            style={{
              flex: "1 1 auto",
              minWidth: 0,
              fontSize: 10,
              color: data.cachedString ? "var(--text-dim)" : "var(--text-muted)",
              fontFamily: "var(--font-mono)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {data.cachedString || "No options set"}
          </code>
        </MeasuredSocketRow>
      )}
    </NodeShell>
  );
}
