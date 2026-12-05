// /docs/styles: the Styles guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { CssFlow } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Styling fk components: imported CSS, CSS modules with class names unique to their file, and only the CSS a page uses.";

export default () => <GuidePage slug="styles" description={description} Page={Styles} />;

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
      Any other <code>.css</code> file is global, as written. Import it once, from the root layout, where every page has it first. Global CSS
      imported by a page instead is added when that page is first shown, and stays.
    </p>
    <Code title="routes/layout.tsx">{`
      import "./global.css";

      export default (p: { children?: unknown }) => <main>{p.children}</main>;
    `}</Code>
    <p>
      A file in <code>public/</code> is served as it is, for a stylesheet you link yourself (
      <code>{'<link rel="stylesheet" href="/style.css" />'}</code>): fk does not touch it.
    </p>

    <h2>Tailwind</h2>
    <p>
      Tailwind's classes come from its Bun plugin. <code>fk build</code> and <code>fk dev</code> run the plugins listed in the app's{" "}
      <code>bunfig.toml</code>, Bun's place for them, after fk's own.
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
        <b>Only the classes the app uses</b>, as Tailwind makes them: a page with a few classes gets ~7 kB of CSS. In{" "}
        <code>fk dev</code>, a class added in a save is there without a restart.
      </li>
      <li>
        <b>Without the plugin</b>, Tailwind's import gives its base and none of the classes, the page unstyled and nothing said:{" "}
        <code>fk build</code> stops and <code>fk dev</code> warns, each saying what to add.
      </li>
      <li>
        <b>Any Bun plugin</b> works the same way (an app's own file: <code>"./my-plugin.ts"</code>). An app with <code>index.html</code> and no{" "}
        <code>routes/</code> lists <code>"fk/plugin"</code> first, and <code>fk dev</code> warns when it is missing.
      </li>
    </ul>

    <h2>Fonts</h2>
    <p>
      A font is CSS's own <code>@font-face</code>, written as usual; <code>fk build</code> makes it a file of its own, fits a fallback to it
      so the text does not jump, and preloads it. See <a href="/docs/fonts">Fonts</a>.
    </p>

    <h2>Images in CSS</h2>
    <p>An image a stylesheet names is found from any page, under the deploy base too.</p>
    <Code title="routes/app.css">{`
      .hero { background-image: url("./hero.jpg"); }
      .check { background: url("./check.svg") no-repeat; }
    `}</Code>
    <ul class="points">
      <li>
        <b>Past 4 kB, a file of its own</b> (<code>/_fk/asset/image-1a2b3c4d.jpg</code>, or Bun's own name past 128 kB), named by its content
        and kept by the browser for good. Bun alone writes any image up to 128 kB into the CSS as base64: a third larger, in a stylesheet the
        page waits for.
      </li>
      <li>
        <b>Up to 4 kB, written in the CSS</b> as Bun does it: an icon costs less than a request.
      </li>
    </ul>

    <h2>How it reaches the page</h2>
    <CssFlow />
    <ul class="points">
      <li>
        <b>A page's CSS is in its HTML:</b> its own and its layouts', in a <code>&lt;style&gt;</code>, so it paints with the first answer. No
        page gets the CSS of the others.
        <p class="note">On a slow 4G network, the benchmarks' blog paints at 200 ms; Nuxt at 240, Next.js at 364.</p>
      </li>
      <li>
        <b>Past 4 kB gzip, a file:</b> a route file's CSS that large (a large Tailwind, a font's hundreds of <code>@font-face</code>) is linked
        instead, so the next pages do not carry it again.
      </li>
      <li>
        <b>A navigation</b> fetches the next route's CSS file with its code and data, and applies it as the page shows. Static pages work the
        same.
      </li>
      <li>
        <b>In <code>fk dev</code></b>, a save updates the styles on the page without a reload, and a class added to a module has its name on
        the server at once.
      </li>
    </ul>
    <p>
      Without <code>routes/</code>: with a server of your own, the client's CSS as one stylesheet, written into each page up to 4 kB gzip,
      else linked; with <code>index.html</code>, Bun links it from the HTML. A Content-Security-Policy with <code>style-src</code> must allow
      the CSS written in the page (<code>'unsafe-inline'</code>, or its hash).
    </p>

    <h2>Types</h2>
    <p>
      With <code>routes/</code>, the <code>fk-env.d.ts</code> that <code>fk dev</code> and <code>fk build</code> write declares CSS imports. A
      module's classes are strings, read-only (as in Vite and Next.js, each name may be <code>undefined</code> with{" "}
      <code>noUncheckedIndexedAccess</code>). Other apps add the same to a <code>.d.ts</code> of their own, the module's declaration first:
    </p>
    <Code title="env.d.ts">{`
      declare module "*.module.css" {
        const classes: { readonly [name: string]: string };
        export default classes;
      }
      declare module "*.css" {}
    `}</Code>
  </>
);
