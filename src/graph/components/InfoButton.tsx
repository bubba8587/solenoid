import { useRef, useState, type ReactNode } from "react";
import { InfoIcon } from "./Icons";
import { useDismissOnOutside } from "./useDismissOnOutside";

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

/** A card's (i): opens a small panel under the row it ends. The row is its positioning context. */
export function InfoButton({ title, className = "", children }: { title: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, () => setOpen(false), [btnRef, panelRef]);
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`solenoid-node__info-btn ${className}`.trim()}
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={stop}
        onMouseDown={stop}
        onClick={() => setOpen((o) => !o)}
      >
        <InfoIcon size={14} strokeWidth={1.8} />
      </button>
      {open && <div ref={panelRef} className="solenoid-node__info-panel nowheel" onPointerDown={stop} onMouseDown={stop}>{children}</div>}
    </>
  );
}
