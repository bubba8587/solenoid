// [[A1]] visualGraphCalculator: what stands beside the map on the World surface: the chronicle, a pressed tile, and the
// world itself while none is.
import { Fragment, memo, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { HexMapEvent, HexMapFind, HexMapPayload } from "../../chartValue";
import { Territory, eventsBy, hexWorld, holdings, labelSpots, landOf, oneOfEach, placeStands, riverOf, townStands, LAKE, ROW, type Holding } from "./hexMapData";
import { realmColor, type MapMode } from "./hexMapPalette";
import { hiddenRooms } from "./hexMapPlan";
import { FaithSign } from "./FaithSign";
import { Arms } from "./Arms";
import { wordsOf, type WayIn } from "./worldLevels";
import { FindGlyph, peopleText, tileFacts } from "./HexMapView";
import { EditableName, type WorldNames, type WorldNotes } from "./EditableName";
import { Marks, type Keeper } from "./Keep";
import { eventName, type KeptKind } from "../../worldKeep";
import { found, leadOf } from "./findMarks";
import { OWN, eventColor } from "./YearScrubber";

/** The filter's choice of the author's own events alone. */
const MINE = -1;

/** The events a chronicle shows for whoever is picked in it. */
export const eventsTold = (payload: HexMapPayload, realm: number): HexMapEvent[] => (realm === 0 ? payload.events : payload.events.filter((e) => (realm === MINE ? e.own : e.realm === realm || e.other === realm)));

/** What happened, a line an event, rolling along with the year; one pressed goes to its year and place. */
export const Chronicle = memo(function Chronicle({ payload, year, mode, realm, keeper, onRealm, onJump }: {
  payload: HexMapPayload; year: number; mode: MapMode; /** Whose events: a realm by its place counted from 1, 0 everyone's, -1 the author's own. */ realm: number; keeper?: Keeper; onRealm(realm: number): void; onJump(e: HexMapEvent): void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const reading = useRef(false);
  const events = useMemo(() => eventsTold(payload, realm), [payload, realm]);
  const words = wordsOf(payload);
  const anyMine = useMemo(() => payload.events.some((e) => e.own), [payload.events]);
  const last = eventsBy(events, year) - 1;
  const rows = useVirtualizer({ count: events.length, getScrollElement: () => scroll.current, estimateSize: () => 44, overscan: 8 });
  // The list follows the year unless someone is in it, reading.
  useEffect(() => { if (!reading.current && events.length > 0) rows.scrollToIndex(Math.max(0, last), { align: "center" }); }, [last, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const named = useMemo(() => payload.realms.map((r, i) => ({ r, i: i + 1 })).sort((a, b) => a.r.name.localeCompare(b.r.name)), [payload.realms]);
  return (
    <>
      <select className="sol-rules__select world-surface__select world-surface__filter" aria-label={words.realm} value={realm} onChange={(e) => onRealm(Number(e.target.value))}>
        <option value={0}>{words.all}</option>
        {(anyMine || realm === MINE) && <option value={MINE}>{OWN}</option>}
        {named.map(({ r, i }) => <option key={i} value={i}>{r.name} ({r.founded} to {r.fallen ?? "now"})</option>)}
      </select>
      <div ref={scroll} className="world-surface__scroll" onPointerEnter={() => { reading.current = true; }} onPointerLeave={() => { reading.current = false; }}>
        {events.length === 0 && <p className="world-surface__empty">No events</p>}
        <div style={{ height: rows.getTotalSize(), position: "relative" }}>
          {rows.getVirtualItems().map((v) => {
            const e = events[v.index], who = payload.realms[e.realm - 1];
            const color = eventColor(e.kind) ?? (who ? realmColor(mode, who.color).band : "var(--border-strong)");
            return (
              <div key={v.key} ref={rows.measureElement} data-index={v.index} className={`world-surface__told${v.index === last ? " world-surface__event--now" : ""}`} style={{ transform: `translateY(${v.start}px)` }}>
              <button type="button" className={`world-surface__event${v.index > last ? " world-surface__event--ahead" : ""}`} aria-current={v.index === last || undefined} onClick={() => onJump(e)}>
                <span className="world-surface__when">{e.year}</span>
                <b title={e.own ? OWN : undefined}>{e.own && <span className="world-surface__own" />}</b>
                <i style={{ background: color }} title={e.kind} />
                <span className="world-surface__what">{e.text}</span>
              </button>
              <Marks kind="event" name={eventName(e)} payload={payload} keeper={keeper} small />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
});

/** Where a name or a button in the side panel leads. */
export interface PanelWays {
  onTile(tile: number): void;
  /** A realm's or a settlement's own page, by its place in the payload's list, a realm's counted from 1. */
  onRealm(realm: number): void;
  onTown(at: number): void;
  /** A faith's page, by its place counted from 1. */
  onFaith(faith: number): void;
  /** A quest in the list of them, by name. */
  onQuest(name: string): void;
  onYear(year: number): void;
  onIn(way: WayIn): void;
  onFar?(tile: number): void;
  onRow?(tile: number): void;
}

/** A name that opens its page. */
export const Link = ({ children, onClick, title }: { children: ReactNode; onClick(): void; title?: string }) => <button type="button" className="world-link" title={title} onClick={onClick}>{children}</button>;

const WAY_TIP = {
  country: "The whole realm, to its borders", province: "The country round this tile, on a map of its own", town: "Its streets, walls and districts", property: "Its rooms, floor by floor",
} as const;

/** The ways down from here, the most natural the one filled in, and why the last try didn't open. */
export function WaysIn({ ways, refused, onIn }: { ways: readonly WayIn[]; refused: string | null; onIn(way: WayIn): void }) {
  return (
    <>
      {ways.map((w, i) => <button key={w.label} type="button" className={`world-goin${i > 0 ? " world-goin--row" : ""}`} title={WAY_TIP[w.step.kind]} onClick={() => onIn(w)}>{w.label}</button>)}
      {refused && <p className="world-goin__refused" role="alert">{refused}</p>}
    </>
  );
}

/** A pressed tile: its land, its town, and everyone who has held it. */
export const TilePanel = memo(function TilePanel({ payload, tile, year, title, mode, names, notes, keeper, ways, refused, go }: {
  payload: HexMapPayload; tile: number | null; year: number; title: string; mode: MapMode; names?: WorldNames; notes?: WorldNotes; keeper?: Keeper;
  ways: readonly WayIn[]; refused: string | null; go: PanelWays;
}) {
  const world = hexWorld(payload), words = wordsOf(payload), town = !!payload.town;
  const rivers = useMemo(() => riverOf(payload), [payload]);
  const lands = useMemo(() => landOf(payload), [payload]);
  const held = useMemo(() => (tile === null ? [] : holdings(world, tile)), [world, tile]);
  if (tile === null || tile >= world.tiles) return <WorldFacts payload={payload} title={title} year={year} keeper={keeper} onShow={go.onTile} />;
  const holds = (h: Holding) => h.from <= year && (h.to === null || h.to > year);
  const owner = held.find(holds)?.realm ?? 0;
  const f = tileFacts(payload, world, rivers, tile, year, owner);
  const towns = town ? [] : payload.settlements.map((s, i) => ({ s, i })).filter(({ s }) => s.tile === tile);
  // The one standing this year heads the panel, else the last one there was.
  const main = towns.find(({ s }) => s.name === f.settlement?.name) ?? towns[towns.length - 1];
  const land = payload.lands[lands[tile] - 1];
  const fact = (name: string, value: ReactNode) => value && <div><dt>{name}</dt><dd>{value}</dd></div>;
  const note = (kind: KeptKind, name: string) => <Marks kind={kind} name={name} tile={tile} payload={payload} keeper={keeper} notes={notes} />;
  const named = (r: number) => (town ? <><i style={{ background: realmColor(mode, payload.realms[r - 1].color).band }} />{payload.realms[r - 1].name}</>
    : <Link onClick={() => go.onRealm(r)}><Arms name={payload.realms[r - 1].name} color={payload.realms[r - 1].color} size={16} />{payload.realms[r - 1].name}</Link>);
  return (
    <div key={tile} className="world-surface__scroll world-surface__tile">
      <h3>{main ? <Link onClick={() => go.onTown(main.i)}>{main.s.name}</Link> : f.places[0]?.name ?? f.finds[0]?.name ?? f.land}{main ? note("settlement", main.s.name) : !town && f.places[0] ? note("place", f.places[0].name) : null}</h3>
      <WaysIn ways={ways} refused={refused} onIn={go.onIn} />
      {(go.onFar || go.onRow) && (
        <div className="world-panel__asides">
          {go.onFar && <button type="button" className="world-note" title="The way from here to another tile" onClick={() => go.onFar?.(tile)}>How Far...</button>}
          {go.onRow && <button type="button" className="world-note" title="Everything about this tile as a table that opens" onClick={() => go.onRow?.(tile)}>Open Row</button>}
        </div>
      )}
      <dl>
        {main && townStands(main.s, year) && fact("People", peopleText(main.s, payload, year) ?? "Not yet counted")}
        {main && !townStands(main.s, year) && fact("Stood", `${main.s.founded} to ${main.s.abandoned ?? "the end"}`)}
        {owner > 0 && f.realm && fact(words.realm, <>{named(owner)}{!town && note("realm", f.realm.name)}</>)}
        {f.faith > 0 && payload.faiths && fact("Faith", <Link onClick={() => go.onFaith(f.faith)}><FaithSign faiths={payload.faiths} faith={f.faith} mode={mode} />{payload.faiths[f.faith - 1]?.name}</Link>)}
        {f.capitalOf && fact("Capital of", <Link onClick={() => go.onRealm(payload.realms.indexOf(f.capitalOf!) + 1)}>{f.capitalOf.name}</Link>)}
        {f.places.map((p) => <Fragment key={p.name}>{fact(town ? "Landmark" : "Place", <>{p.name}{(p.from !== null || p.to !== null) && `, ${p.from ?? "the start"} to ${p.to ?? "the end"}`}{!town && (main || p !== f.places[0]) && note("place", p.name)}</>)}</Fragment>)}
        {fact("Land", f.land)}
        {fact("Goods", f.good)}
        {!town && land && fact("Landmass", <><EditableName what="land" name={land.name} names={names} />{note("landmass", land.name)}</>)}
        {f.river && fact("River", <><EditableName what="river" name={f.river} names={names} />{note("river", f.river)}</>)}
        {fact("Elevation", f.height)}
        {!town && fact("Temperature", `${world.temperature[tile]} °C`)}
        {!town && fact("Rainfall", `${world.rainfall[tile].toLocaleString("en-US")} mm a year`)}
        {!town && fact("Feeds", f.feeds && `${f.feeds} people`)}
        {fact("Column, row", `${(tile % world.cols) + 1}, ${Math.floor(tile / world.cols) + 1}`)}
      </dl>
      <FindList payload={payload} finds={f.finds} year={year} keeper={keeper} onTile={go.onTile} />
      {notes && <button type="button" className="world-note world-note--place" title="A note in your vault that puts a place of yours here" onClick={() => notes.make("place", "", tile)}>New Place Note</button>}
      {towns.length > 1 && <section><h4>Before</h4><ol>{towns.filter((x) => x !== main).map(({ s, i }) => <Row key={i} aside={<Marks kind="settlement" name={s.name} payload={payload} keeper={keeper} small />} name={s.name} when={`${s.founded} to ${s.abandoned ?? "now"}`} onClick={() => go.onTown(i)} />)}</ol></section>}
      {payload.years > 0 && !f.wet && (
        <section>
          <h4>{words.held}</h4>
          {held.length === 0 && <p className="world-surface__none">{words.nobody}</p>}
          <ol>{held.map((h) => {
            const r = payload.realms[h.realm - 1];
            return <Row key={h.from} color={r && realmColor(mode, r.color).band} name={r?.name ?? "Unknown"} when={`${h.from} to ${h.to ?? "now"}`} now={holds(h)} onClick={() => go.onYear(h.from)} />;
          })}</ol>
        </section>
      )}
    </div>
  );
});

/** One line of a list in the panel: a name, what goes with it, and where it leads. */
export function Row({ name, when, color, mark, aside, now = false, onClick }: { name: ReactNode; when: string; color?: string; mark?: ReactNode; /** Beside the line, not a part of what it does. */ aside?: ReactNode; now?: boolean; onClick(): void }) {
  return (
    <li className="world-surface__row">
      <button type="button" className={`world-surface__holder${now ? " world-surface__holder--now" : ""}`} onClick={onClick}>
        {mark ?? (color !== undefined && <i style={{ background: color }} />)}
        <span className="world-surface__name">{name}</span>
        <span className="world-surface__when">{when}</span>
      </button>
      {aside}
    </li>
  );
}

/** Finds in full: each with its sentence and where it leads. */
export function FindList({ payload, finds, year, keeper, onTile }: { payload: HexMapPayload; finds: readonly HexMapFind[]; year: number; keeper?: Keeper; onTile(tile: number): void }) {
  return finds.map((x, i) => {
    const lead = leadOf(payload.finds, x, year, payload.years);
    return (
      <section key={i} className="world-find">
        <h4><span><FindGlyph kind={x.kind} size={14} /> {x.name}</span><span className="world-surface__when">{x.kind}{payload.years > 0 && `, ${x.since}`}</span><Marks kind="find" name={x.name} payload={payload} keeper={keeper} /></h4>
        <p>{x.text}</p>
        {lead && <p>Leads to <button type="button" className="world-find__lead" onClick={() => onTile(lead.tile)}>{lead.name}</button></p>}
      </section>
    );
  });
}

const Thing = ({ f }: { f: HexMapFind }) => <p className="world-rooms__find"><FindGlyph kind={f.kind} size={14} /><span><strong>{f.name}.</strong> {f.text}</span></p>;

/** A floor plan's key: its rooms in order, numbered as on the map, each with what is in it. */
export const PlanPanel = memo(function PlanPanel({ payload, picked, secrets, mode, keeper, onTile }: { payload: HexMapPayload; picked: number | null; secrets: boolean; mode: MapMode; keeper?: Keeper; onTile(tile: number): void }) {
  const world = hexWorld(payload);
  const rooms = useMemo(() => {
    const at = new Territory(world);
    at.seek(payload.years);
    return { owner: at.owner, spots: new Map(labelSpots(world, at.owner, payload.realms.length).map((s) => [s.realm, s])) };
  }, [world, payload]);
  const here = picked === null ? 0 : rooms.owner[picked] ?? 0;
  const hidden = secrets ? null : hiddenRooms(payload, world);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (here > 0) list.current?.querySelector(`[data-room="${here}"]`)?.scrollIntoView({ block: "nearest" }); }, [here]);
  const seen = payload.finds.filter((f) => secrets || f.kind === "Room"), loose = seen.filter((f) => !rooms.owner[f.tile]);
  return (
    <div ref={list} className="world-surface__scroll world-surface__tile">
      <h3>{payload.plan?.name}{payload.plan && <Marks kind="building" name={payload.plan.name} payload={payload} keeper={keeper} />}</h3>
      <ol className="world-rooms">
        {payload.realms.map((r, i) => {
          const spot = rooms.spots.get(i + 1);
          // One fallen in is no room any more.
          return spot && !hidden?.has(i + 1) && (
            <li key={i} data-room={i + 1} className={here === i + 1 ? "world-rooms__here" : undefined}>
              <button type="button" className="world-rooms__name" onClick={() => onTile(spot.tile)}>
                <b style={{ borderColor: realmColor(mode, r.color).band }}>{i + 1}</b><span>{r.name}</span><span className="world-surface__when">{Math.round(spot.tiles * ROW * (world.tileKm * 1000) ** 2).toLocaleString("en-US")} m²</span>
              </button>
              {seen.filter((f) => rooms.owner[f.tile] === i + 1).map((f, j) => (f.kind === "Room" ? <p key={j}>{f.text}</p> : <Thing key={j} f={f} />))}
            </li>
          );
        })}
      </ol>
      {loose.length > 0 && <section><h4>Elsewhere</h4>{loose.map((f, j) => <Thing key={j} f={f} />)}</section>}
    </div>
  );
});

const LONGEST = 8, FINDS = 12;

/** The map itself, while no tile is picked: how much of it is land, its landmasses, and its longest rivers. */
const WorldFacts = memo(function WorldFacts({ payload, title, year, keeper, onShow }: { payload: HexMapPayload; title: string; year: number; keeper?: Keeper; onShow(tile: number): void }) {
  const world = hexWorld(payload);
  const { tileKm } = world;
  const facts = useMemo(() => {
    let land = 0, peak = -1, feeds = 0;
    for (let t = 0; t < world.tiles; t++) {
      if (world.biome[t] <= LAKE) continue;
      land++;
      feeds += world.feeds[t];
      if (peak < 0 || world.elevation[t] > world.elevation[peak]) peak = t;
    }
    return { land, peak, feeds };
  }, [world]);
  const rivers = useMemo(() => [...payload.rivers].sort((a, b) => b.path.length - a.path.length).slice(0, LONGEST), [payload.rivers]);
  const finds = payload.finds.filter((x) => found(x, year, payload.years));
  const area = (tiles: number) => `${rounded(tiles * ROW * tileKm * tileKm)} km²`, town = !!payload.town;
  const pin = (kind: KeptKind, name: string) => <Marks kind={kind} name={name} payload={payload} keeper={keeper} small />;
  const places = payload.places.filter((p) => !town || placeStands(p, year, payload.years));
  return (
    <div className="world-surface__scroll world-surface__tile">
      <h3>{title}{town && <Marks kind="settlement" name={payload.town!.name} payload={payload} keeper={keeper} />}</h3>
      <dl>
        <div><dt>Land</dt><dd>{Math.round((100 * facts.land) / Math.max(1, world.tiles))}%, {area(facts.land)}</dd></div>
        <div><dt>Size</dt><dd>{rounded(world.cols * tileKm)} by {rounded(world.rows * ROW * tileKm)} km</dd></div>
        {facts.peak >= 0 && <div><dt>Highest point</dt><dd>{world.elevation[facts.peak].toLocaleString("en-US")} m</dd></div>}
        {!town && <div><dt>Feeds</dt><dd>{rounded(facts.feeds)} people</dd></div>}
      </dl>
      {places.length > 0 && <section><h4>{town ? "Landmarks" : "Your places"}</h4><ol>{places.map((p, i) => <Row key={i} aside={!town && pin("place", p.name)} name={p.name} when={p.from === null && p.to === null ? "" : `${p.from ?? "start"} to ${p.to ?? "now"}`} onClick={() => onShow(p.tile)} />)}</ol></section>}
      {payload.atKm && finds.length > 0 && <section><h4>Finds</h4><ol>{finds.slice(0, FINDS).map((x, i) => <Row key={i} aside={pin("find", x.name)} mark={<FindGlyph kind={x.kind} />} name={x.name} when={x.kind} onClick={() => onShow(x.tile)} />)}</ol></section>}
      {!town && payload.lands.length > 0 && <section><h4>Landmasses</h4><ol>{oneOfEach(payload.lands).slice(0, LONGEST).map((l, i) => <Row key={i} aside={pin("landmass", l.name)} name={l.name} when={area(l.tiles)} onClick={() => onShow(l.tile)} />)}</ol></section>}
      {rivers.length > 0 && <section><h4>Longest rivers</h4><ol>{rivers.map((r, i) => <Row key={i} aside={pin("river", r.name)} name={r.name} when={`${rounded(r.path.length * tileKm)} km`} onClick={() => onShow(r.path[Math.floor(r.path.length / 2)])} />)}</ol></section>}
    </div>
  );
});

/** Three figures, written out: 1,240,000. */
export const rounded = (v: number): string => Number(v.toPrecision(3)).toLocaleString("en-US");

/** A count at each census over the years, and where this year stands. */
export function Growth({ of: counts, what, every, years, year }: { of: ArrayLike<number>; what: string; every: number; years: number; year: number }) {
  const all = Array.from(counts), most = all.reduce((a, b) => Math.max(a, b), 0);
  if (most <= 0 || years <= 0) return null;
  const x = (y: number) => (280 * y) / years, y = (n: number) => 46 - (42 * n) / most;
  const line = all.map((n, i) => `${i ? "L" : "M"}${x(Math.min(years, i * every)).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  return (
    <svg className="world-surface__growth" viewBox="0 0 280 48" preserveAspectRatio="none" role="img" aria-label={`${what} over the years, ${Math.round(most).toLocaleString("en-US")} at most`}>
      <path className="world-surface__growth-fill" d={`${line}L${x(Math.min(years, (all.length - 1) * every)).toFixed(1)} 46L0 46Z`} />
      <path className="world-surface__growth-line" d={line} />
      <path className="world-surface__growth-now" d={`M${x(year).toFixed(1)} 0V48`} />
    </svg>
  );
}
