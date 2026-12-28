// /docs/sessions: the Sessions guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Sessions in fk: session() keeps who a request is between requests, in a sealed cookie or in a store, read and written like cookies().";

export default () => <GuidePage slug="sessions" description={description} Page={Sessions} />;

const Sessions = () => (
  <>
    <h1>Sessions</h1>
    <p>
      <code>session()</code> is who a request is, kept between requests. It works like <code>cookies()</code>: in a middleware, a load, an
      endpoint or a server function. Its data is read before any of them runs, and what they set is written as the request answers. There
      is nothing to save by hand.
    </p>
    <h2>Defining a session</h2>
    <p>
      <code>routes/session.ts</code> says what a session holds. Every <code>session()</code> in the app is typed by it.
    </p>
    <Code title="routes/session.ts">{`
      import { sessions } from "fk/routes";

      export default sessions<{ userId: string; theme?: "light" | "dark" }>();
    `}</Code>
    <h2>Reading and writing</h2>
    <Code title="routes/login.ts">{`
      import { error, redirect, session } from "fk/routes";

      export const POST = async ({ request }) => {
        const form = await request.formData();
        const user = await signIn(form);
        if (!user) return error({ message: "Wrong e-mail or password" }, 401);
        // "remember me": a month; otherwise the app's lifetime
        session().set({ userId: user.id }, form.has("remember") ? { maxAge: 60 * 60 * 24 * 30 } : undefined);
        return redirect("/");
      };
    `}</Code>
    <Code>{`
      const userId = session().value?.userId; // any load, endpoint, server function or middleware: typed
      session().update({ theme: "dark" });     // a field changed, the others kept
      session().clear();                       // signed out
    `}</Code>
    <h2>Where it is kept</h2>
    <p>
      By default, in the cookie, encrypted with AES-GCM: unreadable, and a cookie changed by hand no longer opens. The cookie is HttpOnly
      and SameSite=Lax, and Secure except under <code>fk dev</code> over plain HTTP.
    </p>
    <ul class="points">
      <li>
        <b>Each <code>set</code> seals it anew,</b> so a sign-in never keeps the session the request came with.
      </li>
      <li>
        <b>A cookie holds about 4 kB.</b> More is an error at <code>set</code>, not a session the browser silently drops. Keep an id there,
        and the rest in your database or in a <a href="#store">store</a>.
      </li>
    </ul>
    <h2>How long it lasts</h2>
    <p>
      7 days, renewed while it is used. A session past half its lifetime is renewed for all of it by the next request that reads it: one
      write per half-life, not one per request. With <code>rolling: false</code>, it ends 7 days after <code>set</code>, used or not.
    </p>
    <h2>The secret</h2>
    <p>
      <code>SESSION_SECRET</code> seals the cookie: a long random string, the same on every server (
      <code>openssl rand -base64 32</code>).
    </p>
    <ul class="points">
      <li>
        <b>In development,</b> without it, fk makes one for the run: sessions end when the server restarts.
      </li>
      <li>
        <b>In production,</b> the built server does not start without it, and says what to set; nor with one shorter than 32
        characters (each of a rotation's, a store's too): a short secret is guessed from a cookie, and with it anyone's session
        written.
      </li>
    </ul>
    <h2 id="config">Options</h2>
    <Code title="routes/session.ts">{`
      export default sessions<{ userId: string }>({
        secret: [process.env.SESSION_KEY, process.env.SESSION_KEY_OLD], // the first seals, each opens: rotation
        maxAge: 60 * 60 * 24,                                          // a day, unless set says otherwise
        cookie: { name: "sid", domain: ".example.com" },               // app. and admin. share it
        store: sqliteStore("sessions.sqlite"),                         // the data on the server
      });
    `}</Code>
    <h2 id="store">A store</h2>
    <p>
      With a store, the data stays on the server and the cookie holds a random id. That changes four things:
    </p>
    <ul class="points">
      <li>
        <b><code>clear()</code> ends the session at once.</b> Its cookie, replayed from anywhere, opens nothing, so a stolen one is worth
        nothing. The user's sessions on other devices go on.
      </li>
      <li>
        <b>No size limit.</b>
      </li>
      <li>
        <b>No secret needed.</b> If one is given, the id is sealed too.
      </li>
      <li>
        <b>The store does not have the cookies.</b> It keeps each session by the SHA-256 of its id, so a copy of it (a backup, a query)
        shows the sessions' data and signs in as no one.
      </li>
    </ul>
    <p>
      <code>sqliteStore(file)</code> from <code>fk/routes</code> keeps them in a SQLite file (Bun's own), relative to where the server runs:
      a server with a disk that lasts, Bun or a container with a volume. fk makes the file for its user only (0600). Only an app that
      imports it carries it.
    </p>
    <p>
      On <a href="/docs/deploy/cloudflare">Cloudflare Workers</a>, three stores from <code>fk/routes</code>, each kept in memory in{" "}
      <code>fk dev</code>:
    </p>
    <ul class="points">
      <li>
        <b>
          <code>objectStore()</code>
        </b>
        : a Durable Object per session, which fk's build declares. Consistent at once (a session ended is ended everywhere), deleted when
        it expires. Nothing to set up: the one to use.
      </li>
      <li>
        <b>
          <code>d1Store("DB")</code>
        </b>
        : a table fk makes (<code>fk_sessions</code>) in the D1 bound as <code>DB</code> in the app's <code>wrangler.jsonc</code>.
      </li>
      <li>
        <b>
          <code>kvStore("SESSIONS")</code>
        </b>
        : the KV namespace bound as <code>SESSIONS</code>, each key expiring with its session. KV is eventually consistent: a session
        ended may still open elsewhere for up to a minute.
      </li>
    </ul>
    <Code title="routes/session.ts">{`
      import { objectStore, sessions } from "fk/routes";

      export default sessions<{ userId: string }>({ store: objectStore() });
    `}</Code>
    <p>For several servers elsewhere, give the app's own store, sync or async (Redis, Postgres):</p>
    <Code title="routes/session.ts">{`
      export default sessions<{ userId: string }>({
        store: {
          // the session as a string (fk serializes it), and when it expires (a Date)
          get: (id) => redis.get(\`session:\${id}\`),
          set: (id, value, expires) => redis.set(\`session:\${id}\`, value, "PXAT", expires.getTime()),
          delete: (id) => redis.del(\`session:\${id}\`),
        },
      });
    `}</Code>
    <p>
      <code>update()</code> changes its fields in what the store has as it writes, and a session another request ended meanwhile stays
      ended. fk's stores do both in one step. For the app's own, add{" "}
      <code>replace(id, was, value, expires)</code>: it keeps <code>value</code> only if the store still has <code>was</code> for that id,
      and returns whether it did (<code>UPDATE … WHERE id = ? AND value = ?</code>). Without it, and with <code>kvStore()</code>, fk
      reads the session again just before it writes. A session's changes in one process wait for each other, so many requests at once are
      a write each; when other processes change it too, fk tries 10 times, and then the request fails with an error that says so.
    </p>
    <h2>Fields that changed between deploys</h2>
    <p>
      <code>data</code> checks what is read from older sessions. It returns the data, typed as the session, or throws to drop the session.
    </p>
    <Code>{`
      export default sessions({
        data: (stored) => ({ userId: String((stored as { userId: unknown }).userId) }),
      });
    `}</Code>
    <h2 id="external">A sign-in made elsewhere</h2>
    <p>
      When your own API signs users in, it answers with its <code>Set-Cookie</code>. fk's server signs in on the user's behalf and keeps
      that cookie in its session. Each call to the API carries it, and the browser only ever holds fk's cookie. With a store, the API's
      cookie never leaves the server, and fk needs no secret.
    </p>
    <Code title="routes/session.ts">{`
      export default sessions<{ apiCookie: string }>({ store: sqliteStore("sessions.sqlite") });
    `}</Code>
    <Code title="routes/login.ts">{`
      export const POST = async ({ request }) => {
        const res = await fetch("https://api.example.com/login", { method: "POST", body: await request.formData() });
        if (!res.ok) return error({ message: "Wrong e-mail or password" }, 401);
        const c = Bun.Cookie.parse(res.headers.getSetCookie()[0]!);
        session().set({ apiCookie: \`\${c.name}=\${c.value}\` }, { maxAge: c.maxAge });
        return redirect("/");
      };
    `}</Code>
    <Code title="lib/api.ts">{`
      export const api = async (path: string) => {
        const res = await fetch("https://api.example.com" + path, { headers: { cookie: session().value?.apiCookie ?? "" } });
        if (res.status === 401) session().clear(); // the API ended it first
        return res;
      };
    `}</Code>
    <h2>WebSockets</h2>
    <p>
      A WebSocket keeps the session its handshake had: its middleware reads it and passes it on in <code>locals</code>. A sign-out does
      not reach a connection already open. To end those too, the sign-out publishes to the user's topic, and the socket closes on it.
    </p>
    <Code title="routes/logout.ts">{`
      export const POST = () => {
        publish("/live/socket", \`user:\${session().value?.userId}\`, "signed-out");
        session().clear();
        return redirect("/");
      };
    `}</Code>
    <Code title="routes/live/socket.ts">{`
      export const socket: Socket<"/live/socket"> = {
        // each connection on its user's topic (its middleware passed the session's user in locals)
        open(ws) {
          ws.subscribe(\`user:\${ws.data.locals.userId}\`);
        },
      };
    `}</Code>
    <Code title="in the browser">{`
      ws.addEventListener("message", (e) => {
        if (e.data === "signed-out") ws.close();
      });
    `}</Code>
    <h2>What a session is not for</h2>
    <ul class="points">
      <li>Signing in itself: passwords, OAuth.</li>
      <li>
        A token for a mobile app or an API: that is an <code>Authorization</code> header, not a cookie.
      </li>
      <li>A static page: it is built before anyone visits.</li>
    </ul>
    <p class="note">
      Cost: nothing in the browser. On the server, a request without a session cookie reads one header; with one, ~1 µs to open it
      (AES-GCM), or the store's read.
    </p>
    <p>
      What fk guards on the server and what is left to the app: <a href="/docs/security">Security</a>.
    </p>
  </>
);
