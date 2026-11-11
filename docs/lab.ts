// The Lab: the features under study and their implementation options, to
// compare before one is chosen. Each option: how an app would write it,
// what it gives and costs, and a score per criterion (1–5, higher is better;
// estimates until built and measured). Add a feature here and it shows.

export type Criterion = "dx" | "performance" | "size" | "effort" | "familiar";

export const CRITERIA: { key: Criterion; label: string; hint: string }[] = [
  { key: "dx", label: "DX", hint: "how little an app writes and has to know" },
  { key: "performance", label: "Performance", hint: "speed at runtime, server and browser" },
  { key: "size", label: "Size", hint: "what an app carries (higher: smaller)" },
  { key: "effort", label: "Effort", hint: "how much there is to build (higher: less)" },
  { key: "familiar", label: "Familiar", hint: "how close to what developers know" },
];

export interface Option {
  id: string;
  name: string;
  summary: string;
  code: string;
  pros: string[];
  cons: string[];
  /** what it costs, as estimated or measured */
  cost: string;
  scores: Record<Criterion, number>;
  recommended?: boolean;
}

export interface Feature {
  slug: string;
  title: string;
  question: string;
  status: "studying" | "decided" | "built";
  /** the option chosen, once decided */
  chosen?: string;
  options: Option[];
}

export const FEATURES: Feature[] = [
  {
    slug: "file-routing",
    title: "File-based routing and route data",
    question: "How does an app declare its pages and the data each one needs?",
    status: "built",
    chosen: "load",
    options: [
      {
        id: "load",
        name: "Route files with a load export",
        summary: "A file per route; `load` runs on the server before the page renders, its result is the page's props. `layout.tsx` is a reserved name: a folder's layout, never a page.",
        code: `// routes/layout.tsx        →  wraps every page (children)
// routes/index.tsx         →  /
// routes/posts/[slug].tsx  →  /posts/:slug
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
        cons: ["The page waits for its data (no streaming per part unless load returns promises)", "A build step to scan the files"],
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
  const params = useParams<"/posts/:slug">();
  const post = resource(() => params.value.slug, getPost);
  return <Suspense fallback={<Spinner />}><Post post={post.value} /></Suspense>;
};`,
        pros: ["Nothing new to learn: today's resource", "Streams each part as its data arrives", "Smallest"],
        cons: ["Data fetched where it is rendered: waterfalls in nested layouts", "The fetch code runs in the browser too (an API to call)"],
        cost: "~0.4 kB gzip (the file router only)",
        scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 3 },
      },
      {
        id: "code",
        name: "Routes in code, a loader prop",
        summary: "Keep `<Route>` in JSX and add `loader`, run before the route renders (on the server first).",
        code: `<Router>
  <Route path="/posts/:slug" component={Post}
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
  },
  {
    slug: "server-functions",
    title: "Server functions and actions",
    question: "How does the browser call code that must run on the server (a database, a secret)?",
    status: "studying",
    options: [
      {
        id: "use-server",
        name: '"use server" functions',
        summary: "A function marked `\"use server\"` is compiled into a typed call to the server; its body never reaches the browser.",
        code: `async function like(slug: string) {
  "use server";
  await db.like(slug);
  return db.likes(slug);
}

<button onClick={async () => (count.value = await like(post.slug))}>Like</button>`,
        pros: ["Just a function, typed end to end", "Known from Next.js and SolidStart", "The compiler already sees every module"],
        cons: ["Easy to forget it is a network call (errors, latency)", "Needs a serializer for arguments and results"],
        cost: "~0.6 kB gzip (the client's call and serializer)",
        scores: { dx: 5, performance: 4, size: 4, effort: 3, familiar: 5 },
        recommended: true,
      },
      {
        id: "action",
        name: "action() in server modules",
        summary: "Server code lives in `*.server.ts` files; `action()` exports become typed calls in the browser.",
        code: `// posts.server.ts
export const like = action(async (slug: string) => {
  await db.like(slug);
  return db.likes(slug);
});

// Post.tsx
import { like } from "./posts.server";
<button onClick={() => like(post.slug)}>Like</button>`,
        pros: ["Server code is visible by its file name", "No directive inside functions"],
        cons: ["One more file per feature", "A new convention to learn"],
        cost: "~0.6 kB gzip",
        scores: { dx: 4, performance: 4, size: 4, effort: 3, familiar: 3 },
      },
      {
        id: "forms",
        name: "Form actions",
        summary: "A route exports named actions; a `<form method=post>` posts to them, working even before hydration.",
        code: `// routes/posts/[slug].tsx
export const actions = { like: async ({ params }) => db.like(params.slug) };

<form method="post" action="?/like"><button>Like</button></form>`,
        pros: ["Works without JavaScript (progressive enhancement)", "Plain HTML forms"],
        cons: ["Only for forms", "Results come back as a new page or an enhanced submit"],
        cost: "~0.3 kB gzip (form enhancement)",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 4 },
      },
    ],
  },
  {
    slug: "hmr",
    title: "Hot updates in development",
    question: "What happens in the browser when a file is saved?",
    status: "built",
    chosen: "components",
    options: [
      {
        id: "reload",
        name: "Restart and reload",
        summary: "The server starts again (~150 ms) and the page reloads: always right, the page's state is lost. fk did this until hot components.",
        code: `fk dev server.tsx
# save → server restarted → page reloaded`,
        pros: ["Always consistent: server and browser run the new code", "Simple: ~150 ms"],
        cons: ["Loses what the page had: form input, scroll, open menus"],
        cost: "nothing in the app",
        scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3 },
      },
      {
        id: "components",
        name: "Hot components",
        summary: "A saved component's instances are replaced in place; signals made outside it (a store) keep their values. The server's modules load again in the same process (`bun --hot`).",
        code: `// save Counter.tsx: every <Counter /> re-renders with the new code,
// the store it reads keeps its value
export const Counter = () => <button onClick={inc}>{count.value}</button>;`,
        pros: ["State that lives in stores and signals stays", "Measured: 14 ms save → page, no reload (SvelteKit 21, Nuxt 22, SolidStart 68, Next.js 116)"],
        cons: ["A component's own signals start again", "A module that exports a store with components reloads through its importers"],
        cost: "development only: the hook is a branch removed from a production build",
        scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
        recommended: true,
      },
      {
        id: "modules",
        name: "Bun's module hot reload",
        summary: "Use `import.meta.hot` per module: a module that accepts its update re-runs; others reload the page.",
        code: `if (import.meta.hot) import.meta.hot.accept();`,
        pros: ["Built into Bun", "No framework code"],
        cons: ["Re-running a module re-creates its signals: state lost anyway", "Each module opts in"],
        cost: "nothing in production",
        scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3 },
      },
    ],
  },
  {
    slug: "styles",
    title: "Component styles",
    question: "How does a component carry its own CSS without clashing with others?",
    status: "studying",
    options: [
      {
        id: "modules",
        name: "CSS modules",
        summary: "`import s from \"./card.module.css\"` gives class names unique to the file; Bun already bundles them.",
        code: `import s from "./card.module.css";

export const Card = (p: { children?: any }) => <div class={s.card}>{p.children}</div>;`,
        pros: ["Already works with Bun's bundler", "Plain CSS files, typed names"],
        cons: ["A file per component", "Server rendering must load the same names"],
        cost: "nothing at runtime",
        scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 4 },
        recommended: true,
      },
      {
        id: "style-tag",
        name: "<style> in the component",
        summary: "A `<style>` in a component's JSX is scoped by the compiler and extracted to a CSS file.",
        code: `export const Card = () => (
  <>
    <style>{\`.card { padding: 1rem }\`}</style>
    <div class="card">…</div>
  </>
);`,
        pros: ["Styles next to their markup (as Svelte and Vue)", "Scoped automatically"],
        cons: ["Compiler work: scoping, extraction, server output", "Live values in CSS need care"],
        cost: "nothing at runtime once extracted",
        scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
      },
    ],
  },
  {
    slug: "prerender",
    title: "Static pages",
    question: "How does an app write pages to files at build time (no server for them)?",
    status: "studying",
    options: [
      {
        id: "crawl",
        name: "Prerender by crawling",
        summary: "`fk build --prerender` renders `/` and every same-origin link it finds, as HTML files.",
        code: `fk build server.tsx --prerender
# dist/client/index.html, dist/client/posts/signals/index.html, …`,
        pros: ["Nothing to declare: the links are the list", "Reuses renderToResponse"],
        cons: ["Pages without a link to them are missed", "Every page is static or none"],
        cost: "build time only",
        scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 3 },
        recommended: true,
      },
      {
        id: "per-route",
        name: "Per route",
        summary: "A route file exports `prerender = true` (and `entries()` for its parameters).",
        code: `// routes/posts/[slug].tsx
export const prerender = true;
export const entries = () => db.slugs().map((slug) => ({ slug }));`,
        pros: ["Mix static and server pages", "Exact list of pages"],
        cons: ["Needs file-based routing", "More to declare"],
        cost: "build time only",
        scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 5 },
      },
    ],
  },
];
