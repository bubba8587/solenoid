// One card at a time, cut out of the app on a transparent background, for the site's posters: each card as the app
// draws it on its own (the ?showcase=<type> route), in both themes, into public/site/cards/<key>-<dark|light>.webp.
// Starts the dev server if it is down. Needs python3 with Pillow for the WebP.
//   node scripts/card-stills.mjs                 every card and popup the site uses (CARDS, POPUPS below)
//   node scripts/card-stills.mjs <key>…          only those
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserPath } from "./browser.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const ORIGIN = "http://localhost:1420";
const OUT = `${root}public/site/cards`;

/** The cards on a pack's poster (PacksPage.tsx POSTERS): only one that says what the pack is at a glance, fresh off
 *  the Add menu, as the Periodic Table does. Key -> its catalog type. */
export const CARDS = {
  electricity: "elec-resistor-code",
  geometry: "geo-triangle-solver",
  probability: "ab-test",
  timesavers: "ts-qr-code",
};
/** What to type into a card before its shot, where it starts empty: an input and the text. */
const FILL = {
  // A code a phone can scan from the page, and the author's pick of where it goes (2026-12-16).
  timesavers: [".react-flow__node input", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
};

// Everything but the card is hidden, and nothing behind it paints, so the cut-out keeps its own corners and shadow.
const CUT_OUT = `
  html, body, #root, .react-flow, .react-flow__pane, .react-flow__renderer { background: transparent !important; }
  body * { visibility: hidden !important; }
  .react-flow__node.sol-still, .react-flow__node.sol-still * { visibility: visible !important; }
  .react-flow__node.sol-still .react-flow__resize-control { visibility: hidden !important; }
`;
/** Room around the card for the sockets on its edges and its shadow. */
const MARGIN = 14;

/** A popup a card opens, where the popup says more than the card: the card's catalog type, the button that opens it,
 *  the popup's card, what to point at first, and the part worth a poster's few hundred pixels (from one element's
 *  top left to another's bottom right; the whole popup without). Key -> how to open it. */
export const POPUPS = {
  chemistry: {
    type: "ch-element", open: ".el-card__tile", popup: ".el-picker", hover: '[aria-label="79 Gold"]',
    // The main table, H to Og: the lit element's tile and the colored blocks, not the search or the f-block.
    crop: [".el-picker__table", '[aria-label="118 Oganesson"]'],
  },
};
/** Popup around a crop, so its own ground frames it. */
const CROP_PAD = 12;
// Only the popup paints: the card under it, the backdrop and the canvas go, and the search keeps no caret.
const POPUP_ONLY = `
  html, body, #root, .react-flow, .react-flow__pane, .react-flow__renderer { background: transparent !important; }
  body * { visibility: hidden !important; }
  .sol-still, .sol-still * { visibility: visible !important; }
  .sol-still input { caret-color: transparent !important; }
`;

const only = process.argv.slice(2);
const keys = (only.length ? only : [...Object.keys(CARDS), ...Object.keys(POPUPS)]);
const webp = (png, out) => {
  execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=88, method=6)", png, out]);
  rmSync(png);
  console.log(out.slice(root.length));
};

execFileSync("node", ["scripts/dev-up.mjs"], { cwd: root, stdio: "inherit" });
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox"] });
try {
  for (const mode of ["dark", "light"]) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 1000, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument((m) => localStorage.setItem("solenoid.theme", JSON.stringify({ accent: "gold", mode: m })), mode);
    for (const key of keys.filter((k) => POPUPS[k])) {
      const { type, open, popup, hover, crop } = POPUPS[key];
      await page.goto(`${ORIGIN}/?showcase=${encodeURIComponent(type)}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForSelector(open, { timeout: 30_000 });
      await new Promise((r) => setTimeout(r, 1500));
      // A DOM click: the canvas under the card would take a pointer's.
      await page.$eval(open, (el) => el.click());
      await page.waitForSelector(popup, { timeout: 10_000 });
      if (hover) await page.hover(hover);
      await new Promise((r) => setTimeout(r, 600));
      await page.$eval(popup, (el) => el.classList.add("sol-still"));
      await page.addStyleTag({ content: POPUP_ONLY });
      const rect = (sel) => page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom }; });
      const [from, to] = crop ? await Promise.all(crop.map(rect)) : [await rect(popup), await rect(popup)];
      const pad = crop ? CROP_PAD : 0;
      const clip = { x: from.x - pad, y: from.y - pad, width: to.right - from.x + 2 * pad, height: to.bottom - from.y + 2 * pad };
      const png = `${OUT}/${key}-${mode}.png`;
      await page.screenshot({ path: png, clip, omitBackground: true });
      webp(png, `${OUT}/${key}-${mode}.webp`);
    }
    for (const key of keys.filter((k) => CARDS[k])) {
      await page.goto(`${ORIGIN}/?showcase=${encodeURIComponent(CARDS[key])}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForSelector(".react-flow__node", { timeout: 30_000 });
      if (FILL[key]) {
        const [input, text] = FILL[key];
        await page.click(input);
        await page.type(input, text);
        await page.keyboard.press("Enter");
      }
      // A card computes, then draws its result; give a chart or a diagram the frames it needs.
      await new Promise((r) => setTimeout(r, 1500));
      await page.$eval(".react-flow__node", (el) => el.classList.add("sol-still"));
      await page.addStyleTag({ content: CUT_OUT });
      const box = await page.$eval(".react-flow__node.sol-still", (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const clip = { x: box.x - MARGIN, y: box.y - MARGIN, width: box.width + 2 * MARGIN, height: box.height + 2 * MARGIN };
      const png = `${OUT}/${key}-${mode}.png`;
      await page.screenshot({ path: png, clip, omitBackground: true });
      webp(png, `${OUT}/${key}-${mode}.webp`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
