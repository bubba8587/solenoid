import { useEffect, useRef, useSyncExternalStore } from "react";
import { confirmStore, answerConfirm, dismissConfirm } from "../confirmStore";
import { useFocusTrap } from "./useFocusTrap";
import "./confirmDialog.css";
import { isEnter } from "../enterKey";

/** Mounted once near the canvas root; Enter confirms, Escape / overlay-click cancels. */
export function ConfirmDialog() {
  const pending = useSyncExternalStore(confirmStore.subscribe, confirmStore.get);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(!!pending, dialogRef);

  useEffect(() => {
    if (!pending) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); dismissConfirm(); }
      // A focused button answers for itself, so Enter on Cancel cancels.
      if (isEnter(e) && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); if (!pending?.unprompted) answerConfirm(true); }
    }
    // Capture so it wins over the canvas's global shortcut handler.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending]);

  // Whatever held the focus must not go on taking the keys.
  useEffect(() => { if (pending?.unprompted) dialogRef.current?.focus(); }, [pending]);

  if (!pending) return null;

  return (
    <div className="solenoid-confirm__overlay" onPointerDown={() => dismissConfirm()}>
      <div ref={dialogRef} className="solenoid-confirm__dialog" role="dialog" aria-modal="true" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()}>
        <div className="solenoid-confirm__message">{pending.message}</div>
        <div className="solenoid-confirm__buttons">
          <button
            type="button"
            className="solenoid-confirm__btn"
            onClick={() => answerConfirm(false)}
          >
            {pending.cancelLabel ?? "Cancel"}
          </button>
          {pending.altLabel && (
            <button type="button" className="solenoid-confirm__btn" onClick={() => answerConfirm("alt")}>
              {pending.altLabel}
            </button>
          )}
          <button
            type="button"
            className="solenoid-confirm__btn solenoid-confirm__btn--primary"
            onClick={() => answerConfirm(true)}
            autoFocus={!pending.unprompted}
          >
            {pending.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
