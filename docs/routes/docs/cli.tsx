// /docs/cli: the CLI guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="cli" Page={Cli} />;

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
        <b>
          <code>fk build</code> empties its output folder first.
        </b>{" "}
        It takes a new or empty folder, or one it built before. Never the app's folder, <code>routes/</code> or <code>public/</code>.
      </li>
      <li>
        <b>Types:</b> with <code>routes/</code>, both commands write the routes' types into <code>.fk/routes.d.ts</code>.{" "}
        <code>fk-env.d.ts</code> brings them into TypeScript: commit it. In CI, run <code>fk build && tsc --noEmit</code>.
      </li>
    </ul>
    <h2>Deploying</h2>
    <p>
      Ship <code>dist/</code> and the app's <code>.env</code> (or set its variables). The server bundles the app and its packages, so the
      machine needs Bun and nothing else. The exception is a package with native code (a <code>.node</code> file): it still needs its{" "}
      <code>node_modules</code> beside it.
    </p>
    <Code title="Dockerfile">{`
      FROM oven/bun:1.4 AS build
      WORKDIR /app
      COPY . .
      RUN bun install --frozen-lockfile && bunx fk build

      FROM oven/bun:1.4
      WORKDIR /app
      COPY --from=build /app/dist ./dist
      ENV NODE_ENV=production PORT=3000
      EXPOSE 3000
      CMD ["bun", "dist/server.js"]
    `}</Code>
    <h2>A site with no server (GitHub Pages)</h2>
    <p>
      <code>fk build --static</code> writes the app as a folder of files that any static host serves: GitHub Pages, Netlify, Cloudflare
      Pages, S3. Every page is a file, each route's data is the file a navigation asks for, and the error page is <code>404.html</code>. No
      server runs: navigations, the back button and every link work from the files.
    </p>
    <p>
      <code>--base /repo/</code> is the path the site is served under, as in a project's GitHub Pages site (
      <code>https://user.github.io/repo/</code>). Every absolute URL the app writes gets it, including the ones written by hand.
    </p>
    <Code title="terminal">{`
      $ fk build --static --base /fk/
        dist/  56 pages, 53 data files, 1 redirect, 404.html
      fk build --static in 310ms: dist/ for any static host, served under /fk/
    `}</Code>
    <Code title=".github/workflows/pages.yml">{`
      name: Pages
      on:
        push:
          branches: [main]
      permissions:
        contents: read
        pages: write
        id-token: write
      jobs:
        deploy:
          runs-on: ubuntu-latest
          environment: github-pages
          steps:
            - uses: actions/checkout@v4
            - uses: oven-sh/setup-bun@v2
            - run: bun install --frozen-lockfile
            - run: bunx fk build --static --base /\${{ github.event.repository.name }}/
            - uses: actions/upload-pages-artifact@v3
              with:
                path: dist
            - uses: actions/deploy-pages@v4
    `}</Code>
    <ul class="points">
      <li>
        <b>Every page is a file,</b> such as <code>docs/x.html</code>, served at <code>/docs/x</code> with no redirect. A page with
        parameters lists its paths (<code>{"export const paths = prerender(() => …)"}</code>, see{" "}
        <a href="/docs/static-pages">Static pages</a>); without the list, the build stops and says so. On S3, set the host to serve{" "}
        <code>.html</code> for a path without one.
      </li>
      <li>
        <b>What needs a server stops the build,</b> and the error names it: a server function, an endpoint, WebSockets, sessions, or a
        middleware that answers (a guard).
      </li>
      <li>
        <b>Headers the app sets</b> (<code>onResponse</code>) are a warning: a static host sends none of them.
      </li>
      <li>
        <b>With locales,</b> each locale's pages are files under its prefix, and the root shows the default locale.
      </li>
      <li>
        <b>A <code>redirect()</code> in a load</b> becomes a file that sends the reader on, since a static host sends no 302. It works when
        opened and when followed from a link in the app.
      </li>
      <li>
        <b>
          <code>.nojekyll</code>
        </b>{" "}
        is written, because GitHub Pages' Jekyll would leave out the data's <code>__fk/</code> folders. There are no brotli or gzip copies:
        the host compresses.
      </li>
    </ul>
    <p>
      <b>The base reaches</b> links, <code>&lt;link&gt;</code>, <code>&lt;img&gt;</code>, <code>&lt;script&gt;</code> and a form's{" "}
      <code>action</code>, written in the JSX or set later, and also <code>href()</code>, <code>navigate()</code> and{" "}
      <code>redirect()</code>. A URL your own code builds does not: call an endpoint with <code>api</code> from <code>fk/api</code>, which
      adds it, and build any other URL with <code>href</code>.
    </p>
    <Code>{`
      import { api } from "fk/api";
      import { href } from "fk/router";

      await api.get("/api/likes");                 // fetches /fk/api/likes under --base /fk/
      new WebSocket(href<string>("/live"));        // /fk/live (href's types know pages only: <string> takes any path)
    `}</Code>
    <p>
      <code>--base</code> also works with a server: <code>fk build --base /app/</code>, behind a proxy that serves the app under a path.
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
    </ul>
    <p class="note">
      Measured on the benchmarks' blog. Caching: a second visit to the home page downloads 1.5 kB instead of 37 kB. Compression: the home
      downloads 16.5 kB instead of 37.6 kB, and loads in 583 ms instead of 684 on a slow mobile network. A static page of 19 kB is 0.9 kB.
      A rendered page of 13 kB is 2.5 kB, for ~14 µs of the server's time; gzip at level 1 paints as fast as brotli there, for half the
      CPU. Scripts: on a slow 4G network, the last script arrives at 444 ms instead of 803. A <code>modulepreload</code> would paint 8 ms
      later at CPU 4× slower.
    </p>
  </>
);
