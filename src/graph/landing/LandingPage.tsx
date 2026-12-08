// [[B3]] sameNodeEverywhere, [[components#The design system]] (DESIGN.md § Voice)
import { useEffect } from "react";
import { LandingGraph } from "./LandingGraph";
import { SocketLegendRows } from "../components/SocketLegend";
import { TablePopup } from "../components/TablePopup";
import { HOME_HREF, SiteHeader, SiteFooter, Feature, DownloadLink, SiteThumb } from "./siteNav";
import { SceneThread } from "./SceneThread";
import {
  Reveal,
  useRevealAnim,
  CableBoardScene,
  UnitsScene,
  EquationScene,
  VerbsScene,
  DrawScene,
  ObsidianScene,
  PresenterScene,
  FnWall,
} from "./LandingScenes";
import { SITE_PAGES } from "./siteMeta";
import "./LandingPage.css";


export default function LandingPage() {
  const anim = useRevealAnim();
  useEffect(() => {
    document.title = SITE_PAGES.about.title;
  }, []);

  return (
    <div className={`sol-landing${anim ? " sol-landing--anim" : ""}`}>
      <div className="sol-landing__inner">
        <SceneThread />
        <SiteHeader current={HOME_HREF} />

        <main>
          <section className="sol-landing__hero">
            <div className="sol-landing__hero-copy">
              <Reveal>
                <h1>Spreadsheets as a node graph.</h1>
              </Reveal>
              <Reveal delay={110}>
                <p>
                  Build calculations as connected cards on a canvas. Every intermediate step is
                  visible and editable, from simple formulas to multi-table analysis.
                </p>
              </Reveal>
              <Reveal delay={220}>
                <div className="sol-landing__actions">
                  <a className="sol-landing__cta sol-landing__cta--primary" href="./">
                    Open Solenoid
                  </a>
                  <DownloadLink />
                </div>
              </Reveal>
            </div>
            <Reveal className="sol-landing__hero-legend" delay={260}>
              <div className="sol-landing__hero-legend-heading">Built for real models</div>
              <ul className="sol-landing__hero-points">
                <li><strong>Excel function parity.</strong> Every familiar function by its own name and syntax.</li>
                <li><strong>Units that travel.</strong> Physical and currency units flow through every step.</li>
                <li><strong>Relational tables.</strong> Filter, Join, GROUPBY, and PIVOTBY on the canvas.</li>
                <li><strong>Local-first.</strong> Plain files, Obsidian vaults, no accounts or lock-in.</li>
              </ul>
            </Reveal>
          </section>

          <section className="sol-landing__demo">
            <Reveal>
              <div className="sol-landing__demo-desktop">
                <LandingGraph />
                <p className="sol-landing__demo-note">
                  This graph is live. Edit the input table, or switch tabs above to try a join and a 3D surface.
                </p>
              </div>
              <div className="sol-landing__demo-mobile">
                <a href="./" className="sol-landing__demo-still">
                  <SiteThumb kind="examples" id="personal-finance" />
                  <span className="sol-landing__demo-still-cta">Open the live canvas →</span>
                </a>
              </div>
            </Reveal>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Typed sockets and cables</h2>
              <p className="sol-landing__lede">
                Every socket and cable is colored by data type and shaped by dimension. Types carry
                through the whole graph, so dates, numbers, and text can&apos;t get mixed up by mistake.
              </p>
            </Reveal>
            <Reveal delay={100}>
              <div className="sol-landing__sockets-grid">
                <CableBoardScene />
                <div className="sol-landing__hero-legend">
                  <div className="sol-landing__hero-legend-heading">Socket types</div>
                  <SocketLegendRows />
                </div>
              </div>
            </Reveal>
          </section>

          <Feature title="Units" scene={<UnitsScene />}>
            <p>
              Values carry physical and currency units through calculations. <code>SUM(5 km, 3)</code>{" "}
              equals <code>8 km</code>, and <code>2 m × 4 m</code> equals <code>8 m²</code>.
            </p>
          </Feature>

          <Feature title="Solve for any variable" flip scene={<EquationScene />}>
            <p>
              Enter an equation once in the Equation node without rearranging it. Supply every
              variable except one and Solenoid solves for the missing variable. Quadratics return
              both roots; other multi-solution equations return the root closest to zero.
            </p>
          </Feature>

          <Feature title="Relational table operations" scene={<VerbsScene />}>
            <p>
              Run Filter, Sort, Join, GROUPBY, PIVOTBY, Append, Distinct, and Unpivot directly on
              the canvas. Both the browser and desktop apps run the same Rust engine.
            </p>
          </Feature>

          <Feature title="Draw your data" flip scene={<DrawScene />}>
            <p>
              Plot points or sketch a response curve directly on a card to feed custom data into
              the rest of the graph.
            </p>
          </Feature>

          <Feature title="Frontmatter inputs" scene={<ObsidianScene />}>
            <p>
              Write a Markdown note with YAML frontmatter, or import one from disk, and use each
              property as a typed input in your calculation.
            </p>
          </Feature>

          <Feature title="Live documents and presentations" flip scene={<PresenterScene />}>
            <p>
              Write a Markdown report that embeds live numbers, tables, charts, and typeset
              equations from the graph. Everything updates automatically when your inputs change.
            </p>
            <p>
              You can also step through the canvas as a slideshow, moving the camera from one
              section of the graph to the next.
            </p>
          </Feature>

          <section className="sol-landing__section">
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
                Your data stays in CSV and Markdown, and results are written back as files. Any app
                or agent can read them offline, with no login, no API key, and no permission from
                us.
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
                Solenoid uses Excel&apos;s function names, syntax, and calculation rules.
              </p>
            </Reveal>
            <Reveal delay={100}>
              <FnWall />
            </Reveal>
          </section>

          <section className="sol-landing__strip">
            <Reveal className="sol-landing__strip-in">
              <p>
                Solenoid is free and open source. Use it in your browser, or download the desktop app for Windows and Linux.
              </p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="./">Open Solenoid</a>
                <DownloadLink />
              </div>
            </Reveal>
          </section>
        </main>

        <SiteFooter />
      </div>
      <TablePopup />
    </div>
  );
}
