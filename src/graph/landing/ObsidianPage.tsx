// [[D62]], [[B3]] sameNodeEverywhere, [[obsidian-plugin]]
import { useEffect, useMemo } from "react";
import { Reveal, useRevealAnim, NoteImportScene, VaultTableScene, TaskNotesScene, LocalFileScene, buildReportPipeline } from "./LandingScenes";
import { LiveGraph } from "./LandingGraph";
import { ReportOverlay } from "../components/ReportOverlay";
import { SiteHeader, SiteFooter, Feature, DownloadLink, PLUGIN_URL, HOME_HREF } from "./siteNav";
import { PropertiesDemo } from "./PropertiesDemo";
import { TablePopup } from "../components/TablePopup";
import { CubePopup } from "../components/CubePopup";
import { SceneThread } from "./SceneThread";
import { forceDemoVault } from "../demoVault";
import { forceDemoTaskNotes } from "../demoTaskNotes";
import { siteChrome } from "../siteChrome";
import "./LandingPage.css";
import "./ObsidianPage.css";
import { SITE_PAGES } from "./siteMeta";


function FlowScene() {
  return (
    <div className="obs-flow">
      <div className="obs-flow__node">
        <span className="obs-flow__name">Obsidian</span>
        <small>notes · tasks · Solenoid Properties</small>
      </div>
      <div className="obs-flow__link">
        <span className="obs-flow__arrows" aria-hidden="true">⇄</span>
        <small>properties · markdown</small>
      </div>
      <div className="obs-flow__node obs-flow__node--hub">
        <span className="obs-flow__name">Solenoid</span>
        <small>compute</small>
      </div>
      <div className="obs-flow__link">
        <span className="obs-flow__arrows" aria-hidden="true">⇄</span>
        <small>Excel / CSV in · CSV out</small>
      </div>
      <div className="obs-flow__node">
        <span className="obs-flow__name">Excel</span>
        <small>spreadsheets</small>
      </div>
    </div>
  );
}

function PlanScene() {
  return (
    <div className="obs-illus obs-illus--single">
      <table className="obs-table obs-table--wide">
        <caption>Plan</caption>
        <thead>
          <tr><th>path</th><th>key</th><th>action</th></tr>
        </thead>
        <tbody>
          <tr><td>Notes/Deep Work.md</td><td>rating</td><td><span className="obs-badge obs-badge--change">change</span></td></tr>
          <tr><td>Notes/Atlas.md</td><td>score</td><td><span className="obs-badge obs-badge--add">add</span></td></tr>
          <tr><td>Notes/Focus.md</td><td>rating</td><td><span className="obs-badge">unchanged</span></td></tr>
        </tbody>
      </table>
    </div>
  );
}

export default function ObsidianPage() {
  const anim = useRevealAnim();
  useEffect(() => {
    document.title = SITE_PAGES.obsidian.title;
  }, []);
  // Forced during render, so the pin is in place before the scene children mount and read it; cleared on unmount.
  // The popup here is a read-only shop window: Export and Dock have nothing to act on off the app.
  useMemo(() => {
    forceDemoVault(true);
    forceDemoTaskNotes(true);
    siteChrome.set({ export: false, dock: false });
  }, []);
  useEffect(() => () => {
    forceDemoVault(false);
    forceDemoTaskNotes(false);
    siteChrome.reset();
  }, []);

  return (
    <div className={`sol-landing${anim ? " sol-landing--anim" : ""}`}>
      <div className="sol-landing__inner">
        <SceneThread />
        <SiteHeader current="/obsidian" />

        <main>
          <section className="sol-landing__hero">
            <div className="sol-landing__hero-copy">
              <Reveal>
                <span className="obs-eyebrow">For Obsidian &amp; TaskNotes</span>
                <h1>Spreadsheet calculations over your Obsidian vault.</h1>
              </Reveal>
              <Reveal delay={110}>
                <p>
                  Read folders of Obsidian notes as tables, run Excel formulas and table joins over
                  their properties, pull tasks from{" "}
                  <a href="https://tasknotes.dev/" target="_blank" rel="noreferrer">
                    TaskNotes
                  </a>
                  , and write computed values or{" "}
                  <a href="https://github.com/obsidianmd/knap" target="_blank" rel="noreferrer">
                    Knap
                  </a>{" "}
                  reports back into your vault. With the Solenoid Properties plugin, your Obsidian
                  notes can also store lists, matrices, frames, and cubes in frontmatter and edit
                  them in Solenoid&apos;s table editor.
                </p>
              </Reveal>
              <Reveal delay={220}>
                <p className="obs-note">
                  New to Solenoid? It is a node-graph alternative to Excel where values flow
                  through cards on a canvas and Excel functions keep their standard names. This
                  page covers the Obsidian integration.
                </p>
              </Reveal>
              <Reveal delay={300}>
                <div className="sol-landing__actions">
                  <a className="sol-landing__cta sol-landing__cta--primary" href={PLUGIN_URL} target="_blank" rel="noreferrer">
                    Get the plugin
                  </a>
                  <DownloadLink />
                  <a className="sol-landing__cta" href={HOME_HREF}>
                    What is Solenoid?
                  </a>
                </div>
              </Reveal>
            </div>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Solenoid Properties plugin</h2>
              <p className="sol-landing__lede">
                Add Solenoid&apos;s structured data types to Obsidian properties. Each property
                displays as a chip that opens Solenoid&apos;s table editor while storing plain YAML
                in your note.
              </p>
            </Reveal>
            <Reveal delay={100}>
              <PropertiesDemo />
              <p className="sol-landing__demo-note">
                Interactive preview of the plugin&apos;s chips and editor using the demo vault.
                Open a chip, change a cell, and save to see the updated YAML.
              </p>
            </Reveal>
          </section>

          <Feature
            title="Solenoid look theme"
            flip
            scene={<img className="obs-shot" src="/obsidian-look.png" alt="An Obsidian vault in Solenoid's dark palette with the gold accent, showing a note's Solenoid properties" loading="lazy" />}
          >
            <p>
              Enable the plugin&apos;s theme option to apply Solenoid&apos;s palette and your
              chosen accent color across Obsidian.
            </p>
          </Feature>

          <section className="sol-landing__section">
            <Reveal>
              <div className="obs-cards obs-cards--four">
                <div className="obs-card">
                  <h3>Thirteen property types</h3>
                  <p>
                    Lists and matrices for numbers, text, dates, complex numbers, and booleans,
                    plus Frame, Cube, and Complex values.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Plain YAML storage</h3>
                  <p>
                    Lists save as YAML sequences, matrices as nested lists, and frames as lists of{" "}
                    <code>key: value</code> records. Your notes remain readable even without the
                    plugin.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Works in Bases</h3>
                  <p>
                    Obsidian Bases views render the same property chips and open the same table
                    editor.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Runs locally</h3>
                  <p>
                    No network access and no telemetry. Settings and column types are stored in the
                    plugin&apos;s local data file.
                  </p>
                </div>
              </div>
            </Reveal>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Solenoid desktop app</h2>
              <p className="sol-landing__lede">
                Read folders of notes as tables, calculate with Excel formulas and relational
                verbs, and write results back as properties, Markdown notes, or tasks.
              </p>
            </Reveal>
          </section>

          <section className="sol-landing__demo">
            <Reveal>
              <LiveGraph build={buildReportPipeline} />
              <p className="sol-landing__demo-note">
                This graph is live. Edit an input to recalculate downstream values, or open the
                report chip to inspect the generated note.
              </p>
            </Reveal>
          </section>

          <section className="sol-landing__section obs-flow-section">
            <Reveal>
              <h2>Between your vault and Excel</h2>
            </Reveal>
            <Reveal delay={100}>
              <FlowScene />
            </Reveal>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Reading your vault</h2>
            </Reveal>
          </section>

          <Feature title="Read a folder as a table" scene={<VaultTableScene />}>
            <p>Load an entire folder of Markdown notes as one table, with one row per note and a column for each frontmatter property.</p>
          </Feature>

          <Feature title="Import a single note" flip scene={<NoteImportScene />}>
            <p>
              Select a note from your vault to place it on the canvas with each frontmatter
              property exposed as an output. Properties defined with the Solenoid Properties plugin
              keep their types, so a Frame imports directly with its configured column types.
            </p>
          </Feature>

          <Feature title="TaskNotes API and .mdbase" scene={<TaskNotesScene />}>
            <p>
              Pull tasks, calendar events, and time tracking from the local TaskNotes HTTP API, and
              use <code>.mdbase</code> schemas to infer column types automatically.
            </p>
          </Feature>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Writing results back</h2>
            </Reveal>
            <Reveal delay={100}>
              <div className="obs-cards">
                <div className="obs-card">
                  <h3>Update note properties</h3>
                  <p>
                    Write computed columns back to frontmatter with matching types for dates,
                    lists, and links. Tables written back open as chips when the plugin is enabled.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Generate notes and reports</h3>
                  <p>
                    Export portable Markdown notes containing frontmatter, tables, diagrams, math,
                    and embedded chart images.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Create and update tasks</h3>
                  <p>
                    Sync rows to TaskNotes: rows that match an existing task update it, and new
                    rows create new tasks.
                  </p>
                </div>
              </div>
            </Reveal>
          </section>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Example workflows</h2>
            </Reveal>
            <Reveal delay={100}>
              <div className="obs-recipes">
                <div className="obs-card">
                  <h3>Rank what to do next</h3>
                  <p>
                    Score each task by priority, due date, and estimate, then write the score back
                    so an Obsidian Bases view can sort by it.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Track daily notes</h3>
                  <p>
                    Read a Daily folder where filenames become dates and mood, sleep, and weight
                    become columns. Chart trends and count streaks.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Roll up project folders</h3>
                  <p>
                    Sum budgets by status across a folder of project notes, count open tasks per
                    project, and write the totals into a summary note.
                  </p>
                </div>
                <div className="obs-card">
                  <h3>Join spreadsheets with notes</h3>
                  <p>
                    Join an Excel table or CSV of expenses against your project notes, then write a
                    per-project total back to each note.
                  </p>
                </div>
              </div>
            </Reveal>
          </section>

          <Feature title="Excel workbooks and CSV" flip scene={<LocalFileScene />}>
            <p>
              Read named tables directly from Excel workbooks (<code>.xlsx</code> and{" "}
              <code>.xlsm</code>) or CSV files with automatically typed columns, and export any
              table back to CSV for Excel. Solenoid keeps Excel&apos;s function names and
              calculation rules.
            </p>
          </Feature>

          <Feature title="Preview every change" scene={<PlanScene />}>
            <p>
              Every write node shows a change plan before modifying any file. Nothing is written
              until you review and run it.
            </p>
            <p>
              Solenoid patches only the targeted lines in your notes and refuses values that do not
              match a property&apos;s expected type.
            </p>
          </Feature>

          <section className="sol-landing__section">
            <Reveal>
              <h2>Getting started</h2>
            </Reveal>
            <Reveal delay={90}>
              <ol className="obs-steps">
                <li>
                  <span className="obs-step-n">1</span>
                  <div>
                    <strong>Install Solenoid Properties.</strong> In Obsidian, open
                    Settings ▸ Community plugins, search for Solenoid Properties, and enable it.
                  </div>
                </li>
                <li>
                  <span className="obs-step-n">2</span>
                  <div>
                    <strong>Download the desktop app.</strong> Direct vault reading and writing
                    requires local file access in the desktop build.
                  </div>
                </li>
                <li>
                  <span className="obs-step-n">3</span>
                  <div>
                    <strong>Select your vault folder.</strong> Open Settings ▸ Obsidian and choose
                    your vault folder. Every Obsidian node uses it by default.
                  </div>
                </li>
                <li>
                  <span className="obs-step-n">4</span>
                  <div>
                    <strong>Connect TaskNotes (optional).</strong> Enable the HTTP API in the
                    TaskNotes plugin settings, then set its address in Settings ▸ Obsidian
                    (<code>localhost:8080</code> by default) and paste your bearer token on the TaskNotes card.
                  </div>
                </li>
              </ol>
            </Reveal>
          </section>

          <section className="sol-landing__strip">
            <Reveal className="sol-landing__strip-in">
              <p>Free and open source. Connect your vault and run spreadsheet models over your notes.</p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href={PLUGIN_URL} target="_blank" rel="noreferrer">
                  Get the plugin
                </a>
                <DownloadLink />
                <a className="sol-landing__cta" href="/">Open Solenoid</a>
              </div>
            </Reveal>
          </section>
        </main>

        <SiteFooter />
      </div>
      {/* The live hero's Report chip opens its rendered note here (App mounts this for
          the main canvas; the standalone page mounts its own, as with TablePopup). */}
      <ReportOverlay />
      <TablePopup />
      <CubePopup />
    </div>
  );
}
