// [[C132]] workspaceTree, [[per-doc-autosave-persistence#Settling after a load]]
// When the user last acted, so what the canvas changes by itself after a load isn't taken for an edit.
let _last = 0;

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const act = () => { _last = performance.now(); };
  for (const type of ["pointerdown", "click", "keydown", "input", "change", "paste", "drop"]) {
    window.addEventListener(type, act, { capture: true, passive: true });
  }
}

export const lastUserInput = (): number => _last;
