// [[A1]] visualGraphCalculator: what stands beside the map on the World surface: the chronicle, a pressed tile, and the
// world itself while none is.
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { HexMapEvent, HexMapPayload, HexMapSettlement } from "../../chartValue";
import { eventsBy, hexWorld, holdings, landOf, riverOf, townStands, LAKE, ROW, type Holding } from "./hexMapData";
import { realmColor, type MapMode } from "./hexMapPalette";
import { FindGlyph, peopleText, tileFacts } from "./HexMapView";
import { EditableName, NoteButton, type NotedKind, type WorldNames, type WorldNotes } from "./EditableName";
import { found, leadOf } from "./findMarks";
import { OWN, eventColor } from "./YearScrubber";

/** The filter's choice of the author's own events alone. */
const MINE = -1;

/** What happened, a line an event, rolling along with the year; one pressed goes to its year and place. */
export const Chronicle = memo(function Chronicle({ payload, year, mode, onJump }: { payload: HexMapPayload; year: number; mode: MapMode; onJump(e: HexMapEvent): void }) {
  const scroll = useRef<HTMLDivElement>(null);
  const reading = useRef(false);
  const [realm, setRealm] = useState(0);
  const events = useMemo(() => (realm === 0 ? payload.events : payload.events.filter((e) => (realm === MINE ? e.own : e.realm === realm || e.other === realm))), [payload.events, realm]);
  const anyMine = useMemo(() => payload.events.some((e) => e.own), [payload.events]);
  const last = eventsBy(events, year) - 1;
  const rows = useVirtualizer({ count: events.length, getScrollElement: () => scroll.current, estimateSize: () => 44, overscan: 8 });
  // The list follows the year unless someone is in it, reading.
  useEffect(() => { if (!reading.current && events.length > 0) rows.scrollToIndex(Math.max(0, last), { align: "center" }); }, [last, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const named = useMemo(() => payload.realms.map((r, i) => ({ r, i: i + 1 })).sort((a, b) => a.r.name.localeCompare(b.r.name)), [payload.realms]);
  return (
    <>
      <select className="sol-rules__select world-surface__select world-surface__filter" aria-label="Realm" value={realm} onChange={(e) => setRealm(Number(e.target.value))}>
        <option value={0}>All realms</option>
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
              <button key={v.key} ref={rows.measureElement} data-index={v.index} type="button"
                className={`world-surface__event${v.index > last ? " world-surface__event--ahead" : ""}${v.index === last ? " world-surface__event--now" : ""}`}
                style={{ transform: `translateY(${v.start}px)` }} aria-current={v.index === last || undefined} onClick={() => onJump(e)}>
                <span className="world-surface__when">{e.year}</span>
                <b title={e.own ? OWN : undefined}>{e.own && <span className="world-surface__own" />}</b>
                <i style={{ background: color }} title={e.kind} />
                <span className="world-surface__what">{e.text}</span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
});

/** A pressed tile: its land, its town, and everyone who has held it. The names on it are the author's to change. */
export const TilePanel = memo(function TilePanel({ payload, tile, year, title, mode, names, notes, onRow, onGoIn, refused, onShow, onYear }: {
  payload: HexMapPayload; tile: number | null; year: number; title: string; mode: MapMode; names?: WorldNames; notes?: WorldNotes;
  /** Opens a tile's own row of the world's tables. */
  onRow?(tile: number): void;
  /** Opens the map inside a tile, where there is a way to, and why the last try at this one didn't. */
  onGoIn?(tile: number): void; refused?: string | null; onShow(tile: number): void; onYear(year: number): void;
}) {
  const world = hexWorld(payload);
  const rivers = useMemo(() => riverOf(payload), [payload]);
  const lands = useMemo(() => landOf(payload), [payload]);
  const held = useMemo(() => (tile === null ? [] : holdings(world, tile)), [world, tile]);
  if (tile === null || tile >= world.tiles) return <WorldFacts payload={payload} title={title} year={year} onShow={onShow} />;
  const holds = (h: Holding) => h.from <= year && (h.to === null || h.to > year);
  const owner = held.find(holds)?.realm ?? 0;
  const f = tileFacts(payload, world, rivers, tile, year, owner);
  const towns = payload.settlements.filter((s) => s.tile === tile);
  // The one standing this year heads the panel, else the last one there was.
  const main = towns.find((s) => s.name === f.settlement?.name) ?? towns[towns.length - 1];
  const land = payload.lands[lands[tile] - 1];
  const fact = (name: string, value: ReactNode) => value && <div><dt>{name}</dt><dd>{value}</dd></div>;
  const note = (kind: NotedKind, name: string) => <NoteButton payload={payload} kind={kind} name={name} tile={tile} notes={notes} />;
  const people = (s: HexMapSettlement) => (
    <section key={s.founded}>
      {s !== main && <h4><EditableName what="settlement" name={s.name} names={names} />{note("settlement", s.name)}</h4>}
      <dl>
        {townStands(s, year) && fact("People", peopleText(s, payload, year) ?? "Not yet counted")}
        {fact("Founded", String(s.founded))}
        {fact("Abandoned", s.abandoned === null ? undefined : String(s.abandoned))}
        {fact("Harbor", s.harbor && "Yes")}
      </dl>
      <Growth people={s.people} every={payload.censusEvery} years={payload.years} year={year} />
    </section>
  );
  return (
    <div key={tile} className="world-surface__scroll world-surface__tile">
      <h3>{main ? <><EditableName key={main.founded} what="settlement" name={main.name} names={names} />{note("settlement", main.name)}</> : f.places[0]?.name ?? f.finds[0]?.name ?? f.land}</h3>
      {onGoIn && <button type="button" className="world-goin" title="The country round this tile, on a map of its own" onClick={() => onGoIn(tile)}>Go In</button>}
      {onRow && <button type="button" className="world-goin world-goin--row" title="Everything about this tile as a table that opens" onClick={() => onRow(tile)}>Open Row</button>}
      {onGoIn && refused && <p className="world-goin__refused" role="alert">{refused}</p>}
      {main && people(main)}
      <dl>
        {f.realm && fact("Realm", <><i style={{ background: realmColor(mode, f.realm.color).band }} /><EditableName key={owner} what="realm" name={f.realm.name} names={names} />{note("realm", f.realm.name)}</>)}
        {fact("Capital of", f.capitalOf?.name)}
        {f.places.map((p) => <Fragment key={p.name}>{fact("Place", `${p.name}${p.from !== null || p.to !== null ? `, ${p.from ?? "the start"} to ${p.to ?? "the end"}` : ""}`)}</Fragment>)}
        {fact("Land", f.land)}
        {land && fact("Landmass", <><EditableName what="land" name={land.name} names={names} />{note("landmass", land.name)}</>)}
        {f.river && fact("River", <><EditableName what="river" name={f.river} names={names} />{note("river", f.river)}</>)}
        {fact("Elevation", f.height)}
        {fact("Temperature", `${world.temperature[tile]} °C`)}
        {fact("Rainfall", `${world.rainfall[tile].toLocaleString("en-US")} mm a year`)}
        {fact("Feeds", f.feeds && `${f.feeds} people`)}
        {fact("Column, row", `${(tile % world.cols) + 1}, ${Math.floor(tile / world.cols) + 1}`)}
      </dl>
      {f.finds.map((x, i) => {
        const lead = leadOf(payload.finds, x, year, payload.years);
        return (
          <section key={i} className="world-find">
            <h4><span><FindGlyph kind={x.kind} size={14} /> {x.name}</span><span className="world-surface__when">{x.kind}{payload.years > 0 && `, ${x.since}`}</span></h4>
            <p>{x.text}</p>
            {lead && <p>Leads to <button type="button" className="world-find__lead" onClick={() => onShow(lead.tile)}>{lead.name}</button></p>}
          </section>
        );
      })}
      {notes && <button type="button" className="world-note world-note--place" title="A note in your vault that puts a place of yours here" onClick={() => notes.make("place", "", tile)}>New Place Note</button>}
      {towns.filter((s) => s !== main).map(people)}
      {payload.years > 0 && !f.wet && (
        <section>
          <h4>Held by</h4>
          {held.length === 0 && <p className="world-surface__none">Nobody yet</p>}
          <ol>
            {held.map((h) => {
              const r = payload.realms[h.realm - 1];
              return (
                <li key={h.from}>
                  <button type="button" className={`world-surface__holder${holds(h) ? " world-surface__holder--now" : ""}`} onClick={() => onYear(h.from)}>
                    <i style={{ background: r ? realmColor(mode, r.color).band : undefined }} />
                    <span>{r?.name ?? "Unknown"}</span>
                    <span className="world-surface__when">{h.from} to {h.to ?? "now"}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
});

const LONGEST = 8, FINDS = 12;

/** The map itself, while no tile is picked: how much of it is land, its landmasses, and its longest rivers. */
const WorldFacts = memo(function WorldFacts({ payload, title, year, onShow }: { payload: HexMapPayload; title: string; year: number; onShow(tile: number): void }) {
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
  const area = (tiles: number) => `${rounded(tiles * ROW * tileKm * tileKm)} km²`;
  const row = (name: string, value: string, tile: number, key: number) => (
    <li key={key}><button type="button" className="world-surface__holder" onClick={() => onShow(tile)}><span>{name}</span><span className="world-surface__when">{value}</span></button></li>
  );
  return (
    <div className="world-surface__scroll world-surface__tile">
      <h3>{title}</h3>
      <dl>
        <div><dt>Land</dt><dd>{Math.round((100 * facts.land) / Math.max(1, world.tiles))}%, {area(facts.land)}</dd></div>
        <div><dt>Size</dt><dd>{rounded(world.cols * tileKm)} by {rounded(world.rows * ROW * tileKm)} km</dd></div>
        {facts.peak >= 0 && <div><dt>Highest point</dt><dd>{world.elevation[facts.peak].toLocaleString("en-US")} m</dd></div>}
        <div><dt>Feeds</dt><dd>{rounded(facts.feeds)} people</dd></div>
      </dl>
      {payload.places.length > 0 && <section><h4>Your places</h4><ol>{payload.places.map((p, i) => row(p.name, p.from === null && p.to === null ? "" : `${p.from ?? "start"} to ${p.to ?? "end"}`, p.tile, i))}</ol></section>}
      {payload.atKm && finds.length > 0 && <section><h4>Finds</h4><ol>{finds.slice(0, FINDS).map((x, i) => row(x.name, x.kind, x.tile, i))}</ol></section>}
      {payload.lands.length > 0 && <section><h4>Landmasses</h4><ol>{payload.lands.slice(0, LONGEST).map((l, i) => row(l.name, area(l.tiles), l.tile, i))}</ol></section>}
      {rivers.length > 0 && <section><h4>Longest rivers</h4><ol>{rivers.map((r, i) => row(r.name, `${rounded(r.path.length * tileKm)} km`, r.path[Math.floor(r.path.length / 2)], i))}</ol></section>}
    </div>
  );
});

/** Three figures, written out: 1,240,000. */
const rounded = (v: number): string => Number(v.toPrecision(3)).toLocaleString("en-US");

/** A town's people over the years, and where this year stands. */
function Growth({ people, every, years, year }: { people: number[]; every: number; years: number; year: number }) {
  const most = people.reduce((a, b) => Math.max(a, b), 0);
  if (most <= 0 || years <= 0) return null;
  const x = (y: number) => (280 * y) / years, y = (n: number) => 46 - (42 * n) / most;
  const line = people.map((n, i) => `${i ? "L" : "M"}${x(Math.min(years, i * every)).toFixed(1)} ${y(n).toFixed(1)}`).join("");
  return (
    <svg className="world-surface__growth" viewBox="0 0 280 48" preserveAspectRatio="none" role="img" aria-label={`People over the years, ${Math.round(most).toLocaleString("en-US")} at most`}>
      <path className="world-surface__growth-fill" d={`${line}L${x(Math.min(years, (people.length - 1) * every)).toFixed(1)} 46L0 46Z`} />
      <path className="world-surface__growth-line" d={line} />
      <path className="world-surface__growth-now" d={`M${x(year).toFixed(1)} 0V48`} />
    </svg>
  );
}
