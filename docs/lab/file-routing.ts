// The Lab's study of "File-based routing and route data": /lab/file-routing (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "file-routing",
  title: "File-based routing and route data",
  question: "How does an app declare its pages and the data each one needs?",
  status: "built",
  chosen: "load",
  options: [
    {
      id: "load",
      name: "Route files with a load export",
      summary: "A file per route; `load` runs on the server before the page renders, its result is the page's props. " +
        "`layout.tsx` is a reserved name: a folder's layout, never a page.",
      code: `// routes/layout.tsx        →  wraps every page (children)
// routes/index.tsx         →  /
// routes/posts/[slug].tsx  →  /posts/[slug]
// routes/[...rest].tsx     →  anything else (a 404)
// a page at /layout: routes/layout/index.tsx

// routes/posts/[slug].tsx
export const load = ({ params }) => db.post(params.slug);

export default (p: { data: Post }) => (
  <article>
    <title>{p.data.title}</title>
    <h1>{p.data.title}</h1>
  </article>
);`,
      pros: ["No route table to keep", "Data and page side by side, typed", "Known from SvelteKit and Remix"],
      cons: [
        "The page waits for its data (no streaming per part unless load returns promises)",
        "A build step to scan the files",
      ],
      cost: "~1 kB gzip of route manifest and loader glue in the browser",
      scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 5 },
      recommended: true,
    },
    {
      id: "resource",
      name: "Route files, data in the component",
      summary: "A file per route; data stays a `resource` in the component, streamed by its Suspense as today.",
      code: `// routes/posts/[slug].tsx
export default () => {
  const p = params<"/posts/[slug]">();
  const post = resource(() => p.value.slug, getPost);
  return <Suspense fallback={<Spinner />}><Post post={post.value} /></Suspense>;
};`,
      pros: ["Nothing new to learn: today's resource", "Streams each part as its data arrives", "Smallest"],
      cons: [
        "Data fetched where it is rendered: waterfalls in nested layouts",
        "The fetch code runs in the browser too (an API to call)",
      ],
      cost: "~0.4 kB gzip (the file router only)",
      scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 3 },
    },
    {
      id: "code",
      name: "Routes in code, a loader prop",
      summary: "Keep `<Route>` in JSX and add `loader`, run before the route renders (on the server first).",
      code: `<Router>
  <Route path="/posts/[slug]" component={Post}
         loader={({ params }) => getPost(params.slug)} />
</Router>

const Post = () => {
  const post = useLoaderData<typeof getPost>();
  return <h1>{post.value.title}</h1>;
};`,
      pros: ["No file scanning, no build step", "Works in apps that already use fk/router"],
      cons: ["A route table to maintain", "Loaders far from their page"],
      cost: "~0.5 kB gzip in fk/router",
      scores: { dx: 3, performance: 4, size: 4, effort: 5, familiar: 4 },
    },
  ],
};
