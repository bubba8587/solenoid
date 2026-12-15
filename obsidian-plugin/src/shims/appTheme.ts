// [[obsidian-plugin]]
import { tint } from "../../../src/graph/palette";
import { lastSurface } from "../../../src/graph/themeVars";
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
