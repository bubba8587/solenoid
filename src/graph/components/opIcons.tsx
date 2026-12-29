// [[components#The design system]]. The icon each operation collapses to (`IconFace.tsx`). Drawn where a sign or picture is
// what people already read; an op with none is its function's name in type.
import type { ReactNode } from "react";
import { Svg, EqualIcon, EqualNotIcon } from "./Icons";
import { ARITHMETIC_OP_META, COMPARISON_OP_META, MATH_FN_OP_META, REDUCE_OP_META, type ArithmeticOp, type ComparisonOp, type MathFnOp, type ReduceOp } from "../nodeClasses";
import type { FrameSortDir } from "../nodeClasses";
import type { ColumnsOp, TableTransposeOp } from "../nodeClasses";
import type { JoinHow } from "../frameOps";

const SIZE = 20;
const draw = (children: ReactNode, strokeWidth = 2.2) => <Svg size={SIZE} strokeWidth={strokeWidth}>{children}</Svg>;
/** A sign that stands beside a number, as heavy as its digits (`IconFace.css`). */
const SIGN_STROKE = 2.7;
const sign = (children: ReactNode) => draw(children, SIGN_STROKE);

const ARITHMETIC: Partial<Record<ArithmeticOp, ReactNode>> = {
  add: sign(<path d="M5 12h14M12 5v14" />),
  sub: sign(<path d="M5 12h14" />),
  mul: sign(<path d="M18 6 6 18M6 6l12 12" />),
  div: sign(<><circle cx="12" cy="5.5" r="1" fill="currentColor" /><path d="M5 12h14" /><circle cx="12" cy="18.5" r="1" fill="currentColor" /></>),
  pow: sign(<path d="m6 14 6-7 6 7" />),
};
export const arithmeticIcon = (op: ArithmeticOp): ReactNode => ARITHMETIC[op] ?? ARITHMETIC_OP_META[op].label;

const COMPARISON: Record<ComparisonOp, ReactNode> = {
  gt: sign(<path d="m7 5 10 7-10 7" />),
  gte: sign(<path d="m7 3 10 6-10 6M7 20h10" />),
  lt: sign(<path d="M17 5 7 12l10 7" />),
  lte: sign(<path d="M17 3 7 9l10 6M7 20h10" />),
  eq: <EqualIcon size={SIZE} strokeWidth={SIGN_STROKE} />,
  neq: <EqualNotIcon size={SIZE} strokeWidth={SIGN_STROKE} />,
};
export const comparisonIcon = (op: ComparisonOp): ReactNode => COMPARISON[op] ?? COMPARISON_OP_META[op].symbol;

const MATH_FN: Partial<Record<MathFnOp, ReactNode>> = {
  abs: "|x|",
  sqrt: sign(<path d="M3 12h3.3a1 1 0 0 1 .9.7l2.3 7.9a.5.5 0 0 0 1 0L13.8 4.8a1 1 0 0 1 1-.8H21" />),
  exp: <span>e<sup>x</sup></span>,
};
export const mathFnIcon = (op: MathFnOp): ReactNode => MATH_FN[op] ?? MATH_FN_OP_META[op].label;

const REDUCE: Partial<Record<ReduceOp, ReactNode>> = {
  sum: draw(<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2" />),
  product: draw(<path d="M4 5h16M8 5v15M16 5v15" />),
};
export const reduceIcon = (op: ReduceOp): ReactNode => REDUCE[op] ?? REDUCE_OP_META[op].label;

export const FILTER_ICON = draw(<path d="M21 4H3l7.2 8.5V19l3.6 2v-8.5z" />);

export const sortIcon = (dir: FrameSortDir): ReactNode => dir === "desc"
  ? draw(<path d="m3 16 4 4 4-4M7 20V4M13 5h8M13 10h5M13 15h2" />)
  : draw(<path d="m3 8 4-4 4 4M7 4v16M13 9h2M13 14h5M13 19h8" />);

/** Many rows gathered into one. */
export const GROUP_ICON = draw(<path d="M3 5h6M3 12h6M3 19h6M13 4c4 0 1.5 8 5 8-3.5 0-1 8-5 8M18 12h3" />);

export const COLUMN_ICON = draw(<><rect x="3" y="4" width="18" height="16" rx="1.5" /><path d="M9 4h6v16H9z" fill="currentColor" /></>);

const large = (children: ReactNode) => <Svg size={24} strokeWidth={1.8}>{children}</Svg>;

/** Three columns, the outer two staying: the middle is a ghost under Keep and struck out under Drop. */
export const pickColumnsIcon = (op: ColumnsOp): ReactNode => large(<>
  <path d="M2.5 4h3v16h-3zM18.5 4h3v16h-3z" fill="currentColor" />
  {op === "drop" ? <path d="m9 9 6 6M15 9l-6 6" /> : <path d="M9.5 4h5v16h-5z" strokeWidth="1.4" strokeDasharray="2 2.7" />}
</>);

/** A table with its header, and the one added to it filled in: below for Append, beside for Bind Columns. */
export const APPEND_ICON = large(<><path d="M4 3h16v9H4zM4 6.5h16" /><path d="M4 16h16v5H4z" fill="currentColor" /></>);
export const BIND_ICON = large(<><path d="M2.5 4H12v16H2.5zM2.5 8.5H12" /><path d="M16 4h5.5v16H16z" fill="currentColor" /></>);

/** Transpose: one arrow bent round the grid's corner, a head down its rows and a head along its columns. */
const TRANSPOSE_ICON = large(<>
  <path d="M9.5 9.5H21V21H9.5zM15.25 9.5V21M9.5 15.25H21" />
  <path d="M4 19V6a2 2 0 0 1 2-2h13M1.5 16.5 4 19l2.5-2.5M16.5 1.5 19 4l-2.5 2.5" />
</>);
const ROTATE_ICON = large(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" /><path d="M10.5 10.5h3.5V14h-3.5z" fill="currentColor" /></>);
export const transposeIcon = (op: TableTransposeOp): ReactNode => (op === "rot90" ? ROTATE_ICON : TRANSPOSE_ICON);

const LEFT_DISC = "M9 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13z";
const RIGHT_DISC = "M15 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13z";
const OVERLAP = "M12 6.23A6.5 6.5 0 0 1 12 17.77A6.5 6.5 0 0 1 12 6.23z";
const LEFT_ONLY = "M12 6.23A6.5 6.5 0 1 0 12 17.77A6.5 6.5 0 0 1 12 6.23z";
const JOIN_FILL: Partial<Record<JoinHow, readonly string[]>> = {
  inner: [OVERLAP], semi: [OVERLAP], left: [LEFT_DISC], right: [RIGHT_DISC], outer: [LEFT_DISC, RIGHT_DISC], anti: [LEFT_ONLY],
};
/** The two tables as circles, the rows kept filled in. */
export const joinIcon = (how: JoinHow): ReactNode => (
  <Svg size={24} strokeWidth={1.6}>
    {(JOIN_FILL[how] ?? []).map((d) => <path key={d} d={d} fill="currentColor" stroke="none" fillOpacity={0.65} />)}
    <path d={LEFT_DISC} />
    <path d={RIGHT_DISC} />
  </Svg>
);
