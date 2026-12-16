// /docs/ai/mistakes: what AI assistants get wrong in fk (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description =
  "What AI assistants get wrong in fk, habits from React, Solid and Next.js: hooks, re-renders, className, Link, Show, \"use client\", fetching in effects, npm. Each with what fk does instead.";

export default () => <GuidePage slug="ai/mistakes" description={description} Page={Mistakes} />;

const Mistakes = () => (
  <>
    <h1>Common mistakes</h1>
    <p class="lead">
      An assistant brings the habits of the frameworks it learned from. Each below is what it writes, then what fk does instead. The same
      rules open <a href="/llms-small.txt">llms-small.txt</a>, so an assistant that read it starts without them, and{" "}
      <a href="/docs/ai/debugging#check">fk check</a> finds most of them in the code: an import from React, <code>useState</code>,{" "}
      <code>&lt;Show&gt;</code>, <code>className</code>, <code>"use client"</code>, a prop read once.
    </p>
    <h2 id="runs-once">A component runs once</h2>
    <p>
      There is no re-render. A value computed in the component's body is computed once; read the signal where it is shown, and that place
      updates alone (the compiler warns about the first). See <a href="/docs/reactivity">Reactivity</a>.
    </p>
    <Code title="what it writes">{`
      const Badge = () => {
        const label = count.value > 9 ? "many" : "few"; // read once: never changes
        return <b>{label}</b>;
      };
    `}</Code>
    <Code title="fk">{`
      const Badge = () => <b>{count.value > 9 ? "many" : "few"}</b>;

      // or, used in several places:
      const label = memo(() => (count.value > 9 ? "many" : "few"));
    `}</Code>
    <h2 id="state">State is a signal</h2>
    <p>
      No <code>useState</code>, no setter, no getter call: <code>.value</code> to read and to write.
    </p>
    <Code title="what it writes">{`
      const [count, setCount] = useState(0);   // React
      const [count, setCount] = createSignal(0); // Solid: count()
    `}</Code>
    <Code title="fk">{`
      const count = signal(0);
      <button onClick={() => count.value++}>{count.value}</button>;
    `}</Code>
    <h2 id="effects">Effects without dependency arrays</h2>
    <p>
      An effect runs again when what it read changes: nothing to list. Code that runs once in the browser is <code>onMount</code>, cleanup
      is <code>onCleanup</code>.
    </p>
    <Code title="what it writes">{`
      useEffect(() => {
        localStorage.setItem("theme", theme);
      }, [theme]);
    `}</Code>
    <Code title="fk">{`
      effect(() => {
        localStorage.setItem("theme", theme.value);
      });
      onMount(() => input.focus());
    `}</Code>
    <h2 id="html">HTML's own names</h2>
    <p>
      <code>class</code> and <code>for</code> (<code>className</code> and <code>htmlFor</code> are errors), <code>onClick</code> and{" "}
      <code>onInput</code> for events, <code>&lt;a href&gt;</code> for a link (the router takes it over), a{" "}
      <code>&lt;title&gt;</code> written anywhere for the head.
    </p>
    <Code title="what it writes">{`
      <Link href="/about" className="nav">About</Link>
      <Head><title>About</title></Head>
    `}</Code>
    <Code title="fk">{`
      const Nav = () => (
        <>
          <a href="/about" class="nav">About</a>
          <title>About</title>
        </>
      );
    `}</Code>
    <h2 id="control-flow">Conditions and lists in JavaScript</h2>
    <p>
      <code>?:</code> and <code>&&</code> for a condition, <code>.map()</code> for a list: no <code>Show</code>, no <code>Index</code>. See{" "}
      <a href="/docs/control-flow">Control flow</a>.
    </p>
    <Code title="what it writes">{`
      <Show when={user()} fallback={<Login />}><Profile /></Show>
    `}</Code>
    <Code title="fk">{`
      const Account = () => (
        <>
          {user.value ? <Profile /> : <Login />}
          <ul>{todos.value.map((t) => <li>{t.text}</li>)}</ul>
        </>
      );
    `}</Code>
    <h2 id="data">Data from the load, server code in server()</h2>
    <p>
      A page's data is its <code>load</code>, run on the server before it renders; what the UI calls after is a <code>server()</code>{" "}
      function. No <code>"use client"</code>, <code>"use server"</code> or <code>"use cache"</code>, and no fetch in an effect for the
      page's own data. See <a href="/docs/data">Loading data</a> and <a href="/docs/server-functions">Server functions</a>.
    </p>
    <Code title="what it writes">{`
      "use client";
      export default function Post({ slug }) {
        const [post, setPost] = useState(null);
        useEffect(() => { fetch("/api/posts/" + slug).then((r) => r.json()).then(setPost); }, [slug]);
      }
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { server, type LoadArgs, type PageProps } from "fk/routes";

      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);

      export const like = server(async (slug: string) => db.like(slug));

      export default (p: PageProps<typeof load>) => (
        <article>
          <h1>{p.data.title}</h1>
          <button onClick={() => like(p.data.slug)}>Like</button>
        </article>
      );
    `}</Code>
    <h2 id="cache">Nothing cached unless asked</h2>
    <p>
      A page is rendered on each request. Static is <code>prerender()</code>; a cache is a <code>cache-control</code> header the app sets.
      Nothing is cached because of where a file is or what it fetches.
    </p>
    <Code title="fk">{`
      import { prerender } from "fk/routes";
      export const paths = prerender(); // this page is a file at the build
    `}</Code>
    <h2 id="bun">Bun, not Node</h2>
    <p>
      <code>bun add</code>, <code>bun test</code>, <code>bunx fk</code>; not <code>npm</code> or <code>npx</code>. The server may use Bun's
      APIs (<code>Bun.file</code>, <code>bun:sqlite</code>), except in a Cloudflare build. See <a href="/docs/installation">Installation</a>.
    </p>
    <h2 id="imports">Imports from fk's documented modules</h2>
    <p>
      The core from <code>"fk"</code>, the files' routing from <code>"fk/routes"</code>, navigation from <code>"fk/router"</code>; never{" "}
      <code>fk/internal</code>, which is what compiled code imports and changes without notice.
    </p>
  </>
);
