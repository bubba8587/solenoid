// A pack poster's picture made by the pack's own cards: a graph in scripts/site-shots/posters/<pack>.txt (the text form),
// opened in the dev app, a figure's popup opened, and the figure in it (not the popup's title bar) shot in both themes into public/site/cards/, where
// PackPoster.tsx reads it. Starts the dev server if it is down. Needs python3 with Pillow for the WebP.
//   node scripts/pack-posters.mjs            every poster below
//   node scripts/pack-posters.mjs fluids     only those
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Pack -> the shot-graph steps that open its figure; the shot is the popup they open. */
export const POSTER_GRAPHS = {
  // The Moody chart: Colebrook over Reynolds numbers for eight roughnesses, the laminar line apart.
  fluids: ["--click", '[title="Expand"]'],
  // Analemmas: the sun over New York at each hour, every third day of a year, from SUNPOSITION.
  earthsky: ["--click", '[title="Expand"]'],
  // Spectrum (FFT) of three tones under noise: the peaks at 50, 120 and 210 Hz.
  signals: ["--click", '[title="Expand"]'],
  // K-Means over five blobs: the points colored by the cluster found, the centers over them (Merge Plots, the last card).
  datascience: ["--click", '.react-flow__node:last-child [title="Expand"]'],
  // The NWS heat index over temperature and humidity: Heat Index's formula per cell, PIVOTBY to a grid, a Heatmap.
  thermo: ["--click", '.react-flow__node:last-child [title="Expand"]'],
};

const only = process.argv.slice(2);
for (const key of only.length ? only : Object.keys(POSTER_GRAPHS)) {
  for (const mode of ["dark", "light"]) {
    const png = join(tmpdir(), `poster-${key}-${mode}.png`);
    execFileSync(process.execPath, [
      "scripts/shot-graph.mjs", `scripts/site-shots/posters/${key}.txt`, "--out", png, ...POSTER_GRAPHS[key],
      "--wait", "1500", "--shot", ".sol-popup .sol-popup__scroll", "--scale", "2", ...(mode === "light" ? ["--light"] : []),
    ], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
    const out = `public/site/cards/${key}-${mode}.webp`;
    execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=88, method=6)", png, join(root, out)]);
    rmSync(png);
    console.log(out);
  }
}
