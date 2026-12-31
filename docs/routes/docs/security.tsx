// /docs/security: the Security guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Security in fk: what it does with values an attacker may control (escaping, javascript: URLs, secrets, cookies, redirects) and what is left to the app.";

export default () => <GuidePage slug="security" description={description} Page={Security} />;

const Security = () => (
  <>
    <h1>Security</h1>
    <p>What fk does with values an attacker may control, and what is left to the app.</p>
    <h2>Escaped for you</h2>
    <ul class="points">
      <li>
        <b>Text and attribute values</b> are always text: <code>{"<p title={x}>{x}</p>"}</code> never becomes markup, on the server or in the
        browser. The same goes for <code>&lt;title&gt;</code> and <code>&lt;meta&gt;</code> values.
      </li>
      <li>
        <b>Data sent with the page</b> (loads, resources) cannot close its script tag: <code>&lt;</code> and line separators are escaped.
      </li>
      <li>
        <b>An object spread from data</b> (<code>{"<div {...props}>"}</code>). A key that is not an attribute name is left out, on the
        server and in the browser. An event prop that is not a function (<code>onclick: "…"</code>, in any case) is ignored, never an inline handler.
        Markup (<code>innerHTML</code>, an iframe's <code>srcdoc</code>, <code>SRCDOC</code> in any case) is left out: it is only
        written from the JSX itself. Each warns in
        development.
      </li>
      <li>
        <b>A value in an object style</b> (<code>{"style={{ color: user.color }}"}</code>) sets its own property or none:{" "}
        <code>red;position:fixed</code> is left out of the server's HTML, as the browser ignores it, and warns in development. So is{" "}
        <code>!important</code>. A <code>;</code> in quotes or in a <code>url(…)</code> is part of the value. A key that is no CSS property (<code>cssText</code>) is
        left out. A style written as a string is written as it is.
      </li>
      <li>
        <b>
          <code>innerHTML</code>
        </b>{" "}
        is the one way to insert markup, and it inserts it as it is. Write it on the element (<code>{"<div innerHTML={html} />"}</code>
        ), and never pass it what a user wrote without a sanitizer.
      </li>
    </ul>
    <h2>javascript: URLs are left out</h2>
    <p>
      A <code>javascript:</code> URL from data in a link's <code>href</code>, a frame's <code>src</code>, a form's <code>action</code>{" "}
      (<code>formaction</code>, <code>xlink:href</code>), an object's <code>data</code>, or what an SVG animation writes into a link (
      <code>{"<set to>"}</code>, <code>{"<animate values>"}</code>, <code>from</code>, <code>by</code>) is left out, on the server and in the browser, however it is written (
      <code>JavaScript:</code>, spaces before it, a tab inside it), and under its attribute's name in any case (<code>HREF</code>, as HTML
      reads it). It would run as code when the link is clicked. Development warns
      each time. One written in the JSX itself (<code>{'<a href="javascript:void 0">'}</code>) is the app's own and stays. In any
      other attribute the value is text, as always.
    </p>
    <p>Other schemes pass, so check that a user's URL is one you want to link to, best when it is saved:</p>
    <Code>{`
      // allows http(s), mailto and paths; anything else becomes "#"
      const safeUrl = (url: string) => {
        try {
          const { protocol } = new URL(url, "https://x.invalid");
          return ["http:", "https:", "mailto:"].includes(protocol) ? url : "#";
        } catch {
          return "#";
        }
      };

      <a href={safeUrl(user.website)}>{user.name}</a>;
    `}</Code>
    <h2>Secrets</h2>
    <p>
      Only <code>PUBLIC_</code> environment variables reach the browser's bundle. Any other, read by code the browser gets, is a build
      error: see <a href="/docs/environment">Environment variables</a>.
    </p>
    <p>
      What only the server uses stays out of the browser's bundle: a constant (<code>const mailer = connect(key)</code>) that only{" "}
      <code>load</code>, a server function or a middleware uses, in the page's file or in a module it imports, with what it is given.{" "}
      <code>fk build</code> follows the app's modules export by export, so one module can have a query for <code>load</code> and a text for
      the component. What the component uses too is sent whole, but for <code>load</code> itself: where the page calls it, or uses a name declared with it (
      <code>{'export const { load, title } = blog("news")'}</code>), <code>fk build</code> stops, with its line.
    </p>
    <p>
      <b>A statement at the top of a file</b> goes with the server's when it uses what only the server has: a connection only <code>load</code>{" "}
      uses (<code>db.on("error", report)</code>), a list or a <code>let</code> that is written to, <code>process</code>, <code>Buffer</code>. So does what is made from them, when only
      such statements use it: <code>const posts = db.table("posts")</code>, then <code>posts.on("change", report)</code>, or a function called there. One that uses the page's too stops the build. A text, a number or a function is no side's, though{" "}
      <code>load</code> uses it too: with <code>const EVERY = 30</code>, <code>{'if (typeof window !== "undefined") setInterval(refresh, EVERY)'}</code> is in the page. So is a statement that has nothing
      else in it (<code>console.log(EVERY)</code>). One that gives it to an import that nothing else of the page's uses, as <code>start(API)</code> or{" "}
      <code>createTable(TABLE)</code>, or to <code>fetch</code>, may be for either, and so may one with a list, an object or what looks like a secret: <code>fk build</code> stops, with its line. Say which it is,
      with <code>{'if (typeof window !== "undefined")'}</code> or <code>{'if (typeof window === "undefined")'}</code>. The build stops too where code for the browser only uses what only the server has. With a part for each side,
      as <code>if (isServer) db.on("error", report); else start(API)</code>, the server's is taken out, with the import only it names, in a function or a component too. <code>isServer</code> may be a constant, there or
      at the top of the file, that says <code>typeof window === "undefined"</code> or <code>!globalThis.window</code>; and, at the top of the file or of a module of the app's, a function that takes nothing or an object's key that nothing writes to,
      also in an object in it (<code>config.side.isServer</code>), and by another name of the object, in a function too (<code>const {"{ side }"} = config</code>).
      Not a package's, nor a function inside another, nor an object that a list or a function of the app's is given: write <code>typeof window</code> there.
    </p>
    <p>
      <b>What it cannot tell stays</b>, as the page may count on it to run: an assignment to <code>globalThis</code> (
      <code>globalThis.db ??= connect(key)</code>), alone or in a module imported for its effect, a constant exported with a call that nothing
      imports. If a text there looks like a secret, such as a URL with a
      password, <code>fk build</code> and <code>fk check</code> warn with its file and line, in a constant that code takes from another module too. One that
      only a component names is sent with no warning, as it may be a public key, unless it is a token known by its start (below). Keep a secret in a constant that <code>load</code>{" "}
      uses, or read it from <code>process.env</code>. What is inside <code>{'if (typeof window === "undefined")'}</code> is for the server, and is not sent. Code for the browser only goes inside <code>{'if (typeof window !== "undefined")'}</code>,
      and has no warning but for such a token.
    </p>
    <p>
      <b>A data file</b> (<code>.json</code>, <code>.toml</code>, <code>.yaml</code>) is sent by the values the page names: with{" "}
      <code>config.title</code> (or <code>{"const { title } = config"}</code>) in the component and <code>config.url</code> in <code>load</code>, only <code>title</code> is.
      Read in any other way, such as <code>config[key]</code> or <code>{"const { title, ...rest } = config"}</code>, it is sent whole. An object in a module always is, and so is
      one inside a file: <code>config.db.host</code> sends all of <code>db</code>. If what is sent has a URL with a password, a private key or a token known by its start
      (<code>sk_live_</code>, <code>ghp_</code>, <code>AKIA</code>), <code>fk build</code> and <code>fk check</code> warn; and of a <code>password</code> or a <code>secret</code> beside a{" "}
      <code>host</code> or a <code>port</code>, or, in a data file, with a digit in it. Such a token has the warning anywhere in what the page's code uses, a function or a
      longer text too (<code>{'"Bearer sk_live_…"'}</code>). Any other value, such as an <code>apiKey</code>, has no warning: many are
      made to be public.
    </p>
    <p>
      <code>fk dev</code> does this within each file only: its bundle, served to your machine, can have more of the server's code than the
      build's.
    </p>
    <p>
      A private key (<code>-----BEGIN PRIVATE KEY-----</code> and its text) in the browser's code stops <code>fk build</code> and{" "}
      <code>fk check</code>, which name the file and who imports it. Other secrets have no form fk can tell: never write one in code a
      component uses.
    </p>
    <p>
      A file of <code>public/</code> whose name starts with a dot (<code>.env</code>, <code>.git/</code>, <code>.DS_Store</code>) is not
      sent, nor copied into the build: one left there by mistake does not leak. <code>.well-known/</code> is sent.
    </p>
    <p>
      An image, a font, a sound or a video that a <code>load</code> imports is sent to the browser, as one a component imports. A file only
      the server should read, whatever its type, is imported <code>{'with { type: "file" }'}</code>: it stays on the server. So does any
      other type of file that only the server's code imports (a key, a mail's template), and <code>fk build</code> warns of one without it.
    </p>
    <h2>Guarding pages</h2>
    <p>
      Guard a folder with its middleware, not with a layout's load. A navigation asks for each route's data on its own, so a page's data
      request does not run its layout's load. A folder's <code>middleware.ts</code> runs for the page, for its data and for its endpoints:
      see <a href="/docs/middleware">Middleware</a>.
    </p>
    <h2>One reader's data, another's page</h2>
    <p>
      A module's signal or store is one for the whole server. Written with a reader's data while a page renders, it is sent to the others.{" "}
      <code>fk dev</code> warns of the line: see <a href="/docs/server#shared">Server rendering</a>.
    </p>
    <h2>Input from the network</h2>
    <p>
      A load's <code>params</code> and query, an endpoint's body and a server function's arguments all come from the network. Check them
      before they reach a database. A function typed <code>(slug: string)</code> gets whatever was posted: a number, an object, a{" "}
      <code>FormData</code>. Then check that the caller may touch what they ask for: a folder's
      middleware checks the page's parameters, which the caller chooses too, not the function's arguments (see{" "}
      <a href="/docs/middleware#nested">Middleware</a>).
    </p>
    <Code title="lib/notes.ts">{`
      import { error, locals, server } from "fk/routes";
      import { z } from "zod";

      const Rename = z.object({ id: z.string(), title: z.string().max(200) });

      // a server function is a public endpoint: its input checked by the schema, the caller checked here
      export const renameNote = server(Rename, async ({ id, title }) => {
        const user = locals().user;
        if (!user) return error({ message: "Sign in" }, 401);
        const note = await db.note(id);
        if (note?.ownerId !== user.id) return error({ message: "Not yours" }, 404); // 404, not 403: do not say it exists
        return db.renameNote(id, title);
      });
    `}</Code>
    <ul class="points">
      <li>
        <b>Endpoints refuse writes from another site.</b> A <code>POST</code>, <code>PUT</code>, <code>PATCH</code> or{" "}
        <code>DELETE</code> whose <code>Origin</code> is another host (or another scheme, where fk knows the one asked) gets 403, unless the
        file lists it (<code>export const origins</code>). So does one with no <code>Origin</code> that says it is cross-site
        (<code>Sec-Fetch-Site</code>).
        Each endpoint still checks who is calling: see <a href="/docs/api-routes">API routes</a>.
      </li>
      <li>
        <b>A server function is a public endpoint too.</b> The middleware of its file's folder guards it; a module outside{" "}
        <code>routes/</code> gets the root's only. A call from another site gets 403. Only <code>server()</code> functions can be called,
        and every one can, whether a page calls it or not. See <a href="/docs/server-functions">Server functions</a>.
      </li>
      <li>
        <b>A server function's body is 10 MB at most,</b> or its <code>maxSize</code>: see{" "}
        <a href="/docs/uploads">File uploads</a>.
      </li>
      <li>
        <b>An uploaded file's name and type are the client's.</b> Its name is never a path (what comes before the last <code>/</code> is
        dropped), but write it under a name of the app's own: see <a href="/docs/uploads">File uploads</a>.
      </li>
      <li>
        <b>A form has 1000 fields at most, and a call 1000 files,</b> or the function's <code>maxFields</code>: more gets 413 before the
        form is made. With a schema, a field's name has 32 parts at most (<code>address.street</code>: 2).
      </li>
    </ul>
    <h2>Redirects</h2>
    <p>
      A redirect leaves the app only for a page. <code>navigate()</code>, and a load's or a server function's <code>redirect()</code>{" "}
      followed in the browser, go to <code>http(s)</code> URLs only. A <code>javascript:</code> or <code>data:</code> URL, such as a{" "}
      <code>?next=</code> from a user, goes nowhere, and <code>redirect()</code> to a <code>javascript:</code> URL is an error on the
      server (a static build would write it as a link).
    </p>
    <p>
      Another site's URL is still followed. Check a <code>next</code> you did not write by the origin of the URL it makes, not by its text: a
      browser drops a tab or a line break from a URL, and <code>"/\t/evil.com"</code> is another site's.
    </p>
    <Code title="routes/login.ts">{`
      // after the sign-in, back where the reader was: a path of this site, never another site's URL
      const safeNext = (next: string | null, from: URL) => {
        const to = URL.parse(next || "/", from);
        if (to?.origin !== from.origin) return "/";
        return to.pathname.replace(/^\\/+/, "/") + to.search + to.hash;      // one slash: "/.//evil.com" is the path //evil.com
      };

      export const POST = async ({ request, url }: HandlerArgs<"/login">) => {
        // … the password checked, session().set({ userId })
        return redirect(safeNext(url.searchParams.get("next"), url));
      };
    `}</Code>
    <h2>Cookies</h2>
    <ul class="points">
      <li>
        <b>
          <code>cookies().set</code>
        </b>{" "}
        refuses a <code>path</code> or a <code>domain</code> with a <code>;</code>, so one taken from a request cannot add attributes. For a
        session, a name that starts with <code>__Host-</code> keeps other subdomains from setting it.
      </li>
      <li>
        <b>A form's result is shown, not trusted.</b> <a href="/docs/forms"><code>formResult()</code></a> reads a cookie the browser sends
        back, <code>__Host-fk-form</code>: a browser takes it from the site's own host only, not from a sibling subdomain. With{" "}
        <code>SESSION_SECRET</code> set (the sessions' secret) it is signed too, with the minute it lasts. fk escapes it as any text, and
        its page is <code>no-store</code>. Grant nothing on what it says (a "paid", a role): read that from your own data.
      </li>
      <li>
        <b>A page made from the visitor's cookies is theirs.</b> One whose middleware, load or endpoint read or set a cookie (a{" "}
        <code>session()</code> too) is sent with <code>Cache-Control: private</code> and <code>Vary: Cookie</code>, so a CDN caching pages
        never gives it to another visitor. A <code>Cache-Control</code> the app sets stays as it is.
      </li>
      <li>
        <b>Behind a proxy,</b> have it pass on the site's host (<code>Host</code> or <code>X-Forwarded-Host</code>) and{" "}
        <code>X-Forwarded-Proto</code>. fk reads them to tell the site's own forms from another site's, and to set cookies{" "}
        <code>Secure</code>. A build's server sets them <code>Secure</code> on <code>localhost</code> too (nginx's{" "}
        <code>proxy_pass http://localhost:3000</code> sends that host); only <code>fk dev</code> over plain HTTP leaves it off.
      </li>
    </ul>
    <h2>Errors</h2>
    <p>
      A build never shows an error's details. <code>dist/server.js</code> answers a bare 500 whatever <code>NODE_ENV</code> is, and the
      stack goes to the server's log. <code>fk dev</code> shows it, and listens on this machine only unless given <code>--host</code>.
    </p>
    <h2>Left to the app</h2>
    <p>
      <b>Security headers</b> (<code>Content-Security-Policy</code>, <code>X-Content-Type-Options</code>, <code>X-Frame-Options</code>,{" "}
      <code>Strict-Transport-Security</code>): fk sets none. The root's <code>middleware.ts</code> adds them to every answer with{" "}
      <code>onResponse</code>:
    </p>
    <Code title="routes/middleware.ts">{`
      import { nonce, type MiddlewareArgs } from "fk/routes";

      // the headers fk does not set, on every answer
      export default ({ onResponse }: MiddlewareArgs<"/middleware">) => {
        onResponse((response) => {
          const h = response.headers;
          h.set("content-security-policy", \`default-src 'self'; script-src 'self' 'nonce-\${nonce()}'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'\`);
          h.set("x-content-type-options", "nosniff");
          h.set("referrer-policy", "strict-origin-when-cross-origin");
          h.set("strict-transport-security", "max-age=63072000; includeSubDomains");
        });
      };
    `}</Code>
    <p id="nonce">
      <code>nonce()</code> is the request's own, new for each. A page that <a href="/docs/server">streams</a> puts its content in place
      with small inline scripts, and fk writes the nonce on them: a policy without it leaves the fallback on the page until the app's
      bundle arrives. A script injected in the page has none, and does not run; <code>'unsafe-inline'</code> would let it. A page written
      at the build (<a href="/docs/static-pages">prerender()</a>) has no such script.
    </p>
    <p>
      <b>Limits</b> other than a server function's body are a proxy's or the app's to set: how large an endpoint's body is (Bun takes
      128 MB by default), and how often one client may call.
    </p>
  </>
);
