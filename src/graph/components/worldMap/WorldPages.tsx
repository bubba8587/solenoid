// [[A1]] visualGraphCalculator: a page for a realm, a town and a faith, in the World surface's side panel: what its history
// comes to, each name in it a way to another page, year or place.
import { memo, useMemo, useState, type ReactNode } from "react";
import type { HexMapEvent, HexMapFaith, HexMapPayload, HexMapRuler } from "../../chartValue";
import { Arms } from "./Arms";
import { eventsBy, hexWorld, holdings, seatAt, stands, townStands, ROW } from "./hexMapData";
import { realmColor, type MapMode } from "./hexMapPalette";
import { FindGlyph, peopleText } from "./HexMapView";
import { EditableName, type WorldNames, type WorldNotes } from "./EditableName";
import { Marks, type Keeper } from "./Keep";
import { eventName } from "../../worldKeep";
import { MARKED, eventColor } from "./YearScrubber";
import { Growth, Link, Row, WaysIn, rounded, type PanelWays } from "./WorldPanels";
import { tileName, type WayIn } from "./worldLevels";
import { FaithSign } from "./FaithSign";
import { branches, eventsOfFaith, faithAt, faithStands, heldBy, realmFaiths } from "./worldFaiths";
import { questsIn } from "./worldQuests";
import { eventsOfRealm, eventsOfTown, findsOfRealm, rulerIn, townsOf, worldStory } from "./worldStory";

export type Page = { kind: "realm"; realm: number } | { kind: "town"; at: number } | { kind: "faith"; faith: number };

interface PageProps { payload: HexMapPayload; year: number; mode: MapMode; names?: WorldNames; notes?: WorldNotes; keeper?: Keeper; ways: readonly WayIn[]; refused: string | null; go: PanelWays; onEvent(e: HexMapEvent): void }

const TOWNS = 12, EVENTS = 12;

/** The events that turned things, as many as fit, round the year on the map. */
function Events({ title = "Wars and events", payload, events, year, mode, keeper, onEvent, onAll }: { title?: string; payload: HexMapPayload; keeper?: Keeper; events: readonly HexMapEvent[]; year: number; mode: MapMode; onEvent(e: HexMapEvent): void; onAll?(): void }) {
  const big = events.filter((e) => e.own || e.kind === "Founding" || MARKED.some((m) => m.kind === e.kind));
  const pool = big.length >= 4 ? big : events, from = Math.max(0, Math.min(pool.length - EVENTS, eventsBy(pool, year) - EVENTS + 4));
  if (events.length === 0) return null;
  return (
    <section>
      <h4>{title}</h4>
      <ol>
        {pool.slice(from, from + EVENTS).map((e, i) => (
          <li key={i} className="world-surface__row">
            <button type="button" className={`world-page__event${e.year > year ? " world-surface__event--ahead" : ""}`} onClick={() => onEvent(e)}>
              <span className="world-surface__when">{e.year}</span>
              <i style={{ background: eventColor(e.kind) ?? (payload.realms[e.realm - 1] ? realmColor(mode, payload.realms[e.realm - 1].color).band : "var(--border-strong)") }} title={e.kind} />
              <span>{e.text}</span>
            </button>
            <Marks kind="event" name={eventName(e)} payload={payload} keeper={keeper} small />
          </li>
        ))}
      </ol>
      {onAll && events.length > EVENTS && <button type="button" className="world-note world-note--place" onClick={onAll}>All {events.length} in the Chronicle</button>}
    </section>
  );
}

const fact = (name: string, value: ReactNode) => value !== undefined && value !== false && value !== "" && <div><dt>{name}</dt><dd>{value}</dd></div>;

export const RealmPage = memo(function RealmPage({ realm, onChronicle, payload, year, mode, names, notes, keeper, ways, refused, go, onEvent }: PageProps & { realm: number; onChronicle?(realm: number): void }) {
  const r = payload.realms[realm - 1], every = Math.max(1, payload.censusEvery);
  const story = worldStory(payload), c = Math.floor(Math.min(payload.years, year) / every);
  const towns = useMemo(() => townsOf(payload, realm, year), [payload, realm, year]);
  const events = useMemo(() => eventsOfRealm(payload, realm), [payload, realm]);
  const finds = useMemo(() => findsOfRealm(payload, realm), [payload, realm]);
  const faiths = useMemo(() => realmFaiths(payload, year)[realm] ?? [], [payload, realm, year]);
  if (!r) return null;
  const alive = stands(r, year), ruler = alive ? rulerIn(r.rulers, year) : undefined, seat = seatAt(r, year);
  const capital = payload.settlements.findIndex((s) => s.tile === seat && townStands(s, year));
  const people = story.people[realm], tiles = story.tiles[realm], peopled = people.some((n) => n > 0);
  return (
    <div className="world-surface__scroll world-surface__tile">
      <header className="world-page__head">
        <Arms name={r.name} color={r.color} size={52} />
        <div>
          <h3><EditableName key={realm} what="realm" name={r.name} names={names} /></h3>
          <p>{r.founded} to {r.fallen ?? "now"}{!alive && (year < r.founded ? ", not yet founded" : ", fallen")}</p>
        </div>
        <Marks payload={payload} kind="realm" name={r.name} tile={seat ?? 0} notes={notes} keeper={keeper} />
      </header>
      <WaysIn ways={ways} refused={refused} onIn={go.onIn} />
      <dl>
        {fact("Ruler", ruler?.name)}
        {fact("Capital", alive && capital >= 0 && <Link onClick={() => go.onTown(capital)}>{payload.settlements[capital].name}</Link>)}
        {fact(faiths.length > 1 ? "Faiths" : "Faith", alive && payload.faiths && faiths.length > 0 && faiths.filter((x, i) => i === 0 || x.share >= 0.1).slice(0, 3).map((x) => (
          <span key={x.faith} className="world-page__faith"><Link onClick={() => go.onFaith(x.faith)}><FaithSign faiths={payload.faiths!} faith={x.faith} mode={mode} />{payload.faiths![x.faith - 1]?.name}</Link>{percent(x.share)}</span>
        )))}
        {fact("People", alive && peopled && rounded(people[c]))}
        {fact("Land", alive && `${rounded(tiles[c] * ROW * payload.tileKm ** 2)} km²`)}
      </dl>
      <Growth of={peopled ? people : tiles} what={peopled ? "People" : "Land"} every={every} years={payload.years} year={year} />
      <Rulers payload={payload} keeper={keeper} rulers={r.rulers} now={ruler} onYear={go.onYear} />
      {towns.length > 0 && (
        <section>
          <h4>{towns.length === 1 ? "1 settlement" : `${towns.length} settlements`}</h4>
          <ol>{towns.slice(0, TOWNS).map((s) => <Row key={s.tile} aside={<Marks kind="settlement" name={s.name} payload={payload} keeper={keeper} small />} name={s.name} when={peopleText(s, payload, year) ?? ""} onClick={() => go.onTown(payload.settlements.indexOf(s))} />)}</ol>
          {towns.length > TOWNS && <p className="world-surface__none">And {towns.length - TOWNS} smaller</p>}
        </section>
      )}
      <Events payload={payload} keeper={keeper} events={events} year={year} mode={mode} onEvent={onEvent} onAll={onChronicle && (() => onChronicle(realm))} />
      {finds.length > 0 && <section><h4>Left to find</h4><ol>{finds.map((f, i) => <Row key={i} aside={<Marks kind="find" name={f.name} payload={payload} keeper={keeper} small />} mark={<FindGlyph kind={f.kind} />} name={f.name} when={`${f.since}`} onClick={() => go.onTile(f.tile)} />)}</ol></section>}
    </div>
  );
});

const REIGNS = 7;

/** Who ruled, one after another: those about the one on the throne, and the whole line when asked for. */
function Rulers({ payload, keeper, rulers, now, onYear }: { payload: HexMapPayload; keeper?: Keeper; rulers: readonly HexMapRuler[]; now: HexMapRuler | undefined; onYear(year: number): void }) {
  const [all, setAll] = useState(false);
  const from = all ? 0 : Math.max(0, Math.min(rulers.length - REIGNS, (now ? rulers.indexOf(now) : rulers.length) - 3));
  if (rulers.length === 0) return null;
  return (
    <section>
      <h4>Rulers</h4>
      <ol>{rulers.slice(from, all ? undefined : from + REIGNS).map((x) => <Row key={x.from} aside={<Marks kind="ruler" name={x.name} payload={payload} keeper={keeper} small />} now={x === now} name={<>{x.name}{x.end && <small>{x.end}</small>}</>} when={`${x.from} to ${x.to ?? "now"}`} onClick={() => onYear(x.from)} />)}</ol>
      {rulers.length > REIGNS && !all && <button type="button" className="world-note world-note--place" onClick={() => setAll(true)}>All {rulers.length} Rulers</button>}
    </section>
  );
}

export const TownPage = memo(function TownPage({ at, payload, year, mode, names, notes, keeper, ways, refused, go, onEvent }: PageProps & { at: number }) {
  const s = payload.settlements[at], world = hexWorld(payload);
  const held = useMemo(() => (s ? holdings(world, s.tile).filter((h) => (h.to ?? Infinity) > s.founded && h.from < (s.abandoned ?? Infinity)) : []), [world, s]);
  const events = useMemo(() => (s ? eventsOfTown(payload, s) : []), [payload, s]);
  if (!s) return null;
  const standing = townStands(s, year), finds = payload.finds.filter((f) => f.tile === s.tile && f.since <= year);
  const asked = questsIn(payload, year).filter((q) => q.tile === s.tile);
  const faith = payload.faiths ? faithAt(payload, s.tile, year) : 0, holder = worldStory(payload).holder(s.tile, year), realm = payload.realms[holder - 1];
  return (
    <div className="world-surface__scroll world-surface__tile">
      <header className="world-page__head">
        <div>
          <h3><EditableName key={at} what="settlement" name={s.name} names={names} /></h3>
          <p>{s.founded} to {s.abandoned ?? "now"}{!standing && (year < s.founded ? ", not yet founded" : ", empty")}</p>
        </div>
        <Marks payload={payload} kind="settlement" name={s.name} tile={s.tile} notes={notes} keeper={keeper} />
      </header>
      <WaysIn ways={ways} refused={refused} onIn={go.onIn} />
      <div className="world-panel__asides">
        <button type="button" className="world-note" onClick={() => go.onTile(s.tile)}>Show on Map</button>
        {go.onFar && <button type="button" className="world-note" title="The way from here to another tile" onClick={() => go.onFar?.(s.tile)}>How Far...</button>}
      </div>
      <dl>
        {fact("People", standing && (peopleText(s, payload, year) ?? "Not yet counted"))}
        {fact("Realm", standing && realm && <Link onClick={() => go.onRealm(holder)}><Arms name={realm.name} color={realm.color} size={16} />{realm.name}</Link>)}
        {fact("Faith", standing && faith > 0 && payload.faiths && <Link onClick={() => go.onFaith(faith)}><FaithSign faiths={payload.faiths} faith={faith} mode={mode} />{payload.faiths[faith - 1]?.name}</Link>)}
        {fact("Harbor", s.harbor && "Yes")}
        {fact("Goods", payload.goodNames[world.goods[s.tile]])}
      </dl>
      <Growth of={s.people} what="People" every={payload.censusEvery} years={payload.years} year={year} />
      {asked.length > 0 && <section><h4>Asked here</h4><ol>{asked.map((q) => <Row key={q.name} aside={<Marks kind="quest" name={q.name} payload={payload} keeper={keeper} small />} name={<>{q.name}<small>{q.giver}</small></>} when="" onClick={() => go.onQuest(q.name)} />)}</ol></section>}
      <Capitals payload={payload} tile={s.tile} onRealm={go.onRealm} />
      {held.length > 0 && (
        <section>
          <h4>Held by</h4>
          <ol>{held.map((h) => { const r = payload.realms[h.realm - 1]; return r && <Row key={h.from} mark={<Arms name={r.name} color={r.color} size={16} />} name={r.name} when={`${h.from} to ${h.to ?? "now"}`} now={h.from <= year && (h.to === null || h.to > year)} onClick={() => go.onRealm(h.realm)} />; })}</ol>
        </section>
      )}
      <Events payload={payload} keeper={keeper} events={events} year={year} mode={mode} onEvent={onEvent} />
      {finds.length > 0 && <section><h4>Left to find</h4><ol>{finds.map((f, i) => <Row key={i} aside={<Marks kind="find" name={f.name} payload={payload} keeper={keeper} small />} mark={<FindGlyph kind={f.kind} />} name={f.name} when={`${f.since}`} onClick={() => go.onTile(f.tile)} />)}</ol></section>}
    </div>
  );
});

const percent = (share: number): string => (share < 0.995 ? `${Math.max(1, Math.round(share * 100))}%` : "");

export const FaithPage = memo(function FaithPage({ faith, onLayer, payload, year, mode, notes, keeper, go, onEvent }: Omit<PageProps, "names" | "ways" | "refused"> & { faith: number; /** Shows where it is kept. */ onLayer?(): void }) {
  const faiths = payload.faiths ?? NONE, f = faiths[faith - 1];
  const held = useMemo(() => heldBy(payload, faith, year), [payload, faith, year]);
  const events = useMemo(() => eventsOfFaith(payload, faith), [payload, faith]);
  if (!f) return null;
  const alive = faithStands(f, year), from = faiths[f.parent - 1], young = branches(faiths, faith), people = f.people[Math.floor(Math.min(payload.years, year) / Math.max(1, payload.censusEvery))] ?? 0;
  const holy = f.tile, town = payload.settlements.find((s) => s.tile === f.tile && townStands(s, year)) ?? payload.settlements.find((s) => s.tile === f.tile);
  const named = (i: number) => <Row key={i} mark={<FaithSign faiths={faiths} faith={i} mode={mode} />} aside={<Marks kind="faith" name={faiths[i - 1].name} payload={payload} keeper={keeper} small />} name={faiths[i - 1].name} when={`${faiths[i - 1].founded} to ${faiths[i - 1].faded ?? "now"}`} onClick={() => go.onFaith(i)} />;
  return (
    <div className="world-surface__scroll world-surface__tile">
      <header className="world-page__head">
        <FaithSign faiths={faiths} faith={faith} mode={mode} size={48} />
        <div>
          <h3>{f.name}</h3>
          <p>{f.founded} to {f.faded ?? "now"}{!alive && (year < f.founded ? ", not yet preached" : ", forgotten")}</p>
        </div>
        <Marks payload={payload} kind="faith" name={f.name} tile={f.tile ?? undefined} notes={notes} keeper={keeper} />
      </header>
      {onLayer && <div className="world-panel__asides"><button type="button" className="world-note" title="The map by what is believed" onClick={onLayer}>Show on Map</button></div>}
      <dl>
        {fact("God", f.god)}
        {fact("Founder", f.founder)}
        {fact("Holy place", holy !== null && <Link onClick={() => go.onTile(holy)}>{town?.name ?? tileName(payload, holy, year)}</Link>)}
        {fact("Broke from", from && <Link onClick={() => go.onFaith(f.parent)}><FaithSign faiths={faiths} faith={f.parent} mode={mode} />{from.name}</Link>)}
        {fact("Believers", alive && people > 0 && rounded(people))}
      </dl>
      <Growth of={f.people} what="Believers" every={payload.censusEvery} years={payload.years} year={year} />
      {f.creed.length > 0 && <section><h4>Creed</h4><ul className="world-creed">{f.creed.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
      {young.length > 0 && <section><h4>Broke from it</h4><ol>{young.map(named)}</ol></section>}
      {held.realms.length > 0 && (
        <section>
          <h4>{held.realms.length === 1 ? "1 realm" : `${held.realms.length} realms`}</h4>
          <ol>{held.realms.map(({ realm, share }) => <Row key={realm} mark={<Arms name={payload.realms[realm - 1].name} color={payload.realms[realm - 1].color} size={16} />} aside={<Marks kind="realm" name={payload.realms[realm - 1].name} payload={payload} keeper={keeper} small />} name={payload.realms[realm - 1].name} when={percent(share)} onClick={() => go.onRealm(realm)} />)}</ol>
        </section>
      )}
      {held.towns.length > 0 && (
        <section>
          <h4>{held.towns.length === 1 ? "1 settlement" : `${held.towns.length} settlements`}</h4>
          <ol>{held.towns.slice(0, TOWNS).map((i) => <Row key={i} aside={<Marks kind="settlement" name={payload.settlements[i].name} payload={payload} keeper={keeper} small />} name={payload.settlements[i].name} when={peopleText(payload.settlements[i], payload, year) ?? ""} onClick={() => go.onTown(i)} />)}</ol>
          {held.towns.length > TOWNS && <p className="world-surface__none">And {held.towns.length - TOWNS} smaller</p>}
        </section>
      )}
      <Events title="What happened" payload={payload} keeper={keeper} events={events} year={year} mode={mode} onEvent={onEvent} />
    </div>
  );
});
const NONE: readonly HexMapFaith[] = [];

/** The realms ruled from a tile, each from the year it was. */
function Capitals({ payload, tile, onRealm }: { payload: HexMapPayload; tile: number; onRealm(realm: number): void }) {
  const of = payload.realms.flatMap((r, i) => { const seat = r.seats.find(([, t]) => t === tile); return seat ? [{ r, realm: i + 1, from: seat[0] }] : []; });
  return of.length > 0 && <section><h4>Capital of</h4><ol>{of.map(({ r, realm, from }) => <Row key={realm} mark={<Arms name={r.name} color={r.color} size={16} />} name={r.name} when={`From ${from}`} onClick={() => onRealm(realm)} />)}</ol></section>;
}
