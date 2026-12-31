// [[B3]] sameNodeEverywhere (installed by the surface, once), [[C52]] visibleSelection
import type { View } from "./view";
import type { MutableRefObject } from "react";
import type { GraphEditor } from "./graphEditor";
import type { Schemes } from "./schemes";
import { requestRecalc, notifyGraphChanged, processChanged } from "./process";
import { repositionDockedNodes, unselectAllNodes as unselectAllNodesFromProcess, selectNode as selectNodeFromProcess, cleanup as cleanupGraph, autoArrange as tidyGraph, deleteSelected } from "./canvasCommands";
import { bumpConduitAngle } from "./graphSignals";
import { copySelected, pasteClipboard } from "./copyPaste";
import { createCompositeFromSelection } from "./compositeLogic";
import { compositeEditorStore } from "./compositeEditorStore";
import { presentationStore } from "./presentationStore";
import { paletteStore } from "./paletteStore";
import { frStore } from "./frStore";
import { settingsPanel } from "./settingsStore";
import { keyUnderModal } from "./modalGuard";
import { cableSelectionStore } from "./cableState";
import { ConduitNode, AngleDialNode, GroupNode } from "./nodeClasses";
import { tabTogglesChrome, toggleAllChrome, toggleChrome } from "./chromeToggle";
import { createGroupFromSelection, autofitGroupWithHistory } from "./groupLogic";
import { setGroupsCollapsed } from "./groupPush";
import { groupCollapseStore } from "./groupCollapse";
import { standoffStore, settleStandoffs, anchorFromVector, ANCHOR_DIR } from "./standoffs";
import { drawModeStore, drawnCableStore, finishDrawing } from "./drawnCables";
import { isolateStore, ISOLATE_ON } from "./isolateStore";
import { isolateSelection } from "./isolate";
import { cableWalk } from "./cableWalk";
import { togglePins } from "./pinActions";
import { pinSwitcher } from "./pinStore";
import { addMenuRequest } from "./addMenuStore";
import { expandMoveSet, stackSelection } from "./selectionOps";
import { scheduleAutosave } from "./persistence";
import { saveToDisk, saveNow, openFromDisk } from "./fileSession";
import { DOT_SPACING } from "./gridSnapStore";
import { canvasLockStore } from "./canvasLock";
import { computeOverlayStore } from "./computeOverlayStore";
import { documentStore } from "./documentStore";
import { isEnter } from "./enterKey";
import { canvasCover } from "./canvasCover";

interface CanvasKeyboardDeps {
  editorRef: MutableRefObject<GraphEditor<Schemes> | null>;
  viewRef: MutableRefObject<View | null>;
  historyRef: MutableRefObject<{ undo(): Promise<unknown>; redo(): Promise<unknown> } | null>;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  screenMouseRef: MutableRefObject<{ x: number; y: number }>;
  isAddMenuOpen: () => boolean;
  standsDownWhenDrilled?: boolean;
}

export function installCanvasKeyboard(deps: CanvasKeyboardDeps): () => void {
  const { editorRef, viewRef, historyRef, containerRef, screenMouseRef, isAddMenuOpen, standsDownWhenDrilled } = deps;

  function resolveGroupTargets(): GroupNode[] {
    const editor = editorRef.current;
    if (!editor) return [];
    const groups = editor.getNodes().filter((n): n is GroupNode => n instanceof GroupNode);
    if (groups.length === 0) return [];
    const selected = editor.getNodes().filter((n) => (n as { selected?: boolean }).selected);
    if (selected.length === 0) return groups;
    const set = new Set<GroupNode>();
    for (const n of selected) {
      if (n instanceof GroupNode) set.add(n);
      else { const g = groups.find((gr) => gr.members.includes(n.id)); if (g) set.add(g); }
    }
    return [...set];
  }
  function expandCollapseGroups() {
    const editor = editorRef.current;
    const view = viewRef.current;
    if (!editor || !view) return;
    const targets = resolveGroupTargets();
    if (targets.length === 0) return;
    const collapse = targets.some((g) => !g.collapsed);
    void setGroupsCollapsed(editor, view, targets, collapse).then(() => scheduleAutosave());
  }
  function autofitGroups() {
    const editor = editorRef.current;
    const view = viewRef.current;
    if (!editor || !view) return;
    const targets = resolveGroupTargets();
    void (async () => { for (const g of targets) await autofitGroupWithHistory(editor, view, g); })();
  }
  function rotateSelection(dir: number): number {
    const standoffSel = standoffStore.selected();
    if (standoffSel) {
      const s = standoffStore.get(standoffSel);
      if (!s) return 0;
      const d = ANCHOR_DIR[s.a.anchor];
      const cur = (Math.atan2(d.y, d.x) * 180) / Math.PI;
      const rad = ((cur + dir * 45) * Math.PI) / 180;
      standoffStore.setAxis(s.id, anchorFromVector(Math.cos(rad), Math.sin(rad)));
      settleStandoffs();
      scheduleAutosave();
      return 1;
    }
    const editor = editorRef.current;
    if (!editor) return 0;
    let conduits = 0;
    const dials: string[] = [];
    for (const n of editor.getNodes()) {
      if ((n as { selected?: boolean }).selected !== true) continue;
      if (n instanceof ConduitNode) { n.rotateBy(dir); conduits++; }
      else if (n instanceof AngleDialNode) {
        const next = Math.round(n.value + dir * n.step);
        n.value = ((next % 360) + 360) % 360;
        dials.push(n.id);
      }
    }
    if (conduits) { bumpConduitAngle(); notifyGraphChanged(); }
    // Each nudged dial and what it feeds; processChanged names them.
    if (dials.length) { void processChanged(dials); scheduleAutosave(); }
    return conduits + dials.length;
  }
  // Async, so the caller checks the selection synchronously to decide preventDefault.
  async function nudgeSelection(dx: number, dy: number) {
    const editor = editorRef.current;
    const view = viewRef.current;
    if (!editor || !view) return;
    const selectedIds = editor.getNodes()
      .filter((n) => (n as { selected?: boolean }).selected === true)
      .map((n) => n.id);
    const toMove = expandMoveSet(editor, selectedIds);
    for (const id of toMove) {
      const pos = view.position(id);
      if (!pos) continue;
      await view.moveNode(id, { x: pos.x + dx, y: pos.y + dy });
      repositionDockedNodes(id);
    }
    if (!standoffStore.isEmpty()) settleStandoffs();
    scheduleAutosave();
  }

  async function onKeyDown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    const editable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!target?.isContentEditable;

    if (computeOverlayStore.visible()) return;

    if (standsDownWhenDrilled && compositeEditorStore.isOpen() && e.key !== "F9") return;

    if (presentationStore.isActive() && e.key !== "F9") return;

    if (keyUnderModal(e) && e.key !== "F9") return;

    if (target?.closest?.(".nokeys") && e.key !== "F9") return;

    if (e.key === "F9") { e.preventDefault(); void requestRecalc(); return; }
    // A board or page over the canvas keeps the document's keys (Reference, Settings, Save, Open, Reload, Undo) and
    // drops the canvas's: a card can't be added, moved, copied, grouped or tidied where no one can see it.
    const covered = canvasCover.covered();

    if (drawModeStore.armed() && !editable && !e.ctrlKey && !e.metaKey) {
      if (e.key === "Escape") { drawModeStore.disarm(); e.preventDefault(); return; }
      if (isEnter(e)) { finishDrawing(); e.preventDefault(); return; }
      if (e.key === "Backspace") { drawModeStore.undoPoint(); e.preventDefault(); return; }
    }

    if (!editable && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === "KeyQ") {
      cableWalk.end(); pinSwitcher.open(); e.preventDefault(); return;
    }

    // Any key but its own ends a walk along the cables; a key held down to modify another isn't one yet.
    if (cableWalk.active() && !editable && !["Shift", "Control", "Alt", "Meta"].includes(e.key)) {
      if (isEnter(e)) { cableWalk.settle(); e.preventDefault(); return; }
      if (e.key === "Escape") { cableWalk.back(); e.preventDefault(); return; }
      if (e.code !== "KeyI" && e.code !== "KeyO") cableWalk.end();
    }

    const locked = canvasLockStore.get();
    if (!editable && !covered && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if ((e.key === "Delete" || e.key === "Backspace") && (drawnCableStore.selected() || standoffStore.selected())) {
        if (!locked) void deleteSelected();
        e.preventDefault(); return;
      }
      if (isEnter(e) && !isAddMenuOpen()) {
        paletteStore.open(); e.preventDefault(); return;
      }
      if (e.key === "Escape" && isolateStore.isActive()) {
        isolateStore.exit(); e.preventDefault(); return;
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const editor = editorRef.current;
        const hasSel = !!editor && editor.getNodes().some((n) => (n as { selected?: boolean }).selected === true);
        if (hasSel && !locked) {
          const step = e.shiftKey ? DOT_SPACING * 4 : DOT_SPACING;
          const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
          const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
          void nudgeSelection(dx, dy);
          e.preventDefault(); return;
        }
        return;
      }
      if (e.key === "Tab") {
        if (tabTogglesChrome(target) && toggleAllChrome() > 0) e.preventDefault();
        return;
      }
      if (e.code === "KeyI" || e.code === "KeyO") {
        const editor = editorRef.current, view = viewRef.current;
        if (editor && view && cableWalk.step(editor, view, e.code === "KeyI" ? "input" : "output", e.shiftKey ? -1 : 1)) e.preventDefault();
        return;
      }
      if (!e.shiftKey) {
        const editor = editorRef.current;
        const view = viewRef.current;
        // Match the produced character: `[` and `]` sit on different physical keys across layouts.
        if ((e.key === "[" || e.key === "]") && !locked) {
          if (rotateSelection(e.key === "]" ? 1 : -1) > 0) { e.preventDefault(); return; }
        }
        switch (e.code) {
          case "KeyS":
            if (!ISOLATE_ON) break;
            if (isolateStore.isActive()) isolateStore.exit(); else isolateSelection();
            e.preventDefault(); return;
          case "KeyA":
            if (!locked) addMenuRequest.open(screenMouseRef.current.x, screenMouseRef.current.y);
            e.preventDefault(); return;
          case "KeyG":
            if (!locked && editor && view && editor.getNodes().some((n) => (n as { selected?: boolean }).selected)) {
              // A Group computes nothing: the change is recorded (undo, save) with no pass.
              void createGroupFromSelection(editor, view).then(() => notifyGraphChanged());
            }
            e.preventDefault(); return;
          case "KeyP":
            if (editor && togglePins(editor.getNodes().filter((n) => (n as { selected?: boolean }).selected))) e.preventDefault();
            return;
          case "KeyT":
            if (!locked) void tidyGraph();
            e.preventDefault(); return;
          case "KeyC":
            if (!locked) void cleanupGraph();
            e.preventDefault(); return;
          case "KeyE":
            if (!locked) expandCollapseGroups();
            e.preventDefault(); return;
          case "KeyF":
            if (!locked) autofitGroups();
            e.preventDefault(); return;
          case "KeyN":
            toggleChrome("navigator"); e.preventDefault(); return;
          case "BracketLeft":
          case "BracketRight":
            if (!locked && rotateSelection(e.code === "BracketRight" ? 1 : -1) > 0) {
              e.preventDefault(); return;
            }
            break;
        }
      }
    }

    if (e.ctrlKey || e.metaKey) {
      // e.key for the slash, because punctuation moves on non-US layouts; the letters below stay at fixed physical keys.
      if (e.key === "/") { frStore.toggle(); e.preventDefault(); return; }
      if (e.code === "Comma") { settingsPanel.toggle(); e.preventDefault(); return; }
      if (e.code === "KeyS") { void (e.shiftKey ? saveToDisk({ forceDialog: true }) : saveNow()); e.preventDefault(); return; }
      if (e.code === "KeyO") { void openFromDisk(); e.preventDefault(); return; }
      if (e.code === "KeyL" && e.shiftKey) { void documentStore.reloadCurrent(); e.preventDefault(); return; }
      if (editable) return;
      if (covered && e.code !== "KeyZ" && e.code !== "KeyY") return;
      if (e.code === "BracketRight" || e.code === "BracketLeft") {
        const up = e.code === "BracketRight";
        if (!locked) stackSelection(up ? (e.shiftKey ? "front" : "forward") : (e.shiftKey ? "back" : "backward"));
        e.preventDefault(); return;
      }
      if (e.code === "KeyG" && e.shiftKey) {
        const editor = editorRef.current;
        const view = viewRef.current;
        if (!locked && editor && view && editor.getNodes().some((n) => (n as { selected?: boolean }).selected)) {
          void createCompositeFromSelection(editor, view);
        }
        e.preventDefault(); return;
      }
      if (e.code === "KeyA") {
        const editor = editorRef.current;
        if (editor) {
          unselectAllNodesFromProcess();
          cableSelectionStore.set(null);
          const selectable = editor.getNodes().filter(
            (n) => !groupCollapseStore.isNodeHidden(n.id) && isolateStore.isVisible(n.id),
          );
          selectable.forEach((n, i) => selectNodeFromProcess(n.id, i > 0));
        }
        e.preventDefault(); return;
      }
      if (e.code === "KeyC") {
        copySelected(); e.preventDefault(); return;
      }
      if (e.code === "KeyV") {
        if (isolateStore.isActive() || locked) { e.preventDefault(); return; }
        const view = viewRef.current;
        const container = containerRef.current;
        if (view && container) {
          const { x: tx, y: ty, k } = view.transform;
          const rect = container.getBoundingClientRect();
          const canvasX = (screenMouseRef.current.x - rect.left - tx) / k;
          const canvasY = (screenMouseRef.current.y - rect.top - ty) / k;
          void pasteClipboard(canvasX, canvasY);
        }
        e.preventDefault(); return;
      }
      const history = historyRef.current;
      if (!history || locked) return;
      if (e.code === "KeyZ" && !e.shiftKey) { void history.undo(); e.preventDefault(); return; }
      if (e.code === "KeyZ" &&  e.shiftKey) { void history.redo(); e.preventDefault(); return; }
      if (e.code === "KeyY")                { void history.redo(); e.preventDefault(); return; }
      return;
    }
  }
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
