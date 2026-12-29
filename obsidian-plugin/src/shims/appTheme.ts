// [[obsidian-plugin]]
import { tint, veil, groupVeil } from "../../../src/graph/palette";
import { lastSurface, lastCanvas } from "../../../src/graph/themeVars";
import { obsidianMode, themeVersion } from "../shadow";

export const appThemeStore = {
  subscribe: themeVersion.subscribe,
  version: themeVersion.get,
};

/** A header band's color, as the app's: the slot tinted onto the surface of Obsidian's current mode. */
export function headerBand(hex: string): string {
  const mode = obsidianMode();
  return tint(hex, lastSurface[mode], "header", mode);
}

/** A color's see-through Wash on the canvas, as the app's: a Group's body. */
export function canvasVeil(hex: string): string {
  const mode = obsidianMode();
  return groupVeil(hex, lastCanvas[mode], mode);
}

/** A color's Wash at a card's brightness, see-through, as the app's: a Note's or a Presentation's body. */
export function cardVeil(hex: string): string {
  const mode = obsidianMode();
  return veil(hex, lastSurface[mode], mode, lastCanvas[mode]);
}
