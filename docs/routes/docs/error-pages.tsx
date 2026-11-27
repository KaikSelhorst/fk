// /docs/error-pages: the Error pages guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="error-pages" Page={ErrorPages} />;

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
        <b>A navigation away</b> renders the next page as usual, once its data and code are in.
      </li>
    </ul>
    <h2>Setting a page's status</h2>
    <p>
      A page's status comes from its load, and only from there. A <code>&lt;Status&gt;</code> component inside <code>routes/</code> answers
      500, with a message that says where the status goes. <code>&lt;Status&gt;</code> is for{" "}
      <a href="/docs/own-server">your own server</a>.
    </p>
    <p>
      An app without <code>error.tsx</code> carries none of its code. Inside a page, an <code>ErrorBoundary</code> still catches what fails
      in one part of it (a chart, a widget): see <a href="/docs/control-flow">Control flow</a>.
    </p>
  </>
);
