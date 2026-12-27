// /docs/own-server: the Your own server guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Render fk pages from a server of your own: a server entry exporting a fetch handler and a client entry that hydrates.";

export default () => <GuidePage slug="own-server" description={description} Page={OwnServer} />;

const OwnServer = () => (
  <>
    <h1>Your own server</h1>
    <p>
      Without <code>routes/</code>, a page rendered on the server is a server entry, exporting a <code>fetch</code> handler, and a client
      entry that hydrates. <code>fk dev server.tsx</code> and <code>fk build server.tsx</code> make both (see{" "}
      <a href="/docs/quick-start">Quick start</a>); what it renders is described in <a href="/docs/server">Server rendering</a>.
    </p>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App"; // its <Router url={props.url}> renders the request's path

      export default (request: Request) => renderToResponse(() => <App url={request.url} />, { request });
    `}</Code>
    <p>
      <code>renderToResponse</code> writes the whole document, with the client's script and <a href="/docs/styles">stylesheet</a> in it.
      Its options change that: <code>stream: false</code>, <code>head</code>, <code>lang</code>, <code>headers</code>, <code>client</code>,{" "}
      <code>styles</code>, <code>prefix</code>, <code>suffix</code>, and <code>nonce</code> (a Content-Security-Policy's, for the scripts
      of a streamed page: a new one for each request). <code>renderToString</code> and{" "}
      <code>renderToStream</code> give the app's markup alone, to place yourself. <code>renderToResponse</code> also answers the calls
      to <a href="/docs/server-functions">server functions</a>.
    </p>
    <h2>The app, both sides</h2>
    <Code title="App.tsx">{`
      import { Navigate, Route, Router } from "fk/router";

      // on the server: the request's URL, and a <Navigate> there becomes a 302 (a Response thrown is sent in place of the page)
      // in the browser: no url, the location
      export const App = (p: { url?: string }) => (
        <Router url={p.url} onRedirect={(href) => { throw new Response(null, { status: 302, headers: { location: href } }); }}>
          <Route path="/" component={Home} />
          <Route path="/old-home" component={() => <Navigate href="/" />} />
          <Route path="/[...rest]" component={NotFound} />   {/* its <Status code={404} /> sets the response's */}
        </Router>
      );
    `}</Code>
    <Code title="client.tsx">{`
      import { hydrate } from "fk";
      import { App } from "./App";

      hydrate(() => <App />); // takes over the server's nodes
    `}</Code>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App";

      export default (request: Request) =>
        renderToResponse(() => <App url={request.url} />, {
          request,                                   // and the calls to server functions answered
          lang: "en",
          head: '<link rel="icon" href="/icon.svg">',
          headers: { "cache-control": "no-store" },
        });
    `}</Code>
    <h2>Inside a server you have</h2>
    <p>
      <code>renderToString</code> gives the app's markup alone, for a page an existing server writes around it (a Hono route, an Express
      template):
    </p>
    <Code>{`
      import { renderToString } from "fk/server";

      app.get("/widgets/:id", async (c) => {
        const html = await renderToString(() => <Widget id={c.req.param("id")} />);
        return c.html(\`<!doctype html><title>Widget</title><div id="w">\${html}</div><script type="module" src="/widget.js"></script>\`);
      });
    `}</Code>
    <p>
      Without the CLI, compile the server's modules with the plugin's <code>ssr</code> option: <code>preload = ["fk/ssr-plugin"]</code> in{" "}
      <code>bunfig.toml</code>, or <code>{"Bun.build({ plugins: [fk({ ssr: true })] })"}</code>.
    </p>
  </>
);
