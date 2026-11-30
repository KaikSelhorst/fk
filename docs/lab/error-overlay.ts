// The Lab's study of "An error overlay in fk dev": /lab/error-overlay (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "error-overlay",
  title: "An error overlay in fk dev",
  question:
    "When the server fails in fk dev (a load, a render, a middleware, a server function, an endpoint, a save that does " +
    "not load), how does the developer see what failed, where, and how to fix it, without leaving the browser?",
  status: "built",
  chosen: "server-errors-live",
  criteria: [
    { key: "coverage", label: "Coverage", hint: "every server error reaches the page: a page's, a navigation's data, a call, a save" },
  ],
  notes: [
    "Before it, tried in Edge on an app that fails each way: a load that throws and a render that throws showed a " +
      "bare \"500 Internal Server Error\"; fk's message (what it expected, what it found, the fix) and the stack were " +
      "in the terminal only. A save that does not parse, in a file the browser's bundle has, and an error in the " +
      "browser (an onMount that throws) show Bun's own overlay (bun-hmr, in a shadow root: the page's text has none " +
      "of it), its stack in the bundle's lines (`shell-….js:3458`). A server-only file saved broken (an endpoint, " +
      "lib/db.ts) said nothing on the page: the last code that loaded kept answering.",
    "Bun's overlay has no API to show an error of fk's (bun-hmr is not even a registered element): fk shows the " +
      "server's, Bun keeps the browser's and the client build's. Two overlays for one error never happen: a server " +
      "error is never the browser's.",
    "Found on the way, fixed: a route file added with an error restarted fk dev's server, which then died as it " +
      "started; the save that fixed the file changed no route's name, so nothing restarted it: fk dev was down until " +
      "it was started again by hand. It now starts with the error (every page a 500 with the overlay) and the next " +
      "save that loads serves the app.",
    "A position the compiled JSX maps loosely shows the file without the lines: never the wrong code marked. The " +
      "first render error tried (line 1, column 46 of a 28-character line) had two causes: Bun inlined a constant " +
      "and pointed at its declaration (Bun's, not fk's), and the compiler wrote a multi-line JSX's expressions on its " +
      "first line. Bun takes no source map from a plugin (tried: an inline map changes nothing), so the compiler now " +
      "writes each expression at its line and column instead: `{p.data.author.name}` on line 9 is reported at " +
      "9:18, its `.name`, and the overlay marks that line.",
    "Measured in Edge (median of 7): a page opened whose load fails, the overlay 28 ms after the navigation " +
      "started; a client navigation whose data fails, 8 ms from the click; a server-only file saved broken, 11 ms " +
      "from the save. The overlay's script: 4.8 kB (1.9 kB gzip) on each page fk dev serves, none in a build: the " +
      "built server byte-identical (67,552 B before and after, test/routes-app), the browser's bundle without it.",
  ],
  frameworks: [
    {
      name: "Next.js (its dev overlay)",
      code: `// a server component or a route handler that throws, in next dev:
// an overlay with the message, the code frame, the call stack
// (node_modules collapsed), "open in editor"`,
      complaints: [
        "An error badge to click before the overlay: the page under it can look fine",
        "Hydration errors explained at length, a server's message sometimes replaced by a digest",
      ],
    },
    {
      name: "Nuxt (its dev error page)",
      code: `// a server route or a page's data that throws, in nuxi dev:
// a full error page in place of the app, with the stack (Youch)`,
      complaints: ["The page replaced: what was on screen is gone until a reload"],
    },
    {
      name: "SvelteKit (Vite's overlay, its error page)",
      code: `// a load that throws in vite dev: the +error.svelte page with the message;
// Vite's overlay for build errors`,
      complaints: ["A load's error in the page's error component, its stack in the terminal"],
    },
    {
      name: "Astro (its dev overlay)",
      code: `// an error while rendering in astro dev: an overlay with the message,
// a hint, the code frame and a link to the docs`,
      complaints: ["Islands' browser errors and the server's in two places"],
    },
  ],
  options: [
    {
      id: "error-page",
      name: "A dev error page",
      summary:
        "In fk dev, a page whose render failed answers a page of its own with the error (message, code frame, stack) " +
        "in place of the 500.",
      code: `// GET /posts/x, its load throws, in fk dev:
// the whole page is the error's (as Nuxt's)`,
      pros: ["Simple: one HTML answer, no script"],
      cons: [
        "Only a page's own request: a navigation's data, a call, a fetch, a save show nothing",
        "What was on screen is gone",
      ],
      cost: "development only",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 4, coverage: 2 },
    },
    {
      id: "server-errors-live",
      name: "The server's errors on the page, live",
      summary:
        "Every error fk/routes catches while a request is answered goes to fk dev (a hook, set only there): a page's " +
        "own goes in its HTML, any other (a navigation's data, a call, a fetch) to the open pages on the live channel " +
        "fk dev already has, as does a save that does not load. A small script (src/dev-overlay.ts, written into each " +
        "page fk dev serves) shows fk's message, the file and line, the code around it and the app's frames; Esc " +
        "closes it, a save that loads takes it away. Bun's overlay keeps the browser's errors.",
      code: `// routes/posts/[slug].tsx
export const load = () => {
  throw new Error("the database is down");
};
// fk dev: an overlay over the page — "Server error · GET /posts/x",
// the message, routes/posts/[slug].tsx:2 with its lines, the stack`,
      pros: [
        "Every server error reaches the page, the navigation's and the save's included",
        "The page stays under it; a save that loads takes it away",
        "fk's own messages (expected, found, the fix) where the developer looks",
      ],
      cons: [
        "A second look next to Bun's overlay (the browser's errors), as the two cannot be one",
        "A render's position is approximate: the file shown, not the lines",
      ],
      cost: "development only: the hook's calls are removed from a build (0 B); 1.9 kB gzip of script on fk dev's pages",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 5, coverage: 5 },
      recommended: true,
    },
    {
      id: "terminal-only",
      name: "The terminal only",
      summary: "As before: the error in the terminal, the page a bare 500.",
      code: `// GET /posts/x → "500 Internal Server Error"; the terminal has the stack`,
      pros: ["Nothing to build"],
      cons: ["The developer looks at the browser and learns nothing there"],
      cost: "none",
      scores: { dx: 1, performance: 5, size: 5, effort: 5, familiar: 2, coverage: 1 },
    },
  ],
};
