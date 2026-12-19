// /docs/deploy: the Deploy guides' overview (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app: a Bun server in a container, a Cloudflare Worker, or a static site for any host.";

export default () => <GuidePage slug="deploy" description={description} Page={Deploy} />;

const Deploy = () => (
  <>
    <h1>Deploy</h1>
    <p>
      An fk app ships one of two ways. <code>fk build</code> makes a server, for a machine that runs Bun (or, with{" "}
      <code>--target cloudflare</code>, for Cloudflare's Workers). <code>fk build --static</code> makes a folder of files, for any static
      host, when every page is known when it builds. Each host has a page of its own:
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
          <td>
            <a href="/docs/deploy/docker">Docker</a>: <a href="/docs/deploy/fly">Fly.io</a>, <a href="/docs/deploy/railway">Railway</a>,{" "}
            <a href="/docs/deploy/render">Render</a>, any machine with Bun
          </td>
          <td>
            <code>fk build</code>
          </td>
          <td>
            the server, <code>bun dist/server.js</code> (or <a href="/docs/deploy/docker#executable">one executable</a>,{" "}
            <code>--compile</code>): every feature
          </td>
        </tr>
        <tr>
          <td>
            <a href="/docs/deploy/cloudflare">Cloudflare Workers</a>
          </td>
          <td>
            <code>fk build --target cloudflare</code>
          </td>
          <td>a Worker, on Cloudflare's runtime: every feature but Bun's own APIs</td>
        </tr>
        <tr>
          <td>
            <a href="/docs/deploy/static">Any static host</a>: <a href="/docs/deploy/github-pages">GitHub Pages</a>,{" "}
            <a href="/docs/deploy/gitlab-pages">GitLab Pages</a>, <a href="/docs/deploy/codeberg-pages">Codeberg Pages</a>,{" "}
            <a href="/docs/deploy/vercel">Vercel</a>, <a href="/docs/deploy/cloudflare#static">Cloudflare</a>
          </td>
          <td>
            <code>fk build --static</code>
          </td>
          <td>files only: no server functions, WebSockets or sessions; an endpoint's GET is a file</td>
        </tr>
      </tbody>
    </table>
    <p>
      Bun's own server is the first choice: it runs every feature, and it is the one the <a href="/benchmarks">benchmarks</a> measure.
    </p>
  </>
);
