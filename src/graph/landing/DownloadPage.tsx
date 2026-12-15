// [[B3]] sameNodeEverywhere, [[B2]] webTryDesktopFull, [[components#The design system]] (DESIGN.md § Voice)
import { useEffect } from "react";
import { GITHUB_URL, SiteHeader, SiteFooter, DownloadLink, HOME_HREF } from "./siteNav";
import { Reveal, useRevealAnim } from "./LandingScenes";
import "./LandingPage.css";
import "./SitePages.css";
import { SITE_PAGES } from "./siteMeta";
import pkg from "../../../package.json";


export default function DownloadPage() {
  const anim = useRevealAnim();
  useEffect(() => {
    document.title = SITE_PAGES.download.title;
  }, []);

  return (
    <div className={`sol-landing${anim ? " sol-landing--anim" : ""}`}>
      <div className="sol-landing__inner">
        <SiteHeader current="/download" />

        <main>
          <section className="sol-landing__hero sol-landing__hero--solo">
            <div className="sol-landing__hero-copy">
              <h1>Get Solenoid</h1>
              <p>Solenoid is free and open source. Use it in your browser, or install the desktop app on Windows and Linux.</p>
            </div>
          </section>

          <section className="sol-landing__section sol-get">
            <div className="sol-get__grid">
              <Reveal className="sol-get__card">
                <h2>In your browser</h2>
                <p>Run Solenoid directly in your browser on desktop or mobile, with nothing to install.</p>
                <div className="sol-landing__actions">
                  <a className="sol-landing__cta sol-landing__cta--primary" href="/">Open Solenoid</a>
                </div>
              </Reveal>

              <Reveal className="sol-get__card" delay={90}>
                <h2>On your desktop</h2>
                <p>
                  The desktop app runs the same Rust engine as the web build, so every calculation
                  gives the same result in both. It adds direct access to local files and Obsidian
                  vaults.
                </p>
                <div className="sol-landing__actions">
                  <DownloadLink primary label={`Windows (v${pkg.version})`} />
                  <DownloadLink label={`Linux (v${pkg.version})`} />
                </div>
              </Reveal>
            </div>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>What the desktop app adds</h2>
            </Reveal>
            <Reveal delay={90}>
              <ul className="sol-get__list">
                <li>
                  <strong>Obsidian vaults.</strong> Point Solenoid at a local vault folder to read
                  notes and write properties, reports, and tasks directly.
                </li>
                <li>
                  <strong>Local files.</strong> Read Excel workbooks (<code>.xlsx</code>,{" "}
                  <code>.xlsm</code>), CSV, and Parquet files from disk, and export tables back to
                  CSV or JSON.
                </li>
                <li>
                  <strong>Plain document folders.</strong> Save each model as a plain JSON file in a
                  folder you choose, readable offline by any editor or tool.
                </li>
                <li>
                  <strong>HTML Page windows.</strong> Open custom HTML Pages in isolated desktop
                  windows where page scripts can subscribe to live graph updates safely.
                </li>
              </ul>
            </Reveal>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Build from source</h2>
            </Reveal>
            <Reveal delay={90}>
              <p className="sol-landing__lede">
                The web build requires only Node 20 or newer. The desktop build also requires the
                Rust toolchain and Tauri&apos;s platform prerequisites on Windows or Linux.
              </p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta" href={GITHUB_URL} target="_blank" rel="noreferrer">
                  Source on GitHub
                </a>
              </div>
            </Reveal>
          </section>

          <section className="sol-landing__strip">
            <Reveal className="sol-landing__strip-in">
              <p>MIT licensed, with no accounts, no cloud lock-in, and no telemetry.</p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="/">Open Solenoid</a>
                <a className="sol-landing__cta" href={HOME_HREF}>What is Solenoid?</a>
              </div>
            </Reveal>
          </section>
        </main>

        <SiteFooter />
      </div>
    </div>
  );
}
