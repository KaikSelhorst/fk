// The Lab's study of "A layout's data below it": /lab/layout-data (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "layout-data",
  title: "A layout's data below it",
  question: "How do a page, its components and its load use the data a layout above it loaded (the signed-in user, a menu's " +
    "categories), typed, without loading it twice?",
  status: "built",
  chosen: "hook-and-parent",
  criteria: [
    { key: "inLoad", label: "In load", hint: "a page's load can use it on the server, before the page renders" },
    { key: "clear", label: "Explicit", hint: "where the data comes from is written, no names colliding" },
  ],
  notes: [
    "Built (unreleased): `layoutData(\"/posts/layout\")` in fk/routes, by the layout file's key, in any component " +
      "below it: a signal of what its load returned (the layout's own data, no second request), typed by that load. " +
      "A key that is no layout is a type error; a layout not around the component throws, naming the ones that are. " +
      "+64 B gzip for every app with file routing.",
    "Built (unreleased): `await parent(\"/posts/layout\")` in a page's or a nested layout's load, typed by that " +
      "layout's load. A request's loads are kept by route (on the Request): the layout's own data and every parent() " +
      "share one run, across render passes and in a navigation's data request (measured: the layout's load called " +
      "once). A redirect the layout gives is the page's too. Server only: `serverLoad` is passed to FileRouter by " +
      "fk's generated server, the browser never imports it (+33 B gzip; +334 B when it lived in FileRouter).",
    "In a navigation where both the layout and the page load, the layout's load runs for its own data request and " +
      "again for the page's parent(): two requests, each loading it once.",
    "The type cannot tell whether the layout is around the page that calls it: a component does not know which " +
      "page renders it. Whatever is chosen, that stays a runtime error.",
    "No implicit cache: data used twice is loaded once because the framework passes it along, not because a cache " +
      "remembered a request.",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `// +layout.server.ts
export const load = async ({ locals }) => ({ user: locals.user });

// +page.server.ts
export const load = async ({ parent, params }) => {
  const { user } = await parent();
  return { posts: await db.posts(user.id) };
};
// +page.svelte: data.user and data.posts, merged`,
      complaints: [
        "Layout and page data merged into one `data`: a key with the same name in both, the page's wins silently",
        "`await parent()` early in a load makes the loads run one after the other (a waterfall), a frequent " +
          "performance note in its docs",
      ],
    },
    {
      name: "Remix / React Router 7",
      code: `// routes/posts.tsx exports a loader; a child reads it
const { user } = useRouteLoaderData("routes/posts");`,
      complaints: [
        "The id is a string with no type: the data is `unknown` unless cast (typed only with typegen in v7)",
        "A child's loader cannot read its parent's: both load the user, or a cache or context is set up by hand",
      ],
    },
    {
      name: "TanStack Router",
      code: `const { user } = useLoaderData({ from: "/posts" });
// in a child's loader: context from beforeLoad, typed down the tree
loader: ({ context }) => db.posts(context.user.id)`,
      complaints: ["Typed and complete, at the cost of a large API: `beforeLoad`, context, `from` on every hook"],
    },
    {
      name: "Next.js (App Router)",
      code: `// layout.tsx and page.tsx each call it; fetch is deduplicated per request
const user = await getUser();`,
      complaints: [
        "No way to pass data from a layout to its page: each fetches again and relies on request memoization or " +
          "React's `cache()`",
        "The implicit caching that makes it work is the most complained-about part of the App Router",
      ],
    },
  ],
  options: [
    {
      id: "hook-and-parent",
      name: "The hook, and parent() in load",
      summary: "Components read a layout's data with `layoutData(key)` (built); a page's or a nested layout's load reads it " +
        "with `await parent(key)`, typed by that layout's load, which runs once per request and navigation.",
      code: `// routes/posts/layout.tsx
export const load = async ({ request }: LoadArgs<"/posts/layout">) => ({ user: await session(request) });

// routes/posts/[slug].tsx
export const load = async ({ params, parent }: LoadArgs<"/posts/[slug]">) => {
  const { user } = await parent("/posts/layout"); // the layout's load, run once
  return db.post(params.slug, user.id);
};

const Sidebar = () => <p>{layoutData("/posts/layout").value.user.name}</p>;`,
      pros: [
        "Covers both places: components and loads",
        "Explicit and typed by the file's key, as the rest of typed routes",
        "Loaded once: the layout's load is shared, no cache",
      ],
      cons: [
        "`await parent()` at the top of a load waits for the layout's (a waterfall), as in SvelteKit: started " +
          "early, the two run side by side",
        "In a navigation the page's data request needs the layout's result on the server: the layout's load runs " +
          "there too, or its data is sent with the request",
      ],
      cost: "the hook: +64 B gzip (measured); parent: server only, nothing in the browser (estimated)",
      scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 4, inLoad: 5, clear: 5 },
      recommended: true,
    },
    {
      id: "hook",
      name: "The hook alone (what is built)",
      summary: "`layoutData(key)` in components; a load that needs the layout's data loads it again.",
      code: "const user = layoutData(\"/posts/layout\").value.user;",
      pros: ["Built and tested", "Nothing more to learn"],
      cons: ["A page's load cannot use it: the signed-in user loaded twice"],
      cost: "+64 B gzip (measured)",
      scores: { dx: 4, performance: 3, size: 4, effort: 5, familiar: 4, inLoad: 1, clear: 5 },
    },
    {
      id: "merged",
      name: "Merged into the page's data",
      summary: "The page's `data` holds its layouts' data too (SvelteKit's `data`), typed by intersecting their loads.",
      code: "export default (p: PageProps<typeof load, \"/posts/layout\">) => <p>{p.data.user.name} {p.data.title}</p>;",
      pros: ["Nothing to call in the page", "Familiar to SvelteKit users"],
      cons: [
        "A field with the same name in the layout and the page: one hides the other",
        "Only the page gets it: a component below reads it through props or a hook anyway",
        "Every page carries its layouts' data in its props, used or not",
      ],
      cost: "types; a merge per navigation",
      scores: { dx: 4, performance: 4, size: 4, effort: 3, familiar: 4, inLoad: 2, clear: 2 },
    },
    {
      id: "context",
      name: "The layout passes it down itself",
      summary: "No API: the layout gives its data through a `context()`, the page reads its `.value`.",
      code: `export const User = context<User | null>(null);
// layout: <User value={p.data.user}>{p.children}</User>
const user = User.value;`,
      pros: ["Nothing new in fk: plain context", "The layout decides what it shares"],
      cons: ["A context per layout, written by hand", "Not in a load", "Typed by hand, not by the load"],
      cost: "nothing in fk",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, inLoad: 1, clear: 4 },
    },
    {
      id: "reload",
      name: "Load it again where needed",
      summary: "Each load and component that needs the user gets it again (Next.js), relying on deduplication.",
      code: "export const load = async ({ request }) => ({ user: await session(request), posts: … });",
      pros: ["No API at all"],
      cons: ["Loaded twice, or an implicit per-request cache: what fk does not do", "The same code in many loads"],
      cost: "a second load per request",
      scores: { dx: 2, performance: 2, size: 5, effort: 5, familiar: 3, inLoad: 3, clear: 3 },
    },
  ],
};
