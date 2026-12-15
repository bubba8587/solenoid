// Snapshots each site page's text (headings, paragraphs, list items, links) into prerender/<page>.html; the build pastes it into dist/<page>.html's
// #root (vite.config.ts sitePageHtml), so crawlers and link previews read the page without running JavaScript, and
// React replaces the snapshot when it mounts. Vercel's build can't run a browser, so the snapshots are committed.
// Run after changing a site page's copy (prerender.test.ts fails until you do):  node scripts/prerender-site.mjs
// It reads the pages off the dev server (scripts/dev-up.mjs, started if down): the text is the same source a build
// renders, without a production build per run. A page is ready when its h1 is, not when the network is quiet: the
// live scenes and the demo vault keep fetching. Nothing is written until every page has its snapshot.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { browserPath } from "./browser.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// Windows runs npm and npx as .cmd shims, which only a shell can start.
const shell = process.platform === "win32";
const PAGES = { about: "/about", obsidian: "/obsidian", download: "/download", examples: "/examples", packs: "/packs" };
const ORIGIN = "http://localhost:1420";

execFileSync("node", ["scripts/dev-up.mjs"], { cwd: root, stdio: "inherit" });

// Plain text only: headings, paragraphs, list items and links, in reading order. Scenes and styling stay out.
function snapshotText() {
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const attr = (t) => esc(t).replace(/"/g, "&quot;");
  const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll("#root h1, #root h2, #root h3, #root p, #root li, #root a")) {
    if (el.closest(".react-flow, button, [aria-hidden='true']")) continue;
    // A link inside a heading, paragraph or list item is written with it.
    if (el.tagName === "A" && el.parentElement?.closest("h1, h2, h3, p, li")) continue;
    const t = text(el);
    if (!t || seen.has(el.tagName + t)) continue;
    seen.add(el.tagName + t);
    const inline = (node) => [...node.childNodes].map((c) =>
      c.nodeType === 3 ? esc(c.textContent.replace(/\s+/g, " "))
        : c.tagName === "A" && c.getAttribute("href") ? `<a href="${attr(c.getAttribute("href"))}">${esc(text(c))}</a>`
          : c.nodeType === 1 ? inline(c) : "").join("");
    const tag = el.tagName.toLowerCase();
    if (tag === "a") { const href = el.getAttribute("href"); if (href) out.push(`<p><a href="${attr(href)}">${esc(t)}</a></p>`); continue; }
    out.push(`<${tag}>${inline(el).replace(/\s+/g, " ").trim()}</${tag}>`);
  }
  return out.join("\n");
}

async function snapshot(page, path) {
  await page.goto(`${ORIGIN}${path}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector("#root h1", { timeout: 30_000 });
  await new Promise((r) => setTimeout(r, 1000));
  return page.evaluate(snapshotText);
}

const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox"] });
const snapshots = {};
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  for (const [name, path] of Object.entries(PAGES)) {
    try { snapshots[name] = await snapshot(page, path); }
    catch (e) {
      console.log(`${path}: ${e.message.split("\n")[0]}; trying once more`);
      snapshots[name] = await snapshot(page, path);
    }
  }
} finally {
  await browser.close();
}

mkdirSync(`${root}prerender`, { recursive: true });
for (const [name, html] of Object.entries(snapshots)) {
  writeFileSync(`${root}prerender/${name}.html`, html + "\n");
  console.log(`prerender/${name}.html  ${(html.length / 1024).toFixed(0)} KB`);
}
// Records what these snapshots were made from; prerender.test.ts fails when the sources move on without a rerun.
execFileSync("npx", ["vitest", "run", "tests/graph/landing/prerender.test.ts"], { cwd: root, stdio: "inherit", shell, env: { ...process.env, UPDATE_PRERENDER: "1" } });
