/** A count of rows worth a second look (left out, unmatched, repeated), drawn only when there are any. */
export function RowCountNote({ label, count, title }: { label: string; count: number | null; title: string }) {
  if (!count) return null;
  return (
    <div className="solenoid-node__io-row solenoid-node__io-row--phrase" title={title}>
      <span className="solenoid-node__io-label">{label}</span>
      <span className="solenoid-node__io-wired">{count}</span>
    </div>
  );
}
