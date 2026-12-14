/** A heavy card's state beside its Solve or Recalculate button: hollow while what it reads has changed since it ran.
 *  An SVG circle, since a small CSS box reads as an oval in the flex row. */
export function StatusDot({ state }: { state: "stale" | "failed" | "ok" }) {
  const color = state === "stale" ? "var(--sol-warn)" : state === "failed" ? "var(--sol-error)" : "var(--sol-ok)";
  const title = state === "stale" ? "Stale" : state === "failed" ? "No solution" : "Up to date";
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" style={{ flexShrink: 0, display: "block" }}>
      <title>{title}</title>
      <circle cx="5.5" cy="5.5" r="4" fill={state === "stale" ? "none" : color} stroke={color} strokeWidth="1.5" />
    </svg>
  );
}
