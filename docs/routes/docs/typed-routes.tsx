// /docs/typed-routes: the Typed routes guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Typed routes in fk: links, navigate, loads and API calls checked against routes/, so a renamed file is a type error everywhere.";

export default () => <GuidePage slug="typed-routes" description={description} Page={TypedRoutes} />;

const TypedRoutes = () => (
  <>
    <h1>Typed routes</h1>
    <p>
      Links, <code>navigate</code>, loads and API calls are checked against the files in <code>routes/</code>. Rename a file, change a
      parameter or what an endpoint returns, and every place that depends on it becomes a type error.
    </p>
    <h2>How it works</h2>
    <p>
      Each file in <code>routes/</code> has a key: its path without the extension. <code>"/posts/[slug]"</code>, <code>"/api/likes"</code>,
      and <code>"/"</code> for the index.
    </p>
    <p>
      <code>fk dev</code> and <code>fk build</code> write the keys, kinds and modules into <code>.fk/routes.d.ts</code>. The file{" "}
      <code>fk-env.d.ts</code>, next to <code>routes/</code>, brings them into TypeScript: commit it.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug); // slug: string
    `}</Code>
    <h2>Links and navigation</h2>
    <Code title="anywhere">{`
      import { href, Navigate, navigate, params } from "fk/router";
      import { layoutData } from "fk/routes";

      <a href={href("/posts/[slug]", { params: { slug } })}>read</a>; // "/posts/signals"
      navigate("/posts/[slug]", { params: { slug } });
      <Navigate href="/login" />;          // in the browser (on the server: return redirect() from the load)
      params<"/posts/[slug]">();           // in any component of the page: { slug: string }
      layoutData("/posts/layout").value;   // the layout's load, typed by it

      // routes/posts/[slug].tsx renamed to [id].tsx:
      // error TS2322: Type '"/posts/[slug]"' is not assignable to type '"/" | "/posts/[id]" | …'
    `}</Code>
    <ul class="points">
      <li>
        <b>Paths are checked too.</b> <code>{'href("/posts/signals")'}</code> and <code>{"navigate(`/posts/${slug}`)"}</code> are matched
        against the pages' patterns. So are a URL's own forms (<code>"?tab=2"</code>, <code>"https://…"</code>). A string built at runtime is
        not.
      </li>
      <li>
        <b>These are errors:</b> a key no file has, a parameter missing or misnamed, a method an endpoint does not export.
      </li>
      <li>
        <b>An <code>&lt;a href&gt;</code> takes any URL,</b> and the editor suggests the app's pages for it.
      </li>
    </ul>
    <h2>API calls</h2>
    <p>
      <code>api</code> from <code>fk/api</code> calls an endpoint by its key. Each status an endpoint returns with <code>error()</code> is
      typed: checking <code>res.status</code> narrows <code>res.json()</code> to that status's body.
    </p>
    <Code title="routes/api/likes.ts">{`
      export const POST = async ({ request }: HandlerArgs<"/api/likes">) => {
        const user = session().value;
        if (!user) return error({ login: "/login" }, 401);
        const { slug } = await request.json();
        if (!(await db.post(slug))) return error({ message: "No such post" }, 404);
        return { likes: await db.like(slug, user.userId) }; // data, not a Response: sent as JSON, and typed
      };
    `}</Code>
    <Code title="a component">{`
      import { api } from "fk/api";

      const res = await api.post("/api/likes", { json: { slug } });
      if (res.status === 401) location.href = (await res.json()).login;     // { login: string }
      else if (res.status === 404) alert((await res.json()).message);       // { message: string }
      else likes.value = (await res.json()).likes;                         // the rest: { likes: number }
      // res.status === 409: a type error, a status the endpoint never answers
    `}</Code>
    <ul class="points">
      <li>
        <b>A call is a fetch.</b> It gives the <code>Response</code> whatever its status: nothing is thrown or cached for you.
      </li>
      <li>
        <b>What is not typed:</b> a plain <code>Response</code> the endpoint returns, and anything thrown.
      </li>
      <li>
        <code>fk/api</code> is its own entry point: 0.4 kB.
      </li>
    </ul>
    <h2>In CI</h2>
    <p>
      The types come from the build, so run it first: <code>fk build && tsc --noEmit</code>. Without them, any key is accepted and
      parameters are untyped.
    </p>
  </>
);
