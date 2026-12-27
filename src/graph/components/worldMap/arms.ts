// [[A1]] visualGraphCalculator: [[components#The design system]]: a coat of arms for a realm, made from its name and its color by the rules of heraldry:
// one color and one metal, never color on color or metal on metal, a field, one ordinary or division, and a charge. The
// color is the realm's own on the map, so the two are known for each other.
import { oklchToHex } from "../../palette";

type Field = "plain" | "pale" | "fess" | "bend" | "sinister" | "chevron" | "cross" | "saltire" | "chief" | "bordure" | "pall" | "pile"
  | "per pale" | "per fess" | "per bend" | "quarterly" | "barry" | "paly" | "chequy" | "bendy";

export interface Blazon {
  color: string;
  metal: string;
  /** The field is the metal, and what lies on it the color. */
  metalField: boolean;
  field: Field;
  charge: string | null;
  /** In words: "Three gold towers and a chevron on blue". */
  words: string;
}

/** Charges in a box twenty across, about its middle. */
export const CHARGES: Readonly<Record<string, { d: string; many: string }>> = {
  tower: { many: "towers", d: "M-6 9.5V-3H-7.5V-9.5H-4.5V-7H-1.6V-9.5H1.6V-7H4.5V-9.5H7.5V-3H6V9.5H2.2V5.5A2.2 2.2 0 0 0 -2.2 5.5V9.5Z" },
  sword: { many: "swords", d: "M0 -10.5L1.3 -8.5V3.4H4.6V5.4H1.2V8.2A1.7 1.7 0 1 1 -1.2 8.2V5.4H-4.6V3.4H-1.3V-8.5Z" },
  crown: { many: "crowns", d: "M-8.8 6.5V-4.5L-4.5 .5L0 -7.5L4.5 .5L8.8 -4.5V6.5ZM-8.8 7.7H8.8V9.7H-8.8Z" },
  star: { many: "stars", d: "M0 -10L2.35 -3.24L9.51 -3.09L3.8 1.24L5.88 8.09L0 4L-5.88 8.09L-3.8 1.24L-9.51 -3.09L-2.35 -3.24Z" },
  crescent: { many: "crescents", d: "M-8.8 -4.5A9.3 9.3 0 1 0 8.8 -4.5A8.3 7.6 0 1 1 -8.8 -4.5Z" },
  sun: { many: "suns", d: "M0 -10.5L1.7 -5.7L5.2 -9.1L4.6 -4.1L9.1 -5.2L5.7 -1.7L10.5 0L5.7 1.7L9.1 5.2L4.6 4.1L5.2 9.1L1.7 5.7L0 10.5L-1.7 5.7L-5.2 9.1L-4.6 4.1L-9.1 5.2L-5.7 1.7L-10.5 0L-5.7 -1.7L-9.1 -5.2L-4.6 -4.1L-5.2 -9.1L-1.7 -5.7Z" },
  tree: { many: "trees", d: "M-1.3 10V4.5H-4A4.7 4.7 0 0 1 -6.7 -3A5.2 5.2 0 0 1 0 -9.5A5.2 5.2 0 0 1 6.7 -3A4.7 4.7 0 0 1 4 4.5H1.3V10Z" },
  ship: { many: "ships", d: "M-9.5 3.5H9.5L6 9H-6ZM-.6 2.5V-10H.6V2.5ZM1.7 -8.5Q8.5 -4 7.6 2H1.7ZM-1.7 -7Q-7.6 -3 -7 2H-1.7Z" },
  key: { many: "keys", d: "M0 -10A4.2 4.2 0 0 1 1.1 -1.7V10H-1.1V8.9H-4.2V6.7H-1.1V5.2H-3.4V3H-1.1V-1.7A4.2 4.2 0 0 1 0 -10ZM0 -7.7A1.9 1.9 0 1 0 .01 -7.7Z" },
  fish: { many: "fish", d: "M-10 0Q-3.5 -6.5 4 -1.5L9.5 -5.5Q7.5 0 9.5 5.5L4 1.5Q-3.5 6.5 -10 0Z" },
  hammer: { many: "hammers", d: "M-7 -9.5H7V-3.5H1.4V10H-1.4V-3.5H-7Z" },
  anchor: { many: "anchors", d: "M0 -10.5A2.6 2.6 0 0 1 1.2 -5.6V-3.8H4.5V-1.8H1.2V6.5Q5.3 6 6.6 2.6L4.9 2.2L8.8 -.8L9.8 4.4L8.3 3.4Q6.2 9.6 0 10.3Q-6.2 9.6 -8.3 3.4L-9.8 4.4L-8.8 -.8L-4.9 2.2L-6.6 2.6Q-5.3 6 -1.2 6.5V-1.8H-4.5V-3.8H-1.2V-5.6A2.6 2.6 0 0 1 0 -10.5Z" },
  lily: { many: "lilies", d: "M0 -10.5Q4 -5 1.9 1H-1.9Q-4 -5 0 -10.5ZM-2.8 1Q-3 -6.5 -7.2 -6.5Q-10.8 -5.5 -9 -1.2Q-7.8 1 -6 -.8Q-5.5 -3.2 -4.4 1ZM2.8 1Q3 -6.5 7.2 -6.5Q10.8 -5.5 9 -1.2Q7.8 1 6 -.8Q5.5 -3.2 4.4 1ZM-5 2H5V4.2H-5ZM-1.7 5.2H1.7L3.4 10H-3.4Z" },
  eagle: { many: "eagles", d: "M0 -9.5L2 -7L1.6 -4Q6 -8.5 10 -7.5Q8.8 -5.8 9.5 -3.7Q7.8 -3 7.9 -.6Q6.2 0 5.8 2.2Q3.6 2.2 2 3.8L4 9.5L0 7.3L-4 9.5L-2 3.8Q-3.6 2.2 -5.8 2.2Q-6.2 0 -7.9 -.6Q-7.8 -3 -9.5 -3.7Q-8.8 -5.8 -10 -7.5Q-6 -8.5 -1.6 -4L-2 -7Z" },
  axe: { many: "axes", d: "M-1.4 -10H1V-8.5Q7.5 -9.5 8.5 -3.8Q6.5 -1 1 -1.6V10H-1.4Z" },
  bell: { many: "bells", d: "M0 -9.8Q5.8 -8.5 5.8 -.5Q5.8 4 8.5 6.2H-8.5Q-5.8 4 -5.8 -.5Q-5.8 -8.5 0 -9.8ZM-2.2 7.2H2.2A2.2 2.2 0 0 1 -2.2 7.2Z" },
  cup: { many: "cups", d: "M-6.5 -8.5H6.5Q6.5 1.2 1.2 2.3V7H5V9.5H-5V7H-1.2V2.3Q-6.5 1.2 -6.5 -8.5Z" },
  flame: { many: "flames", d: "M0 -10.5Q6.5 -4 6.5 2.5Q6.5 9.5 0 10Q-6.5 9.5 -6.5 2.5Q-6.5 -1 -3.8 -3.2Q-3.2 .2 -1 0Q-2.2 -5 0 -10.5Z" },
  mountain: { many: "mountains", d: "M-10 8.5L-4.2 -2.5L-1.7 1.5L3.2 -8.5L10 8.5Z" },
  horn: { many: "horns", d: "M-9.5 -5.5Q-7 6.5 3.5 6.5Q8.5 6.5 9.8 2.5L6.7 1.2Q5.5 3 3 2.6Q-3.5 1.8 -5.3 -6.8Z" },
};

const PLACED: readonly Field[] = ["plain", "plain", "plain", "pale", "fess", "bend", "sinister", "chevron", "chevron", "cross", "saltire", "chief", "chief", "bordure", "pall", "pile"];
const PARTED: readonly Field[] = ["per pale", "per fess", "per bend", "quarterly", "barry", "paly", "chequy", "bendy"];

/** A number from a name, the same every time; `salt` for another. */
function draw(name: string, salt: number, of: number): number {
  let h = 0x811c9dc5 ^ Math.imul(salt + 1, 0x9e3779b1);
  for (const ch of name) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) % of;
}

const HUES: readonly [number, string][] = [[25, "red"], [55, "brown"], [100, "olive"], [145, "green"], [195, "teal"], [255, "blue"], [300, "purple"], [345, "crimson"], [385, "red"]];
const GOLD = oklchToHex(0.82, 0.145, 88), SILVER = oklchToHex(0.95, 0.008, 90);

const ORDINARY: Partial<Record<Field, string>> = {
  pale: "a broad stripe down", fess: "a broad band across", bend: "a slanting band", sinister: "a band slanting back", chevron: "a chevron", cross: "a cross", saltire: "a slanting cross",
  chief: "a band along the top", bordure: "a border", pall: "a forked cross", pile: "a wedge",
};
const PARTS: Partial<Record<Field, string>> = {
  "per pale": "halved side by side", "per fess": "halved top and bottom", "per bend": "halved on a slant", quarterly: "in quarters", barry: "in bands", paly: "in stripes", chequy: "checkered", bendy: "in slanting stripes",
};

/** `color` is the realm's number on the map's color wheel, 0 to 23. */
export function arms(name: string, color: number): Blazon {
  const hue = (((color % 24) + 24) % 24) * 15 + 25;
  const word = HUES.reduce((a, b) => (Math.abs(b[0] - hue) < Math.abs(a[0] - hue) ? b : a))[1];
  const gold = draw(name, 1, 5) < 3, metalWord = gold ? "gold" : "silver";
  const parted = draw(name, 2, 7) === 0;
  const field = parted ? PARTED[draw(name, 3, PARTED.length)] : PLACED[draw(name, 3, PLACED.length)];
  const metalField = draw(name, 4, 5) < 2, kinds = Object.keys(CHARGES);
  // A cross, a slanting cross and a fork fill the shield, and a parted one is a sign by itself.
  const bare = parted || field === "saltire" || field === "pall" || (field === "cross" && draw(name, 6, 2) === 0);
  const charge = bare ? null : kinds[draw(name, 5, kinds.length)];
  const on = metalField ? metalWord : word, over = metalField ? word : metalWord;
  const a = (w: string) => (/^[aeiou]/.test(w) ? `an ${w}` : `a ${w}`);
  // With no charge to say the color of, the band says its own.
  const words = parted ? `${cap(word)} and ${metalWord} ${PARTS[field]}`
    : `${cap([charge && (field === "chevron" ? `three ${over} ${CHARGES[charge].many}` : `${a(over)} ${charge}`), charge ? ORDINARY[field] : ORDINARY[field]?.replace(/^an? /, `${a(over)} `)].filter(Boolean).join(" and "))} on ${on}`;
  return { color: oklchToHex(0.44, 0.135, hue), metal: gold ? GOLD : SILVER, metalField, field, charge, words };
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
