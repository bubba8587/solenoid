export type DotState = "stale" | "failed" | "ok" | "loading" | "gated" | "idle";

const LOOK: Record<DotState, { color: string; hollow?: boolean; title: string }> = {
  stale:   { color: "var(--sol-warn)", hollow: true, title: "Stale" },
  failed:  { color: "var(--sol-error)", title: "No solution" },
  ok:      { color: "var(--sol-ok)", title: "Up to date" },
  loading: { color: "var(--sol-warn)", title: "Loading" },
  gated:   { color: "var(--text-dim)", hollow: true, title: "Waiting for permission" },
  idle:    { color: "var(--text-dim)", title: "Not connected" },
};

/** A card's state beside its Solve, Recalculate or Refresh button: a hollow gold ring while what it reads has changed
 *  since it ran. An SVG circle, since a small CSS box reads as an oval in the flex row. */
export function StatusDot({ state, title }: { state: DotState; title?: string }) {
  const { color, hollow, title: own } = LOOK[state];
  return (
    <svg className={state === "loading" ? "sol-status-dot--loading" : undefined} width="11" height="11" viewBox="0 0 11 11" style={{ flexShrink: 0, display: "block" }}>
      <title>{title ?? own}</title>
      <circle cx="5.5" cy="5.5" r="4" fill={hollow ? "none" : color} stroke={color} strokeWidth="1.5" />
    </svg>
  );
}
