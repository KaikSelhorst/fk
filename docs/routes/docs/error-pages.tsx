// /docs/error-pages: the Error pages guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "error.tsx shows when a route below it fails, inside the layouts around it, with the response's status, on a first load and in a navigation.";

export default () => <GuidePage slug="error-pages" description={description} Page={ErrorPages} />;

const ErrorPages = () => (
  <>
    <h1>Error pages</h1>
    <p>
      An <code>error.tsx</code> in a folder is what shows when a route below it fails. It renders in place of what failed, inside the
      layouts around it, with the response's status. It works the same when the page is opened and in a navigation.
    </p>
    <h2>What counts as a failure</h2>
    <ul class="points">
      <li>
        A load that returns or throws <code>error(body, status)</code>.
      </li>
      <li>
        An <code>Error</code> thrown: a 500, with its message in the server's log.
      </li>
      <li>A path that no page takes: a 404.</li>
    </ul>
    <Code title="routes/posts/[slug].tsx">{`
      import { error, type LoadArgs, type PageProps } from "fk/routes";

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (!post) return error({ message: "No such post" }, 404);
        return post;
      };

      export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
    `}</Code>
    <h2>The error page</h2>
    <p>
      Its props are <code>status</code> and <code>body</code>, what <code>error()</code> was given. <code>body</code> is{" "}
      <code>undefined</code> for a path's 404 and for an <code>Error</code>. An error page has no load of its own, but it can read its
      layouts' data with <code>layoutData</code>.
    </p>
    <Code title="routes/error.tsx">{`
      import type { ErrorProps } from "fk/routes";

      export default ({ status, body }: ErrorProps<{ message: string }>) => (
        <>
          <title>{status === 404 ? "Not found" : "Error"}</title>
          <h1>{status === 404 ? (body?.message ?? "Page not found") : "Something went wrong"}</h1>
        </>
      );
    `}</Code>
    <h2>Which one shows</h2>
    <p>
      The nearest one above what failed. <code>routes/admin/error.tsx</code> shows what fails under <code>/admin</code>, inside the admin
      layout. The rest of the site gets <code>routes/error.tsx</code>.
    </p>
    <Code title="routes/admin/error.tsx">{`
      import { layoutData, type ErrorProps } from "fk/routes";

      // under /admin, inside its layout: the admin's menu stays, the failure takes the page's place
      export default ({ status, body }: ErrorProps<{ message: string }>) => {
        const admin = layoutData("/admin/layout"); // the layout's data: it ran
        if (status === 403) return <p>{admin.value.name}, your role cannot open this page.</p>;
        if (status === 404) return <p>{body?.message ?? "No such page under /admin."}</p>;
        return <p>Something failed. It is in the server's log; try again in a moment.</p>; // a 500: no message shown
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Only inside layouts that ran.</b> When a layout's load fails, that layout is not rendered, nor any below it. The error page
        above it shows the failure.
      </li>
      <li>
        <b>A middleware that refuses the request</b> (a 401) guards its folder's layout too. The error page above the folder shows it, so
        the layout's data never reaches the page.
      </li>
      <li>
        <b>No error page</b> above what failed: the server answers a plain page with the status, and a navigation loads it. It never shows
        the load's JSON.
      </li>
      <li>
        <b>A failure under a <code>&lt;Suspense&gt;</code></b>, once the page has started streaming, shows the same error page: it takes the
        place of what was sent, in the same response. The status was sent already, a 200. A load that fails with nothing to wait for (
        <code>error()</code> before any <code>await</code>) still gives the page its status, and a crawler, which gets the page whole, always
        gets it. For a page whose 404 matters to every client, load what decides it outside any <code>Suspense</code>.
      </li>
      <li>
        <b>A navigation away</b> renders the next page as usual, once its data and code are in.
      </li>
    </ul>
    <h2>Setting a page's status</h2>
    <p>
      A page's status comes from its load, and only from there. A <code>&lt;Status&gt;</code> component inside <code>routes/</code> answers
      500, with a message that says where the status goes. <code>&lt;Status&gt;</code> is for{" "}
      <a href="/docs/own-server">your own server</a>.
    </p>
    <h2 id="in-development">In fk dev</h2>
    <p>
      When the server fails in <code>fk dev</code>, the browser shows why, over the page: fk's message, the file and line, the code around it,
      and the stack with the app's own frames first. It covers a page's load or render, a middleware, a navigation's data, a server
      function, an endpoint the page fetched, and a file saved with an error (the last code that loaded keeps answering until a save loads).
      Esc closes it, and the next save that loads takes it away. The error page still renders under it, as it will in production; at that
      save the page that failed is tried again and shows in its place, the layouts around it keeping their state (with no error page, the
      page is loaded again).
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export const load = () => {
        throw new Error("the database is down");
      };
      // fk dev: "Server error · GET /posts/x", the message,
      // routes/posts/[slug].tsx:2 with its lines, the stack
    `}</Code>
    <p>
      It also names an element where HTML does not keep it, when it gets there through a component: a <code>{"<Card>"}</code> that is
      a <code>{"<div>"}</code>, in a <code>{"<p>"}</code>. The browser's parser would build another page than the one written, one that fk
      cannot take over. (In one file, the build refuses it.)
    </p>
    <p>
      Errors in the browser (an effect, an event handler) and a file the browser's bundle cannot build show Bun's own overlay. None of it is
      in a build: <code>fk build</code>'s server and pages carry 0 B of it.
    </p>
    <p>
      The terminal gets the same: a server error as the overlay has it, each request on a line, and what the browser logs, warns and throws,
      with the app's file and line (not the bundle's). Whoever reads only the terminal, an AI assistant included, sees what failed and where;
      an assistant can also ask <code>fk dev</code> for them (see <a href="/docs/ai/debugging">Debugging with an assistant</a>).
    </p>
    <Code title="fk dev" lang="text">{`
      · GET / 200 8.3 ms
      [browser] warn the list has two items with the key "a"
        at routes/index.tsx:9:13
      ✖ Browser error · /
        Cannot read properties of undefined (reading 'name')
        routes/index.tsx:16:40
        > 16 │   return <p>{user.name}</p>;
      ✖ Server error · GET /posts/x
        the database is down
        routes/posts/[slug].tsx:2:9
        > 2 │   throw new Error("the database is down");
        at load (routes/posts/[slug].tsx:2:9)
      · GET /posts/x 500 1.4 ms
    `}</Code>
    <p>
      An app without <code>error.tsx</code> carries none of its code. Inside a page, an <code>ErrorBoundary</code> still catches what fails
      in one part of it (a chart, a widget): see <a href="/docs/control-flow">Control flow</a>.
    </p>
    <p>
      One that a layout puts around its children takes an <code>Error</code> thrown by a load below it, before any error page: the page is a
      200 with the fallback. The browser keeps the text the server sent; the error it gives the fallback is a generic one, since the
      server's stays in the server's log. So show its message as text: in an attribute, a field's value or
      a <code>&lt;title&gt;</code>, or to choose what to show, the browser has the generic one's. <code>reset</code> asks for the data again,
      and a navigation to another page of the layout (or another parameter or query) shows it in place of the fallback, once its data and
      code are in.
    </p>
  </>
);
