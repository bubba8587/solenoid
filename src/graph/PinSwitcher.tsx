// [[A1]] visualGraphCalculator, [[pinned-cards#The switcher]]
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getActiveEditor, getActiveView } from "./activeGraph";
import { selectNode, unselectAllNodes } from "./canvasCommands";
import { cardFace } from "./cardFace";
import { revealCanvas } from "./canvasCover";
import { nodeDisplayName } from "./catalogUtils";
import { IS_COARSE, prefersReducedMotion } from "./coarse";
import { CloseIcon } from "./components/CloseIcon";
import { useEscapeToClose } from "./components/useEscapeToClose";
import { flyToNode, resolveVisibleTarget } from "./flyToNode";
import type { GraphEditor } from "./graphEditor";
import { GroupNode } from "./nodeClasses";
import { evenScale, layoutPins, readingOrder, tileToward, type PinTile } from "./pinLayout";
import { pinLinks } from "./pinLinks";
import { pinStore, pinSwitcher } from "./pinStore";
import type { Schemes } from "./schemes";
import type { View } from "./view";
import "./PinSwitcher.css";

type Editor = GraphEditor<Schemes>;

/** The rim kept clear around the tiles. */
const RIM = { x: 40, y: 44 };
/** A tall card shows its top, down to this many times its width. */
const TALLEST = 2.2;
/** Below this scale a card's own title is too small to read, so the badge carries its name in the title's place. */
const NAMED_BELOW = 0.6;
const FLY_MS = 280;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

interface Shown extends PinTile {
  name: string;
  /** The card's own size on the canvas, whole, and the size of its face as drawn. */
  size: { w: number; h: number };
  scale: number;
  cropped: boolean;
  group: boolean;
  /** The card's own corner, which the ring around it follows. */
  radius: number;
}

/** From one tile to the other by the sides that face each other. */
function linkPath(a: PinTile, b: PinTile): string {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
  const apartX = Math.max(b.x - a.x - a.w, a.x - b.x - b.w), apartY = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
  if (apartX >= apartY) {
    const way = Math.sign(bx - ax) || 1, x0 = ax + (way * a.w) / 2, x1 = bx - (way * b.w) / 2, pull = Math.max(12, Math.abs(x1 - x0) / 2) * way;
    return `M${x0} ${ay} C${x0 + pull} ${ay} ${x1 - pull} ${by} ${x1} ${by}`;
  }
  const way = Math.sign(by - ay) || 1, y0 = ay + (way * a.h) / 2, y1 = by - (way * b.h) / 2, pull = Math.max(12, Math.abs(y1 - y0) / 2) * way;
  return `M${ax} ${y0} C${ax} ${y0 + pull} ${bx} ${y1 - pull} ${bx} ${y1}`;
}

function arrange(editor: Editor, view: View): Shown[] {
  const cards = pinStore.list().flatMap(({ nodeId: id }) => {
    const node = editor.getNode(id), pos = view.position(id);
    const live = view.nodeElement(id)?.firstElementChild as HTMLElement | null | undefined;
    if (!node || !pos || !live) return [];
    const size = { w: live.offsetWidth || 180, h: live.offsetHeight || 100 };
    const open = node instanceof GroupNode && !node.collapsed;
    const h = open ? size.h : Math.min(size.h, size.w * TALLEST), even = evenScale(size.w, h);
    return [{ id, cx: pos.x + size.w / 2, cy: pos.y + size.h / 2, w: size.w * even, h: h * even, size, cropped: h < size.h, group: node instanceof GroupNode, radius: parseFloat(getComputedStyle(live).borderTopLeftRadius) || 0, name: nodeDisplayName(node) }];
  });
  const narrow = window.innerWidth < 600 ? 14 : RIM.x;
  const tiles = layoutPins(cards, window.innerWidth - narrow * 2, window.innerHeight - RIM.y * 2);
  return readingOrder(tiles).map((t) => {
    const { size, cropped, group, radius, name } = cards.find((c) => c.id === t.id)!;
    return { ...t, x: t.x + narrow, y: t.y + RIM.y, size, cropped, group, name, scale: t.w / size.w, radius: (radius * t.w) / size.w };
  });
}

/** The transform that puts a tile where its card is on the canvas; one far off screen comes from just past the edge. */
function fromCanvas(editor: Editor, view: View, t: Shown): string {
  const r = view.nodeElement(resolveVisibleTarget(editor, t.id))?.getBoundingClientRect();
  if (!r || !r.width) return "scale(0.6)";
  const k = Math.max(0.05, r.width / t.w);
  const x = Math.min(window.innerWidth + 40, Math.max(-r.width - 40, r.left));
  const y = Math.min(window.innerHeight + 40, Math.max(-r.height - 40, r.top));
  return `translate(${x - t.x}px, ${y - t.y}px) scale(${k})`;
}

/** The card's picture, retaken when the card itself changes. */
function Face({ editor, view, tile }: { editor: Editor; view: View; tile: Shown }) {
  const ref = useRef<HTMLDivElement>(null);
  const { id } = tile;
  useLayoutEffect(() => {
    const take = () => { const face = cardFace(editor, view, id); if (face) ref.current?.replaceChildren(face); };
    take();
    const live = view.nodeElement(id)?.firstElementChild;
    if (!live) return;
    let queued = 0;
    const watch = new MutationObserver(() => { queued ||= requestAnimationFrame(() => { queued = 0; take(); }); });
    watch.observe(live, { subtree: true, childList: true, characterData: true, attributes: true });
    return () => { watch.disconnect(); cancelAnimationFrame(queued); };
  }, [editor, view, id]);
  return (
    <div className={`solenoid-pins__crop${tile.cropped ? " solenoid-pins__crop--cut" : ""}${tile.group ? " solenoid-pins__crop--group" : ""}`}>
      <div ref={ref} className="solenoid-pins__face" inert style={{ width: tile.size.w, height: tile.size.h, transform: `scale(${tile.scale})` }} />
    </div>
  );
}

function Switcher({ editor, view }: { editor: Editor; view: View }) {
  const pins = useSyncExternalStore(pinStore.subscribe, pinStore.version);
  const [resized, setResized] = useState(0);
  const tiles = useMemo(() => arrange(editor, view), [editor, view, pins, resized]);
  const links = useMemo(() => pinLinks(editor, tiles.map((t) => t.id)), [editor, tiles]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<string | null>(null);
  const leaving = useRef(false);
  const tileEl = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-pin="${CSS.escape(id)}"]`) ?? null;
  const focusTile = (id: string | null | undefined) => { if (id) tileEl(id)?.querySelector<HTMLElement>(".solenoid-pins__card")?.focus({ preventScroll: true }); };

  useEffect(() => {
    const on = () => setResized((n) => n + 1);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // The cards lift off the canvas, and the switcher starts on the one you are at.
  useLayoutEffect(() => {
    const selected = tiles.find((t) => (editor.getNode(t.id) as { selected?: boolean } | undefined)?.selected);
    const middle = (t: Shown) => {
      const r = view.nodeElement(resolveVisibleTarget(editor, t.id))?.getBoundingClientRect();
      return r ? Math.hypot(r.left + r.width / 2 - window.innerWidth / 2, r.top + r.height / 2 - window.innerHeight / 2) : Infinity;
    };
    const near = tiles.length ? tiles.reduce((a, b) => (middle(b) < middle(a) ? b : a)) : null;
    if (near) focusTile((selected ?? near).id);
    else rootRef.current?.focus();
    if (prefersReducedMotion()) return;
    for (const t of tiles) {
      tileEl(t.id)?.animate([{ transform: fromCanvas(editor, view, t) }, { transform: "none" }], { duration: FLY_MS, easing: EASE });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Puts every card back, or, given one, goes to it: it flies to where the canvas now shows it and the rest fade. */
  const leave = useCallback((to?: string) => {
    if (leaving.current) return;
    leaving.current = true;
    if (to) {
      revealCanvas();
      flyToNode(to);
      unselectAllNodes();
      selectNode(resolveVisibleTarget(editor, to), false);
    }
    const root = rootRef.current;
    if (!root || prefersReducedMotion()) { pinSwitcher.close(); return; }
    // The canvas draws its new view first; the flight ends on the card as it then stands.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      root.classList.add("solenoid-pins--leaving");
      const done = tiles.map((t) => {
        const goes = !to || t.id === to;
        return tileEl(t.id)?.animate(
          goes ? [{ transform: "none" }, { transform: fromCanvas(editor, view, t) }] : [{ opacity: 1 }, { opacity: 0 }],
          { duration: goes ? FLY_MS : FLY_MS / 2, easing: EASE, fill: "forwards" },
        ).finished;
      });
      void Promise.allSettled(done).then(() => pinSwitcher.close());
    }));
  }, [editor, view, tiles]);

  useEscapeToClose(() => leave());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const at = (document.activeElement?.closest?.("[data-pin]") as HTMLElement | null)?.dataset.pin ?? null;
      const go = (dx: number, dy: number) => focusTile(at ? tileToward(tiles, at, dx, dy) : tiles[0]?.id);
      const digit = /^[1-9]$/.test(e.key) ? tiles[Number(e.key) - 1] : undefined;
      if (e.key === "ArrowLeft") go(-1, 0);
      else if (e.key === "ArrowRight") go(1, 0);
      else if (e.key === "ArrowUp") go(0, -1);
      else if (e.key === "ArrowDown") go(0, 1);
      else if (digit) leave(digit.id);
      else if (e.code === "KeyQ") leave();
      else if ((e.key === "Delete" || e.key === "Backspace" || e.code === "KeyP") && at) unpin(at);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const unpin = (id: string) => {
    const i = tiles.findIndex((t) => t.id === id), next = tiles[i + 1] ?? tiles[i - 1];
    if (next) focusTile(next.id); else rootRef.current?.focus();
    pinStore.remove(id);
  };

  const byId = new Map(tiles.map((t) => [t.id, t]));
  return (
    <div ref={rootRef} className="solenoid-pins" role="dialog" aria-modal="true" aria-label="Pinned cards" tabIndex={-1} onClick={(e) => { if (e.target === e.currentTarget) leave(); }}>
      <svg className="solenoid-pins__links" aria-hidden="true">
        {links.map(([a, b]) => {
          const s = byId.get(a), t = byId.get(b);
          if (!s || !t) return null;
          return <path key={`${a}-${b}`} className={at === a || at === b ? "solenoid-pins__link--at" : undefined} d={linkPath(s, t)} />;
        })}
      </svg>
      {tiles.map((t, i) => (
        <div key={t.id} data-pin={t.id} className={`solenoid-pins__tile${t.scale < NAMED_BELOW ? " solenoid-pins__tile--named" : ""}`} style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
          onFocus={() => setAt(t.id)}
          onPointerMove={(e) => { if (e.pointerType === "mouse" && !e.currentTarget.contains(document.activeElement)) focusTile(t.id); }}>
          <button type="button" className="solenoid-pins__card" style={{ borderRadius: t.radius }} aria-label={t.name} onClick={() => leave(t.id)}>
            <Face editor={editor} view={view} tile={t} />
            <span className="solenoid-pins__badge">
              {i < 9 && !IS_COARSE && <kbd>{i + 1}</kbd>}
              {t.scale < NAMED_BELOW && <span className="solenoid-pins__name">{t.name}</span>}
            </span>
          </button>
          <button type="button" className="solenoid-pins__unpin" tabIndex={-1} aria-label={`Unpin ${t.name}`} title="Unpin" onClick={() => unpin(t.id)}>
            <CloseIcon size={12} />
          </button>
        </div>
      ))}
      {tiles.length === 0 && (
        <div className="solenoid-pins__none">
          <strong>No pinned cards</strong>
          <span>{IS_COARSE ? "Hold a card and pick Pin." : <>Select a card and press <kbd>P</kbd>, or right-click it and pick Pin.</>}</span>
        </div>
      )}
    </div>
  );
}

export function PinSwitcher() {
  const open = useSyncExternalStore(pinSwitcher.subscribe, pinSwitcher.get);
  if (!open) return null;
  const editor = getActiveEditor(), view = getActiveView();
  return editor && view ? <Switcher editor={editor} view={view} /> : null;
}
