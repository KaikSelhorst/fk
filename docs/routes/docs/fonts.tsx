// /docs/fonts: the Fonts guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Web fonts in fk with CSS's own @font-face: fk build makes each a file, fits a fallback so text does not jump, and preloads it.";

export default () => <GuidePage slug="fonts" description={description} Page={Fonts} />;

const Fonts = () => (
  <>
    <h1>Fonts</h1>
    <p class="lead">
      A font is CSS's own <code>@font-face</code>, in a stylesheet the app imports. There is nothing to import from fk: write it as usual, and{" "}
      <code>fk build</code> makes the font a file of its own, fits a fallback to it so the text does not jump when it arrives, and preloads
      it.
    </p>

    <h2>A font file in the app</h2>
    <p>Put the font beside the stylesheet that names it, and import the stylesheet from the root layout.</p>
    <Code title="routes/app.css">{`
      @font-face {
        font-family: Geist;
        src: url("./fonts/geist.woff2") format("woff2");
        font-weight: 100 900;
        font-display: swap;
      }
      body { font-family: Geist, system-ui, sans-serif; }
    `}</Code>
    <Code title="routes/layout.tsx">{`
      import "./app.css";

      export default (p: { children?: unknown }) => <main>{p.children}</main>;
    `}</Code>

    <h2>A font from a package</h2>
    <p>
      The packages of <a href="https://fontsource.org">Fontsource</a> carry a font and its <code>@font-face</code>: import one, then name its
      family.
    </p>
    <Code title="terminal">{`
      bun add @fontsource-variable/inter
    `}</Code>
    <Code title="routes/layout.tsx">{`
      import "@fontsource-variable/inter";
      import "./app.css";

      export default (p: { children?: unknown }) => <main>{p.children}</main>;
    `}</Code>
    <Code title="routes/app.css">{`
      body { font-family: "Inter Variable", system-ui, sans-serif; }
    `}</Code>

    <h2>Weights and italics</h2>
    <p>
      A variable font has every weight in one file. Static fonts have a face each, under one family: the browser fetches only the ones the
      page uses.
    </p>
    <Code title="routes/app.css">{`
      @font-face { font-family: Lora; src: url("./fonts/lora-regular.woff2") format("woff2"); font-weight: 400; }
      @font-face { font-family: Lora; src: url("./fonts/lora-bold.woff2") format("woff2"); font-weight: 700; }
      @font-face { font-family: Lora; src: url("./fonts/lora-italic.woff2") format("woff2"); font-style: italic; }
      article { font-family: Lora, Georgia, serif; }
    `}</Code>

    <h2>What fk build does</h2>
    <p>For the first example, <code>fk build</code> prints each font and the fallbacks it fitted:</p>
    <Code title="terminal">{`
      $ fk build
        font "Geist" → _fk/font/geist-26db91hy.woff2, fallback Arial 102.84%, Roboto 103.02%
    `}</Code>
    <p>and the page gets this (the CSS as the build writes it, made readable):</p>
    <Code title="the page">{`
      <link rel="preload" as="font" type="font/woff2" crossorigin
            href="/_fk/font/geist-26db91hy.woff2">
      <style>
        @font-face {
          font-family: Geist;
          src: url("/_fk/font/geist-26db91hy.woff2") format("woff2");
          …
        }
        body {
          font-family: Geist, "Geist fallback", "Geist fallback android",
                       system-ui, sans-serif;
        }
        @font-face {
          font-family: "Geist fallback";
          src: local("Arial"), local("Helvetica"),
               local("Liberation Sans"), local("Arimo");
          size-adjust: 102.84%;
          ascent-override: 97.72%;
          descent-override: 28.68%;
        }
        @font-face {
          font-family: "Geist fallback android";
          src: local("Roboto");
          …
        }
      </style>
    `}</Code>
    <ul class="points">
      <li>
        <b>The font is a file of its own,</b> named by its content and kept by the browser for good. Bun alone writes a font up to 128 kB into
        the CSS as base64, and a page's CSS is in its HTML: every page would carry it again.
      </li>
      <li>
        <b>Its fallback is fitted to it.</b> Until the font arrives, the text shows in a system font of its kind (Arial for a sans, Times New
        Roman for a serif, Courier New for a monospaced font, or their twins of the same widths on Linux) scaled to the font's own width,
        ascent and descent, read from the file with its kerning; a sans gets a second over Roboto, for Android. fk names them after the font
        wherever the CSS lists fonts, a CSS module's lists too.
      </li>
      <li>
        <b>Its regular face is preloaded</b> by each page whose CSS uses it: not its italic, not its other weights.
      </li>
    </ul>
    <p class="note">
      Measured on a page with two fonts (Edge, a slow 4G): the page from 60.9 kB to 0.8 kB on the wire, its first paint from 560 to 296 ms,
      its layout shift to 0. The fallback alone, with no preload, takes a page's shift from 0.0090 to 0.0001.
    </p>

    <h2>Other scripts: Chinese, Japanese, Korean, Arabic</h2>
    <p>
      A package splits a font into one face per script (<code>unicode-range</code>), a Chinese font into a hundred: the browser fetches only
      the ones the page's text needs. fk keeps it that way.
    </p>
    <Code title="routes/layout.tsx">{`
      import "@fontsource/noto-sans-sc/400.css";
      import "./app.css"; // body { font-family: "Noto Sans SC", sans-serif }
    `}</Code>
    <ul class="points">
      <li>
        <b>Only its Latin face is preloaded,</b> not one per script: the line's height comes from it from the first paint, so the text does not
        move when the ideographs arrive.
      </li>
      <li>
        <b>Its faces for other scripts are at the end of the page,</b> in a stylesheet that does not hold the first paint back. Their
        hundreds of <code>@font-face</code> rules no longer wait in the head.
      </li>
    </ul>
    <p class="note">
      Measured on a page of Chinese text (Noto Sans SC, Edge, a slow 4G): its first paint from 820 to 300 ms, the text in its font as soon as
      before, no shift.
    </p>

    <h2>What fk leaves as it is</h2>
    <ul class="points">
      <li>
        <b>A font on another host</b> (Google Fonts' <code>&lt;link&gt;</code>): it works as before, without a fallback or a preload. fk fetches
        nothing the app did not ask for; download the font into the app, or use its package.
      </li>
      <li>
        <b>A font named in a <code>style</code> attribute</b> (<code>{'style={{ fontFamily: "Geist" }}'}</code>) gets no fallback: fk fits the
        CSS. Name it in a class.
      </li>
      <li>
        <b>In <code>fk dev</code></b>, Bun's dev server keeps the font in the CSS: it arrives with it, so there is nothing to fit there.
      </li>
    </ul>
  </>
);
