// [[B3]] sameNodeEverywhere, [[components#The design system]] (DESIGN.md § Voice)
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { LandingGraph } from "./LandingGraph";
import { SocketLegendRows } from "../components/SocketLegend";
import { DashboardOverlay } from "../components/DashboardOverlay";
import { ReportOverlay } from "../components/ReportOverlay";
import { TablePopup } from "../components/TablePopup";
import { CubePopup } from "../components/CubePopup";
import { siteChrome } from "../siteChrome";
import { SurfaceLive, type SurfaceKind } from "./SurfaceLive";
import { PackPoster } from "./PackPoster";
import { VaultFlow } from "./VaultFlow";
import { HOME_HREF, SiteHeader, SiteFooter, DownloadLink, SiteShot } from "./siteNav";
import { Reveal, useRevealAnim, CableBoardScene, FnWall } from "./LandingScenes";
import { SITE_PAGES } from "./siteMeta";
import "./LandingPage.css";

type SurfaceTab = {
  id: string;
  label: string;
  title: string;
  summary: string;
  kind: SurfaceKind;
  alt: string;
  exampleLabel: string;
  exampleHref: string;
};

const SURFACES: SurfaceTab[] = [
  {
    id: "dashboards",
    label: "Dashboards",
    title: "Live boards with built-in filtering",
    summary:
      "Snap KPIs, charts, tables, and filters onto a full-screen board. Pills and dropdowns narrow several tables at once.",
    kind: "dashboard",
    alt: "A live Solenoid Dashboard of quarterly bookings: region and channel filters, the quarter's total, growth and best region, a monthly chart, a region mix, and the orders",
    exampleLabel: "Open Dashboard showcase",
    exampleHref: "/?seed=dashboard-showcase",
  },
  {
    id: "reports",
    label: "Reports",
    title: "Narrative documents that never go stale",
    summary:
      "Write Markdown with live {{ name }} embeds beside a rendered preview. Drop in formatted numbers, tables, charts, typeset math, or diagrams, and mail-merge up to 500 pages to HTML or straight into Obsidian.",
    kind: "report",
    alt: "A live Solenoid Report on the same bookings, with its monthly chart and region table",
    exampleLabel: "Open Report showcase",
    exampleHref: "/?seed=report-showcase",
  },
  {
    id: "html",
    label: "HTML Pages",
    title: "Your own layout, powered by the graph",
    summary:
      "Bring your own .html and .css when you want exact branding, typography, or print layout. Live numbers, charts, tables, and filters render straight into your markup with no JavaScript required.",
    kind: "html",
    alt: "A live custom HTML page of the same bookings, drawn from its own HTML and CSS",
    exampleLabel: "Open HTML showcase",
    exampleHref: "/?seed=html-showcase",
  },
];

function SurfaceShowcase() {
  const [active, setActive] = useState(0);
  const surface = SURFACES[active];

  return (
    <section className="sol-landing__section sol-surfaces">
      <div className="sol-surfaces__top">
        <div>
          <h2>One model, three live surfaces</h2>
          <p className="sol-landing__lede">
            Build the numbers once on the canvas, then show them as a board, a report, or a page.
          </p>
        </div>
        <div className="sol-surfaces__tabs" role="tablist" focusgroup="tablist inline" aria-label="Output surfaces">
          {SURFACES.map((s, i) => (
            <button
              key={s.id}
              id={`surface-tab-${s.id}`}
              type="button"
              role="tab"
              aria-selected={i === active}
              aria-controls={`surface-panel-${s.id}`}
              className={`sol-surfaces__tab${i === active ? " is-active" : ""}`}
              onClick={() => setActive(i)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div
        id={`surface-panel-${surface.id}`}
        className="sol-surfaces__panel"
        role="tabpanel"
        aria-labelledby={`surface-tab-${surface.id}`}
      >
        <div className="sol-surfaces__meta">
          <div className="sol-surfaces__copy">
            <h3>{surface.title}</h3>
            <p>{surface.summary}</p>
          </div>
          <a className="sol-landing__link-pill" href={surface.exampleHref}>
            {surface.exampleLabel} →
          </a>
        </div>
        <div className="sol-surfaces__frame">
          <SurfaceLive kind={surface.kind} fallback={<div className="sol-surfaces__pending" role="img" aria-label={surface.alt} />} />
        </div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  const anim = useRevealAnim();
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const [demoHint, setDemoHint] = useState(
    "Live graph: filter Region or Channel on the canvas, or preview the live Sales board and Q3 brief driven by the same table.",
  );

  useEffect(() => {
    document.title = SITE_PAGES.about.title;
  }, []);

  // The embedded Report/Dashboard previews are read-only showcases off the main app shell.
  useMemo(() => {
    siteChrome.set({ export: false, dock: false });
  }, []);
  useEffect(() => () => siteChrome.reset(), []);

  return (
    <div className={`sol-landing${anim ? " sol-landing--anim" : ""}`}>
      <div className="sol-landing__inner">
        <SiteHeader current={HOME_HREF} />

        <main>
          <section className="sol-landing__hero">
            <div className="sol-landing__hero-copy">
              <h1>Your workbooks, now in node-graph form.</h1>
              <p>
                Open an Excel workbook, CSV, or Obsidian folder on a canvas where every step is a
                card you can see, and build boards, reports, and pages from the same graph.
              </p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="/">
                  Open Solenoid
                </a>
                <DownloadLink />
              </div>
            </div>
            <div className="sol-landing__hero-card">
              <ul className="sol-landing__hero-points">
                <li><strong>Works alongside Excel.</strong> Open <code>.xlsx</code>, CSV, and Parquet tables, and write formulas the way you would in Excel.</li>
                <li><strong>Built for Obsidian.</strong> Pull in vault data &amp; note properties, transform &amp; analyze, write back updated properties &amp; new notes.</li>
              </ul>
            </div>
          </section>

          <section className="sol-landing__demo">
            {/* One branch mounts: a phone never builds the live graph, a desktop never fetches the phone's still. The CSS
                still hides the other in the prerendered page, before this runs. */}
            {!phone && <div className="sol-landing__demo-desktop">
              <LandingGraph onSceneHint={setDemoHint} />
              <p className="sol-landing__demo-note">{demoHint}</p>
            </div>}
            {phone && <div className="sol-landing__demo-mobile">
              <a href="/" className="sol-landing__demo-still">
                <SiteShot
                  id="hero-mobile"
                  alt="A solar payback model in Solenoid with live inputs, currency units, a 25-year chart, and a break-even date"
                  width={960}
                  height={600}
                  eager
                />
                <span className="sol-landing__demo-still-cta">Open the live canvas →</span>
              </a>
            </div>}
          </section>

          <SurfaceShowcase />

          <section className="sol-landing__section">
            <Reveal>
              <h2>Typed sockets and cables</h2>
              <p className="sol-landing__lede">
                Every socket and cable is colored by data type and shaped by size: circle for a
                single value, square for a list, grid for a matrix. Incompatible wires are blocked
                up front, so dates, numbers, and text cannot get mixed up silently.
              </p>
            </Reveal>
            <div className="sol-landing__sockets-grid">
              <CableBoardScene />
              <div className="sol-landing__sockets-legend">
                <div className="sol-landing__sockets-head">
                  <span className="sol-landing__hero-card-heading">Socket types</span>
                  <span className="sol-landing__sockets-scale" aria-hidden="true">Value · List · Matrix</span>
                </div>
                <SocketLegendRows />
              </div>
            </div>
          </section>

          <section className="sol-landing__section">
            <div className="sol-landing__pair">
              <Reveal className="sol-tile">
                <div className="sol-tile__media">
                  <SiteShot
                    id="units"
                    alt="Road-trip distances in miles summed, divided by hours into average speed, converted to mph and kilometers, beside fuel cost in dollars"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-tile__body">
                  <h3>Units that travel</h3>
                  <p>
                    Values carry physical and currency units through every step, chart axis, and KPI.
                    Divide <code>300 km</code> by <code>5 hr</code> for <code>60 km/h</code>,
                    multiply <code>2 m</code> by <code>4 m</code> for <code>8 m²</code>, and catch{" "}
                    <code>5 m + 3 kg</code> as <code>#UNIT!</code> before a mistake slips through.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/?seed=dimensional-flow">Types &amp; shapes →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-tile" delay={70}>
                <div className="sol-tile__media">
                  <SiteShot
                    id="formulas"
                    alt="A mortgage payment calculated forward with PMT beside an Equation node solving the same relation backwards for the largest loan a budget allows"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-tile__body">
                  <h3>Solve for any variable</h3>
                  <p>
                    Enter a relation once in Equation without rearranging it. Supply every variable
                    except one and Solenoid solves for the missing value, forwards or backwards.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/?seed=equation-solver">Equation solver →</a>
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Where spreadsheets run out of road</h2>
              <p className="sol-landing__lede">
                Keep tabular work clean, model nested data without flattening it, and connect your
                notes and files directly into the graph.
              </p>
            </Reveal>
            <div className="sol-landing__bento">
              <Reveal className="sol-tile">
                <div className="sol-tile__media">
                  <SiteShot
                    id="cubes"
                    alt="A Cube of neighborhoods, each row holding its own table of apartments, and one neighborhood's apartments drilled into"
                    width={2455}
                    height={1292}
                  />
                </div>
                <div className="sol-tile__body">
                  <h3>Tables, pivots, and nested Cubes</h3>
                  <p>
                    Filter, join, group, and pivot tables without tangled formulas. Store nested
                    data in Cubes, like neighborhoods holding their own apartment tables, so you can
                    roll up and drill in without flattening into lookup sheets.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/?seed=apartment-hunt">Apartment hunt →</a>
                    <a href="/?seed=table-verbs">Table verbs →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-tile" delay={70}>
                <div className="sol-tile__media">
                  <SiteShot
                    id="optimize"
                    alt="Two maps of Alabama: which operator covers each site today, with overlapping territories and long cross-state runs, and the optimized assignment in compact regions around each home base"
                    width={1524}
                    height={840}
                  />
                </div>
                <div className="sol-tile__body">
                  <h3>Optimization beyond Simplex LP</h3>
                  <p>
                    Go past Excel&apos;s Simplex LP with routing, scheduling, assignment, shortest
                    path, and Pareto trade-offs. Stress-test multi-criteria choices with Decision
                    Matrix deal-breakers and sensitivity flip points.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/?seed=optimize">Optimization examples →</a>
                    <a href="/?seed=decision-matrix">Decision Matrix →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-tile">
                <div className="sol-tile__media">
                  <PackPoster id="chemistry" name="Chemistry Basics" className="sol-packs__poster--tile" />
                </div>
                <div className="sol-tile__body">
                  <h3>Modular domain packs</h3>
                  <p>
                    Keep the core workspace uncluttered and switch on specialized nodes, units, and
                    functions only when a model needs them, from data science and signal processing
                    to circuits, fluids, and chemistry.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/packs">Browse packs →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-tile" delay={70}>
                <div className="sol-tile__media">
                  <VaultFlow />
                </div>
                <div className="sol-tile__body">
                  <h3>Obsidian vaults and local files</h3>
                  <p>
                    Read folders of Obsidian notes and TaskNotes as typed tables, join them with
                    Excel workbooks, CSV, or Parquet files, and write computed properties or reports
                    back after reviewing a line-by-line change plan.
                  </p>
                  <div className="sol-tile__links">
                    <a href="/obsidian">Obsidian integration →</a>
                    <a href="/?seed=vault-as-a-table">Vault as a table →</a>
                  </div>
                </div>
              </Reveal>
            </div>
          </section>

          <section className="sol-landing__section sol-landing__manifesto">
            <Reveal>
              <h2>File over app</h2>
              <p className="sol-landing__lede">
                Solenoid envisions a future of knowledge work where information flows freely from
                notes, to tables, to charts, all through open file formats and open protocols.
                Obsidian and its{" "}
                <a href="https://stephango.com/file-over-app" target="_blank" rel="noreferrer">
                  file-over-app
                </a>{" "}
                philosophy directly inspired Solenoid. I wanted to make something to help people
                break free not just of Excel, but of the rigid spreadsheet grid entirely. Tables
                are a way of organizing data, but row-column references don&apos;t tell you
                anything about the world.
              </p>
              <p className="sol-landing__lede">
                So your work stays in files you own. On desktop, each document is a plain JSON file
                in a folder you choose, with its notes, formulas, and tables written out as text.
                Your data stays in Excel workbooks, CSV, Parquet, and Markdown, and results are
                written back as files. Any app or agent can read them offline, with no login, no API
                key, and no permission from us.
              </p>
              <p className="sol-landing__lede">
                <a href="https://interoperable.md/" target="_blank" rel="noreferrer">
                  Interoperability requires no permission.
                </a>
              </p>
            </Reveal>
          </section>

          <section className="sol-landing__section sol-landing__parity">
            <Reveal>
              <h2>Excel parity</h2>
              <p className="sol-landing__lede">
                Already know Excel? Solenoid keeps Excel&apos;s function names, syntax, and
                calculation rules across nearly 400 functions, and reads <code>.xlsx</code> tables
                directly.
              </p>
            </Reveal>
            <FnWall />
          </section>

          <section className="sol-landing__strip">
            <Reveal className="sol-landing__strip-in">
              <p>
                Solenoid is free and open source. Use it in your browser, or download the desktop
                app for Windows and Linux.
              </p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="/">Open Solenoid</a>
                <DownloadLink />
              </div>
              <div className="sol-landing__strip-links">
                <span>Try a real example:</span>
                <a href="/?seed=dashboard-showcase">Dashboard showcase</a>
                <span aria-hidden="true">·</span>
                <a href="/?seed=report-showcase">Report showcase</a>
                <span aria-hidden="true">·</span>
                <a href="/examples">All examples</a>
              </div>
            </Reveal>
          </section>
        </main>

        <SiteFooter />
      </div>
      <DashboardOverlay />
      <ReportOverlay />
      <TablePopup />
      <CubePopup />
    </div>
  );
}

/** The width the landing CSS lays out a phone at (`LandingPage.css`, max-width: 680px). */
const PHONE = "(max-width: 680px)";
const isPhone = () => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;
function subscribePhone(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(PHONE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
