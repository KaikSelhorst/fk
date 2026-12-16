// /docs/deploy/static: a site with no server, for any static host (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Build an fk app as a static site with fk build --static, for any host, and serve it under a base path.";

export default () => <GuidePage slug="deploy/static" description={description} Page={Static} />;

const Static = () => (
  <>
    <h1>Static sites</h1>
    <p>
      <code>fk build --static</code> writes the app as a folder of files that any static host serves: <a href="/docs/deploy/github-pages">GitHub</a>,{" "}
      <a href="/docs/deploy/gitlab-pages">GitLab</a> and <a href="/docs/deploy/codeberg-pages">Codeberg</a> Pages,{" "}
      <a href="/docs/deploy/vercel">Vercel</a>, <a href="/docs/deploy/cloudflare#static">Cloudflare</a>, Netlify, S3. Every page is a file, each route's data is the file a navigation asks for, and the error page is <code>404.html</code>. No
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
        is written, because GitHub Pages' Jekyll would leave out the data's <code>__fk/</code> folders. It lists what the build wrote, so
        the next build empties only a folder of fk's. There are no brotli or gzip copies: the host compresses.
      </li>
    </ul>
    <h2 id="the-base">The base</h2>
    <p>
      A site served under a path (<code>https://user.github.io/repo/</code>) is built with that path as its base:{" "}
      <code>fk build --static --base /repo/</code>. Each host's page says which.
    </p>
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
