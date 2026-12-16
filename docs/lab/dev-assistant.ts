// The Lab's study of "An AI assistant reading the running app": /lab/dev-assistant (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "dev-assistant",
  title: "An AI assistant reading the running app",
  question:
    "How does an AI assistant ask `fk dev` what the app is showing and why: the errors so far, the routes, the page open in " +
    "the browser (its URL, route, params, what each load returned) and the signals alive on it, by name?",
  status: "decided",
  chosen: "both",
  criteria: [
    { key: "setup", label: "Setup", hint: "what the developer does before an assistant can use it (higher: less)" },
    { key: "insight", label: "Insight", hint: "what the assistant learns that it could not read in the code" },
  ],
  notes: [
    "Decided (2026-12-16): MCP and plain HTTP, one set of handlers. Reading only: an assistant cannot write a " +
      "signal yet (a page put in a state its code never produces is a bug report about nothing); to look at again " +
      "once it is used.",
    "Measured, the one cost on a hot path: a signal named in development (the compiler knows `const count = " +
      "signal(0)` is `count`, at routes/index.tsx:6) is a WeakRef in an array, pruned as it grows: 56–120 ns a signal, " +
      "0.6–1.2 ms for a list of 10,000 rows with a signal each (Bun 1.4.5; creating those rows in the DOM takes over " +
      "100 ms). A Set with a FinalizationRegistry: 195 ns. Nothing of it in a build: the compiler writes the names " +
      "only with fk dev's hot option, 0 B.",
    "What fk knows that a browser driven from outside (Chrome DevTools' MCP, Playwright's) does not: which route " +
      "and layouts render the page, what each load returned, the signals by their names and files, a server error " +
      "and a browser one at the app's file and line (#137, #138). What those know that fk does not ask for: the " +
      "network, the layout, a screenshot. The two go together.",
    "The page is asked through fk dev's live channel (the one that reloads it): the relay answers with its state. " +
      "No page open: the tool says so, and what to open.",
    "Refused as fk dev's other requests are: a Host that is not this machine (DNS rebinding), an Origin of another " +
      "site (a page could otherwise call the tools). A plain GET answers no other origin's script (no CORS header).",
  ],
  frameworks: [
    {
      name: "Next.js 16",
      code: `// next dev: an MCP endpoint at /_next/mcp, on by default
// tools: get_errors, get_logs (the log file's path), get_page_metadata
// (a page open in the browser), get_project_metadata, get_routes
// npx next-devtools-mcp: finds the running servers, proxies their tools`,
      complaints: [
        "get_logs gives a file's path, not what is in it",
        "A package of its own (next-devtools-mcp) to find and proxy the servers",
        "Nothing of the page's state: what a component holds, what the data was",
      ],
    },
    {
      name: "Nuxt, Vite",
      code: `// nuxt-mcp-dev, vite-plugin-mcp (experimental, a module or a plugin to add)
// the config, the module graph, the app's runtime state`,
      complaints: ["Experimental, to install and configure", "The config and the module graph, little of what a page shows"],
    },
    {
      name: "Svelte",
      code: `// nothing in the dev server; medula (third party): a runtime wrapper
// that labels $state and $derived for an agent to read and edit`,
      complaints: ["A wrapper to install around the runtime"],
    },
  ],
  options: [
    {
      id: "both",
      name: "MCP and plain HTTP, one set of handlers",
      summary:
        "fk dev answers MCP at /__fk/mcp (registered once in Claude Code, Cursor, Codex) and the same answers as JSON at " +
        "/__fk/dev/… (curl, no setup). Tools: errors, logs, routes, page (the open page's URL, route, params, loads' data, " +
        "title, named signals).",
      code: `claude mcp add --transport http fk http://localhost:3000/__fk/mcp
# or, from any shell
curl localhost:3000/__fk/dev/page
# { "url": "/posts/a", "routes": [{ "route": "/posts/[slug]", "params": { "slug": "a" },
#   "data": { "title": "A" } }], "signals": [{ "name": "count", "at": "routes/posts/[slug].tsx:6", "value": 3 }] }`,
      pros: [
        "An assistant with MCP finds the tools; one with a shell reads them with curl",
        "Nothing to install: fk dev answers both",
        "One implementation: MCP's three methods (initialize, tools/list, tools/call) over the same handlers",
      ],
      cons: ["Two ways in, to document and to test", "MCP's JSON-RPC written by fk (no package)"],
      cost: "0 B in a build. fk dev: a signal named costs 56–120 ns; the rest runs when asked.",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 5, setup: 5, insight: 5 },
      recommended: true,
    },
    {
      id: "mcp",
      name: "MCP only",
      summary: "As Next.js: /__fk/mcp, registered once.",
      code: `claude mcp add --transport http fk http://localhost:3000/__fk/mcp`,
      pros: ["The protocol assistants speak", "One way in"],
      cons: ["Nothing without registering it first", "An assistant without MCP (a chat, a script) gets nothing"],
      cost: "As the first.",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, setup: 3, insight: 5 },
    },
    {
      id: "http",
      name: "Plain HTTP only",
      summary: "JSON at /__fk/dev/…, documented in llms-small.txt and the CLAUDE.md snippet.",
      code: `curl localhost:3000/__fk/dev/errors`,
      pros: ["Nothing to register", "The platform: a GET"],
      cons: ["The assistant must have been told the paths", "No tool discovery"],
      cost: "As the first.",
      scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 3, setup: 5, insight: 5 },
    },
    {
      id: "browser",
      name: "Nothing in fk: the assistant drives a browser",
      summary: "Chrome DevTools' MCP or Playwright's: the console, the network, the DOM, screenshots.",
      code: `claude mcp add chrome-devtools npx chrome-devtools-mcp@latest`,
      pros: ["Nothing to build", "The network, the layout, a screenshot"],
      cons: [
        "A package and a browser to run",
        "The bundle's lines in its stacks; no route, no loads' data, no signal by name",
      ],
      cost: "0 B; a browser per session.",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 4, setup: 2, insight: 2 },
    },
  ],
};
