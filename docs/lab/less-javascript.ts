// The Lab's study of "Pages with less JavaScript": /lab/less-javascript (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "less-javascript",
  title: "Pages with less JavaScript",
  question:
    "A page that is mostly text (a post, a guide, a product page) loads fk's runtime, its router and every component " +
    "to hydrate the whole page, though only a theme toggle and a menu respond to the reader. How does such a page load " +
    "only the JavaScript of what is interactive, without an app writing more than it does today?",
  status: "studying",
  criteria: [
    { key: "reach", label: "Reach", hint: "how many real pages it helps: a layout with a toggle in it is the common case" },
  ],
  notes: [
    "Measured on these docs (fk build --static), /docs/introduction, a page of text: 3.5 kB gzip of HTML, 35.6 kB gzip " +
      "of JavaScript in 13 files. The page's own module is 182 B of it. The rest: fk's runtime (DOM, reactivity, " +
      "animations: the largest file, 10.9 kB), the router and its view transitions (3.1 kB), the routes' runtime " +
      "and hydration (5.7 kB), the layout's code (the theme toggle, the sound, the menu: 4.4 kB), the sound's (1.1 kB), " +
      "and the head's and the other shared files.",
    "The layout here is interactive (the theme, the sound, the menu, the search), as most sites' are: a page with no " +
      "JavaScript at all would lose them. What would help these docs is the JavaScript of those parts alone, not none.",
    "A smaller runtime, measured first (the option with no new concept): the benchmark's blog home loads 15.7 kB " +
      "gzip (37.8 kB minified), the least of the meta-frameworks (SolidStart 34.8, SvelteKit 35.4, Nuxt 76.9, " +
      "Next.js 137). By source, from the build's source maps: dom.ts 35%, reactive.ts 20%, router.ts 17%, routes.ts " +
      "16%, resource.ts 7%, the app's own code 2%. Every large part is used by that page: the posts' For and its keyed " +
      "diff, hydration, the router (links, aria-current, navigation), a route's data and its resource, the head (its " +
      "<title>), the prefetch on hover. What it loads unused: For's fallback (~320 B minified, ~150 B gzip), referenced " +
      "by every For; a list's reordering (~760 B) is needed by any list that changes order, which no build can rule " +
      "out. At most ~1 kB gzip (~6%), and the one clean cut (~150 B) would take a second For or the compiler choosing " +
      "between two (GUIDELINES rule 1). Not done: the runtime has little to lose without losing features. These " +
      "docs' 35.6 kB is ~15 kB of it and ~20 kB of the docs' own code (the sound, the animated diagrams, the layout). " +
      "Loading much less means hydrating less: the islands.",
    "To measure before choosing: an islands prototype on these docs (the layout's buttons the islands, the guide's " +
      "text plain HTML), its JavaScript and the time to interactive against today's, on the benchmark's slow phone " +
      "(CPU 4×); and how much of the 35.6 kB a plain cut of the runtime (no islands) could take off.",
  ],
  frameworks: [
    {
      name: "Astro (islands)",
      code: `---
import ThemeToggle from "../components/ThemeToggle.jsx";
---
<article>…text…</article>
<ThemeToggle client:load />   <!-- only this one hydrates -->`,
      complaints: [
        "A directive per island (client:load, client:idle, client:visible) to choose and remember",
        "Islands share no state without a store of their own; a page change is a full load (or view transitions)",
      ],
    },
    {
      name: "Next.js (Server Components)",
      code: `// a component is the server's unless its file says "use client"
"use client";
export function ThemeToggle() { … }`,
      complaints: [
        "A directive at the top of a file splits the app in two worlds; what can cross between them is a common error",
        "The RSC payload is sent besides the HTML: the page's text twice",
      ],
    },
    {
      name: "Qwik (resumability)",
      code: `export const Toggle = component$(() => <button onClick$={…}>…</button>);
// nothing runs until a click: its handler is fetched then`,
      complaints: ["`$` in names, a model of its own to learn", "A click waits on the network the first time"],
    },
  ],
  options: [
    {
      id: "no-client",
      name: "A page with no JavaScript, when asked",
      summary:
        "`export const client = false` in a route file: the page and its layouts render on the server only, no script; " +
        "a link from it is a full load.",
      code: `// routes/terms.tsx
export const client = false;
export default () => <article>…</article>;`,
      pros: ["Small to build; 0 B for a page that asks", "Explicit: the file says it"],
      cons: [
        "Only for a page whose layouts are not interactive: none of these docs' pages",
        "A second way to ship a page, for a narrow case",
      ],
      cost: "estimated: the page's JavaScript to 0; nothing for the others",
      scores: { dx: 3, performance: 4, size: 5, effort: 4, familiar: 3, reach: 1 },
    },
    {
      id: "islands",
      name: "Islands, marked by the app",
      summary:
        "The page is server HTML; a component the app marks (a function it imports: `island(ThemeToggle)`, no " +
        "directive) hydrates alone, with its props as JSON. Only the islands' code and the core they use load.",
      code: `// routes/layout.tsx
import { island } from "fk";
const Toggle = island(ThemeToggle);
export default (p) => <><header><Toggle /></header>{p.children}</>;`,
      pros: ["These docs' page: the toggles' code and the core, not the router nor the text's components"],
      cons: [
        "A decision per component, and a rule on what crosses (props as JSON, no shared context)",
        "Navigation between such pages: full loads (with the browser's own view transitions), or the router kept",
      ],
      cost: "estimated: 35.6 kB → the core and the islands (~8 kB); to measure on a prototype",
      scores: { dx: 3, performance: 5, size: 5, effort: 2, familiar: 4, reach: 4 },
    },
    {
      id: "inferred",
      name: "Islands the compiler finds",
      summary:
        "No marker: the compiler sees which components respond (event handlers, signals they write, effects) and " +
        "ships only those, with their props; the rest stays server HTML. The obvious code is the light code.",
      code: `// nothing new: a component with onClick ships its code; text does not
export const ThemeToggle = () => <button onClick={toggle}>{dark.value ? "☀" : "☾"}</button>;`,
      pros: ["Nothing to learn or write (GUIDELINES rule 3: the obvious code is the fast code)", "No duplicate way"],
      cons: [
        "The hardest: what a component does across modules, what it shares (a store, a context) must be known at build",
        "When the compiler cannot tell, it must ship the whole page, as today: the gain then varies with how code is written",
      ],
      cost: "estimated: as islands, when the compiler can tell; to measure on these docs",
      scores: { dx: 5, performance: 5, size: 5, effort: 1, familiar: 3, reach: 4 },
    },
    {
      id: "smaller-runtime",
      name: "A smaller runtime for every page",
      summary:
        "No new model: what a hydrated page loads is cut (the router's and the routes' runtime, what the head and " +
        "the animations bring when unused), as earlier releases did for the server.",
      code: `// nothing changes in the app`,
      pros: ["Every page and app gains, with no new concept"],
      cons: ["Bounded: a page still hydrates whole, its text's components included"],
      cost: "to measure: the share of the 35.6 kB that is not the app's",
      scores: { dx: 5, performance: 3, size: 3, effort: 3, familiar: 5, reach: 5 },
    },
  ],
};
