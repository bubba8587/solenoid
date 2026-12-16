// GENERATED from src/graph/appTheme.ts (cc901ade9823) by tools/solenoid-theme/sync.mjs. Edit the source in Solenoid, then sync.
// [[A1]] visualGraphCalculator, [[components#The design system]]
import { resolveAccent, paletteStore, initPalette, tint, veil } from "./palette.js";
import { themeVars, lastSurface, lastCanvas,                } from "./themeVars.js";
import { createNotifier } from "./storeKit.js";
import { syncNativeAccent } from "./nativeAccent.js";

const LS_KEY = "solenoid.theme";
const DEFAULT_ACCENT = "gold";

let _accent = DEFAULT_ACCENT;
let _mode            = "dark";
/** A site page: the Default palette and the gold accent, whatever the app is set to; only light or dark is shared. */
let _site = false;
const { notify, subscribe, version } = createNotifier();

function apply() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const hex = resolveAccent(_accent);
  for (const [name, value] of Object.entries(themeVars(_accent, _mode))) {
    if (value === null) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
  root.setAttribute("data-theme", _mode);
  root.style.colorScheme = _mode;

  let themeMeta = document.querySelector('meta[name="theme-color"]');
  if (!themeMeta) {
    themeMeta = document.createElement("meta");
    themeMeta.setAttribute("name", "theme-color");
    document.head.appendChild(themeMeta);
  }
  themeMeta.setAttribute("content", hex);

  syncNativeAccent(hex);
}

function persist() {
  try {
    // On a site page the accent is the site's, not a choice: the app's saved accent is kept.
    let accent = _accent;
    if (_site) {
      // A malformed saved entry keeps the default accent, never stops the mode from saving.
      let saved                                     = null;
      try { saved = JSON.parse(localStorage.getItem(LS_KEY) ?? "{}")                                      ; } catch { /* malformed */ }
      accent = typeof saved?.accent === "string" ? saved.accent : DEFAULT_ACCENT;
    }
    localStorage.setItem(LS_KEY, JSON.stringify({ accent, mode: _mode }));
  }
  catch { /* private mode / quota — non-fatal */ }
}

export const appThemeStore = {
  getAccent: () => _accent,
  getMode: () => _mode,
  version,
  setAccent(c        ) { if (c === _accent) return; _accent = c; apply(); persist(); notify(); },
  setMode(m           ) { if (m === _mode) return; _mode = m; apply(); persist(); notify(); },
  toggleMode() { this.setMode(_mode === "dark" ? "light" : "dark"); },
  subscribe,
};

paletteStore.subscribe(() => { apply(); notify(); });

/** Call once at startup; `site` on the site's pages. */
export function initAppTheme(opts                     ) {
  _site = !!opts?.site;
  initPalette({ site: _site }); // must run first: the accent resolves through the persisted palette
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const saved = JSON.parse(raw)                                                ;
      if (typeof saved.accent === "string" && !_site) _accent = saved.accent;
      if (saved.mode === "dark" || saved.mode === "light") _mode = saved.mode;
    }
  } catch { /* ignore malformed */ }
  apply();
}

/** A color's header band (DESIGN.md § Tints) in the current theme, on its surface: what a card, a popup or a chip paints
 *  its title bar with, from the accent it already has. Memoized in `tint`. */
export function headerBand(hex        )         {
  return tint(hex, lastSurface[_mode], "header", _mode);
}

/** A color's Wash (DESIGN.md § Tints) on the canvas, see-through so the canvas's dots show: a Note's, a Presentation's
 *  or a Group's body. Memoized in `veil`. */
export function canvasVeil(hex        )         {
  return veil(hex, lastCanvas[_mode], _mode);
}

/** A color's Wash at a card's brightness, see-through: a Note's or a Presentation's body, which is a card, not a stretch
 *  of canvas. */
export function cardVeil(hex        )         {
  return veil(hex, lastSurface[_mode], _mode, lastCanvas[_mode]);
}
