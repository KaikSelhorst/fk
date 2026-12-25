// /docs/cli: the CLI guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk's CLI: fk dev to develop, fk build for a server or a static site, their options, and what the build does for speed.";

export default () => <GuidePage slug="cli" description={description} Page={Cli} />;

const Cli = () => (
  <>
    <h1>CLI</h1>
    <table>
      <thead>
        <tr>
          <th>command</th>
          <th>what it does</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>fk dev</code>
          </td>
          <td>in a folder with routes/ (or given it): pages rendered on the server and hydrated, with hot components</td>
        </tr>
        <tr>
          <td>
            <code>fk build</code>
          </td>
          <td>
            the same app: dist/server.js (run it with Bun), dist/client/, and dist/static/ for the pages with{" "}
            <a href="/docs/static-pages">prerender()</a> (listed by route, with their size)
          </td>
        </tr>
        <tr>
          <td>
            <code>fk dev index.html</code>
          </td>
          <td>a single-page app, with hot components</td>
        </tr>
        <tr>
          <td>
            <code>fk build index.html</code>
          </td>
          <td>its minified build in dist/</td>
        </tr>
        <tr>
          <td>
            <code>fk dev server.tsx</code>
          </td>
          <td>rendered on the server and hydrated, with hot components (the app's modules load again in place)</td>
        </tr>
        <tr>
          <td>
            <code>fk build server.tsx</code>
          </td>
          <td>dist/server.js (run it with Bun) and dist/client/</td>
        </tr>
        <tr>
          <td>
            <code>fk messages export</code> / <code>import</code>
          </td>
          <td>
            with locales: each one's messages as JSON for translators, and their texts written back (see{" "}
            <a href="/docs/i18n">Internationalization</a>)
          </td>
        </tr>
      </tbody>
    </table>
    <h2>Running and building</h2>
    <Code title="terminal">{`
      $ fk dev
      fk dev → http://localhost:3000/ (server rendering .fk/server.ts, hydrating .fk/client.ts, hot components)

      $ fk dev --port 4000 --host          # another port, reachable from a phone on the same network

      $ fk build
        dist/client/client-zg8bmwwz.js           24.17 kB  (gzip 8.97 kB)
        dist/client/[slug]-dbd15w54.js            0.44 kB  (gzip 0.33 kB)
        dist/client/layout-xkekgvvd.js            0.55 kB  (gzip 0.38 kB)
        …
        dist/server.js                           60.16 kB  (gzip 22.27 kB)
      fk build in 49ms: run it with bun dist/server.js

      $ PORT=8080 HOST=127.0.0.1 bun dist/server.js   # 3000 and 0.0.0.0 by default
    `}</Code>
    <ul class="points">
      <li>
        <b>When the server fails</b> in <code>fk dev</code>, the page shows the error over it: see{" "}
        <a href="/docs/error-pages#in-development">Error pages</a>.
      </li>
      <li>
        <b>An AI assistant can ask the running app</b> for its errors, its terminal, its routes and what the open page shows, over MCP at{" "}
        <code>/__fk/mcp</code> or with a GET: see <a href="/docs/ai/debugging">Debugging with an assistant</a>.
      </li>
      <li>
        <b>Open it by localhost or an IP address.</b> <code>fk dev</code> with a server answers a request to <code>localhost</code>, a
        name under <code>.localhost</code> or an IP address, and refuses one to another name (403): a site whose name was pointed at your
        machine would read your pages and call your functions. A WebSocket opened by another site's page is refused too.
      </li>
      <li>
        <b>Options:</b> <code>--port</code>, <code>--host</code> (reachable from the network), <code>--outdir</code>, and{" "}
        <code>--client</code> for a server entry's client (by default, <code>client.tsx</code> next to it).
      </li>
      <li>
        <b>
          <code>public/</code>
        </b>{" "}
        is served as it is. CSS imported from code becomes one stylesheet that each page links (see <a href="/docs/styles">Styles</a>).
      </li>
      <li>
        <b>An imported file</b> (<code>import cover from "./cover.png"</code>) is its URL, in a component and in a <code>load</code>. Of
        those only the server's code imports, images, fonts, sounds and videos are sent to the browser; the others are not (see{" "}
        <a href="/docs/security#secrets">Secrets</a>).
      </li>
      <li>
        <b>
          <code>fk build</code> empties its output folder first.
        </b>{" "}
        It takes a new or empty folder, or one it built before. Never the app's folder or one holding it, <code>routes/</code> or{" "}
        <code>public/</code>. A build that fails leaves the previous one in its place.
      </li>
      <li>
        <b>Types:</b> with <code>routes/</code>, both commands write the routes' types into <code>.fk/routes.d.ts</code>.{" "}
        <code>fk-env.d.ts</code> brings them into TypeScript: commit it. In CI, run <code>fk build && tsc --noEmit</code>.
      </li>
    </ul>
    <h2 id="check">Checking</h2>
    <p>
      <code>fk check</code> says what is wrong without running the app, each problem at its file and line with the fix. It builds the app
      as <code>fk build</code> does, writing no build (only the routes' types, as <code>fk dev</code> does): the compiler's errors and warnings, the routes', the server functions', an import
      that is not there. Then it reads the app's files for the habits of other frameworks fk has no place for. Run it after an edit, in
      CI, or let an assistant run it.
    </p>
    <Code title="terminal" lang="text">{`
      $ fk check
      routes/index.tsx:1:26  error  an import from "react": React is not part of an fk app (useState)
        fix: useState: const count = signal(0): read and write count.value (no setter, no getter call)
        see https://fk.selhorst.dev/docs/ai/mistakes#state
      routes/about.tsx:4  error  <label htmlFor>: use for instead of htmlFor
      routes/posts/[slug].tsx:4  warning  Post reads the prop \`title\` once, outside JSX and functions, so this read does not update. …
      fk check: 2 errors, 1 warning

      $ fk check --json          # the same list as JSON: { ok, errors, warnings, problems: [{ file, line, column, level, message, fix, docs }] }
      $ fk check server.tsx      # an app without routes/: its server entry, or index.html
    `}</Code>
    <ul class="points">
      <li>
        <b>Other frameworks' habits:</b> an import from React, Next.js, Solid, Vue or Svelte; <code>useState</code>,{" "}
        <code>useEffect</code> and the like called when nothing in the file declares them; <code>&lt;Show&gt;</code>,{" "}
        <code>&lt;Link&gt;</code>, <code>&lt;Index&gt;</code>, <code>&lt;Head&gt;</code>; <code>"use client"</code>,{" "}
        <code>"use server"</code>, <code>"use cache"</code>; an import from <code>fk/internal</code>. See{" "}
        <a href="/docs/ai/mistakes">Common mistakes</a>.
      </li>
      <li>
        <b>It exits with 1 on an error</b>, 0 with warnings only: <code>fk check</code> in CI stops a merge on the first.
      </li>
      <li>
        <b>Types are TypeScript's:</b> <code>fk check && tsc --noEmit</code> for both.
      </li>
      <li>
        <b>In fk dev,</b> the same answer is the <code>check</code> tool, for an assistant over MCP (see{" "}
        <a href="/docs/ai/debugging#check">Debugging</a>).
      </li>
    </ul>
    <h2>Deploying</h2>
    <p>
      <code>fk build</code> makes a server to run with Bun, <code>fk build --compile</code> the same server as one executable (Bun's
      runtime and the client's files in it), and <code>fk build --static</code> a folder of files for any static host. How
      to ship each, to a container, GitHub Pages, Vercel or Cloudflare: see <a href="/docs/deploy">Deploy</a>.
    </p>
    <h2>What the build does for speed</h2>
    <p>Nothing to configure: each of these is on in every build.</p>
    <ul class="points">
      <li>
        <b>Caching.</b> The files <code>fk build</code> makes are named by their content (<code>client-k0jt0544.js</code>) and sent as
        immutable, so a second visit downloads no JavaScript. Files in <code>public/</code> keep their names: the browser asks again with an{" "}
        <code>ETag</code> and gets a 304 when nothing changed. Static pages do the same, with a tag that changes at each build. Pages
        rendered per request, and their data, are never cached.
      </li>
      <li>
        <b>Compression.</b> Scripts, styles and other text files are compressed at build time, in brotli and gzip, and each browser gets the
        one it accepts. A page rendered per request is gzipped as it is sent, once it is larger than a network packet (1,400 bytes). Its
        start, the same on every request (the head with its CSS), is compressed once per route.
      </li>
      <li>
        <b>Scripts.</b> Each page names the scripts it will run in its head (<code>&lt;link rel="preload" as="script"&gt;</code>): the
        client's, and with <code>routes/</code> its layouts' and its own. The browser fetches them side by side, instead of each one after
        the one that imports it, and before a streamed page ends. It is a preload and not a <code>modulepreload</code>, which would compile
        each script as it arrives and delay the first paint on a fast network.
      </li>
      <li>
        <b>Code by export.</b> A file with many components (icons, a <code>ui.tsx</code>) is split by its exports: a page loads the ones it
        imports, not every one some page uses, and an import through an <code>index.ts</code> that re-exports a folder goes to the file that
        has it. The file still does what it says: the code it runs when it is imported (a call at its top level, an effect) runs once, as
        before, and its state is one. A file fk cannot read for sure (<code>import.meta</code>, <code>eval</code>) stays whole. Only the
        app's own files, and only in <code>fk build</code>: <code>fk dev</code> serves each file on its own.
      </li>
    </ul>
    <p class="note">
      Measured on the benchmarks' blog. Caching: a second visit to the home page downloads 1.5 kB instead of 37 kB. Compression: the home
      downloads 16.5 kB instead of 37.6 kB, and loads in 583 ms instead of 684 on a slow mobile network. A static page of 19 kB is 0.9 kB.
      A rendered page of 13 kB is 2.5 kB, for ~14 µs of the server's time; gzip at level 1 paints as fast as brotli there, for half the
      CPU. Scripts: on a slow 4G network, the last script arrives at 444 ms instead of 803. A <code>modulepreload</code> would paint 8 ms
      later at CPU 4× slower. Code by export, on these docs (their diagrams are one file): a guide with a diagram loads 3.6 to 6.0 kB
      gzip less (the introduction 30.5 kB instead of 36.5), and on a slow phone (CPU 4×, slow 4G) its first click is answered 28 to 55 ms
      sooner; every other page loads the same bytes.
    </p>
  </>
);
