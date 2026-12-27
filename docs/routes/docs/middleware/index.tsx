// /docs/middleware: the Middleware guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "middleware.ts runs before every request under its folder, its pages, data and endpoints, for guards, redirects, headers and locals.";

export default () => <GuidePage slug="middleware" description={description} Page={Middleware} />;

const Middleware = () => (
  <>
    <h1>Middleware</h1>
    <p>
      <code>middleware.ts</code> in a folder runs before every request under it: its pages, their navigation's data, its endpoints. The
      outermost folder's runs first, each once per request, on the server only.
    </p>
    <Code title="routes/admin/middleware.ts">{`
      import { redirect, session } from "fk/routes";

      export default async () => {
        const signedIn = session().value; // see /docs/sessions
        if (!signedIn) return redirect("/login");
        return { user: await db.user(signedIn.userId) }; // the locals of everything below
      };
    `}</Code>
    <Code title="routes/middleware.ts">{`
      // every answer: a header, the time it took, an error handled
      export default async ({ onResponse }: MiddlewareArgs<"/middleware">) => {
        const signedIn = session().value;
        const user = signedIn ? await db.user(signedIn.userId) : null;
        const start = performance.now();
        onResponse((response, error) => {
          response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
          if (error) return new Response("Something went wrong", { status: 500 }); // the error handled
        });
        return { user };
      };
    `}</Code>
    <Code title="routes/admin/secrets.tsx">{`
      // no check of its own: it is in the folder
      export const load = ({ locals }: LoadArgs<"/admin/secrets">) => db.secrets(locals.user.id); // user: User
    `}</Code>
    <ul class="points">
      <li>
        <b>A Response it throws or returns</b> is the answer, and nothing under it runs. A redirect is a 302 when the page is opened; in a
        navigation, the router goes there. <code>error(body, 401)</code> is its endpoints' answer as it is. For a page, the{" "}
        <a href="/docs/error-pages">error page</a> above its folder shows it, since the folder's layout is behind the middleware.
      </li>
      <li>
        <b>In a navigation, a page without a load</b> asks the server too, for the middleware's answer alone, as a page with one asks for its
        data: ahead of the click, and again when the parameters or the query change. fk cannot tell a guard from a middleware that only
        sets a header, so a <code>routes/middleware.ts</code> adds that round trip to every such page: what one folder needs goes in that
        folder's. A site built with <code>--static</code> has no server, and asks nothing.
      </li>
      <li>
        <b>An object it returns</b> is in <code>locals</code>: every load, endpoint and middleware below gets it, typed by what the
        middleware above it return (the inner one wins a name both give).
      </li>
      <li>
        <b>
          <code>onResponse(fn)</code>
        </b>{" "}
        runs <code>fn</code> on the way out with the answer, the innermost middleware's first: set a cookie or a header on it (a redirect's
        too), time the request, or return another Response to replace it. When the route threw, <code>fn</code> gets a 500 and the error; the
        error goes on (to the log) unless it returns a Response. A streamed page's answer is given before its body is sent.
      </li>
      <li>
        <b>
          <code>cookies()</code>
        </b>{" "}
        (fk/routes), here and in any load, endpoint or server function of the request: <code>cookies().get("session")</code>, and{" "}
        <code>cookies().set("session", id)</code> on its answer, HttpOnly, <code>SameSite=Lax</code>, <code>Path=/</code> and Secure (but
        on localhost) unless told otherwise; <code>cookies().delete(name)</code>. A set once a streamed page has gone (a load under{" "}
        <code>Suspense</code>) is an error, not a cookie lost.
      </li>
      <li>
        <b>By folder, not by path:</b> <code>routes/admin.tsx</code> is not under <code>routes/admin/middleware.ts</code>, and fk warns about
        it: move it to <code>routes/admin/index.tsx</code>. A router mounted under the folder (<code>export const fetch</code>) gets the
        request once the middleware has let it through.
      </li>
    </ul>
    <h2 id="nested">Nested, with parameters</h2>
    <p>
      A middleware in a folder with parameters gets them, and the <code>locals</code> of the ones above: the root's finds the user, the
      team's checks that user is in that team, and every page and endpoint under <code>/teams/[team]</code> gets both.
    </p>
    <Code title="routes/teams/[team]/middleware.ts">{`
      import { error, redirect, type MiddlewareArgs } from "fk/routes";

      export default async ({ params, locals, url }: MiddlewareArgs<"/teams/[team]/middleware">) => {
        if (!locals.user) return redirect(\`/login?next=\${encodeURIComponent(url.pathname)}\`); // user: from routes/middleware.ts
        const team = await db.team(params.team);
        if (!team) return error({ message: "No such team" }, 404);
        if (!team.members.includes(locals.user.id)) return error({ message: "Not a member" }, 403);
        return { team };                                       // locals below: { user, team }
      };
    `}</Code>
    <Code title="routes/teams/[team]/settings.tsx">{`
      export const load = ({ locals }: LoadArgs<"/teams/[team]/settings">) => db.settings(locals.team.id); // team: Team, checked

      // its page is the caller's word, and so is an argument: the team is the one the middleware checked
      export const rename = server(async (name: string) => db.rename(locals<"/teams/[team]">().team.id, name));
    `}</Code>
    <p>
      A server function in the folder is guarded for the team of the page it says it is called from. Written{" "}
      <code>rename(team, name)</code>, it would rename any team for a member of one: it takes the team from <code>locals()</code>.
    </p>
    <h2>Cookies</h2>
    <Code title="routes/middleware.ts">{`
      import { cookies } from "fk/routes";

      export default () => {
        // an A/B test: chosen once, kept a month; read by any load below as a cookie or a local
        let variant = cookies().get("variant");
        if (variant !== "a" && variant !== "b") {
          variant = Math.random() < 0.5 ? "a" : "b";
          cookies().set("variant", variant, { maxAge: 60 * 60 * 24 * 30 });  // HttpOnly, Lax, Path=/, Secure: the defaults
        }
        cookies().set("theme-seen", "1", { httpOnly: false, sameSite: "strict" }); // read by the page's script too
        return { variant };
      };
    `}</Code>
    <h2>On the way out</h2>
    <Code title="routes/middleware.ts">{`
      import { nonce, type MiddlewareArgs } from "fk/routes";

      export default ({ onResponse, url }: MiddlewareArgs<"/middleware">) => {
        onResponse((response) => {
          response.headers.set("content-security-policy", \`default-src 'self'; script-src 'self' 'nonce-\${nonce()}'; style-src 'self' 'unsafe-inline'\`);
          // a page gone for good: another answer in its place
          // (one slash at its start: /blog//evil.com would be //evil.com, another site's URL)
          if (response.status === 404 && url.pathname.startsWith("/blog/")) return Response.redirect(new URL(url.pathname.slice(5).replace(/^\\/+/, "/"), url), 301);
        });
      };
    `}</Code>
    <p>
      <code>nonce()</code> is one for each request, which fk writes on the inline scripts of a streamed page: see{" "}
      <a href="/docs/security#nonce">Security</a>.
    </p>
    <p>
      Every load and endpoint under the folder gets the <code>locals</code>; their types come from the files, see{" "}
      <a href="/docs/typed-routes">Typed routes</a>.
    </p>
  </>
);
