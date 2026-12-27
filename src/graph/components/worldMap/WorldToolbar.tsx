// [[components#The design system]]: the World surface's quieter tools: what the map shows, folded behind one button, Find,
// and how far it is from here to there.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { HexMapPayload } from "../../chartValue";
import { isEnter } from "../../enterKey";
import { CloseIcon } from "../CloseIcon";
import { ChevronDownIcon } from "../Icons";
import { SearchField } from "../SearchField";
import { useDismissOnOutside } from "../useDismissOnOutside";
import { useEscapeLayer } from "../escapeLayers";
import type { MapShow } from "./hexMapPaint";
import { everyName, searchNames, yearsText, type Named } from "./searchWorld";
import type { WorldStep } from "./worldLevels";
import { wayText, type FoundWay } from "./wayText";

const NAMES: Partial<Record<keyof MapShow, { label: string; title?: string }>> = {
  grid: { label: "Hex grid" }, fields: { label: "Fields" }, finds: { label: "Finds", title: "What is to be found, from closer in" },
  goods: { label: "Goods", title: "What the ground gives, from closer in" }, hexes: { label: "World hexes", title: "The hexes of the map above" }, ink: { label: "Ink", title: "Black on white, for printing" },
};

/** One button for everything the map can show or leave out. */
export function ShowMenu({ show, choices, onChange }: { show: MapShow; choices: readonly (keyof MapShow)[]; onChange(next: MapShow): void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, () => setOpen(false), [box]);
  useEscapeLayer(open, () => setOpen(false));
  const row = (k: keyof MapShow) => <><input type="checkbox" checked={!!show[k]} onChange={(e) => onChange({ ...show, [k]: e.target.checked })} />{NAMES[k]?.label}</>;
  if (choices.length === 1) return <label className="world-surface__check">{row(choices[0])}</label>;
  return (
    <div ref={box} className="world-show">
      <button type="button" className="world-tool" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Show<ChevronDownIcon size={12} /></button>
      {open && (
        <div className="world-show__menu">
          {choices.map((k) => <label key={k} title={NAMES[k]?.title}>{row(k)}</label>)}
        </div>
      )}
    </div>
  );
}

/** What a map can be saved as: the drawing, the drawing in ink for a printer, or its heights alone. */
export type SavedAs = "shown" | "ink" | "heights";
export function SaveMenu({ busy, heights, onSave }: { busy: boolean; /** Whether the map has heights to save. */ heights: boolean; onSave(as: SavedAs): void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, () => setOpen(false), [box]);
  useEscapeLayer(open, () => setOpen(false));
  const save = (as: SavedAs) => { setOpen(false); onSave(as); };
  return (
    <div ref={box} className="world-show">
      <button type="button" className="report-embed-btn world-save" disabled={busy} aria-expanded={open} onClick={() => setOpen((o) => !o)}>Save Picture<ChevronDownIcon size={12} /></button>
      {open && (
        <div className="world-show__menu world-show__menu--right">
          <button type="button" title="The map as it is on screen, as a PNG" onClick={() => save("shown")}>As Shown</button>
          <button type="button" title="The same map, black on white, as a PNG" onClick={() => save("ink")}>In Ink, for Printing</button>
          {heights && <button type="button" title="The whole map's heights, black to white, for a terrain tool" onClick={() => save("heights")}>Heightmap (Grayscale)</button>}
        </div>
      )}
    </div>
  );
}

/** A name found, and whether it is on the map on screen or on the world above it. */
export interface Hit extends Named { above: boolean }

/** Everything with a name, here and, inside a map, on the world as well. */
export function FindBox({ field, payload, top, year, hidden, onGo }: { field: RefObject<HTMLDivElement | null>; payload: HexMapPayload; top: HexMapPayload; year: number; /** Rooms not to give away. */ hidden?: ReadonlySet<number>; onGo(hit: Hit): void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const names = useMemo<Hit[]>(() => {
    const here = everyName(payload).filter((n) => !(n.kind === "realm" && hidden?.has(n.at + 1))).map((n) => ({ ...n, above: false }));
    if (top === payload) return here;
    const known = new Set(here.map((n) => `${n.kind}|${n.name}`));
    return [...here, ...everyName(top).filter((n) => !known.has(`${n.kind}|${n.name}`)).map((n) => ({ ...n, above: true }))];
  }, [payload, top, hidden]);
  const hits = useMemo(() => searchNames(names, query, year), [names, query, year]);
  useEffect(() => setAt(0), [query]);
  const leave = () => field.current?.querySelector("input")?.blur();
  const go = (hit: Hit | undefined) => { if (!hit) return; setQuery(""); leave(); onGo(hit); };
  return (
    <div ref={field} className="world-find-box" onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (isEnter(e)) { e.preventDefault(); go(hits[at]); }
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (hits.length ? (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length : 0)); }
        else if (e.key === "Escape") { e.preventDefault(); leave(); }
        e.stopPropagation();
      }}>
      <SearchField value={query} onChange={setQuery} placeholder="Find" label="Find a name" />
      {open && query.trim() !== "" && (
        <ul className="world-find-box__list" role="listbox" aria-label="Names found">
          {hits.length === 0 && <li className="world-find-box__none">Nothing by that name</li>}
          {hits.map((h, i) => (
            <li key={`${h.kind}|${h.at}|${h.name}|${h.above}`} role="option" aria-selected={i === at} className={i === at ? "world-find-box__at" : undefined}
              onPointerDown={(e) => { e.preventDefault(); go(h); }} onPointerEnter={() => setAt(i)}>
              <span>{h.name}</span><span>{h.what}{yearsText(h) && `, ${yearsText(h).toLowerCase()}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Finds the way between two tiles of the map a chain of steps leads to. */
export interface WayFinder { find(chain: WorldStep[], from: number, to: number): Promise<FoundWay | string> }

interface Far { from: number; fromName: string; to: number | null; toName: string; way: FoundWay | null; why: string | null }

/** From a tile, then to another: the way drawn, and what it takes. */
export function useHowFar(finder: WayFinder | undefined, chain: WorldStep[], nameOf: (tile: number) => string) {
  const [far, setFar] = useState<Far | null>(null);
  const asked = useRef(0);
  const now = useRef({ finder, chain, nameOf });
  now.current = { finder, chain, nameOf };
  const clear = useCallback(() => { asked.current++; setFar(null); }, []);
  const from = useCallback((tile: number) => { asked.current++; setFar({ from: tile, fromName: now.current.nameOf(tile), to: null, toName: "", way: null, why: null }); }, []);
  const to = useCallback(async (start: Far, tile: number) => {
    const mine = ++asked.current, asking: Far = { ...start, to: tile, toName: now.current.nameOf(tile), way: null, why: null };
    setFar(asking);
    let got: FoundWay | string;
    try { got = (await now.current.finder?.find(now.current.chain, start.from, tile)) ?? "There is no way"; }
    catch (e) { console.error("[solenoid] finding the way failed", e); got = "The way couldn't be found"; }
    if (asked.current === mine) setFar(typeof got === "string" ? { ...asking, why: got } : { ...asking, way: got });
  }, []);
  return { far, from, to, clear };
}

export function FarNote({ far, onClear }: { far: Far; onClear(): void }) {
  return (
    <div className="world-far" role="status">
      <span><b>{far.fromName}{far.to !== null && ` to ${far.toName}`}</b>{far.to === null ? "Pick where to go" : far.why ?? (far.way ? wayText(far.way) : "Finding the way")}</span>
      <button type="button" className="report-close" title="Clear (Esc)" aria-label="Clear the way" onClick={onClear}><CloseIcon size={12} /></button>
    </div>
  );
}
