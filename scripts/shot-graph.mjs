// Loads a graph into the live app and screenshots it, for seeing a change on a real canvas.
// Starts the dev server if it is down. The graph opens as the only document of a fresh profile.
//   node scripts/shot-graph.mjs <graph.json> [--out file.png] [steps…] [--wait ms] [--full]
// The graph is a saved graph (`.dev/current-graph.json` works as is) or the short form:
//   { "nodes": [ { "id": "l1", "type": "LambdaNode", "init": { "params": "", "expr": "@x * 2" } },
//                { "id": "f1", "type": "FrameInputNode", "lambdaKeys": ["fn1"],
//                  "frame": [ { "name": "x", "cells": [1, 2, 3] }, { "name": "y", "expr": "λ1" } ] } ],
//     "cables": [ "l1.result -> f1.fn1" ] }
// A node without x/y is placed by its depth in the cable graph. `frame` builds a Frame Input's frameText
// (a column's type is inferred from its cells unless given). Prints every node's text; the app re-ids
// nodes on load, so each line starts with the node's title. Examples to copy: scripts/shot-graphs/.
// Steps run in order after the load, and every node's text is printed again after them:
//   --popup [N]          open the Nth frame chip's table (1 by default); the shot is then that popup
//   --click <css>        click the first match
//   --hover <css>        move the mouse onto the first match and leave it there (a :hover state, a tooltip)
//   --click-edge <css>   click the first match 5px in from its top-left corner (a popup's overlay, outside the card)
//   --type <css> <text>  focus the first match, select all, type the text
//   --press <key>        press a key (Enter, Escape, Tab…) or a combo (Control+Shift+Equal)
//   --eval <js>          evaluate an expression in the page and print its JSON (a layout measurement)
//   --hscroll <css> <px> scroll the first match sideways to that many px (a wide table's scroller)
//   --wheel <css> <dy>   turn the wheel by dy (negative zooms in) over the first match's center
//   --drag <css> <dx> <dy>  press the first match's center, move by (dx, dy) screen px, release; prints each card's box before and after
// --shot <css> crops the shot to the first match (a popup opened by a --click: `--shot .sol-popup`).
// --setting key=value opens with that app setting (Settings' key, JSON value): --setting wasmEngine=false.
// --size 390x844 shoots a phone (mobile UA, coarse pointer, touch) instead of the 1600×1000 desktop; --click taps and --drag drags a finger there.
// --insets 40,28 reports a status bar and a gesture bar of those heights through env(safe-area-inset-top/bottom), as
// an edge-to-edge Android app's WebView does (docs/android.md): every surface must clear them.
// Card formulas edit in the formula popup: --click .solenoid-expr__rendered, then --type .fx-editor__input.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { browserPath } from "./browser.mjs";
import { expand } from "../src/graph/agent/expand.mjs";

const argv = process.argv.slice(2);
const opt = { out: join(tmpdir(), "solenoid-shot.png"), steps: [], wait: 1500, full: false, file: null };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--out") opt.out = argv[++i];
  else if (a === "--click") opt.steps.push({ click: argv[++i] });
  else if (a === "--hover") opt.steps.push({ hover: argv[++i] });
  else if (a === "--click-edge") opt.steps.push({ click: argv[++i], edge: true });
  else if (a === "--rclick") opt.steps.push({ click: argv[++i], right: true });
  else if (a === "--type") opt.steps.push({ type: argv[++i], text: argv[++i] });
  else if (a === "--press") opt.steps.push({ press: argv[++i] });
  else if (a === "--eval") opt.steps.push({ evaluate: argv[++i] });
  else if (a === "--media") opt.steps.push({ media: argv[++i] });
  else if (a === "--hscroll") opt.steps.push({ hscroll: argv[++i], px: Number(argv[++i]) });
  else if (a === "--wheel") opt.steps.push({ wheel: argv[++i], dy: Number(argv[++i]) });
  else if (a === "--drag" || a === "--drag-hold") opt.steps.push({ drag: argv[++i], dx: Number(argv[++i]), dy: Number(argv[++i]), hold: a === "--drag-hold" });
  else if (a === "--wait") opt.wait = Number(argv[++i]);
  else if (a === "--palette") opt.palette = argv[++i];
  else if (a === "--light") opt.light = true;
  else if (a === "--setting") { const [k, v] = argv[++i].split("="); (opt.settings ??= {})[k] = JSON.parse(v); }
  else if (a === "--local") { const [k, ...v] = argv[++i].split("="); (opt.local ??= {})[k] = v.join("="); }
  else if (a === "--full") opt.full = true;
  else if (a === "--shot") opt.shot = argv[++i];
  else if (a === "--size") { const [w, h] = argv[++i].split("x").map(Number); opt.size = { width: w, height: h }; }
  else if (a === "--scale") opt.scale = Number(argv[++i]);
  else if (a === "--insets") { const [top, bottom] = argv[++i].split(",").map(Number); opt.insets = { top, bottom }; }
  else if (a === "--popup") opt.steps.push({ popup: /^\d+$/.test(argv[i + 1] ?? "") ? Number(argv[++i]) : 1 });
  else opt.file = a;
}
if (!opt.file) { console.error("usage: node scripts/shot-graph.mjs <graph.json> [--out file.png] [--popup [N]] [--click css] [--hover css] [--click-edge css] [--type css text] [--press key] [--eval js] [--hscroll css px] [--wheel css dy] [--drag css dx dy] [--drag-hold css dx dy]… [--wait ms] [--palette name] [--light] [--setting key=value] [--full] [--shot css] [--size WxH] [--insets top,bottom] [--scale N]"); process.exit(2); }

// A text-form file (the AI grounding's format) is validated and read by the app's own reader first.
const source = readFileSync(opt.file, "utf8");
const asJson = source.trimStart().startsWith("{") ? source
  : execFileSync(process.execPath, ["scripts/vite-run.mjs", "scripts/validate-graph.ts", opt.file, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const graph = expand(JSON.parse(asJson));
execFileSync(process.execPath, [fileURLToPath(new URL("./dev-up.mjs", import.meta.url))], { stdio: "inherit" });

const browser = await puppeteer.launch({ executablePath: browserPath(), headless: true, args: ["--no-sandbox", "--window-size=1600,1000"] });
try {
  const page = await browser.newPage();
  await page.setViewport({ ...(opt.size ? { ...opt.size, isMobile: true, hasTouch: true } : { width: 1600, height: 1000 }), deviceScaleFactor: opt.scale || 1 });
  if (opt.insets) {
    const { top, bottom } = opt.insets;
    await (await page.createCDPSession()).send("Emulation.setSafeAreaInsetsOverride", {
      insets: { top, topMax: top, bottom, bottomMax: bottom, left: 0, leftMax: 0, right: 0, rightMax: 0 },
    });
  }
  if (opt.size) {
    // The phone model, not just a touch viewport: a mobile UA and (pointer: coarse) before the app loads.
    await page.setUserAgent(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
      { mobile: true, platform: "Android", platformVersion: "14", architecture: "", model: "Pixel 8", brands: [] },
    );
    await page.evaluateOnNewDocument(() => {
      const orig = window.matchMedia.bind(window);
      window.matchMedia = (q) => /pointer:\s*coarse/.test(q)
        ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }
        : orig(q);
    });
  }
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") console.log(`[console.error] ${m.text()}`); });
  const doc = { id: "shot", name: graph.label ?? "Shot", graph, updatedAt: Date.now() };
  await page.evaluateOnNewDocument((doc, palette, light, settings, local) => {
    if (sessionStorage.getItem("shot-seeded")) return;
    sessionStorage.setItem("shot-seeded", "1");
    localStorage.clear();
    localStorage.setItem("solenoid.docs.index.a", JSON.stringify({ seq: 1, currentId: doc.id, docs: [{ id: doc.id, name: doc.name, updatedAt: doc.updatedAt }] }));
    localStorage.setItem(`solenoid.docs.doc.${doc.id}.a`, JSON.stringify({ seq: 2, doc }));
    if (palette) localStorage.setItem("solenoid.palette", palette);
    if (light) localStorage.setItem("solenoid.theme", JSON.stringify({ accent: "gold", mode: "light" }));
    if (settings) localStorage.setItem("solenoid.settings", JSON.stringify(settings));
    for (const [k, v] of Object.entries(local ?? {})) localStorage.setItem(k, v);
  }, doc, opt.palette ?? null, !!opt.light, opt.settings ?? null, opt.local ?? null);
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e?.message ?? e)));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") pageErrors.push(m.text()); });
  // The app swaps a document it can't load for a seed, and a cold dev server reloads the page once while it
  // optimizes; so check every node of the file is on the canvas, reseed and reload once, then fail loudly.
  // The app gives nodes ids of its own, so the check is the card count.
  const onCanvas = () => page.evaluate(() => document.querySelectorAll(".react-flow__node").length);
  for (let attempt = 0; ; attempt++) {
    await page.goto("http://localhost:1420", { waitUntil: "networkidle2", timeout: 90_000 });
    await page.waitForSelector(".solenoid-node", { timeout: 30_000 });
    await new Promise((r) => setTimeout(r, 300));
    const shown = await onCanvas();
    if (shown === graph.nodes.length) break;
    if (attempt >= 1) {
      console.error(`shot-graph: the canvas is not this graph: it shows ${shown} cards, the file has ${graph.nodes.length} (an unknown type, a bad init or a bad cable makes the app load a seed instead)`);
      for (const e of pageErrors.slice(-10)) console.error("  page:", e.slice(0, 300));
      await browser.close();
      process.exit(1);
    }
    await page.evaluate(() => sessionStorage.removeItem("shot-seeded"));
  }
  await page.click(".solenoid-nav__btn--fit").catch(() => {});
  await new Promise((r) => setTimeout(r, opt.wait));

  const printTexts = async () => {
    const texts = await page.evaluate(() => [...document.querySelectorAll(".react-flow__node")]
      .map((n) => (n.innerText ?? "").replace(/\s*\n\s*/g, " | ").slice(0, 600)));
    for (const t of texts) console.log(t);
    if (texts.some((t) => t.includes("node type isn’t available here"))) console.error("shot-graph: a node's type is unknown (check its class name)");
  };
  await printTexts();

  let popupOpen = false;
  for (const step of opt.steps) {
    if (step.click && opt.size && !step.edge) {
      const el = await page.$(step.click);
      if (!el) throw new Error(`no match for ${step.click}`);
      const b = await el.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    }
    else if (step.hover) { await page.hover(step.hover); await new Promise((r) => setTimeout(r, 400)); }
    else if (step.click) await page.click(step.click, { ...(step.edge ? { offset: { x: 5, y: 5 } } : {}), ...(step.right ? { button: "right" } : {}) });
    else if (step.type) {
      await page.click(step.type);
      await page.keyboard.down("Control");
      await page.keyboard.press("KeyA");
      await page.keyboard.up("Control");
      await page.keyboard.type(step.text);
    } else if (step.press) {
      // A combo like Control+Shift+Equal holds each modifier around the last key.
      const keys = step.press.split("+");
      const last = keys.pop();
      for (const k of keys) await page.keyboard.down(k);
      await page.keyboard.press(last);
      for (const k of keys.reverse()) await page.keyboard.up(k);
    }
    else if (step.media) await page.emulateMediaType(step.media === "screen" ? null : step.media);
    else if (step.evaluate) {
      console.log("eval:", JSON.stringify(await page.evaluate(step.evaluate)));
    }
    else if (step.hscroll) {
      await page.$eval(step.hscroll, (el, px) => { el.scrollLeft = px; }, step.px);
      await new Promise((r) => setTimeout(r, 200));
    }
    else if (step.wheel) {
      const b = await (await page.$(step.wheel)).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.wheel({ deltaY: step.dy });
      await new Promise((r) => setTimeout(r, 200));
    }
    else if (step.drag) {
      const boxes = () => page.evaluate(() => [...document.querySelectorAll(".solenoid-node")]
        .map((n) => { const r = n.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`; }));
      console.log("cards before drag:", (await boxes()).join(" | "));
      const el = await page.$(step.drag);
      if (!el) throw new Error(`no match for ${step.drag}`);
      const b = await el.boundingBox();
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      if (opt.size) {
        await page.touchscreen.touchStart(x, y);
        for (let k = 1; k <= 10; k++) await page.touchscreen.touchMove(x + (step.dx * k) / 10, y + (step.dy * k) / 10);
        if (!step.hold) await page.touchscreen.touchEnd();
      } else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let k = 1; k <= 10; k++) await page.mouse.move(x + (step.dx * k) / 10, y + (step.dy * k) / 10);
        if (!step.hold) await page.mouse.up();
      }
      console.log("cards after drag: ", (await boxes()).join(" | "));
    }
    else if (step.popup) {
      const chips = await page.$$(".solenoid-array-chip--frame");
      if (!chips[step.popup - 1]) throw new Error(`no frame chip #${step.popup} (found ${chips.length})`);
      await chips[step.popup - 1].click();
      popupOpen = true;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  if (opt.steps.length) {
    console.log("--- after steps ---");
    await printTexts();
  }
  let clip;
  if (opt.shot) {
    clip = await page.$eval(opt.shot, (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  } else if (popupOpen && await page.$(".table-popup")) {
    clip = await page.evaluate(() => {
      const p = document.querySelector(".table-popup");
      const r = p?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    });
  } else if (!opt.full) {
    clip = await page.evaluate(() => {
      const rs = [...document.querySelectorAll(".react-flow__node")].map((n) => n.getBoundingClientRect());
      if (!rs.length) return null;
      const x = Math.max(0, Math.min(...rs.map((r) => r.left)) - 24), y = Math.max(0, Math.min(...rs.map((r) => r.top)) - 24);
      const w = Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + 24) - x;
      const h = Math.min(innerHeight, Math.max(...rs.map((r) => r.bottom)) + 24) - y;
      return { x, y, width: w, height: h };
    });
  }
  await page.screenshot({ path: opt.out, ...(clip ? { clip } : {}) });
  console.log(`saved ${opt.out}`);
} finally {
  await browser.close();
}
