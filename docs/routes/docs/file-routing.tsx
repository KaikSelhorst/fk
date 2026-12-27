// /docs/file-routing: the File routing guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { NavigationFlow } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "File-based routing in fk: each file in routes/ is a page or an endpoint, with layouts, parameters and nested folders.";

export default () => <GuidePage slug="file-routing" description={description} Page={FileRouting} />;

const FileRouting = () => (
  <>
    <h1>File routing</h1>
    <p>
      In a <code>routes/</code> folder each file is a page (or an endpoint, see <a href="/docs/api-routes">API routes</a>), and{" "}
      <code>fk dev</code> / <code>fk build</code> make the server and the client from it.
    </p>
    <table>
      <thead>
        <tr>
          <th>file</th>
          <th>route</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>routes/index.tsx</code>
          </td>
          <td>
            <code>/</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/about.tsx</code>
          </td>
          <td>
            <code>/about</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/posts/[slug].tsx</code>
          </td>
          <td>
            <code>/posts/signals</code>, <code>/posts/hello</code>…
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/docs/[...path].tsx</code>
          </td>
          <td>
            <code>/docs/a</code>, <code>/docs/a/b</code>…: the rest of the path, a page of its own
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/posts/[slug].json.ts</code>
          </td>
          <td>
            <code>/posts/signals.json</code>…: a parameter with an extension after it, the value without it (<code>slug</code> is{" "}
            <code>"signals"</code>). Before <code>[slug]</code> beside it, which keeps every other path
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/layout.tsx</code>
          </td>
          <td>a layout (a reserved name): wraps its folder's pages</td>
        </tr>
        <tr>
          <td>
            <code>routes/error.tsx</code>
          </td>
          <td>
            the error page (a reserved name): what shows when a route below fails, or no page takes the path. See{" "}
            <a href="/docs/error-pages">Error pages</a>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/api/likes.ts</code>
          </td>
          <td>an endpoint: no default export, <code>GET</code>, <code>POST</code>…</td>
        </tr>
        <tr>
          <td>
            <code>routes/api/[...rest].ts</code>
          </td>
          <td>a router mounted: exports <code>fetch</code>, gets the rest of <code>/api</code></td>
        </tr>
      </tbody>
    </table>
    <Code title="routes/docs/[...path].tsx">{`
      // /docs/guides/install: path is "guides/install", the rest of the path as one string
      export const load = ({ params }: LoadArgs<"/docs/[...path]">) => docs.page(params.path.split("/"));
    `}</Code>
    <p>
      A parameter is the whole name, <code>[name]</code> or <code>[...name]</code>, with an extension after it or not: an endpoint that
      answers a page's data in another form (JSON, a feed, Markdown) is named as that page with its extension. Any other name with a{" "}
      <code>[</code> (<code>post-[slug].tsx</code>, a folder <code>[id].json/</code>) is an error that says so.
    </p>
    <Code title="routes/docs/[...path].md.ts">{`
      // /docs/guides/install.md: path is "guides/install"; /docs/guides/install is still the page's
      export const GET = async ({ params }: LoadArgs<"/docs/[...path].md">) =>
        new Response(await docs.markdown(params.path), { headers: { "content-type": "text/markdown; charset=utf-8" } });
    `}</Code>
    <p>
      A page or a layout may export <code>load</code>. It runs on the server only: the browser's build drops it, with the constants and imports only it uses
      (a database, a secret). Its result is the component's <code>data</code>.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import type { LoadArgs, PageProps } from "fk/routes";
      import { db } from "../../lib/db";

      // the file's own key types its parameters: see Typed routes
      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);

      export default (p: PageProps<typeof load>) => (
        <article>
          <title>{p.data.title}</title>
          <h1>{p.data.title}</h1>
        </article>
      );
    `}</Code>
    <ul class="points">
      <li>
        <b>On the server</b> the page waits for its data and sends it with the page: hydration does not load it again.
      </li>
      <li>
        <b>A navigation</b> fetches the next route's data and code, and keeps the page it leaves until both are there: one request per route
        and visit. The pointer over a link loads the route's code. The mouse resting on it (65 ms), or pressing it, asks for the data
        before the click, read as it arrives, so the click shows the page in its own task: on a slow 4G network (CPU 4×), click to page shown
        goes from 77 to 5 ms (SolidStart: 7). An answer no click takes within 3 s is dropped: nothing is kept for later.
      </li>
    </ul>
    <NavigationFlow />
    <ul class="points">
      <li>
        <b>A layout's load</b> runs again only when its folder's part of the path changes (the site's root layout: once).
      </li>
      <li>
        <b>A layout's data, below it,</b> by the layout file's key. In any component of a page under it,{" "}
        <code>layoutData("/posts/layout")</code> is a signal of the same data, with no second request. In a page's load,{" "}
        <code>await parent("/posts/layout")</code> gives it: the layout's load runs once for the request, and a redirect it gives is the
        page's too. Both are typed by the layout's load.
      </li>
      <li>
        <b>A layout's load does not guard the pages under it.</b> A navigation asks for each route's data on its own, as Remix and
        SvelteKit do: a page's data request runs the page's load only. Guard a folder with its <a href="/docs/middleware">middleware</a>. A data request names
        only a file that renders its path.
      </li>
      <li>
        <b>A redirect returned</b> is the answer instead of the page: <code>return redirect("/login")</code> sends a 302 when the page
        is opened, and in a navigation the router goes there.
      </li>
      <li>
        <b>A failure shows the nearest error page.</b> <code>return error({"{ message: \"No such post\" }"}, 404)</code> answers with that
        status, and the folder's <code>error.tsx</code> shows inside the layouts around it. It works the same when the page is opened and
        in a navigation. An <code>Error</code> thrown is a 500, with its message in the server's log. A load that failed fails its page,
        even if the page never reads <code>data</code>. See <a href="/docs/error-pages">Error pages</a>.
      </li>
      <li id="return-or-throw">
        <b>Returned, or thrown from a helper.</b> <code>redirect()</code> and <code>error()</code> are <code>Response</code>s: in the
        load itself (or a middleware, an endpoint, a server function), return them, as any answer: TypeScript sees them, and a
        page's <code>data</code> leaves them out. A function it calls throws them instead: returned there, a redirect would only
        go back to the load. Thrown, fk answers with them the same, but TypeScript does not type what a function throws.
      </li>
    </ul>
    <Code title="lib/auth.ts">{`
      // a helper many loads call: it throws, so the load that called it stops
      export const requireUser = () => {
        const user = locals().user;
        if (!user) throw redirect("/login");
        return user;
      };
    `}</Code>
    <Code title="routes/account.tsx">{`
      // the load returns its own answers, the helper's are thrown
      export const load = async () => {
        const account = await db.account(requireUser().id);
        if (!account) return error({ message: "No account" }, 404);
        return account;
      };
    `}</Code>
    <h2>Layouts</h2>
    <p>
      A <code>layout.tsx</code> wraps every page of its folder and the folders below, around its <code>children</code>: the site's frame in{" "}
      <code>routes/</code>, a section's in a folder. Layouts nest; navigating between two pages of a folder keeps its layout as it is (its
      state, its scroll), only the page changes.
    </p>
    <Code title="routes/layout.tsx">{`
      import "./global.css";

      export default (p: PageProps) => (
        <>
          <header><a href="/">Blog</a> <a href="/posts">Posts</a></header>
          <main>{p.children}</main>
        </>
      );
    `}</Code>
    <Code title="routes/posts/layout.tsx">{`
      // the section's frame and data: loaded once while the reader stays under /posts
      export const load = () => db.categories();

      export default (p: PageProps<typeof load>) => (
        <div class="with-aside">
          <aside>
            {p.data.map((c) => <a href={\`/posts?category=\${c.slug}\`}>{c.name}</a>)}
          </aside>
          {p.children}
        </div>
      );
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { layoutData, redirect, type LoadArgs, type PageProps } from "fk/routes";

      export const load = async ({ params, parent }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (post?.movedTo) return redirect(\`/posts/\${post.movedTo}\`);  // returned: the answer, typed
        const categories = await parent("/posts/layout");                // the layout's data: its load ran once
        return { post, category: categories.find((c) => c.slug === post?.category) };
      };

      // any component under the layout, however deep: the same data, no request
      const Breadcrumb = () => {
        const categories = layoutData("/posts/layout");
        return <nav>{categories.value.length} categories</nav>;
      };
    `}</Code>
    <h2 id="where-a-pages-data-goes">Where a page's data goes</h2>
    <p>
      The data a page needs to show itself goes in its <code>load</code>. What it fetches after it shows (a search as you type, more items,
      a refresh) is a <code>resource</code> calling a <a href="/docs/server-functions">server function</a>. Both render on the server on the
      first visit; a navigation tells them apart:
    </p>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>
            <code>load</code>
          </th>
          <th>
            <code>resource(() =&gt; serverFn())</code> in the page
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>asked for</td>
          <td>when the mouse rests on the link, before the click</td>
          <td>once the page shows, after the click</td>
        </tr>
        <tr>
          <td>the page while it comes</td>
          <td>the page it leaves stays until it is there</td>
          <td>the new page, with its loading state</td>
        </tr>
        <tr>
          <td>its failure</td>
          <td>the error page, with its status</td>
          <td>
            the resource's <code>error</code>
          </td>
        </tr>
        <tr>
          <td>in a static page</td>
          <td>written into the file</td>
          <td>fetched by the browser</td>
        </tr>
      </tbody>
    </table>
    <Code title="routes/search.tsx">{`
      import { resource, signal } from "fk";
      import { search } from "../lib/search"; // a server function

      export const load = () => db.popularQueries(); // what the page needs to show: before the click

      export default (p: PageProps<typeof load>) => {
        const query = signal("");
        const results = resource(() => query.value, (q) => (q ? search(q) : [])); // after it shows: as the reader types
        return (
          <>
            <input placeholder={p.data[0]} onInput={(e) => (query.value = e.currentTarget.value)} />
            {results.loading ? <p>Searching…</p> : <ul>{results.value?.map((r) => <li>{r.title}</li>)}</ul>}
          </>
        );
      };
    `}</Code>
    <p>
      In <code>fk dev</code>, a server function called while a page renders on the server, not from a load, is said once in the terminal:
      if it is the page's own data, move the call into the <code>load</code>.
    </p>
    <p>
      A page whose content changes with a deploy, not with each visitor, can be written to files by the build:{" "}
      <code>export const paths = prerender(…)</code> beside its <code>load</code>, see <a href="/docs/static-pages">Static pages</a>.
    </p>
    <p>
      To check something once for a whole folder (a signed-in user, a header) before its pages, their data and its endpoints, see{" "}
      <a href="/docs/middleware">Middleware</a>.
    </p>
    <p>
      How a page reaches the browser: <a href="/docs/server">Server rendering</a>. Links between pages and the location:{" "}
      <a href="/docs/navigation">Navigation</a>. A file with no default export is an endpoint instead: see{" "}
      <a href="/docs/api-routes">API routes</a>.
    </p>
  </>
);
