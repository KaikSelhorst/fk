// /docs/styles: the Styles guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="styles" Page={Styles} />;

const Styles = () => (
  <>
    <h1>Styles</h1>
    <p class="lead">
      A component imports its CSS. A file named <code>*.module.css</code> is a CSS module: its classes get names unique to the file, so two
      components can both have a <code>.title</code>.
    </p>
    <Code title="components/card.module.css">{`
      .card { padding: 1rem; border-radius: 8px }
      .title { composes: heading from "./type.module.css"; color: var(--accent) }
      :global(.dark) .card { background: #222 }
    `}</Code>
    <Code title="components/card.tsx">{`
      import s from "./card.module.css";

      export const Card = (p: { title: string; children?: unknown }) => (
        <div class={s.card}>
          <h2 class={s.title}>{p.title}</h2>
          {p.children}
        </div>
      );
      // <div class="card_x7Kq2a"><h2 class="heading_Pq81Lm title_x7Kq2a">…
    `}</Code>
    <p>
      Bun bundles them: there is nothing to install or configure. <code>composes</code> takes the classes of another one (from the same file
      or another), and <code>:global(…)</code> names a class as it is. A class's name comes from its file's path: the same on the server and in
      the browser, in <code>fk dev</code> and in the build.
    </p>
    <h2>Classes and values that change</h2>
    <p>
      A module's class is a string like any other: an object of classes turns them on and off, live. A value the CSS needs from a signal goes
      through a custom property in <code>style</code>, the rule itself staying in the CSS.
    </p>
    <Code title="components/progress.module.css">{`
      .bar { width: calc(var(--done) * 100%); transition: width 0.2s }
      .bar.late { background: var(--warning) }
    `}</Code>
    <Code title="components/progress.tsx">{`
      import s from "./progress.module.css";

      export const Progress = (p: { done: number; late: boolean }) => (
        <div class={{ [s.bar]: true, [s.late]: p.late }} style={{ "--done": p.done }} />
      );
      // p.done 0.4 → 0.7: one property set; the width animates in CSS
    `}</Code>
    <h2>Global CSS</h2>
    <p>
      Any other <code>.css</code> file is global, as written: import it once, from the root layout (<code>routes/layout.tsx</code>) or the
      client's entry.
    </p>
    <Code title="routes/layout.tsx">{`
      import "./global.css";

      export default (p: { children?: unknown }) => <main>{p.children}</main>;
    `}</Code>
    <h2>How it reaches the page</h2>
    <ul class="points">
      <li>
        <b>With <code>routes/</code>, built:</b> each page's head has its own CSS and its layouts' (<code>&lt;style&gt;</code>), and nothing
        else. It arrives with the HTML, so the page paints without waiting for a stylesheet. No page gets the CSS of the others. A route
        file's CSS is its own file, named by its content: a navigation fetches it with the page's code and data, and applies it as the page
        shows. Static pages work the same. A route file's CSS larger than 4 kB gzip (a font's hundreds of <code>@font-face</code>, a large
        Tailwind) is linked to that file instead of written: kept by the browser, the next pages do not carry it again.
        <p class="note">On a slow 4G network, the benchmarks' blog paints at 200 ms; Nuxt at 240, Next.js at 364.</p>
      </li>
      <li>
        <b>The cascade:</b> a CSS module's classes are the page's alone, in any order. Global CSS imported by a page (not by a layout) is
        added when that page is first shown and stays: keep global CSS in the root layout, where every page has it first.
      </li>
      <li>
        <b>A server of your own</b> (a server entry): the client's CSS as one stylesheet, written into each page when small (4 kB gzip at most),
        else a file each page links.
      </li>
      <li>
        A Content-Security-Policy with <code>style-src</code> must allow the CSS written in the page (<code>'unsafe-inline'</code>, or its hash).
      </li>
      <li>
        <b>In <code>fk dev</code></b>, a save updates the styles on the page without a reload, and a class added to a module has its name on
        the server at once.
      </li>
      <li>
        <b>Without a server</b> (<code>index.html</code>), Bun links it from the HTML.
      </li>
    </ul>
    <p>
      A file in <code>public/</code> is still served as it is, for a stylesheet you link yourself (
      <code>{'<link rel="stylesheet" href="/style.css" />'}</code>).
    </p>
    <h2>Types</h2>
    <p>
      With <code>routes/</code>, the <code>fk-env.d.ts</code> that <code>fk dev</code> and <code>fk build</code> write declares CSS imports. A
      module's classes are strings, read-only (as in Vite and Next.js, each name may be <code>undefined</code> with{" "}
      <code>noUncheckedIndexedAccess</code>). Other apps add the same to a <code>.d.ts</code> of their own, the module's declaration first:
    </p>
    <Code>{`
      declare module "*.module.css" {
        const classes: { readonly [name: string]: string };
        export default classes;
      }
      declare module "*.css" {}
    `}</Code>
    <h2>Tailwind</h2>
    <p>
      Tailwind's classes come from its Bun plugin, which reads the app's files. <code>fk build</code> and <code>fk dev</code> run the
      plugins listed in the app's <code>bunfig.toml</code>, after fk's own. That file is Bun's place for plugins (<code>bun ./index.html</code>{" "}
      reads it too):
    </p>
    <Code title="terminal">{`
      bun add -d tailwindcss bun-plugin-tailwind
    `}</Code>
    <Code title="bunfig.toml">{`
      [serve.static]
      plugins = ["bun-plugin-tailwind"]
    `}</Code>
    <Code title="routes/app.css">{`
      @import "tailwindcss";
    `}</Code>
    <Code title="routes/layout.tsx">{`
      import type { Children } from "fk";
      import "./app.css";

      export default (props: { children: Children }) => <main class="mx-auto max-w-2xl p-4">{props.children}</main>;
    `}</Code>
    <ul class="points">
      <li>
        <b>Only the classes the app uses</b>, as Tailwind makes them: a page with a few classes gets ~7 kB of CSS, inlined in its head
        like any route's. In <code>fk dev</code>, a class added in a save is there without a restart.
      </li>
      <li>
        <b>Without the plugin</b>, Tailwind's import would give its base and none of the classes, the page unstyled and nothing said:{" "}
        <code>fk build</code> stops and <code>fk dev</code> warns, each saying what to add.
      </li>
      <li>
        <b>Any Bun plugin</b> works the same way (an app's own file: <code>"./my-plugin.ts"</code>). An app with{" "}
        <code>index.html</code> and no <code>routes/</code> lists <code>"fk/plugin"</code> first: Bun's dev server reads that{" "}
        <code>bunfig.toml</code> as it is, and <code>fk dev</code> warns when it is missing.
      </li>
    </ul>
    <h2 id="fonts">Fonts</h2>
    <p>
      A font is CSS's own <code>@font-face</code>, in a stylesheet the app imports. Write it as usual: <code>fk build</code> does the rest, so
      the text does not jump when the font arrives.
    </p>
    <Code title="routes/app.css">{`
      @font-face {
        font-family: Geist;
        src: url("./fonts/geist.woff2") format("woff2");
        font-weight: 100 900;
        font-display: swap;
      }
      body { font-family: Geist, system-ui, sans-serif; }
    `}</Code>
    <ul class="points">
      <li>
        <b>The font is a file of its own,</b> <code>/_fk/font/geist-1a2b3c4d.woff2</code>, named by its content and kept by the browser
        for good. Bun alone would write it into the CSS as base64, and fk puts a route's CSS in its page's head, so every page would carry
        it again.
      </li>
      <li>
        <b>A fallback fitted to it</b> is shown until it arrives: <code>"Geist fallback"</code>, a system font of its kind (Arial for a
        sans, Times New Roman for a serif, Courier New for a monospaced font, or their metric twins on Linux) with the font's own width,
        ascent and descent, read from the file, kerning included; for a sans, a second over Roboto, where Arial is not (Android). fk names
        them after the font wherever the CSS lists fonts, a CSS module's lists too:{" "}
        <code>font-family: Geist, "Geist fallback", "Geist fallback android", system-ui, sans-serif</code>. <code>fk build</code> prints
        each: <code>font "Geist" → _fk/font/geist-26db91hy.woff2, fallback Arial 102.84%, Roboto 103.02%</code>.
      </li>
      <li>
        <b>Its regular face is preloaded</b> by each page whose CSS uses it, not its italic or its other weights. A font split by{" "}
        <code>unicode-range</code> (a package's: one face per script) preloads its Latin face alone; a Chinese font's hundred slices are
        fetched by the browser as the text needs them.
      </li>
      <li>
        <b>Its faces for other scripts do not hold the page back.</b> The Latin face and the fallbacks stay in the page's head; the faces
        for other scripts (a Chinese font's slices) are a stylesheet at the end of the body, so the first paint does not wait for hundreds
        of <code>@font-face</code> rules. Measured on a page of Chinese text (Edge, a slow 4G): its first paint 820 → 300 ms, the text in its
        font as soon as before, no shift.
      </li>
    </ul>
    <p class="note">
      Measured on a page with two fonts (Edge, a slow 4G): the page went from 60.9 kB to 0.8 kB on the wire, its first paint from 560 to
      296 ms, and its layout shift to 0. The fallback alone, with no preload, takes a page's shift from 0.0090 to 0.0001. A font on another
      host (Google Fonts) is left as it is: fk fetches nothing the app did not ask for. A font named in a <code>style</code> attribute (
      <code>{"style={{ fontFamily: \"Geist\" }}"}</code>) gets no fallback: fk fits CSS. In <code>fk dev</code>, Bun's dev server keeps the
      font in the CSS, and as it arrives with it there is nothing to fit.
    </p>
  </>
);
