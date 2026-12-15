// GENERATED from src/graph/themeVars.ts (a4725d46beb8) by tools/solenoid-theme/sync.mjs. Edit the source in Solenoid, then sync.
// [[A1]] visualGraphCalculator, [[components#The design system]]
import { hexToRgba, contrastInk, themeAccent, resolveColor, resolveAccent, paletteStore, tint, COLOR_PALETTE, DEFAULT_CHROME, SOCKET_VARS, socketArrayShade, socketMatrixShade, socketRingShade, chromeCssVars, adaptChrome, CHROME_VARS, DERIVED_CHROME_VARS } from "./palette.js";



const ALL_CHROME_VARS           = [...CHROME_VARS.map((v) => v.var), ...DERIVED_CHROME_VARS];

/** `null` means remove that property. */
/** The surface the last `themeVars` call tinted onto, per mode, for a tint taken outside it (`headerBand`). */
export const lastSurface                            = { dark: "#1e1e1e", light: "#fbfcfd" };
/** The canvas the last `themeVars` call saw, per mode, for a see-through Wash laid on it (`canvasVeil`). */
export const lastCanvas                            = { dark: "#0b0b0b", light: "#eef1f5" };

export function themeVars(accentSlot        , mode           )                                {
  const vars                                = {};
  const hex = resolveAccent(accentSlot);
  vars["--accent"] = hex;
  vars["--accent-soft"] = hexToRgba(hex, 0.14);
  vars["--accent-mid"] = hexToRgba(hex, 0.4);
  vars["--accent-ink"] = contrastInk(hex);

  for (const { var: varName, slot, kind } of SOCKET_VARS) {
    const base = themeAccent(resolveColor(slot), mode);
    const val = kind === "array" ? socketArrayShade(base) : kind === "matrix" ? socketMatrixShade(base) : base;
    vars[varName] = val;
    vars[`${varName}-ring`] = socketRingShade(val);
  }

  vars["--sol-error"] = themeAccent(resolveColor("vermilion"), mode);
  vars["--sol-ok"] = themeAccent(resolveColor("green"), mode);
  vars["--sol-warn"] = themeAccent(resolveColor("gold"), mode);
  vars["--art-sun"] = themeAccent(resolveColor("gold"), mode);
  vars["--art-rain"] = themeAccent(resolveColor("sky"), mode);
  vars["--lasso-enclose"] = themeAccent(resolveColor("sky"), mode);
  vars["--lasso-touch"] = themeAccent(resolveColor("gold"), mode);

  const home = paletteStore.chromeHomeHex();
  const ramp = paletteStore.chrome()[mode];
  const chrome = chromeCssVars(home ? adaptChrome(ramp, home, hex, paletteStore.chromeBand(mode)) : ramp, mode);
  for (const name of ALL_CHROME_VARS) vars[name] = chrome[name] || null;
  // Each slot's Wash and header band on this palette's own surface, as plain hexes, so a tinted ground costs no color
  // math to paint. The Default palette leaves its ramp to App.css, so its surface is the Default ramp's own.
  const surface = chrome["--surface"] || DEFAULT_CHROME[mode].surface;
  lastSurface[mode] = surface;
  lastCanvas[mode] = chrome["--canvas-bg"] || DEFAULT_CHROME[mode].canvasBg;
  for (const slot of COLOR_PALETTE) {
    vars[`--wash-${slot}`] = tint(resolveColor(slot), surface, "wash", mode);
    vars[`--header-${slot}`] = tint(themeAccent(resolveColor(slot), mode), surface, "header", mode);
  }
  return vars;
}
