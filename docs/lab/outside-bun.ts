// The Lab's study of "fk outside Bun": /lab/outside-bun (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "outside-bun",
  title: "fk outside Bun",
  question: "How does an app use fk without Bun: built with another tool (Vite), run on Node, Deno or an edge platform?",
  status: "decided",
  chosen: "adapters",
  criteria: [
    { key: "reach", label: "Reach", hint: "who can use it: Node, Deno, an edge platform, another bundler" },
    {
      key: "bun",
      label: "Bun's speed",
      hint: "what Bun gives fk today stays (a build in ~50 ms, a dev start in ~130 ms, a save in 56 ms)",
    },
  ],
  notes: [
    "Chosen 2026-12-03, replacing \"bun-only\" (chosen 2026-11-23): Bun to develop, anywhere to run. The user: a framework " +
      "only on Bun throws away the market of Workers and serverless hosts; Bun stays the one recommended. How the targets look " +
      "is studied in deploy-targets, sockets-anywhere, session-stores and after-response.",
    "Where fk needs Bun today (every `Bun.` in the code): the runtime (signals, the DOM, store, resource, router, " +
      "fk/virtual), fk/server (renderToString, renderToResponse, streaming: Request, Response and ReadableStream) " +
      "and fk/routes (loads, middleware, onResponse, endpoints) use web standards only; the JSX compiler " +
      "(src/compiler/) is plain TypeScript that rewrites text. Bun only: the plugin (src/plugin.ts, ssr-plugin.ts: " +
      "Bun's plugin API, Bun.Transpiler to drop `load` from the client), the CLI (Bun.serve, Bun.build, Bun.spawn, " +
      "Bun's dev server and its hot module replacement, plugins named in bunfig.toml) and the dist/server.js it " +
      "builds.",
    "The package itself: its exports are `.ts`/`.tsx` files. Node does not load TypeScript from node_modules, and " +
      "its type stripping does not do JSX: before any option below, fk would have to be published as JavaScript " +
      "(with its .d.ts).",
    "An fk app is compiled (GUIDELINES.md): the JSX runtime only shows what the compiler leaves as written. " +
      "Another bundler would have to run fk's compiler, not skip it.",
    "The CLI's dev server reloads only the app's modules on a save (an idea of Vite's, its module graph): in Bun " +
      "by taking them out of require.cache; Node's ES modules cannot be taken out, so it would import them again " +
      "under a new URL, or let Vite's module runner do it.",
    "What stays whichever is chosen: the runtime, fk/server and fk/routes on web standards only (a test that fails " +
      "when one of them uses `Bun.` would keep it so).",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `// svelte.config.js: the app built by Vite, its server by an adapter
import adapter from "@sveltejs/adapter-node"; // or -cloudflare, -vercel, -netlify…
export default { kit: { adapter: adapter() } };`,
      complaints: ["An adapter to pick and configure per platform", "Bun is reached through the Node adapter or a community one"],
    },
    {
      name: "Nuxt / SolidStart (Nitro)",
      code: `// nuxt.config.ts: one build, a preset per platform
export default defineNuxtConfig({ nitro: { preset: "bun" } }); // node-server, deno, cloudflare…`,
      complaints: [
        "Nitro's layer between the app and the platform: its own APIs (h3 events) to learn",
        "Its builds are the slowest measured (Nuxt 4.9 s, SolidStart 2.5 s against fk's 83 ms)",
      ],
    },
    {
      name: "Next.js",
      code: `// next start: Node; runtime = "edge" per route for edge platforms
export const runtime = "edge";`,
      complaints: [
        "Node first: other platforms through adapters made by their hosts",
        "Two runtimes with different APIs in one app",
      ],
    },
    {
      name: "Hono",
      code: `// one app, any runtime: web standards only
const app = new Hono();
export default app; // Bun, Deno, Cloudflare; Node with @hono/node-server`,
      complaints: ["Node needs an adapter (its server is not fetch-based)"],
    },
    {
      name: "Elysia",
      code: `// made for Bun; other runtimes later, through adapters
new Elysia().get("/", () => "hi").listen(3000);`,
      complaints: ["Its speed and some features are Bun's: elsewhere it is slower or has less"],
    },
  ],
  options: [
    {
      id: "bun-only",
      name: "Bun only, said plainly",
      summary: "fk stays a Bun framework: the docs say so first, and why (the numbers). Nothing to build.",
      code: `# the docs' first line
fk runs on Bun: its dev server, builds and production server are Bun's.`,
      pros: ["Nothing to build or keep", "Every number fk shows is Bun's, and stays"],
      cons: [
        "Who cannot use Bun (a host, a company's rules) cannot use fk",
        "The runtime, portable already, is held by its packaging",
      ],
      cost: "nothing",
      scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 2, reach: 1, bun: 5 },
    },
    {
      id: "publish-js",
      name: "Published as JavaScript",
      summary: "fk's package built to JavaScript and .d.ts. The runtime, fk/server and fk/routes then load anywhere, built " +
        "by any bundler with fk's JSX runtime; the compiler stays Bun's.",
      code: `// any bundler: tsconfig "jsxImportSource": "fk"
import { render, signal } from "fk";
// a server of one's own, on Node, Deno or an edge platform
export default { fetch: (request: Request) => renderToResponse(() => <App />, { request }) };`,
      pros: [
        "Small: a build step for the package, nothing changes for Bun",
        "The runtime and the server rendering reach every platform",
      ],
      cons: [
        "No compiled templates outside Bun: slower updates",
        "No CLI: no file routes, no dev server, no hot components outside Bun",
      ],
      cost: "a build step for the package; the same code",
      scores: { dx: 2, performance: 3, size: 4, effort: 4, familiar: 3, reach: 3, bun: 5 },
    },
    {
      id: "vite",
      name: "A Vite plugin",
      summary: "On top of the package as JavaScript: `fk/vite` runs the compiler on Vite's modules (`load` dropped from the " +
        "client by the compiler, not Bun.Transpiler), and the file routes through Vite's server rendering (its " +
        "module runner reloads the app's modules). The CLI stays, Bun's.",
      code: `// vite.config.ts
import { fk } from "fk/vite";
export default { plugins: [fk({ routes: "routes" })] };
// vite dev / vite build: compiled templates, file routes, hot components`,
      pros: [
        "fk whole (compiled templates, file routes, hot components) wherever Vite runs: Node, Deno, Bun",
        "Vite's ecosystem (its plugins, its platform adapters)",
        "The most known setup: SvelteKit's, SolidStart's",
      ],
      cons: [
        "Two ways to build an fk app to keep working alike (the tests run in both)",
        "Vite's numbers, not Bun's, for those who choose it (SvelteKit's dev start 760 ms, build 1.2 s)",
        "Hot components on Vite's HMR, not Bun's: the same API, another code",
      ],
      cost: "the package as JavaScript, then a plugin; the compiler and fk/routes as they are",
      scores: { dx: 4, performance: 4, size: 5, effort: 2, familiar: 5, reach: 5, bun: 5 },
      recommended: true,
    },
    {
      id: "cli-node",
      name: "The CLI on Node",
      summary: "fk's CLI made to run on Node too: node:http behind a fetch handler, esbuild or Rolldown for the builds, a " +
        "dev server of its own with hot module replacement.",
      code: `npx fk dev   # on Node
bunx fk dev  # on Bun, as today`,
      pros: ["The same commands everywhere", "No Vite to learn"],
      cons: [
        "A bundler and a dev server with HMR to write and keep: what Bun gives for free",
        "Two implementations of everything the CLI does",
      ],
      cost: "most of the CLI written twice",
      scores: { dx: 4, performance: 3, size: 5, effort: 1, familiar: 3, reach: 4, bun: 4 },
    },
    {
      id: "adapters",
      name: "Bun to develop, anywhere to run",
      summary: "Development stays on Bun; `fk build --target node|deno|cloudflare` writes the production server for another " +
        "platform (a fetch handler, wrapped for it), as SvelteKit's adapters do.",
      code: `fk build --target node        # dist/server.js on node:http
fk build --target cloudflare  # dist/worker.js`,
      pros: ["Hosts without Bun reachable, nothing changes in development", "Small: the handler is web standards already"],
      cons: ["The developer still needs Bun", "A target per platform to test"],
      cost: "a wrapper per platform in fk build",
      scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 4, reach: 3, bun: 5 },
    },
  ],
};
