// [[A1]] visualGraphCalculator, [[canvas-interactions#Walking the cables]]
import { useEffect, useSyncExternalStore } from "react";
import { cableWalk } from "./cableWalk";
import "./cableWalkPill.css";

/** What the canvas doesn't show of a walk along the cables: the socket it left by and how many there are. Any press on the canvas ends it, on the card you are on. */
export function CableWalkPill() {
  useSyncExternalStore(cableWalk.subscribe, cableWalk.version);
  const on = cableWalk.active();
  useEffect(() => {
    if (!on) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.(".solenoid-walk")) cableWalk.end(); };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [on]);
  const now = cableWalk.now();
  if (!now) return null;
  const { side, via, at, of, home } = now;
  const cables = side === "input" ? "input" : "output";
  return (
    <div className="solenoid-walk" role="status">
      {at > 0 ? (
        <>
          <span className="solenoid-walk__port">{home ? `${home}: ${via}` : via}</span>
          <span className="solenoid-walk__count">{at} of {of}</span>
          <button type="button" className="solenoid-walk__key" title="Walk on from this card" onClick={() => cableWalk.settle()}><kbd>Enter</kbd> Walk On</button>
        </>
      ) : <span className="solenoid-walk__port">{of === 0 ? `No wired ${cables}s` : `${of} wired ${cables}${of === 1 ? "" : "s"}`}</span>}
      <button type="button" className="solenoid-walk__key" title="Back to where the walk began" onClick={() => cableWalk.back()}><kbd>Esc</kbd> Back</button>
    </div>
  );
}
