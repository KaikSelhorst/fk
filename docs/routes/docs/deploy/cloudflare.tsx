// /docs/deploy/cloudflare: deploying to Cloudflare, as a Worker or a static site (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app to Cloudflare Workers with fk build --target cloudflare: server rendering, sessions and WebSockets in Durable Objects.";

export default () => <GuidePage slug="deploy/cloudflare" description={description} Page={Cloudflare} />;

const Cloudflare = () => (
  <>
    <h1>Cloudflare</h1>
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
    <h2 id="static">A static site</h2>
    <p>
      A static build (<a href="/docs/deploy/static">--static</a>) is a Worker of static assets only, with no code of its own. Cloudflare serves <code>docs/x.html</code> at{" "}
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
  </>
);
