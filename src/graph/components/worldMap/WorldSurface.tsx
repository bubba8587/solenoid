// [[A1]] visualGraphCalculator, [[components#The design system]]: the World surface, a world over the whole window: its map,
// its years along the foot, its chronicle and a pressed tile beside it, and brushes where there is a world to paint. It
// stacks and closes as a Dashboard does ([[dashboards-and-html-pages]]) and wears the same frame.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HexMapEvent, HexMapLayer, HexMapPayload, HexMapQuest } from "../../chartValue";
import { useIsMobile } from "../../useDeviceMode";
import { CloseIcon } from "../CloseIcon";
import { ChevronLeftIcon, FitIcon, MinusSquareIcon, PlusSquareIcon } from "../Icons";
import { SegToggle } from "../SegToggle";
import { useCoversCanvas } from "../useCoversCanvas";
import { modalOwnsKeyboard } from "../../modalGuard";
import { pushNotice } from "../../noticeStore";
import { useEscapeToClose } from "../useEscapeToClose";
import { HexMapCanvas, type HexMapHandle, type MapBrush } from "./HexMapCanvas";
import { hexWorld, holdings, stands, townStands, LAKE } from "./hexMapData";
import { hiddenRooms } from "./hexMapPlan";
import { layerOn, layersOf, MAP_PALETTE, cssOf, type MapMode } from "./hexMapPalette";
import { MapLegend, TileCard, useMapMode, useMapSettings, type OnHexMapAction } from "./HexMapView";
import { MARKED, OWN, YearScrubber, eventColor } from "./YearScrubber";
import { Chronicle, PlanPanel, TilePanel, eventsTold, type PanelWays } from "./WorldPanels";
import { FaithPage, RealmPage, TownPage, type Page } from "./WorldPages";
import { FarNote, FindBox, SaveMenu, ShowMenu, useHowFar, type Hit, type SavedAs, type WayFinder } from "./WorldToolbar";
import { Arms } from "./Arms";
import { tileAbove } from "../../worldLevels";
import { everyName, yearFor } from "./searchWorld";
import { hexesAbove, levelOf, tileName, waysIn, type WayIn, type WorldStep } from "./worldLevels";
import { notePath, type WorldNames, type WorldNotes } from "./EditableName";
import { KeptPanel, type Keeper } from "./Keep";
import { QuestsPanel } from "./Quests";
import { onMap, questMarks, questWay, questsIn } from "./worldQuests";
import { keptMarks, locate, wayTo, type WorldKeep } from "./kept";
import { found } from "./findMarks";
import { eventName, keptAs, type KeptKind } from "../../worldKeep";
import type { KeptThing } from "../../nodes/world";
import { Inset, Trail, insetSize, shapeOf, useRegions, type WorldRegion } from "./regions";
import { SHOWN, type MapShow, type MapView } from "./hexMapPaint";
import { saveHeightmap, saveMapPicture } from "./mapPicture";
import { applyStroke, formatPaint, noPaint, parsePaint, resizePaint, type Brush } from "./worldPaint";
import "../ReportOverlay.css";
import "../DashboardOverlay.css";
import "../RulesPopup.css";
import "./WorldSurface.css";

type Tool = "move" | Brush["tool"];
const TOOLS: readonly { value: Tool; label: string }[] = [
  { value: "move", label: "Move" }, { value: "raise", label: "Raise" }, { value: "lower", label: "Lower" },
  { value: "water", label: "Water" }, { value: "biome", label: "Biome" }, { value: "clear", label: "Clear" },
];
const TOOL_TIPS: Record<Tool, string | undefined> = {
  move: "Move the map", raise: "Raise the land 200 m, or the sea bed into land", lower: "Lower the land 200 m", water: "Turn land into sea",
  biome: "Paint what grows there", clear: "Take the paint off",
};
const SIZES = [0, 1, 2, 3, 4].map((r) => ({ value: String(r), label: String(2 * r + 1), title: r === 0 ? "One tile" : `${2 * r + 1} tiles across` }));

export function WorldSurface({ payload: top, title: topTitle, onClose, onAction, region, way: finder, onRow, onGiveHistory, names: topNames, notes: topNotes, keep, paint: topPaint, relief: topRelief }: {
  payload: HexMapPayload;
  title: string;
  onClose(): void;
  onAction?: OnHexMapAction;
  /** Makes the map a step down; without it there is no going in. */
  region?: WorldRegion;
  /** Finds the way between two tiles; without it there is no How Far. */
  way?: WayFinder;
  /** Opens a tile's own row, with its tables inside, on the map gone down to. */
  onRow?(chain: WorldStep[], tile: number, name: string): void;
  /** Gives a world without a history one. */
  onGiveHistory?(): void;
  /** The author's names, where a card upstream keeps them; without it a name is only read. */
  names?: WorldNames;
  /** The author's vault, for the notes about what is here. */
  notes?: WorldNotes;
  /** What is kept from this world, to go to that vault; without it nothing can be. */
  keep?: WorldKeep;
  /** The paint on the world this map shows, as text; without it there are no brushes. */
  paint?: { value: string; onChange(next: string): void | Promise<unknown> };
  /** A picture the land's heights are read from; `pick` asks for one and answers with a sentence. */
  relief?: { name: string | null; pick(): Promise<string>; clear(): void };
}) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const map = useRef<HexMapHandle>(null);
  const field = useRef<HTMLDivElement>(null);
  const mobile = useIsMobile();
  const mode = useMapMode(root);
  // The year and the layer are the whole world's, whichever of its maps is on screen.
  const { year, scrub, commit, layer: asked, pickLayer, running } = useMapSettings(top, onAction);
  const { trail, opening, refused, goIn, goFloor, goOut, cancel } = useRegions(top, region, year, asked);
  const inside = trail.length > 0, here = trail[trail.length - 1];
  const payload = here?.payload ?? top, title = here?.name ?? topTitle, level = levelOf(payload, here?.step), plan = payload.plan;
  const parent = inside ? trail[trail.length - 2]?.payload ?? top : null;
  // A town under a world opens as it looks, whatever the world is colored by, and keeps to what is picked on a town.
  const [townLayer, setTownLayer] = useState<HexMapLayer>("terrain"), underWorld = inside && !!payload.town;
  const layer = layerOn(payload, underWorld ? townLayer : asked);
  const pick = underWorld ? setTownLayer : pickLayer;
  // What the author changes, they change on the world itself.
  const names = inside ? undefined : topNames, notes = inside ? undefined : topNotes, paint = inside ? undefined : topPaint, relief = inside ? undefined : topRelief;
  const world = hexWorld(payload);
  const [size, setSize] = useState({ w: 0, h: 0, all: 0, tall: 0 });
  const [hover, setHover] = useState<{ tile: number; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [whole, setWhole] = useState(true);
  const lived = payload.years > 0 && !plan;
  const [tabAsked, setTab] = useState<"chronicle" | "tile" | "quests" | "kept">(lived ? "chronicle" : "tile");
  const asks = lived && !payload.town && (payload.quests?.length ?? 0) > 0, tab = tabAsked === "quests" && !asks ? "tile" : tabAsked;
  const [quest, setQuest] = useState<string | null>(null);
  const quests = useMemo(() => (asks ? questsIn(payload, year) : []), [asks, payload, year]);
  const questing = tab === "quests", openQuest = questing ? quests.find((q) => q.name === quest) : undefined;
  const questSpots = useMemo(() => (questing ? questMarks(payload, quests, quest) : undefined), [questing, payload, quests, quest]);
  const leadsTo = useMemo(() => questWay(payload, openQuest), [payload, openQuest]);
  const [story, setStory] = useState<KeptThing | null>(null);
  const [told, setTold] = useState(0);
  const [painting, setPainting] = useState(false);
  const [tool, setTool] = useState<Tool>("move");
  const [reach, setReach] = useState(1);
  const [biome, setBiome] = useState(7);
  const [show, setShow] = useState<MapShow>(SHOWN);
  const [townGrid, setTownGrid] = useState(false);
  const [unnamed, setUnnamed] = useState<number[]>([]);
  const [start, setStart] = useState<MapView | null>(null);
  const chain = trail.map((l) => l.step);
  const { far, from: farFrom, to: farTo, clear: farClear } = useHowFar(finder, chain, (t) => tileName(payload, t, year));

  // A realm's story is the whole world's, whichever map it is read on.
  const realmAbove = (realm: number): number => {
    const r = payload.realms[realm - 1];
    return !r || payload === top ? realm : top.realms.findIndex((x) => x.name === r.name && x.founded === r.founded) + 1;
  };

  // Another world: the pages were by their place in lists that are gone.
  const whose = useRef(hexWorld(top));
  if (whose.current !== hexWorld(top)) { whose.current = hexWorld(top); if (pages.length > 0) setPages([]); if (picked !== null) setPicked(null); }

  /** So is a faith's: by its place on the map on screen, as the world lists it. */
  const faithAbove = (faith: number): number => {
    const f = payload.faiths?.[faith - 1];
    return !f || payload === top ? faith : (top.faiths?.findIndex((x) => x.name === f.name && x.founded === f.founded) ?? -1) + 1;
  };

  const reset = (tile: number | null) => { setPicked(tile); setPages([]); setHover(null); setTold(0); farClear(); };
  const leave = (depth: number) => {
    const out = trail[depth];
    setStart(out?.back ?? null);
    setWhole(!out?.back);
    reset(out && "tile" in out.step ? out.step.tile : null);
    goOut(depth);
  };
  const enter = async (way: WayIn) => {
    const seen = map.current?.seen(), back = seen && !seen.whole ? seen.view : null;
    setTool("move");
    setPainting(false);
    setTab("tile");
    if ("tile" in way.step) { setPicked(way.step.tile); map.current?.lean(way.step.tile); }
    if (await goIn(way.step, way.name, back)) { setStart(null); setWhole(true); reset(null); if (way.step.kind === "country") setPages([{ kind: "realm", realm: way.step.realm }]); return; }
    if (seen) map.current?.look(seen.view);
  };
  const built = (tile: number) => holdings(world, tile).some((h) => h.from <= year && (h.to === null || h.to > year));
  const waysFrom = (tile: number): WayIn[] => (region ? waysIn(payload, level, tile, year, level === "town" && built(tile)) : []);
  const openTile = useRef<(tile: number) => void>(() => {});
  openTile.current = (tile) => {
    // On a floor plan the stairs are gone up and down by.
    const stairs = plan && payload.places.find((x) => x.tile === tile && /^Stairs/.test(x.name));
    if (plan && stairs) { void goFloor(plan.floor + (stairs.name === "Stairs up" ? -1 : 1)); return; }
    const [way] = waysFrom(tile); if (way) void enter(way); };
  const onOpen = useCallback((tile: number) => openTile.current(tile), []);

  // Escape takes the last thing back first: a way, a brush, a map on its way, a page, a level, and then the surface. A popup
  // over the surface has it to itself, and may be gone by the time the key gets here, so that is noted as it goes down.
  const under = useRef(false);
  useEffect(() => {
    const note = (e: KeyboardEvent) => { if (e.key === "Escape") under.current = modalOwnsKeyboard(); };
    window.addEventListener("keydown", note, true);
    return () => window.removeEventListener("keydown", note, true);
  }, []);
  useEscapeToClose(() => {
    if (under.current) return;
    if (far) farClear();
    else if (tool !== "move") setTool("move");
    else if (opening) cancel();
    else if (openQuest) setQuest(null);
    else if (pages.length > (level === "country" ? 1 : 0)) setPages((p) => p.slice(0, -1));
    else if (inside) leave(trail.length - 1);
    else onClose();
  });
  useCoversCanvas(true, onClose);
  // On a phone the surface opens under the app's accent bar, as a Dashboard does.
  useEffect(() => {
    const el = document.documentElement;
    const place = () => el.style.setProperty("--dash-top", `${document.querySelector(".solenoid-menubar")?.getBoundingClientRect().bottom ?? 0}px`);
    place();
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); el.style.removeProperty("--dash-top"); };
  }, []);
  useEffect(() => {
    const el = stage.current, all = root.current;
    if (!el || !all) return;
    const see = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, all: all.clientWidth, tall: all.clientHeight }));
    see.observe(el);
    see.observe(all);
    return () => see.disconnect();
  }, []);

  // On a phone, and on a tablet held upright, the panel goes under the map, which gets the width.
  const narrow = size.all > 0 && size.all < 760;
  const stacked = narrow || (size.all < 1000 && size.tall > size.all);

  const keepOpen = useRef<() => void>(() => {});
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const t = e.target as HTMLElement | null, find = field.current?.querySelector("input");
    if (e.defaultPrevented || e.altKey || modalOwnsKeyboard()) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); find?.focus(); find?.select(); return; }
    if (e.ctrlKey || e.metaKey || t?.isContentEditable || /^(TEXTAREA|SELECT)$/.test(t?.tagName ?? "")) return;
    if (t instanceof HTMLInputElement && t.type !== "checkbox") return;
    const to = layersOf(payload)[Number(e.key) - 1];
    if (to) pick(to.value);
    else if (e.key.toLowerCase() === "k") keepOpen.current();
    else if (e.key === "/") find?.focus();
    else if (e.key === "+" || e.key === "=") map.current?.zoom(1.4);
    else if (e.key === "-") map.current?.zoom(1 / 1.4);
    else if (e.key === "0") map.current?.fit();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // A country's map is of one realm, found again by its name and its beginning, since each map lists its own.
  const country = useMemo(() => {
    if (here?.step.kind !== "country" || !parent) return 0;
    const r = parent.realms[here.step.realm - 1];
    return r ? payload.realms.findIndex((x) => x.name === r.name && x.founded === r.founded) + 1 : 0;
  }, [here, parent, payload]);
  const hexesOver = useMemo(() => {
    if (!here || !parent || !payload.atKm || plan) return null;
    // A province is one hex of the whole world, even when gone into from a country.
    if (here.step.kind === "province") return hexesAbove(top, parent === top ? here.step.tile : tileAbove(top, parent, here.step.tile), payload);
    return hexesAbove(parent, "tile" in here.step ? here.step.tile : null, payload);
  }, [here, parent, payload, plan, top]);
  // Hexes are off on a town's map until asked for, and stay as they were on the others.
  const inTown = !!payload.town;
  const shown = useMemo<MapShow>(() => ({ ...show, grid: inTown ? townGrid : show.grid, scale: true }), [show, inTown, townGrid]);
  const setShown = (next: MapShow) => { if (inTown) setTownGrid(next.grid); setShow({ ...next, grid: inTown ? show.grid : next.grid }); };
  const choices = SWITCHES.filter((k) => (k === "finds" ? payload.finds.length > 0 && !plan : k === "goods" ? payload.goodNames.length > 1 && !plan && !payload.town : k === "fields" ? level === "town" || ((level === "country" || level === "province") && payload.settlements.length > 0) : k !== "hexes" || !!hexesOver));

  const [saving, setSaving] = useState(false);
  const savePicture = async (as: SavedAs) => {
    if (!map.current || !root.current) return;
    setSaving(true);
    if (as === "heights") { await saveHeightmap(payload, title); setSaving(false); return; }
    await saveMapPicture({ payload, layer, year, title, of: inside ? topTitle : undefined, lens: { show: { ...shown, ink: as === "ink" || shown.ink }, above: hexesOver, country, way: far?.way?.path ?? leadsTo, quests: questSpots }, seen: map.current.seen(), page: root.current });
    setSaving(false);
  };

  // What a whole map leaves beside and above it, for the buttons on it to keep clear of.
  const shape = shapeOf(payload);
  const blank = whole ? { x: Math.max(0, (size.w - size.h * shape) / 2), y: Math.max(0, (size.h - size.w / shape) / 2) } : { x: 0, y: 0 };
  // A building is no part of a map seen from so far above.
  const above = parent && !stacked && !plan ? parent : null;
  const inset = useMemo(() => {
    if (!above) return undefined;
    const { width, height } = insetSize(above), x0 = 10 + blank.x, y1 = size.h - 10 - blank.y;
    return { x0, y0: y1 - height, x1: x0 + width, y1 };
  }, [above, blank.x, blank.y, size.h]);
  const buttons = whole ? 2 : 3;
  const reserve = useMemo(() => [
    { x0: size.w - blank.x - 44, y0: blank.y, x1: size.w - blank.x, y1: blank.y + 14 + buttons * 34 },
    ...(inset ? [{ x0: inset.x0 - 2, y0: inset.y0 - 2, x1: inset.x1 + 2, y1: inset.y1 + 2 }] : []),
  ], [inset, size.w, blank.x, blank.y, buttons]);
  const onHover = useCallback((tile: number | null, x: number, y: number) => setHover(tile === null ? null : { tile, x, y }), []);
  const press = useRef<(tile: number) => void>(() => {});
  press.current = (tile) => {
    if (far && far.to === null) { void farTo(far, tile); return; }
    const here = questing ? quests.filter((q) => q.tile === tile) : [];
    if (here.length > 0) { setQuest(here[(here.findIndex((q) => q.name === quest) + 1) % here.length].name); return; }
    setPicked((t) => (t === tile && pages.length === 0 ? null : tile));
    setPages([]);
    setTab("tile");
  };
  const onPress = useCallback((tile: number) => press.current(tile), []);
  const showTile = (tile: number) => { map.current?.show(tile); setPicked(tile); setPages([]); setTab("tile"); };
  const openPage = (page: Page) => { setPages((p) => [...p, page]); setTab("tile"); };
  const showQuest = (name: string | null) => {
    setQuest(name);
    setTab("quests");
    const q = name === null ? undefined : payload.quests?.find((x) => x.name === name), ends = q ? [q.tile, q.goal].filter((t) => onMap(payload, t)) : [];
    if (ends.length > 0) map.current?.frame(ends);
  };
  const questEnd = (q: HexMapQuest, end: "tile" | "goal") => {
    const here = onMap(payload, q[end]), p = here ? payload : top, tile = here ? q[end] : top.quests?.find((x) => x.name === q.name)?.[end];
    if (tile === undefined) return;
    const town = p.settlements.findIndex((s) => s.tile === tile && townStands(s, year)), to = here ? go : goAbove;
    if (here) { map.current?.show(tile); setPicked(tile); setPages([]); }
    if (town >= 0) to.onTown(town); else to.onTile(tile);
  };
  const jump = (e: HexMapEvent) => {
    void commit(e.year);
    if (e.tile !== null && e.tile < world.tiles) { map.current?.show(e.tile); setPicked(e.tile); }
  };
  // Kept from the whole world, whichever of its maps a thing is met on.
  const keeping = useRef({ keep, trail, year });
  keeping.current = { keep, trail, year };
  const kept = keep?.list;
  const keeper = useMemo<Keeper | undefined>(() => kept && {
    state: (kind, name) => { const at = locate(top, trail, kind, name); return keeping.current.keep?.has(kind, name, at?.of) ? "kept" : at ? "free" : null; },
    toggle: (kind, name, of) => {
      const { keep, trail, year } = keeping.current, at = of === undefined ? locate(top, trail, kind, name) : null;
      if (keep && (at || keep.has(kind, name, of))) void keep.toggle(kind, name, year, at?.here, at?.of ?? of, at?.tile);
    },
    note: (kind, name, of) => notePath(top, kind, kind === "event" || kind === "building" ? keptAs(kind, name, top, of ?? locate(top, trail, kind, name)?.of) : name),
    open: topNotes?.open,
  }, [kept, top, trail, topNotes?.open]);
  const pins = useMemo(() => (kept && kept.length > 0 ? keptMarks(kept, top, payload) : undefined), [kept, top, payload]);
  const toKept = (k: KeptThing) => {
    if (k.kind === "event") {
      void commit(k.year ?? year);
      setTold(0);
      const spot = { kind: "place" as const, name: k.name, what: "", tile: k.tile ?? null, from: null, to: null, at: 0, above: inside };
      if (inside) { leave(0); setTarget({ ...spot, told: true }); } else { arrive(spot); setTab("chronicle"); }
      return;
    }
    const way = wayTo(top, k);
    if (way) goTo({ ...way, above: inside });
  };
  const toName = (name: string) => { const [hit] = everyName(top).filter((n) => n.name === name).sort((a, b) => Number(b.kind === "settlement") - Number(a.kind === "settlement")); if (hit) goTo({ ...hit, above: inside }); };

  const go: PanelWays = {
    onTile: showTile, onRealm: (realm) => openPage({ kind: "realm", realm: realmAbove(realm) }), onTown: (at) => openPage({ kind: "town", at }), onFaith: (faith) => openPage({ kind: "faith", faith: faithAbove(faith) }), onQuest: showQuest, onYear: (y) => void commit(y), onIn: (way) => void enter(way),
    onFar: finder && !payload.town && !plan ? farFrom : undefined,
    onRow: onRow && !plan ? (tile) => onRow(chain, tile, tileName(payload, tile, year)) : undefined,
  };

  // On a realm's page the tiles and towns are the world's: gone to here where this map has them, else up there.
  const goAbove: PanelWays = payload === top ? go : {
    ...go, onFar: undefined, onRow: undefined,
    onRealm: (realm) => openPage({ kind: "realm", realm }),
    onFaith: (faith) => openPage({ kind: "faith", faith }),
    onTown: (at) => {
      const s = top.settlements[at], here = payload.settlements.findIndex((x) => x.name === s.name && x.founded === s.founded);
      if (here >= 0) { openPage({ kind: "town", at: here }); map.current?.show(payload.settlements[here].tile); setPicked(payload.settlements[here].tile); }
      else goTo({ kind: "settlement", name: s.name, what: "", tile: s.tile, from: null, to: null, at, above: true });
    },
    onTile: (tile) => goTo({ kind: "place", name: "", what: "", tile, from: null, to: null, at: 0, above: true }),
  };

  // A name found on the world above is gone to once that map is back.
  const [target, setTarget] = useState<(Hit & { told?: boolean }) | null>(null);
  const arrive = (hit: Hit) => {
    if (hit.kind === "quest") { showQuest(hit.name); return; }
    if (hit.tile !== null) { map.current?.show(hit.tile); setPicked(hit.tile); }
    if (hit.kind === "settlement") openPage({ kind: "town", at: hit.at });
    else if ((hit.kind === "realm" || hit.kind === "ruler") && !payload.town && !plan) openPage({ kind: "realm", realm: hit.above ? hit.at + 1 : realmAbove(hit.at + 1) });
    else if (hit.kind === "faith" || hit.kind === "founder") openPage({ kind: "faith", faith: hit.above ? hit.at + 1 : faithAbove(hit.at + 1) });
    else { setPages([]); setTab("tile"); }
  };
  const arriveNow = useRef(arrive);
  arriveNow.current = arrive;
  useEffect(() => { if (target && !inside) { arriveNow.current(target); if (target.told) setTab("chronicle"); setTarget(null); } }, [target, inside]);
  const goTo = (hit: Hit) => {
    const then = yearFor(hit, year);
    if (then !== year) {
      void commit(then);
      pushNotice(year < then ? `${hit.name} isn't there until ${then}, so this is the year ${then}` : `${hit.name} was gone after ${then}, so this is the year ${then}`);
    }
    if (hit.above) { leave(0); setTarget(hit); } else arrive(hit);
  };

  const { stroke, onPaint, onEnd, onCancel } = usePainting(payload, paint, tool, biome);
  const brush = useMemo<MapBrush | null>(() => (tool === "move" || !paint ? null : { radius: reach, color: strokeColor(mode, tool, biome), onPaint, onEnd, onCancel }), [tool, !paint, reach, mode, biome, onPaint, onEnd, onCancel]); // eslint-disable-line react-hooks/exhaustive-deps
  const lands = useMemo(() => payload.biomes.map((name, i) => ({ name, i })).filter((b) => b.i > LAKE), [payload.biomes]);
  const badge = useCallback((e: HexMapEvent) => { const r = payload.realms[e.realm - 1]; return r && !payload.town ? <Arms name={r.name} color={r.color} size={14} /> : null; }, [payload]);

  const page = pages[pages.length - 1];
  const pageStep: WayIn[] = !page || !region ? []
    : page.kind === "faith" ? []
    : page.kind === "town" ? waysFrom(payload.settlements[page.at]?.tile ?? -1)
    : level === "world" && top.realms[page.realm - 1] && stands(top.realms[page.realm - 1], year) ? [{ step: { kind: "country", realm: page.realm }, label: "Open Country", name: top.realms[page.realm - 1].name }] : [];
  const why = refused && [...pageStep, ...(picked === null ? [] : waysFrom(picked))].some((w) => JSON.stringify(w.step) === JSON.stringify(refused.step)) ? refused.why : null;
  const common = { payload, year, mode, names, notes, keeper, refused: why, go };
  /** The one thing the side panel is about, for the key that keeps it. */
  const openThing = (): readonly [KeptKind, string] | null => {
    if (tab === "kept") return story && [story.kind, story.name];
    if (questing) return openQuest ? ["quest", openQuest.name] : null;
    if (plan) return ["building", plan.name];
    if (tab === "chronicle" && lived) { const e = eventsTold(payload, told).filter((x) => x.year <= year).pop(); return e ? ["event", eventName(e)] : null; }
    if (page) { const name = pageName(top, payload, page); return name ? [page.kind === "town" ? "settlement" : page.kind, name] : null; }
    if (payload.town) return picked === null ? ["settlement", payload.town.name] : null;
    if (picked === null) return null;
    const towns = payload.settlements.filter((s) => s.tile === picked), town = towns.find((s) => townStands(s, year)) ?? towns[towns.length - 1];
    if (town) return ["settlement", town.name];
    const place = payload.places.find((x) => x.tile === picked), find = payload.finds.find((x) => x.tile === picked && found(x, year, payload.years));
    return place ? ["place", place.name] : find ? ["find", find.name] : null;
  };
  keepOpen.current = () => { const thing = openThing(); if (thing && keeper && (keeper.note(...thing) === undefined || tab === "kept")) keeper.toggle(...thing); };
  const layers = layersOf(payload);
  const tabs: { value: typeof tab; label: string }[] = [
    ...(lived ? [{ value: "chronicle" as const, label: "Chronicle" }] : []),
    { value: "tile", label: plan ? "Rooms" : page ? PAGE[page.kind] : "Tile" },
    ...(asks ? [{ value: "quests" as const, label: quests.length > 0 ? `Quests (${quests.length})` : "Quests" }] : []),
    ...(keep ? [{ value: "kept" as const, label: keep.list.length > 0 ? `Kept (${keep.list.length})` : "Kept" }] : []),
  ];

  return (
    <div ref={root} className={`dashboard-overlay world-surface${stacked ? " world-surface--stacked" : ""}${narrow ? " world-surface--narrow" : ""}`} role="dialog" aria-label={topTitle} onPointerDown={(e) => e.stopPropagation()}>
      <div className="report-header">
        <Trail title={topTitle} trail={trail} onOut={leave} />
        <div className="report-header-actions">
          <SaveMenu busy={saving} heights={!plan} onSave={(as) => void savePicture(as)} />
          <button type="button" className="report-close" onClick={onClose} title="Close (Esc)" aria-label="Close"><CloseIcon size={16} /></button>
        </div>
      </div>
      <div className="world-surface__bar">
        <div className="world-surface__view">
          {layers.length > 0 && (narrow
            ? (
              <select className="sol-rules__select world-surface__select" aria-label="Layer" value={layer} onChange={(e) => pick(e.target.value as typeof layer)}>
                {layers.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            )
            : <SegToggle className="world-surface__seg" value={layer} options={layers} onChange={pick} />)}
          {plan && plan.floors.length > 1 && <SegToggle className="world-surface__seg" value={String(plan.floor)} options={plan.floors.map((f, i) => ({ value: String(i), label: f }))} onChange={(f) => void goFloor(Number(f))} />}
          {plan && <label className="world-surface__check" title="What the players haven't found yet"><input type="checkbox" checked={show.secrets} onChange={(e) => setShow({ ...show, secrets: e.target.checked })} />Show Secrets</label>}
          <ShowMenu show={shown} choices={choices} onChange={setShown} />
        </div>
        <div className="world-surface__view">
          <FindBox field={field} payload={payload} top={top} year={year} hidden={plan && !show.secrets ? hiddenRooms(payload, world) : undefined} onGo={goTo} />
          {paint && <button type="button" className={`world-tool${painting ? " world-tool--on" : ""}`} aria-pressed={painting} onClick={() => { setPainting((p) => !p); setTool("move"); }}>Paint</button>}
        </div>
        {paint && painting && (
          <div className="world-surface__brushes" role="group" aria-label="Brush">
            <SegToggle className="world-surface__seg" value={tool} options={TOOLS.map((t) => ({ ...t, title: TOOL_TIPS[t.value] }))} onChange={setTool} />
            {tool === "biome" && (
              <select className="sol-rules__select world-surface__select" aria-label="Biome" value={biome} onChange={(e) => setBiome(Number(e.target.value))}>
                {lands.map((b) => <option key={b.i} value={b.i}>{b.name}</option>)}
              </select>
            )}
            {tool !== "move" && (
              <label className="world-surface__size">Brush size
                <SegToggle className="world-surface__seg" value={String(reach)} options={SIZES} onChange={(v) => setReach(Number(v))} />
              </label>
            )}
            {relief && <Relief relief={relief} />}
          </div>
        )}
      </div>
      <div className="world-surface__body">
        <div className="world-surface__main">
          <div ref={stage} className="world-surface__stage">
            {size.w > 0 && (
              <HexMapCanvas key={JSON.stringify(chain)} ref={map} payload={payload} start={start} reserve={reserve} show={shown} above={hexesOver} country={country} way={far?.way?.path ?? leadsTo} kept={pins} quests={questSpots}
                onOpen={region ? onOpen : undefined} layer={layer} year={year} playing={running} width={size.w} height={size.h} fscale={mobile ? 1 : 1.1}
                selected={far && far.to === null ? far.from : picked} brush={brush} stroke={stroke} onUnnamed={setUnnamed} onHover={onHover} onPress={onPress} onFit={setWhole} />
            )}
            <div className="world-surface__zoom" style={{ right: 10 + blank.x, top: 10 + blank.y }}>
              {!whole && <button type="button" className="report-close" title="Show the whole map" aria-label="Show the whole map" onClick={() => map.current?.fit()}><FitIcon size={14} /></button>}
              <button type="button" className="report-close" title="Zoom in" aria-label="Zoom in" onClick={() => map.current?.zoom(1.6)}><PlusSquareIcon size={14} /></button>
              <button type="button" className="report-close" title="Zoom out" aria-label="Zoom out" disabled={whole} onClick={() => map.current?.zoom(1 / 1.6)}><MinusSquareIcon size={14} /></button>
            </div>
            {above && inset && <Inset above={above} name={trail[trail.length - 2]?.name ?? topTitle} region={payload} layer={layerOn(above, asked)} year={year} left={inset.x0} bottom={size.h - inset.y1} onOut={() => leave(trail.length - 1)} />}
            {opening?.slow && <div className="world-opening" role="status">Opening {opening.name}</div>}
            {far && <FarNote far={far} onClear={farClear} />}
            {hover && !brush && <TileCard payload={payload} tile={hover.tile} year={year} owner={map.current?.ownerAt(hover.tile) ?? 0} mode={mode} secrets={show.secrets} x={hover.x} y={hover.y} width={size.w} height={size.h} />}
          </div>
          <div className="world-surface__legend"><MapLegend payload={payload} layer={layer} year={year} mode={show.ink ? "ink" : mode} width={size.w} fs={1.1} unnamed={plan ? NONE : unnamed} marks={size.w > 700} finds={show.finds} secrets={show.secrets} kept={!!pins?.length} /></div>
          {lived && (
            <div className="world-surface__foot">
              <YearScrubber autoFocus years={payload.years} year={year} events={payload.events} width={size.w} badge={badge} onYear={scrub} onCommit={(y) => void commit(y)} />
              {size.w >= 760 && (
                <div className="world-surface__keys">
                  {payload.events.some((e) => e.own) && <span><b className="world-surface__own" />{OWN}</span>}
                  {MARKED.filter((m) => payload.events.some((e) => e.kind === m.kind)).map((m) => <span key={m.kind}><i className={m.head && "world-surface__head"} style={{ background: eventColor(m.kind) ?? undefined, color: eventColor(m.kind) ?? undefined, height: m.tall }} />{m.kind}</span>)}
                </div>
              )}
            </div>
          )}
        </div>
        <aside className="world-surface__side">
          {tabs.length > 1 && <SegToggle className="world-surface__seg world-surface__tabs" value={tab} onChange={setTab} options={tabs} />}
          {tab === "kept" && keep && keeper ? <KeptPanel keep={keep} keeper={keeper} open={story} onOpen={setStory} onGo={toKept} onName={toName} />
            : questing ? <QuestsPanel payload={payload} top={top} quests={quests} year={year} open={quest} keeper={keeper} onOpen={showQuest} onEnd={questEnd} />
            : plan ? <PlanPanel payload={payload} picked={picked} secrets={show.secrets} mode={mode} keeper={keeper} onTile={showTile} />
            : tab === "chronicle" && lived ? <Chronicle payload={payload} year={year} mode={mode} realm={told} keeper={keeper} onRealm={setTold} onJump={jump} />
            : page ? (
              <>
                <button type="button" className="world-back" onClick={() => setPages((p) => p.slice(0, -1))}><ChevronLeftIcon size={14} />{pages.length > 1 ? pageName(top, payload, pages[pages.length - 2]) : picked === null ? title : page.kind === "town" && payload.settlements[page.at]?.tile === picked ? "Its tile" : tileName(payload, picked, year)}</button>
                {page.kind === "faith" ? <FaithPage key={`f${page.faith}`} {...common} payload={top} go={goAbove} faith={page.faith} onEvent={(e) => (payload === top ? jump(e) : void commit(e.year))} onLayer={layer !== "faiths" && layers.some((l) => l.value === "faiths") ? () => pick("faiths") : undefined} />
                  : page.kind === "realm" ? <RealmPage key={`r${page.realm}`} {...common} payload={top} go={goAbove} realm={page.realm} ways={pageStep} onEvent={(e) => (payload === top ? jump(e) : void commit(e.year))} onChronicle={payload === top ? (r) => { setTold(r); setTab("chronicle"); } : undefined} />
                  : <TownPage key={`t${page.at}`} {...common} at={page.at} ways={pageStep} onEvent={jump} />}
              </>
            )
            : (
              <>
                {onGiveHistory && !inside && top.years === 0 && (
                  <div className="world-history">
                    <p>Nobody has lived here yet. A history brings realms, towns, roads and wars, year by year.</p>
                    <button type="button" className="world-goin" onClick={onGiveHistory}>Give It a History</button>
                  </div>
                )}
                <TilePanel {...common} tile={picked} title={inside ? title : "World"} ways={picked === null ? [] : waysFrom(picked)} />
              </>
            )}
        </aside>
      </div>
    </div>
  );
}

/** The picture the land is made from: pick one, or take it off. */
function Relief({ relief }: { relief: { name: string | null; pick(): Promise<string>; clear(): void } }) {
  const [said, setSaid] = useState(""), [busy, setBusy] = useState(false);
  const pick = async () => {
    setBusy(true);
    try { setSaid(await relief.pick()); } catch (e) { console.error("[solenoid] reading a picture of heights failed", e); setSaid("The picture couldn't be read"); }
    setBusy(false);
  };
  return (
    <span className="world-relief">
      <button type="button" className="world-tool" disabled={busy} title="A grayscale picture, black the sea floor and white the peaks, as the land" onClick={() => void pick()}>Use a Picture...</button>
      {relief.name && (
        <span className="world-relief__name"><span title={relief.name}>{relief.name}</span>
          <button type="button" className="report-close" title="Take the picture off" aria-label={`Take ${relief.name} off`} onClick={() => { setSaid(""); relief.clear(); }}><CloseIcon size={11} /></button>
        </span>
      )}
      {said && <span role="status">{said}</span>}
    </span>
  );
}

const pageName = (top: HexMapPayload, here: HexMapPayload, page: Page): string => (page.kind === "realm" ? top.realms[page.realm - 1]?.name : page.kind === "faith" ? top.faiths?.[page.faith - 1]?.name : here.settlements[page.at]?.name) ?? "";
const PAGE = { realm: "Realm", town: "Town", faith: "Faith" } as const;

const NONE: readonly number[] = [];

/** What the Show menu can offer, in order. */
const SWITCHES: readonly (keyof MapShow)[] = ["grid", "fields", "finds", "goods", "hexes", "ink"];

function strokeColor(mode: MapMode, tool: Tool, biome: number): string {
  const pal = MAP_PALETTE[mode];
  switch (tool) {
    case "raise": return cssOf(pal.lit);
    case "lower": return cssOf(pal.shade);
    case "water": return cssOf(pal.shallow);
    case "biome": return cssOf(pal.biome[biome] ?? pal.paper);
    default: return cssOf(pal.paper);
  }
}

/** Strokes as they are laid: shown at once, handed on as one change when the hand lifts, and the newest paint waiting
 *  for the world to be made again before it is sent. */
function usePainting(payload: HexMapPayload, paint: { value: string; onChange(next: string): void | Promise<unknown> } | undefined, tool: Tool, biome: number) {
  const [stroke, setStroke] = useState<ReadonlySet<number> | null>(null);
  const laid = useRef(new Set<number>());
  /** Tiles of strokes handed on whose world isn't back yet. */
  const sentTiles = useRef(new Set<number>());
  const queue = useRef<{ text: string | null; busy: boolean }>({ text: null, busy: false });
  const now = useRef({ payload, paint, tool, biome });
  now.current = { payload, paint, tool, biome };
  const onPaint = useCallback((tiles: number[]) => {
    const before = laid.current.size;
    for (const t of tiles) laid.current.add(t);
    if (laid.current.size !== before) setStroke((s) => { const next = new Set(s); for (const t of tiles) next.add(t); return next; });
  }, []);
  const onEnd = useCallback(async () => {
    const { payload: p, paint: to, tool: with_, biome: b } = now.current;
    const tiles = laid.current;
    laid.current = new Set();
    if (!to || with_ === "move" || tiles.size === 0) return;
    const q = queue.current;
    const held = parsePaint(q.text ?? to.value, p.cols, p.rows) ?? noPaint(p.cols, p.rows);
    const next = formatPaint(applyStroke(resizePaint(held, p.cols, p.rows), with_ === "biome" ? { tool: with_, biome: b, isWater: (t) => hexWorld(p).biome[t] <= LAKE } : { tool: with_ }, tiles, hexWorld(p).elevation));
    if (next === (q.text ?? to.value)) { if (!q.busy) setStroke(null); return; }
    q.text = next;
    for (const t of tiles) sentTiles.current.add(t);
    if (q.busy) return;
    q.busy = true;
    try {
      for (let sent: string | null = null; q.text !== sent;) { sent = q.text; await now.current.paint?.onChange(sent ?? ""); }
    } finally {
      q.busy = false;
      q.text = null;
      sentTiles.current = new Set();
      setStroke(laid.current.size > 0 ? new Set(laid.current) : null);
    }
  }, []);
  const onCancel = useCallback(() => {
    laid.current = new Set();
    setStroke(sentTiles.current.size > 0 ? new Set(sentTiles.current) : null);
  }, []);
  return { stroke, onPaint, onEnd, onCancel };
}
