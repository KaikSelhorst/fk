// /docs/server-functions: the Server functions guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ServerFunctionFlow } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Server functions in fk: server(fn) runs on the server and is called from the browser as written, typed end to end, with none of its code shipped.";

export default () => <GuidePage slug="server-functions" description={description} Page={ServerFunctions} />;

const ServerFunctions = () => (
  <>
    <h1>Server functions</h1>
    <p>
      A function the browser calls that runs on the server: <code>server(fn)</code> from <code>fk/routes</code>, a <code>const</code> at a
      module's top level. It is called as written, typed end to end; the browser's build keeps none of its code, nor the constants and
      imports only it uses (a database, a secret), and calls it over the network instead. No directive, nothing generated, nothing to wire.
    </p>
    <Code title="lib/posts.ts">{`
      import { error, locals, server } from "fk/routes";
      import { db } from "./db";

      export const like = server(async (slug: string) => {
        const { user } = locals(); // what the middleware returned for this call
        if (!user) return error({ code: "AUTH" }, 401);
        return { slug, likes: await db.like(slug, user.id) };
      });
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { like } from "../../lib/posts";

      export default (p: PageProps<typeof load>) => {
        const likes = signal(p.data.likes);
        const problem = signal("");
        const click = async () => {
          const { data, error } = await like(p.data.slug);
          if (error) problem.value = error.code === "AUTH" ? "Sign in to like" : "Try again";
          else likes.value = data.likes;
        };
        return <button onClick={click}>♥ {likes.value} {problem.value}</button>;
      };
    `}</Code>
    <ServerFunctionFlow />
    <h2>What a call gives</h2>
    <ul class="points">
      <li>
        <b>
          <code>{"{ data }"}</code> or <code>{"{ error, status }"}</code>.
        </b>{" "}
        <code>data</code> is what the function returned, through JSON: a <code>Date</code> arrives as a <code>string</code>, and nothing
        returned is <code>undefined</code>. <code>error</code> is the body of an <code>error()</code> it returned or threw, typed by those it
        returns (<code>error.code</code> is <code>"AUTH"</code> above).
      </li>
      <li>
        <b>Check <code>error</code> first,</b> and <code>data</code> is typed. What the function expects needs no <code>try/catch</code>.
      </li>
      <li>
        <b>What it does not expect rejects:</b> an <code>Error</code> it throws (a 500, logged by the server) and a network failure.
      </li>
      <li>
        <b>
          <code>redirect("/login")</code>
        </b>{" "}
        sends the browser there, through the router; the call never resolves.
      </li>
      <li>
        <b>Nothing happens by itself after it:</b> nothing is cached and no page's data loads again. Use what it returns, or ask again.
      </li>
      <li>
        <b>In a resource,</b> <code>resource(() =&gt; slug, countLikes)</code> holds the call's data, and an <code>error()</code> is the
        resource's error: see <a href="/docs/async">Async data</a>.
      </li>
    </ul>
    <h2>Where it is written</h2>
    <p>
      Anywhere: a page's file, a <code>_name.ts</code> beside the pages, or a module outside <code>routes/</code>. A module can have several,
      and any file can import them. Each is a <code>const</code> at the module's top level, with <code>server</code> imported by name.
    </p>
    <Code title="lib/posts.ts">{`
      import { server } from "fk/routes";

      export const like = server(async (slug: string) => …);   // ✓ a const at the top level

      export function makeLike() {
        return server(async () => …);                           // ✗ fk dev and fk build stop here
      }
    `}</Code>
    <p>
      A <code>server()</code> inside a function would close over its variables, and one under another name could not be found: its code
      would reach the browser. The build stops at both and says where.
    </p>
    <p>
      Its arguments are typed as written. One that JSON cannot carry (a <code>Date</code>, a <code>Map</code>, a function) is a type error.
      A <code>File</code> or a <code>Blob</code> goes as it is: see <a href="/docs/uploads">File uploads</a>.
    </p>
    <h2>Called on the server</h2>
    <p>
      A <code>load</code>, an endpoint or another server function can call it too. It gives what the browser would get:{" "}
      <code>{"{ data }"}</code> or <code>{"{ error, status }"}</code>, after the same checks. A redirect is thrown, so it becomes the answer
      of what called it. Its <code>locals()</code> are the request's.
    </p>
    <Code title="routes/cart.tsx">{`
      import { getCart } from "../lib/cart"; // export const getCart = server(async () => db.cart(locals().user!.id))

      // the page's load calls it as the browser would; the page's buttons call it again after a change
      export const load = async () => (await getCart()).data;
    `}</Code>
    <h2>Cookies</h2>
    <p>
      <code>cookies()</code> reads the request's and sets them on the answer, the call's or the form's (its 303 too): a sign-in that works
      without JavaScript. Safe by default: HttpOnly, <code>SameSite=Lax</code>, <code>Path=/</code>, Secure but on localhost. The
      middleware reads them on the next request.
    </p>
    <Code title="lib/auth.ts">{`
      import { cookies, error, server } from "fk/routes";

      export const login = server(async (form: FormData) => {
        const user = await db.check(String(form.get("email")), String(form.get("password")));
        if (!user) return error({ code: "WRONG" }, 401);
        cookies().set("session", await sessions.create(user.id), { maxAge: 60 * 60 * 24 * 30 });
        return { name: user.name };
      });

      export const logout = server(async () => cookies().delete("session"));
    `}</Code>
    <h2 id="after">After the response</h2>
    <p>
      <code>after(fn)</code> runs <code>fn</code> once the response is sent, whole (a streamed page's last part too): an e-mail, a log, an
      analytics call the reader does not wait for. It works in a server function, a load, an endpoint or a middleware, and the same way on
      every platform fk builds for. A promise left running is cut on Vercel and Cloudflare once the response is sent; <code>after</code>{" "}
      keeps it alive there, and the Bun server waits for it before it stops. One that fails with nothing waiting for it is logged, and the
      server goes on.
    </p>
    <Code title="lib/signup.ts">{`
      import { after, server } from "fk/routes";

      export const signup = server(async (email: string) => {
        await db.users.add(email);
        after(() => mail.welcome(email));   // the reader does not wait for the e-mail
        return { ok: true };
      });
    `}</Code>
    <ul class="points">
      <li>
        Inside <code>fn</code>: the request's <code>locals()</code> and <code>cookies()</code> to read. Setting a cookie is an error: the
        response, its cookies with it, is gone.
      </li>
      <li>
        Several <code>after</code>s start in the order they were called and run together. An error is logged (fk dev shows it in its
        overlay), never sent to the reader.
      </li>
      <li>
        Its time is the platform's: about 30 s after the response on Cloudflare, the function's <code>maxDuration</code> on Vercel. Longer
        work belongs in a queue.
      </li>
      <li>An app that never imports it carries none of its code.</li>
    </ul>
    <h2>Each one is a public endpoint</h2>
    <p>
      Anyone can call it, with any arguments, as they would an API route. Check what it takes (a schema: see{" "}
      <a href="/docs/forms">Forms and validation</a>) and who is calling.
    </p>
    <Code title="routes/admin/_actions.ts">{`
      import { error, locals, server } from "fk/routes";

      // routes/admin/middleware.ts runs first: it returns { user } or redirects to the login
      export const removePost = server(async (id: string) => {
        const { user } = locals<"/admin">();              // typed by that middleware
        if (user.role !== "editor") return error({ code: "FORBIDDEN" }, 403);
        await db.posts.remove(id);
      });
    `}</Code>
    <p>What stands in front of it:</p>
    <ul class="points">
      <li>
        <b>The middleware of its file's folder runs first,</b> with that of the folders above. A function in{" "}
        <code>routes/admin/_actions.ts</code>, or in a page under <code>routes/admin/</code>, is guarded by{" "}
        <code>routes/admin/middleware.ts</code>, and <code>locals&lt;"/admin"&gt;()</code> is typed by it. The build checks that the folder
        is the file's own, or one above. A module outside <code>routes/</code> gets the root's middleware only: <code>locals()</code>.
        What it refuses is answered before the call's body is read.
      </li>
      <li>
        <b>A folder with parameters</b> (<code>routes/posts/[slug]/</code>): its middleware gets them from the page the call comes from (a
        form's, its <code>Referer</code>). From a page outside the folder, the call gets 400. <b>The caller chooses that page,</b> as it
        does the arguments, and nothing ties one to the other: a member of <code>red</code> can call from <code>/teams/red</code> with{" "}
        <code>"blue"</code> as an argument. The function works on what the middleware checked, <code>locals()</code>, not on an argument
        that names it again: see <a href="/docs/middleware#nested">Middleware</a>.
      </li>
      <li>
        <b>A call from another site</b> (its <code>Origin</code>) gets 403, a form posted from it too.
      </li>
      <li>
        <b>Only <code>server()</code> functions</b> can be called, by their id (their file and their name): no other export of a module, no
        other file. Every one of them, whether a page calls it or not: one only a <code>load</code> uses is public too.
      </li>
    </ul>
    <p>
      With a <a href="/docs/own-server">server of your own</a> (no <code>routes/</code>), <code>renderToResponse</code> answers the calls:
      nothing to add, and no middleware. With <code>renderToString</code> or <code>renderToStream</code>, answer them first:{" "}
      <code>{"(await fnResponse([], request)) ?? …"}</code>. For an API that other clients call (a mobile app, a webhook), with its own
      paths and methods, see <a href="/docs/api-routes">API routes</a>.
    </p>
    <p>
      What fk guards on the server (a write or a call from another site, a folder's middleware, redirects) and what is left to the app
      (input from the network, who is calling):{" "}
      <a href="/docs/security">Security</a>.
    </p>
  </>
);
