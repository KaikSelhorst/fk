// /docs/async: the Async data guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Async data in fk: a resource is a signal that loads, with live loading and error states, and Suspense shows a fallback while it waits.";

export default () => <GuidePage slug="async" description={description} Page={Async} />;

const Async = () => (
  <>
    <h1>Async data</h1>
    <p>
      A <b>resource</b> is async data as a signal. It loads when created and again when its source changes; <code>loading</code> and{" "}
      <code>error</code> are live too (read as they are, without <code>.value</code>). A <code>Suspense</code> around shows its fallback while
      a resource read inside waits for its first value.
    </p>
    <Code>{`
      import { resource, Suspense } from "fk";

      const User = (p: { id: number }) => {
        const user = resource(() => p.id, (id, { signal }) => fetch(\`/api/users/\${id}\`, { signal }).then((r) => r.json()));
        return <h2>{user.value?.name}</h2>;
      };

      <Suspense fallback={<p>Loading…</p>}>
        <User id={id.value} />
      </Suspense>
    `}</Code>
    <h2>Loading and failing</h2>
    <p>
      Without a <code>Suspense</code>, the component shows its own states. <code>loading</code> is true while a load is in flight, the
      first or one after a change. <code>error</code> is what the last load threw, cleared by the next that succeeds. Meanwhile, the value
      stays the last good one: a search keeps its results while it looks again.
    </p>
    <Code>{`
      const results = resource(() => query.value, (q, { signal }) => search(q, { signal }));

      <>
        {results.loading && <span class="spinner" />}
        {results.error ? <p class="error">Search failed: {(results.error as Error).message}</p> : null}
        <ul>{results.value?.map((r) => <li>{r.title}</li>)}</ul>
      </>
    `}</Code>
    <h2>Its source</h2>
    <p>
      The source is what it loads for: a signal, a getter or a value. A new source starts a new load and aborts the one in flight (through
      its <code>signal</code>), so an answer for an old query never lands after the new one. <code>null</code>, <code>undefined</code> or{" "}
      <code>false</code> loads nothing and keeps the last value: a resource that waits for something to be chosen.
    </p>
    <Code>{`
      // nothing loads until a user is picked; picking another aborts the previous fetch
      const profile = resource(
        () => selectedId.value,                       // null until a row is clicked
        (id, { signal }) => fetch(\`/api/users/\${id}\`, { signal }).then((r) => r.json()),
      );

      // no source: loads once
      const me = resource(() => fetch("/api/me").then((r) => r.json()));
    `}</Code>
    <h2>Where the Suspense goes</h2>
    <p>
      Around what loads, not around the page. A <code>Suspense</code> waits again when a component that comes into it later loads its first
      value, and all its content is out of the page meanwhile. Around the whole page, a click far down leaves a page one line high: the
      browser puts it at its top, and it stays there once the content is back. Around what loads, the rest of the page stays, and so does
      the reader.
    </p>
    <Code>{`
      <Article />
      <button onClick={() => (picked.value = 1)}>More</button>
      <Suspense fallback={<p>Loading…</p>}>
        {picked.value > 0 && <About id={picked.value} />}
      </Suspense>
    `}</Code>
    <p>
      What is scrolled inside the <code>Suspense</code> (a list, a <code>VirtualList</code>) is back at its place with the content. A list
      that grows under a "More" button needs none: give its resource a first value (below), and it shows what it has while it loads.
    </p>
    <h2>Again, and before the server answers</h2>
    <p>
      <code>refetch()</code> loads again with the same source (a refresh button, a poll). <code>mutate(value)</code> sets the value now,
      before the server answers: an optimistic update, which the load in flight (or the next) replaces with the truth.
    </p>
    <Code>{`
      const todos = resource(() => getTodos());     // a server function: the resource holds its data

      const add = async (text: string) => {
        todos.mutate([...(todos.value ?? []), { text, done: false }]); // shown at once
        await addTodo(text);                                            // the server
        todos.refetch();                                                // then its answer
      };

      setInterval(() => todos.refetch(), 30_000);   // a poll (in a component: clear it with onCleanup)
    `}</Code>
    <h2>A first value</h2>
    <p>
      <code>initial</code> is the value until the first load ends: the component renders with it at once, and a resource with one does not
      suspend. The fetcher's <code>value</code> is the one it has now, for a load that builds on the last (more items).
    </p>
    <Code>{`
      // getFeed(page): the page's items, an array
      const feed = resource(() => page.value, async (page, { value }) => [...(value ?? []), ...(await getFeed(page))], { initial: [] });
      // feed.value is [] at once, then grows by a page each time page changes
    `}</Code>
    <p>
      Components loaded on first use (<code>lazy</code>) wait in a <code>Suspense</code> too: see{" "}
      <a href="/docs/control-flow#code-splitting">Control flow</a>.
    </p>
    <h2>From a server function</h2>
    <p>
      A resource whose fetcher calls a <a href="/docs/server-functions">server function</a> holds the call's data, not its{" "}
      <code>{"{ data }"}</code>. An <code>error()</code> the function gives is the resource's <code>error</code>, a{" "}
      <code>Response</code> with its status and body: shown where the resource is read, as any load that failed (an{" "}
      <code>ErrorBoundary</code> does not get it: a resource's error is never thrown).
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { resource } from "fk";
      import { countLikes } from "../../lib/posts"; // export const countLikes = server(async (slug: string) => …)

      export default (p: PageProps<typeof load>) => {
        const likes = resource(() => p.data.slug, countLikes); // a number: the call's data
        return likes.error ? <p>Likes unavailable ({(likes.error as Response).status})</p> : <p>{likes.value ?? "…"} likes</p>;
      };
    `}</Code>
    <p>
      What the fetcher makes of the call is its own: <code>{"async (slug) => (await countLikes(slug)).data ?? 0"}</code> holds that value,
      and handles the error itself. Called from code (a click), the call is <code>{"{ data, error }"}</code>, as always.
    </p>
  </>
);
