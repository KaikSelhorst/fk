// /docs/data: the Loading data guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Four ways to get data in fk, one job each: a route's load, a resource, a server function and an API route, picked by who asks and when.";

export default () => <GuidePage slug="data" description={description} Page={Data} />;

const Data = () => (
  <>
    <h1>Loading data</h1>
    <p>Four ways to get data, one job each. Pick by who asks for it and when.</p>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>When</th>
          <th>Runs</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>load</code> (<code>fk/routes</code>)
          </td>
          <td>the data a page needs to show itself; its failure is the page's status</td>
          <td>on the server, before the page; on a navigation, when the mouse rests on the link</td>
        </tr>
        <tr>
          <td>
            <code>server(fn)</code> (<code>fk/routes</code>)
          </td>
          <td>what the UI asks after the page shows: a click, a form, a search as you type</td>
          <td>on the server, called from the browser as a plain function</td>
        </tr>
        <tr>
          <td>
            an endpoint + <code>api</code> (<code>fk/api</code>)
          </td>
          <td>HTTP for any client: another app, a webhook, curl, a URL to share</td>
          <td>on the server, at a path of its own, any method</td>
        </tr>
        <tr>
          <td>
            <code>resource(source, fetcher)</code> (<code>fk</code>)
          </td>
          <td>async data in a component, loaded again when its source changes</td>
          <td>where the component renders; with routes, its value goes with the server's page</td>
        </tr>
      </tbody>
    </table>
    <p>
      They combine: a <code>resource</code> calling a server function is a page's data after it shows, and a server function or a{" "}
      <code>load</code> calls the database directly. How <code>load</code> and a resource differ on a navigation:{" "}
      <a href="/docs/file-routing#where-a-pages-data-goes">File routing</a>. Nothing of it is cached unless you say so.
    </p>
    <p>The four in one page, each for its own part:</p>
    <Code title="lib/posts.ts">{`
      import { server } from "fk/routes";

      // what the UI asks after the page shows: a click
      export const like = server(async (slug: string) => ({ likes: await db.like(slug) }));
      export const comments = server(async (slug: string, page: number) => db.comments(slug, page));
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { resource, signal } from "fk";
      import type { LoadArgs, PageProps } from "fk/routes";
      import { comments, like } from "../../lib/posts";

      // what the page needs to show itself: before the click, its 404 the page's
      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => (await db.post(params.slug)) ?? error({ message: "No such post" }, 404);

      export default (p: PageProps<typeof load>) => {
        const likes = signal(p.data.likes);
        const page = signal(1);
        const thread = resource(() => page.value, (n) => comments(p.data.slug, n)); // after it shows, page by page
        return (
          <article>
            <h1>{p.data.title}</h1>
            <button onClick={async () => { const { data } = await like(p.data.slug); if (data) likes.value = data.likes; }}>♥ {likes.value}</button>
            <ul>{thread.value?.map((c) => <li>{c.text}</li>)}</ul>
            <button onClick={() => page.value++}>More comments</button>
          </article>
        );
      };
    `}</Code>
    <Code title="routes/api/posts/[slug].ts">{`
      // the same post for any other client (a mobile app, a partner, curl): a path and a method
      export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug);
    `}</Code>
  </>
);
