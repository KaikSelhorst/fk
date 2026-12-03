// The Lab's study of "deploy targets": /lab/deploy-targets (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "deploy-targets",
  title: "Deploy targets",
  question:
    "How does an app pick where its server runs (Bun, a container, Vercel, Cloudflare Workers), and who writes the files each platform reads?",
  status: "decided",
  chosen: "target-dist",
  criteria: [
    { key: "reach", label: "Reach", hint: "the platforms an app ships to, server rendering included" },
    { key: "owned", label: "Yours", hint: "files in the repository stay the app's: fk never rewrites what the app edits" },
  ],
  notes: [
    "Decided (2026-12-03): fk's CLI, fk dev and the tests stay on Bun; only the built server may run elsewhere, Bun still the " +
      "one recommended. A site with no server stays `fk build --static`, with no target: the same folder for GitHub, GitLab and " +
      "Codeberg Pages, Cloudflare, Vercel, Netlify, S3 (a `--target github` would tie to one host what works on all).",
    "Two kinds of files. Build output, written on every build and never edited: the server bundle, `.vercel/output/`, the " +
      "configuration that tells wrangler where `main` and the assets are. The app's own, in the repository and edited: a " +
      "Dockerfile (system packages), `wrangler.jsonc` (the worker's name, its D1, KV and R2 bindings, its routes). fk rewriting " +
      "the second kind would erase the app's edits; writing it once would leave it stale without a word when fk needs a new flag.",
    "Wrangler reads a configuration a build wrote (its redirected configuration: `.wrangler/deploy/config.json` names the file " +
      "`wrangler deploy` uses). Cloudflare's own Vite plugin works that way: the app's `wrangler.jsonc` in, a full one in the " +
      "build's folder out. fk can do the same with no package.",
    "Vercel's Build Output API (`.vercel/output/`: `config.json`, `static/`, `functions/*.func/`) carries every setting a " +
      "deploy needs, so `vercel deploy --prebuilt` may need no `vercel.json` at all. Unverified: whether a function there can " +
      "name Bun as its runtime, or Bun is reached only through `vercel.json`'s `bunVersion` with Vercel's own build.",
    "Prerendered pages are sent after their middleware today (a guard runs first). A platform that serves files before the " +
      "server (Vercel's filesystem step, Workers' assets) would skip it: those pages must stay behind the server on every target.",
    "A Docker image runs the same `dist/server.js` as Bun does: a container is not another build, only a Dockerfile.",
    "Chosen by the user, 2026-12-03, with these refinements. Build output only, in dist/ or where a platform requires it: " +
      "Vercel's `vercel deploy --prebuilt` reads `.vercel/output` at the project's root, nowhere else. Wrangler's redirected " +
      "configuration lives in `.wrangler/deploy/config.json` (a folder git usually ignores); the other way is `wrangler " +
      "deploy -c dist/wrangler.json`, explicit but longer: to choose when built.",
    "Refinement: no file needed the first time. The worker's name comes from package.json's `name`; `wrangler.jsonc` only " +
      "once the app has bindings (D1, KV, R2) or routes of its own.",
    "Refinement: fk's keys guarded. `main`, `assets`, `compatibility_date` and `compatibility_flags` are fk's; the app's " +
      "wrangler.jsonc setting one is a build error that names it, never silently overwritten.",
    "Refinement: the platforms' limits checked by the build (a worker's 3 MB free / 10 MB paid, compressed; a Vercel " +
      "function's body), naming the biggest modules, before a deploy fails.",
    "Refinement: running a target locally is the platform's own tool on fk's output (`bunx wrangler dev -c " +
      "dist/wrangler.json`), in the docs: no dependency for fk.",
    "Not done, on purpose: guessing the platform from its CI's variables (VERCEL, WORKERS_CI). Implicit (GUIDELINES: " +
      "explicit, no surprises): the flag stays required.",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `// svelte.config.js: one adapter package per platform
import adapter from "@sveltejs/adapter-cloudflare"; // -vercel, -node, -static
export default { kit: { adapter: adapter() } };
// wrangler.jsonc: the app's, read by the adapter (main and assets checked)`,
      complaints: [
        "A package to install and switch per platform; the config changes with the host",
        "The app's code reaches the platform through `platform?.env`, typed by hand in app.d.ts",
        "adapter-cloudflare-workers deprecated for adapter-cloudflare: migrations between a framework's own adapters",
      ],
    },
    {
      name: "Nuxt / Nitro",
      code: `// nuxt.config.ts: a preset, no package
export default defineNuxtConfig({
  nitro: { preset: "cloudflare_module", cloudflare: { deployConfig: true, nodeCompat: true } },
});
// npx nuxi build → .output/ with a wrangler config written for it`,
      complaints: [
        "Dozens of presets with their own options to learn",
        "The slowest builds measured (Nuxt 4.9 s against fk's 83 ms)",
      ],
    },
    {
      name: "Astro",
      code: `// astro.config.mjs: an adapter package
import cloudflare from "@astrojs/cloudflare";
export default { output: "server", adapter: cloudflare() };
// v13 (Astro 6): bindings from cloudflare:workers, Astro.locals.runtime gone`,
      complaints: [
        "Each major changes how an app reads the platform (Astro.locals.runtime.env, then cloudflare:workers)",
        "astro:env and wrangler's vars disagreeing (issue 16790): two ways to read one variable",
      ],
    },
    {
      name: "Next.js (OpenNext)",
      code: `// next.config.ts as usual; Cloudflare through a project of its own
// open-next.config.ts + wrangler.jsonc, then:
npx opennextjs-cloudflare build && npx opennextjs-cloudflare deploy`,
      complaints: [
        "The platform's adapter is not Next's: features (after(), caching) follow later or differ",
        "A second build tool and its config on top of Next's",
      ],
    },
    {
      name: "Hono",
      code: `// no build target: one fetch handler, each runtime's entry written by hand
export default app; // Bun, Workers, Deno
// Vercel: export const GET = handle(app) from hono/vercel`,
      complaints: ["Each platform's entry and config are the app's to write and keep"],
    },
  ],
  options: [
    {
      id: "target-dist",
      name: "--target, build output only",
      summary:
        "`fk build --target vercel|cloudflare` writes everything the platform reads on every build, in dist/ or where the " +
        "platform requires it (`.vercel/output` at the root): the server, a full `wrangler.json`. Files the app owns are read, " +
        "never written: `wrangler.jsonc` (bindings, routes) is merged in when there is one; with none, the worker's name comes " +
        "from package.json. Docker is no target: the Dockerfile is in the docs.",
      code: `$ fk build --target cloudflare      # no wrangler.jsonc: the name from package.json
  dist/worker.js  dist/assets/  dist/wrangler.json
$ fk build --target cloudflare      # wrangler.jsonc with "main": "x.js"
wrangler.jsonc: "main" is fk's (it writes dist/worker.js): take it out; the name, bindings and routes are yours
$ wrangler deploy   # reads dist/wrangler.json through .wrangler/deploy/config.json`,
      pros: [
        "One flag, nothing to install: the platforms' own CLIs deploy what fk wrote",
        "The repository holds only what the app edits; nothing fk writes is ever edited by hand",
        "A new fk version changes its output with the next build: no stale config",
      ],
      cons: [
        "Vercel's output lives at the project's root, not in dist/ (the platform's rule)",
        "Merging the app's wrangler.jsonc: fk must know which keys are its own (main, assets, flags) and refuse the app setting them",
      ],
      cost: "a module per platform (src/platform/), a merge of wrangler's config, tests of each output tree",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, reach: 5, owned: 5 },
      recommended: true,
    },
    {
      id: "target-scaffold",
      name: "--target, config written once",
      summary:
        "The same targets; the first build also writes wrangler.jsonc, vercel.json or a Dockerfile into the repository " +
        "when missing, and leaves them alone after.",
      code: `$ fk build --target cloudflare
  wrote wrangler.jsonc (yours from now on)
  dist/worker.js  dist/assets/`,
      pros: ["Nothing to create by hand the first time", "What SvelteKit's and Astro's create commands do"],
      cons: [
        "A build that writes into the repository: a surprise, against GUIDELINES' first conflict rule",
        "When fk needs a new compatibility flag, the written file is stale and nothing says so",
      ],
      cost: "the targets, plus templates for each file",
      scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, reach: 5, owned: 2 },
    },
    {
      id: "init-command",
      name: "fk init <platform> and --target",
      summary: "A command writes the platform's files once (`fk init cloudflare`, `fk init docker`); `fk build --target` builds.",
      code: `$ fk init cloudflare   # wrangler.jsonc, once
$ fk build --target cloudflare`,
      pros: ["Explicit: the user asked for the files", "A Dockerfile has a command that writes it"],
      cons: [
        "Another command to learn, for one small file each",
        "The same staleness as writing once: what init wrote never follows fk",
      ],
      cost: "the targets, plus a command and its templates",
      scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 4, reach: 5, owned: 3 },
    },
    {
      id: "adapter-packages",
      name: "Adapter packages (SvelteKit, Astro)",
      summary: "fk-adapter-cloudflare, fk-adapter-vercel: an app installs one and names it in a config file.",
      code: `// fk.config.ts (a new file)
import cloudflare from "fk-adapter-cloudflare";
export default { adapter: cloudflare() };`,
      pros: ["Each adapter versioned apart", "Familiar to SvelteKit and Astro users"],
      cons: [
        "A package per platform: against fk's no-dependencies rule for the app as for fk",
        "A config file fk does not have today, for one choice a flag makes",
      ],
      cost: "packages to publish and keep in step with fk",
      scores: { dx: 3, performance: 5, size: 5, effort: 2, familiar: 5, reach: 5, owned: 4 },
    },
  ],
};
