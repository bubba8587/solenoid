// GENERATED from src/graph/themeVars.ts (d5ff5dc1ad1b) by tools/solenoid-theme/sync.mjs. Edit the source in Solenoid, then sync.
// [[A1]] visualGraphCalculator, [[components#The design system]]
import { hexToRgba, contrastInk, themeAccent, resolveColor, resolveAccent, paletteStore, washShade, COLOR_PALETTE, DEFAULT_CHROME, SOCKET_VARS, socketArrayShade, socketMatrixShade, socketRingShade, chromeCssVars, adaptChrome, CHROME_VARS, DERIVED_CHROME_VARS } from "./palette.js";



const ALL_CHROME_VARS           = [...CHROME_VARS.map((v) => v.var), ...DERIVED_CHROME_VARS];

/** `null` means remove that property. */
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
  // Each slot's Wash, on this palette's own surface: a plain hex per slot, so a ground costs no color math to paint.
  // The Default palette leaves its ramp to App.css, so its surface comes from the Default ramp itself.
  const surface = chrome["--surface"] || DEFAULT_CHROME[mode].surface;
  for (const slot of COLOR_PALETTE) vars[`--wash-${slot}`] = washShade(resolveColor(slot), surface, mode);
  return vars;
}
