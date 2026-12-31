// /docs/navigation: the Navigation guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Links, navigate(), the location and its parameters in fk, the same with routes/ or with a router of your own.";

export default () => <GuidePage slug="navigation" description={description} Page={Navigation} />;

const Navigation = () => (
  <>
    <h1>Navigation</h1>
    <p>
      Links and the location, the same with <code>routes/</code> or with a <a href="/docs/router">router of your own</a>.{" "}
      <code>fk/router</code> is its own entry point: apps that do not import it carry none of it.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { href, match, navigate, params } from "fk/router";

      export default () => {
        const p = params<"/posts/[slug]">(); // { slug: string }
        const posts = match("/posts", false); // every page under /posts
        return (
          <>
            <nav>
              <a href="/">Home</a> {/* aria-current="page" while on / */}
              <a href="/posts" class={{ active: posts.value }}>Posts</a>
            </nav>
            <h1>{p.value.slug}</h1>
            <a href={href("/posts/[slug]", { params: { slug: "hello" } })}>Next</a>
            <button onClick={() => navigate("/")}>Home</button>
          </>
        );
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Links.</b> A link is an <code>&lt;a href&gt;</code>: it navigates without a page load. For a page's key with its parameters, use{" "}
        <code>{'href("/posts/[slug]", { params: { slug } })'}</code>. It is checked by the <a href="/docs/typed-routes">routes' types</a> and
        adds the router's base. A link outside the Router writes the base out, as its real URL.
      </li>
      <li>
        <b>The current page.</b> The router gives the link to the page shown <code>aria-current="page"</code>, on the server too: style it
        with <code>{'a[aria-current="page"]'}</code>. A section, active on every page under it, reads <code>{'match("/posts", false)'}</code>{" "}
        in its <code>class</code>. A link whose <code>href</code> changes is checked again at once.
      </li>
      <li>
        <b>Ahead of the click.</b> The pointer over a link loads the route's code; a lazy route keeps the page it leaves until it has loaded.
      </li>
      <li>
        <b>The scroll.</b> A navigation goes to the top, or to the <code>#hash</code> target; <code>scroll: false</code> keeps it. Back
        and forward put each page where the reader left it, once that page is drawn (a long page from a short one too).
      </li>
    </ul>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>navigate(to, {"{ params, replace, state, scroll }"})</code>
          </td>
          <td>
            goes to a path of the app, or a page's key with its <code>params</code>; <code>&lt;Navigate href&gt;</code> does it when rendered (a
            redirect; with file routing, in the browser: on the server, a page's load throws <code>redirect()</code>)
          </td>
        </tr>
        <tr>
          <td>
            <code>{"href(key, { params })"}</code>
          </td>
          <td>
            a page's path from its key: <code>{'href("/posts/[slug]", { params: { slug } })'}</code> is <code>/posts/signals</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>params()</code>, <code>url()</code>
          </td>
          <td>the route's parameters and the location (with the history entry's <code>state</code>), as signals</td>
        </tr>
        <tr>
          <td>
            <code>search()</code>, <code>{"setSearch({ q })"}</code>
          </td>
          <td>
            the query string as a signal, and a change to some of its keys (<code>null</code> removes one)
          </td>
        </tr>
        <tr>
          <td>
            <code>match(path, end?)</code>
          </td>
          <td>the parameters when the location matches <code>path</code>, else <code>null</code></td>
        </tr>
        <tr>
          <td>
            <code>navigating()</code>
          </td>
          <td>true while the next route loads: for a progress bar</td>
        </tr>
      </tbody>
    </table>
    <h2>The query string as state</h2>
    <p>
      Filters, a tab, a page number: kept in the URL, they survive a reload and can be shared. <code>search()</code> reads them as a
      signal. <code>setSearch()</code> changes some keys and keeps the others; <code>null</code> or <code>false</code> removes one. With{" "}
      <code>replace</code>, the back button goes through real pages, not every keystroke.
    </p>
    <Code title="routes/products.tsx">{`
      import { search, setSearch } from "fk/router";

      export default () => {
        const q = search<"q" | "sort" | "page">();   // /products?q=chair&sort=price
        return (
          <>
            <input value={q.value.q ?? ""} onInput={(e) => setSearch({ q: e.currentTarget.value || null, page: null }, { replace: true })} />
            <select value={q.value.sort ?? "new"} onChange={(e) => setSearch({ sort: e.currentTarget.value })}>
              <option value="new">Newest</option>
              <option value="price">Price</option>
            </select>
            <button onClick={() => setSearch({ page: Number(q.value.page ?? 1) + 1 })}>Next page</button>
          </>
        );
      };
    `}</Code>
    <h2>Navigating from code</h2>
    <p>
      <code>navigate()</code> after an action (a saved form, a deleted item): to a path, or a page's key with its parameters, typed.{" "}
      <code>state</code> travels with the history entry, not in the URL; <code>scroll: false</code> stays where the reader is.
    </p>
    <Code>{`
      import { navigate, url } from "fk/router";

      const { data, error } = await save(draft);
      if (error === undefined) navigate("/posts/[slug]", { params: { slug: data.slug }, state: { justSaved: true } });

      // on the post's page: the state of the entry it was reached with
      const justSaved = () => (url().value.state as { justSaved?: boolean } | undefined)?.justSaved;
      {justSaved() && <p class="notice">Saved.</p>}

      navigate("/inbox", { replace: true });          // a redirect the back button skips
      navigate("?tab=2", { scroll: false });          // the same page, the scroll kept
    `}</Code>
    <p>
      <code>&lt;Navigate href&gt;</code> does the same when it renders, replacing the history entry unless <code>replace={"{false}"}</code>: a
      branch that sends the reader elsewhere. With file routing, a
      redirect a page always needs belongs in its load (<code>return redirect("/login")</code>), so the server answers with it too.
    </p>
    <Code>{`
      {cart.value.length === 0 ? <Navigate href="/shop" /> : <Checkout />}  // replaces the entry: back does not return here
    `}</Code>
    <h2>Where the reader is</h2>
    <p>
      <code>match(path)</code> is the parameters while the location matches, else <code>null</code>; <code>end: false</code> matches the pages
      under it too. <code>navigating()</code> is true while the next page loads: a progress bar for slow ones.
    </p>
    <Code title="routes/layout.tsx">{`
      import { match, navigating } from "fk/router";

      export default (p: PageProps) => {
        const post = match("/posts/[slug]");        // { slug } on a post, null elsewhere
        const loading = navigating();
        return (
          <>
            <div class={{ progress: true, on: loading.value }} />
            <header>
              <a href="/posts" class={{ active: match("/posts", false).value !== null }}>Posts</a>
              {post.value && <span>Reading: {post.value.slug}</span>}
            </header>
            {p.children}
          </>
        );
      };
    `}</Code>
    <h2 id="page-transitions">Page transitions</h2>
    <p>
      The platform's rule for a page load's view transitions turns them on for the router's navigations too: with it in the app's CSS, each
      new page shows in a <a href="https://developer.mozilla.org/docs/Web/API/View_Transition_API">view transition</a>. The browser cross-fades
      the old page into the new one; the rest is CSS.
    </p>
    <Code title="routes/global.css">{`
      @view-transition {
        navigation: auto;
      }

      /* a part that moves on its own: the same name on both pages */
      .post-title {
        view-transition-name: title;
      }

      /* into or out of another layout: the old page leaves before the new one comes */
      :active-view-transition-type(layout)::view-transition-old(root) {
        animation-duration: 120ms;
      }
      :active-view-transition-type(layout)::view-transition-new(root) {
        animation-delay: 120ms;
      }

      /* the reader asked for less motion */
      @media (prefers-reduced-motion: reduce) {
        ::view-transition-group(*),
        ::view-transition-old(*),
        ::view-transition-new(*) {
          animation: none;
        }
      }
    `}</Code>
    <ul class="points">
      <li>
        <b>When.</b> On a navigation to another page (a link, <code>navigate()</code>, back and forward), once its code and data have loaded: the
        old page stays until then, and the transition takes one frame to capture it. A query or a hash changed on the same page shows at once,
        as does the first page.
      </li>
      <li>
        <b>The scroll</b> goes with the new page, inside the transition: the old one is captured where it was.
      </li>
      <li>
        <b>Another layout.</b> When the new page has other layouts around it than the one it leaves (a guide with a sidebar, the
        benchmarks without), the transition has the type <code>layout</code>. The CSS can animate that change apart, with{" "}
        <code>:active-view-transition-type(layout)</code>. These docs fade one page out before the other comes in there, so a sidebar is
        never drawn across the other page's text.
      </li>
      <li>
        <b>What it costs.</b> <code>fk build</code> and <code>fk dev</code> look for the rule in the app's CSS, imported or in{" "}
        <code>public/</code>. Only an app with the rule carries the code (~120 B gzip). The layouts' comparison is only in an app whose CSS
        reads the type <code>layout</code> (~65 B more). These docs have both: follow a link in the sidebar.
      </li>
      <li>
        <b>Where it works.</b> With <code>routes/</code> and with <a href="/docs/router">fk/router</a>. A browser without view transitions
        shows the page at once, as without the rule.
      </li>
    </ul>
  </>
);
