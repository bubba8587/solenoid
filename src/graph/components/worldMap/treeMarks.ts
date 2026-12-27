// [[C100]] chartIsAValue: trees as they are drawn on a map from above: a crown with a lit side and a dark one and its
// shadow, painted once a size and a color and stamped from there.
import { hash } from "./hexMapShapes";
import { cssOf, mixRgb, type MapMode, type MapPalette } from "./hexMapPalette";

type Ctx = CanvasRenderingContext2D;

/** How far a stamp reaches from its middle, in crowns' radii: the shadow's room included. */
const REACH = 1.45;
const LOOKS = 4;

/** The stamps of one mode at one scale. */
export class TreeMarks {
  private readonly made = new Map<string, HTMLCanvasElement | null>();
  private key = "";

  /** Drops the stamps when the map is at another scale or in another mode. */
  at(mode: MapMode, scale: number, pal: MapPalette): void {
    const key = `${mode}|${scale}`;
    if (key !== this.key) { this.made.clear(); this.key = key; }
    this.pal = pal;
    this.scale = scale;
    this.mode = mode;
  }
  private pal!: MapPalette;
  private scale = 1;
  private mode: MapMode = "light";

  /** One tree, `r` its crown's radius in hex widths, on a canvas that draws in those. */
  stamp(ctx: Ctx, x: number, y: number, r: number, id: number, fir: boolean): void {
    // Three sizes are enough for no two neighbors to look alike.
    const px = Math.max(1, r * this.scale), size = Math.round(Math.log2(px) * 3) / 3, look = Math.floor(hash(id, 91) * LOOKS), key = `${size}|${look}|${fir}`;
    let s = this.made.get(key);
    if (s === undefined) this.made.set(key, (s = this.paint(2 ** size, look, fir)));
    if (s) ctx.drawImage(s, x - r * REACH, y - r * REACH, 2 * r * REACH, 2 * r * REACH);
  }

  private paint(r: number, look: number, fir: boolean): HTMLCanvasElement | null {
    const canvas = document.createElement("canvas"), side = Math.ceil(2 * r * REACH), ctx = canvas.getContext("2d");
    if (!ctx) return null;
    canvas.width = canvas.height = side;
    const c = side / 2, { pal } = this, ink = this.mode === "ink", leaf = (fir ? pal.firs : pal.crowns)[look], turn = hash(look, 92) * 6;
    const crown = (x: number, y: number, rr: number): Path2D => {
      const p = new Path2D(), lobes = fir ? 9 : r < 5 ? 6 : 7 + look;
      for (let i = 0; i < lobes; i++) {
        const a = turn + (i / lobes) * 2 * Math.PI, b = turn + ((i + 1) / lobes) * 2 * Math.PI, m = (a + b) / 2, far = rr * (fir ? 0.78 : 0.86 + 0.1 * hash(i + look * 9, 93));
        if (i === 0) p.moveTo(x + Math.cos(a) * far, y + Math.sin(a) * far);
        const e = rr * (fir ? 1 : 0.86 + 0.1 * hash(((i + 1) % lobes) + look * 9, 93));
        // A leafy crown bulges between its lobes' corners; a fir comes to points.
        if (fir) { p.lineTo(x + Math.cos(m) * rr, y + Math.sin(m) * rr); p.lineTo(x + Math.cos(b) * rr * 0.78, y + Math.sin(b) * rr * 0.78); }
        else p.quadraticCurveTo(x + Math.cos(m) * rr * 1.28, y + Math.sin(m) * rr * 1.28, x + Math.cos(b) * e, y + Math.sin(b) * e);
      }
      p.closePath();
      return p;
    };
    if (!ink) { ctx.fillStyle = cssOf(pal.shade, 0.26); ctx.fill(crown(c + r * 0.24, c + r * 0.28, r * 0.98)); }
    const whole = crown(c, c, r);
    ctx.fillStyle = cssOf(leaf);
    ctx.fill(whole);
    if (r >= 2.5) {
      ctx.save();
      ctx.clip(whole);
      if (!ink) {
        ctx.fillStyle = cssOf(mixRgb(leaf, pal.shade, 0.3));
        ctx.fill(whole);
        ctx.fillStyle = cssOf(leaf);
        ctx.fill(crown(c - r * 0.2, c - r * 0.24, r * 0.92));
      }
      if (r >= 6 && !ink) { ctx.fillStyle = cssOf(mixRgb(leaf, pal.lit, 0.2), 0.8); ctx.fill(crown(c - r * 0.32, c - r * 0.36, r * 0.42)); }
      if (r >= 5) {
        ctx.strokeStyle = cssOf(ink ? pal.ink : pal.shade, ink ? 0.8 : 0.35);
        ctx.lineWidth = Math.max(0.6, r * 0.045);
        ctx.lineCap = "round";
        ctx.beginPath();
        for (let i = 0; i < 3; i++) { const a = 0.2 + i * 0.75, d = r * (0.36 + 0.16 * (i % 2)); ctx.moveTo(c + Math.cos(a - 0.35) * d, c + Math.sin(a - 0.35) * d); ctx.quadraticCurveTo(c + Math.cos(a) * d * 1.35, c + Math.sin(a) * d * 1.35, c + Math.cos(a + 0.35) * d, c + Math.sin(a + 0.35) * d); }
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.lineJoin = "round";
    ctx.strokeStyle = ink ? cssOf(pal.ink) : cssOf(mixRgb(leaf, pal.shade, 0.72), r < 3 ? 0.55 : 0.9);
    ctx.lineWidth = Math.max(ink ? 0.7 : 0.5, Math.min(2.2, r * 0.075));
    ctx.stroke(whole);
    return canvas;
  }
}
