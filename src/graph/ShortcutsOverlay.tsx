import { useSyncExternalStore } from "react";
import { ISOLATE_ON } from "./isolateStore";
import { shortcutsStore } from "./shortcutsStore";
import { useEscapeToClose } from "./components/useEscapeToClose";
import { CloseIcon } from "./components/CloseIcon";
import "./ShortcutsOverlay.css";

/** A hand-kept mirror of the bindings in Canvas's keydown handler: keep the two in step. */

type Row = { keys: string[]; label: string };
type Group = { title: string; rows: Row[] };

const GROUPS: Group[] = [
  {
    title: "Graph",
    rows: [
      { keys: ["A"], label: "Add a node at the cursor" },
      { keys: ["G"], label: "Group the selection" },
      { keys: ["Ctrl", "Shift", "G"], label: "Make a composite from the selection" },
      ...(ISOLATE_ON ? [{ keys: ["S"], label: "Toggle isolate on the selection" }] : []),
      { keys: ["T"], label: "Tidy: auto-arrange the selection, or all" },
      { keys: ["E"], label: "Expand or collapse groups, selected or all" },
      { keys: ["F"], label: "Autofit the group box to members, selected or all" },
      { keys: ["C"], label: "Cleanup: tidy groups, collapse, fit" },
      { keys: ["Q"], label: "Pinned cards: see them all and jump to one" },
      { keys: ["P"], label: "Pin or unpin the selection" },
      { keys: ["I"], label: "Next card feeding the selected one (Shift for previous)" },
      { keys: ["O"], label: "Next card it feeds (Shift for previous)" },
      { keys: ["N"], label: "Toggle the Navigator panel" },
      { keys: ["[", "]"], label: "Rotate the selected Conduit, Angle Dial, or Standoff" },
      { keys: ["Ctrl", "]"], label: "Bring selection forward (add Shift for front)" },
      { keys: ["Ctrl", "["], label: "Send selection backward (add Shift for back)" },
      { keys: ["←", "↑", "→", "↓"], label: "Nudge the selection. Shift takes a larger step" },
      { keys: ["Tab"], label: "Expand or collapse all chrome: Navigator, legend, pins, alerts" },
    ],
  },
  {
    title: "Edit",
    rows: [
      { keys: ["Ctrl", "S"], label: "Save" },
      { keys: ["Ctrl", "Shift", "S"], label: "Save as" },
      { keys: ["Ctrl", "O"], label: "Open a document" },
      { keys: ["Ctrl", "Z"], label: "Undo" },
      { keys: ["Ctrl", "Shift", "Z"], label: "Redo" },
      { keys: ["Ctrl", "Y"], label: "Alternate redo" },
      { keys: ["Ctrl", "C"], label: "Copy selection" },
      { keys: ["Ctrl", "V"], label: "Paste" },
      { keys: ["Del"], label: "Delete selection" },
      { keys: ["Ctrl", "A"], label: "Select all nodes" },
      { keys: ["Ctrl", "F"], label: "Find node in the Navigator" },
      { keys: ["Ctrl", "Shift", "L"], label: "Reload document and replay the load reveal" },
    ],
  },
  {
    title: "Canvas",
    rows: [
      { keys: ["Enter"], label: "Command palette" },
      { keys: ["Right-click"], label: "Add node menu" },
      { keys: ["Shift", "drag"], label: "Lasso select" },
      { keys: ["Drag"], label: "Pan the canvas" },
      { keys: ["Scroll"], label: "Zoom in / out" },
      { keys: ["Ctrl", "click"], label: "Toggle a node in the selection" },
      ...(ISOLATE_ON ? [{ keys: ["Esc"], label: "Exit isolate" }] : []),
    ],
  },
  {
    title: "Help",
    rows: [
      { keys: ["Ctrl", "/"], label: "Function reference" },
      { keys: ["Ctrl", ","], label: "Settings" },
      { keys: ["F9"], label: "Calculate now" },
    ],
  },
];

export function ShortcutsOverlay() {
  const open = useSyncExternalStore(shortcutsStore.subscribe, shortcutsStore.get);

  useEscapeToClose(() => shortcutsStore.close(), open);

  if (!open) return null;

  return (
    <div className="solenoid-shortcuts" onPointerDown={() => shortcutsStore.close()}>
      <div className="solenoid-shortcuts__panel" onPointerDown={(e) => e.stopPropagation()}>
        <div className="solenoid-shortcuts__header">
          <span className="solenoid-shortcuts__title">Keyboard shortcuts</span>
          <button className="solenoid-shortcuts__close" onClick={() => shortcutsStore.close()} aria-label="Close">
            <CloseIcon />
          </button>
        </div>
        <div className="solenoid-shortcuts__grid">
          {GROUPS.map((g) => (
            <div key={g.title} className="solenoid-shortcuts__group">
              <div className="solenoid-shortcuts__group-title">{g.title}</div>
              {g.rows.map((r) => (
                <div key={r.label} className="solenoid-shortcuts__row">
                  <span className="solenoid-shortcuts__label">{r.label}</span>
                  <span className="solenoid-shortcuts__keys">
                    {r.keys.map((k, i) => (
                      <kbd key={i} className="solenoid-shortcuts__kbd">{k}</kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
