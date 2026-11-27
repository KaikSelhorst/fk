// The Lab's study of "Environment variables": /lab/env (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "env",
  title: "Environment variables",
  question: "How does an app read its configuration and secrets, and how does it keep the secrets out of the browser?",
  status: "built",
  chosen: "process-env-public",
  criteria: [
    {
      key: "safety",
      label: "Safety",
      hint: "a secret cannot reach the browser, and a mistake is caught before it ships",
    },
  ],
  notes: [
    "Bun loads the .env file of the folder a command runs in, and its bundler can write chosen variables into a " +
      "bundle (`env: \"PUBLIC_*\"`). What it leaves: `process.env.SECRET` in browser code stays as it is, and throws " +
      "there (`process` is not defined) after rendering fine on the server; a PUBLIC_ variable not set stays too; " +
      "`process.env[\"X\"]` and destructuring are not written in.",
    "Measured on the way: a route file with a `load` went through Bun.Transpiler (to drop the `load`), which wrote " +
      "`process.env.NODE_ENV` from the shell that ran the build (\"development\" when unset) before the build's " +
      "define: its development-only code shipped. Fixed with it.",
    "Cost: 0 B in every bundle (the check is the plugin's, at build time); a build reads each module once more for " +
      "`env` (a regex, then a mask of strings and comments where it appears).",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `import { DATABASE_URL } from "$env/static/private"; // server modules only
import { PUBLIC_SITE } from "$env/static/public";
import { env } from "$env/dynamic/private"; // read when the server runs`,
      complaints: ["Four modules for one job (static or dynamic, private or public)", "Its own import paths, no `process.env`"],
    },
    {
      name: "Next.js",
      code: `process.env.DATABASE_URL // server
process.env.NEXT_PUBLIC_SITE // inlined in the browser's bundle at build time`,
      complaints: [
        "A non-public variable in a client component is undefined, silently",
        "Public values fixed at build time surprise who deploys one build to several places",
      ],
    },
    {
      name: "Nuxt",
      code: `export default defineNuxtConfig({ runtimeConfig: { dbUrl: "", public: { site: "" } } });
const config = useRuntimeConfig(); // config.public.site in the browser`,
      complaints: ["Declared twice (the config and NUXT_ variables)", "A helper to learn for what the platform has"],
    },
  ],
  options: [
    {
      id: "process-env-public",
      name: "process.env, PUBLIC_ by name, a build error otherwise",
      summary: "`process.env` on both sides. Only `process.env.PUBLIC_NAME` reaches the browser, written into its bundle " +
        "(and the built server's) at the build; any other read in code the browser gets is a build error with the " +
        "file, the line and the fix.",
      code: `export const load = () => db(process.env.DATABASE_URL).posts(); // server: any
export default () => <h1>{process.env.PUBLIC_SITE}</h1>; // both: PUBLIC_ only
// <p>{process.env.DATABASE_URL}</p> in a component: a build error`,
      pros: [
        "The platform's API, nothing to import",
        "A secret in the browser's code stops the build, before it ships",
        "0 B",
      ],
      cons: [
        "Public values fixed at the build: one build per set of them",
        "A read inside a function the browser never calls is an error too (strict, as SvelteKit's)",
      ],
      cost: "0 B; the plugin's check at build time",
      scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 5, safety: 5 },
      recommended: true,
    },
    {
      id: "env-module",
      name: "An env module",
      summary: "`import { env } from \"fk/routes\"`: `env.X` on the server, `env.PUBLIC_X` in the browser, from a JSON the " +
        "page carries (read when the server runs).",
      code: `import { env } from "fk/routes";
export default () => <h1>{env.PUBLIC_SITE}</h1>;`,
      pros: ["Public values read when the server runs: one build for every place", "Typed from the .env"],
      cons: [
        "A second way next to process.env, which still works on the server",
        "Bytes on every page (the values and the reader)",
      ],
      cost: "~100 B gzip, and the values in each page",
      scores: { dx: 3, performance: 4, size: 3, effort: 3, familiar: 3, safety: 4 },
    },
    {
      id: "bun-only",
      name: "Bun's env option alone",
      summary: "`env: \"PUBLIC_*\"` in fk's builds and nothing more.",
      code: "// a secret read in a component: process.env.SECRET left in the bundle, a ReferenceError in the browser",
      pros: ["One line"],
      cons: ["A mistake found in the browser, after the server rendered it", "A PUBLIC_ variable not set throws there too"],
      cost: "0 B",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, safety: 2 },
    },
  ],
};
