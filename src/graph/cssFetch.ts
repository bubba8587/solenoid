// [[B18]] safeToShare, [[engineering#Untrusted content]]
// The one judge of whether CSS, or an attribute read as CSS, can reach the network. It reads the text as a browser does
// (escapes decoded, strings and comments whole) and lets through only functions known never to load anything.

/** The functions known not to load anything. One missing here is refused, so a new CSS function that takes an address
 *  is refused before anyone has heard of it; add a harmless one when a page needs it. */
const HARMLESS = new Set((
  // Values
  "var env attr if inherit calc calc-size min max clamp round mod rem sin cos tan asin acos atan atan2 pow sqrt hypot log exp abs sign progress "
  + "random random-item sibling-index sibling-count toggle anchor anchor-size counter counters symbols minmax repeat fit-content "
  + "rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix color-contrast contrast-color light-dark device-cmyk alpha palette-mix "
  + "linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient "
  + "gradient color-stop from to stripes "
  + "blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia "
  + "matrix matrix3d perspective rotate rotate3d rotatex rotatey rotatez scale scale3d scalex scaley scalez "
  + "skew skewx skewy translate translate3d translatex translatey translatez "
  + "inset circle ellipse polygon path rect xywh shape ray superellipse "
  + "cubic-bezier linear steps scroll view "
  + "format local tech type stylistic styleset character-variant swash ornaments annotation historical-forms "
  // Selectors and conditions
  + "is where not has any matches current heading nth-child nth-last-child nth-of-type nth-last-of-type nth-col nth-last-col lang dir state host host-context "
  + "slotted part cue highlight picker scroll-button active-view-transition-type view-transition-group view-transition-image-pair view-transition-old "
  + "view-transition-new and or only selector media container scope supports style scroll-state layer font-tech font-format"
).split(" "));

const IDENT_CHAR = /[-\w\u0080-\uffff]/;
const NEWLINE = /[\n\r\f]/;

/** The escape at `i` (its backslash): the character it stands for and where it ends; none when it isn't one. */
function escapeAt(css: string, i: number): { char: string; end: number } | null {
  const next = css[i + 1];
  if (next === undefined) return { char: "\ufffd", end: i + 1 };
  if (NEWLINE.test(next)) return null;
  const hex = /^[0-9a-f]{1,6}/i.exec(css.slice(i + 1, i + 7))?.[0];
  if (!hex) return { char: next, end: i + 2 };
  const code = parseInt(hex, 16);
  let end = i + 1 + hex.length;
  if (css.startsWith("\r\n", end)) end += 2;
  else if (/[ \t\n\r\f]/.test(css[end] ?? "")) end++;
  return { char: code === 0 || code > 0x10ffff ? "\ufffd" : String.fromCodePoint(code), end };
}

/** The name starting at `i`, decoded and lowercase, and where it ends; an empty one when none starts there. */
function nameAt(css: string, i: number): { name: string; end: number } {
  let name = "";
  let k = i;
  while (k < css.length) {
    if (css[k] === "\\") {
      const e = escapeAt(css, k);
      if (!e) break;
      name += e.char;
      k = e.end;
    } else if (IDENT_CHAR.test(css[k])) name += css[k++];
    else break;
  }
  return { name: name.toLowerCase(), end: k };
}

/** The quoted text at `i` (its opening quote): its first characters, decoded, and where it ends. An unclosed one ends
 *  at the line's end, as a browser reads it. */
function stringAt(css: string, i: number): { start: string; end: number } {
  const quote = css[i];
  const stop = /["'\\\n\r\f]/g;
  let start = "";
  let k = i + 1;
  while (k < css.length) {
    stop.lastIndex = k;
    const at = stop.exec(css)?.index ?? css.length;
    if (start.length < 16) start += css.slice(k, Math.min(at, k + 16));
    if (at >= css.length) return { start, end: css.length };
    if (css[at] === quote) return { start, end: at + 1 };
    if (css[at] === "\\") {
      const e = escapeAt(css, at);
      if (e) { start += e.char; k = e.end; } else k = at + (css.startsWith("\r\n", at + 1) ? 3 : 2);
    } else if (NEWLINE.test(css[at])) return { start, end: at };
    else { start += css[at]; k = at + 1; }
  }
  return { start, end: css.length };
}

/** Past the comment at `i`, or `i` when none starts there. */
function pastComment(css: string, i: number): number {
  if (!css.startsWith("/*", i)) return i;
  const end = css.indexOf("*/", i + 2);
  return end === -1 ? css.length : end + 2;
}

/** Past the `)` that closes the function whose arguments start at `i`, strings and nested functions read whole. */
function pastFunction(css: string, i: number): number {
  let depth = 1;
  let k = i;
  while (k < css.length) {
    const c = css[k];
    const after = pastComment(css, k);
    if (after > k) { k = after; continue; }
    if (c === '"' || c === "'") { k = stringAt(css, k).end; continue; }
    if (c === "\\") { k = escapeAt(css, k)?.end ?? k + 1; continue; }
    k++;
    if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return k;
  }
  return k;
}

/** Whether the address of the `url(` whose arguments start at `i` stays in the document: one held in the text itself
 *  (`data:`) or a part of the same page (`#gradient`), and nothing else. */
function staysHome(css: string, i: number): boolean {
  const from = i + (/^[ \t\n\r\f]*/.exec(css.slice(i, i + 64))?.[0].length ?? 0);
  const quoted = css[from] === '"' || css[from] === "'";
  let start: string;
  if (quoted) {
    const s = stringAt(css, from);
    if (css[s.end - 1] !== css[from] || !/^[ \t\n\r\f]*(\)|$)/.test(css.slice(s.end, s.end + 64))) return false;
    start = s.start;
  } else start = css.slice(from, from + 16);
  return /^(data:|#)/i.test(start.trimStart());
}

/** `css` with nothing left that can load from the network: a function that isn't known to be harmless, and a `url()`
 *  that isn't inline, is `none`; an `@import` goes. The rest is as written. */
export function withoutFetches(css: string): string {
  if (!/[(\\@]/.test(css)) return css;
  let out = "";
  let kept = 0;
  let i = 0;
  const replace = (from: number, to: number, by: string) => {
    // A name on the far side mustn't join what stands in for the function.
    const next = css[to] ?? "";
    out += css.slice(kept, from) + by + (by !== " " && (next === "\\" || next === "(" || IDENT_CHAR.test(next)) ? " " : "");
    kept = to;
    i = to;
  };
  while (i < css.length) {
    const c = css[i];
    const after = pastComment(css, i);
    if (after > i) { i = after; continue; }
    if (c === '"' || c === "'") { i = stringAt(css, i).end; continue; }
    if (css.startsWith("<!--", i)) { i += 4; continue; }
    if (c === "@") {
      const { name, end } = nameAt(css, i + 1);
      if (name !== "import") { i++; continue; }
      let k = end;
      while (k < css.length && css[k] !== ";" && css[k] !== "{" && css[k] !== "}") {
        const past = pastComment(css, k);
        if (past > k) k = past;
        else if (css[k] === '"' || css[k] === "'") k = stringAt(css, k).end;
        else if (css[k] === "(") k = pastFunction(css, k + 1);
        else k++;
      }
      replace(i, css[k] === ";" ? k + 1 : k, " ");
      continue;
    }
    const { name, end } = nameAt(css, i);
    if (end === i) { i++; continue; }
    if (css[end] !== "(") { i = end; continue; }
    const known = name.replace(/^-(webkit|moz|ms|o)-/, "");
    if (known === "url") {
      const close = pastUrl(css, end + 1);
      if (name === "url" && staysHome(css, end + 1)) i = close;
      else replace(i, close, "none");
    } else if (HARMLESS.has(known) || /^--[-\w]+$/.test(name)) i = end + 1;
    else replace(i, pastFunction(css, end + 1), "none");
  }
  return kept === 0 ? css : out + css.slice(kept);
}

/** Past a `url(…)`: an unquoted address runs to the next `)` whatever stands between. */
function pastUrl(css: string, i: number): number {
  const lead = /^[ \t\n\r\f]*/.exec(css.slice(i, i + 64))?.[0].length ?? 0;
  if (css[i + lead] === '"' || css[i + lead] === "'") return pastFunction(css, i);
  const stop = /[)\\]/g;
  let k = i;
  while (k < css.length) {
    stop.lastIndex = k;
    const m = stop.exec(css);
    if (!m) return css.length;
    if (m[0] === ")") return m.index + 1;
    k = escapeAt(css, m.index)?.end ?? m.index + 1;
  }
  return css.length;
}

/** Attributes that are words or a link, never read as CSS; the ones that hold an address of their own have their own
 *  checks (`isWebUrl`). */
const NOT_CSS = /^(id|class|name|title|alt|value|placeholder|label|summary|content|cite|lang|abbr|pattern|download|accept|href|src|srcset|poster|background|xlink:.*|xmlns.*|aria-.*|data-.*|inkscape:.*)$/i;

/** An attribute's value with nothing left that can load from the network: SVG reads many attributes as CSS (`fill`,
 *  `mask`, `clip-path`), so every one not known to be plain text is read as it. */
export function attributeWithoutFetches(name: string, value: string): string {
  return NOT_CSS.test(name) ? value : withoutFetches(value);
}
