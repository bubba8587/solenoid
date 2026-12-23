// [[table-popup#Pasting a block]]
import "./TablePopup.css";

/** The line over the footer saying what a paste did, or why it didn't. */
export function PasteNote({ text, onUndo, onDismiss }: { text: string; /** Absent on a refusal. */ onUndo?: () => void; onDismiss: () => void }) {
  return (
    <div className={`table-popup__pastenote${onUndo ? "" : " table-popup__pastenote--refused"}`} role={onUndo ? "status" : "alert"}>
      <span>{text}</span>
      <button type="button" className="table-popup__btn" onClick={onUndo ?? onDismiss}>{onUndo ? "Undo paste" : "OK"}</button>
    </div>
  );
}
