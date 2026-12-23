// [[B15]] leanCore: a pack's poster, on /packs and the About page's packs tile.
import { useSyncExternalStore, type CSSProperties } from "react";
import { resolveColor, type PaletteSlot } from "../palette";
import { appThemeStore } from "../appTheme";
import "./PackPoster.css";
import { ThemedImg } from "./ThemedImg";

/** What a poster shows beside its caption, in public/site/cards/<pack>-<mode>.webp: a card cut out of the app
 *  (scripts/card-stills.mjs CARDS), a panel cut from a popup a card opens (card-stills.mjs POPUPS), or a chart the
 *  pack's cards draw, the figure from its expanded view (scripts/pack-posters.mjs). */
type Picture = "card" | "panel" | "chart";

/** Each pack's poster on a light wash of a color. One with a picture is captioned with what the picture is; one without
 *  is a color block with the pack's own name, since a single card's name on a bare block reads as a mislabel. A picture
 *  goes only where the pack's own cards make a strong one; a weak picture is worse than the block.
 *  A card takes a wash that sets off its header: the blue cards on warm or green washes, never a card on its own color. */
/** `low`: the picture sits on the poster's bottom edge, its top running off instead (a card whose point is at its foot,
 *  as the QR code is: whole, so a phone can scan it off the page). */
export const POSTERS: Record<string, { slot: PaletteSlot; picture?: { kind: Picture; caption: string; low?: true } }> = {
  geometry: { slot: "gold", picture: { kind: "card", caption: "Triangle Solver" } },
  timesavers: { slot: "teal", picture: { kind: "card", caption: "QR Codes", low: true } },
  sets: { slot: "violet" },
  health: { slot: "vermilion" },
  scientific: { slot: "purple" },
  signals: { slot: "teal", picture: { kind: "chart", caption: "FFT Spectrum" } },
  datascience: { slot: "sky", picture: { kind: "chart", caption: "K-Means" } },
  probability: { slot: "lime", picture: { kind: "card", caption: "A/B Tests" } },
  inventory: { slot: "pink" },
  distribution: { slot: "gold" },
  electricity: { slot: "vermilion", picture: { kind: "card", caption: "Resistor Color Codes" } },
  electromagnetism: { slot: "blue" },
  fluids: { slot: "teal", picture: { kind: "chart", caption: "Moody Chart" } },
  thermo: { slot: "pink", picture: { kind: "chart", caption: "Heat Index" } },
  earthsky: { slot: "purple", picture: { kind: "chart", caption: "Sun Paths" } },
  chemistry: { slot: "sky", picture: { kind: "panel", caption: "Periodic Table" } },
};

export function PackPoster({ id, name, className = "" }: { id: string; name: string; className?: string }) {
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  const poster = POSTERS[id];
  const picture = poster?.picture;
  const slot = poster?.slot ?? "gray";
  return (
    <div className={`sol-packs__poster${picture ? ` sol-packs__poster--${picture.kind}` : ""}${picture?.low ? " sol-packs__poster--low" : ""}${className ? ` ${className}` : ""}`} style={{ "--poster": resolveColor(slot), "--wash": `var(--wash-${slot})` } as CSSProperties}>
      <span>{picture?.caption ?? name}</span>
      {picture && <ThemedImg src={`/site/cards/${id}-${mode}.webp`} alt="" loading="lazy" decoding="async" />}
    </div>
  );
}
