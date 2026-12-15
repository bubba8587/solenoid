// [[B3]] sameNodeEverywhere, [[components#The design system]] (DESIGN.md § Voice)
import { useEffect, useMemo, useState } from "react";
import { LandingGraph } from "./LandingGraph";
import { SocketLegendRows } from "../components/SocketLegend";
import { DashboardOverlay } from "../components/DashboardOverlay";
import { ReportOverlay } from "../components/ReportOverlay";
import { TablePopup } from "../components/TablePopup";
import { CubePopup } from "../components/CubePopup";
import { siteChrome } from "../siteChrome";
import { HOME_HREF, SiteHeader, SiteFooter, DownloadLink, SiteShot } from "./siteNav";
import { Reveal, useRevealAnim, CableBoardScene, FnWall } from "./LandingScenes";
import { SITE_PAGES } from "./siteMeta";
import "./LandingPage.css";

type SurfaceTab = {
  id: string;
  label: string;
  title: string;
  summary: string;
  shot: string;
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
      "Snap KPIs, charts, tables, and filters onto a full-screen board. Interactive pills and dropdowns narrow multiple tables at once, and every tile links straight back to its formula on the canvas.",
    shot: "dashboard",
    alt: "A Solenoid Dashboard showing live revenue KPIs, a line chart, target gauge, channel treemap, deal funnel, monthly table, and embedded report",
    exampleLabel: "Open Dashboard showcase",
    exampleHref: "/?seed=dashboard-showcase",
  },
  {
    id: "reports",
    label: "Reports",
    title: "Narrative documents that never go stale",
    summary:
      "Write Markdown with live {{ name }} embeds beside a rendered preview. Drop in formatted numbers, tables, charts, typeset math, or diagrams, and mail-merge up to 500 pages to HTML or straight into Obsidian.",
    shot: "report",
    alt: "The Solenoid Report surface showing a Markdown template beside its rendered preview with a live table and bookings chart",
    exampleLabel: "Open Report showcase",
    exampleHref: "/?seed=report-showcase",
  },
  {
    id: "html",
    label: "HTML Pages",
    title: "Your own layout, powered by the graph",
    summary:
      "Bring your own .html and .css when you want exact branding, typography, or print layout. Live numbers, charts, tables, and filters render straight into your markup with no JavaScript required.",
    shot: "htmlpage",
    alt: "A custom-styled quarterly report rendered by Solenoid's HTML Page node with live tables and charts",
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
            Keep every calculation auditable on the canvas, and hand readers the view they actually need.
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
          <SiteShot id={surface.shot} alt={surface.alt} width={1320} height={860} />
        </div>
      </div>
    </section>
  );
}

export default function LandingPage() {
  const anim = useRevealAnim();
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
              <h1>Live dashboards, reports, and HTML pages from your files.</h1>
              <p>
                Open an Excel workbook, CSV, or Obsidian folder on a traceable canvas where every
                step stays visible. Update the source file and every board, report, and page wired
                to it updates automatically.
              </p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="/">
                  Open Solenoid
                </a>
                <DownloadLink />
              </div>
            </div>
            <div className="sol-landing__hero-card">
              <div className="sol-landing__hero-card-heading">Built to work with your files</div>
              <ul className="sol-landing__hero-points">
                <li><strong>Works alongside Excel.</strong> Read <code>.xlsx</code>, CSV, and Parquet tables with familiar Excel syntax.</li>
                <li><strong>Built for Obsidian.</strong> Query vault folders and TaskNotes, then write computed results back.</li>
                <li><strong>Fully auditable.</strong> Jump from any dashboard KPI or report chart straight back to its formula.</li>
                <li><strong>Local and open.</strong> Plain JSON files on your machine. Free, MIT licensed, no accounts.</li>
              </ul>
            </div>
          </section>

          <section className="sol-landing__demo">
            <div className="sol-landing__demo-desktop">
              <LandingGraph onSceneHint={setDemoHint} />
              <p className="sol-landing__demo-note">{demoHint}</p>
            </div>
            <div className="sol-landing__demo-mobile">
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
            </div>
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
              <Reveal className="sol-card">
                <div className="sol-card__media">
                  <SiteShot
                    id="units"
                    alt="Road-trip distances in miles summed, divided by hours into average speed, converted to mph and kilometers, beside fuel cost in dollars"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Units that travel</h3>
                  <p>
                    Values carry physical and currency units through every step, chart axis, and KPI.
                    Divide <code>300 km</code> by <code>5 hr</code> for <code>60 km/h</code>,
                    multiply <code>2 m</code> by <code>4 m</code> for <code>8 m²</code>, and catch{" "}
                    <code>5 m + 3 kg</code> as <code>#UNIT!</code> before a mistake slips through.
                  </p>
                  <div className="sol-card__links">
                    <a href="/?seed=dimensional-flow">Types &amp; shapes →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-card" delay={70}>
                <div className="sol-card__media">
                  <SiteShot
                    id="formulas"
                    alt="A mortgage payment calculated forward with PMT beside an Equation node solving the same relation backwards for the largest loan a budget allows"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Solve for any variable</h3>
                  <p>
                    Enter a relation once in Equation without rearranging it. Supply every variable
                    except one and Solenoid solves for the missing value, forwards or backwards.
                  </p>
                  <div className="sol-card__links">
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
              <Reveal className="sol-card">
                <div className="sol-card__media">
                  <SiteShot
                    id="cubes"
                    alt="Neighborhoods joined to their apartments as a nested Cube and scored together in a Decision Matrix"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Tables, pivots, and nested Cubes</h3>
                  <p>
                    Filter, join, group, and pivot tables without tangled formulas. Store nested
                    data in Cubes, like neighborhoods holding their own apartment tables, so you can
                    roll up and drill in without flattening into lookup sheets.
                  </p>
                  <div className="sol-card__links">
                    <a href="/?seed=apartment-hunt">Apartment hunt →</a>
                    <a href="/?seed=table-verbs">Table verbs →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-card" delay={70}>
                <div className="sol-card__media">
                  <SiteShot
                    id="optimize"
                    alt="Territory plans filtered to the Pareto frontier and charted as drive hours versus wait time"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Optimization beyond Simplex LP</h3>
                  <p>
                    Go past Excel&apos;s Simplex LP with routing, scheduling, assignment, shortest
                    path, and Pareto trade-offs. Stress-test multi-criteria choices with Decision
                    Matrix deal-breakers and sensitivity flip points.
                  </p>
                  <div className="sol-card__links">
                    <a href="/?seed=optimize">Optimization examples →</a>
                    <a href="/?seed=decision-matrix">Decision Matrix →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-card">
                <div className="sol-card__media">
                  <SiteShot
                    id="obsidian"
                    alt="A folder of Obsidian daily notes read as a table, sorted, averaged over seven days, and charted"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Obsidian vaults and local files</h3>
                  <p>
                    Read folders of Obsidian notes and TaskNotes as typed tables, join them with
                    Excel workbooks, CSV, or Parquet files, and write computed properties or reports
                    back after reviewing a line-by-line change plan.
                  </p>
                  <div className="sol-card__links">
                    <a href="/obsidian">Obsidian integration →</a>
                    <a href="/?seed=vault-as-a-table">Vault as a table →</a>
                  </div>
                </div>
              </Reveal>

              <Reveal className="sol-card" delay={70}>
                <div className="sol-card__media">
                  <SiteShot
                    id="packs"
                    alt="Domain pack cards in Solenoid including moon phase, resistor color code, periodic table elements, and molar mass"
                    width={1120}
                    height={680}
                  />
                </div>
                <div className="sol-card__body">
                  <h3>Modular domain packs</h3>
                  <p>
                    Keep the core workspace uncluttered and switch on specialized nodes, units, and
                    functions only when a model needs them, from data science and signal processing
                    to circuits, fluids, and chemistry.
                  </p>
                  <div className="sol-card__links">
                    <a href="/packs">Browse packs →</a>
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
