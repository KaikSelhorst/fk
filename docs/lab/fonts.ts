// The Lab's study of "Fonts": /lab/fonts (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "fonts",
  title: "Fonts",
  question:
    "An app serves its own fonts with `@font-face`. How does its text not jump when the font arrives (the fallback " +
    "it showed first has other metrics), and how does the font arrive in time, without the app writing what fk can " +
    "read in its CSS?",
  status: "built",
  chosen: "from-css",
  criteria: [{ key: "shift", label: "No shift", hint: "the text does not move when the font arrives" }],
  notes: [
    "Measured on these docs' introduction (Edge, a slow 4G: 150 ms, 1.6 Mbps, no cache; 5 loads, the same each time): " +
      "`@font-face` with `font-display: swap` alone, what an app writes, a CLS of 0.0090, two shifts, both the fonts " +
      "swapping in. With `<link rel=\"preload\" as=\"font\">` for each font (these docs write them by hand in their " +
      "layout): 0.0000, the fonts there before the first paint. With a fallback face fitted to each font, and no " +
      "preload: 0.0001.",
    "The fitted fallback, as Next.js and Nuxt make it: a face of its own over a font every system has " +
      "(`local(\"Arial\")`, `local(\"Courier New\")`) with `size-adjust` (the font's width against it: Geist 102.6%, " +
      "Geist Mono 100%, measured in the browser on a paragraph) and `ascent-override` / `descent-override` / " +
      "`line-gap-override` from the font's own metrics, named right after the font in its `font-family` lists.",
    "The metrics, read without a package (tried): a woff2's table directory, its tables decompressed by Bun's " +
      "Brotli; head, hhea and OS/2 are never transformed. Geist: 1000 units per em, ascender 1005, descender −295. " +
      "OS/2's average width counts every glyph (Geist: 132% against Arial, against the 102.6% the browser measures): " +
      "the width must come from the letters a text uses (cmap and hmtx), as the tools Next.js and Nuxt rely on do.",
    "Built (the option chosen): found on the way, Bun writes a stylesheet's font into the CSS as base64 (a `loader` " +
      "option does not change it, tried), and fk puts a route's CSS in its page's head: an app with two fonts sent " +
      "60.9 kB with every page, uncached. The fonts are now taken out of the built CSS (fk build, after every " +
      "plugin: an onLoad of fk's would have kept Tailwind's from running, as Bun runs the first plugin that takes a " +
      "file) into files under /_fk/font/, named by their family and content, sent as immutable; each family's " +
      "fallback written, its regular face's preload in each page whose CSS uses it. The width needed the font's " +
      "kerning (GPOS pair adjustment over English's frequent letter pairs): without it Geist measured 104.9%, the " +
      "fallback's text wrapped elsewhere and the shift stayed (0.0060); with it 102.8% (Edge: 102.6%), 0.0001. " +
      "Measured on that app (Edge, a slow 4G): the page 60.9 → 0.8 kB on the wire, its first paint 560 → 296 ms, " +
      "its shift 0.0002 → 0. An app without fonts: its server byte-identical (67,782 B, test/routes-app). In fk dev " +
      "Bun's dev server keeps fonts in the CSS (they arrive with it: nothing to fit).",
    "Reviewed after it (compatibility first): the fallback named Arial only, which Linux does not have (Liberation " +
      "Sans, Arimo) nor Android (Roboto): there the face did not load and the text was the next font's, unfitted. " +
      "Each fallback now names its system font's metric twins (Arial, Helvetica, Liberation Sans, Arimo; Courier New, " +
      "Courier, Liberation Mono, Cousine; Times New Roman, Times, Liberation Serif, Tinos: the same widths, their " +
      "tables read from Windows' own files), a serif font (its PANOSE) is fitted over Times New Roman, and a sans " +
      "gets a second fallback over Roboto (its widths read from Google Fonts' Roboto 3; an older Android's Roboto 2 " +
      "is close, not the same). A family declared in one stylesheet is fitted in every built one's lists (a CSS " +
      "module's), a family split by unicode-range from its face with Latin letters, `font: 700 2rem \"My Sans\"` " +
      "read whole, and fk build prints each font with its fallbacks' sizes. Left as it is: fk dev, whose CSS Bun's " +
      "dev server writes and hot-updates by its own link (rewriting it would risk the CSS's hot updates), keeps " +
      "fonts in the CSS; a font named in a style attribute gets no fallback.",
    "Tried the way most apps install a font, a package (`bun add @fontsource-variable/inter`, `import` in the " +
      "layout): it works as written (Bun writes the package's fonts into the CSS, fk takes them out), but its seven " +
      "faces, one per script (unicode-range), were all preloaded. A Chinese font's hundred slices would have been. " +
      "A face is now preloaded only with no unicode-range or one holding Latin letters (read as the browser does: " +
      "ranges, points, `U+4??` wildcards), and the fallback is fitted from that face first: Inter, 1 preload.",
    "Other scripts, measured (Fontsource's Noto Sans SC, Noto Sans KR and Noto Naskh Arabic, a page of text in " +
      "each; Edge, a slow 4G, no cache, 3 loads each): CLS 0 in all three, with a line height set and with " +
      "`normal`, and 0 again with fk's fallbacks taken out. Why: the font's Latin slice is preloaded and is there " +
      "before the first paint, so it is the line's first font from the start (the line's height is its metrics); " +
      "the CJK slices that come later swap ideographs of the same width (1 em). A fallback per script (over YaHei, " +
      "PingFang, Malgun Gothic) has nothing to fix there: not built. What these fonts did cost: 236 @font-face " +
      "rules (181 kB, 61 kB gzip: their unicode-range lists), written into every page's head with its route's CSS " +
      "(the HTML 58.5 kB gzip, its first paint at 1.2 s). Fixed with the rule an app without routes/ already had: " +
      "a route file's CSS past 4 kB gzip is linked to its file (kept by the browser) instead of written in the page. " +
      "The HTML 0.76 kB; the next page's first paint 504 → 216 ms, the first visit's 1,024 → 1,100 ms (the " +
      "stylesheet's round trip). Found on the way: the fallback faces went to the first stylesheet that declared " +
      "their family, which could be fk build's entry sheet (every rule, on no page): now in each one that does.",
    "Then: the 61 kB of @font-face rules, linked in the head, held the first paint back (a stylesheet there " +
      "blocks it). Measured on a page of Chinese text with Fontsource's Noto Sans SC (103 faces), its HTML served " +
      "five ways (Edge, a slow 4G, no cache, 7 loads each, alternated): as today (every face in a stylesheet in " +
      "the head) the first paint 1,344 ms, the text in its font at 2,710 ms, CLS 0; the faces the page's 90 " +
      "characters use in the head (11, 5.1 kB gzip) and the others in a stylesheet at the body's end: 364 ms, " +
      "2,436 ms, CLS 0; the same with those faces preloaded: 368 ms, 2,375 ms (the preload adds nothing); every " +
      "face at the body's end: 296 ms, 2,704 ms, CLS 0.0136 (the Latin face late: the line's height changes); the " +
      "Latin face and the fallbacks in the head, the other scripts' faces at the body's end, known at the build " +
      "with no text read: 300 ms, 2,714 ms, CLS 0, the HTML 1.6 kB. Choosing faces by the page's text costs 13 µs " +
      "a page (31 µs for 14 kB, ranges sorted once), but the head is written before the page renders (and sent " +
      "first when it streams): it would wait for the whole page, for ideographs in their font 280 ms sooner. " +
      "Built the last (chosen): fk build splits a route's CSS, its faces for other scripts a stylesheet of their own " +
      "linked at the body's end, the rest as before (written, or past 4 kB linked in the head); a route file's own " +
      "CSS file keeps every face, for a navigation to its page. Measured with fk's real build against the one " +
      "before: first paint 820 → 300 ms, the text's fonts at 2,066 ms (2,070), CLS 0. An app without such fonts: " +
      "its server byte-identical.",
    "A preload costs the network when a page does not use the font; the fallback costs nothing but its CSS. A font " +
      "on another host (Google Fonts' URL) is not fetched by fk (no hidden network): the app's own files only.",
  ],
  frameworks: [
    {
      name: "Next.js (next/font)",
      code: `import localFont from "next/font/local";
const geist = localFont({ src: "./Geist.woff2" });
export default function Layout({ children }) {
  return <html className={geist.className}>{children}</html>;
}`,
      complaints: [
        "A function to import and a class to put on the page, instead of the CSS everyone knows",
        "Google fonts downloaded at the build, which fails offline",
      ],
    },
    {
      name: "Nuxt (@nuxt/fonts, a module)",
      code: `// nuxt.config.ts: modules: ["@nuxt/fonts"]
// CSS as written: font-family: Geist; the module finds and serves it`,
      complaints: ["A module, and providers (Google, Bunny…) fetched behind the CSS"],
    },
    {
      name: "SvelteKit, SolidStart, Astro",
      code: `/* by hand: @font-face, a <link rel="preload">, a fallback written with its numbers */`,
      complaints: ["The fallback's numbers computed by hand, or a package (fontaine, capsize)"],
    },
  ],
  options: [
    {
      id: "from-css",
      name: "From the app's own @font-face",
      summary:
        "Nothing new to write: fk reads the `@font-face` rules of the CSS the app imports, and for each font file of " +
        "the app's (woff2, woff, ttf, otf) writes its fitted fallback face and names it after the font in that CSS's " +
        "`font-family` lists; a page's CSS that uses it gets its preload.",
      code: `/* app.css, as written */
@font-face { font-family: Geist; src: url("./fonts/geist.woff2") format("woff2"); font-display: swap; }
body { font-family: Geist, system-ui, sans-serif; }
/* fk build: + @font-face { font-family: "Geist fallback"; src: local("Arial"); size-adjust: 102.6%; … }
   body { font-family: Geist, "Geist fallback", system-ui, sans-serif; } and the page's preload */`,
      pros: [
        "The platform's CSS as written (rule 2), and the obvious code is the one that does not shift (rule 3)",
        "Measured: CLS 0.0090 → 0.0001 with the fallback, 0 with the preload",
      ],
      cons: ["fk rewrites `font-family` lists: what it adds must be said (a comment, the docs)"],
      cost: "0 B of JavaScript; a few lines of CSS per font; the build reads each font once",
      scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 5, shift: 5 },
      recommended: true,
    },
    {
      id: "font-function",
      name: "A font() to import",
      summary: "`const geist = font(\"./fonts/geist.woff2\")` gives a class (and a CSS variable) to put on the page.",
      code: `import { font } from "fk/font";
const geist = font("./fonts/geist.woff2");
export default (p) => <body class={geist.class}>{p.children}</body>;`,
      pros: ["Explicit: the import says it", "Close to Next.js's"],
      cons: ["A second way to declare a font beside the CSS's `@font-face` (rule 1)", "A class to carry by hand"],
      cost: "the same CSS; a few bytes of JavaScript for the class",
      scores: { dx: 3, performance: 5, size: 4, effort: 3, familiar: 4, shift: 5 },
    },
    {
      id: "preload-only",
      name: "The preload only",
      summary: "fk adds `<link rel=\"preload\" as=\"font\">` for the fonts a page's CSS uses; no fallback.",
      code: `/* app.css as written; fk adds the page's <link rel="preload" as="font"> */`,
      pros: ["Small to build", "Measured: CLS 0 on these docs"],
      cons: ["On a slower network the font still comes after the first paint, and the text jumps"],
      cost: "the network for the font, earlier",
      scores: { dx: 5, performance: 4, size: 5, effort: 4, familiar: 5, shift: 3 },
    },
  ],
};
