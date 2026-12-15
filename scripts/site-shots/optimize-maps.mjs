// The About page's Optimization tile: the service territory board's two maps, today's coverage beside the optimized
// one, each narrowed to Alabama, in both themes, into public/site/optimize-<dark|light>.webp. A map's filter is view state,
// not saved, so the state is clicked here. Starts the dev server if it is down; needs python3 with Pillow for the WebP.
//   node scripts/site-shots/optimize-maps.mjs
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserPath } from "../browser.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const MAPS = ['.dashboard-box[data-name="Today"]', '.dashboard-box[data-name="Optimized"]'];
const STATE = process.env.STATE ?? "01"; // Alabama
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

execFileSync("node", ["scripts/dev-up.mjs"], { cwd: root, stdio: "inherit" });
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox"] });
try {
  for (const mode of ["dark", "light"]) {
    const page = await browser.newPage();
    // As wide as the two maps make a 16:9 pair; as tall as the board, so the maps are on screen unscrolled.
    await page.setViewport({ width: 1040, height: 1500, deviceScaleFactor: 1.5 });
    await page.evaluateOnNewDocument((m) => {
      localStorage.clear();
      localStorage.setItem("solenoid.theme", JSON.stringify({ accent: "gold", mode: m }));
      performance.setResourceTimingBufferSize(20000);
      // The app's own copy of a module, not a second instance.
      window.appImport = (path) => import(performance.getEntriesByType("resource").map((e) => e.name).filter((n) => new URL(n).pathname === path).pop() ?? path);
    }, mode);
    await page.goto("http://localhost:1420/?seed=service-territory", { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForSelector(".react-flow__node", { timeout: 60_000 });
    await sleep(6000);
    await page.evaluate(async () => {
      const { getEditor } = await window.appImport("/src/graph/process.ts");
      const { dashboardStore } = await window.appImport("/src/graph/dashboardStore.ts");
      const { cableValueStore } = await window.appImport("/src/graph/cableValueStore.ts");
      const board = getEditor().getNodes().find((n) => n.constructor.name === "DashboardNode");
      // No box label (the maps' own titles name them), but the frame stays: it is the map's ground, and without it the
      // map sits on the board's gray.
      board.boxStyles = { ...board.boxStyles, Today: { label: false }, Optimized: { label: false } };
      dashboardStore.open(board.id);
      cableValueStore.bump();
    });
    // The board's entrance and the maps' first draw settle.
    await sleep(10000);
    // Each map narrowed to one state, which fits the view to it: a state's routes read where the whole country's can't.
    for (const map of MAPS) {
      const at = await page.evaluate((sel, id) => {
        // A spot where the state itself is on top: a pin there would narrow to the pin's category instead.
        const state = document.querySelector(`${sel} path[data-state="${id}"]`);
        const r = state.getBoundingClientRect();
        for (let fy = 0.3; fy < 0.9; fy += 0.05) for (let fx = 0.2; fx < 0.8; fx += 0.05) {
          const x = r.left + r.width * fx, y = r.top + r.height * fy;
          if (document.elementFromPoint(x, y) === state) return { x, y };
        }
        throw new Error(`no clear spot on state ${id}`);
      }, map, STATE);
      await page.mouse.click(at.x, at.y);
      await sleep(800);
    }
    await sleep(1200);
    // The picture is the maps: the box menus and the Fit buttons are app chrome.
    await page.addStyleTag({ content: ".dashboard-box button { visibility: hidden !important; }" });
    const clip = await page.evaluate((sels) => {
      const rs = sels.map((s) => document.querySelector(s).getBoundingClientRect());
      const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
      return { x: l, y: t, width: Math.max(...rs.map((r) => r.right)) - l, height: Math.max(...rs.map((r) => r.bottom)) - t };
    }, MAPS);
    const png = `${root}public/site/optimize-${mode}.png`;
    // captureBeyondViewport would resize the page to shoot, and the board sizes itself to the window.
    await page.screenshot({ path: png, clip, captureBeyondViewport: false });
    execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=86, method=6)", png, png.replace(/\.png$/, ".webp")]);
    rmSync(png);
    console.log(`public/site/optimize-${mode}.webp`);
    await page.close();
  }
} finally {
  await browser.close();
}
