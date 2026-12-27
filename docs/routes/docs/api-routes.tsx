// /docs/api-routes: the API routes guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "API routes in fk: a file in routes/ exporting GET, POST, PUT, PATCH or DELETE answers its path with a Response or JSON.";

export default () => <GuidePage slug="api-routes" description={description} Page={ApiRoutes} />;

const ApiRoutes = () => (
  <>
    <h1>API routes</h1>
    <p>
      A file in <code>routes/</code> with no default export, exporting <code>GET</code>, <code>POST</code>, <code>PUT</code>,{" "}
      <code>PATCH</code> or <code>DELETE</code>, answers its path. A handler gets what <code>load</code> gets but <code>parent</code> (an
      endpoint has no layout) and returns a <code>Response</code>, or data sent as JSON. Nothing of it reaches the browser. For a function
      only your pages call, a <a href="/docs/server-functions">server function</a> needs no path nor <code>fetch</code>.
    </p>
    <Code title="routes/api/posts/[slug].ts">{`
      import { session, type HandlerArgs } from "fk/routes";

      export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug); // JSON

      export const POST = async ({ params }: HandlerArgs<"/api/posts/[slug]">) => {
        const userId = session().value?.userId;
        if (!userId) return new Response(null, { status: 401 });
        return Response.json(await db.like(params.slug, userId), { status: 201 });
      };
    `}</Code>
    <p>
      An API that grows, or that will become a project of its own, can live in a router: a catch-all file that exports <code>fetch</code>{" "}
      hands it every request under its path, of any method, unchanged. Hono, or any function from a <code>Request</code> to a{" "}
      <code>Response</code>. The router's code imports nothing of fk, so it moves to its own server as it is.
    </p>
    <Code title="routes/api/[...rest].ts">{`
      import { app } from "../../api/app"; // new Hono().basePath("/api"), its routes and middleware

      export const fetch = app.fetch;
    `}</Code>
    <ul class="points">
      <li>
        <b>The most specific file wins,</b> as for pages: <code>routes/api/health.ts</code> answers <code>/api/health</code> next to the
        router. The router's middleware runs for the router's routes only.
      </li>
      <li>
        <b>A method a file does not export</b> gets 405 with an <code>Allow</code> header; <code>HEAD</code> comes from <code>GET</code>,{" "}
        <code>OPTIONS</code> is answered. Data returned is JSON; <code>undefined</code> is 204. Nothing is cached unless the response says so.
      </li>
      <li>
        <b>Errors are Responses:</b> <code>return error({"{ code: \"AUTH\" }"}, 401)</code> is <code>Response.json</code> with a status, its
        body typed for the caller (<a href="/docs/typed-routes">Typed routes</a>); <code>redirect("/login")</code> is a 302. Returned
        in the handler, thrown from a helper it calls (<a href="/docs/file-routing#return-or-throw">Returned, or thrown</a>): thrown, either is
        sent too, but untyped.
      </li>
      <li>
        <b>A write from another site</b> (<code>POST</code>, <code>PUT</code>, <code>PATCH</code>, <code>DELETE</code> whose{" "}
        <code>Origin</code> is not the site's) gets 403; <code>export const origins = ["https://app.example.com"]</code> (or{" "}
        <code>"*"</code>) allows others. Requests with no <code>Origin</code> (a server, curl) pass. A mounted router (
        <code>export const fetch</code>) gets the same check, and the same <code>origins</code>.
      </li>
      <li>
        <b>A page that also exports</b> <code>GET</code> or <code>POST</code> stays a page, and <code>fk dev</code> says so: an endpoint is a
        file of its own.
      </li>
    </ul>
    <h2>A resource, every method</h2>
    <Code title="routes/api/notes/[id].ts">{`
      import { error, type HandlerArgs } from "fk/routes";

      type Args = HandlerArgs<"/api/notes/[id]">;

      // GET /api/notes/7?fields=title: data returned is JSON
      export const GET = async ({ params, url }: Args) => {
        const note = await db.note(params.id);
        if (!note) return error({ message: "No such note" }, 404);
        return url.searchParams.get("fields") === "title" ? { title: note.title } : note;
      };

      export const PUT = async ({ params, request, locals }: Args) => {
        const body = await request.json();
        if (typeof body?.text !== "string") return error({ message: "text: a string" }, 400); // check what comes in
        return db.updateNote(params.id, locals.user.id, body.text);
      };

      export const DELETE = async ({ params, locals }: Args) => {
        await db.deleteNote(params.id, locals.user.id);  // undefined returned: 204 No Content
      };
      // PATCH /api/notes/7: 405, Allow: GET, HEAD, PUT, DELETE, OPTIONS
    `}</Code>
    <h2>A webhook</h2>
    <p>
      A service calling the app (a payment, a deploy) sends no <code>Origin</code>, so the write passes; the endpoint checks who it is
      itself, here by the signature over the raw body. A page of another site that may write (a widget on a partner's site) is named in{" "}
      <code>origins</code>.
    </p>
    <Code title="routes/api/webhooks/payments.ts">{`
      import { timingSafeEqual } from "node:crypto";
      import { error, type HandlerArgs } from "fk/routes";

      const secret = process.env.WEBHOOK_SECRET;
      if (!secret) throw new Error("WEBHOOK_SECRET is not set"); // the server does not start: with no key, the hash below is one anyone can make

      export const POST = async ({ request }: HandlerArgs<"/api/webhooks/payments">) => {
        const raw = await request.text();                        // the body as sent: the signature is over these bytes
        const sig = Buffer.from(request.headers.get("x-signature") ?? "", "hex");
        const expected = new Bun.CryptoHasher("sha256", secret).update(raw).digest(); // an HMAC
        if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return error({ message: "bad signature" }, 401);
        await db.markPaid(JSON.parse(raw).orderId);
      };
    `}</Code>
    <Code title="routes/api/subscribe.ts">{`
      export const origins = ["https://partner.example"]; // their page may POST here from the browser; any other site gets 403
      export const POST = async ({ request }: HandlerArgs<"/api/subscribe">) => db.subscribe((await request.formData()).get("email"));
    `}</Code>
    <p>
      An endpoint whose answer changes only with a deploy, such as a sitemap or a feed, can be written once at the build and sent as a file:
      see <a href="/docs/static-pages#sitemap">Static pages</a>.
    </p>
    <p>
      What fk guards on the server (a write or a call from another site, a folder's middleware, redirects) and what is left to the app
      (input from the network, who is calling):{" "}
      <a href="/docs/security">Security</a>.
    </p>
  </>
);
