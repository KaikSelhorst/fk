// The Lab's study of "Page transitions": /lab/page-transitions (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "page-transitions",
  title: "Page transitions",
  question: "How does an app animate the change from one page to the next?",
  status: "built",
  chosen: "css-rule",
  notes: [
    "The platform: the View Transitions API. `document.startViewTransition(update)` captures the page, runs " +
      "`update`, and animates from the old picture to the new one (a cross-fade by default, the rest in CSS: " +
      "`view-transition-name`, `::view-transition-old(…)`). For a page load to another page of the site, the CSS " +
      "rule `@view-transition { navigation: auto; }` asks the browser to do it, with no JavaScript.",
    "Where the router changes the page: when a navigation's route has loaded (code and data), in one task. With " +
      "transitions, that change goes in `startViewTransition`'s callback, after the old page's capture (a frame); " +
      "the scroll to the top too, or the old page would be captured scrolled.",
    "Measured in Edge (a built app): a click starts the transition with the old page on screen, the new one shows " +
      "in the callback, the page scrolls there; back and forward the same, the browser's scroll restored. Edge " +
      "started with `--disable-frame-rate-limit` (the benchmarks') never ends a transition: not fk's, the same with " +
      "`startViewTransition` alone.",
    "Cost: the hand-off is a function the generated client sets only for an app whose CSS has the rule (~120 B " +
      "gzip with it); every router app carries its call and the scroll's (+35 B gzip).",
    "Two layouts (a docs page with a sidebar, the home page without): a cross-fade draws one page's sidebar across " +
      "the other's text. The platform's answer is a transition's types (`:active-view-transition-type(name)` in " +
      "CSS); the router gives its transition the type `layout` when the layout around the page changes. Its " +
      "comparison (~65 B gzip) only for an app whose CSS reads that type: the CLI looks for it as it does for the " +
      "rule.",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `onNavigate((navigation) => {
  if (!document.startViewTransition) return;
  return new Promise((resolve) => {
    document.startViewTransition(async () => { resolve(); await navigation.complete; });
  });
});`,
      complaints: ["The same snippet copied into every app", "A hook and a promise to get right"],
    },
    {
      name: "Next.js",
      code: `// experimental: next.config viewTransition: true, then
<ViewTransition><Page /></ViewTransition>`,
      complaints: ["Experimental, React's component on top of the platform's"],
    },
    {
      name: "Astro",
      code: "<ClientRouter /> // in the head: its router, with transition:name directives",
      complaints: ["Its own directives for what CSS names already"],
    },
  ],
  options: [
    {
      id: "css-rule",
      name: "The platform's CSS rule",
      summary: "`@view-transition { navigation: auto; }` in the app's CSS, the rule that turns on a page load's " +
        "transitions, turns on the router's too. fk finds it at the build.",
      code: `/* routes/global.css */
@view-transition { navigation: auto; }
.post-title { view-transition-name: title; }`,
      pros: [
        "Nothing to learn: the platform's rule, the same for page loads",
        "CSS for all of it",
        "Only apps with it carry the code",
      ],
      cons: ["Found at the build: a router of one's own (fk/router without routes/) does not get it"],
      cost: "~110 B gzip with it, +44 B without",
      scores: { dx: 5, performance: 5, size: 4, effort: 4, familiar: 4 },
      recommended: true,
    },
    {
      id: "prop",
      name: "A router option",
      summary: "`<FileRouter transitions>` or a `transitions` export from the root layout.",
      code: "export const transitions = true; // routes/layout.tsx",
      pros: ["Works with a router of one's own too"],
      cons: [
        "A second switch next to the platform's rule, which still does page loads",
        "An export with a meaning fk gives it",
      ],
      cost: "the same bytes",
      scores: { dx: 3, performance: 5, size: 4, effort: 4, familiar: 3 },
    },
    {
      id: "hook",
      name: "A navigation hook",
      summary: "`onNavigate(cb)`, where the app calls `startViewTransition` itself (SvelteKit's).",
      code: "onNavigate((n) => new Promise((r) => document.startViewTransition(async () => { r(); await n.complete; })));",
      pros: ["The app decides per navigation"],
      cons: ["Every app copies the same snippet", "An API for one use"],
      cost: "the hook in every router app",
      scores: { dx: 2, performance: 5, size: 3, effort: 3, familiar: 4 },
    },
  ],
};
