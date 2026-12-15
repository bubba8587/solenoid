// The About page's Cubes tile: the apartment hunt's Cube, each neighborhood with its apartments inside, over the
// apartments of one of them, drilled into: two table popups cropped to their grids and stacked, in both themes, into
// public/site/cubes-<dark|light>.webp. Starts the dev server if it is down; needs python3 with Pillow.
//   node scripts/site-shots/cubes-panels.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserPath } from "../browser.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const TMP = `${root}.dev/site-shots`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    const bg = mode === "dark" ? "#141414" : "#eef0f3";
    execFileSync("python3", ["-c", `
import sys
from PIL import Image, ImageFilter
a, b = Image.open(sys.argv[1]).convert("RGBA"), Image.open(sys.argv[2]).convert("RGBA")
pad, dx, overlap = 56, 110, 36
W = max(a.width, dx + b.width) + 2 * pad
# As tall as the tile's 19:10 box wants, so the tile shows it whole.
padv = max(pad, (round(W * 10 / 19) - (a.height + b.height - overlap)) // 2)
yb = padv + a.height - overlap
H = yb + b.height + padv
out = Image.new("RGBA", (W, H), sys.argv[4])
def place(im, x, y):
    sh = Image.new("RGBA", (im.width + 80, im.height + 80), (0, 0, 0, 0))
    sh.paste((0, 0, 0, 110), (40, 52, 40 + im.width, 52 + im.height))
    sh = sh.filter(ImageFilter.GaussianBlur(22))
    out.alpha_composite(sh, (x - 40, y - 40))
    out.alpha_composite(im, (x, y))
place(a, pad, padv)
place(b, pad + dx, yb)
out.convert("RGB").save(sys.argv[3], "WEBP", quality=86, method=6)
`, shots[0], shots[1], `${root}public/site/cubes-${mode}.webp`, bg]);
    for (const s of shots) rmSync(s);
    console.log(`public/site/cubes-${mode}.webp`);
    await page.close();
  }
} finally {
  await browser.close();
}
