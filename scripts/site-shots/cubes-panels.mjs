// The About page's Cubes tile: the apartment hunt's Cube, each neighborhood with its apartments inside, over the
// apartments of one of them, drilled into: the app's Cube glyph, large, beside two table popups cropped to their grids
// and stacked, on a faded violet wash, in both themes, into public/site/cubes-<dark|light>.webp. Not meant to be read:
// a picture of the idea. Starts the dev server if it is down; needs python3 with Pillow.
//   node scripts/site-shots/cubes-panels.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserPath } from "../browser.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const TMP = `${root}.dev/site-shots`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The picture's background, resolved by the page in each theme: the Obsidian tile's diagram wash (VaultFlow.css).
const BACKGROUND_CSS = "color-mix(in srgb, #7c4dff 12%, var(--surface))";
// The glyph's rendered size in CSS px (doubled by the device scale), before it is fitted beside the panels.
const ICON_PX = 400;

/** A CSS color the page resolves, as #rrggbb (alpha dropped) or rgba() for Pillow. */
const resolveColor = (page, css, prop = "background-color") => page.evaluate((css, prop) => {
  const el = document.createElement("div");
  el.style.setProperty(prop, css);
  document.body.appendChild(el);
  const c = getComputedStyle(el).getPropertyValue(prop);
  el.remove();
  // Normalise color(srgb …) and rgb()/rgba() through a canvas.
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const g = cv.getContext("2d"); g.fillStyle = c; g.fillRect(0, 0, 1, 1);
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
  return "#" + [r, gg, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}, css, prop);

/** The app's own Cube glyph, lifted from a live Cube socket on the canvas and drawn large on its own transparent page. */
async function shootCubeIcon(browser, page, path) {
  const markup = await page.evaluate((px) => {
    const glyph = document.querySelector('svg path[d^="M223.007"]').parentElement;
    const ring = getComputedStyle(glyph).getPropertyValue("--socket-ring").trim();
    const cube = getComputedStyle(document.documentElement).getPropertyValue("--sock-cube").trim();
    // The ring is a translucent darkening over the socket; flattened onto the cube's own color so the large glyph
    // reads as one solid shape on any background.
    const cv = document.createElement("canvas"); cv.width = cv.height = 1;
    const g = cv.getContext("2d");
    g.fillStyle = cube; g.fillRect(0, 0, 1, 1); g.fillStyle = ring; g.fillRect(0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    const edge = `rgb(${r}, ${gg}, ${b})`;
    const paths = [...glyph.querySelectorAll("path")].map((p) => {
      const c = p.cloneNode();
      if (c.getAttribute("fill") !== "none") c.setAttribute("fill", cube); else c.setAttribute("stroke", edge);
      return c.outerHTML;
    }).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 260 260" width="${px}" height="${px}">${paths}</svg>`;
  }, ICON_PX);
  const blank = await browser.newPage();
  await blank.setViewport({ width: ICON_PX, height: ICON_PX, deviceScaleFactor: 2 });
  await blank.setContent(`<html style="background:transparent"><body style="margin:0">${markup}</body></html>`);
  await blank.screenshot({ path, omitBackground: true, captureBeyondViewport: false });
  await blank.close();
}

/** The open popup, its full width, from its top to the bottom of its grid and footer. */
const popupClip = (page) => page.evaluate(() => {
  const pop = document.querySelector(".table-popup").getBoundingClientRect();
  const grids = [...document.querySelectorAll(".table-popup table")].map((t) => t.getBoundingClientRect()).filter((r) => r.height > 0);
  const bottom = Math.max(...grids.map((r) => r.bottom));
  return { x: pop.left, y: pop.top, width: pop.width, height: bottom - pop.top + 14 };
});

execFileSync("node", ["scripts/dev-up.mjs"], { cwd: root, stdio: "inherit" });
mkdirSync(TMP, { recursive: true });
const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox"] });
try {
  for (const mode of ["dark", "light"]) {
    const page = await browser.newPage();
    // Narrow, so the popup is about as wide as its grid.
    await page.setViewport({ width: 1000, height: 900, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument((m) => { localStorage.clear(); localStorage.setItem("solenoid.theme", JSON.stringify({ accent: "gold", mode: m })); }, mode);
    await page.goto("http://localhost:1420/?seed=apartment-hunt", { waitUntil: "domcontentloaded", timeout: 90_000 });
    await page.waitForSelector(".react-flow__node", { timeout: 60_000 });
    await sleep(5000);
    const bg = await resolveColor(page, BACKGROUND_CSS);
    const iconPath = `${TMP}/cubes-${mode}-icon.png`;
    await shootCubeIcon(browser, page, iconPath);
    // The Cube's own chip opens its level; a row's Apartments chip drills into that neighborhood's table.
    await page.evaluate(() => {
      const card = [...document.querySelectorAll(".react-flow__node")].find((n) => /apartments under each neighborhood/i.test(n.textContent));
      card.querySelector(".solenoid-array-chip--cube").click();
    });
    await sleep(1500);
    const shots = [];
    const shoot = async (name) => {
      const path = `${TMP}/cubes-${mode}-${name}.png`;
      await page.screenshot({ path, clip: await popupClip(page), captureBeyondViewport: false });
      shots.push(path);
    };
    await shoot("cube");
    await page.evaluate(() => document.querySelector(".table-popup .solenoid-array-chip").click());
    await sleep(1500);
    await shoot("drill");
    execFileSync("python3", ["-c", `
import sys
from PIL import Image, ImageFilter
a, b, icon = (Image.open(p).convert("RGBA") for p in sys.argv[1:4])
icon = icon.crop(icon.getbbox())
dx, overlap, gap, padv = 110, 36, 120, 230
pw, ph = max(a.width, dx + b.width), a.height + b.height - overlap
# As tall as the panels and their margins, as wide as the tile's 19:10 box then wants: the panels run off the right
# edge (past the Cube's Apartments column) rather than leave the picture mostly empty above and below them.
H = ph + 2 * padv
W = round(H * 19 / 10)
s = round(ph * 0.8)
icon = icon.resize((round(icon.width * s / icon.height), s), Image.LANCZOS)
out = Image.new("RGBA", (W, H), sys.argv[5])
gx, top = round(padv * 0.75), padv
def place(im, x, y):
    sh = Image.new("RGBA", (im.width + 80, im.height + 80), (0, 0, 0, 0))
    sh.paste((0, 0, 0, 110), (40, 52, 40 + im.width, 52 + im.height))
    sh = sh.filter(ImageFilter.GaussianBlur(22))
    out.alpha_composite(sh, (x - 40, y - 40))
    out.alpha_composite(im, (x, y))
out.alpha_composite(icon, (gx, (H - icon.height) // 2))
px = gx + icon.width + gap
place(a, px, top)
place(b, px + dx, top + a.height - overlap)
out.convert("RGB").save(sys.argv[4], "WEBP", quality=86, method=6)
print(sys.argv[4], W, H, 'bleed', px + dx + b.width - W)
`, shots[0], shots[1], iconPath, `${root}public/site/cubes-${mode}.webp`, bg], { stdio: "inherit" });
    rmSync(iconPath);
    for (const s of shots) rmSync(s);
    await page.close();
  }
} finally {
  await browser.close();
}
