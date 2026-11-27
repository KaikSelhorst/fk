// /docs/static-pages: the Static pages guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

export default () => <GuidePage slug="static-pages" Page={StaticPages} />;

const StaticPages = () => (
  <>
    <h1>Static pages</h1>
    <p>
      Some pages change with a deploy, not with each visitor: a post, an about page, the docs. <code>fk build</code> can render them once
      and write them to files. The server then sends the file instead of rendering the page on each request.
    </p>
    <h2>Making a page static</h2>
    <p>
      Export <code>paths = prerender()</code> from the route file. A page with parameters gives the list of its parameters.
    </p>
    <Code title="routes/about.tsx">{`
      import { prerender } from "fk/routes";

      export const paths = prerender(); // a page without parameters: its one path
      export default () => <h1>About</h1>;
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";

      export const paths = prerender<"/posts/[slug]">(async () => (await db.posts()).map((p) => ({ slug: p.slug })));

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (!post) return error({ message: "No such post" }, 404);
        return post;
      };

      export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
    `}</Code>
    <ul class="points">
      <li>
        <b>The list is typed</b> by the file's key: with <code>{"prerender<\"/posts/[slug]\">"}</code>, each item is{" "}
        <code>{"{ slug: string }"}</code>. The build checks it too, and an item without the page's parameters is an error.
      </li>
      <li>
        <b>The export is named <code>paths</code>.</b> Under another name the build would write nothing, and fk says so.
      </li>
      <li>
        <b>The build renders each path as a request would:</b> its middleware, its loads and its resources. It writes the HTML and the loads'
        data.
      </li>
    </ul>
    <p class="note">
      Measured: a page of 300 items serves twice the requests per second (10,456/s against 5,084), and sends 0.9 kB instead of 19. A
      browser that has the page gets a 304. 1,000 static pages build in 0.7 s.
    </p>
    <h2>Paths outside the list</h2>
    <p>
      A path that is not in the list is rendered on each request, like any page. A post published after the build is there before the next
      one, and a slug that does not exist is the load's 404. <code>fk dev</code> renders every page, and says once which path is outside a
      list.
    </p>
    <p>
      For a closed set, <code>{"{ only: true }"}</code> makes the list every path there is: any other is a 404.
    </p>
    <Code title="routes/[lang]/about.tsx">{`
      // these three and no other: /fr/about is a 404, not a render
      export const paths = prerender<"/[lang]/about">([{ lang: "en" }, { lang: "pt" }, { lang: "es" }], { only: true });
    `}</Code>
    <h2>What runs when</h2>
    <p>
      The build renders the page once. What <code>load</code> and <code>resource()</code> fetch is in the file, the same for everyone. The
      build has no visitor: no cookies and no query string.
    </p>
    <p>
      <code>onMount</code>, <code>effect()</code> and a resource created in the browser run on each visit. That is how a static page keeps
      something live:
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export default (p: PageProps<typeof load>) => {
        // the likes, fetched in the browser on each visit (a server function)
        const likes = resource(() => p.data.slug, countLikes);
        return (
          <article>
            <h1>{p.data.title}</h1>
            <p>{likes.value ?? "…"} likes</p>
          </article>
        );
      };
    `}</Code>
    <p>
      A navigation reads the page's data from the file the build wrote, with the same request as before. A form's result (
      <a href="/docs/forms">
        <code>formResult</code>
      </a>
      ) renders the page again for that visitor.
    </p>
    <h2>Middleware and guards</h2>
    <p>
      The server sends a static page after the middleware of its folders, so <code>onResponse</code> headers and guards still hold. A page
      behind a guard cannot be static: the build renders it with no user, and a middleware that answers then (a redirect to the login, a
      401) stops the build. Otherwise the file would be a page anyone could get.
    </p>
    <h2>When the data changes</h2>
    <p>
      fk never renews a static page by itself: there is no regeneration on a timer. For data that changes more often, choose one:
    </p>
    <ul class="points">
      <li>
        <b>Build again</b> when it changes, from a CMS's webhook.
      </li>
      <li>
        <b>Render it on each request,</b> and let a CDN keep it with a <code>Cache-Control</code> header that a middleware sets:
      </li>
    </ul>
    <Code title="routes/posts/middleware.ts">{`
      // kept by a CDN for 5 minutes, then served stale while it renews
      export default ({ onResponse }: MiddlewareArgs<"/posts/middleware">) => {
        onResponse((response) => response.headers.set("cache-control", "public, s-maxage=300, stale-while-revalidate=3600"));
      };
    `}</Code>
    <p>
      With <code>fk build --static</code>, every page is static and no server runs: see <a href="/docs/deploy">Deploy</a>.
    </p>
  </>
);
