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
      fk runs on Bun. An app is a <code>routes/</code> folder: each file a page, rendered on the server and hydrated in the browser, with
      nothing to configure.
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
    <p>A single-page app (rendered in the browser only) is an <code>index.html</code> and a module:</p>
    <Code lang="sh">{`
      fk dev index.html      # development server, hot components
      fk build index.html    # minified production build in dist/
    `}</Code>
    <p>Without routes/, a page rendered on the server is a server entry and a client entry:</p>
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
