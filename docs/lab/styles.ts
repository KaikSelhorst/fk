// The Lab's study of "Component styles": /lab/styles (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "styles",
  title: "Component styles",
  question: "How does a component carry its own CSS without clashing with others?",
  status: "built",
  chosen: "modules",
  notes: [
    "Bun bundles CSS modules already: a class's name comes from its file's path (from the working folder), not its " +
      "content, so the browser's bundle, a built server and Bun's dev server give it the same name. Where code runs " +
      "unbundled (fk dev's server, tests), Bun gives a CSS module no names (`{}`): fk's plugin asks Bun's bundler " +
      "for them, a module of one line bundled in memory (~2 ms per file).",
    "What Bun gives: the client entry's CSS file has the CSS of every module the client reaches, a route loaded " +
      "later too; each route file's chunk has a CSS file of its own as well, with what it reaches (its layouts' and " +
      "its page's CSS, from the metafile's cssBundle). fk builds a page's head from the second and follows the page " +
      "with the first; no other CSS file is kept.",
    "Measured (bench/meta/css.ts: the blog styled the same way in each framework, a global stylesheet and four " +
      "modules of ~4 kB; Edge, CPU 4× slower, slow 4G). Linked, every framework pays a round trip for CSS before the " +
      "first paint but Nuxt, which writes it into the page: fk 404 ms, Next.js 372, Nuxt 244. The whole app's CSS " +
      "written in fk's pages: 332 ms, but each page carried 28.5 kB of CSS, uncompressed (fk compressed only at " +
      "build time). Then the page's own CSS in its head (its route file and its layouts', from each chunk's CSS in " +
      "Bun's metafile), the app's file after the page, and pages rendered per request gzipped (level 1: as quick to " +
      "paint as brotli 4, for half the CPU): fk 200 ms, Nuxt 240, Next.js 364, SvelteKit 572, SolidStart 664. A " +
      "navigation with its title styled: fk 181 ms, SvelteKit 199, SolidStart 230, Next.js 362 (Nuxt 26: it fetches " +
      "the post's data before the click). A module saved in development: fk 8 ms, SvelteKit 19, Next.js and " +
      "SolidStart 25, Nuxt 160 (it reloads the page). No framework showed a page or a title unstyled.",
    "Per route is a knife with two edges: a navigation that waits for the next route's CSS (Next.js), and a " +
      "cascade that depends on which page came first (Next.js's oldest complaint about CSS). The app's file after " +
      "the page keeps both away: every navigation finds all the CSS there, in one order, the one fk dev has.",
    "Compressing per request costs CPU, measured as the server's time per request (the requests per second also " +
      "count the load generator decompressing): a gzip of 1 kB costs ~10 µs in a server under load, not the 2 µs of " +
      "a loop, so a page under a packet (1,400 bytes) is sent as it is, one packet either way. A page's start is the " +
      "same on every request (its head, its CSS): compressed once per route (level 9), the rest per request with " +
      "Bun's deflate (node:zlib's costs ~8 µs more), the gzip stream joined where the start ends and its checksum " +
      "carried on. A page of 13 kB: 2.5 kB instead of 3.4, +14 µs instead of +33. A page whose render waits for " +
      "nothing is sent whole (not streamed): the blog without CSS serves as many requests per second as v0.38.0, " +
      "with its scripts named in its head.",
    "In fk dev the head gets Bun's dev server's link tags (from the page that bundles the client): its hot module " +
      "replacement updates them in place on a save. A saved CSS module also loads the server's modules again, so a " +
      "class added has its name on the server.",
    "Global CSS (`import \"./global.css\"`, from a layout) comes with it: before, CSS imported from code was not " +
      "applied with a server, and fk warned about it.",
    "Cost: nothing in the browser's bundle (0 B: no runtime, the names are strings in the code); a page carries " +
      "its own CSS, compressed with it.",
  ],
  options: [
    {
      id: "modules",
      name: "CSS modules",
      summary: "`import s from \"./card.module.css\"` gives class names unique to the file; Bun already bundles them.",
      code: `import s from "./card.module.css";

export const Card = (p: { children?: any }) => <div class={s.card}>{p.children}</div>;`,
      pros: ["Already works with Bun's bundler", "Plain CSS files, typed names"],
      cons: ["A file per component", "Server rendering must load the same names"],
      cost: "nothing at runtime",
      scores: { dx: 4, performance: 5, size: 5, effort: 5, familiar: 4 },
      recommended: true,
    },
    {
      id: "style-tag",
      name: "<style> in the component",
      summary: "A `<style>` in a component's JSX is scoped by the compiler and extracted to a CSS file.",
      code: `export const Card = () => (
  <>
    <style>{\`.card { padding: 1rem }\`}</style>
    <div class="card">…</div>
  </>
);`,
      pros: ["Styles next to their markup (as Svelte and Vue)", "Scoped automatically"],
      cons: ["Compiler work: scoping, extraction, server output", "Live values in CSS need care"],
      cost: "nothing at runtime once extracted",
      scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
    },
  ],
};
