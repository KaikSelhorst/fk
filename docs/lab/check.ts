// The Lab's study of "Checking an app without running it": /lab/check (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "check",
  title: "Checking an app without running it",
  question:
    "After an edit, how does an assistant (or CI) learn what is wrong in an fk app without opening the page: the build's errors, " +
    "the compiler's warnings, and the habits of other frameworks it brought (useState, \"use client\", <Show>), each at its file " +
    "and line with the fix?",
  status: "decided",
  chosen: "build",
  criteria: [{ key: "found", label: "Found", hint: "how much of what is wrong it finds without the page" }],
  notes: [
    "Decided (2026-12-16): fk check, the app built as fk build builds it with no build written (the routes' types are, as fk dev writes them), its modules read for other " +
      "frameworks' habits; text, or --json; exit 1 on an error. In fk dev, the same answer is a tool, check (run in a process " +
      "of its own: the server's modules untouched).",
    "Measured on the docs (85 files of routes/, Bun 1.4.5): the client's build 0.40–0.45 s and the server's 0.10–0.12 s, nothing " +
      "written; the compiler alone over every file 0.12 s; fk check in all 0.66 s. The habits: a pass over each module's masked " +
      "code (strings, comments, JSX's text blanked: no false match in them).",
    "What only the build finds: an import that is not there (a file, a package, a name fk does not export), server code reaching " +
      "the browser, a route fk cannot read, a server() not at a module's top. The compiler alone finds className and a prop read " +
      "once, not those.",
    "Not types: TypeScript's (fk check && tsc --noEmit). fk adds no dependency to run it for the app.",
    "A habit before the build error it causes, one problem a line: `import { useState } from \"fk\"` is \"fk has no useState\" " +
      "with signal(0) as the fix, not Bun's \"No matching export\".",
  ],
  frameworks: [
    {
      name: "Next.js 16",
      code: `// next lint removed in 16: ESLint run by the app (eslint-config-next), types by tsc
npx eslint . && npx tsc --noEmit`,
      complaints: ["A linter and its config to install and keep", "Two tools, two outputs"],
    },
    {
      name: "SvelteKit, Astro",
      code: `npx svelte-check --output machine   # types and Svelte's own diagnostics
npx astro check`,
      complaints: ["A package to install (svelte-check, @astrojs/check)", "Types first: a habit of React's is not named as one"],
    },
    {
      name: "Solid",
      code: `// eslint-plugin-solid: rules for destructured props, early returns
npx eslint .`,
      complaints: ["ESLint and a plugin to configure", "Nothing about the build: an import that is not there is found later"],
    },
  ],
  options: [
    {
      id: "build",
      name: "fk check: a build that is not written, and the habits",
      summary:
        "The app built as fk build builds it (client and server, not written), every message placed at the app's file and line; " +
        "its modules read for other frameworks' habits, each with fk's way and the guide. Text, or --json; exit 1 on an error.",
      code: `$ fk check
routes/index.tsx:1:26  error  an import from "react": React is not part of an fk app (useState)
  fix: useState: const count = signal(0): read and write count.value
fk check: 1 error, 0 warnings`,
      pros: [
        "Everything fk build would refuse, before the page is opened",
        "Nothing to install or configure: the CLI the app has",
        "The habit named with its fix, where the build would say \"No matching export\"",
      ],
      cons: ["A build's time (0.66 s for the docs) where the compiler alone takes 0.12 s", "Not types"],
      cost: "0 B in an app. 0.66 s for 85 files.",
      scores: { dx: 5, performance: 4, size: 5, effort: 3, familiar: 4, found: 5 },
      recommended: true,
    },
    {
      id: "compile",
      name: "The compiler alone, file by file",
      summary: "Each module compiled, its warnings and errors listed; the habits as in the first.",
      code: `$ fk check   # 0.12 s for the docs`,
      pros: ["Five times faster", "No bundler"],
      cons: ["Blind to imports: a file or a name that is not there, server code in the browser", "A route fk cannot read not found"],
      cost: "0 B. 0.12 s for 85 files.",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, found: 3 },
    },
    {
      id: "eslint",
      name: "An ESLint plugin",
      summary: "fk's rules as eslint-plugin-fk, run in the editor as the app types.",
      code: `// eslint.config.js
import fk from "eslint-plugin-fk";
export default [fk.configs.recommended];`,
      pros: ["In the editor, as the code is typed", "What developers know"],
      cons: ["ESLint and a package for every app: fk adds no dependency", "Its own parser: the compiler's warnings written twice", "Nothing of the build"],
      cost: "ESLint in the app's devDependencies.",
      scores: { dx: 3, performance: 4, size: 5, effort: 2, familiar: 5, found: 2 },
    },
    {
      id: "tool",
      name: "Only a tool of fk dev",
      summary: "check as a fifth MCP tool, no command.",
      code: `curl localhost:3000/__fk/dev/check`,
      pros: ["One place for the assistant"],
      cons: ["Nothing without fk dev running", "Nothing for CI"],
      cost: "As the first.",
      scores: { dx: 3, performance: 4, size: 5, effort: 4, familiar: 3, found: 5 },
    },
  ],
};
