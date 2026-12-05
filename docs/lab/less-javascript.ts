// The Lab's study of "Pages with less JavaScript": /lab/less-javascript (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "less-javascript",
  title: "Pages with less JavaScript",
  question:
    "A page that is mostly text (a post, a guide, a product page) loads fk's runtime, its router and every component " +
    "to hydrate the whole page, though only a theme toggle and a menu respond to the reader. How does such a page load " +
    "only the JavaScript of what is interactive, without an app writing more than it does today?",
  status: "decided",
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
    "Measured (2026-12-04), an islands prototype on a copy of these docs (fk build --static, nothing changed in fk): " +
      "/docs/introduction's six interactive parts each in an <fk-island> the build wrote (the sound and theme buttons, " +
      "the menu with the sidebar it opens, On this page, the counter demo, the code block with its Copy button), one " +
      "script hydrating each with fk's own hydrate(), its props read from JSON. Every part works as today's (checked " +
      "in the browser: theme, sound, menu, counter, the guide marked in the sidebar). Its JavaScript: 13.7 kB gzip in " +
      "1 file against 36.5 kB in 13 (−62%): fk's runtime for hydrate alone is 4.6 kB, the theme button with the sound " +
      "it plays 8.4 kB, the menu and On this page +3.5 kB, the counter +0.4 kB, the code block +0.8 kB.",
    "Edge, CPU 4×, slow 4G, median of 10 cold loads: first paint 772 → 672 ms (−13%: the 13 scripts' preloads no " +
      "longer share the network with the CSS and fonts), the theme button and the counter answering a click 849 → 644 " +
      "ms (−24%), JavaScript on the wire 40.0 → 14.2 kB. The cost is the navigation: the pager's Next clicked, the " +
      "cache cleared, until Installation's title shows: 219 ms today (the router: its code and data), 333 ms (+52%) " +
      "with a full load per link (the browser's own view transitions keep the look), 271 ms (+24%) with a 319 B " +
      "script that fetches the next page's HTML and puts its body in, hydrating its islands (the router's in-place " +
      "navigation kept: view transitions, history, no reload). Not measured: with a prefetch on hover (the router " +
      "has one) the HTML fetch would leave the click, as the router's code and data do today.",
    "What the prototype had to change by hand, and so what a design must answer: (1) the sidebar read the URL from " +
      "the router (url()), absent in an island: it took the path as a prop; (2) the menu button and the sidebar it " +
      "opens share a signal: one island around both, so an island is the smallest part holding its state; (3) a " +
      "prop crosses as JSON: the code block's text went twice (the page's HTML and the prop), +0.6 kB gzip on " +
      "Installation (13 code blocks); a function or a child component cannot cross at all; (4) islands share " +
      "modules, so the sound's signal is one across the sound button and every Copy button (Astro's islands, " +
      "bundled apart, need a store for that); (5) a context set outside an island (i18n's locale) does not reach in.",
    "Not decided, on purpose: the gain is large on a page of text (−62% JavaScript, −205 ms to the first click " +
      "answered on a slow phone) and it costs every navigation from such a page (+52 ms with the in-place " +
      "navigation, +114 ms with full loads). GUIDELINES' hard limit, the common case not slower, is met only if " +
      "that cost goes away (a prefetch on hover, to measure) or if only pages that ask pay it. And which parts are " +
      "islands is where a design can surprise (rule 1, no surprises): a prop that does not cross, a context that " +
      "does not reach. The questions for the decision: the app marking its islands or the compiler finding them; " +
      "every page or the pages that ask; the in-place navigation measured again with the prefetch.",
    "Islands set aside for how an app is written (2026-12-04): fast, but a navigation that fetches HTML renders the " +
      "layouts again on the server (their load run on every click; the router keeps a layout's data while its folder's " +
      "part of the path stays), props cross as JSON only and a context does not reach in. What follows keeps the " +
      "router, the layouts and their data, and components as they are written today.",
    "Measured: code split by export, not by module. Bun splits shared code by module: a file of many components " +
      "(these docs' pages/diagrams.tsx, nine diagrams) is one chunk with every export some page uses, loaded whole by " +
      "each page that uses one. /docs/introduction uses the counter (~0.4 kB) and loaded 6.8 kB: the other guides' " +
      "diagrams and fk/animate. The file split by hand into one per export (its shared helpers in one more), on a " +
      "copy: /docs/introduction 36.5 → 30.1 kB gzip, every guide with a diagram −4 to −6 kB (reactivity 38.3 → 34.0, " +
      "sound 38.4 → 32.2, animations 37.0 → 31.4), the others the same. Edge, CPU 4×, slow 4G, median of 10: " +
      "JavaScript on the wire 40.0 → 33.2 kB (−17%), the first click answered 833 → 780 ms (−6%), first paint and a " +
      "navigation the same (740/732, 208/213 ms: within the noise). Nothing changes for an app: the same file, the " +
      "same imports. Done by fk's build, it must keep what a module means: its top-level code that is not a " +
      "declaration (the file's sounds(...) call) runs once whatever export is imported, and state shared by two " +
      "exports stays one; a module it cannot split safely stays whole, as today. Built: see the Lab's split-by-export.",
    "Decided: none of these options. Islands make the page's JavaScript smallest (−62%), but they change how an app " +
      "is written (a layout's load done again per island, props as JSON), and the reader of a page of text never " +
      "sees the difference a navigation pays for it. What was taken from this study instead: a page loads the " +
      "exports it imports (Lab: split-by-export, built in v0.52.0: the docs' guides with a diagram −3.6 to −6.0 kB " +
      "gzip, the app written as before). fk's own runtime split the same way was measured too (every page +4.4 kB): " +
      "the ~7 kB gzip a page view never calls is a navigation's, a transition's, a click's, the same on every page.",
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
      name: "Fresh (an islands/ folder)",
      code: `// islands/ThemeToggle.tsx: hydrated in the browser, with its props
// components/Article.tsx: rendered on the server only
export default function ThemeToggle(props: { dark: boolean }) { … }`,
      complaints: [
        "Props must be serializable: a function or a class cannot be passed to an island",
        "Where a file is decides where it runs: moving a component between folders changes its behavior",
      ],
    },
    {
      name: "Marko (partial hydration by the compiler)",
      code: `<!-- no marker: the compiler sends only the components with state or handlers -->
<let/count=0/>
<button onClick() { count++ }>\${count}</button>`,
      complaints: ["A template language of its own, not JSX", "A smaller ecosystem than JSX frameworks'"],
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
        "Navigation from such a page: +114 ms with full loads, +52 ms with the HTML fetched and put in place (measured)",
      ],
      cost: "measured on a prototype: 36.5 → 13.7 kB gzip, the first click answered 849 → 644 ms (CPU 4×, slow 4G); a navigation 219 → 271 ms with the in-place one (+319 B), 333 ms with full loads",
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
      cost: "as islands when the compiler can tell (the prototype's six islands: four plain, two needing a change, the URL read from the router and a signal shared by two parts)",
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
      cost: "measured: at most ~1 kB gzip (~6%) of a hydrated page, see the notes",
      scores: { dx: 5, performance: 3, size: 3, effort: 3, familiar: 5, reach: 5 },
    },
  ],
};
