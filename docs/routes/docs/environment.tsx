// /docs/environment: the Environment variables guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Environment variables in fk: process.env on the server, .env files loaded by Bun, and only PUBLIC_ variables in the browser.";

export default () => <GuidePage slug="environment" description={description} Page={Env} />;

const Env = () => (
  <>
    <h1>Environment variables</h1>
    <p>
      Read them with <code>process.env</code>, as in any Bun program. Bun loads the <code>.env</code> file of the folder a command runs in:{" "}
      <code>fk dev</code>, <code>fk build</code> or the built server. Run from another folder (<code>fk build app</code>), fk also reads the
      app's own <code>.env</code>, <code>.env.local</code> over it, a variable already set kept. The name decides what reaches the browser:
      only variables named <code>PUBLIC_…</code>.
    </p>
    <Code title=".env">{`
      PUBLIC_SITE_NAME=My blog
      DATABASE_URL=postgres://user:secret@db/blog
    `}</Code>
    <Code title="routes/index.tsx">{`
      import { db } from "../lib/db"; // reads process.env.DATABASE_URL

      export const load = () => db.posts(); // on the server: any variable

      export default (p: { data: Post[] }) => (
        <>
          <h1>{process.env.PUBLIC_SITE_NAME}</h1> {/* on the server and in the browser */}
          {p.data.map((post) => <a href={\`/posts/\${post.slug}\`}>{post.title}</a>)}
        </>
      );
    `}</Code>
    <h2>On the server</h2>
    <p>
      A page's <code>load</code>, a <code>server()</code> function, an endpoint and a middleware read every variable. They read them when
      the server runs, so the same build moves between machines with its secrets.
    </p>
    <h2>In the browser</h2>
    <p>
      Only <code>process.env.PUBLIC_NAME</code>, written out in full. <code>fk build</code> and <code>fk dev</code> write its value into
      the bundle when they build it; a variable that is not set is <code>undefined</code>.
    </p>
    <p>
      The server built alongside has the same value, so a page and its hydration agree. Changing the value means building again.
    </p>
    <p>
      <code>process.env.NODE_ENV</code> is <code>"production"</code> in a build, on the server and in the browser, whatever the shell
      had.
    </p>
    <h2>A mistake stops the build</h2>
    <p>
      Code that reaches the browser (a component, or a module it imports) can only read <code>PUBLIC_</code> variables. Any other stops
      the build, with the file, the line and the fix.
    </p>
    <Code title="routes/index.tsx">{`
      export default () => <p>{process.env.DATABASE_URL}</p>; // a secret, in code the browser gets
    `}</Code>
    <Code title="terminal">{`
      $ fk build
      error: routes/index.tsx:1: process.env.DATABASE_URL in code that runs in the browser. fk expected only
      PUBLIC_ variables there: they are written into the browser's bundle when it is built, so a secret would
      be public. Read DATABASE_URL on the server, in the page's load or a server() function, and pass the page
      what it needs; or name it PUBLIC_DATABASE_URL if its value may be public.
    `}</Code>
    <p>The fix keeps the secret on the server:</p>
    <Code title="routes/index.tsx">{`
      export const load = async () => ({ posts: await db.posts() }); // db reads DATABASE_URL, on the server

      export default (p: PageProps<typeof load>) => <ul>{p.data.posts.map((post) => <li>{post.title}</li>)}</ul>;
    `}</Code>
    <ul class="points">
      <li>
        <b>One way, written out.</b> The build also stops at <code>process.env</code> read whole (<code>{"const { A } = process.env"}</code>
        , <code>process.env[name]</code>), at <code>import.meta.env</code> and at <code>Bun.env</code> in browser code.
      </li>
      <li>
        <b>Not checked:</b> a page's <code>load</code> and a <code>server()</code> function's body. They are not in the browser's code.
      </li>
    </ul>
  </>
);
