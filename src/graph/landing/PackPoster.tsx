// [[B15]] leanCore: a pack's poster, on /packs and the About page's packs tile.
import { useSyncExternalStore, type CSSProperties } from "react";
import { resolveColor, type PaletteSlot } from "../palette";
import { appThemeStore } from "../appTheme";
import "./PackPoster.css";
import { ThemedImg } from "./ThemedImg";

/** Each pack's card: one thing it does that a reader recognizes, on a light wash of a color. A canvas shot of a few
 *  cards that small says nothing; a name like Periodic Table says what the pack is for. Each caption is in its
 *  description. Where one card shows the pack at a glance, it sits on the poster too (scripts/card-stills.mjs). */
// A poster with a card takes a wash that sets off the card's header: the Element's amber on sky, the blue cards on warm
// or green washes, never a card on its own color or a near clash.
export const POSTERS: Record<string, { caption: string; slot: PaletteSlot }> = {
  geometry: { caption: "Triangle Solver", slot: "gold" },
  timesavers: { caption: "QR Codes", slot: "teal" },
  sets: { caption: "Count Distinct", slot: "violet" },
  health: { caption: "Heart-Rate Zones", slot: "vermilion" },
  scientific: { caption: "Polynomial Roots", slot: "purple" },
  signals: { caption: "FFT Spectrum", slot: "teal" },
  datascience: { caption: "K-Means Clustering", slot: "sky" },
  probability: { caption: "A/B Tests", slot: "lime" },
  electricity: { caption: "Resistor Color Codes", slot: "vermilion" },
  electromagnetism: { caption: "Lorentz Force", slot: "blue" },
  fluids: { caption: "Pipe Friction", slot: "teal" },
  thermo: { caption: "Heat Index", slot: "pink" },
  earthsky: { caption: "Sunrise & Moon Phase", slot: "purple" },
  chemistry: { caption: "Periodic Table", slot: "sky" },
};

/** The packs whose poster carries a card, cut out by scripts/card-stills.mjs into public/site/cards/. */
const POSTER_CARDS = new Set(["chemistry", "electricity", "geometry", "probability"]);
/** Of those, the ones whose picture is a popup the card opens (card-stills.mjs POPUPS): wider, so it sits larger. */
const POSTER_POPUPS = new Set(["chemistry"]);

export function PackPoster({ id, name, className = "" }: { id: string; name: string; className?: string }) {
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  const poster = POSTERS[id];
  return (
    <div className={`sol-packs__poster${POSTER_CARDS.has(id) ? " sol-packs__poster--card" : ""}${POSTER_POPUPS.has(id) ? " sol-packs__poster--popup" : ""}${className ? ` ${className}` : ""}`} style={{ "--poster": resolveColor(poster?.slot ?? "gray"), "--wash": `var(--wash-${poster?.slot ?? "gray"})` } as CSSProperties}>
      <span>{poster?.caption ?? name}</span>
      {POSTER_CARDS.has(id) && <ThemedImg src={`/site/cards/${id}-${mode}.webp`} alt="" loading="lazy" decoding="async" />}
    </div>
  );
}

