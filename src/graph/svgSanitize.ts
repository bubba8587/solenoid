// [[B18]] safeToShare, [[engineering#Untrusted content]]
import DOMPurify from "dompurify";
import { attributeWithoutFetches } from "./cssFetch";
import { decodeEntities } from "./svgLayer";

const DROP_ELEMENTS = ["script", "foreignObject", "iframe", "object", "embed", "style"];

export function scrubSvgText(text: string): string {
  let out = text;
  for (const tag of DROP_ELEMENTS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
    out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), "");
  }
  out = out.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s+(?:xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _q, d, s) => {
    const v = (d ?? s ?? "").trim();
    return v.startsWith("#") ? m : "";
  });
  out = out.replace(/\s+([a-z:-]+)\s*=\s*("\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi, "");
  // A fill, mask or style that loads from the web goes whole, its entities read as the browser reads them.
  out = out.replace(/\s+([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi, (m, name: string, d, s, bare) => {
    const v = decodeEntities(d ?? s ?? bare ?? "");
    return attributeWithoutFetches(name, v) === v ? m : "";
  });
  return out;
}

export const SVG_PURIFY_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
  FORBID_TAGS: ["script", "foreignObject", "style"],
  ADD_ATTR: ["inkscape:label"],
};

let _purify: ReturnType<typeof DOMPurify> | undefined;

/** The SVG sanitizer's own DOMPurify, so its rule applies to pictures alone: nothing loads, whatever the document may. */
function purifier(): ReturnType<typeof DOMPurify> {
  if (_purify) return _purify;
  _purify = DOMPurify(window);
  _purify.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeType !== 1) return;
    for (const { name, value } of [...node.attributes]) {
      if (attributeWithoutFetches(name, value) !== value) node.removeAttribute(name);
    }
  });
  return _purify;
}

export function sanitizeSvg(text: string): string {
  const scrubbed = scrubSvgText(text);
  if (!DOMPurify.isSupported) return scrubbed;
  return purifier().sanitize(scrubbed, SVG_PURIFY_CONFIG);
}
