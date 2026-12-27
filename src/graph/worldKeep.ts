// [[B1]] obsidianBet; tree/specs/computation/worldbuilding-pack.md § The vault and the map: what is kept from a world, as the
// note it becomes. The story is written once, as it was seen; from then on the note is its author's.
import type { HexMapEvent, HexMapPayload } from "./chartValue";
import type { KeptThing } from "./nodes/world";

export type KeptKind = KeptThing["kind"];

const link = (name: string): string => `[[${name}]]`;
const years = (from: number, to: number | null, open = "still standing"): string => `${from} to ${to ?? open}`;
const list = (title: string, lines: string[]): string => (lines.length ? `## ${title}\n\n${lines.map((l) => `- ${l}`).join("\n")}\n` : "");

/** Every name in a sentence that has a note or could have one, as a link, the longest first so no name is cut from another. */
function linked(text: string, p: HexMapPayload, but: string): string {
  const names = [...new Set([...p.realms, ...p.settlements, ...p.finds, ...(p.faiths ?? [])].map((x) => x.name))]
    .filter((n) => n !== but && text.includes(n)).sort((a, b) => b.length - a.length);
  if (!names.length) return text;
  const any = new RegExp(`(?<![\\p{L}\\p{N}])(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return text.replace(any, (n) => link(n));
}

const told = (e: HexMapEvent, p: HexMapPayload, but: string): string => `**${e.year}** ${linked(e.text, p, but)}`;

/** A short name for an event's note: its year and its sentence, as far as a file name should go. */
export function eventName(e: HexMapEvent): string {
  const words = e.text.replace(/[.:?*"<>|/\\]/g, "").split(" ");
  let name = String(e.year);
  for (const w of words) { if ((name + w).length > 60) break; name += ` ${w}`; }
  return name.replace(/[,;\s]+$/, "");
}

/** What a thing is known by, whatever it is called: the name it was made with, an event's own sentence, and a building with its
 *  town, since every town has a market square. */
export function keptAs(kind: KeptKind, name: string, world: HexMapPayload, of = ""): string {
  if (kind === "building") return `${name}, ${of || "inside"}`;
  if (kind === "event") return world.events.find((e) => eventName(e) === name)?.text ?? name;
  return kind === "realm" || kind === "settlement" || kind === "river" || kind === "landmass" || kind === "faith" ? world.made?.[name] ?? name : name;
}

/** What a kept thing is called on the map now. */
export function keptName(k: KeptThing, world: HexMapPayload): string {
  if (k.kind === "event") { const e = world.events.find((x) => x.text === k.made); return e ? eventName(e) : k.name; }
  if (k.kind === "building" || k.made === undefined) return k.name;
  return Object.entries(world.made ?? {}).find(([, made]) => made === k.made)?.[0] ?? k.made;
}

/** A thing on a map as it is kept in a year: `world` is the whole world's map, `here` the one on screen (a building's
 *  plan); null where there is no such thing. `of` is the town a building is in. */
export function keepThing(kind: KeptKind, name: string, world: HexMapPayload, year: number, here: HexMapPayload = world, of = "", tile?: number): KeptThing | null {
  const thing = asKept(kind, name, world, year, here, of, tile);
  return thing && { ...thing, made: keptAs(kind, name, world, of) };
}

function asKept(kind: KeptKind, name: string, world: HexMapPayload, year: number, here: HexMapPayload, of: string, tile?: number): KeptThing | null {
  const upTo = (e: HexMapEvent) => e.year <= year;
  switch (kind) {
    case "realm": {
      const i = world.realms.findIndex((r) => r.name === name);
      if (i < 0) return null;
      const r = world.realms[i], seat = r.seats[0] && world.settlements.find((s) => s.tile === r.seats[0][1]);
      const fallen = r.fallen !== null && r.fallen <= year ? r.fallen : null;
      const text = [
        `${name} began in ${r.founded}${seat ? ` at ${link(seat.name)}` : ""}${fallen === null ? "" : ` and ended in ${fallen}`}.\n`,
        list("Rulers", r.rulers.filter((x) => x.from <= year).map((x) => `${years(x.from, x.to !== null && x.to <= year ? x.to : null, "now")}: ${link(x.name)}${x.to !== null && x.to <= year && x.end ? `. ${x.end}` : ""}`)),
        list("What happened", world.events.filter((e) => upTo(e) && (e.realm === i + 1 || e.other === i + 1)).map((e) => told(e, world, name))),
        list("Left behind", world.finds.filter((x) => x.since <= year && x.text.includes(name)).map((x) => `${link(x.name)}, a ${x.kind.toLowerCase()}`)),
      ].filter(Boolean).join("\n");
      return { kind, name, tile: r.seats[0]?.[1], year: r.founded, text };
    }
    case "settlement": {
      const s = world.settlements.find((x) => x.name === name) ?? here.settlements.find((x) => x.name === name);
      if (!s) return null;
      const onWorld = world.settlements.includes(s);
      const seats = onWorld ? world.realms.filter((r) => r.seats.some(([y, t]) => t === s.tile && y <= year)) : [];
      const people = s.people[Math.floor(year / Math.max(1, world.censusEvery))] ?? 0;
      const text = [
        `${name} was founded in ${s.founded}${s.abandoned !== null && s.abandoned <= year ? ` and left in ${s.abandoned}` : people > 0 ? `, and ${people.toLocaleString("en-US")} people live there in ${year}` : ""}.${s.harbor ? " It has a harbor." : ""}${seats.length ? ` It has been the seat of ${seats.map((r) => link(r.name)).join(" and ")}.` : ""}\n`,
        list("What happened", world.events.filter((e) => upTo(e) && onWorld && (e.tile === s.tile || e.text.includes(name))).map((e) => told(e, world, name))),
        list("Nearby", world.finds.filter((x) => x.since <= year && x.text.includes(name)).map((x) => `${link(x.name)}, a ${x.kind.toLowerCase()}`)),
      ].filter(Boolean).join("\n");
      // A village is on its province's map alone; kept, it is a town of the world, where it stands.
      const spot = onWorld ? s.tile : tile;
      return { kind, name, ...(spot !== undefined ? { tile: spot } : {}), year: s.founded, text };
    }
    case "ruler": {
      const r = world.realms.find((x) => x.rulers.some((q) => q.name === name));
      const x = r?.rulers.find((q) => q.name === name);
      if (!r || !x) return null;
      const over = x.to !== null && x.to <= year;
      const reign = world.events.filter((e) => upTo(e) && e.year >= x.from && e.year <= (x.to ?? year) && [e.realm, e.other].includes(world.realms.indexOf(r) + 1));
      const text = [`${name} ruled ${link(r.name)} from ${x.from}${over ? ` to ${x.to}. ${x.end}.` : `, and rules it still in ${year}.`}\n`, list("In those years", reign.map((e) => told(e, world, name)))].filter(Boolean).join("\n");
      return { kind, name, of: r.name, year: x.from, text };
    }
    case "find": {
      const x = world.finds.find((q) => q.name === name);
      return x ? { kind, name, tile: x.tile, year: x.since, text: `${linked(x.text, world, name)}\n` } : null;
    }
    case "quest": {
      const q = world.quests?.find((x) => x.name === name);
      if (!q) return null;
      const at = world.settlements.find((s) => s.tile === q.tile);
      const text = [
        `${linked(q.text, world, name)}\n`,
        `${q.giver} asks it${at ? ` at ${link(at.name)}` : ""}.${q.about ? ` It leads to ${link(q.about)}.` : ""}${q.reward ? ` The reward: ${q.reward.replace(/\.$/, "")}.` : ""}\n`,
      ].filter(Boolean).join("\n");
      const facts = { giver: q.giver, reward: q.reward, text: q.text, against: q.against, otherwise: q.otherwise, secret: q.secret, from: q.from, ...(q.about ? { goal: link(q.about) } : {}), ...(q.to !== null && q.to <= year ? { to: q.to } : {}) };
      return { kind, name, tile: q.tile, year: q.from, facts, text };
    }
    case "faith": {
      const i = (world.faiths ?? []).findIndex((x) => x.name === name);
      const x = world.faiths?.[i];
      if (!x) return null;
      const at = x.tile === null ? undefined : world.settlements.find((s) => s.tile === x.tile);
      const people = x.people[Math.floor(year / Math.max(1, world.censusEvery))] ?? 0, gone = x.faded !== null && x.faded <= year;
      const from = x.parent > 0 ? world.faiths![x.parent - 1] : undefined;
      const text = [
        `${name} began in ${x.founded}${at ? ` at ${link(at.name)}` : ""}${x.founder ? ` with ${x.founder}` : ""}${from ? `, and broke from ${link(from.name)}` : ""}.${x.god ? ` It holds ${x.god} sacred.` : ""}${gone ? ` It was gone by ${x.faded}.` : people > 0 ? ` In ${year} it has ${people.toLocaleString("en-US")} believers.` : ""}\n`,
        list("What it asks", x.creed),
        list("What happened", world.events.filter((e) => upTo(e) && e.text.includes(name)).map((e) => told(e, world, name))),
        list("Broke from it", world.faiths!.filter((q) => q.parent === i + 1 && q.founded <= year).map((q) => `${link(q.name)} in ${q.founded}`)),
      ].filter(Boolean).join("\n");
      const facts = { founder: x.founder, "holds sacred": x.god, creed: x.creed.join(" \u00b7 "), ...(from ? { "broke from": link(from.name) } : {}), ...(at ? { "holy place": link(at.name) } : {}), ...(gone ? { faded: x.faded! } : {}) };
      return { kind, name, ...(x.tile !== null ? { tile: x.tile } : {}), year: x.founded, facts, text };
    }
    case "event": {
      const e = world.events.find((q) => eventName(q) === name);
      return e ? { kind, name, ...(e.tile !== null ? { tile: e.tile } : {}), year: e.year, event: e.kind, ...(e.realm > 0 ? { of: world.realms[e.realm - 1].name } : {}), text: `${linked(e.text, world, name)}\n` } : null;
    }
    case "building": {
      if (!here.plan) return null;
      const room = new Map<number, number>();
      const owner = atob(here.changeTile), realms = atob(here.changeRealm);
      const at = (s: string, i: number, n: number) => { let v = 0; for (let b = 0; b < n; b++) v |= s.charCodeAt(i * n + b) << (8 * b); return v >>> 0; };
      for (let i = 0; i < owner.length / 4; i++) { const r = at(realms, i, 2); if (r > 0) room.set(at(owner, i, 4), r); }
      const line = (x: HexMapPayload["finds"][number]) => `**${room.get(x.tile) ? `${room.get(x.tile)}. ` : ""}${x.name}.** ${x.text}`;
      const rooms = here.finds.filter((x) => x.kind === "Room"), rest = here.finds.filter((x) => x.kind !== "Room");
      const floor = here.plan.floors.length > 1 ? `, ${here.plan.floors[here.plan.floor].toLowerCase()}` : "";
      const text = [
        `${of ? `In ${link(of)}, a` : "A"} ${here.plan.kind.toLowerCase()}${floor}, as it is in ${year}.\n`,
        ...rooms.map((x) => `${line(x)}\n`),
        list("What isn't plain to see", rest.map((x) => `${line(x)} (${x.kind.toLowerCase()})`)),
      ].filter(Boolean).join("\n");
      return { kind, name, ...(tile !== undefined ? { tile } : {}), year, of, text };
    }
    default: return { kind, name, ...(tile !== undefined ? { tile } : {}), text: "" };
  }
}
