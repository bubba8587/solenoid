// [[engineering#Untrusted content]], [[B18]] safeToShare
// The one sanitizer for rendered note markdown, network gate included (`reports-and-notes.md` § What is sanitized).
import DOMPurify from "dompurify";
import { useSyncExternalStore } from "react";
import { docMetaStore } from "./docMetaStore";
import { settingsStore } from "./settingsStore";
import { foreignCardStore } from "./foreignCardStore";
import { askNetwork, networkAllowed } from "./connectionStore";
import { isWebUrl, srcsetReachesWeb } from "./webUrl";
import { attributeWithoutFetches } from "./cssFetch";

const HELD_TITLE = "This image loads once the document is allowed to fetch.";
// The elements whose href is a link, which waits for a click; any other's (an SVG image, use, pattern) loads as it draws.
const LINKS = new Set(["a", "area"]);

let _holding = false;
let _held = 0;
let _installed = false;

function hold(node: Element, attr: string, v: string): void {
  node.removeAttribute(attr);
  node.setAttribute(`data-held-${attr.replace(":", "-")}`, v);
  _held++;
}

/** An element, by its node type: a node of another window (a popped-out note's) fails that window's `instanceof`. */
const isElement = (node: Node): node is Element => node.nodeType === 1;

function install(): void {
  if (_installed) return;
  _installed = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (!_holding || !isElement(node)) return;
    for (const attr of ["src", "srcset", "poster", "background"]) {
      const v = node.getAttribute(attr);
      if (v !== null && (attr === "srcset" ? srcsetReachesWeb(v) : isWebUrl(v))) hold(node, attr, v);
    }
    if (!LINKS.has(node.tagName.toLowerCase())) {
      for (const attr of ["href", "xlink:href"]) {
        const v = node.getAttribute(attr);
        if (v !== null && isWebUrl(v)) hold(node, attr, v);
      }
    }
    if (node.hasAttribute("data-held-src") && node.tagName === "IMG") {
      node.setAttribute("title", HELD_TITLE);
      node.classList.add("sol-md__held-img");
    }
    for (const { name, value } of [...node.attributes]) {
      const safe = attributeWithoutFetches(name, value);
      if (safe !== value) { node.setAttribute(name, safe); _held++; }
    }
  });
}

/** Rendered note HTML, made safe to insert; `nodeId` names the card it renders for. Re-render when the grant arrives
 *  (`useNetworkGrant`). */
export function sanitizeNoteHtml(html: string, nodeId?: string): string {
  install();
  _holding = !networkAllowed(nodeId);
  _held = 0;
  try {
    // A form would submit to its action and move the app's own page: its fields stay, the form goes. A <style> would
    // restyle the whole app, its prompts included.
    return DOMPurify.sanitize(html, { FORBID_TAGS: ["form", "style"] });
  } finally {
    if (_holding && _held > 0) askNetwork("note-images");
    _holding = false;
  }
}

/** Whether this document may fetch, for a memo of sanitized HTML to re-run on when the grant arrives. */
export function useNetworkGrant(nodeId?: string): boolean {
  useSyncExternalStore(settingsStore.subscribe, settingsStore.version);
  useSyncExternalStore(docMetaStore.subscribe, docMetaStore.version);
  useSyncExternalStore(foreignCardStore.subscribe, foreignCardStore.version);
  return networkAllowed(nodeId);
}
