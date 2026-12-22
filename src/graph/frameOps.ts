// [[C130]] rustCore, [[D99]] rustIsSpec
// The frame verbs' vocabulary: the ops a card asks the engine for and their settings. The verbs themselves run on the
// core (`crates/solenoid-core`).
import type { FrameCell } from "./frame";
import type { ComparisonOp } from "./nodes/logic";
import type { FormatAnnotation } from "./formatAnnotationStore";

export type AggOp =
  | "sum" | "avg" | "min" | "max" | "count"
  | "product" | "median" | "mode" | "stdev" | "stdevp" | "var" | "varp"
  | "textjoin" | "each" | "percentof";

export type FilterOp =
  | ComparisonOp | "contains" | "startsWith" | "endsWith" | "isblank" | "notblank" | "iserror" | "noterror"
  | "listContains" | "listContainsAny" | "listContainsAll" | "listEmpty";

export const VALUELESS_FILTER_OPS: ReadonlySet<FilterOp> = new Set<FilterOp>(["isblank", "notblank", "iserror", "noterror", "listEmpty"]);

export interface FilterCond { column: string; op: FilterOp; value: FrameCell; matchCase?: boolean }
export interface FilterCondConfig { op: FilterOp; matchCase?: boolean }
export type FilterCombine = "and" | "or";

export interface AggSpec { column: string; op: AggOp; as: string }

export interface PivotSpec {
  rowFields: readonly string[];
  colFields: readonly string[];
  values: readonly string[];
  funcs: readonly AggOp[];
  rowTotalDepth?: number;
  colTotalDepth?: number;
  rowSort?: number;
  colSort?: number;
  relativeTo?: number;
  filter?: ReadonlyArray<boolean | null>;
  /** Columns the Pivot view lists under each row group ([[table-popup#The Pivot view]]); the output never changes with them. */
  details?: readonly string[];
}

export type WindowFn =
  | "row_number" | "rank" | "dense_rank" | "percent_rank" | "ntile"
  | "cumsum" | "cumavg" | "cummin" | "cummax" | "cumcount"
  | "lag" | "lead" | "diff" | "pct_change"
  | "rolling_sum" | "rolling_avg" | "rolling_min" | "rolling_max"
  | "group_sum" | "group_avg" | "group_min" | "group_max" | "group_count" | "share" | "first" | "last";

export interface WindowSpec {
  partitionBy: string[];
  orderBy?: string;
  orderDir?: "asc" | "desc";
  fn: WindowFn;
  column?: string;
  as: string;
  n?: number;
}

export const WINDOW_FN_NEEDS_COLUMN: ReadonlySet<WindowFn> = new Set([
  "cumsum", "cumavg", "cummin", "cummax", "lag", "lead", "diff", "pct_change",
  "rolling_sum", "rolling_avg", "rolling_min", "rolling_max",
  "group_sum", "group_avg", "group_min", "group_max", "group_count", "share", "first", "last",
]);
export const WINDOW_FN_NEEDS_N: ReadonlySet<WindowFn> = new Set(["lag", "lead", "rolling_sum", "rolling_avg", "rolling_min", "rolling_max", "ntile"]);

export type FrameOp =
  | { kind: "select"; columns: string[] }
  | { kind: "drop"; columns: string[] }
  | { kind: "rename"; map: Record<string, string> }
  | { kind: "sort"; by: string; dir: "asc" | "desc" }
  | { kind: "distinct"; columns?: string[] }
  | { kind: "head"; n: number }
  | { kind: "filter"; column: string; op: FilterOp; value: FrameCell; matchCase?: boolean }
  | { kind: "filterMulti"; combine: FilterCombine; conditions: FilterCond[]; complement?: boolean }
  | { kind: "groupBy"; keys: string[]; aggs: AggSpec[] }
  | { kind: "unpivot"; idColumns: string[]; valueColumns: string[]; variableName?: string; valueName?: string }
  | ({ kind: "pivot" } & PivotSpec)
  | ({ kind: "window" } & WindowSpec)
  | { kind: "fillBlanks"; columns: string[]; dir: "down" | "up" }
  | { kind: "replaceValues"; column: string; find: string; replaceWith: string; mode: "cell" | "substring"; matchCase?: boolean }
  | { kind: "sliceRows"; mode: "first" | "last" | "skip" | "range"; n: number; to?: number }
  | { kind: "dropBlankRows"; mode: "all" | "any" }
  | { kind: "addIndex"; name: string; start: number }
  | { kind: "splitColumn"; column: string; delimiter: string; into?: string[] }
  | { kind: "mergeColumns"; columns: string[]; separator: string; name: string }
  | { kind: "formats"; formats: Record<string, FormatAnnotation> };

export const FRAME_OP_KINDS = [
  "select", "drop", "rename", "sort", "distinct", "head",
  "filter", "filterMulti", "groupBy", "unpivot", "pivot", "window", "fillBlanks", "replaceValues", "sliceRows",
  "dropBlankRows", "addIndex", "splitColumn", "mergeColumns", "formats",
] as const satisfies readonly FrameOp["kind"][];
type _MissingFrameOpKind = Exclude<FrameOp["kind"], (typeof FRAME_OP_KINDS)[number]>;
const _frameOpKindsExhaustive: _MissingFrameOpKind[] = [] satisfies never[];
void _frameOpKindsExhaustive;

export type JoinHow = "inner" | "left" | "right" | "outer" | "semi" | "anti" | "asof" | "cross";
export type AsofDirection = "backward" | "forward" | "nearest";
export interface JoinOpts {
  /** Each left key column matches the right one in its place; both empty match whole rows. */
  leftKeys: readonly string[]; rightKeys: readonly string[]; how: JoinHow;
  asofDirection?: AsofDirection;
  asofTolerance?: number;
}

/** XLOOKUP's modes are Filter's ops ([[B11]] maximalMerge): =, ≤ and ≥ as Excel's exact and closest match, < and > the
 *  closest strictly past, the rest the first row Filter's test passes. */
export type LookupMatchMode = Exclude<FilterOp, "iserror" | "noterror" | "listContains" | "listContainsAny" | "listContainsAll" | "listEmpty">;
export type LookupSearchMode = "first" | "last";
export type DecisionNormalize = "none" | "max" | "range" | "rank";
export type CorrMethod = "pearson" | "spearman" | "kendall" | "covariance";
