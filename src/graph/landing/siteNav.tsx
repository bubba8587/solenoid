// [[B3]] sameNodeEverywhere (the marketing chrome)
// Routes are plain pathnames and navigation is ordinary anchors (a full reload), which Vercel rewrites back to index.html.
import { useSyncExternalStore, type ReactNode } from "react";
import { appThemeStore } from "../appTheme";
// The site's wordmark is the one with the larger mark (the letters about 58% of its height); the app's bars keep the
// equal-height one, where room is tight.
import wordmark from "../../../assets/solenoid-wordmark-mono.svg";
import pkg from "../../../package.json";
import { Reveal } from "./LandingScenes";
import { SITE_PAGES } from "./siteMeta";
import { ThemedImg } from "./ThemedImg";

export const GITHUB_URL = "https://github.com/bubba8587/solenoid";

export const BLUESKY_URL = "https://bsky.app/profile/solenoid-ngc.bsky.social";

const RELEASES_URL = `${GITHUB_URL}/releases/latest`;

export function downloadLabel(userAgent: string): string {
  if (/Android/i.test(userAgent)) return "Download";
  if (/Windows/i.test(userAgent)) return "Download for Windows";
  if (/Linux/i.test(userAgent)) return "Download for Linux";
  return "Download";
}

export function DownloadLink({ primary, label }: { primary?: boolean; label?: string }) {
  return (
    <a className={`sol-landing__cta sol-landing__cta--download${primary ? " sol-landing__cta--primary" : ""}`} href={RELEASES_URL} target="_blank" rel="noreferrer">
      {label ?? downloadLabel(navigator.userAgent)}
    </a>
  );
}

export const PLUGIN_URL = "https://community.obsidian.md/plugins/solenoid-properties";

// The site's home page is /about, since the root is the app itself.
export const HOME_HREF = SITE_PAGES.about.path;

// The wordmark covers Home, so it stays out of this list.
const SITE_NAV: { href: string; label: string }[] = [
  { href: "/obsidian", label: "Obsidian" },
  { href: "/examples", label: "Examples" },
  { href: "/packs", label: "Packs" },
  { href: "/download", label: "Download" },
];

/** A gallery tile's picture in the site's theme, drawn from the live app by `scripts/site-shots.mjs --thumbs`. */
export function SiteThumb({ kind, id }: { kind: "examples" | "packs"; id: string }) {
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  return (
    <ThemedImg className="sol-thumb" src={`/thumbs/${kind}/${id}-${mode}.webp`} width={640} height={360} alt="" loading="lazy" decoding="async" />
  );
}

/** A marketing showcase capture in the site's theme, rendered from the live app into `public/site/`. */
export function SiteShot({
  id,
  alt,
  width = 1440,
  height = 900,
  eager = false,
  className = "",
}: {
  id: string;
  alt: string;
  width?: number;
  height?: number;
  eager?: boolean;
  className?: string;
}) {
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  return (
    <ThemedImg
      className={`sol-shot${className ? ` ${className}` : ""}`}
      src={`/site/${id}-${mode}.webp`}
      width={width}
      height={height}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

function ThemeToggle() {
  const mode = useSyncExternalStore(appThemeStore.subscribe, appThemeStore.getMode);
  const dark = mode === "dark";
  return (
    <button
      type="button"
      className="sol-landing__theme"
      onClick={() => appThemeStore.toggleMode()}
      title={dark ? "Switch to light theme" : "Switch to dark theme"}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <circle cx="8" cy="8" r="3.25" />
          <path d="M8 1.2v1.8 M8 13v1.8 M1.2 8h1.8 M13 8h1.8 M3.2 3.2l1.3 1.3 M11.5 11.5l1.3 1.3 M12.8 3.2l-1.3 1.3 M4.5 11.5l-1.3 1.3" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13.4 9.6A5.8 5.8 0 0 1 6.4 2.6a5.8 5.8 0 1 0 7 7Z" />
        </svg>
      )}
    </button>
  );
}

function GitHubLink() {
  return (
    <a className="sol-landing__icon" href={GITHUB_URL} target="_blank" rel="noreferrer" title="Solenoid on GitHub" aria-label="Solenoid on GitHub">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.78 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
      </svg>
    </a>
  );
}

export function SiteHeader({ current }: { current?: string }) {
  return (
    <header className="sol-landing__top">
      <a className="sol-landing__brand" href={HOME_HREF} aria-label="Solenoid">
        <span
          className="sol-landing__wordmark"
          role="img"
          aria-label="Solenoid"
          style={{ WebkitMaskImage: `url("${wordmark}")`, maskImage: `url("${wordmark}")` }}
        />
      </a>
      <nav className="sol-landing__nav" aria-label="Site">
        {SITE_NAV.map((r) => (
          <a
            key={r.href}
            href={r.href}
            className={current === r.href ? "is-current" : undefined}
            aria-current={current === r.href ? "page" : undefined}
          >
            {r.label}
          </a>
        ))}
      </nav>
      <div className="sol-landing__header-actions">
        <span className="sol-landing__nav-sep" aria-hidden="true" />
        <div className="sol-landing__utils">
          <GitHubLink />
          <ThemeToggle />
        </div>
        <a href="/" className="sol-landing__nav-app">Open App</a>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="sol-landing__footer">
      <span>Solenoid {pkg.version}</span>
      <span aria-hidden="true">·</span>
      <span>MIT license</span>
      <span aria-hidden="true">·</span>
      <a href={HOME_HREF}>What is Solenoid?</a>
      <span aria-hidden="true">·</span>
      <a href="/obsidian">Obsidian</a>
      <span aria-hidden="true">·</span>
      <a href="/examples">Examples</a>
      <span aria-hidden="true">·</span>
      <a href="/packs">Packs</a>
      <span aria-hidden="true">·</span>
      <a href="/download">Download</a>
      <span aria-hidden="true">·</span>
      <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
      <span aria-hidden="true">·</span>
      <a href={BLUESKY_URL} target="_blank" rel="noreferrer">Bluesky</a>
    </footer>
  );
}

export function Feature({
  title,
  flip,
  scene,
  children,
}: {
  title: string;
  flip?: boolean;
  scene: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={`sol-landing__deep${flip ? " sol-landing__deep--flip" : ""}`}>
      <Reveal className="sol-landing__deep-copy">
        <h2>{title}</h2>
        {children}
      </Reveal>
      <div className="sol-landing__deep-scene">
        {scene}
      </div>
    </section>
  );
}
