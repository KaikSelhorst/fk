// /docs/server: the Server rendering guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { StreamingFlow } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Server rendering in fk: templates compiled to strings on the server, streamed with Suspense, then hydrated without creating nodes again.";

export default () => <GuidePage slug="server" description={description} Page={Server} />;

const Server = () => (
  <>
    <h1>Server rendering</h1>
    <p>
      With <code>routes/</code> (or a <a href="/docs/own-server">server of your own</a>) the same components render on the server: each
      template is compiled to a string builder, there is no DOM on the server. The browser then <b>hydrates</b>: it takes over the server's
      nodes, creating none again, and only then runs the app's code that needs the page.
    </p>
    <ul class="points">
      <li>
        <b>Streaming.</b> The page is sent as soon as what it loads outside any <code>Suspense</code> has loaded; each boundary's content follows
        when its data does, put in place by a small script.
      </li>
      <li>
        <b>Data once.</b> A page's <code>load</code> and the resources load on the server; their values go with the page, and the browser starts
        with them instead of asking again. They go as JSON, and the server renders them as the browser gets them: a <code>Date</code> is its
        string, a <code>Map</code> an object, and a <code>BigInt</code> is the resource's error.
      </li>
      <li>
        <b>Search engines.</b> A crawler gets the whole page at once, with its complete head (see <a href="/docs/head">Head and status</a>).
      </li>
      <li>
        <b>Mismatches.</b> In development, what the browser renders differently from the server is reported in the console.
      </li>
    </ul>
    <StreamingFlow />
    <Code title="routes/posts/[slug].tsx">{`
      import { resource, Suspense } from "fk";
      import { comments } from "../../lib/posts"; // a server function

      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug); // fast: in the first bytes

      const Comments = (p: { slug: string }) => {
        const list = resource(() => p.slug, comments);                // slow: streamed after
        return <ul>{list.value?.map((c) => <li>{c.text}</li>)}</ul>;
      };

      export default (p: PageProps<typeof load>) => (
        <article>
          <h1>{p.data.title}</h1>
          <div innerHTML={p.data.html} />
          <Suspense fallback={<p>Loading comments…</p>}>
            <Comments slug={p.data.slug} />
          </Suspense>
        </article>
      );
    `}</Code>
    <p>
      Without the <code>Suspense</code>, the page would wait for the comments before sending a byte. With it, the reader sees the post after
      the load's 20 ms, not the comments' 1.4 s; a crawler still gets everything, in the same response. What a streamed boundary throws
      once its data is there shows the <code>ErrorBoundary</code> around it, in place of all it holds, as a page sent at once does (the
      status and the head tags already sent stay); a <code>redirect()</code> thrown then sends the browser there. With no{" "}
      <code>ErrorBoundary</code>, a page of <code>routes/</code> shows its <a href="/docs/error-pages">error page</a>; on your own server,
      the boundary says the status, the rest of the page goes on, and the browser renders that part again.
    </p>
    <Code>{`
      const Clock = () => {
        const now = signal(""); // the server sends it empty
        onMount(() => {
          // the browser only: window, timers, the DOM
          const id = setInterval(() => (now.value = new Date().toLocaleTimeString()), 1000);
          onCleanup(() => clearInterval(id));
        });
        return <time>{now.value}</time>;
      };
    `}</Code>
    <p>
      On the server <code>effect()</code> and <code>onMount()</code> do not run, and a <code>Portal</code> renders when hydrated: code that
      needs the browser goes in them.
    </p>
    <p>
      The page is there before its script. What the reader does meanwhile stays (a text typed, a box checked, a{" "}
      <code>&lt;details&gt;</code> opened), and once the page is hydrated your handlers get the <code>input</code> and the{" "}
      <code>change</code> they missed, so the signals follow.
    </p>
    <h2 id="shared">One module, every reader</h2>
    <p>
      In the browser a module is one page's. On the server it is loaded once, for every request: a signal or a store at its top level, given
      a reader's name while a page renders, has it for the next reader too.
    </p>
    <Code title="lib/user.ts">{`
      export const user = signal<string | null>(null);   // user.value = data.name in a layout: every reader's on the server
    `}</Code>
    <p>What belongs to a request goes in what fk keeps for each:</p>
    <ul class="points">
      <li>
        a <code>load</code>'s data: <code>props.data</code>, or <code>layoutData("/layout").value</code> below it;
      </li>
      <li>
        a <a href="/docs/middleware">middleware</a>'s <code>locals</code>, read by the loads, endpoints and server functions;
      </li>
      <li>
        a <a href="/docs/components">context</a> given in the layout, or a signal made in the component.
      </li>
    </ul>
    <p>
      <code>fk dev</code> warns, with the file and the line, when a request writes a module's signal or store. A module's signal written in
      an event or in <code>onMount()</code>, which only the browser runs, is one page's, and right.
    </p>
  </>
);
