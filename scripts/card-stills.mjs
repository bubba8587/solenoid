// One card at a time, cut out of the app on a transparent background, for the site's posters: each card as the app
// draws it on its own (the ?showcase=<type> route), in both themes, into public/site/cards/<key>-<dark|light>.webp.
// Starts the dev server if it is down. Needs python3 with Pillow for the WebP.
//   node scripts/card-stills.mjs                 every card the site uses (CARDS below)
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
  chemistry: "ch-element",
  electricity: "elec-resistor-code",
  geometry: "geo-triangle-solver",
  probability: "ab-test",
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

const only = process.argv.slice(2);
const keys = only.length ? only : Object.keys(CARDS);

execFileSync("node", ["scripts/dev-up.mjs"], { cwd: root, stdio: "inherit" });
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox"] });
try {
  for (const mode of ["dark", "light"]) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 1000, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument((m) => localStorage.setItem("solenoid.theme", JSON.stringify({ accent: "gold", mode: m })), mode);
    for (const key of keys) {
      await page.goto(`${ORIGIN}/?showcase=${encodeURIComponent(CARDS[key])}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      await page.waitForSelector(".react-flow__node", { timeout: 30_000 });
      // A card computes, then draws its result; give a chart or a diagram the frames it needs.
      await new Promise((r) => setTimeout(r, 1500));
      await page.$eval(".react-flow__node", (el) => el.classList.add("sol-still"));
      await page.addStyleTag({ content: CUT_OUT });
      const box = await page.$eval(".react-flow__node.sol-still", (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const clip = { x: box.x - MARGIN, y: box.y - MARGIN, width: box.width + 2 * MARGIN, height: box.height + 2 * MARGIN };
      const png = `${OUT}/${key}-${mode}.png`;
      await page.screenshot({ path: png, clip, omitBackground: true });
      execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=88, method=6)", png, `${OUT}/${key}-${mode}.webp`]);
      rmSync(png);
      console.log(`public/site/cards/${key}-${mode}.webp`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
