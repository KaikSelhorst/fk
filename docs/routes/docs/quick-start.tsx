// /docs/quick-start: the Quick start guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "A first fk app: a routes/ folder where each file is a page, rendered on the server and hydrated in the browser, with nothing to configure.";

export default () => <GuidePage slug="quick-start" description={description} Page={QuickStart} />;

const QuickStart = () => (
  <>
    <h1>Quick start</h1>
    <p>
      fk runs on Bun. The recommended app is an app folder: a <code>routes/</code> folder at its root, each file a page, rendered on the
      server and hydrated in the browser, with nothing to configure. Start with it: it is the one setup with every feature (data, server
      functions, middleware, static builds, deploy).
    </p>
    <Code title="routes/index.tsx">{`
      export const load = () => db.posts(); // on the server only

      export default (p) => (
        <ul>
          <For each={p.data}>{(post) => <li>{post.title}</li>}</For>
        </ul>
      );
    `}</Code>
    <Code lang="sh">{`
      fk dev                             # in the folder with routes/: pages on the server, hot components
      fk build && bun dist/server.js     # production
    `}</Code>
    <p>
      Add pages as files (see <a href="/docs/file-routing">File
      routing</a>) and data with <code>load</code> (see <a href="/docs/data">Data</a>).
    </p>
    <h2>When an app folder does not fit</h2>
    <p>
      Two other entries exist, with less: no file routing, no <code>load</code>, no static build of pages. Use them only when the app
      cannot be a <code>routes/</code> folder. A single-page app (rendered in the browser only, a widget in a page made elsewhere) is an{" "}
      <code>index.html</code> and a module:
    </p>
    <Code lang="sh">{`
      fk dev index.html      # development server, hot components
      fk build index.html    # minified production build in dist/
    `}</Code>
    <p>An app whose server is written by hand (rendered on the server, its routing its own) is a server entry and a client entry:</p>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App";

      export default (request: Request) => renderToResponse(() => <App url={request.url} />, { request });
    `}</Code>
    <Code title="client.tsx">{`
      import { hydrate } from "fk";
      import { App } from "./App";

      hydrate(() => <App />);
    `}</Code>
    <Code lang="sh">{`
      fk dev server.tsx                           # rendered on the server, hot components
      fk build server.tsx && bun dist/server.js   # production
    `}</Code>
    <p>
      To add fk to a project and set up TypeScript and tests, see <a href="/docs/installation">Installation</a>.
    </p>
  </>
);
