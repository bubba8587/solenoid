// [[B18]] safeToShare, [[reports-and-notes#What is sanitized, and where]]
import { describe, it, expect } from "vitest";
import { attributeWithoutFetches, withoutFetches } from "../../src/graph/cssFetch";

const safe = (css: string) => withoutFetches(css) === css;

describe("CSS that can reach the network is taken out, however it is spelled", () => {
  it.each([
    "background:url(https://x.test/a)", "background:url('https://x.test/a')", "background:URL( //x.test/a )", "background:url(a.png)",
    "background:\\75 rl(https://x.test/a)", "background:u\\72l(https://x.test/a)", "background:u\\rl(https://x.test/a)", "background:\\000075rl(//x.test/a)",
    "background:image-set('https://x.test/a' 1x)", "background:image\\-set('https://x.test/a' 1x)", "background:-webkit-image-set('https://x.test/a' 1x)",
    "background:cross-fade(url(https://x.test/a), red)", "background:src('https://x.test/a')", "background:image('https://x.test/a')",
    "background:some-new-function('https://x.test/a')", "background:-webkit-url('https://x.test/a')",
    "@import 'https://x.test/a';", "@\\69mport 'https://x.test/a';", "@IMPORT url(https://x.test/a) screen;", "@import/**/'https://x.test/a'",
    "@font-face { font-family: a; src: u\\72l(https://x.test/a) }",
    "[style*=\"4711\"] { background: \\75rl(https://x.test/leak-4711) }",
    "background:url(data:image/png;base64,AA), url(https://x.test/a)", "background:var(--a, url(https://x.test/a))",
    "/* a */ background:url(https://x.test/a)", "content:'\\'; background:url(data:'; background:url(https://x.test/a)",
    "content:'open\n background:url(https://x.test/a)", "<!--url(https://x.test/a)", "--a:--\u00d7url(https://x.test/a)", "@a\u00d7url(https://x.test/a)",
  ])("%s", (css) => {
    const out = withoutFetches(css);
    expect(out).not.toBe(css);
    // What is left can't be read as a fetch on a second look, and names no address outside a string.
    expect(withoutFetches(out)).toBe(out);
    if (!css.includes("content:'\\'")) expect(out).not.toMatch(/x\.test/);
  });

  it.each([
    "color: red", "background: url(data:image/png;base64,AA==)", "src: url( \"data:font/woff2;base64,AA\" ) format(\"woff2\")", "fill: url(#shade)",
    "width: calc(100% - var(--gap, 4px))", "background: linear-gradient(to right, rgb(0 0 0 / 50%), hsl(0 0% 0%))", "content: 'url(https://x.test/a)'",
    "@media(min-width: 600px) { .a:not(.b):nth-child(2n + 1) { transform: translate(-50%, 0) rotate(3deg) } }",
    "@supports not (display: grid) { a { grid-template-columns: repeat(auto-fit, minmax(0, 1fr)) } }", "/* url(https://x.test/a) */ a { }",
    "width: --double(2px)", "background: url(data:x\\) url(https://x.test/a)", ".sm\\:p { padding: 0 }", "", "a { filter: drop-shadow(0 1px 2px #000) }",
  ])("leaves %s as written", (css) => expect(safe(css)).toBe(true));

  it("keeps the rest of a rule", () => {
    expect(withoutFetches(".a { color: red; background: \\75 rl(https://x.test/a) no-repeat; margin: 0 }")).toBe(".a { color: red; background: none no-repeat; margin: 0 }");
    expect(withoutFetches("@import 'https://x.test/a'; p { margin: 0 }").trim()).toBe("p { margin: 0 }");
  });

  it("stays quick on a long stylesheet and an unclosed one", () => {
    const at = performance.now();
    withoutFetches("a{background:url(".repeat(20_000));
    withoutFetches("'".repeat(100_001) + "foo(".repeat(20_000));
    withoutFetches("x(".repeat(50_000) + "url(https://x.test)");
    expect(performance.now() - at).toBeLessThan(2000);
  });
});

describe("an attribute read as CSS", () => {
  it("is judged as CSS unless it is known to be words or an address", () => {
    for (const name of ["style", "fill", "stroke", "mask", "clip-path", "filter", "marker-start", "cursor", "something-new"]) {
      expect(attributeWithoutFetches(name, "url(https://x.test/a#b)"), name).toBe("none");
      expect(attributeWithoutFetches(name, "url(#b)"), name).toBe("url(#b)");
    }
    expect(attributeWithoutFetches("title", "f(x) and url(y)")).toBe("f(x) and url(y)");
    expect(attributeWithoutFetches("d", "M0 0 L4 4")).toBe("M0 0 L4 4");
  });
});
