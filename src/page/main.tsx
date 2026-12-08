// [[B18]] safeToShare, [[dashboards-and-html-pages#Page windows]]
// A page window's renderer: the page the app sends (`pageWindow.ts`), its values drawn as the overlay draws them, and
// its scripts run once it is drawn. It holds no graph and can call nothing in the app; `window.solenoid` is what its
// scripts read.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { createPortal } from "react-dom";
import { decodePayload, type PagePayload } from "../graph/pageWindowPayload";
import { PAGE_SCOPE, SLOT_ATTR } from "../graph/htmlPageText";
import { PageSlotView, isPageFigure } from "../graph/components/pageSlot";
import { FigureScope } from "../graph/components/seriesColors";
import { ErrorBoundary } from "../graph/components/ErrorBoundary";
import "@fontsource-variable/atkinson-hyperlegible-next/index.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css";
import "@fontsource-variable/atkinson-hyperlegible-mono/index.css";
import "@fontsource-variable/atkinson-hyperlegible-mono/wght-italic.css";
import "../App.css";
import "../graph/components/Markdown.css";
import "../graph/components/ReportOverlay.css";
import "../graph/components/DashboardOverlay.css";
import "../graph/components/HtmlPageOverlay.css";

type Listener = (values: Record<string, unknown>) => void;

declare global {
  interface Window {
    __solenoidQueue?: string[];
    __solenoidPush?: (text: string) => void;
    solenoid?: { values: Record<string, unknown>; onUpdate(fn: Listener): () => void; page: { title: string; file: string } };
  }
}

const listeners = new Set<Listener>();
let receive: (p: PagePayload) => void = () => {};
let latest: PagePayload | null = null;

/** The page scripts' view of it: its values, a call on each new set, and its name. */
window.solenoid = {
  values: {},
  onUpdate(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  page: { title: "", file: "" },
};

const scriptKey = (p: PagePayload) => JSON.stringify(p.scripts);

window.__solenoidPush = (text: string) => {
  const p = decodePayload(text);
  // A new body or new scripts start the page over: its scripts set themselves up once, against the page as written.
  if (latest && (latest.body !== p.body || scriptKey(latest) !== scriptKey(p)) && (latest.scripts.length || p.scripts.length)) {
    location.reload();
    return;
  }
  latest = p;
  receive(p);
};

for (const t of window.__solenoidQueue ?? []) window.__solenoidPush(t);
window.__solenoidQueue = [];

/** Runs the scripts in order, as a page's own would: a web one loads before the next starts. */
async function runScripts(scripts: PagePayload["scripts"]): Promise<void> {
  for (const s of scripts) {
    const el = document.createElement("script");
    if (s.module) el.type = "module";
    if ("web" in s) {
      el.src = s.web;
      await new Promise<void>((done) => { el.onload = el.onerror = () => done(); document.body.appendChild(el); });
    } else {
      el.textContent = s.text;
      document.body.appendChild(el);
    }
  }
}

function Page() {
  const [page, setPage] = useState<PagePayload | null>(null);
  useLayoutEffect(() => {
    receive = setPage;
    if (latest) setPage(latest);
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<{ el: HTMLElement; name: string; highlight: boolean }[]>([]);
  const body = page?.body;
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || body === undefined) return;
    root.innerHTML = body;
    setSlots([...root.querySelectorAll<HTMLElement>(`[${SLOT_ATTR}]`)].map((el) => ({
      el, name: el.getAttribute(SLOT_ATTR) ?? "", highlight: el.hasAttribute("data-sol-hl"),
    })));
  }, [body]);
  // The app's theme, as its own root holds it.
  useLayoutEffect(() => {
    if (!page) return;
    const root = document.documentElement;
    for (const [k, v] of Object.entries(page.theme.vars)) if (v === null) root.style.removeProperty(k); else root.style.setProperty(k, v);
    root.setAttribute("data-theme", page.theme.mode);
    root.style.colorScheme = page.theme.mode;
    document.title = page.title;
  }, [page]);
  // Once drawn: the values for the scripts, then the scripts the first time and the update call after.
  const ran = useRef(false);
  useEffect(() => {
    if (!page || (slots.length === 0 && Object.keys(page.slots).length > 0 && body?.includes(SLOT_ATTR))) return;
    window.solenoid!.values = page.values;
    window.solenoid!.page = { title: page.title, file: page.fileName };
    if (!ran.current) { ran.current = true; void runScripts(page.scripts); }
    else for (const fn of listeners) { try { fn(page.values); } catch (e) { console.error(e); } }
    if (page.anchor !== undefined) {
      const to = page.anchor ? document.getElementById(page.anchor) : null;
      (to ?? document.body).scrollIntoView({ block: "start" });
    }
  }, [page, slots, body]);
  for (const s of slots) s.el.classList.toggle("sol-htmlpage__slot--box", isPageFigure(page?.slots[s.name]?.value));
  return (
    <div className="sol-htmlpage sol-htmlpage--window">
      <div className="sol-htmlpage__scroll">
        {page?.error && !page.body ? (
          <div className="sol-htmlpage__empty"><span className="sol-htmlpage__code">{page.error.code}</span> {page.error.message}</div>
        ) : null}
        <style>{page?.css ?? ""}</style>
        <div ref={ref} className={PAGE_SCOPE} />
        {slots.map((s, i) => createPortal(
          <FigureScope.Provider key={`${s.name}:${i}`} value={s.el}>
            <PageSlotView value={page?.slots[s.name]?.value} name={s.name} ann={page?.slots[s.name]?.ann} highlight={s.highlight} />
          </FigureScope.Provider>,
          s.el,
        ))}
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(<ErrorBoundary scope="app" label="Page window"><Page /></ErrorBoundary>);
