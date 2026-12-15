// [[B3]] sameNodeEverywhere
export const SITE_ORIGIN = "https://solenoid-ngc.com";

interface SitePageMeta {
  path: string;
  title: string;
  description: string;
  /** The link-preview card in `public/`, drawn by scripts/site-shots.mjs at 2400 × 1260. */
  image: string;
  imageAlt: string;
}

export type SitePage = "about" | "obsidian" | "download" | "examples" | "packs";

export const SITE_PAGES: Record<SitePage, SitePageMeta> = {
  about: {
    path: "/about",
    title: "Solenoid · Live dashboards, reports, and HTML pages from your files",
    description:
      "Open an Excel workbook, CSV, or Obsidian folder on a canvas where every step is a card you can see, and build boards, reports, and pages from the same graph.",
    image: "/og-hero.png",
    imageAlt: "A Solenoid graph in dark and light themes: inputs wired into formulas, a payback chart and a break-even date",
  },
  obsidian: {
    path: "/obsidian",
    title: "Solenoid · Spreadsheet calculations over your Obsidian vault",
    description:
      "The Solenoid Properties plugin adds lists, matrices, frames, and cubes to Obsidian properties, and the Solenoid app computes over your vault and writes results back.",
    image: "/og-obsidian.png",
    imageAlt: "A folder of Obsidian daily notes read as a table, averaged over seven days and charted in Solenoid",
  },
  download: {
    path: "/download",
    title: "Solenoid · Download",
    description: "Free and open source. Use Solenoid in your browser, or install the desktop app on Windows and Linux.",
    image: "/og-download.png",
    imageAlt: "Solenoid on a desktop and on a phone",
  },
  examples: {
    path: "/examples",
    title: "Solenoid · Examples",
    description: "Explore interactive example graphs that ship inside Solenoid.",
    image: "/og-examples.png",
    imageAlt: "Four example graphs in Solenoid: a sales leaderboard, unit conversions, typed lists and a rendered report",
  },
  packs: {
    path: "/packs",
    title: "Solenoid · Packs",
    description: "Optional packs add domain-specific nodes, formula functions, and units for geometry, health, circuits, fluids, chemistry, and data science.",
    image: "/og-packs.png",
    imageAlt: "Pack cards in Solenoid: moon phase, a resistor color code, gold from the periodic table and the molar mass of glucose",
  },
};

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The page's plain-text snapshot (`prerender/<page>.html`) inside #root, for crawlers that don't run JavaScript;
 *  React replaces it on mount. */
export function withPrerender(html: string, snapshot: string): string {
  const root = '<div id="root"></div>';
  if (!html.includes(root)) throw new Error("index.html has no empty #root");
  // The text is for crawlers and link previews, which read the HTML without running it. A browser that runs the app
  // marks the page before the text is parsed, so the text never paints, and React draws the page into #root.
  const mark = '<script>document.documentElement.classList.add("sol-js")</script>';
  const style = "<style>.sol-js #root > .sol-prerender { display: none; } #root > .sol-prerender a { color: var(--accent, #f5b914); }</style>";
  return html.replace(root, `<div id="root">${mark}${style}<main class="sol-prerender" style="max-width:720px;margin:0 auto;padding:32px 20px;line-height:1.5">\n${snapshot.trim()}\n</main></div>`);
}

export function pageHtml(indexHtml: string, page: SitePageMeta): string {
  const desc = escapeAttr(page.description);
  const title = escapeAttr(page.title);
  const swaps: [RegExp, string][] = [
    [/(<title>)[^<]*(<\/title>)/, title],
    [/(<meta name="description" content=")[^"]*(")/, desc],
    [/(<meta property="og:title" content=")[^"]*(")/, title],
    [/(<meta property="og:description" content=")[^"]*(")/, desc],
    [/(<meta property="og:url" content=")[^"]*(")/, `${SITE_ORIGIN}${page.path}`],
    [/(<link rel="canonical" href=")[^"]*(")/, `${SITE_ORIGIN}${page.path}`],
    [/(<meta property="og:image" content=")[^"]*(")/, `${SITE_ORIGIN}${page.image}`],
    [/(<meta name="twitter:image" content=")[^"]*(")/, `${SITE_ORIGIN}${page.image}`],
    [/(<meta property="og:image:alt" content=")[^"]*(")/, escapeAttr(page.imageAlt)],
  ];
  let out = indexHtml;
  for (const [re, value] of swaps) {
    if (!re.test(out)) throw new Error(`index.html has no tag matching ${re}`);
    out = out.replace(re, (_m, open: string, close: string) => open + value + close);
  }
  return out;
}

/** Every crawlable URL: the app at `/`, then each site page. */
export function sitemapXml(): string {
  const urls = [`${SITE_ORIGIN}/`, ...Object.values(SITE_PAGES).map((p) => `${SITE_ORIGIN}${p.path}`)];
  const body = urls.map((u) => `  <url><loc>${u.replace(/&/g, "&amp;")}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function robotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}

/** Whether a pathname is one of the site's pages (a trailing slash allowed). */
export function isSitePath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  return Object.values(SITE_PAGES).some((p) => p.path === path);
}
