// /docs/deploy: the Deploy guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="deploy" Page={Deploy} />;

const Deploy = () => (
  <>
    <h1>Deploy</h1>
    <p>
      An fk app ships one of two ways. <code>fk build</code> makes a server, for a machine that runs Bun.{" "}
      <code>fk build --static</code> makes a folder of files, for any static host, when every page is known when it builds.
    </p>
    <table>
      <thead>
        <tr>
          <th>where</th>
          <th>build</th>
          <th>what it runs</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Fly.io, Railway, Render, any machine with Bun</td>
          <td>
            <code>fk build</code>
          </td>
          <td>
            the server, <code>bun dist/server.js</code>: every feature
          </td>
        </tr>
        <tr>
          <td>Cloudflare Workers</td>
          <td>
            <code>fk build --target cloudflare</code>
          </td>
          <td>
            a Worker, <a href="#workers">on Cloudflare's runtime</a>: every feature but Bun's own APIs
          </td>
        </tr>
        <tr>
          <td>GitHub Pages, Vercel, Cloudflare</td>
          <td>
            <code>fk build --static</code>
          </td>
          <td>files only: no server functions, WebSockets or sessions; an endpoint's GET is a file</td>
        </tr>
      </tbody>
    </table>
    <h2>With a server</h2>
    <p>
      Ship <code>dist/</code> and the app's <code>.env</code> (or set its variables). The server bundles the app and its packages, so the
      machine needs Bun and nothing else. The exception is a package with native code (a <code>.node</code> file): it still needs its{" "}
      <code>node_modules</code> beside it. Any host that runs a container runs this one.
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
    <p>
      The server listens on <code>PORT</code> (3000 by default) on every interface. Hosts that choose the port set <code>PORT</code>{" "}
      themselves, and fk follows it, with nothing to configure.
    </p>
    <p>
      When the host stops the container (a deploy, a scale-down), it sends <code>SIGTERM</code>. The server then takes no new connection,
      finishes the requests it is answering and the work they left with <a href="/docs/server-functions#after">after()</a>, and exits.
      The host's grace period is the deadline (10 s for Docker, 5 s on Fly unless <code>kill_timeout</code> says otherwise). The{" "}
      <code>CMD</code> above runs Bun itself, not a shell, so the signal reaches it.
    </p>
    <h2>Fly.io</h2>
    <p>
      <code>fly launch</code> reads the Dockerfile and writes <code>fly.toml</code>; <code>fly deploy</code> ships each new version. Set
      the <code>.env</code> variables with <code>fly secrets set</code>.
    </p>
    <Code title="fly.toml">{`
      app = "my-app"
      primary_region = "gru"

      [http_service]
        internal_port = 3000        # the PORT the Dockerfile sets
        force_https = true
        auto_stop_machines = "stop"
        auto_start_machines = true
        min_machines_running = 0
    `}</Code>
    <Code title="terminal">{`
      $ fly launch
      $ fly secrets set SESSION_SECRET=…
      $ fly deploy
    `}</Code>
    <p>
      With <code>min_machines_running = 0</code>, an idle app stops and starts again on the next request, which waits for it.{" "}
      <code>1</code> keeps one running.
    </p>
    <h2>Railway</h2>
    <p>
      Create a project from the repository: Railway builds the Dockerfile at its root and runs its <code>CMD</code>, at each push. No
      file to add. Railway sets <code>PORT</code>, and the server listens on it. Then:
    </p>
    <ul class="points">
      <li>
        <b>A public address:</b> in the service's settings, under Networking, Generate Domain.
      </li>
      <li>
        <b>The <code>.env</code> variables</b> go in the service's Variables.
      </li>
      <li>
        <b>From the terminal</b> instead of a repository: <code>railway up</code> ships the folder.
      </li>
    </ul>
    <h2>Render</h2>
    <p>
      A web service with the Docker runtime. With this file at the repository's root, New → Blueprint creates it, and each push deploys.
      Render sets <code>PORT</code> (10000), and the server listens on it.
    </p>
    <Code title="render.yaml">{`
      services:
        - type: web
          name: my-app
          runtime: docker
          plan: free
          envVars:
            - key: SESSION_SECRET
              sync: false           # asked for when the Blueprint is created, never in the file
    `}</Code>
    <p>On the free plan, an idle service sleeps, and the next request waits for it to start.</p>
    <h2 id="workers">Cloudflare Workers</h2>
    <p>
      Workers run Cloudflare's own runtime, not Bun. <code>fk build --target cloudflare</code> builds the same app for it: pages, loads,
      middleware, endpoints, server functions, forms, cookies, sessions, WebSockets and <code>after()</code>, each on what Cloudflare offers.
      No file to write first: the Worker is named after <code>package.json</code>'s <code>name</code>.
    </p>
    <Code title="terminal">{`
      $ bunx fk build --target cloudflare
        dist/worker.js        69.68 kB  (gzip 26.17 kB)
        dist/assets/          9 files
        dist/wrangler.json    the Worker "my-app"
      $ bunx wrangler deploy -c dist/wrangler.json
    `}</Code>
    <ul class="points">
      <li>
        <b>dist/assets/</b>: the client's files and <code>public/</code>, served by Cloudflare (compressed, with ETags), the files named by
        their content kept by browsers for good (<code>_headers</code>). A static page (<code>prerender()</code>) is there too, sent by the
        Worker after its middleware, never at its own address.
      </li>
      <li>
        <b>Sessions:</b> with the data in the cookie, as everywhere (set <code>SESSION_SECRET</code> with{" "}
        <code>wrangler secret put SESSION_SECRET</code>). With a store, <code>objectStore()</code> keeps each session in a Durable Object of
        its own, consistent at once; <code>d1Store("DB")</code> and <code>kvStore("SESSIONS")</code> use the app's bindings (see{" "}
        <a href="/docs/sessions#store">sessions</a>).
      </li>
      <li>
        <b>WebSockets:</b> each room (a socket's path) is a Durable Object, its connections sleeping between messages (see{" "}
        <a href="/docs/websockets">WebSockets</a>).
      </li>
      <li>
        <b>Uploads</b> stay in memory (no disk): a request's body is 100 MB at most on Cloudflare's free and pro plans.
      </li>
    </ul>
    <p>
      The app's own settings (its bindings, routes, variables) go in a <code>wrangler.jsonc</code> at its root, merged into{" "}
      <code>dist/wrangler.json</code>. The keys fk writes (<code>main</code>, <code>assets</code>, <code>compatibility_date</code>,{" "}
      <code>compatibility_flags</code>) are refused there, with the reason. A D1, a KV namespace or an R2 bucket is read the platform's way,
      from <code>env</code>:
    </p>
    <Code title="wrangler.jsonc">{`
      {
        "routes": [{ "pattern": "shop.example.com", "custom_domain": true }],
        "d1_databases": [{ "binding": "DB", "database_name": "shop", "database_id": "…" }]
      }
    `}</Code>
    <Code title="routes/products.ts">{`
      import { env } from "cloudflare:workers";

      export const GET = async () => Response.json(await env.DB.prepare("SELECT * FROM products").all());
    `}</Code>
    <p>
      <b>What the build refuses</b>, each with the file and the fix: Bun's modules (<code>bun:sqlite</code>) and API (<code>Bun.file</code>)
      in the server's code, <code>sqliteStore()</code> (a Worker has no disk), and a Worker past 10 MB compressed (past 3 MB, the free
      plan's limit, a warning naming its biggest modules). <code>wrangler dev -c dist/wrangler.json</code> runs the Worker on this machine;
      it needs Node.
    </p>
    <p>
      <b>What it costs</b>, measured on these docs (a Worker of 121 kB compressed): a static page 0–2 ms of CPU, a page rendered on each
      request 1–4 ms, under the free plan's 10 ms. The first requests an instance answers take more (8–18 ms) while its code warms up.
      Make a page that is the same for everyone static (<code>prerender()</code>): it costs nothing to render.
    </p>
    <p class="note">
      On <code>workers.dev</code>, Cloudflare drops the ETag of a Worker's HTML, so a static page is sent again rather than answered 304
      (a few kB, compressed). The client's files keep theirs.
    </p>
    <p class="note">
      Vercel runs Bun in its functions; fk's server has not been tested there yet. A static build works there.
    </p>
    <h2>A site with no server</h2>
    <p>
      <code>fk build --static</code> writes the app as a folder of files that any static host serves: GitHub, GitLab and Codeberg
      Pages, Vercel, Cloudflare, Netlify, S3. Every page is a file, each route's data is the file a navigation asks for, and the error page is <code>404.html</code>. No
      server runs: navigations, the back button and every link work from the files.
    </p>
    <Code title="terminal">{`
      $ fk build --static
        dist/  56 pages, 53 data files, 1 redirect, 404.html
      fk build --static in 310ms: dist/ for any static host
    `}</Code>
    <ul class="points">
      <li>
        <b>Every page is a file,</b> such as <code>docs/x.html</code>, served at <code>/docs/x</code> with no redirect. A page with
        parameters lists its paths (<code>{"export const paths = prerender(() => …)"}</code>, see{" "}
        <a href="/docs/static-pages">Static pages</a>); without the list, the build stops and says so. On S3, set the host to serve{" "}
        <code>.html</code> for a path without one.
      </li>
      <li>
        <b>Each endpoint's GET is a file</b> at its path (<code>routes/sitemap.xml.ts</code> is <code>sitemap.xml</code>, served by
        the host with the type its extension gives), written after the pages. One with parameters lists its paths, as a page does.
      </li>
      <li>
        <b>What needs a server stops the build,</b> and the error names it: a server function, an endpoint that answers only a POST (or
        anything but a 200 to its GET), WebSockets, sessions, or a middleware that answers (a guard).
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
    <h2>GitHub Pages</h2>
    <p>
      A project's site is served under its repository's name (<code>https://user.github.io/repo/</code>), so the build takes{" "}
      <code>--base /repo/</code>: the path every absolute URL the app writes gets, including the ones written by hand (see{" "}
      <a href="#the-base">The base</a>). In the repository's settings, under Pages, set the source to GitHub Actions; this workflow then
      publishes each push to <code>main</code>.
    </p>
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
    <h2>GitLab Pages</h2>
    <p>
      A project's site is served at <code>https://user.gitlab.io/repo/</code>, so the build takes the project's name as its base.
      GitLab publishes the folder its <code>pages</code> job names (<code>dist</code>: an app's <code>public/</code> is its own), serves <code>docs/x.html</code> at{" "}
      <code>/docs/x</code>, and answers any other path with <code>404.html</code>.
    </p>
    <Code title=".gitlab-ci.yml">{`
      pages:
        image: oven/bun:1.4
        script:
          - bun install --frozen-lockfile
          - bunx fk build --static --base /$CI_PROJECT_NAME/
        pages:
          publish: dist
        artifacts:
          paths: [dist]
        rules:
          - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
    `}</Code>
    <h2>Codeberg Pages</h2>
    <p>
      Codeberg serves a repository's <code>pages</code> branch at <code>https://user.codeberg.page/repo/</code>, and its{" "}
      <code>404.html</code> for a path it does not have. Build with the repository's name as the base, and push <code>dist/</code> as that
      branch:
    </p>
    <Code title="terminal">{`
      $ bunx fk build --static --base /repo/
      $ git -C dist init -b pages && git -C dist add -A && git -C dist commit -m "site"
      $ git -C dist push --force https://codeberg.org/user/repo.git pages
    `}</Code>
    <p class="note">
      A page opened by its address (<code>/repo/docs/x</code>, not followed from a link) needs the host to serve <code>docs/x.html</code>{" "}
      there. Check that it does after the first push: fk's links work either way.
    </p>
    <h2>Vercel</h2>
    <p>
      Import the repository in Vercel; with this file at its root, each push builds and publishes. Vercel sees <code>bun.lock</code> and
      installs with Bun. <code>cleanUrls</code> serves <code>docs/x.html</code> at <code>/docs/x</code>, the URL the app links to;{" "}
      <code>404.html</code> answers any other path.
    </p>
    <Code title="vercel.json">{`
      {
        "buildCommand": "bunx fk build --static",
        "outputDirectory": "dist",
        "cleanUrls": true
      }
    `}</Code>
    <h2>Cloudflare</h2>
    <p>
      For the app with its server, see <a href="#workers">Cloudflare Workers</a>. A static build is a Worker of static assets only, with
      no code of its own. Cloudflare serves <code>docs/x.html</code> at{" "}
      <code>/docs/x</code> by default; <code>not_found_handling</code> answers any other path with <code>404.html</code>.
    </p>
    <Code title="wrangler.jsonc">{`
      {
        "name": "my-app",
        "compatibility_date": "2026-11-01",
        "assets": {
          "directory": "./dist",
          "not_found_handling": "404-page"
        }
      }
    `}</Code>
    <Code title="terminal">{`
      $ bunx fk build --static && bunx wrangler deploy
    `}</Code>
    <p>
      To publish each push instead, connect the repository in the Worker's settings (Builds), with <code>bunx fk build --static</code> as
      the build command and <code>bunx wrangler deploy</code> as the deploy command.
    </p>
    <h2 id="the-base">The base</h2>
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
  </>
);
