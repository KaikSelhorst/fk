// The Lab's study of "Code split by export": /lab/split-by-export (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "split-by-export",
  title: "Code split by export",
  question:
    "A file with many components (icons, a ui.tsx, these docs' diagrams) is one chunk in the browser's build: every " +
    "page that uses one of them loads all the ones any page uses. How does a page load only the exports it imports, " +
    "with the app's files and imports written as they are today?",
  status: "built",
  chosen: "by-export",
  criteria: [
    { key: "safety", label: "Safety", hint: "how sure the split module does what the file says: its code run once, in order, its state one" },
    { key: "reach", label: "Reach", hint: "how many apps and files it helps" },
  ],
  notes: [
    "Why it happens: Bun, like esbuild, Rollup and webpack, splits shared code by module. Unused exports are " +
      "removed (tree shaking), but what is left is the union of what every page uses: a chunk shared by pages that " +
      "each use a different export carries them all. Measured on these docs (fk build --static): pages/diagrams.tsx " +
      "(nine diagrams, their clock and shapes) is a 6.8 kB gzip chunk; /docs/introduction uses the counter demo " +
      "(~0.4 kB) and loads the other guides' diagrams and fk/animate with it.",
    "The gain, measured on a copy with the file split by hand (one file per export, the shared helpers in one more; " +
      "the pages' imports pointed at them, nothing else changed): /docs/introduction 36.5 → 30.1 kB gzip, every guide " +
      "with a diagram −4 to −6 kB (reactivity 38.3 → 34.0, sound 38.4 → 32.2, animations 37.0 → 31.4), the pages " +
      "without one the same. Edge, CPU 4×, slow 4G, median of 10 cold loads of /docs/introduction: JavaScript on the " +
      "wire 40.0 → 33.2 kB (−17%), the first click answered 833 → 780 ms (−6%), first paint and a navigation within " +
      "the noise (740/732, 208/213 ms). This is the ceiling for these docs: fk's build would split as the hand did.",
    "Bun can do it from a plugin (spike, Bun 1.4.4): an importer's `import { A } from \"./m\"` rewritten to a part " +
      "of m (a module of its own, in a namespace the plugin serves), the parts' shared code a part they import. Two " +
      "pages importing A and B: each chunk has its own export only, the shared part is one chunk, loaded once, and " +
      "the module's top-level `console.log` ran once on each page, as the whole module's does today. No file is " +
      "written, the app's sources are untouched.",
    "What the split must keep, so that no app sees a difference (GUIDELINES: no surprises): (1) the module's code " +
      "that does something when it runs (a call, `sounds(…)`, an effect, a CSS import, a class with static code) " +
      "stays in a base part every part imports: it runs once, when any export is first imported, as today; what it " +
      "uses goes with it. Only what has no effect when it runs is split: functions, components, classes without " +
      "static code, literals, the compiler's own templates (already marked /* @__PURE__ */), and fk's creators known " +
      "to have none (`signal`, `store`). (2) A top-level `let` and every declaration that assigns it are one part " +
      "(an import cannot be assigned). (3) Declarations that use each other in a cycle are one part. (4) A module " +
      "that cannot be split safely stays whole: `import.meta` (a part's URL is not the file's), top-level await, " +
      "`eval`, a `this` at the top level. (5) An importer that needs the whole module (`import * as m`, `import()`, " +
      "`export *`) gets the file itself, which re-exports every part: the parts are shared with the importers that " +
      "named theirs, so nothing is loaded twice.",
    "Barrels (an index.ts re-exporting a folder), measured on Bun 1.4.4: two pages, one importing A from the " +
      "barrel, the other B and S: Bun put a.ts, b.ts and s.ts in one chunk, so the first page loaded B and S. The " +
      "importers rewritten by hand (`import { A } from \"./c/a\"`): each page loaded its own modules only. The " +
      "split treats a re-export as a part that is the other module's export (`export { A } from`, `export * from`: " +
      "the names read from the other module, `import { A }` then `export { A }`): an import from the barrel goes " +
      "where the export is, and on to that file's own part. Rule (1) holds there too: s.ts runs code when it is " +
      "imported (a call at its top), and today the barrel imports it on every page that imports the barrel; the " +
      "rewritten page still imports s.ts's base part (`import \"./c/s\"`), so that code runs as it did, without S.",
    "The bundlers compared on the same two cases (a barrel; a file of two exports, each used by one page): Bun " +
      "1.4.4 and esbuild 0.28 put the barrel's three files in one chunk (a page loads what the other uses); Rollup " +
      "4.68 and Rolldown 1.2 follow the barrel to its files (each page its own, the file with code that runs shared " +
      "and imported for it, with its export). The file of two exports: one chunk with both, in all four. None " +
      "splits a file by export. Turbopack (Next.js) has a tree shaking that splits modules into parts in its " +
      "sources: not measured here.",
    "How to find the parts without a parser (fk takes no dependency): the compiler's output (templates already " +
      "hoisted) through Bun's transpiler (TypeScript out, one statement per `;`), then fk's mask() (strings, " +
      "comments, regexes blanked) to cut the top-level statements and list the names each uses. A name seen where " +
      "it is not a reference (a property, a key, a shadowing local) only adds a dependency: a part can come out " +
      "bigger, never missing code. Each part keeps the file's text in place, the rest blanked: its line and column " +
      "are the file's (stack traces, source maps).",
    "In fk build only: fk dev serves modules one by one (no chunks, nothing to gain). Only the app's own files " +
      "(a package's are its authors' to split).",
    "Built (src/split.ts, the plugin's `split`, on in fk build's browser bundle). Beyond the rules above: a part " +
      "that is not exported and is used by one other part goes into it (a component's templates and helpers are not " +
      "modules of their own); a part under 800 characters goes into the base when it brings nothing more there (a " +
      "chunk of its own costs more: a 169 B file for toggleSound on every page, before this rule); a module with one " +
      "part left stays whole; the build's entries (the client, the route files) are loaded whole. Every part is " +
      "parsed by Bun's transpiler and the module's exports compared with what Bun reads in the file: on any " +
      "difference the module stays whole, so a split fk got wrong is a module as today, never a broken one.",
    "Measured on these docs' build (fk build --static): the guides with a diagram −3.6 to −6.0 kB gzip " +
      "(/docs/introduction 36.5 → 30.5, sound 38.4 → 32.5, animations 37.0 → 31.8), every other page the same bytes " +
      "and files (installation, lists, the benchmarks: 0 B). Of the docs' modules, pages/diagrams.tsx is split (13 " +
      "parts) and pages/lab.tsx (3); the others have one part worth a chunk and stay whole. Edge, CPU 4×, slow 4G, " +
      "/docs/introduction, median of 10 cold loads, two runs: JavaScript on the wire 40.0 → 33.8 kB (−15%), the first " +
      "click answered 28 to 55 ms sooner (849 → 794 ms in the second), first paint and a navigation within the noise " +
      "(744 → 768, 211 → 217 ms; the first run 748 → 756, 215 → 215). The build: the docs' 330 → 410 ms.",
    "fk's own modules, measured (v0.52.0, these docs, a build with the split applied to src/ too): every page " +
      "+4.4 kB gzip (installation 31.5 → 35.9, introduction 31.6 → 36.0). dom.ts comes out in 3 parts: its " +
      "module-level state (the owner, the listener, the batch, each a `let`) ties nearly every function to one " +
      "part, which goes whole into the base; the router, reactive.ts and api.ts stay whole (one part). Split that " +
      "way, Bun no longer drops what the app does not use from the base: whole, it does. Nor is there a page's " +
      "share to win back: every page loads the same runtime chunks (the layout uses the router, the client " +
      "hydrates), and their code never called by a page view (Edge's coverage, the page loaded, scrolled, the " +
      "theme switched) is the same ~7 kB gzip of ~32 on every page (installation, introduction, navigation, the " +
      "benchmarks): a navigation's, a view transition's, the errors', what a click runs. Loading that later would " +
      "slow the first click, the thing measured to be faster. Kept as it is: the split covers the app's files only.",
  ],
  frameworks: [
    {
      name: "Bun, esbuild, Rollup, webpack",
      code: `// chunks by module: a page importing { CounterDemo } loads
// diagrams.tsx's chunk with every export some page uses`,
      complaints: [
        "Shared chunks bigger than any page needs; the usual advice is one component per file",
        "Barrel files (index.ts re-exporting a folder) pull in what every page imports from them",
      ],
    },
    {
      name: "Next.js (optimizePackageImports, Turbopack)",
      code: `// next.config.js: barrels of the listed packages imported by their parts
experimental: { optimizePackageImports: ["my-icons"] }`,
      complaints: [
        "A list to keep in next.config, packages only; the app's own files are left to the bundler",
      ],
    },
  ],
  options: [
    {
      id: "by-export",
      name: "The build splits a module by export",
      summary:
        "fk build rewrites each import of the app's own modules to the parts it names; a part is the export and what " +
        "only it uses, the module's code that runs (calls, effects) in a base part every part imports. A module it " +
        "cannot split safely stays whole.",
      code: `// nothing changes in the app
import { CounterDemo } from "../pages/diagrams"; // the page loads CounterDemo's part only`,
      pros: [
        "The obvious code is the light code (GUIDELINES rule 3): a file of many components costs what a page uses",
        "Nothing to learn, write or configure; 0 B for an app whose files have one export each",
      ],
      cons: [
        "The split must be right on every module: rules for what runs, state shared, cycles; a module in doubt stays whole",
        "More chunks for the browser to fetch (one per part shared by several pages): to measure where a page has many",
      ],
      cost: "built: −3.6 to −6.0 kB gzip a guide with a diagram on these docs, 0 B for the pages that use no such file",
      scores: { dx: 5, performance: 4, size: 5, effort: 2, familiar: 5, safety: 4, reach: 4 },
      recommended: true,
    },
    {
      id: "barrels",
      name: "Barrel files only",
      summary:
        "Only a module that re-exports others (`export { A } from \"./a\"`, an index.ts) is skipped: an import from it " +
        "goes to the module that has the export. No code is cut, so nothing about what runs can change.",
      code: `// components/index.ts: export { Button } from "./button"; export { Card } from "./card";
import { Button } from "../components"; // → "../components/button"`,
      pros: ["Safe by construction: modules are moved, never cut", "Small to build", "Part of by-export: its re-exports are handled there the same way"],
      cons: ["Not these docs' case: a file of components, not of re-exports", "A barrel whose files have code that runs still needs rule (1)"],
      cost: "estimated: the barrel's other modules off the pages that do not use them; nothing for a file of components",
      scores: { dx: 5, performance: 3, size: 3, effort: 4, familiar: 5, safety: 5, reach: 2 },
    },
    {
      id: "advice",
      name: "One component per file, in the docs",
      summary: "No change in fk: the docs tell apps to put each component in a file of its own.",
      code: `// pages/diagrams/CounterDemo.tsx, pages/diagrams/SignalFlow.tsx, …`,
      pros: ["Nothing to build"],
      cons: [
        "GUIDELINES rule 3: the docs never say \"write it this way, it is faster\"; if they would, fk has a bug",
        "Icons and ui files are written many to a file everywhere, and packages ship them that way",
      ],
      cost: "the same gain, paid by every app's layout of files",
      scores: { dx: 2, performance: 4, size: 4, effort: 5, familiar: 4, safety: 5, reach: 2 },
    },
  ],
};
