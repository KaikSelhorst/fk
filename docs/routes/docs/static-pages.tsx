// /docs/static-pages: the Static pages guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Prerender pages that change with a deploy, not with each visitor: fk build writes them to files, and the sitemap lists them.";

export default () => <GuidePage slug="static-pages" description={description} Page={StaticPages} />;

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
        <code>{"{ slug: string }"}</code>. The build checks it too, and an item without the page's parameters is an error. So is one that
        makes a <code>.</code> or <code>..</code> part (<code>{'{ rest: "../x" }'}</code>, a slug from a CMS): its file would be written out of
        the build's folder.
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
      export const paths = prerender<"/[lang]/about">(() => [{ lang: "en" }, { lang: "pt" }, { lang: "es" }], { only: true });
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
      The build waits for what a <code>Suspense</code> loads: the file has its content in place, not its fallback.
    </p>
    <p>
      A navigation reads the page's data from the file the build wrote, with the same request as before. A form's result (
      <a href="/docs/forms">
        <code>formResult</code>
      </a>
      ) renders the page again for that visitor.
    </p>
    <h2>Endpoints written once</h2>
    <p>
      An endpoint whose answer changes with a deploy (a sitemap, a feed, a search index) exports <code>paths</code> too. The build runs
      its <code>GET</code> once per path and writes the answer with its headers (its content type, a <code>Cache-Control</code> of its own).
      The server sends that file after the endpoint's middleware, with an ETag, so a client that has it gets a 304. Its other methods run
      as always.
    </p>
    <Code title="routes/feed/[lang].ts">{`
      import { prerender, type HandlerArgs } from "fk/routes";

      export const paths = prerender<"/feed/[lang]">(() => [{ lang: "en" }, { lang: "pt" }], { only: true });

      export const GET = async ({ params }: HandlerArgs<"/feed/[lang]">) => (await db.posts(params.lang)).map((p) => ({ title: p.title, slug: p.slug }));
    `}</Code>
    <p>
      The list is typed by the endpoint's key, and <code>{"{ only: true }"}</code> works as for a page: <code>/feed/fr</code> is a 404. An
      endpoint that does not answer 200 to the build's GET stops the build. With <code>fk build --static</code>, every endpoint's GET is a
      file, with or without <code>paths</code>.
    </p>
    <h2 id="sitemap">A sitemap</h2>
    <p>
      <code>sitemap()</code> answers the XML search engines read, from the pages fk already knows: every page without parameters, and each
      path a <code>prerender()</code> list gives. Give it the site's origin. fk adds the deploy base (<code>--base</code>), escapes each
      URL, and with locales lists each page once per locale, with the others as its alternates.
    </p>
    <Code title="routes/sitemap.xml.ts">{`
      import { sitemap } from "fk/routes";

      export const GET = () => sitemap("https://acme.com");
    `}</Code>
    <p>
      With <code>fk build --static</code>, it is written as <code>sitemap.xml</code>. With a server, it is made on each request, so what
      you add to it is there at once. To write it once at the build instead, as an endpoint above, add <code>export const paths = prerender()</code>:
      it changes only with the next build.
    </p>
    <p>
      For pages only the app knows, such as posts read from a database on each request, add them to <code>pages()</code>, the list
      <code>sitemap()</code> uses by default. An entry is a path, or <code>{"{ path, lastmod }"}</code>:
    </p>
    <Code title="routes/sitemap.xml.ts">{`
      import { pages, sitemap } from "fk/routes";

      // run on each request: a new post is there at once
      export const GET = async () => {
        const posts = (await db.posts()).map((p) => ({ path: \`/posts/\${p.slug}\`, lastmod: p.updated }));
        return sitemap("https://acme.com", [...(await pages()), ...posts]);
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Each path is typed</b> by the app's pages: <code>"/abuot"</code> or a key such as <code>"/posts/[slug]"</code> is a type error
        that lists the pages, and <code>{"`/posts/${slug}`"}</code> or a string read from a database goes.
      </li>
      <li>
        <b>Pages that should not be indexed are left out,</b> read from their own file, the same with a server and without: a page whose
        JSX has <code>{'<meta name="robots" content="noindex" />'}</code>, and a page whose load only redirects (
        <code>{"export const load = () => redirect(\"/new\")"}</code>).
      </li>
      <li>
        <b>Pages behind a guard are left out.</b> fk runs a page's middleware once per path, as a search engine would ask (a GET with no
        cookie). If it answers, with a redirect to the login or a 401, the page is not listed. A static build already refuses such a page.
        The built server keeps the answers for an hour, whoever asks for the sitemap, so a guard that changes its mind shows there later.
        Written at the build (<code>paths</code>, above), they are asked once, then.
      </li>
      <li>
        <b>What fk cannot read in the page's file is checked.</b> If the meta comes from a layout or a component, or the redirect depends on
        the request, a static build that lists the page stops and says how to fix it. With a server, <code>fk dev</code> warns about a listed
        page it rendered with that meta or saw redirect, naming the page's file.
      </li>
      <li>
        <b>A sitemap holds 50,000 URLs at most.</b> Past that, <code>sitemap()</code> is an error: split the list across several endpoints.
        Name the sitemap in <code>public/robots.txt</code> (<code>Sitemap: https://acme.com/sitemap.xml</code>).
      </li>
    </ul>
    <p class="note">
      Measured: 50,000 URLs in 3.4–4.1 ms, against 5.4–6.1 ms for Next's own sitemap code, which does not escape <code>&amp;</code>. It
      adds 0 B to the browser, and 1 kB gzip to a server that uses it. In production, fk answers more sitemap requests than Next.js and Nuxt
      in every case measured (see <a href="/benchmarks">Benchmarks</a>).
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
      With <code>fk build --static</code>, every page is static and no server runs: see <a href="/docs/deploy/static">Static sites</a>.
    </p>
  </>
);
