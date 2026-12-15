// [[B3]] sameNodeEverywhere, [[B15]] leanCore, [[components#The design system]] (DESIGN.md § Voice)
import { useEffect, type CSSProperties } from "react";
import { SiteHeader, SiteFooter } from "./siteNav";
import { Reveal, useRevealAnim } from "./LandingScenes";
import "./LandingPage.css";
import "./SitePages.css";
import { BUILTIN_PACKS, PACK_GROUP_ORDER } from "../packs";
import { SITE_PAGES } from "./siteMeta";
import { contrastInk, resolveColor, type PaletteSlot } from "../palette";

const PACK_GROUPS = PACK_GROUP_ORDER.map((head) => ({ head, packs: BUILTIN_PACKS.filter((p) => p.group === head) }));

/** Each pack's card: one thing it does that a reader recognizes, on a block of color. A canvas shot of a few cards
 *  that small says nothing; a name like Periodic Table says what the pack is for. Each caption is in its description. */
const POSTERS: Record<string, { caption: string; slot: PaletteSlot }> = {
  geometry: { caption: "Triangle Solver", slot: "blue" },
  timesavers: { caption: "QR Codes", slot: "gold" },
  sets: { caption: "Count Distinct", slot: "violet" },
  health: { caption: "Heart-Rate Zones", slot: "vermilion" },
  scientific: { caption: "Polynomial Roots", slot: "purple" },
  signals: { caption: "FFT Spectrum", slot: "teal" },
  datascience: { caption: "K-Means Clustering", slot: "sky" },
  probability: { caption: "A/B Tests", slot: "pink" },
  electricity: { caption: "Resistor Color Codes", slot: "amber" },
  electromagnetism: { caption: "Lorentz Force", slot: "blue" },
  fluids: { caption: "Pipe Friction", slot: "sky" },
  thermo: { caption: "Heat Index", slot: "vermilion" },
  earthsky: { caption: "Sunrise & Moon Phase", slot: "purple" },
  chemistry: { caption: "Periodic Table", slot: "green" },
};

function PackPoster({ id, name }: { id: string; name: string }) {
  const poster = POSTERS[id];
  const fill = resolveColor(poster?.slot ?? "gray");
  return (
    <div className="sol-packs__poster" style={{ "--poster": fill, color: contrastInk(fill) } as CSSProperties}>
      <span>{poster?.caption ?? name}</span>
    </div>
  );
}

export default function PacksPage() {
  const anim = useRevealAnim();
  useEffect(() => {
    document.title = SITE_PAGES.packs.title;
  }, []);

  return (
    <div className={`sol-landing${anim ? " sol-landing--anim" : ""}`}>
      <div className="sol-landing__inner">
        <SiteHeader current="/packs" />

        <main>
          <section className="sol-landing__hero sol-landing__hero--solo">
            <div className="sol-landing__hero-copy">
              <h1>Packs</h1>
              <p>
                Packs add specialized nodes, formula functions, and units for specific domains.
                Geometry, Common Excel Timesavers, and Sets &amp; Comparisons are enabled by
                default; enable any others under Settings ▸ Node Packs.
              </p>
            </div>
          </section>

          {PACK_GROUPS.map((group, i) => (
            <section key={group.head} className="sol-landing__section sol-packs">
              <Reveal>
                <h2>{group.head}</h2>
              </Reveal>
              <Reveal delay={i === 0 ? 90 : 0}>
                <div className="sol-packs__grid">
                  {group.packs.map((pack) => (
                    <div key={pack.id} className="sol-packs__card">
                      <PackPoster id={pack.id} name={pack.name} />
                      <div className="sol-packs__card-head">
                        <h3>{pack.name}</h3>
                        {pack.defaultActive && <span className="sol-packs__badge">On by default</span>}
                      </div>
                      <p>{pack.description}</p>
                    </div>
                  ))}
                </div>
              </Reveal>
            </section>
          ))}

          <section className="sol-landing__strip">
            <Reveal className="sol-landing__strip-in">
              <p>Enable only the packs you need under Settings ▸ Node Packs.</p>
              <div className="sol-landing__actions">
                <a className="sol-landing__cta sol-landing__cta--primary" href="/">Open Solenoid</a>
                <a className="sol-landing__cta" href="/examples">Examples</a>
              </div>
            </Reveal>
          </section>
        </main>

        <SiteFooter />
      </div>
    </div>
  );
}
