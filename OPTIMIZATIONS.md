# fk — What can be optimized

This document combines the browser benchmark results (`bench/browser/`) with
the fk CPU profile (`bench/browser/prof.ts`). Each optimization lists the
problem, the measured evidence, the solution, the estimated gain and the effort.

> Gains are **estimates** derived from the profile. The real number only comes
> after implementing the change and running `bun run bench` again.

---

## Progress

| version | done | script geomean (1x / 4x CPU) | JS heap per row |
|---|---|---|---|
| v0.1.0 | baseline | 2.13 / 2.07 | — |
| v0.2.0 | 1.1, 1.2, 1.3, 3.3, 4.1, 4.2 | 1.35 / 1.40 (Solid: 1.60 / 1.31) | 1,347 B |
| v0.3.0 | 3.1, 3.2, 3.4 (new) | 1.67 / 1.63 (Solid: 2.96* / 1.69) | 875 B (Solid: 866 B) |
| v0.4.0 | 2.1 template compiler | 1.60 / 1.37 (Solid: 1.76 / 1.56) | 875 B (Solid: 866 B) |
| v0.5.0 | 7.1–7.4 compiled bindings | 1.34 / 1.33 (Solid: 3.19* / 1.49) | 750 B (Solid: 866 B) |
| v0.6.0 | 8.2–8.4 | 1.33 / noisy† (Solid: 2.19 / 1.91) | 630 B (Solid: 866 B) |
| v0.7.0 | 9.1, 9.3 | 1.37 / 1.44 (Solid: 1.63 / 2.00) | 630 B (Solid: 866 B) |
| v0.8.0 | 10.1, 10.2 (new APIs) | 1.34 / 1.29 (Solid: 1.45 / 1.81) | 638 B (Solid: 866 B) |
| v0.9.0 | 11.1 signals as objects (`.value`) | 1.16 / 1.42 (Solid: 1.69 / 2.17) | 590 B (Solid: 866 B) |
| v0.10.0 | 12.1, 12.2 (updates) | 1.36* / **1.26** (Solid: 3.61* / 1.60) | 598 B (Solid: 866 B) |
| v0.11.0 | 13.1, 13.2 (creation, ticks) | 1.30* / **1.08**, fastest at 4x (Solid: 2.73* / 1.54) | 598 B (Solid: 866 B) |
| v0.12.0 | 14.3–14.5 every expression live | 1.26 / 1.39 (Solid: 2.97* / 1.98) | 598 B (Solid: 866 B) |
| v0.13.0 | 15.1, 15.2 bundle size (7.2 → 6.5 kB gzip) | 1.25 / **1.16** (Solid: 3.81* / 1.51) | 598 B (Solid: 866 B) |
| v0.14.0 | 16.1–16.4 `resource`, `Suspense` | **1.19** / 1.46‡ (Solid: 1.57 / 1.87) | 598 B (Solid: 866 B) |
| v0.15.0 | 17.1, 17.2, 18.1–18.6 (base: types, effect order, compiler, core) | 1.34 / **1.27**§ (Solid: 3.54* / 1.34) | 598 B (Solid: 866 B) |
| v0.16.0 | 19.1, 20.4, 21.2 (size, text sinks) | 1.42 / **1.11**¶ (Solid: 1.45 / 1.67) | 518 B (Solid: 866 B) |
| v0.17.0 | features: `ErrorBoundary`, spread/rest props compiled, batch warning | **1.32** / **1.11** (Solid: 2.78 / 1.88) | 518 B (Solid: 866 B) |
| v0.18.0 | 23.2 memo propagation, 25.1 `store` | 1.42 / 1.22‖ (Solid: 1.70 / 1.68) | 518 B (Solid: 866 B) |
| v0.18.1 | 25.2 store rows created faster (A/B only: fk-store create 10,000 rows −9.8%, signals app the same) | — | 518 B (Solid: 866 B) |
| v0.18.2 | 26.1–26.3 (shared sinks, `Index` over stores, store writes) and review fixes | **1.23** / **1.23** (Solid: 1.53 / 1.45); fk-store 1.34 / 1.35 — first run with a browser per framework (26.4) | 518 B (Solid: 866 B) |
| v0.18.3 | CLI and plugin fixes only: the runtime is v0.18.2's | — | 518 B (Solid: 866 B) |
| v0.18.4 | compiler fix only (character references): the runtime is v0.18.3's | — | 518 B (Solid: 866 B) |
| v0.18.5 | 26.5 loop limit, delegation at module start (core benchmark the same; +62 B gzip) | — | 518 B (Solid: 866 B) |
| v0.18.6 | 26.6 select value, prop defaults once (signals app the same; +45 B gzip) | — | 518 B (Solid: 866 B) |
| v0.19.0 | features: `Dynamic`, `Portal`, `lazy` (27.1–27.5, `bench/browser/control.ts`); region fix (+96 B gzip, see 27.1) | **1.44** / 1.54** (Solid: 1.81 / 1.54) | 518 B (Solid: 866 B) |
| v0.20.0 | features: `Switch`/`Match` (28.1); 28.2 one clearing function, 28.3 single-marker regions (table the same as v0.19.0, A/B; +8 B gzip) | — | 518 B (Solid: 866 B) |
| v0.20.1 | 29.1 control flow props as thunks (switch mount −23%), 29.2 one child without an array (table the same, A/B; +57 B gzip) | — | 490 B (Solid: 866 B) |
| v0.21.0 | features: `fk/router` (30.1–30.2, `bench/browser/router.ts`); 29.5 regions without a marker (table the same, A/B; +191 B gzip) | — | 490 B (Solid: 866 B) |
| v0.22.0 | features: router DX (30.3); 29.7 lazy mount and unmounts (−7% to −19%, table the same, A/B; +85 B gzip); 29.8 control benchmark without forced GC; 29.9 bundle measured | — | 490 B (Solid: 866 B) |
| v0.23.0 | features: server rendering and hydration (31.1, `bench/browser/ssr.ts`, `hydrate.ts`; table and control the same, A/B; +88 B gzip) | — | 490 B (Solid: 866 B) |
| v0.24.0 | features: streaming (31.2; +89 B gzip with a resource and a Suspense, the table app the same) | — | 490 B (Solid: 866 B) |
| v0.25.0 | features: the head from anywhere, renderToResponse and Status, mismatch warnings in development (31.3; hydration as v0.23.0, table and control the same, A/B; +24 B gzip) | — | 490 B (Solid: 866 B) |
| v0.26.0 | features: fk dev and fk build for server rendering, example-ssr; 31.4 lazy hydrated in place (+2 B gzip); 29.10 cold lazy mount measured | — | 490 B (Solid: 866 B) |
| v0.27.0 | features: file-based routing, fk/routes (32.1; no bigger than fk/router by hand; dev start 108 ms, build 31 ms) | — | 490 B (Solid: 866 B) |
| v0.28.0 | features: hot components (development only: the production bundle the same size); benchmarks against the meta-frameworks in production (bench/meta, bench/all.sh) | — | 490 B (Solid: 866 B) |
| v0.29.0 | features: `fk/virtual` (24.2; its own entry point, nothing for apps without it); a memo's `peek()` up to date (table the same, A/B; +6 B gzip); every benchmark without the back/forward cache (fk first in 64 of 76) | — | 490 B (Solid: 866 B) |
| v0.29.1 | CLI and types fixes only (nothing to run is explained; `override` for `bun init`'s tsconfig): the runtime is v0.29.0's | — | 490 B (Solid: 866 B) |
| v0.29.2 | CLI fix only (a folder without routes/ is explained): the runtime is v0.29.0's | — | 490 B (Solid: 866 B) |
| v0.29.3 | every benchmark measured again (fk first in 65 of 76); benchmark scripts cleaned up: the runtime is v0.29.0's | — | 490 B (Solid: 866 B) |
| v0.30.0 | features: API routes in fk/routes (32.2, 32.3; nothing in the browser's bundle; GET 39,453/s, SolidStart 24,607); fk build's static files listed at start (fk first in 72 of 81) | — | 490 B (Solid: 866 B) |
| v0.31.0 | features: typed routes (32.4; types only, fk/router +79 B gzip, fk/api 391 B on its own), redirect() and error() as Responses, typed events; fixes: a failing or async load, Navigate on the server (fk first in 71 of 81) | — | 490 B (Solid: 866 B) |
| v0.32.0 | one param syntax (`[id]`, `[...rest]`) and `{ params }` everywhere; a link's data asked for when pressed, from fk/routes (fk/router +37 B gzip); fixes: `//host` links, Navigate's relative Location (fk first in 71 of 81) | — | 490 B (Solid: 866 B) |
| v0.32.1 | a clicked link's route loads before `pushState`, data first, its module imported once (navigation to a post 11.1 → 10.2 ms, A/B; router +13 B gzip); one matcher for fk/router and fk/routes (file routing −91 B); shared control flow helpers and HTML names; fix: `fk dev` and an encoded `../` | — | 490 B (Solid: 866 B) |
| v0.32.2 | fk build's files named by their content (the entry too) and immutable, public/ revalidated with an ETag (the blog's home, second visit: 37,393 → 1,478 B, 41.7 → 33.9 ms); the browser's bundle the same | — | 490 B (Solid: 866 B) |
| v0.32.3 | fk build compresses its text files at build time, brotli 10 and gzip, sent by Accept-Encoding (the blog's home, first visit: 37,637 → 16,543 B; slow mobile network 684 → 583 ms); the build 35 → 51 ms; fix: `--outdir` emptied without looking | — | 490 B (Solid: 866 B) |
| v0.33.0 | features: a layout's data below it, `parent()` in a load and `useLayoutData` (the browser +33 B gzip); no `any` inside fk (the same bundles); CSS imported with a server warned about; the table app v0.32.0's code (A/B the same), Solid's 4x table faster this run (fk first in 64 of 81) | — | 490 B (Solid: 866 B) |
| v0.34.0 | feature: middleware per folder with typed locals (file routing +10 B gzip; requests per second the same, A/B against v0.33.0: home 9,827 and 10,396/s vs 9,561 and 10,452/s); security: a navigation's data only for its path's files, a spread's bad attribute names and string event props left out (the same bundles); the 4x table fk's again (fk first in 72 of 81) | — | 490 B (Solid: 866 B) |
| v0.35.0 | feature: `onResponse` in middleware (server only, the browser's bundles the same; requests per second the same, A/B against v0.34.0: home 9,977 and 10,200/s vs 10,666 and 9,777/s, API GET 39,778 and 42,739/s vs 40,623 and 40,378/s); the docs reorganized (fk first in 72 of 81, v0.34.0's run) | — | 490 B (Solid: 866 B) |
| v0.36.0 | `fk dev` with a server loads again only the app's modules on a save, in place of `bun --hot` (save answered by the server 67 → 56 ms, SvelteKit 63; hot update in the browser 18 → 7 ms, SvelteKit 20); the browser's bundles the same; every benchmark measured again (fk first in 73 of 81, `bench/results/v0.36.0/`) | — | 490 B (Solid: 866 B) |
| v0.37.0 | features: server functions (`server()`, 417 B gzip for the page that calls one, 0 B without, its call trimmed from 474 B (the URL written by the plugin, one pending Promise); 25,343 calls/s, Nuxt 22,562), `cookies()`, `formResult()` (~50 B on a page that calls a server function, ~20 B on the router; a page with one +1.5 µs on the server, a form's result read from its cookie +9.5 µs); security: eight fixes, cookies parsed when first read; fk's own modules not loaded through the plugin (the blog's build 88 → 60 ms); every benchmark measured again on a slower run of the machine (fk first in 71 of 85, `bench/results/v0.37.0/`) | — | 490 B (Solid: 866 B) |
| v0.38.0 | features: `prerender()` (static pages: the browser's bundles the same; a page of 300 items 5,084 → 10,456 req/s from its file, 19 kB → 0.9 kB on the wire in brotli, a 304 with its ETag; built 16 at a time, each load once: 1,000 pages whose load waits 5 ms 10.7 → 0.55 s; sent from its path, no route found: 4.1 → 3.4 µs), `pending()` (+26 B gzip on a page that calls a server function; one listener shared by all was 107 B larger, dropped); fix: a failed load fails its page unread; every benchmark measured again (fk first in 74 of 85, `bench/results/v0.38.0/`) | — | 490 B (Solid: 866 B) |
| v0.39.0 | features: CSS modules and global CSS with a server (0 B in the browser's bundle; each page's CSS in its head, the app's after it: first paint on slow 4G 208 ms, Nuxt 236, where one stylesheet linked in the head waited for it), pages gzipped by the built server (level 1, past 1,400 B: smaller ones cost ~10 µs for no packet saved; the start shared by a route's pages compressed once at level 9, the rest per request: a 13 kB page 2.5 kB on the wire, +14 µs; a streamed page flushed part by part, its shell not held back), scripts preloaded from the head (the last script on slow 4G 803 → 444 ms; `modulepreload` dropped: compiled on arrival, first paint 40 → 48 ms at CPU 4×); fix: a page inside a layout hydrated twice; every benchmark measured again (fk first in 76 of 89, `bench/results/v0.39.0/`) | — | 490 B (Solid: 866 B) |
| v0.40.0 | features: error pages (`error.tsx`; +436 B gzip on every routes/ app, the rest only in an app with one, ~0.6 kB; the server renders a failed page a second time, the home 115 → 118 µs, within noise), a link's data asked for when the mouse stays 65 ms over it (+89 B; click to the post's title styled on slow 4G 77 → 17 ms, SolidStart 6); fixes: a failed navigation waits for its route's code, a layout's children made again after a reset, a hydrated title not restored; every benchmark measured again (fk first in 76 of 90, `bench/results/v0.40.0/`) | — | 490 B (Solid: 866 B) |
| v0.41.0 | one way per thing (GUIDELINES.md): `Show`, `<A>` and `Index` removed for ternaries, `<a href>` and `<For by="index">` (router 7,793 → 7,568 B gzip, async −62, control −18; an app with links and no router 0 B; `For` byte-identical), components returning a branch keep it, a `href` that changes marked again; every benchmark measured again (fk first in 74 of 90, `bench/results/v0.41.0/`; the table at 4× CPU run twice, the machine turned faster mid-run) | — | 490 B (Solid: 866 B) |
| v0.41.1 | 29.11 `lazy`: a waiting instance is one empty text, no effect (mount 17.7 → 13.2 ms for 1,000 rows at 4× CPU, Solid 14.6; unmount −18%); router links compared by the path the anchor resolved, only a changing `href` watched (navigation to a post 11.3 → 10.7 ms); every benchmark measured again (fk first in 76 of 90, `bench/results/40bb8a6/`) | — | 490 B (Solid: 866 B) |
| v0.41.2 | user effects queued once, `Dynamic` over a signal without a memo (600 → 407 B per slot, mount 13.3 → 11.6 ms at 4× CPU, switch −7%; selection in 10k rows −9%); fix: a lazy error with no ErrorBoundary no longer stops its other instances and their Suspense; every benchmark measured again (fk first in 76 of 90, `bench/results/v0.41.2/`) | — | 490 B (Solid: 866 B) |
| v0.42.0 | the API held to GUIDELINES.md: a page redirects on the server from its load only (`<Navigate>` there a 500 naming `redirect()`), `fk`, `fk/router` and `fk/routes` export their documented names only (the rest at `fk/internal…`: the same modules, the table app byte-identical), runtime errors with their fix in development and short in production (table app 8,045 → 8,039 B gzip) | — | 490 B (Solid: 866 B) |
| v0.43.0 | each page with only its own CSS, each route file's CSS a file of its own fetched with the next page's code and data and applied as it shows (the styled blog's home 4.9 → 1.8 kB gzip, Next.js 1.8; the router +260 B gzip in an app with CSS, +40 B without); the blog benchmark made fair, Nuxt and SolidStart load its data on their server; every benchmark measured again (fk first in 79 of 90, `bench/results/v0.43.0/`) | — | 490 B (Solid: 866 B) |
| v0.44.0 | environment variables, page transitions, element animations, sessions, WebSockets and internationalization (466 B a page against Paraglide's 4,284 and next-intl's 15,432); an app using none of them +6 B gzip, +67 B with routes/ (fk first in 89 of 104, `bench/results/v0.44.0/`: the five lost within noise, signals' code unchanged; server start and the build checked by hand, as before) | — | 490 B (Solid: 866 B) |
| v0.45.0 | a built server without the features an app does not use (one page 60.8 → 55.6 kB); with locales, a page −4.9% against an app without them (was −21.8%); `format` with a constant's options as fast as Intl (fk first in 92 of 104, `bench/results/v0.45.0/`: the 4× table back to v0.43.0's numbers, v0.44.0's an outlier, its code unchanged) | — | 490 B (Solid: 866 B) |
| v0.46.0 | server functions with a Standard Schema (0 B in the browser), `{ data, error }` (+146 B gzip for a page that calls one) and files read as they arrive (a 100 MB upload in ~27 MB); `fk build --static` and `--base` (0 B without a base), a route's data by path (+88 B gzip with routes/, throughput the same); Tailwind and Bun plugins; benchmarks not measured again (the latest, v0.45.0's) | — | 490 B (Solid: 866 B) |
| v0.47.0 | `sitemap()` and `pages()` (0 B in the browser, +987 B gzip for a server with a sitemap; 50,000 URLs on each request 44 req/s, Next.js 40, Nuxt 8), endpoints written once (0 B without one), fk dev's error overlay (0 B in a build); server functions back to 24,397 calls/s (v0.46.0's body read through its stream halved them: 11,123), Nuxt 23,434 (fk first in 104 of 111, `bench/results/v0.47.0/`) | 1.24 / 1.13 × the fastest | 490 B (Solid: 866 B) |
| v0.48.0 | fonts from the app's `@font-face` (a page with two fonts 60.9 → 0.8 kB on the wire, first paint on slow 4G 560 → 296 ms, a Chinese page's 820 → 300 ms; 0 B without fonts), a route's CSS past 4 kB gzip linked, images past 4 kB out of the CSS, `fk/sound` (1.26 kB gzip, 0 B without it; its first sound 15.3 ms, Tone.js 40.2), media properties set as properties (0 B gzip); the 50,000-URL sitemap run again alone (the suite's fk 34.6 req/s an outlier: 42.1, Next.js 39.1) (fk first in 100 of 120, `bench/results/v0.48.0/`) | 1.14 / 1.23 × the fastest | 490 B (Solid: 866 B) |
| v0.49.0 | back and forward restore the scroll at once with an app's `scroll-behavior: smooth` (+48 B gzip with the router), a font's faces for other scripts at each page's end with a server of its own (0 B without such fonts); benchmarks not measured again (the latest, v0.48.0's) | — | 490 B (Solid: 866 B) |
| v0.50.0 | security fixes #6–#20: an app with dynamic attributes and a spread +161 B gzip (javascript: URLs, on… props in any case and a spread's markup left out), 0 B in the example app; benchmarks not measured again (the latest, v0.48.0's) | — | 490 B (Solid: 866 B) |
| v0.51.0 | fk/routes knows no platform (`src/platform/`): the Bun server the same size (93.37 kB), `after()` 0 B unless imported, graceful SIGTERM +682 B; `fk build --target cloudflare` (the docs as a Worker: 121 kB gzip, a static page 0–2 ms of CPU, a rendered one 1–4 ms warm); WebSockets' memory per connection 8.8 → 11.1 KB (Nuxt 11.3), throughput the same; fk first in 99 of 120, 11 tied, 10 behind (`bench/results/v0.51.0/`: the 1× table run again alone, the suite's an outlier with vanilla's too, kept as `table-1x-first-run.json`: fk 1.33 → 1.23 × the fastest, Solid 1.59; the 4× table's append and clear behind Solid by 10–15%, fk's own times better than v0.48.0's) | — | 490 B (Solid: 866 B) |
| v0.51.1 | a link's data asked ahead read as it arrives, the click renders in its own task (click → title styled 14.4 → 4.8 ms, SolidStart 7; +85 B gzip in a `routes/` app); fk/sound readies the audio on the reader's first press (a file's first sound 18.1 → 0.2 ms, Howler 9.5; notes' 17.1 → 2.4 ms; +56–59 B); one object per WebSocket connection on Bun (11.1 → 9.5 KB, Nuxt 13); fk first in 100 of 120, 14 tied, 6 behind (`bench/results/v0.51.1/`: WebSockets, core and the 4× table run again alone, the suite's run an outlier on code that did not change, kept as `*-first-run.json`) | — | 490 B (Solid: 866 B) |
| v0.52.0 | `fk build` splits the app's modules by export (`src/build/split.ts`): a page loads the exports it imports (the docs' guides with a diagram −3.6 to −6.0 kB gzip, /docs/introduction 36.5 → 30.5 kB, its first click 28–55 ms sooner at CPU 4× on slow 4G; every other page the same bytes; the docs' build 330 → 410 ms); fk's own runtime unchanged; fk first in 100 of 120, 15 tied, 5 behind (`bench/results/v0.52.0/`: the animations measured until the reader sees them, fk's enter 204 ms and exit 237, Vue 351 and 414, the old start kept as `animate-start.json`; the benchmark apps' JavaScript the same bytes, one export a file; core and the sitemap run again alone, the suite's run an outlier on code that did not change, kept as `*-first-run.json`; the rows that moved are within this machine's noise, near the 5% tie) | — | 490 B (Solid: 866 B) |
| v0.53.0 | `<html lang>`, a parameter with an extension (`[slug].json.ts`), fixes #21–#31; the browser's runtime 8.12 → 8.29 kB gzip (enumerated attributes +0.1 kB, an effect that writes what it read runs again +76 B); the signals the same speed with and without #26/#29 (A/B of the old, the new and the new without its try/catch: within ±5% of each other, run to run); fk first in 96 of 120, 19 tied, 5 behind (`bench/results/v0.53.0/`: core run again alone, the suite's run kept as `core-first-run.json`: 98, 18, 4; the WebSockets' publish p99 and the sitemap's p99 behind → tied; the signals' wide diamond, deep chain and kairo diamond behind alien-signals by 5–10%, the rows that move run to run) | — | 490 B (Solid: 866 B) |
| v0.54.0 | unstyled components (dialog, popover, menu, tooltip, toast, details, tabs, toggle, combobox, listbox, toolbar: 263 B to 2.3 kB each, none in an app that uses none); the browser's runtime 8.29 → 8.44 kB gzip; Bun 1.4.5: the server's memory +9 MB and its start 30 → 40 ms, Bun's own (A/B on one commit, alternated twice: Bun alone +8 to +13 MB; throughput, latency, dev and SSR unchanged); fk first in 94 of 120, 20 tied, 6 behind (`bench/results/v0.54.0/`, measured at e0d8d9f; the table's create 10,000 rows and clear 1,000 rows, the sitemap's p99 and the script time while loading behind by 6–16%, rows that move run to run) | — | 490 B (Solid: 866 B) |
| v0.55.0 | submenus, a menubar and a context menu; a popover's exit on Esc and a click outside (#98); tabs O(n²) → O(n) per change, 1000 tabs 36.9 → 0.7 ms (#126); components set up in one microtask for all, 1000 rows with a menu 18.6 → 2.8 ms of script after the render; the browser's runtime unchanged (8.44 kB gzip); fk first in 95 of 120, 17 tied, 8 behind (`bench/results/v0.55.0/`, measured at 002c8a8; behind: the server's start, WebSockets' publish p99, the 50,000-URL sitemap made on each request, the bundle, two signal graphs against alien; the sitemap run again alone gives 41 req/s and p99 2,348 ms against Next.js' 40 and 2,240, as at v0.54.0: one run's noise, nothing on its path changed) | — | 490 B (Solid: 866 B) |

** The full suite's 4x run had outliers on both sides (fk select row 4.1 ms,
Solid create 10,000 rows below plain JS); a re-run of fk and Solid alone put
fk ahead or level on every operation (select 1.2 vs 2.1 ms, swap 1.3 vs 2.6,
remove 1.6 vs 2.3, create 10,000 rows 236 vs 242).

‡ fk's 4x times were the same or lower than v0.13.0's on every operation
(create 10,000 rows 267.6 → 246.5 ms); plain JS measured faster in this
session, which raised every framework's ratio. The 1x drop of create 10,000
rows (35.9 → 43.1 ms) was checked with an A/B against v0.13.0 (6 rounds,
alternating): 42.3 vs 42.9 ms, +1%: the v0.13.0 figure was a lucky run.

§ The first v0.15.0 table run was disturbed for every framework (Solid's
"update every 10th row" at 1x: 0.5 → 4.9 ms) and was run again. fk's 4x times
are within noise of v0.14.0's on every operation, as the A/B runs of each
change found. The bundle grew 6.5 → 7.0 kB gzip (the whole library: 8,116 →
8,586 B): live text without regions +199 B, effects after the DOM +92 B,
iterative marking +112 B, the rest +67 B.

¶ The first v0.16.0 table run at 4x had fk's "select row" at 6.3 ms; an A/B
against the previous commits (6 rounds, alternating) found 1.27 vs 1.35 ms,
the same, and the table was run again. In total time (click → painted frame)
fk is the fastest at 4x: 1.02, Solid 1.17. Dashboard at 4x: 117 B per cell
(Solid 471), tick median 12.3 ms (Solid 19.0). Bundle 7.0 → 7.1 kB gzip.

‖ The v0.18.0 table run had fk's 4x times above v0.17.0's (create 10,000 rows
175.9 → 240.3 ms) with plain JS unchanged; an A/B against v0.17.0 (6 rounds,
alternating) found every operation the same (create 10,000 rows 202 vs 204
ms): a slow run. The store version (`fk-store`): 1.37 at 1x (a rerun of fk,
fk-store and Solid; the full run's 1x was disturbed) and 1.33 at 4x. Core
1.04 → 1.01; dashboard tick at 4x 11.8 → 11.0 ms. Bundle 7.1 → 7.2 kB gzip
(the store's hooks).

\* Geometric means are only comparable **within** a run: the v0.3.0 session
ran on a slower machine state (the v0.2.0 code measured 8.8 ms for "create
1,000 rows" in it, vs 5.4 ms in its own release run). Use the A/B below for
the fk change, and the 4x run for the comparison with other frameworks.

### v0.6.0, measured

- JS heap per row: 750 → 630 bytes (selector without closures: 746 → 698;
  interleaved dependency arrays: 698 → 630).
- A/B (same session): `For` rows without a closure: create/replace −4%.
- † The 4x run of this release was noisy for fk's sub-millisecond operations
  (select 3.5 ms vs 1.6 ms before). A same-session A/B against v0.5.0 showed
  no difference (select 1.4/1.1 vs 0.9/2.1 ms): it was noise.
- The new profiler (`profile-fk-deep.log`) shows why those operations are so
  noisy: **50–72% of their time is garbage collection** of what the setup step
  (creating 1,000 rows) left behind.
- Dropped: placeholder text node in templates (8.1).

### v0.5.0, measured

fk relative to plain JS in the same run, script time, 4x CPU:

| operation | v0.4.0 | v0.5.0 | Solid (v0.5.0 run) |
|---|---|---|---|
| create 1,000 rows | 1.25× | **1.06×** | 0.83× |
| replace 1,000 rows | 1.21× | **1.07×** | 1.07× |
| create 10,000 rows | 1.35× | **1.20×** | 1.17× |
| append 1,000 to 1,000 | 1.36× | **1.06×** | 1.10× |
| clear 1,000 rows | 1.02× | **0.84×** | 0.91× |

(Plain JS was unusually slow on create/clear in this run, hence ratios below 1.)

- CPU profile of "create 1,000 rows": 6.15 → 4.87 ms; native `cloneNode` +
  `insertBefore` are now more than half of it.
- JS heap per row: 875 → 750 bytes.
- Reactive core vs Solid and Preact signals (`bench/core`): fk has the best
  geometric mean (1.06 vs Preact 1.25, Solid 2.60); Preact leads on long memo
  chains (deep chain: 46 vs 40 ms).
- \* The Solid 1x anomaly showed up again in this run (select 4.3 ms, swap
  6.4 ms); compare with Solid using the 4x column.

### v0.4.0, measured

Template compiler (2.1). fk time relative to plain JS in the same run, script
time, **4x CPU** (the cleanest comparison with Solid):

| operation | v0.3.0 | v0.4.0 | Solid (v0.4.0 run) |
|---|---|---|---|
| create 1,000 rows | 1.69× | **1.25×** | 1.04× |
| replace 1,000 rows | 1.39× | **1.21×** | 1.24× |
| create 10,000 rows | 1.79× | **1.35×** | 1.18× |
| append 1,000 to 1,000 | 1.87× | **1.36×** | 1.24× |
| updates (update/select/swap/remove/clear) | — | unchanged | — |

- fk has the best geometric mean of the frameworks in both v0.4.0 runs (1x:
  1.60 vs Solid 1.76; 4x: 1.37 vs Solid 1.56).
- Profile of "create 1,000 rows": native `cloneNode` + `insertBefore` are now
  ~49% of the time (the same work plain JS does), and `createElement`/`setProp`
  per element are gone. What is left on fk's side: wiring (`$child`, `setProp`,
  `_wire`) and one signal per label.
- Memory per row is unchanged: descriptors were garbage, not retained memory.

### v0.3.0, measured

**Memory** (`bench/browser/memory.ts`, heap snapshot diff, 1,000 rows), JS
bytes retained per row:

| step | bytes/row |
|---|---|
| v0.2.0 | 1,347 |
| 3.4 exact-size arrays | 1,095 |
| 3.1 lean signal nodes | 1,055 |
| single-reader `selector` keys | 959 |
| 3.2 signal methods on first use | **875** |
| *Solid / Svelte / React / Vue* | *866 / 884 / 1,452 / 1,671* |

**Speed**, controlled A/B against v0.2.0 (same session, 3 alternated runs,
median, script time):

| operation | v0.2.0 | v0.3.0 | change |
|---|---|---|---|
| create 1,000 rows | 8.8 ms | 7.9 ms | −10% |
| replace 1,000 rows | 15.3 ms | 14.6 ms | −5% |
| create 10,000 rows | 81.7 ms | 75.3 ms | −8% |
| append 1,000 to 1,000 | 8.0 ms | 7.4 ms | −8% |
| update / select / swap / remove / clear | — | — | unchanged |

**Measured and dropped:**

- **5.1 iterative `stale()`**: an explicit-stack version handled graphs over
  50,000 levels deep, but every variant (global counter, depth argument,
  hybrid) made the common path 5–12% slower on the core benchmark. Real apps
  do not build graphs that deep, and Solid has the same limit.
- **5.2 `runTop()` shortcut**: the owner walk is ~4 levels per row and does
  not show up in the profile.
- **2.2 cheaper JSX descriptors**: they are short-lived garbage, not retained
  memory, and template cloning (2.1) removes them entirely.

**Open methodology issue:** in 3 of the last 4 runs at 1x CPU, Solid showed
2–5 ms on update/select/swap (normally 0.3–0.6 ms), while every other
framework looked normal. It does not happen at 4x CPU. Until it is understood,
compare against Solid using the 4x run.


### v0.2.0, measured

fk time relative to plain JS **in the same run** (removes machine variance
between runs), script time, 1x CPU:

| operation | v0.1.0 | v0.2.0 | change | Solid (v0.2.0 run) |
|---|---|---|---|---|
| create 1,000 rows | 2.59× | 1.64× | −37% | 1.03× |
| replace 1,000 rows | 2.34× | 1.34× | −43% | 1.28× |
| update every 10th row | 1.86× | 1.33× | −28% | 1.50× |
| select row | 3.50× | 0.50× | −86% | 1.50× |
| swap 2 rows | 3.75× | 1.00× | −73% | 2.75× |
| remove row | 1.00× | 1.33× | +33% | 2.67× |
| create 10,000 rows | 2.45× | 2.02× | −18% | 1.26× |
| append 1,000 to 1,000 | 2.21× | 1.73× | −22% | 1.17× |
| clear 1,000 rows | 1.14× | 1.10× | −4% | 1.07× |

- Sub-millisecond operations (select, swap, remove) are close to the timer
  resolution (~0.1 ms), so their ratios are noisy; the trend is what matters.
- The profile confirms each change: the 1,000 `removeChild` calls (35% of
  "replace") and the 1,000 class re-runs on "select" are gone.
- **What remains is creation**: `insertBefore` + `createElement` + `setProp`/`assign`
  are still ~65% of "create 1,000 rows". Only template cloning (2.1) fixes that.

Raw numbers: `bench/browser/results/v0.2.0/`.

---

## 1. Baseline (v0.1.0)

Edge 156 (headless, Windows), 10 runs per test (median). **script** = framework
time (JS + DOM, no layout/paint). Geometric mean; 1.00 = plain JavaScript.

| | script (1x CPU) | script (4x CPU) | total (4x CPU) | memory (1k rows) | bundle gzip |
|---|---|---|---|---|---|
| vanilla | 1.00 | 1.00 | 1.02 | 0.8 MB | 1.2 kB |
| **Solid** | **1.41** | **1.63** | 1.19 | 4.0 MB | 7.1 kB |
| Svelte 5 | 2.05 | 2.00 | 1.20 | 6.2 MB | 20.3 kB |
| **fk** | **2.13** | **2.07** | 1.21 | **2.6 MB** | **4.8 kB** |
| Vue 3 | 3.42 | 3.54 | 1.33 | 7.3 MB | 23.2 kB |
| React 19 | 5.51 | 5.30 | 1.72 | 6.4 MB | 66.0 kB |

### fk vs Solid, per operation (script, 4x CPU, in ms)

| operation | vanilla | fk | Solid | fk/Solid |
|---|---|---|---|---|
| create 1,000 rows | 18.0 | 42.1 | 23.6 | **1.78×** |
| replace 1,000 rows | 36.7 | 82.9 | 53.1 | **1.56×** |
| update every 10th row | 2.1 | 3.0 | 3.0 | 1.00× |
| select row | 0.9 | 2.9 | 2.3 | 1.26× |
| swap 2 rows | 0.9 | 3.1 | 2.6 | 1.19× |
| remove row | 0.8 | 1.9 | 2.4 | **0.79×** (fk wins) |
| create 10,000 rows | 249.1 | 392.7 | 258.3 | **1.52×** |
| append 1,000 to 1,000 | 22.7 | 44.6 | 26.4 | **1.69×** |
| clear 1,000 rows | 23.1 | 26.2 | 24.9 | 1.05× |

**Takeaway:** fk is already on par with Solid for updates. **The whole gap is
in creating and replacing rows**, and the profile shows why.

### fk CPU profile (self time, 1x CPU)

```
create 1,000 rows — 7.45 ms
  24.2%  insertBefore        (native: inserting every node, one by one)
  11.1%  insert              (fk: resolving JSX descriptors)
  10.4%  createElement       (fk)
   9.1%  setProp             (fk: applying each prop)
   8.0%  createElement       (native)
   7.2%  assign              (fk: setAttribute/className)
   ...   link, run, signal, effect (reactive core: ~9% combined)

replace 1,000 rows — 13.67 ms
  35.0%  removeChild         (native: removes the 1,000 old rows one by one)
  16.8%  insertBefore
   ...

select row — 1.01 ms
  55.4%  (garbage collector)
  21.9%  assign              (1,000 class effects re-run; only 2 change)
```

---

## 2. Optimizations, by priority

Legend: impact 🔥🔥🔥 high · 🔥🔥 medium · 🔥 low | effort: S (hours), M (1–2 days), L (a week or more)

### Priority 1: high impact, low effort

#### 1.1 `For`: fast path when no row is reused 🔥🔥🔥 · S · ✅ v0.2.0
- **Problem:** when the whole list is swapped for new items ("replace"),
  `reconcile` goes through the generic diff and calls `removeRow` on every old
  row: 1,000 `removeChild` calls.
- **Evidence:** `removeChild` = **35% (4.8 ms)** of "replace".
- **Solution:** if no old item appears in the new list and the `For` is the
  parent's only content, clear with `parent.textContent = ""` (as "clear"
  already does). Otherwise, remove with a `Range` (`range.setStartBefore(first);
  range.setEndBefore(end); range.deleteContents()`), a single native operation.
- **Estimated gain:** −30 to −35% on "replace", which would bring fk level with Solid on that operation.

#### 1.2 `selector()` primitive 🔥🔥 · S · ✅ v0.2.0
- **Problem:** `class={() => selected() === row.id ? "danger" : ""}` creates
  1,000 effects depending on the same signal; each selection re-runs all 1,000,
  and only 2 of them change.
- **Evidence:** "select" = 0.7 ms vs 0.3 ms for Solid (1x CPU); `assign` takes
  22% and GC 55% of the time.
- **Solution:** `const isSelected = selector(selected)`, which keeps a
  `Map<key, Set<observer>>` and notifies only the old and the new key. O(1)
  per selection. Same idea as Solid's `createSelector`.
- **Estimated gain:** selection ~3× faster, on par with Solid. Also lowers
  memory (1,000 fewer subscriptions on the `selected` signal).

#### 1.3 Remove allocations from hot paths 🔥 · S · ✅ v0.2.0
- `region` and `exclusiveRegion` create a new closure on every run
  (`untrack(() => { ... })`). Set `listener = null` directly instead, with the
  update function created only once.
- Event delegation (`dispatch`) calls `Object.defineProperty` and creates a
  `batch` closure on every event. Increment/decrement `batchDepth` directly.
- `setProp` creates `(e) => batch(() => ...)` for non-delegated events: 2
  closures per element. A single shared wrapper can read the handler from a
  property on the element.
- **Estimated gain:** −5 to −10% GC on updates; small, but free.

### Priority 2: the big gap, DOM creation

#### 2.1 Template cloning 🔥🔥🔥 · L · ✅ v0.4.0
- **Problem:** for each row, fk creates 8 elements with `createElement`,
  applies each prop through `setProp`/`assign` and inserts each node with
  `insertBefore`. Solid and Svelte do **one** `cloneNode(true)` of a prebuilt
  `<template>` and only fill in the dynamic parts.
- **Evidence:** `insertBefore` (24%) + `createElement` (18%) + `setProp`/`assign`
  (16%) + `insert` (11%) = **~70% of creation time**.
- **Possible approaches:**

  | approach | how it works | pros | cons |
  |---|---|---|---|
  | **a) Bun build plugin** | a `Bun.plugin` with `onLoad` on `.tsx` turns static JSX into `template("<tr><td>...")` + `cloneNode` + paths (`firstChild.nextSibling`) to the dynamic points | maximum gain; user code does not change | needs a custom JSX parser, since `Bun.Transpiler` does not expose the AST; the biggest effort on this list |
  | **b) `html` tagged template API** | `` html`<tr><td>${id}</td></tr>` ``: a `TemplateStringsArray` has a stable identity per call site, so it can be parsed once, cached as a `<template>` and cloned | no compilation, little code (~200 lines) | different syntax from JSX (an extra API) |
  | **c) runtime shape cache** | in `For`, the first row is created normally and records the static "shape" of the descriptor; later rows with the same shape clone the DOM and only rebind the dynamic parts | transparent to the user | fragile (conditional shapes), cost of comparing shapes |

- **Recommendation:** **(a)**, implemented incrementally: first only native
  elements with static props/children, everything else keeps the current path.
  This is what puts fk at Solid's level for creation.
- **Estimated gain:** −40 to −60% on create, replace and append.

#### 2.2 `FkElement` descriptors create garbage 🔥 · M · ❌ dropped (see Progress)
- **Problem:** every JSX element allocates an `FkElement` + its `props` object,
  which become garbage right after the DOM is created. This lazy ordering is
  needed for Context, so the DOM cannot be created eagerly.
- **Evidence:** GC shows up at 4% in "replace".
- **Solution:** goes away with 2.1 (the compiler emits direct calls, no
  descriptors). Without a compiler, the `props` object can double as the
  descriptor (`props.$type = type`), saving one allocation per element.

### Priority 3: memory

fk already uses less memory than every other framework (2.6 MB), but that is
still ~1.8 kB per row above plain JavaScript.

#### 3.1 Lighter reactive nodes 🔥🔥 · M · ✅ v0.3.0
- **Problem:** the `Computation` class has 17 fields and is used for signals,
  memos and effects. A signal does not need `owner`, `owned`, `cleanups`,
  `context`, `sources`, `sourceSlots`, `state`, `fn`, `runId`...
- **Solution:** split into `SignalNode` (value, observers, slots, equals) and
  `Computation`. The renderer's "leaf" effects (text, attribute), which never
  have children, can skip `owned`/`cleanups`/`context`.
- **Estimated gain:** −30 to −40% memory per row.

#### 3.2 Signals with 4 closures 🔥🔥 · S/M · ✅ v0.3.0
- **Problem:** `signal()` creates 4 functions (getter, `set`, `update`, `peek`) + the node.
- **Solutions:** (a) return a `[get, set]` tuple like Solid (2 closures); or
  (b) an object with `.value` and methods on the prototype, with
  `insert`/`setProp` treating `instanceof Signal` as reactive (keeps `{count}`
  working, but `count()` becomes `count.value`). (b) is the leanest, but it
  changes the API.
- **Done in v0.3.0, without changing the API:** the getter gets a shared
  prototype whose `set`/`update`/`peek` are lazy accessors; the first access
  creates the closure (bound to the node, so detached use still works) and
  caches it on the signal. Signals that only use one method pay for one closure.

#### 3.3 `For` rows with too many objects 🔥 · S · ✅ v0.2.0
- **Problem:** each row creates the `createRoot` owner + the `Row` object + the `dispose` closure.
- **Solution:** make the `Row` itself the owner (implementing the `Owner` interface).

#### 3.4 Arrays that grow with spare capacity 🔥🔥 · S · ✅ v0.3.0
- **Problem:** found with `memory.ts`, not in the original analysis. Arrays
  created empty and grown with `push` reserve room for 17 items; most
  dependency, owner and cleanup arrays hold one or two.
- **Solution:** allocate them at their exact size on first use, and trim a
  `For` row's arrays once the row is built.
- **Measured gain:** 1,347 → 1,095 bytes per row (−19%), the biggest single step.

### Priority 7: compiled bindings (found in the v0.4.0 profile)

#### 7.1 Resolve prop kinds at compile time 🔥🔥 · S · ✅ v0.5.0
- `setProp`/`assign` decided per element, at runtime, whether a prop is an
  event, a class or an attribute. The compiler knows it: it now emits direct
  event assignments, `className` writes and `setAttribute` calls.

#### 7.2 Closure-free bindings 🔥🔥 · M · ✅ v0.5.0
- Every reactive text/attribute created an effect plus a closure. Bindings now
  store their target on the node and share one update function per kind.

#### 7.3 Skip unchanged `className` writes 🔥 · S · ✅ v0.5.0
- Each new row wrote `className = ""`, which invalidates styles for nothing.

#### 7.4 Leaner computations 🔥 · S · ✅ v0.5.0
- Dropped fields computations never use; skip cleanup when nothing is owned
  (−4 to −14% on memo propagation in `bench/core`).

### Priority 8: v0.6.0

#### 8.1 Placeholder text node in templates · ❌ dropped
- `<td> </td>` in the template, so text values only change `.data`. A/B: create
  unchanged, replace ~9% slower (two more nodes to clone and remove per row).

#### 8.2 `For` rows without a closure · ✅ v0.6.0
#### 8.3 Closure-free `selector` unsubscription · ✅ v0.6.0
#### 8.4 Interleaved dependency arrays · ✅ v0.6.0

### Priority 9: v0.7.0 (from the deep profile)

#### 9.1 Adopt the tracking array as the dependency list · ✅ v0.7.0
- The first run built `[source]` and then a separate `[source, slot]` array.
  Now tracking builds the interleaved shape directly and a first run adopts it.
  A/B on `bench/core`: selection −15%, deep chain −11%.

#### 9.2 Template values in fields instead of an array · ❌ dropped
- One allocation per row instead of two. A/B: create 1,000 unchanged, create
  10,000 and append not better (GC timing noisy, no sign of a gain).

#### 9.3 Compare text updates with the last written value · ✅ v0.7.0
- Avoids reading `.data` back from the DOM. A/B: "update every 10th row" −18%.

#### 9.4 Cheaper signal creation · ❌ no change
- Measured in V8: signal with lazy methods via `setPrototypeOf` 165 ns, three
  eager closures 79 ns, getter + node only 22 ns; `bind()` with a prototype set
  once 154 ns. The only cheap options cost ~100 B per row (eager closures) or a
  breaking API change (`.value`), so the current design stays.

#### 9.5 Force a GC before each benchmark measurement · ❌ dropped
- Meant to stop operations paying for the setup's garbage. It made the next
  operation slower for every framework (plain JS: create 1,000 rows 4.0 → 6.4 ms
  in the same session), likely because a full GC discards compiled code.

### Priority 10: API additions (v0.8.0)

#### 10.1 `For` with a key function (`by`) · ✅ v0.8.0
- Rows survive refetches (new objects, same ids). Refetch 1,000 rows, CPU 4x:
  26.0 ms (`For`) → 7.6 ms (`For by`).

#### 10.2 `Index` (list by position) · ✅ v0.8.0
- Nothing moves; changed positions update their `item` signal. Reordered
  refetch: 14.9 ms vs 21.2 ms (`For`) and 25.7 ms (`For by`).

#### 10.3 Proxy-based `store()` · ❌ dropped
- Per-property reactivity with lazy nodes, raw-array mutators and searches.
  Even after optimizing it (internal nodes, one notification per mutation), it
  was 10–50% slower than signals in every operation of the benchmark and used
  803 vs 638 bytes per row: every read goes through a proxy trap. Kept out of
  the release; the code is on the local `feat/keyed-lists` branch.

### Priority 11: API change (v0.9.0)

#### 11.1 Signals and memos as objects with `.value` · ✅ v0.9.0
- Before, a signal was a getter function with lazily created methods, which
  needed `setPrototypeOf` (165 ns per signal in V8, see 9.4). Now the signal is
  the reactive node itself: one object, no closure, no prototype change.
- Measured (A/B against v0.8.0): JS heap per row 638 → 590 bytes; reactive core
  in Bun −13 to −21% on four of five scenarios (the fifth unchanged); the full
  browser benchmark was a tie in A/B, with no loss.
- Breaking change; migration table in the CHANGELOG.

### Priority 12: sustained updates (v0.10.0, from the dashboard profile)

\* The 1x table run of v0.10.0 was noisy (the Solid anomaly again); a
same-session A/B against v0.9.0 showed no change on the table.

#### 12.1 Keep a binding's text node · ✅ v0.10.0
- The profile of a dashboard tick had 60% of the time in `updateChild`, mostly
  three DOM reads per update. Caching the node: −20% CPU per tick. Looking it up
  on the first update instead of on creation keeps row creation as before (A/B:
  grid creation ~10% faster than caching it eagerly).

#### 12.2 Signal-to-DOM bindings without `run()` · ✅ v0.10.0
- A binding on a signal holding a primitive has one fixed dependency: its update
  skips dependency reconciliation and the owner walk. −7% CPU per tick (less
  than the 15% estimated: the safety checks cost something too).

#### 12.3 Insert arrays of templates through a fragment · ❌ dropped
- Rows are built detached from the document, where inserting is already cheap;
  the extra fragment made grid creation slower (14.8 vs 13.0 ms).

#### 12.4 GC measured properly · ℹ️
- `gc.ts`/`dashboard.ts` showed that GC pauses do not follow retained memory:
  most garbage during updates is the text of the new values, the same for every
  framework. Relative to plain JS, fk adds the least GC time.
- After v0.43.0 the dashboard's GC pauses were replaced by the JS it
  allocates (see "The dashboard's GC replaced" under Progress): the pauses do
  follow retained memory, the other way round.

### Priority 13: creation and ticks, a closer look (v0.11.0)

Before implementing anything, each idea from the v0.10.0 profiles was built as a
variant and measured in three same-session pairs against the base (`prof.ts`
for creation, `dashboard-prof.ts` for ticks). The study also corrected earlier
estimates: `run()` was <2.2% of creation (not 7.7%), `$insert` 2.2% (not 6.2%),
event bubbling 3.1% (not 11.5%), and a leaner `Binding` would save 24 B per row
(not 40–60 B).

#### 13.1 Template rows without reading the DOM back · ✅ v0.11.0
- `placeRow` read `lastChild` before and after inserting each row to find its
  nodes. A compiled template is always one element, so the row is the clone
  itself. Create 1,000 rows: 4.80 → 4.44 ms (−7.5% total, −24% of fk's own
  time); create 10,000: 48.2 → 47.3 ms.

#### 13.2 Skip `unwrap()` in direct updates · ✅ v0.11.0
- In the direct path (12.2) the source is already known to be a signal holding
  a primitive, so `updateChild` reads it with `peek()`. Dashboard tick:
  1.635 → 1.578 ms of CPU (−3.5%), faster in 3/3 pairs.

#### 13.3 Subscribe signal bindings before the first run · ❌ dropped
- Creating a binding on a primitive signal without tracking (one known
  dependency) was inconsistent: create 1,000 −4%, create 10,000 +6%
  (48.2 → 51.1 ms, one pair at 55.8 ms).

#### 13.4 Flag signal bindings at creation · ❌ dropped
- Storing "the source is a plain signal" on the binding instead of testing it
  in `direct()`: tick −2.8%, within noise across pairs, and +4 B per binding.

#### 13.5 Stop event bubbling at the render root · ❌ dropped
- Unsafe: portals and nested roots would lose events. Looking up a missing
  handler costs 0.2–0.3 ns per ancestor (`body`, `html`, `document`), so the
  walk past the root is negligible.

#### 13.6 Leaner `Binding` (fewer fields) · ❌ dropped
- Only 24 B per row, and splitting bindings into shapes risks making the hot
  update functions polymorphic.

### Priority 14: every expression live, at no cost (v0.12.0)

A DX change, held to the performance pillar: `{count.value}` (and any
expression) now stays live without `() =>`. The compiler hands each expression
to the runtime as a getter; the cost is in telling the static ones (`{row.id}`)
from the live ones. Each design was measured against v0.11.0 in the same
session (table benchmark, CPU 4x, 3 rounds; the old and new idioms of the
benchmark app both measured).

| design | create 1k | create 10k | select/swap/remove | JS heap/row |
|---|---|---|---|---|
| 14.1 a getter per expression, a binding dropped when it read nothing | +14% | +7% | +29 to +35% | 598 B |
| 14.2 + recycle the dropped binding | +7% | −1% | noise | 598 B |
| 14.3 + one getter per template (`v(i)`) | +7% | +5% | noise | 598 B |
| **14.4 probe first, bind only what reads a signal** | **−2%** | **0%** | noise | 650 B → **598 B** (14.5) |

#### 14.1 A getter per expression · ❌ replaced
- Every expression became `() => (…)` and a binding, dropped after its first
  run when it read nothing. The garbage (a closure and a Binding per static
  expression) made the collector run during the *next* operation: select,
  swap and remove got ~30% slower although they create nothing.

#### 14.2 Recycling the dropped binding · ❌ replaced
- A static expression ran in a spare Binding that was reset and reused: no
  Binding garbage. Removed the GC hit, but `run()` per static expression still
  cost ~6% on creation. In some rounds `updateChild` stayed slow (~9× its usual
  self time): the hot function also handled static values, of another type
  (numbers), and V8 left it unoptimized. Keeping static text out of it fixed that.

#### 14.3 One getter per template · ✅ kept
- `(i) => i === 0 ? … : i === 1 ? … : …` instead of one closure per expression
  (and no values array). Fewer closures, but creation stayed +5–7%: the cost
  was the run per expression, not the closures.

#### 14.4 Probe, then bind · ✅ v0.12.0
- The expression is evaluated under a fixed listener that only collects what
  it reads (no Binding, no owner switch). If it read nothing, its value takes
  the plain path of v0.11.0 (`{row.id}` is written as text, a returned signal
  is bound directly); if it did, the Binding is created already subscribed to
  those reads (selector ones moved over), so nothing runs twice.
- `{x.value}` compiles to `x` with a flag: a signal is then bound directly
  and keeps the direct update path of 12.2.

#### 14.5 Text and class bindings call `v(i)` · ✅ v0.12.0
- A live text or class binding stores the template's getter and its index (in
  `key`, unused there) instead of a closure `() => v(i)`: 650 → 598 B per row,
  the same as v0.11.0.

#### 14.6 Cost: bundle size and allocation · ℹ️
- The runtime grows by 0.53 kB gzip (6.57 → 7.11 kB: probing, promotion, the
  compiled paths); the benchmark app is 7.35 kB, now 0.07 kB above Solid's.
- Creating rows allocates ~5–7% more (0.87 → 0.91 MB for 1,000 rows: the
  values getter of each row), all of it short-lived: retained memory and GC
  pauses are unchanged.

#### 14.8 Method: alternate the order in A/B rounds · ℹ️
- A refactor with identical behavior measured select/swap/remove +16 to +29%
  when it ran second in every round, and −7 to −26% when it ran first: in
  this environment the second build of a round is slower on the short
  operations. The +6–10% on those operations in 14.4 is most likely this bias.
  A/B rounds should alternate which version runs first.
- **A/A test (v0.14.0):** the same code built in two places (a `/tmp`
  worktree and the repo), 6 rounds alternating the order, CPU 4x, came out
  −4% to +6% apart on every operation with more than a few ms, and up to
  +64% on select/update, where one 4–7 ms spike moves the mean. So a
  difference under ~6% in a 6-round run does not tell two versions apart,
  and for the sub-3 ms operations the median (or more rounds) is needed. It
  cleared the empty-value binding of 16.3: its A/B showed +2–7% on create,
  append and clear, paths it does not run (row text is never empty), and the
  A/A put append at −4% with identical code.
- **Tool:** `bench/browser/ab.ts` runs these A/B (and A/A, `--aa`) rounds for
  the table, async and dashboard benchmarks: a worktree of the ref, the order
  alternated per round, medians over rounds rather than means (one spike no
  longer moves the result), the per-round ratio new ÷ base, and a verdict:
  "same" within ±5%, "faster"/"slower" only when at least 5 rounds and all
  but one agree.

#### 14.7 Live inserts run twice on creation · ✅ v0.15.0 (17.2)
- An expression among static siblings (`<p>a {n.value} b</p>`) that reads a
  signal is evaluated once by the probe and again by its region. Correct, but
  a region built from the probe would save that run.

### Priority 15: bundle size (v0.13.0)

For the same features, fk's runtime was already as small as Solid's (~5.9 vs
~6.0 kB gzip for what the table benchmark uses); the app bundle was larger
(7.40 vs 7.28 kB) because a compiled app also carried code only JSX left to
the runtime needs.

#### 15.1 Keep the runtime element path out of compiled apps · ✅ v0.13.0
- `insert()` referenced `createElement`, and the compiled event helpers fell
  back to the generic `setProp` for non-function values: both pulled the
  whole runtime prop path (events, style, classList, attributes) into every
  app. The JSX runtime and `h()` now install `createElement` when they build
  their first element, and the event helpers ignore non-functions.
- Table benchmark app: 7.40 → **6.68 kB** gzip (Solid: 7.28 kB). Same speed
  (A/B, CPU 4x, 4 rounds alternating the order: −2% to +1%).

#### 15.2 `"sideEffects": false` · ✅ v0.13.0
- Lets bundlers other than Bun (webpack, Rollup) drop modules an app does not
  use.

### Priority 16: async data at no cost to the rest (v0.14.0)

#### 16.1 `resource` and `Suspense` in their own code · ✅ v0.14.0
- `resource` lives in `src/resource.ts` and is a `Computation` subclass (a
  `Source` that also tracks): `.value` is a signal read, so `{user.value}` keeps the direct binding path. The only
  extra work on a read is one check (`!ready && loading`) to find the
  Suspense boundary while the first load is pending.
- Suspense counts the resources it waits for; a resource registers when it is
  read inside a boundary during its first load (not when it is created), so
  `resource()` can be called above the `<Suspense>` that shows it. It is
  released when the load settles, fails, loads nothing or is disposed, so a
  boundary never waits for a resource that went away.
- Apps that do not use them do not include them: the table and dashboard
  benchmark bundles only gained the empty-value text binding of 16.3, which
  every app has (+73 B minified).

#### 16.2 Allocation review of `resource` · ✅ v0.14.0
The first version worked but allocated more than it needed. Changes, per
resource and per load:

| | before | after |
|---|---|---|
| tracking the source | an effect + 2 closures, 1 more closure per run (`untrack`) | a `Binding` with a shared update function: no closure; none at all without a source |
| `AbortController` | one per load | only if the fetcher reads `signal` (as TanStack Query does) |
| `loading` / `error` | two signals | one state signal (every change of `error` also changes `loading`, so no extra re-runs) |
| cleanup, batches | an `onCleanup` closure, a `batch(() => …)` closure per settle | a `(node, key)` pair in the owner's cleanups (as selectors do), `batchCall` |

**Measured** (`bench/core/resource.ts`, 10,000 resources over 10,000 source
signals, Bun, median of 7, two rounds alternating the order):

| | fk first | fk after 16.2 | fk after 16.3 | Solid `createResource` |
|---|---|---|---|---|
| create + first load | 19 ms | 7.4–8.0 ms | **4.3 ms** | 35–45 ms |
| reload all | 13–15 ms | 4.9–5.0 ms | **3.6 ms** | 17–23 ms |
| 1,000,000 reads | 10–20 ms (noisy) | 10–13 ms | 10.4 ms | 120–240 ms |
| retained per resource (with its source signal and fetcher) | 808 B | 644 B | **511 B** | 2,867 B |

The last column is after the changes of 16.3 (the resource as its own
computation, the state signal created on first read).

**Size** in the table benchmark app (added to it, minified + gzip): fk
+1.03 kB for `resource` + `Suspense` (6.59 → 7.62 kB), Solid +1.54 kB for
`createResource` + `Suspense` (7.22 → 8.77 kB). Moving the internals from
methods to module functions (the minifier shortens those names) saved 92 B
minified but nothing gzipped: what is left is code, not names.

#### 16.3 Against every framework with an equivalent · ✅ v0.14.0
`bench/browser/async.ts`: 1,000 cards, each loading its own item inside one
Suspense boundary: fk `resource`, Solid `createResource` (+ `latest`, so a
refetch keeps the content), React 19 `use()` (+ a transition for refetches,
promises cached outside render as React requires), Vue `async setup` + `watch`.
Svelte has no stable equivalent and is left out; vanilla is the floor. The
fake API answers when the harness says so: only framework work is measured,
up to the moment the data is in the DOM (the next frame's vsync phase would
dominate). Memory from heap snapshots (`async-memory.ts`).

The first measurement was not a win everywhere: React retained less JS heap
per card (820 B vs fk's 949 B) and Vue unmounted faster. `async-memory.ts`
groups closures by what they capture, which showed where fk's went:

- **2 closures per card came from the renderer, not from `resource`.** A
  live text expression whose first value is empty (`{user.value?.name}` while
  loading) did not take the closure-free text binding (§ 14.5), only text
  did: it got a getter closure. It now gets the same binding, which writes
  nothing until there is a value. This applies to every expression that
  starts empty, not only resources (−104 B per card here, closures and
  their contexts).
- **The state signal behind `loading`/`error` is created on first read**:
  most resources only show their value (−32 B).
- **The resource is its own computation**: `ResourceNode` extends
  `Computation`, its shared function reads the source and loads, so the
  separate binding is gone; its own cleanups tell it when it is disposed
  (as a selector's pair), so it no longer adds an entry to its owner's (−48 B).
  The fetcher now runs with the resource as owner: what it creates is
  disposed at the next load.

Result (CPU 1x, median of 10, two sessions):

| | vanilla | **fk** | Solid | Vue | React |
|---|---|---|---|---|---|
| mount → data in the DOM | 2.5–2.8 ms | **7.8–8.5** | 15.2–16.0 | 14.1–29.4 | 318 (its 300 ms reveal throttle) |
| refetch → new data in the DOM | 1.2–1.3 ms | **3.1–3.4** | 7.1–8.1 | 6.2–6.4 | 56–57 |
| unmount | 1.4–2.0 ms | **2.5–2.8** | 3.0–3.8 | 3.0–3.4 | 7.9 |
| JS heap per card (snapshot) | 20 B | **769** (was 949) | 3,083 | 2,734 | 820 |
| bundle gzip | 0.56 kB | **6.22** | 7.31 | 25.73 | 65.68 |

At CPU 4x (median of 10; the harness's heap figure is a heap delta, not a
snapshot):

| | vanilla | **fk** | Solid | Vue | React |
|---|---|---|---|---|---|
| mount → data in the DOM | 15.5 ms | **30.7** | 51.5 | 136.0 | 442.7 |
| refetch → new data in the DOM | 5.0 ms | **13.1** | 29.9 | 28.9 | 358.0 |
| unmount | 7.1 ms | 12.5 | 12.7 | **11.7** | 34.6 |
| JS heap per card (delta) | 110 B | **905** | 3,282 | 3,006 | 978 |

Unmount at 4x was lost to Vue in two sessions (fk 12.5 / 13.6 ms, Vue
11.7 / 11.5): fixed by 16.4.

#### 16.4 Clear a region that fills its parent at once · ✅ v0.14.0
- **Problem:** unmounting the 1,000 cards (`<Show>` around the boundary)
  removed them one `removeChild` at a time. Vue removes the one `<div>` that
  holds them; Solid empties the parent when the region is all of it.
- **Solution:** `clearRange` checks whether the range is everything the
  parent holds (`from` is its first child, the end marker its last) and then
  empties it with `textContent = ""` and puts the marker back. Lists already
  had this for their own parent; this covers regions (`Show`, a component
  returning a getter, an app's root).
- **Measured** (async benchmark, unmount, 4x, two sessions each): fk 12.5 /
  13.6 → **11.2 / 11.7 ms** (Vue 12.1 / 12.2, Solid 13.0 / 14.0). Table
  benchmark A/B (4x, 6 rounds alternating): every operation within the ±5%
  of the A/A, none of them on a path that removes. +27 B gzip.

Bugs found on the way, both fixed with a test: a `Suspense` inside a region
(`<Show>`) broke the region when its fallback was replaced, since the region
kept the fallback as its first node (it now starts with a fixed marker); and
the read-once warning fired on `resource(v, (x) => api(id, x))`, a read inside
a function (it now looks at the whole statement).

### Priority 17: creation, the base before new features (v0.15.0)

After v0.14.0, the remaining losses were checked one by one. Two were noise:
"create 10,000 rows" in total time (layout and paint; plain JS alone ranged
2.7–4.1 s between sessions, and the DOM of every framework is the same) and
"create 1,000 rows" at 4x (bimodal for every framework, ~17 or ~25 ms per
session). One was real: Vue created the dashboard grid 8–10% faster, every
session (1x 11.2–11.5 vs 12.4–12.8 ms; 4x 52.5–54.6 vs 56–58.7 ms). A CPU
profile of creation (`dashboard-prof.ts --phase create`) showed the same CPU
for both; the difference was in how cells are made.

#### 17.1 Create empty elements instead of cloning them · ✅ v0.15.0
- **Evidence** (browser micro-benchmark, 10,000 cells): `createElement("td")`
  vs cloning a parsed `<td></td>`: 2.4 vs 2.9 ms (1x), 14.5 vs 18.0 ms (4x),
  −17 to −19%. Vue creates its elements; fk cloned every template, even a
  single empty element. With one class or a text the gain is ~5%; with
  several attributes cloning wins (26 vs 33 ms), so only empty elements
  change.
- **Solution:** `$template` notes, when it parses the template, whether it is
  a single empty HTML element, and then creates it.
- **Measured** (`ab.ts HEAD --bench dashboard`, 6 rounds): grid creation
  55.7 → 53.4 ms at 4x (−4.9%, faster in 6 of 6 rounds), 12.5 → 12.1 ms at 1x
  (−4.8%, 5 of 6). Ticks unchanged.

#### 17.2 Live text among siblings: once, with no closure · ✅ v0.15.0
Closes 14.7.
- **Problem:** a live expression among static siblings (`<li>Item {i} of
  {total.value}</li>`, `Hello, {user.value?.name}!`) was evaluated twice on
  creation (the probe, then its region), and each one became a region: an
  effect, 3 closures, kept even while it showed nothing. `{x.value}` compiles
  to the signal itself, which also went to a region. No benchmark had this
  shape (their cells are an element's only child), so it never showed up.
- **Solution:** when the probe gives text or nothing (null, undefined, a
  boolean), `$insert` puts a text node before the marker and creates the
  binding from the probe, indexed (no closure): the expression runs once. A
  signal holding text gets the same node, bound to the signal (so updates
  take the direct path); `bind()` takes the text already shown, so the first
  run writes nothing. If the expression later gives an element or a list,
  the binding hands over to a region (`toRegion`), as before. Replacing the
  marker instead was measured slower (4x, 4,000 inserts: 15.0 vs 13.9 ms), so
  it stays.
- **Measured** (1,000 rows of `<li>Item {i} of {total.value} · step
  {n.value} · {user.value?.name}</li>`, A/B against the previous commit, 6
  rounds × 5 runs alternating): heap per row 937 → **756 B (−19%)**; create
  4x −1.5%, 1x −11%; updating every row 4x −10%, 1x within the 0.1 ms
  resolution. Every expression runs once (test). +188 B gzip in an app that
  uses `$insert` (the table benchmark: its buttons are components, so it
  carries the code without running it).

#### 17.3 Create bindings of plain signals without run() · ❌ dropped
- **Idea:** `bind()` of a signal holding a primitive (every dashboard cell)
  subscribes to it and calls the update directly, as `direct()` does for
  updates, skipping `run()`'s tracking.
- **Measured** (`ab.ts HEAD --bench dashboard`, 6 rounds): creation −0.3%
  (4x) / −0.8% (1x), within the noise; ticks slower in every round at 1x
  (+6.7%), GC +6–7%. Dropped: `run()` is not where creation spends its time
  (the profile: DOM writes, inserts, element creation).

### Priority 18: review against the state of the art (v0.15.0)

A review of every subsystem against Solid, Preact signals, Vue 3.5,
Svelte 5, alien-signals and ivi/udomdiff found the runtime algorithms at
the state of the art (dependency edges in interleaved arrays with O(1)
swap-remove, leaner than linked `Link` objects for rows' fan-in of 1–2;
three-state push-pull like Reactively; the keyed diff with LIS, the minimum
of DOM moves; owners and selectors without closures, beyond Solid). The
problems were in the compiler and in correctness corners.

#### 18.1 The compiler was quadratic in file size · ✅ v0.15.0
- **Problem:** the props rewriter's lookbehinds (`out.slice(-40)`,
  `out.lastIndexOf(";")`, …) read the output string while the scanner was
  still building it with `+=`; each read flattens the rope, copying all of it.
  Compile time per component grew with the file: 153 µs at 43 KB, 1,344 µs
  at 694 KB.
- **Solution:** the lookbehinds read the source, by source index (brackets
  keep where they start in it).
- **Measured** (a file of N generated components): 43 KB 15.3 → 6.2 ms,
  173 KB 139 → 23 ms, 694 KB 2,151 → 169 ms (12.7×); 62–106 µs per
  component at any size. Output and warnings identical for every `.tsx` in
  the repository and the 46 sources of the compiler tests. 0 runtime bytes.

#### 18.2 `await` and `yield` in JSX · ✅ v0.15.0 (correctness)
- **Problem:** an expression with `await`/`yield` cannot move into a
  template's values getter, so the compiler gave up on that JSX. Giving up
  re-scanned it as JavaScript: nested JSX after it was compiled in place,
  and the output rendered `_$tpl(…)` as text
  (`<div>{await load()}<section><p>{y.value}</p></section></div>`). The
  check was a regex on the code, so `{bond.yield}` or a string with "await"
  also gave up, and every expression of that JSX was read once.
- **Solution:** the scanner counts `await`/`yield` tokens (not in strings,
  not after `.`), so it knows which expressions wait. Those are evaluated
  first, as arguments of a function that builds the template
  (`((_$a1_0) => _$tpl(…, (_$i) => … _$a1_0 …))(await load())`); in a
  component's props only the expression itself moves out. The JSX stays
  compiled and its other expressions stay live.

#### 18.3 User effects run after the DOM · ✅ v0.15.0 (correctness)
- **Problem:** DOM bindings and `effect()` shared one queue, so an effect
  queued first saw the DOM from before the update (`count=1 dom=0`). Solid
  (render vs user effects), Vue (`flush: "post"`) and Svelte 5 (`$effect`
  after the DOM) all run user effects after it.
- **Solution:** a computation's kind is MEMO, RENDER (bindings, the
  renderer's own effects: `renderEffect`) or USER (`effect()`). The flush
  runs the queue and moves user effects aside; each of them runs once the
  queue is empty, so a signal one of them writes reaches the DOM before the
  next one runs. Two queues are the cheapest form: no sorting (Vue sorts
  jobs), no tree walk (Svelte 5 walks the effect tree, which fk needs not:
  `runTop` already orders owners).
- **The first version cost 8–12%** on a chain of memos (`bench/core`):
  choosing the queue in `stale()`, the hottest path of the core. Choosing it
  in the flush instead (one comparison per queued node) measures the same as
  before: core bench, 6 scenarios, 3 rounds alternating, all within the
  noise. An A/A of the core bench (same code in the repository and a
  worktree) showed ~10% location bias on "deep" alone.
- **Measured** (`ab.ts`, 6 rounds): dashboard (1x) creation, ticks and memory
  the same; table (4x) 7 of 9 operations the same, select +12.5% (unclear),
  swap +14% (0.17 ms, 5 of 6 rounds) on a path that only adds one
  comparison: most likely the noise of sub-1.5 ms operations (the A/A of
  § 14.8 moved select by 64%). To be checked in the next full run.

#### 18.4 A probe inside a probe · ✅ v0.15.0 (correctness)
- **Problem:** every probe read as one shared node. An expression that wires
  a template right away (`{(resolve(<b>{c.value}</b>), a.value + c.value)}`)
  probes inside a probe: the inner one renewed the shared run id, so a
  source the outer one read afterwards looked already seen and was not
  tracked, and it dropped the selector subscriptions the outer one had made.
- **Solution:** one probe node per nesting level (almost always only the
  first exists), and `probeLive`/`promote`/`probeDrop` look at the node of
  the last finished probe.
- **Measured** (`ab.ts`, table, 4x, 6 rounds): creation +1.8% (1 of 6
  rounds), every operation "same". Update every 10th row came out +14% by
  the median ratio (one 4.6 ms round), on a path with no probe: the noise of
  short operations again.

#### 18.5 The core against alien-signals and Vue 3.5 · ℹ️ v0.15.0
`bench/core/run.ts` compared only Solid and Preact. It now also runs
alien-signals 3.2.1 (the leader of js-reactivity-benchmark) and
`@vue/reactivity` 3.5.44 (effects scheduled through `runIfDirty`, batches
emulating Vue's scheduler), and the kairo scenarios of js-reactivity-benchmark
(each checks its own result). Two sessions, median of 7, ms (× the fastest):

| | fk | Solid | Preact | alien | Vue |
|---|---|---|---|---|---|
| create 100k signals + effects | **17.4–18.0** | 1.6× | 2.0× | 1.5× | 2.3× |
| 200k writes, chain of 10 memos | **67.8–69.9** | 3.5× | 1.09× | 1.00–1.06× | 1.7× |
| fan-out 1 → 10k effects | **27.7–28.0** | 2.6× | 2.6× | 1.1× | 2.3× |
| selection in 10k rows | **45.8–46.3** | 2.6× | 1.09× | 1.2× | 2.8× |
| wide diamond | 18.8–20.0 | 3.7× | 1.4× | **1.00×** | 2.6× |
| deep: 1k-memo chain | 41.9–42.0 (**1.23–1.26×**) | 4.3× | 1.3× | **33.4–34.0** | 2.3× |
| kairo avoidable propagation | **11.3–11.6** | 3.5× | 1.4× | 1.3× | 1.9× |
| kairo broad propagation | 10.1–11.0 (**1.10–1.13×**) | 3.6× | 1.3× | **9.2–9.8** | 1.9× |
| kairo deep propagation | **9.1** | 3.6× | 1.0× | 1.0× | 1.7× |
| kairo diamond | **12.8–12.9** | 3.4× | 1.4× | 1.3× | 2.2× |
| kairo mux | 7.8–8.0 (1.02–1.04×) | 2.5× | **1.00×** | 1.01× | 1.7× |
| kairo repeated observers | **4.2–4.6** | 2.7× | 1.4× | 1.9× | 3.4× |
| kairo triangle | **11.2–11.4** | 3.3× | 1.0× | 1.0× | 1.5× |
| kairo unstable | **9.4–9.8** | 2.0× | 1.5× | 1.4× | 2.4× |
| **geometric mean** | **1.03** | 2.9–3.0 | 1.34–1.36 | 1.17–1.18 | 2.1 |

fk has the best mean and wins or ties 12 of 14. Open: **deep chains** (1,000
memos: alien-signals is 23–26% faster; its propagation and checks are
iterative, with explicit stacks, where fk's `stale`/`updateIfNecessary`
recurse; an iterative `stale` was measured slower in 5.1, but alien shows a
faster iterative design exists) and **broad propagation** (one signal → 50
branches of 2 memos + an effect: 10–13% behind alien).

#### 18.6 Iterative marking, as alien-signals does · ✅ v0.15.0
- **Study:** alien-signals marks (`propagate`) and checks (`checkDirty`)
  iteratively; going down a chain where each node has one observer it keeps
  no stack, and saves a level only when siblings remain. A CPU profile of
  fk's deep chain put 16% in the recursive `stale` and 17% in the recursive
  `updateIfNecessary`; splitting the phases, ~32 of ~39 ms were the pull.
- **Kept: `stale` iterative,** with alien's trick (a level is saved, in two
  module arrays, only when siblings remain). It no longer overflows the stack
  past ~10k levels either. 5.1 had measured an iterative `stale` slower: it
  pushed every node.
- **Dropped: an iterative `updateIfNecessary`** (module-array stack, no
  allocation). It helped only very deep chains (deep −5%) and cost 5–10% on
  the others (chain of 10, avoidable, diamond, mux): its try/finally and
  stack work outweigh a call per level at usual depths.
- **Measured** (`bench/core`, 3 rounds alternating against the previous
  commit, median): deep −10.5%, kairo deep −10%, avoidable −10%, broad −8.7%,
  chain of 10 −7%, wide diamond −5%; unstable +7.8% with overlapping rounds,
  the rest within ±3%. Against alien-signals: broad 1.10–1.13× → **1.01×**,
  deep 1.23–1.26× → **1.14×**; fk's mean over the 14 scenarios 1.03 → 1.01
  (alien 1.20, Preact 1.40, Vue 2.22, Solid 3.00). Browser (`ab.ts`, 6
  rounds): dashboard (1x) creation, ticks, GC the same; table (4x) the same,
  select +6% (0.08 ms) as in most recent A/Bs. +91 B gzip (a compact single
  stack saved only 8 B).

### Priority 19: bundle size after v0.15.0

v0.15.0 grew the library 8,116 → 8,586 B gzip and the benchmark app 6.5 →
7.0 kB, close to Solid's 7.1 kB. A pass over the minified output, measuring
each change (library and app, gzip); two changes that grew the gzip size
while shrinking the raw one were dropped (a shared read helper for the text
bindings, merged guards in `direct`).

#### 19.1 Size pass · ✅
- **`For` and `Index` share their shell** (end marker, fallback, effect,
  disposal) and row creation; the inline "the list fills its parent" clear
  they both repeated is the one `clearRange` already has (OPTIMIZATIONS 16.4).
  Library −150 B, app −19 B.
- **Fields set in the constructors** (`declare` fields): the emitted classes
  had a field definition per field (`val;equals;observers=null;…`), set again
  in the constructor. Same fields, same order, so the same object shape.
  Library −51 B, app −30 B; creation measured faster in the browser (below).
- **`$class`, `$attr` and `$property` share one function** (`setOrBind`):
  −20 B / −17 B. `stale` lost its constant `state` argument: −17 B (app).
- **`insert` without the type switch** (a node or text at the end), a shorter
  message for elements created without the JSX runtime: −73 B (app).
- **One helper for inserting in an SVG context** (`insertAs`, `children`),
  used by regions, `$child`, `$insert` and runtime elements: −31 B (app).
- **Total:** library 8,588 → **8,252 B** (−336), benchmark app 7,180 →
  **6,993 B** (−187; Solid 7,279 B). The whole library is half of Solid's
  (`solid-js` + `solid-js/web` 1.9.18, everything exported: 16,020 B).
- **Measured** (`ab.ts` against v0.15.0): table (4x, 6 rounds) create 1,000
  rows −3.3% and create 10,000 rows −5.5% (every round), the rest the same;
  select came out +8.9% and was run again with 10 rounds: the same (+1.7%),
  as were swap, update and remove. Dashboard (6 rounds): creation −7.5%
  (every round), ticks and GC the same. Core (`bench/core`, 5 rounds of 15
  runs, both versions in worktrees): mean +1.2%, within noise, but "selection
  in 10k rows" +15% every round; in one process (the versions alternating,
  60 rounds, 3 processes) it was the same (median 55–60 ms both): across
  processes this scenario is bimodal (53–97 ms for the same code).

### Priority 20: ideas the frameworks do not use (after v0.15.0)

Five theories, each measured at its ceiling before any implementation.

#### 20.1 Create many rows from one HTML string · ❌ dropped
- **Theory:** one `innerHTML` parse for all the new rows instead of cloning a
  template per row.
- **Measured** (`experiments/create-html.ts`, vanilla page, 1,000 benchmark
  rows with the references a framework keeps): cloning 19.2 ms at 4x; one
  string with the texts in it +77%, moved with a range +86%, parsed into the
  live `tbody` +59%, empty rows from one string then texts set +48%. At 1x
  +59–97%, with 10,000 rows +46–86%. The parser is slower than `cloneNode`
  however the string is built.

#### 20.2 Coalesce writes (per microtask or frame) · ℹ️ kept synchronous
- **Theory:** defer updates to a microtask or a frame, as Vue and Svelte do
  (microtask), so writes that are not batched update the DOM once.
- **Measured** (core, 1,000 signals each shown by a binding, 100 writes):
  independent bindings, the same (0.004 vs 0.003 ms); 100 writes feeding one
  shown aggregate (a total memo), 0.56 ms unbatched vs 0.01 ms batched (~55×).
  Every benchmark already batches: delegated event handlers and `resource`
  run inside `batch`, the dashboard calls it.
- **Kept synchronous:** after a write, the DOM and effects are up to date (no
  `flushSync`, no stale DOM when measuring or focusing right after a write);
  values and memos are current either way. A microtask would only help code
  that forgets `batch` in its own async callbacks (a manual `fetch`, timers,
  WebSocket), where fk also shows intermediate states (a total over half new
  and half old values). Writes from several tasks in one frame are not
  coalesced by a microtask either (Vue and Svelte update once per task); only
  a per-frame scheduler would, at up to a frame of latency.
- **Done (v0.16.0+): a dev-mode warning** when 100 writes outside `batch`
  flush one after another in the same task (event handlers are batched
  already), once per page. It sits behind `process.env.NODE_ENV !==
  "production"`, which bundlers replace: production builds do not contain it
  (benchmark app: the same 18,693 B raw).

#### 20.3 Static dependencies known at compile time · ❌ dropped
- **Theory:** the compiler knows what an expression reads, so its binding
  could subscribe once and skip dependency tracking on each run.
- **Measured** (core, 1,000 bindings updated 200 times): a binding on a
  signal, which already skips tracking (the `direct` path, 12.2), 17 ns per
  update; the same through a tracked getter, one or two signals, 37–40 ns.
  The ceiling, ~20 ns, is 2–3% of an update that writes the DOM (~0.5–1 µs),
  and the common case (`{count}`, `{cell}`) already has it. Expressions with
  conditions or calls have dynamic dependencies the compiler cannot fix.

#### 20.4 Signals write their text nodes · ✅ kept
- **Theory:** a signal shown as text (`<td>{cell}</td>`, `{count}`) needs no
  binding: the text node can be an observer of the signal itself, and
  `write()` sets `text.data` directly, with no binding, queue or flush.
- **Solution:** a signal (not a memo) holding text keeps `sinks`, an array of
  `[text, owner, …]`; the owner's cleanups drop its entries (the same pair
  Selector uses). When the value stops being text (an element, a list) each
  node hands over to a region, created in its owner. Not in SVG.
- **Measured** (A/B against v0.15 + 19.1, CPU 4x): dashboard memory per cell
  225 → 117 B (−48%), create −7.7%, tick median −3.7% and p95 −2.8%, every
  round; GC time the same, GC count 28 → 31 (smaller heap, more and smaller
  collections). Table: update every 10th row −21% (9 of 10 rounds), memory
  −4%; create and append 1,000 rows +3–5% script time (an array and a
  cleanup pair per row instead of a binding), total time the same.
- **Cost:** +239 B gzip (library 8,252 → 8,480; benchmark app 6,993 → 7,232).

#### 20.5 Struct-of-arrays graph · ❌ dropped
- **Theory:** nodes and links as typed arrays indexed by id (no objects, no
  GC, cache-friendly) instead of objects with pointers.
- **Ceiling** (bench/core/soa.ts: the same minimal push-pull algorithm over
  objects and over typed arrays, only the representation differs; two runs):
  propagation is slower with arrays: deep chain +9–12%, fan-out +35–40%,
  wide diamond +6–48% (bounds checks, values and functions in side arrays,
  an index read per hop where objects follow a pointer). Creating is 23–36%
  faster, but only because the arrays are allocated up front; a real core
  must grow them and still needs an object per signal for its API
  (`count.value`), and values are any, not numbers.
- fk already leads the core benchmark (geometric mean 1.04, alien-signals
  1.16), with objects.

### Priority 21: profile pass after text sinks

#### 21.1 Where the total time goes · ℹ️ nothing to fix
- **Question:** in v0.15 fk was 25% behind Solid in total time for "create
  10,000 rows" with close script times.
- **Measured** (bench/browser/experiments/phases.ts: the browser's trace,
  split by phase, CPU 4x, two runs): about 65% of the total is layout, which
  swings ±10% between runs for the same DOM; fk was fastest in one run
  (3,280 vs Solid 3,506 ms) and Solid in the other (3,305 vs 3,511 ms).
  Script (~250 ms) and style are the same; fk's GC is 0–10 ms. The gap was
  layout noise, not something fk does.

#### 21.2 A signal as an element's only child: one DOM call · ✅
- **Problem:** `<a>{row.label.value}</a>` made its text node with
  `createTextNode` + `insertBefore`, two calls into the DOM per row.
- **Solution:** when the element is empty, `textContent` makes the node (as
  Solid does) and the sink takes `lastChild`; "" still makes one by hand.
- **Measured** (A/B, CPU 4x, 6 rounds): script time of create 1,000 −3.5%,
  replace −3.4%, append −5.2%, every round; clear +2.7%. +25 B gzip.

### Priority 22: what the bundle is made of (after v0.17.0)

#### 22.1 Bundle composition and property mangling · ℹ️ measured
- **Measured** (bench/browser/experiments/bundle.ts: the benchmark app built
  as build.ts does, with a source map; each byte attributed to its top-level
  declaration; gzip cost = how much the gzipped bundle shrinks without it):
  18,800 B raw, 7,222 B gzip. By file: `dom.ts` 9,005 B raw (3,348 B gzip
  marginal), `reactive.ts` 7,111 (2,341), the app itself 2,637 (1,169). The
  largest pieces: `For` (keyed diff and rows) 744 B gzip, `$template` 202,
  `run` 174, `lis` 152, `selector` + `Selector` 247, `region` 141, `flush`
  137, `bubble` (event delegation) 128, `list` 120, `stale` 113.
- **Mangling internal property names** (`cleanups`, `val`, `sources`,
  `owned`, `disposed`, `observers`…, 22 names, public API and DOM names
  excluded) to short names: 7,222 → 7,161 B gzip, −61 B (−0.8%), not the
  −10 to −15% estimated in priority 6. gzip already stores a repeated name
  once and points back to it. Not worth an
  unreadable build step: dropped.
- The framework is ~5.7 kB of the 7.2 kB; the rest is the app. Each piece
  pays for itself in the measured operations (the keyed diff for swap and
  remove, `lis` for moves, the selector for select), so a smaller bundle
  would mean removing features, not trimming code.

### Priority 23: deep chains and "remove row" (after v0.17.0)

#### 23.1 The core benchmark's order and mode · ✅ fixed
- **Problem:** fk looked 1.28× slower than alien-signals on "deep: 1k-memo
  chain". An A/A (fk against a copy of itself, same process) found the
  library that runs first in each round up to 16% slower, and fk always ran
  first. The benchmark also ran fk's development-only checks (the batch
  warning), which production builds remove.
- **Fix:** bench/core/run.ts rotates the order every run and sets
  `NODE_ENV=production`; `--only "a|b"` takes several scenarios. With a fair
  order fk and alien-signals tie on the deep chain (35.2 vs 34.9 ms).

#### 23.2 Memo propagation: no `stale()` call, inline `===` · ✅
- **Theory:** when a memo's value changes, its observers in CHECK were marked
  by the write, with everything below them: they only need to become DIRTY,
  with no call to `stale()`. And the default equality (`===`), used by
  almost every signal and memo, can be compared inline instead of called.
- **Measured** (core, fk against a copy of the previous code in the same
  process, 21 runs, twice, minus the A/A offset of each scenario): chain of
  10 memos −17 to −20%, kairo triangle −18%, kairo deep −10%, deep chain
  −5 to −7%, the rest the same. Browser table: nothing slower (select −9.8%,
  remove −7.5%, unclear). +30 B gzip.

#### 23.3 No new rows array per list update · ❌ dropped
- **Problem:** "remove row" spends about half its time in GC (profile, 1x):
  `For` allocates a new array of 999 rows to remove one.
- **R1, update the old array in place** for a removal or an insertion at one
  place: remove −7.5% (5 of 8 rounds, unclear), +199 B gzip (`For` 744 →
  919 B). Too much size for an unclear gain.
- **R1b, reuse the array of the update before last** (double buffer), emptied
  after each update so it keeps no removed row alive: +33 B, but swap +10%
  and remove +9.5% slower (emptying is O(n) even when one row changes).
- The app's own `filter` allocates the same array, as Solid's does; what is
  left of the gap to plain JS (0.8 vs 1.0 ms) is that allocation and the GC
  it brings. A randomized test of removals and insertions was kept.

### Priority 24: a virtual list (after v0.17.0)

#### 24.1 fk's virtual list vs TanStack Virtual · ℹ️ measured
- **Setup** (bench/browser/virtual.ts, CPU 4x, median of 9, three runs):
  100,000 rows, 600 px viewport, 30 px rows, overscan 5. The data is
  created before the list, outside both the time and the heap measured.
  Scrolling is 600 steps of 17 px, each firing the scroll event and forcing
  layout. The heap is what mounting the list adds, after two GCs.

  | | fk, pool | fk, keyed by index | fk, Index | fk + virtual-core | Solid + solid-virtual |
  |---|---|---|---|---|---|
  | mount | 9.0–10.8 ms | 9.5–16.7 | **8.2–8.8** | 22.2–23.6 | 22.4–23.5 |
  | scroll step | **253–383 µs** | 345–596 | 510–542 | 511–534 | 935–1,003 |
  | heap of the list | **14 kB** | 67 | 43 | 483 | 537 |
  | rows in the DOM | 30 | 25 | 25 | 25 | 25 |
  | bundle gzip | **5.10 kB** | 6.57 | 5.66 | 15.85 | 17.69 |

- **Pool** (`fk-pool`): a fixed set of rows; row k shows the item i of the
  window with i % P === k. Moving by one row changes one row's item and
  position; nothing is created, disposed or reconciled. Fastest to scroll
  in every run, the least memory (no per-item state, no row churn) and the
  smallest bundle. It renders the full window (30 rows) even at the top,
  where TanStack renders 25.
- **Keyed by index** (as TanStack): creates the row that enters and disposes
  the one that leaves; the churn makes its scroll time vary the most.
- **Index rows were the wrong idea:** the whole window slides, so every row
  rewrites its text on each row boundary.
- TanStack keeps a measurement object per item (~0.5 MB for 100,000 items)
  and its core in fk is faster than its own Solid adapter, which reconciles
  a store of the visible items on every change. fk's lists have fixed row
  heights; TanStack also measures variable heights, which is what its size
  pays for.

#### 24.2 `fk/virtual`, the pool as a feature · ✅
- **Design** (src/virtual.ts): the pool of 24.1 made of fk's own parts. The
  pool is an `<Index>` over `[0 … P-1]` (P = rows that fit + 1 + 2 ×
  overscan, at most the list's length); row k has two memos, its index
  (`start + (k − start % P + P) % P`) and its item, and one style binding
  (its `translateY`). Per scroll event: one signal write; when the window's
  first index changes, P index memos re-run (integer math) and only the rows
  whose index changed write their item and position. Nothing is created or
  disposed while scrolling; the pool changes size only with the list or the
  viewport (ResizeObserver when `height` is left out).
- **Since (#638, #639):** a row keeps its item while that one is in the
  window (a map from row to index in place of the modulo), the row with the
  focus out of it too, and the rows are in a `For`, in the list's order: the
  one that changes ends is moved in the document, for Tab and screen readers.
  Still one row changed per step. In one session, the step 177 to 195 µs
  before, 265 to 287 after (Solid + solid-virtual: 545 to 585); +1 kB gzip
  (`For`), 18 B in an app that has a list.
- **Why `Index` and `$el`** rather than the prototype's hand-made rows: server
  rendering, hydration (the rows the server sent are taken over), store
  arrays and a pool that follows the list's length come with them, and
  `$el`/`$attr`/`$child` (as fk/router's `<A>`) keep the JSX runtime out of
  compiled apps.
- **Measured** (bench/browser/virtual.ts, same setup as 24.1, median of 7):

  | | fk/virtual | fk, pool (24.1) | fk, keyed by index | fk + virtual-core | Solid + solid-virtual |
  |---|---|---|---|---|---|
  | mount | 10.7 ms | 8.5 | 11.3 | 22.0 | 22.9 |
  | scroll step | **268 µs** | 300 | 410 | 583 | 951 |
  | heap of the list | 80 kB | **14** | 70 | 484 | 537 |
  | rows in the DOM | 31 | 30 | 25 | 25 | 25 |
  | bundle gzip | 6.22 kB | **5.91** | 7.53 | 16.74 | 17.69 |

  Ahead of TanStack Virtual on every measure (with Solid: 2.1× faster to
  mount, 3.5× to scroll, 6.7× less memory, a third of the bundle). Against
  the bare prototype: +0.31 kB and 2.2 ms more to mount at 4x, and 66 kB more
  heap, a fixed cost that does not grow with the list (the bytecode of the
  list code it runs, as `fk-index` in 24.1: 44 kB); scrolling as fast.
- **Found on the way:** a memo's `peek()` returned `val` as it was (stale, or
  `undefined` before a first read). `$insert` peeks a memo to know whether it
  shows text, so hydrating `<p><b>n</b> {m}</p>` with an unread memo took it
  for an empty text (a mismatch, then text added on each update). `peek()`
  now brings a memo up to date as `read()` does: +6 B gzip, and the table
  the same on every operation (bench/browser/ab.ts, 4 rounds at 4x, twice:
  only "append 1,000" unclear, +7.7% then −5.2%).

### Priority 25: an efficient `store()` (after v0.17.0)

#### 25.1 A store faster than Solid's signals · ✅
- **Background:** a first store (v0.6 era, branch `feat/keyed-lists`) was
  dropped, slower than signals in every operation (WeakMap lookups per read,
  a binding per field read).
- **Design** (src/store.ts): a `Proxy` per plain object or array; nodes only
  for properties a computation reads (a read outside one is a property
  lookup); one node per array for its contents; mutating array methods run
  on the raw array and notify once.
- **O1, store text as sinks:** the compiler marks member paths
  (`{row.label}`, deref 2); when the probe read exactly one store property
  and got its value as is, the text node becomes that node's sink (as a
  signal's since 20.4): no binding. `{row.label || "x"}` is not a path and
  stays a binding. Script geometric mean 1.55 → 1.29.
- **O2, nodes on the proxy's handler:** one hidden property per object (its
  proxy) instead of two. No clear gain on its own; kept for simplicity.
- **O3, lists diff store arrays raw:** `For` reads `each[Symbol.for("fk.raw")]`
  for its keys, so swaps and removals scan plain arrays: swap 2.3 → 1.5 ms,
  remove 3.2 → 1.6 ms (CPU 4x).
- **Measured** (table, CPU 4x, fk-store against fk and Solid, both with
  signals): script geometric mean fk 1.01, **fk-store 1.25**, Solid 1.39;
  memory for 1,000 rows 1.5 / **2.8** / 4.2 MB.
- **Cost for apps without stores:** +79 B gzip (benchmark app 7,299 → 7,378):
  the `storeText` hook in `$child`/`$insert` (+53, a no-op until a store
  exists) and the raw-array check in `For` (+26). Two A/B runs of the
  signals app against the previous commit: the same on every operation.

#### 25.2 Store creation: lists read items raw · ✅ (after v0.18.0)
- **Profile** (create 10,000 rows, CPU 1x): fk-store 53.7 ms vs fk 43.2.
  The gap: `{row.id}` is a sink too (~4 ms; in a store the id is a reactive
  property, in the signals app plain text), a proxy per row (`wrap`, ~3 ms)
  and `For` reading each item through the array proxy's trap (~2.6 ms).
- **Dropped first:** cheaper wrapping (a fast path for objects already
  wrapped, handlers as class instances, one reused descriptor, nodes in an
  object with fast properties): A/B against v0.18.0, creation the same, update
  every 10th row +11.6% and swap +15.7% slower (the handler methods), memory
  −4%. Reverted.
- **Kept:** a store array answers `Symbol.for("fk.read")` with a function
  giving the item at an index from the raw array, wrapped; `For` creates rows
  with it, with no trap per index. A/B of fk-store against v0.18.0 (CPU 4x,
  6 rounds): create 1,000 rows −5.6% (every round), create 10,000 rows
  −9.8%, append −9.3%, the rest the same.
- **Cost for apps without stores:** +30 B gzip (benchmark app 7,291 → 7,321),
  accepted. A/B of the signals app against v0.18.0 (CPU 4x): the first run
  (6 rounds) had update every 10th row +6.4% and select row +8.8% slower,
  operations that do not run the changed code; again with 8 rounds, update
  −9.5% faster and select unclear, the rest the same both times: noise on
  the shortest operations, no change.

### Priority 26: algorithmic review (after v0.18.1)

A pass over the runtime looking for costs that grow faster than the work,
which the table benchmark does not reach (each of its signals is shown once).

#### 26.1 Removing a sink was quadratic for a shared signal · ✅
- **Problem:** `Source.unsubscribe` removed a text sink with `indexOf` +
  `splice`. Observers are removed in O(1) (slots, swap-remove); sinks were
  not. A signal shown in every row of a list (`{currency}`, a translated
  label) has one sink per row, and lists dispose rows in creation order:
  each removal finds its node at the front and `splice` shifts the rest.
- **Measured** (Bun, disposing N owners that show the same signal):

  | N | before | after | (a shared observer, for reference) |
  |---|---|---|---|
  | 1,000 | 0.21 ms | 0.17 ms | 0.31 ms |
  | 10,000 | 11.7 ms | 0.79 ms | 0.64 ms |
  | 40,000 | 186 ms | 10.8 ms | 2.5 ms |

- **S1, sinks become a Map past 32** (text → owner): linear, +114 B gzip,
  but `writeSinks` gained an `instanceof Map` test and grew: A/B of the
  signals app against v0.18.1 (CPU 4x), update every 10th row +7.6% (6
  rounds) and +9.4% (8 rounds, 7 of 8): slower on the hot path. Dropped.
- **S2, an index beside the array** (`sinkAt`, a WeakMap of signal → Map of
  text → position), kept up to date by `sink()` past 64 entries: writes
  untouched. A/B (8 rounds): every operation the same. +147 B gzip.
- **Kept, S3: the same index, made on the first removal past 64 entries**
  (and again when a sink added after it is removed; dropped when the list
  is short again). `sink()` and `writeSinks` are as in v0.18.1; removal
  swaps the last pair into place. Worst case (one sink added, one removed,
  in turn, on a long list): one re-index per removal, O(n) as before.
  +132 B gzip (benchmark app 7,458 → 7,590). A/B of the signals app against v0.18.1 (CPU 4x, 8
  rounds): every operation the same (update every 10th row +4.1%, remove
  −6.5% unclear, the rest within ±4%), memory the same.

#### 26.2 `Index` over a store array read every item through the proxy · ✅
- **Problem:** `For` diffs a store array raw (25.1, 25.2); `Index` still
  read `list[i]` through the array proxy's trap, up to three times per row,
  on every update: a `push` onto 10,000 rows ran 10,000 traps.
- **Fix:** the same raw read as `For`: compare `list[RAW]`, give the row's
  signal the item as the store gives it (`list[READ]`).
- **Measured** (Bun, DOM shim, 200 pushes onto a 10,000-row store list):
  230.8 → 11.2 ms (`For`: 33.8 ms). 0 B for apps without `Index`
  (tree-shaken).

#### 26.3 Store writes went through the proxy twice · ✅
- **Problem:** the fix that runs a store object's setters with the store as
  `this` (after v0.18.1) wrote every property with `Reflect.set(target, key,
  raw, proxy)`. With the proxy as receiver, a plain property is written
  through the proxy as well (its own-property lookup, then a define), a
  descriptor object per write. A/B of fk-store against v0.18.1 (CPU 4x, 6
  rounds): select row +31%, update every 10th row +22.7%, swap +7.7%.
- **Measured in V8** (Edge, CPU 4x, 10,000 new objects per sample, a proxy
  each; reading two fields, then writing 1,000 of them):

  | | create 10,000 | update 1,000 |
  |---|---|---|
  | v0.18.1 (plain write, setters not supported) | 10.2 ms | 0.3 ms |
  | `Reflect.set` with the proxy as receiver | 10.1 ms | 1.1 ms |
  | a per-object "has accessors" flag, set on its first write | 10.2 ms | 1.4 ms |
  | the same flag, set when the proxy is made | 19.2 ms | 0.4 ms |
  | **the property's descriptor on each write** | 10.1 ms | 0.5 ms |

  Reading with `Reflect.get(target, key, receiver)` and `isExtensible`
  cost nothing measurable.
- **Kept:** a write reads the property's own descriptor: a data property
  (or a new key) is written plainly; an accessor's setter is called with the
  proxy as `this`. A setter defined later needs nothing more. +39 B gzip for
  store apps (8,406 → 8,445), none for the rest.
- **A/B** of fk-store against v0.18.1 (CPU 4x, 8 rounds): update every 10th
  row −2.0%, replace +0.2%, the rest the same; select row +28% and swap
  +5.8% unclear (3 and 1 of 8 rounds faster; select is the noisiest
  operation). Full table (CPU 4x): fk-store 1.85 → 1.17, update every 10th
  row 7.6 → 2.0 ms, select row 6.1 → 1.0 ms.
- **The full table at 1x disagrees** (results/v0.18.2): fk-store's
  select row 2.6–3.5 ms and swap 4.0–4.1 ms in two full runs, slower than
  at 4x (1.0, 1.2 ms). Not the code: A/B against the commit before the fix
  at 1x (6 rounds), select 0.30 → 0.25 ms and swap 0.30 → 0.30 ms; and
  run.ts alone, after fk or after vanilla, 0.2–0.3 ms. A harness effect:
  see 26.4.

#### 26.4 The table benchmark ran every framework in one browser · ✅ fixed
- **Problem:** run.ts (since its first version) loaded every framework's
  pages in one tab of one browser: same site, so the same renderer process.
  By the third framework it had loaded 180 pages. Two effects:
  - **GCs in short operations.** fk-store's select row 2.6–3.5 ms and swap
    4.0–4.1 ms at 1x in full runs, against 0.2–0.3 ms alone, after fk only
    or after vanilla only; reproduced with exactly vanilla, fk, fk-store
    (select 3.5, swap 4.1 ms), and varying run to run.
  - **The memory column grew with the order.** It reads the process's used
    heap, which held what earlier frameworks left: 1,000 rows were fk 1.9,
    Solid 4.6, Svelte 6.2, Vue 7.3, React 7.0 MB; one browser each, fk 1.5,
    Solid 1.7, Svelte 2.1, Vue 2.8, React 3.2 MB. fk is still the lowest,
    by much less. Every table in results/ before v0.18.2's rerun has this
    column inflated for the frameworks after fk. memory.ts (JS heap per row,
    the progress table's last column) opens its own browser per framework
    and is not affected.
- **Fix:** a new browser for each framework, as js-framework-benchmark
  restarts it. vanilla, fk, fk-store at 1x: select 3.5 → 0.3 ms, swap 4.1 →
  0.3 ms. The later frameworks gained too: Solid's script geometric mean at
  4x 1.59 → 1.45 (select 2.3 → 1.9, remove 2.3 → 1.9 ms), and in total time
  (click to painted frame) Solid is now ahead of fk (1.05 vs 1.17 at 4x).
- results/v0.18.2's script-1x and script-4x were rerun this way.

#### 26.5 A limit on runs per flush · ✅
- **Problem:** an effect that writes a signal it reads queues itself again
  on every run: flush never ends (2,000,000 runs in 112 ms before a probe
  stopped it; without one, the process ran out of memory).
- **Design:** flush's own index already counts the runs of one flush, so
  the check is one comparison per run, no counter. At 1,000,000 (Solid's
  limit) it marks what is left in the queues FAILED (DIRTY would never be
  queued again) and throws; the long message is development-only.
- **Measured:** core benchmark, the guard against HEAD (3 rounds each,
  alternating): every scenario 0.97–1.01, overall median ratio 1.000.
  +62 B gzip (benchmark app 7,590 → 7,652): 37 B the check and error, 25 B
  the recovery (FAILED marking), kept.

#### 26.6 A select's value before its options · ✅
- **Problem** (measured in Edge): a `<select value>` set before its options
  existed showed the first option: through the JSX runtime always (props
  before children), compiled with a list of options or options that load
  later.
- **Fix:** a value no option has is kept on the element and set again when
  its children change (the end of createElement, a list update, a region
  update, a compiled `$child` that inserted more than text). The text path
  of `$child` (list cells) is untouched.
- **Cost:** +45 B gzip (benchmark app 7,652 → 7,697). A/B of the signals
  app against v0.18.5 (CPU 4x): 6 rounds, replace +2.7% (every round, below
  the noise); again with 8 rounds, replace −1.7%, the rest the same (select
  row and remove row unclear, the shortest operations).

### Priority 27: `Dynamic`, `Portal` and `lazy` (after v0.18.6)

Measured with `bench/browser/control.ts`: 1,000 of each against each
framework's equivalent (Solid `Dynamic`/`Portal`/`lazy`, Vue
`<component :is>`/`Teleport`/`defineAsyncComponent`, React a component in a
variable/`createPortal`/`React.lazy`, Svelte a component in state; Svelte has
no portal nor lazy component). Edge, median of 10 runs, ms:

| CPU 4x | vanilla | **fk** | Solid | Svelte | Vue | React |
|---|---|---|---|---|---|---|
| dynamic mount | 2.8 | **16.0** | 17.2 | 31.4 | 26.2 | 28.5 |
| dynamic switch | 7.4 | 13.3 | **12.6** | 30.3 | 40.1 | 18.8 |
| dynamic unmount | 3.0 | 5.2 | **4.2** | 7.8 | 6.9 | 4.4 |
| portal mount | 3.1 | **10.5** | 20.6 | — | 54.5 | 20.2 |
| portal unmount | 2.6 | **4.9** | 6.6 | — | 7.1 | 6.1 |
| lazy mount → loaded | 4.7 | 16.4 | **15.0** | — | 53.8 | 330 |
| lazy unmount | 2.5 | 4.9 | **2.6** | — | 9.5 | 4.7 |
| JS heap per dynamic slot | 20 B | **636 B** | 1,194 B | 1,285 B | 1,617 B | — |

(At CPU 1x fk leads or ties everything but lazy unmount: 1.1 vs Solid 0.5.)

#### 27.1 Regions that begin with a region · ✅ (correctness)
- **Problem:** a region kept a pointer to its first node. When its content
  began with another region (a `<Show>` at the start of a `<Show>`, a list,
  a list fallback that is a region), the inner one changed the nodes at the
  start by itself: what it added later stayed on the page when the outer one
  changed, and a node it removed made the outer one throw (`removeChild`).
  Present since regions existed; found while building `Dynamic` + `lazy`.
- **Fix:** a region keeps a start marker as well as its end marker.
- **Cost:** one empty text node per region. The table app has no regions:
  A/B against v0.18.6 (CPU 4x, 6 rounds) the same on every metric within the
  noise. +96 B gzip (7,697 → 7,793) with 27.2 and 27.3; first recorded
  as +8 B, measured before those were final. 28.2 brings it to 7,768.

#### 27.2 Fewer nodes around a row that is a region · ✅
- A list row made of a single region (`<For>{(x) => <Dynamic …/>}</For>`)
  used to get two row markers around the region's two: it now uses the
  region's markers as its bounds (the region created last is recorded;
  checked against the row's first and last node).

#### 27.3 Clearing many nodes with one `Range` · ✅
- A region with more than 8 nodes (a `<Show>` around a list) clears them
  with `Range.deleteContents()` instead of a `removeChild` each: dynamic
  unmount (1,000 slots, CPU 1x) 1.3 → 0.9 ms. Below 8, creating the Range
  costs more than the calls it saves.

#### 27.4 `lazy`: one wait per boundary, no closure per instance · ✅
- Every instance of a lazy component used to write the Suspense count, join
  a `Set` and register a closure. Like Solid (one resource per lazy
  component), a boundary now waits once per lazy component: a counter of the
  instances inside it, written to the boundary only at 0 → 1 and 1 → 0; an
  instance's cleanup is a `(wait, key)` pair in its owner's cleanups (as
  selectors and resources do). Lazy mount 3.1 → 2.8 ms (CPU 1x, Solid 2.8).

#### 27.5 `Portal`: a single element without markers · ✅
- A Portal put its content between two text markers in the mount. A single
  element (a modal's root) cannot change its nodes, so it now goes in alone
  and leaves with one `removeChild`: portal unmount 1.1 → 0.9 ms (CPU 1x;
  React 0.9, Solid 1.0). A changing `mount` and a waiting Suspense around it
  use an effect; a fixed mount outside a Suspense (the common case) creates
  none.

#### 27.6 What is left: nodes per row · ℹ️ kept
- **Profile** (lazy unmount, CPU 1x): `deleteContents` 0.93 ms of 1.36 ms.
  fk removes 3,000 nodes (each row: the region's two markers and its
  element), Solid 1,000: its rows have no markers, the whole list's effect
  reconciles an array of nodes when any row changes. fk's disposal itself is
  cheaper (0.24 ms vs Solid's 0.28–0.47 ms).
- **Options:** a region with one marker, linking nested regions at its start
  instead (3 → 2 nodes per row), or marker-free rows as in Solid (costlier
  row updates). Done after v0.19.0: see 28.3.

### Priority 28: `Switch`/`Match` (after v0.19.0)

#### 28.1 One memo and one region per Switch · ✅
- **Design:** `Match` renders nothing; the `Switch` reads its cases' props
  without calling them. One memo walks the cases in order and returns the
  winner (index, and the value for a keyed case), so only the conditions up
  to the winner are tracked; its `equals` compares the index (and the value
  only for a keyed case), so the same winner keeps its content. One region
  shows it. Nested `Show`s would cost a memo and a region per case.
- **Measured** (`bench/browser/control.ts`, 1,000 switches with two cases
  and a fallback, CPU 1x, median of 5, ms):

  | | vanilla | **fk** | Solid | Svelte | Vue | React |
  |---|---|---|---|---|---|---|
  | mount | 0.6 | 4.1 | 5.9 | 5.8 | **1.6** | 2.3 |
  | change (all to the other case) | 1.5 | **2.7** | 4.1 | 4.3 | **2.7** | 2.8 |
  | unmount | 0.5 | 0.9 | 1.5 | 1.3 | **0.6** | 0.9 |

  Vue and React render the whole list with its `v-if`/ternaries as one
  component: nothing reactive per row. In fk's mount profile the Switch
  itself is 0.09 ms; the rest is the content and the region's two markers
  per row (`createTextNode`, `insertBefore`; see 27.6).
- **Cost:** ~180 B gzip when used, 3 B otherwise.

#### 28.2 One clearing function, with the Range · ✅
- Region clearing had its own copy of `clearRange` with the `Range` call
  (27.3). It now removes its start marker with the range and puts it back,
  through `clearRange`, which gets the `Range` path: lists dropping many
  rows and Portals use it too. Signals app 7,796 → 7,768 B gzip (the Range
  code itself is ~53 B).
- **A/B against v0.19.0** (table, CPU 4x): 6 rounds, select row +9.8%
  (every round) and remove row +6.7%, though select row does not run the
  changed code; again with 8 rounds, both the same (−3.9%, +1.6%), the
  rest the same but append (−5.1%, code it does not run either): noise.

#### 28.3 Regions and rows begin where their content begins · ✅
- **Problem** (27.6): every region had a start and an end marker (27.1),
  and a list row that was not a single element got two more, unless it was
  one region (27.2): a row that is a `<Switch>` or a `<Dynamic>` was 3 nodes
  where Solid, Vue and React have 1.
- **Tried first (push), dropped:** a region with only its end marker that
  keeps its first node, and a nested region or list at its start telling it
  when that node changes (a global list of the regions created during an
  insert, `try/finally` around each, a link up). Correct, but +159 B gzip,
  +34 B per region, and 5–15% faster on the control benchmark only.
- **Kept (pull):** `insert()` returns where what it inserted begins: a
  node, or the Head of the region or list it begins with. A region keeps
  that (a node or a Head) and asks for the node only when it clears; a list
  keeps its first row's; a row keeps its content's, and needs no markers of
  its own (its last node is always stable: a region or a list ends with its
  marker), only a placeholder when it renders nothing. A region's state is
  one object (its Head) with a shared update function instead of a closure,
  so a region costs less memory than before.
- **Measured** (`control.ts`, fk against the previous commit, alternating
  twice, CPU 1x, ms): dynamic unmount 1.1–1.2 → 0.9–1.0, portal unmount
  0.9 → 0.7–0.8, lazy unmount 1.1–1.3 → 0.9–1.0, switch change 3.1 →
  2.8–2.9, switch mount 4.0–4.1 → 3.8–3.9, the rest the same or lower; JS
  heap per slot 631 → 620 B. Signals app 7,768 → 7,801 B gzip (+33). A/B of
  the table (CPU 4x, 6 rounds): the same (update every 10th row unclear:
  median 1.85 → 1.70, per-round ratio +10%, code it does not run).
- **Tests:** a region keeping a node instead of the Head fails 10 tests; a
  list doing so fails the one written for it.

### Priority 29: profile pass after v0.20.0

Full suite of v0.20.0 (`results/v0.20.0`), then a profile of each place fk
loses or spends more (`prof.ts`, and `control-prof.ts`, new: the same report
for the control-flow operations).

#### 29.1 Live props of the control flow components as thunks · ✅
- **Problem:** in the switch mount profile, the benchmark's own row callback
  was 22% of the time (0.69 ms per 1,000 rows, CPU 1x): it only builds the
  props objects. A live prop compiles to a getter, and V8 creates an object
  literal with an accessor ~14× slower than one with a function in it
  (microbenchmark in Edge, per 1,000 objects: one getter 0.14 ms, one arrow
  0.01 ms, the same through a factory 0.14 ms, `defineProperty` 0.17 ms, a
  class with the getter on its prototype 0.01 ms). Solid compiles the same
  getters.
- **Done:** for `Show`, `Match`, `Switch`, `For` and `Index` imported from
  fk (any alias), with no spread, the compiler passes the live props as
  thunks, `{ $$: { when: () => (x) } }`, and the components read them with
  `prop(props, "when")`, which calls the thunk exactly when the getter would
  run. A live `children` goes there too: `Show` and `Switch` then know it is
  not a keyed callback without `getOwnPropertyDescriptor`. The same names
  from another module, or with a spread (whose own `when` must win), keep
  getters; so does the JSX runtime (FK_COMPILE=0), which evaluates props.
  Prototype getters were not used: `{...props}` and `Object.keys` would miss
  them.
- **Measured** (`control.ts --only fk`, CPU 4x, alternating 3× each, ms):
  switch mount 18.0–20.3 → 14.0–14.5 (−23%), switch change 15.7–18.0 →
  14.3–15.2, the rest the same. Profile of switch mount, CPU 1x: 3.17 →
  2.41 ms.
- **Cost:** example app 8.33 → 8.39 kB gzip; table app (uses `For`, no live
  props) +~37 B.

#### 29.2 An owner's only child without an array · ✅
- **Problem:** 518 B of JS heap per table row, 132 B of it four arrays: the
  row's `owned` (one binding), its `cleanups` (the label's sink), the
  binding's `cleanups` (its selector key) and the label signal's `sinks`.
- **Done:** `owned` holds its only child as is, an array from the second
  one (`adopt`, `cleanNode`; rows trim only arrays).
- **Measured:** 518 → 490 B per row. A/B of the table (CPU 4x, 6 rounds):
  every operation the same, memory −1.8% (every round). Core benchmark:
  the same (create 100k 17.9 → 17.3 ms, deep chain 35.0 → 34.8 ms). +20 B
  gzip.
- **Not done:** the other three arrays (`cleanups` with one pair, `sinks`
  with one pair) would need two more fields on every node or a second shape
  for each; the pair arrays are 32 B each.

#### 29.3 `store()`: the proxy's hidden key · ❌
- **Problem:** fk-store creates 1,000 rows 25% slower than fk with signals
  (CPU 4x: 29.5 against 23.5 ms) and holds 1.8 MB against 1.5 MB. In the
  profile, `wrap` is 4–8% (an `Object.create` handler, the proxy, a
  `defineProperty` with a spread descriptor per row).
- **Tried:** one descriptor object reused (no spread): profile 4.91 →
  4.86 ms; a `WeakMap` instead of the hidden key: 4.76–4.94 ms. A/B of the
  first one (fk-store, CPU 4x, 6 rounds): create +1.4%, the rest the same.
  Dropped.
- **Why the gap stays:** it is the model, not the code: each row is a proxy,
  `row.id` gets a node and a sink of its own (with signals it is a plain
  number), and the row's class binding depends on that node too. Solid's
  store does the same.

#### 29.4 `replaceChild` for a region whose one node changes · ❌
- **Problem:** in switch change and dynamic switch, `removeChild` is
  36–39% of the time (1 µs per node, CPU 1x), ~3× an `insertBefore`:
  detaching a node that was rendered tears down its layout.
- **Tried:** a region that held one node and gets a template replaces it
  with one `replaceChild`. Profile: `replaceChild` 1.42 ms against
  `removeChild` + `insertBefore` 1.02 + 0.39 ms; switch change 2.81 →
  2.97 ms. The browser does the same work. Dropped.

#### 29.5 Regions without a marker · ✅
- **Problem:** unmounts are 66–75% `Range.deleteContents`, and a row that is
  a `Dynamic`, `Switch` or lazy component was 3 nodes in fk (content, its
  text, the region's end marker) against 2 in vanilla and Solid: with 1,000
  rows, `#main` held 3,005 nodes in fk, 2,000 in vanilla, Solid and React
  (Vue's switch: 4,008). That is why lazy unmount was 4.4 ms in fk and
  2.7 ms in Solid (CPU 4x): Solid's lazy rows have no marker.
- **Done:** as it keeps where its content begins (28.3), a region keeps
  where it ends: a node, or the Head of the region it ends with (lists keep
  their end marker, so a list's Head ends there). `insert()` returns where
  what it inserted begins and sets `tail` to where it ends; fragments made
  by `resolve()` and lists carry both (`$h`, `$t`). A region that shows
  nothing holds its place with an empty text node, which is also the text
  node it writes when it shows text. A region clears its old content and
  inserts the new one where it was. List rows keep their end the same way
  (`lastOf`). A compiled template's marker, or the text node that showed a
  value, becomes the region's placeholder instead of staying as its end.
  On an error halfway through new content, the region holds what was
  inserted (and a placeholder), so the ErrorBoundary around it clears it.
  `clearRange` takes its last node (included); its `textContent` path
  still applies when a list's end marker is all that follows.
- **Measured** (`control.ts --only fk`, CPU 4x, alternating 3× each,
  medians, ms): dynamic mount 20.4 → 16.8 (−18%), switch mount 16.4 → 14.2
  (−13%), dynamic unmount 5.4 → 4.8, switch unmount 4.8 → 4.4, lazy unmount
  5.3 → 4.7 (−11%), dynamic and switch change the same (−1%, +5%), JS heap
  per slot 623 → 606 B; `#main` 3,005 → 2,004 nodes. Lazy mount 18.4 →
  20.2 (+10%): its rows show nothing until the component arrives, and the
  empty text node in their place is then removed (one `removeChild` each,
  the price of having no marker). A/B of the table (CPU 4x, 8 rounds):
  every operation the same (a first run found clear 1,000 rows +4.8%: the
  `textContent` path no longer applied with the list's marker after the
  rows; fixed). Signals app 7,858 → 8,049 B gzip (+191; the first version
  was +257).
- **Tests:** 7 for content that ends with a region or a list (rows that end
  with a Show of several nodes, Index rows ending with a region, a Show
  ending with a Show in every combination, a Show ending with a list,
  placeholder reuse, node counts, an error halfway). A region or a row that
  keeps its content's last node instead of its Head fails 21 and 7 tests.

#### 29.7 Lazy mount and unmounts after 29.5 · ✅
- **Problem:** after 29.5, lazy mount was +23% against v0.20.0 in every
  round (A/B of `control.ts`, CPU 4x, 6 rounds; `ab.ts` now takes
  `--bench control`). Profile (`control-prof.ts`, which now takes
  `CALLERS=removeChild`): `removeChild` from `clearRange` in
  `updateRegion`, 1.25 ms (the empty text of each row removed when the
  component arrives), and `updateRegion`'s own time 0.34 → 1.16 ms
  (`lastOf`, `nodeOf`, `previousSibling` read for the error path). Dynamic
  switch was not a regression (the same as v0.20.0, A/B): Solid is ahead
  there since before 29.5.
- **Done:** (1) a region that is an empty text and gets content keeps the
  text as its first node and inserts after it: no removal, and no
  `lastOf`/`clearRange`/`previousSibling` (the next change removes it with
  the rest). Its profile is v0.20.0's again (12.05 ms against 12.24).
  Alone, it made lazy unmount +17% (one more node per row: the range is
  cleared with `deleteContents`, 85% of the unmount, because the empty
  regions of the other `Show`s in `#main` are around it). (2) `clearRange`'s
  `textContent` path: a range with only a few text nodes around it (up to
  8 in all, before and after: other regions, often empty, a list's end
  marker) clears the parent and puts them back; elements around never (an
  iframe would reload). It replaces the old path (only a list's marker
  after the range).
- **Measured** (A/B against v0.21.0+router, `control.ts --only fk`, CPU 4x,
  6 rounds): lazy mount 17.3 → 16.25 ms (−6.6%), lazy unmount 4.10 → 3.50
  (−14.6%), dynamic unmount 4.20 → 3.55 (−14.3%), switch unmount 3.90 →
  3.10 (−19.2%), portal unmount 4.65 → 4.20 (−9.4%), portal mount −4.6%,
  all in every round; mounts and changes the same. Table: every script
  time the same; one run had the swap 2 rows total (paint included) +4.4%
  in every round, the two other runs +0.9% and +5.2%, and an A/A of the
  same code found append −21% and select +10.6% "every round": the totals
  of this harness move that much with no change. +87 B gzip (the library:
  11,906 → 11,993 B; the first version of (2) was +139).
- **Tests:** 4 (an empty region that gets content many times keeps one
  empty text, its content throwing inside an ErrorBoundary leaves no node
  outside it, which fails without the fix; many nodes between text
  regions cleared, the regions the same nodes and live; an element beside
  them kept).

#### 29.8 Dynamic switch and lazy mount against Solid · measured
- **Problem:** `control.ts` (CPU 4x) had fk behind Solid in two rows:
  dynamic switch 16.2 against 12.5 ms, lazy mount 16.6 against 12.9.
- **Found:** the sampling profiler cannot compare frameworks (its overhead
  grows with the number of calls: under it, fk was the faster one in both).
  Timed in the page (`experiments/control-split`): the dynamic switch is
  all synchronous, and fk and Solid were 13.1 and 12.3 ms warm; but
  `control.ts` forced a full GC through the DevTools protocol (its heap
  measurement) between the dynamic mount and the timed switch, and after
  one fk's switch took 14.5 ms and Solid's 11.8. Moving the GC right after
  the warm-up did the same to every timed operation. Lazy mount is a tie
  warm (fk 10.7–11.7, Solid 9.7–11.9 ms) and behind on its second run, the
  one `control.ts` times (fk 15.3–18.4, Solid 11.3–15.3): fk's code is not
  optimized yet and it does more DOM work (`insertBefore` 3.0 ms against
  0.9: each row's empty text, and every row inserted into the Suspense's
  fragment, then moved with it).
- **Done:** `control.ts` times the operations on a page no forced GC went
  through and measures the heap on a page of its own (after the timed
  operations, React's lazily freed memory made its figure negative).
  Results (CPU 4x): dynamic switch fk 13.7, Solid 13.6 ms (a tie); lazy
  mount fk 14.1, Solid 11.8.
- **Tried, dropped:** a lazy component that arrives first reveals the
  Suspense, then renders its instances into the page (each row inserted
  once, not twice): lazy mount −2.2%, 5 of 6 rounds, within the noise.
- **Left:** lazy mount on a cold page, 19% behind Solid: the cost is the
  JIT's and a node per row (a row needs a node to hold its place, Solid's
  list reconciles the whole array instead).

#### 29.9 The bundle against Solid's · measured
- **Problem:** the table benchmark's bundle is 7.9 kB gzip in fk, 7.1 kB in
  Solid (8,088 B by `experiments/bundle.ts`, 7,222 B at v0.17.0).
- **Measured** (`experiments/coverage.ts`: the app built unminified, every
  benchmark operation clicked, V8's function coverage): the fk functions
  that never run in it, by their marginal gzip cost in `bundle.ts`: the
  region fallback ~470 B (`updateRegion` 203, `updateChild` 94, `region`
  60, `updateInsert` 47, `toRegion` 40, `sinkToRegion` 14…), `lis` 151 B,
  the reactive core's dynamic dependencies, cycles and errors ~200 B
  (`unlink` 66, `probeDrop` 39, `loop` 34, `unlinkFrom` 27, `bind` 21,
  `failed` 13…), the rest of `$template` and props ~90 B: ~0.9 kB, about
  the distance to Solid.
- **Why it stays:** each is a path the app may take that the compiler cannot
  rule out: `{row.label.value}` is a text sink until the signal holds
  something else (then a region), any reorder but a swap needs `lis`, any
  effect can read a new signal or throw. Removing them is removing
  features; mangling the internal property names saves 59 B (22.1). `For`
  (780 B) is fast paths that each pay for an operation.

#### 29.10 Lazy mount on a cold page, again · measured
- **Measured** (`experiments/control-split/cold.ts --profile`, the second
  run of a page, as control.ts times it, CPU 4x): fk 18.2 ms, Solid 15.6;
  `insertBefore` 2.81 ms in fk against 0.83 in Solid, `createTextNode` 0.79
  against nothing. Each lazy row holds its place with an empty text node
  (a row and a region need a node: lists move and remove rows by their
  nodes), and that node goes into the page with the row's content: 2,000
  nodes moved in against Solid's 1,000.
- **Tried, dropped:** removing the empty text when the content arrives
  while the Suspense holds the rows apart (not in the page, so cheap to
  remove): lazy mount +6.0%, 6 of 6 rounds slower (A/B). Earlier: the
  Suspense revealed first (29.8), −2.2%, within the noise.
- **Left:** rows (and regions) of no node: a change to how lists and
  regions hold their place, for one operation's first run. Done for lazy
  rows in 29.11 (one node, no effect), without changing lists.

#### 29.11 Lazy rows of one node, no effect · ✅
- **Problem:** 29.10's gap (fk 17.5 ms, Solid 14.6, CPU 4×): a waiting lazy
  instance was a region (an effect, a Head, an empty text), and its content
  went in after the text, which stayed: 2,000 nodes for 1,000 rows, and
  1,000 effects that run once.
- **Done:** a waiting instance (not hydrating) is a Head holding an empty
  text, no effect; the load attempt keeps [Head, props, owner] per instance.
  When the component arrives, each one is rendered in its owner and takes
  the text's place: `replaceChild` for a compiled template (most
  components), else inserted before it and the text removed; a component
  that renders nothing keeps the text. A failed load or a component that
  throws goes to the ErrorBoundary through the same hook an effect's error
  takes (`fail`), so an app without one carries none of it. Whatever holds
  the instance (a row, a region) holds the Head and follows its nodes.
  Hydrating, as before (a region that keeps the server's nodes).
- **Measured** (A/B against 03d960b, `control.ts --only fk,solid`, CPU 4×,
  4 alternated rounds, every round): lazy mount 17.7 → 13.2 ms (Solid 14.6),
  lazy unmount 3.45 → 2.83 (Solid 3.5); the other rows the same. Variants:
  the instance as a fragment that knows its Head (no change to `insert`,
  0 B for apps without lazy) 16.0 ms, the fragment per instance costs ~1.3
  ms; inserted then removed instead of `replaceChild`, 14.7 ms. Every
  framework (`control.ts`): fk first in every timing row, lazy mount 13.9
  (Solid 14.9, Vue 55.7, React 335).
- **Cost:** +230 B gzip for an app with lazy (the control app 9,485 →
  9,715), +9 to +17 B for the others (the Head checked in `insert`, for
  values that are no node: table 8,144 → 8,153).
- **Tests:** 3 (lazy rows: one node each once arrived, moved and removed
  with their content; a component of many nodes or of none; a component
  that throws while it renders, to the ErrorBoundary).

#### 29.6 Looked at, nothing to gain
- select, swap and remove row are ~2× vanilla at CPU 4x but under 1 ms:
  60–88% of their profile is garbage collection left by the previous
  operation, the framework 3–14%.
- `clearRange` in clear and replace (80% and 42%) is `textContent = ""`,
  what vanilla runs.
- Dashboard: 75% of a tick is the `.data =` writes themselves; 1.5 ms per
  tick from vanilla.
- The totals of create and append rows (paint included) vary ±15% between
  runs (vanilla 421 ms, Svelte 344 ms): the A/Bs show them the same.
- lazy: the `Wait` left in the cleanups after loading does not show in the
  profile (framework 0.24 ms of 1.11 ms); the gap is 29.5.

### Priority 30: `fk/router` (after v0.20.1)

#### 30.1 Design · ✅
- **Its own entry point** (`fk/router`): an app that does not import it
  carries none of it. Routes are read once from the Router's `<Route>`
  children (as `Switch` reads its cases), flattened into branches (the
  chain of routes to a leaf and their joined pattern) and sorted by
  specificity per segment: static, `:param`, the path's end, `*splat`. A
  match is a memo whose `equals` compares the branch and the parameters,
  and each depth shows its route through a memo of the route itself: the
  same route stays mounted while its parameters change, a layout while its
  child changes.
- **Links:** one click listener, on `window` (it runs after every handler
  of the page, fk's delegated ones are on `document`: an `onClick` that
  calls `preventDefault()` wins, whatever the order they were added in).
- **Ready for the server:** the state (location, base, match) is per
  Router, through a context; in the browser the page has one, made on
  first use with its listeners; `<Router url>` makes its own and touches
  no `window`, and `<Navigate>` hands the redirect to `onRedirect`. Two
  routers rendering different URLs at once do not mix (tested).
- **Measured** (`bench/browser/router.ts`: a nav with two links, two pages
  of 50 items, a `/users` layout with an index and `/users/:id`; 100
  navigations per row, timed until the page is in the DOM; median of 10, ms):

  | CPU 4x | vanilla | **fk** | Solid | Vue | React |
  |---|---|---|---|---|---|
  | page change (`navigate`) | 178 | **257** | 1,091 | 1,092 | 1,246 |
  | parameter change | 99 | **120** | 268 | 382 | 430 |
  | link click | 193 | **260** | 1,131 | 1,119 | 1,279 |
  | bundle gzip (kB, app + framework + router) | 0.68 | **7.07** | 15.86 | 33.28 | 80.39 |

  Solid's, Vue's and React's routers apply a navigation later (a
  transition, a promise), and their pages are bigger to create. In fk's
  profile, `pushState` itself is 37% of a page change and 78% of a
  parameter change; the page change's distance from vanilla is creating
  the page (50 `<li>`), not the router.
- **Size** (`experiments/router-size`): +1,521 B gzip for Router, Route and
  `useParams` in a small app (with `runWithContext`, `useContext` and
  `resolve`, which many apps already have), `<A>` +394 B. `<A>` sets its
  other props itself (attributes, `on…` listeners): `$spread` would bring
  the whole JSX prop logic, +1.7 kB.

#### 30.2 Navigating without reading `window.location` · ✅
- **Problem:** in the profile, `navigate` and `read` were 12–22% of a
  navigation's own time: each `window.location` read crosses into the
  browser, and a navigation made two or three `URL`s.
- **Done:** the state keeps the current `URL`; a navigation resolves `to`
  against it, compares, pushes, and makes the new location from the `URL`
  it has (popstate and a Router's creation still read the browser's). A
  click hands its `URL` over instead of a string to parse again.
- **And for links:** an `<A>`'s `href` is a memo (the attribute is not
  written again on every navigation), its pattern is parsed once, and the
  pathname is split once per navigation for the Router and every link.
- **Measured** (fk against vanilla in the same run, CPU 1x): parameter
  change 1.26× → 1.20× vanilla, link click 1.54× → 1.45×, page change the
  same (its time is the page). +80 B gzip.

#### 30.3 Lazy routes: keep the page, preload on hover · ✅
- **Problem:** going to a lazy route that had not loaded emptied the page
  for the `Suspense` fallback (a flash on every first visit), and the load
  only started on the click.
- **Done:** the Router keeps two matches: the location's (`want`) and the
  one on screen. While a lazy component of the new branch has not loaded,
  the one on screen stays; when the load ends (either way) and the location
  is still there, a signal lets the route show. The first page shows at
  once. Which lazy components loaded is a `WeakSet` in the router (`lazy()`
  is unchanged: core apps pay nothing). Links: `pointerover` and `focusin`
  on `window` match the link's path against the routes and call
  `preload()`, only when the Router has a lazy route. `useNavigating()`
  is a memo made on use, not one per Router.
- **Measured** (CPU 4x, two runs interleaved with HEAD, fk with vanilla in
  the same run): page change 237.9 → 242.9 ms (vanilla 174.7 → 176.4),
  parameter change 110.8 → 111.0, link click 253.7 → 257.3 (vanilla
  185.9 → 190.3): the same. Size: +298 B gzip (router core 1,521 →
  1,819 B; a `busy` memo per Router was +14 B more and dropped).
  `useSearch`, `setSearch` and `useNavigating` are only in apps that import
  them.

### Priority 31: server rendering and hydration (after v0.22.0)

#### 31.1 Design · ✅
- **Server:** the fk plugin's `ssr` option compiles each template to a
  string builder (`_tmpl$N(v)` concatenating static HTML and helper calls,
  with the same slots the browser's template has) and loads
  `src/server/dom.ts` in place of `dom.ts`: the same exports, writing
  strings. The app's code runs as written. `renderToString` renders, waits
  for what the render started (resources, lazy), and renders again; the
  resources' values go after the markup in a `<script type="fk/data">`.
- **Markers:** `<!--[-->…<!---->` around a hole or a region (a template's
  own `<!>` ends it), `<!--$-->` for a node the client keeps empty (a
  list's end, Suspense's bounds). Text needs no separator: hydration splits
  text the HTML parser merged.
- **Hydration:** nodes are created in document order (templates and
  components materialize when inserted), so a cursor takes over the node in
  place wherever one would be created; compiled walks reach a hole's marker
  through `$m`, which skips the server's content. Regions take over their
  range, lists their rows, Suspense its bounds; a Portal is created; a lazy
  component not loaded keeps the server's nodes until it arrives. No node
  the server wrote is created again (tested: every element and text kept,
  in order).
- **Leanness:** the hydration code is an object only `hydrate()` makes; an
  app that does not hydrate carries the checks at the places that create
  nodes: +88 B gzip (table app 8,088 → 8,176 B; the first version, with
  the code inline, was +858 B). The table and control benchmarks are the
  same speed as v0.22.0 (A/B, CPU 4x, 6 rounds).
- **Measured** (`bench/browser/ssr.ts`: a header and 1,000 rows of a Row
  component, each framework's SSR compiler, Bun 1.4.4, median of 10;
  `bench/browser/hydrate.ts`: the same page hydrated, a new page per run,
  CPU 4x, median of 10):

  | | **fk** | Solid | Svelte | Vue | React |
  |---|---|---|---|---|---|
  | server render (ms) | **0.24** | 0.31 | 0.33 | 1.37 | 1.65 |
  | markup gzip (kB) | **7.6** | 11.0 | 7.6 | 7.8 | 7.7 |
  | hydration (ms) | **19.9** | 41.6 | 56.7 | 87.2 | 66.9 |
  | client bundle gzip (kB) | 8.5 | 7.0 | 20.1 | 24.9 | 65.7 |

  Every framework's page is checked to be the same text in the same
  elements, and each hydration to keep the server's rows.

#### 31.3 The head, the status, mismatches · ✅
- **The head:** plain `<title>`, `<meta>` and `<link>` anywhere (the
  compiler makes them `$Title`, `$Meta`, `$Link` components outside an
  `<svg>`; the JSX runtime too): rendered where written, so a hidden branch's
  do nothing and a disposed one's go. One per key, the latest rendered wins;
  the server collects them (per Suspense boundary: a waiting boundary's are
  dropped from the page's first part and sent with its content). In the
  browser each takes over the element with its key (`data-fk`, which the
  server writes). Size: `<title>` +111 B gzip, `<meta>`/`<link>` +386 B
  (first +822 B: `effect()` pulled in user effects, and the server's side
  was in the browser's bundle; then a lookup by attributes, +456 B).
- **The response:** `renderToResponse` writes the document (charset and
  viewport unless the page has its own), answers with `<Status>`'s code,
  streams by default, and renders whole for crawlers (user agent), as their
  head and content must be complete when read.
- **Mismatches:** in development, hydration reports what it expected and
  found (a text, an element of a template's tag, a region, a hole) and uses
  the browser's; a region removes the server's nodes the browser does not
  render. +24 B gzip for apps that do not hydrate.
- **Measured, then fixed:** with the checks, hydration took 34.2 ms against
  19.9 (`hydrate.ts`, 1,000 rows, CPU 4x): reading back the text of each
  element whose only child is text cost ~11 ms, checking each template's
  tag ~4 ms (a WeakMap per instance). Both are in development only now (a
  production build trusts the server's markup, as v0.23.0 did and as Solid
  does; the checks are not even called): the same as v0.23.0 in four
  alternating runs (21.1–24.7 ms against 22.4–24.7). Table and control the
  same as v0.24.0 (A/B, CPU 4x, 6 rounds).

#### 31.4 A lazy component that arrives after hydrating · ✅
- **Problem:** its region kept the server's nodes while the module loaded,
  then replaced them with new ones (the DOM's state lost, the work done
  twice).
- **Done:** the region remembers its markers; on its next run (the
  component arrived), it hydrates its range in place with the hydration
  `hydrate()` made. The hook is set by hydration only: other apps carry a
  null check in a region's update (+2 B gzip, table app 8,195 → 8,197).
  Tested: the server's `<figure>` is the node in the page after the module
  arrives.

#### 31.2 Streaming · ✅
- **Design:** `renderToStream` writes the page once what loads outside any
  Suspense has loaded; a Suspense still waiting writes its fallback between
  `<!--fk-b<id>-->` comments and is rendered again (in its owner, so its
  context holds) when its own loads end, sent as a `<template>` and a script
  that puts it in place (written once: a TreeWalker over the comments). A
  boundary keeps the waiting boundaries inside it, sent after it (or dropped
  with its content while it waits). When the stream ends, the page is what
  renderToString writes, and hydration is the same.
- **Resources by their place:** with boundaries ending in any order, a
  resource is known by its Suspense's id (".0.1": the same on the server and
  in the browser) and its order in it (`.0.1:0`), not by its order in the
  page. +89 B gzip for an app with a resource and a Suspense (6,225 →
  6,314 B); apps without them, nothing.
- **Checked** in Edge (`experiments/stream/check.ts`): the fallbacks, then
  each content in its place, then hydrated (a click updates it), no
  template, script or marker left; and in the tests, piece by piece.
- **Measured** (`ssr.ts`, the whole 1,000-row page through each streaming
  API, read to its end): fk 0.39 ms, Solid 1.95 (renderToStream), Vue 1.67
  (renderToWebStream), React 2.87 (renderToReadableStream); Svelte 5 has no
  streaming.

### Priority 32: file-based routing (after v0.26.0)

#### 32.1 Design · ✅ (chosen in the docs' Lab: route files with a load export)
- **Scan** (`routes-scan.ts`, by the CLI): files and folders are segments,
  `layout.tsx` is reserved (a look-alike, `Layout.tsx`, is reported), `_`
  and `.` files are helpers; a regex tells which files export `load`. The
  CLI writes `.fk/server.ts` (every module imported) and `.fk/client.ts`
  (each module a dynamic import) from it, anew on each dev restart.
- **Runtime** (`fk/routes`): the files become fk/router's `<Route>`s
  (folders nest, layouts wrap). Each route's data is a `resource`: on the
  server it waits and is sent with the page (hydration does not load it
  again); in the browser its fetcher asks the server for that route's data
  (`x-fk-data`). The router keeps the page being left until the next
  route's module and data are there (`preload(path)`, `ready(path)`).
- **load never in the browser:** the plugin compiles a route file, then
  Bun's transpiler drops the `load` export and the imports only it used
  (`exports.eliminate`, `trimUnusedImports`). Tested: a secret in a module
  only `load` imports is in no client file.
- **One request per route and visit,** measured in Edge
  (`experiments/routes/check.ts`): first version 4 requests per
  navigation: the router's memo asked again while waiting (now one request
  in flight per route and key), the page being left fetched for the next
  page's path (a page loads only for paths its pattern matches), a resource
  reloaded when its source ran again with the same value (fixed in
  resource), and a layout loaded on every navigation (its data depends on
  its folder's part of the path). Data lives while its route is on the page:
  coming back loads it again.
- **Measured:** the client of a routed app, 9,357 B gzip, against 9,400 B
  for the same pages with fk/router and resources by hand. A page request
  (route, two loads, render, head) 0.27 ms, a navigation's data 0.21 ms
  (HTTP on this machine, one at a time). `bench/dev` with fk on file routes
  and loads, as the others: start 108 ms (SvelteKit 1.34 s, SolidStart
  2.34, Next.js 2.38, Nuxt 3.31), save 141 ms (SvelteKit 63 ms, SolidStart
  98, Nuxt 110, Next.js 159), build 31 ms (1.28–4.41 s).

#### 32.2 API routes · ✅ (chosen in the docs' Lab: method exports, and a router when it grows)
- **Design:** a route file with no default export and `GET`, `POST`… is an
  endpoint; one that exports `fetch` is a router mounted (Hono's
  `app.fetch`), every request under its path handed to it unchanged, so an
  API can start as files and leave as a project of its own. `default` stays
  a page's component, hence `fetch` and not a default export.
- **What the others' users complain about**, and fk's answer: Next.js's
  cached `GET` (nothing is cached here), `route.ts`/`+server.ts` names (any
  name), Remix's one `action` for every method (one export per method),
  SvelteKit's all-or-nothing origin check (`export const origins` per
  file), h3's own event API (plain Request and Response).
- **Size, for apps without endpoints:** the first version cost +43 B gzip
  in the browser (module-level constants, `findPage` made generic, a filter
  in the route tree). The constants moved into `endpointResponse` (server
  only, tree-shaken), `findPage` stayed as it was, and the generated server
  leaves endpoints out of the app instead of the runtime: the routes app's
  client is the same size as before (38,561 B, 16,203 → 16,204 B gzip,
  file hashes).
- **Checked** with a Hono app mounted under `/api`: its middleware runs for
  its routes and not for a method file next to it; the same `app.ts` served
  alone by Bun answers the same.

#### 32.3 API routes measured against the meta-frameworks · ✅
- **Benchmark** (`bench/meta/api.ts`, in `all.sh`): the same endpoint in
  each framework's own way (`GET` a post as JSON, `POST` a JSON body read),
  production builds served by Bun, 64 requests in flight for 8 s; fk also
  with a Hono app mounted, and Bun.serve's routes alone as the floor.
- **First version: fk was third.** `GET` 14,846/s, behind SolidStart
  (24,822) and Nuxt (22,342); a Hono app mounted in fk was faster than fk's
  own method files (18,468).
- **What it cost** (fk's generated handler called in process, 100,000
  calls: 3.67 µs per `GET`, of which the route's own work is 0.85):
  - the production server looked every request up on disk
    (`Bun.file(path).exists()`) before the app, in case it was a static
    file: now the client's files and `public/` are listed once at start (they
    do not change), a request is a `Set` lookup;
  - `endpointResponse` copied and sorted the routes, and split every
    pattern, on each request: now ranked and split once per manifest, and
    nothing at all for an app with no endpoint;
  - the path came from `new URL`, its segments from split, filter and map:
    now sliced from the URL string, one loop (the `URL` is made only when a
    handler reads `url`);
  - the `Allow` header was built for every request: now only for 405 and
    `OPTIONS`;
  - `dataResponse` was awaited for every request: now only with its header.
- **Result:** 2.19 µs per `GET` (−40%), 3.17 per `POST` (was 4.55). Over
  HTTP: `GET` 44,818/s (SolidStart 27,414, Nuxt 23,769, SvelteKit 9,769,
  Next.js 2,016; Bun alone 58,418), `POST` 33,284/s (Nuxt 22,768, SolidStart
  22,515), p99 3.1 and 4.0 ms; fk with Hono mounted 32,980 and 22,521.
  Pages: the same (home 10,151/s, as before: rendering is most of a page's
  time). The browser's bundle: the same (16,203 → 16,200 B gzip).

#### 32.4 Typed routes · ✅
- **Design** (the Lab's "typed routes", six ways compared): a generated map
  from each file's key to its kind and module, looked up per call, against
  nested RPC types (Hono's client) and a URL matched against every route's
  pattern (Nuxt's `$fetch`).
- **Measured in the editor** (`bench/types/run.ts`: `tsc` over N endpoints
  and N typed calls), check time at 100 / 500 / 2,000 routes: the map 0.02 /
  0.21 / 2.5 s; nested RPC types 0.03 / 0.51 / 7.3 s; URL patterns 0.04 /
  0.83 / 18 s (32 million type instantiations: every call tried against
  every route). Kept: the map.
- **The parameters come from the key** (`[slug]` in the key's string, a
  template literal type), so the generated file is one line per route.
- **A path, not only a key:** `<A href="/posts/signals">` is checked against
  the pages' patterns (`/posts/${string}`); a string with brackets must be
  a key, so a renamed one is never taken for a path.
- **Size** (gzip): the core the same (the table app 8,891 B); `fk/router`
  +79 B (6,767 → 6,846: the key filled with its parameters, in `<A>` and
  `navigate`; a shorter `fill` saved 4, one `href` prop instead of `href` and `to` 7); file routing +198 B with the
  redirect a navigation follows and a failed load kept like data;
  `fk/api` 391 B, for apps that import it.
- **After v0.31.0:** a link's data asked for when it is pressed, not when
  the pointer is over it (data fetched on hover was kept until the route
  showed: a later click showed it stale). First in the router, +146 B gzip
  for every app with it; moved to fk/routes (its listeners installed by
  `FileRouter`, the router only exports the link's route), the router is
  +37 B (6,846 → 6,883: `[param]` parsing and loading code without data).
- **After v0.32.0:** the navigation to a post, click to shown (the blog of
  `bench/meta`, CPU 4×), 11.1 → 10.2 ms (A/B, 4 alternated runs of 15 each;
  SolidStart 10.9). Measured: the requests left ~2.5 ms after the click,
  behind `pushState` (~1 ms) and the location's update, which imported the
  route's module a second time. Now the click starts the route's loading
  before `pushState`, the data request goes before the module's import (the
  server's answer comes last), and the import is made once. +13 B gzip for
  the router (7,679 → 7,692 with `<A>`), +31 B for file routing.
- **One matcher:** fk/routes had its own copy of the router's (parse, match,
  rank, written again with a string rank), for the server's pages, data and
  endpoints and a layout's folder. It now uses fk/router's (`parse`,
  `segments`, `matchPattern`, `specific`), each route's pattern parsed once
  and the manifest ranked once (`findPage` sorted the pages on every data
  request). File routing −91 B gzip (client.js 4,429 → 4,336); the router
  +3 B for the exports; endpoints the same (GET 38.9k vs 39.7k/s, A/B, noise).
- **Other copies:** `unwrap`, `prop` and `plainChildren` were written twice
  (dom.ts, server/dom.ts), `VOID` twice (the compiler, server/dom.ts),
  `PROPERTIES` twice (dom.ts, the compiler: a prop missing from one list
  would be set as an attribute by one and a property by the other), and the
  server's attribute escape twice. Now `src/flow.ts` and `src/elements.ts`,
  one escape. The bundles the same (table app raw bytes identical, gzip
  8,303 → 8,295 from the order; router 7,695 → 7,698).
- **After v0.32.1, caching of the build's files:** `dist/server.js` sent
  them with no `Cache-Control` and no validator, so a second visit
  downloaded every script again. Now every built file is named by its
  content (the entry was `client.js`) and immutable; `public/` is
  revalidated (weak `ETag` from size and time, 304). The blog's home, second
  visit (Edge, CPU 4×, median of 7): 37,393 → 1,478 B over the network,
  load 41.7 → 33.9 ms. Nothing in the browser's bundle; pages and data
  stay uncached (no implicit cache).
- **After v0.32.2, compression:** the build's files went uncompressed.
  Now brotli and gzip copies are written at build time and chosen by
  `Accept-Encoding`. First visit of the blog's home (no cache, CPU 4×):
  37,637 → 16,543 B; load 38.9 → 32.7 ms locally, 683.5 → 583.1 ms on a
  slow mobile network (1.6 Mbps down, 150 ms). Build time: brotli 11 on
  every file +310 ms (source maps 257 of it: they are the devtools' alone,
  now at level 5, +55 ms), in parallel in the thread pool +32 ms
  (≈20 → 53 ms). The page's HTML is still sent as it is: compressing it
  would cost CPU on every request (a streamed page, chunk by chunk).
- **useLayoutData:** a layout puts its folder and its data's reader in a
  context around what it wraps (rendered where the layout puts it, so its
  ErrorBoundary still catches the page); the hook builds the key and the
  signal, so apps without it carry only the scope: file routing +64 B gzip
  (the blog's client.js 4,354 → 4,418; +80 B with the key and the signal
  made by each layout). Hydration unchanged (checked in the browser: no
  mismatch, navigations as before).
- **parent() in a load:** a request's loads kept by route on the Request
  (WeakMap), so a layout's load runs once for the layout and every parent()
  below it. First in routes.ts as is: +334 B gzip in the browser for code
  only the server runs; now `serverLoad` is an export the generated server
  passes to FileRouter (`load`), the browser never imports it: +33 B (the
  blog's client.js 4,415 → 4,448: the loader passed down the routes).
- **The build's time, with compression** (the blog, the whole command,
  median of 7): v0.32.2 35 ms; brotli 11 on every file, then the server
  77 ms. Measured: the biggest file's brotli 11 alone took 20 ms, at 10
  7.8 ms for 1.8% more (8,104 → 8,254 B), at 9 0.8 ms for 7% more; source
  maps were most of the threads' work. Now brotli 10, no source maps (the
  devtools' alone), compressed while the server builds, and the size report
  takes the gzip sizes made for it (it gzipped each file again): 51 ms
  (+16). Not done: the client and the server built side by side (the
  server reading the entry's name at start): the compression waits for the
  client anyway, ~5 ms at most.
- **After v0.39.0, a link's data on hover:** measured with the mouse (the
  styled blog of `bench/meta/css.ts`, CPU 4×, slow 4G: over the link 300 ms,
  pressed 100 ms, released), from the click to the post's title styled: fk
  77 ms, SolidStart 14, Nuxt 50, SvelteKit 223, Next.js 368. Pressed alone,
  the data left ~100 ms before the click, a round trip is 150 ms. Now the
  mouse staying over a link 65 ms asks for it (one passing over, nothing; a
  touch presses at once; the focus, the code alone): 16 ms (SolidStart 6,
  Nuxt 41); over it 100 ms only, 76 → 38. The v0.31.0 problem (data kept
  from a hover, shown stale minutes later) avoided by its age: an answer is
  taken only within 3 s of being asked for, else asked again; dropped when
  the pointer is released. Tried first: the link the mouse is over tracked,
  its answer dropped on leaving it, +180 B gzip; by age, +89 B (fk/routes
  14,970 → 15,059). The click from code (no pointer) is the same, 188 ms
  (Nuxt 28: its post page reads its data in the browser).
- **After v0.39.0, error pages:** the browser's part of fk/routes
  (FileRouter, preloadRoutes, hydrate) 9,580 → 10,649 B gzip with an
  error page, ~340 of it `ErrorBoundary`. First everything in fk/routes:
  +1,060 B for every app, with or without `error.tsx`. Now the generated
  client passes the boundary (`errorPages`) and the failure sent with the
  page (`sentFailure`) only when the app has an error page: without one
  +436 B (the 404 and reload routes, a failure's body, and two fixes: a
  route waits for its code when its data fails, a layout's children made
  again after a reset); the failures noted on the server by the route
  that threw, not by a wrapper the browser carried too. The server: every
  page through `pageResponse` (its page found once per request, shared
  with `routeHead`; the URL parsed only for a middleware or an error):
  the blog's home 115 → 118 µs of CPU per request (medians of 9,
  alternated; within the noise). An error page renders twice (the page,
  then its error page; the loads that ran are not run again): only the
  failed requests pay it.
- **After v0.40.0, the bundle's size** (every fk bench's client bundle,
  gzip; Solid's in parentheses): table 8,291 → 8,140 (7,279), hydrate
  9,110 → 8,810 (7,153), async 8,115 → 7,981 (7,483), control 9,696 →
  9,503, router 8,018 → 7,793, dashboard 6,588 → 6,445; the seven 58,887 →
  57,603 (−2.2%). A template is a `var` on the module's first line (line
  numbers stay) instead of a lazy function per template (~45 B raw each,
  as Solid); its HTML is short: values unquoted when the parser reads them
  whole, `disabled` for `disabled=""`, the closing tags at its end dropped
  (not in SVG); the check for a template the parser restructured and the
  hydration mismatch messages (their arguments were built in production)
  only in development. Measured and left: internal property names
  shortened, −60 B (0.7%) for unreadable code. What keeps the table app
  ~0.9 kB above Solid, kept on purpose: live values ~340 B, text sinks
  ~180, the LIS ~160, `For`'s fallback ~100, `direct()` ~100, `clearAll`
  ~80.
- **v0.41.0, one way per thing (GUIDELINES.md):** what was removed or
  folded, measured so that no app pays for it (gzip, after the entry
  above): router 7,793 → 7,568 (`<A>` gone: a link is `<a href>`, marked
  `aria-current` by the router through a `$link(el)` hook the compiler
  writes, one pass per navigation, a `MutationObserver` for an `href` that
  changes), async 7,981 → 7,919 and control 9,503 → 9,485 (`Show` gone:
  ternaries are compiled to `$if`), table 8,140 → 8,144, hydrate 8,810 →
  8,807. An app with links and no router: 0 B (`fk build` compiles the
  hook only when the app has `routes/` or imports `fk/router`/`fk/routes`;
  always in `fk dev`); first a runtime check, +22 B. `class` as an object
  first in the runtime, +47 B for every app; now `$classes` only where an
  object literal is written. `Index` folded into `<For by="index">`: first
  a check in `For`, ~15 B; now the compiler writes `_$Index` and the JSX
  runtime swaps it (`byIndex`), so `For` is byte-identical; the same speed
  (lists, CPU 4×, 5 alternated rounds: within this machine's noise, which
  is bimodal on mount and ±15% on reversed, so never one run). The full
  run for v0.41.0 (`bench/results/v0.41.0`): fk's own numbers as in
  v0.40.0. The table at 4× CPU was run again: in the full run the machine
  turned faster after fk's turn (create 1,000: vanilla JS 15.8 ms, Solid
  17.2, fk 21.7), run again all three alike (21.7, 21.5, 22.0); the second
  run is the one kept. `lazy` mount, alternated A/B with v0.40.0 (3 rounds,
  fk and Solid): 17.1 vs 17.2 ms, Solid 14.4: the same gap as before,
  v0.40.0's 16.5 was a lucky run. `Dynamic` mount 13.9 → 14.7 ms in all
  three rounds (Solid 18.4 → 18.5), 14.4 at 6e94803 (the templates on the
  module's first line): still first, the cause not found yet. The blog's home
  9,308 → 8,448 req/s in the full run; alternated A/B with v0.40.0, fk
  only: 8,515 / 9,287 vs 8,813 / 8,080, noise (the post page 9,529 →
  9,547; SSR alone +5% for every framework, Solid and React too).
- **After v0.41.0, the links' pass:** the navigation to a post (the blog of
  `bench/meta`, CPU 4×) A/B against v0.40.0, 3 rounds of 15: 11.5 → 11.8
  ms, script time while loading 0.78 → 0.82 ms (3 of 3): every link parsed
  its href with `new URL` when made and on each navigation, and was given
  its own `observe`. Now a page's link is compared by what the anchor
  resolved already (`origin`, `pathname`: no URL made; a `<Router url>`'s
  and an SVG `<a>` parse as before), and only a link whose href may change
  is watched (the compiler writes `$link(el, 1)` for an expression or a
  spread; a string is set once). A/B against v0.41.0, 6 rounds of 15:
  navigation 11.3 → 10.7 ms, script time 0.76 → 0.73 ms, 4 of 6 rounds
  each (bimodal: 9.3–9.8 in three rounds, 11–12.7 in the others). +29 B
  gzip for router apps (7,431 → 7,460), apps without the router the same.
- **Every benchmark at 40bb8a6** (the links' pass and `lazy` of 29.11;
  `bench/results/40bb8a6/`, no errors): fk first in 76 of 90, v0.41.0 74.
  First now: the navigation to a post (11.4 ms, SolidStart 11.5), mounting
  a `lazy` component (13.7 ms, Solid 15.0), clearing 1,000 rows with the
  CPU 4× (24.3, Solid 25.2), selection in 10k rows and kairo mux (Preact).
  No longer first, each within 3% and unmeasured since by an A/B: appending
  1,000 rows (Solid 23.6 ms, fk 24.1), selecting a row (Vue 3.95, fk 4.05),
  server function calls per second (Nuxt 21,034, fk 20,670; nothing in that
  path changed).
- **The losses of that run, investigated (1c8c4a9):**
  - *Selection in 10k rows (core, Preact first):* the writes, not the
    creation (fk 40 ms for 100 writes, Preact 25; creation 4.0 vs 5.0). A
    user effect marked by a write went to `queue`, then to `late` when the
    flush reached it: one push and one branch more per effect. Now `stale`
    puts it in `late` at once (the `late` loop counts toward LOOP too). A/B
    in one process, 50 runs: selection −9.4%, deep the same. Core: 46.2 vs
    Preact 56.1, then 40.9 vs 43.4 (`bench/results/1c8c4a9/core.json`).
  - *Memory per `Dynamic` slot (React 86 B, fk 600):* the heap was measured
    empty after the warm-up, which had mounted and unmounted every slot;
    React keeps what it unmounted, so its baseline was high and its slot
    small: 86 to 312 B from run to run, 591 B mounted on a fresh page.
    control.ts now measures the page empty before the warm-up: React 623 B,
    fk 525, Solid 1,291. And fk's `Dynamic` made a memo over `component`
    even when it is a signal given as is, which compares its values
    already: read directly, 600 → 407 B per slot, mount 13.3 → 11.6 ms,
    switch 16.3 → 15.2 (A/B against b5b640d, 3 rounds of 8, 3 of 3).
  - *Select row at 4× (Vue 3.95 ms, fk 4.05):* an outlier of that run. The
    profile shows ~1 ms of work per click at 4×, almost all of it native;
    measured again: fk 1.3 then 1.2 ms (vanilla 0.8–1.0, Solid 1.8, Vue
    4.15).
  - *Left:* creating 10,000 rows, appending and clearing 1,000 at 4× trade
    places with Solid from run to run (append: v0.41.0 fk 22.5 vs 23.4,
    now 24.9 vs 23.1; at 1× fk first or tied); the deep chain and the wide
    diamond against alien-signals change sides too (deep: 29.0 vs 33.9 in
    one run, 35.2 vs 31.0 in the next). The rest are choices (the CSS sent
    once, the 65 ms hover, `load` asked of the server, the bundle).
  - Every benchmark: 76 of 90 again (`bench/results/1c8c4a9/`: the tables,
    control and core measured at 1c8c4a9, the rest copied from 40bb8a6).
- **Every benchmark for v0.41.2** (de4fde0, `bench/results/v0.41.2/`, no
  errors): fk first in 76 of 90. First now: server function calls per
  second (24,483, Nuxt 22,752) and selecting a row at 4× (1.4 ms, vanilla
  0.95, Vue 3.9). No longer first, each within 8% and in the places that
  change sides from run to run: creating 1,000 rows at 4× (Solid 21.3 ms, fk
  22.1), the navigation to a post (SolidStart 10.5, fk 11.4 as in 40bb8a6),
  a chain of 10 memos (alien-signals 68.4, fk 69.8). `Dynamic`: 526 B per
  slot (React 623, Solid 1,291).
- **Every benchmark for v0.42.0** (9bbc153, `bench/results/v0.42.0/`, no
  errors): fk first in 74 of 90. The release changed no hot path (the
  reactive core differs by one error message), so the two places lost are
  noise. First again: creating 1,000 rows at 4× and a chain of 10 memos
  (alien-signals 69.9, fk 66.8). No longer first, each within 5%: creating
  10,000 rows at 4× (Solid 224 ms, fk 225) and the kairo avoidable, deep,
  diamond and broad cases against alien-signals (by 0.01 to 0.3 ms; fk first
  in each in v0.41.2). The mouse click to a styled post 15 → 8.1 ms
  (SolidStart 5.7). The server function's JavaScript 435 → 441 B.
- **After v0.42.0, each page's CSS only** (the styled blog of
  `bench/meta/css.ts`, CPU 4×, slow 4G). The home got its own CSS in its
  head and, after the page, one file with every page's (4.9 kB gzip; Next.js
  1.8, which links each route's file). The click from code to a styled post
  (185 ms, Nuxt 27) was never CSS: no file fetched, the time is the post's
  `load`, one round trip; Nuxt's post page runs `getPost` in the browser,
  its data module in the client's bundle. Now each route file's CSS is its
  own file; the page's head has a map of them (id → file, ~150 B for the
  blog's four) and the ids written in it. The router links a file for no
  media (`media="not all"`: fetched and parsed, the page on screen keeps
  its look) when a link to its page is pointed at or followed, counts the
  route ready once it has loaded (`link.sheet`), and removes the media as
  the route renders, in the same task. Home CSS 4.9 → 1.8 kB (1,795 B,
  Next.js 1,829), HTML +79 B gzip (the map), no title unstyled (0 of 10).
  Measured on the way: applied only once loaded, the mouse click 18 ms
  (the route not ready: the router's async path); counted ready on load and
  applied as it renders, 12–18, A/B with v0.42.0 (2 rounds of 10) 13 and
  15: the same. The click from code 181/184 → 192/192 (a second request
  beside the data's; a stylesheet for no media is fetched last); with
  `fetchPriority = "high"`, 189/193. The router's code for it +260 B gzip
  (13.10 → 13.76 kB raw), passed by the generated client only to apps with
  a `.css` file (`routeStyles`, as `errorPages`); without, +40 B (the
  optional calls). The first load of the blog's home −2.8 kB in all.
- **The blog made fair (b2439d1):** Nuxt's pages read their data with
  `useAsyncData(() => getPost(…))` and SolidStart's with `createAsync(() =>
  getPost(…))`: on a navigation, the data module ran in the browser (it was
  in their client bundles), no request, which no page backed by a database
  can do. Now each asks its server, in the way its docs give: Nuxt
  `useFetch` on its endpoints (`/api/posts` added), SolidStart a `query`
  with `"use server"` and the route's `preload`; SvelteKit
  (`+page.server.ts`), Next.js (a server component) and fk (`load`) did
  already. The posts are in no client bundle now. Measured again, fk, Nuxt
  and SolidStart (`bench/results/b2439d1/`, the rest v0.42.0's): the styled
  click from code fk 195 ms, Nuxt 27 → 203, SolidStart 241; with the mouse
  fk 17, SolidStart 7.3 (its router asks as the pointer arrives), Nuxt 212;
  the unstyled navigation to a post fk 12, SolidStart 10.3 → 18, Nuxt 19;
  Nuxt's home 1,828 → 1,521 req/s (useFetch on the server). fk first in 77
  of 90.
- **Every benchmark for v0.43.0** (f306889, `bench/results/v0.43.0/`, no
  errors): fk first in 79 of 90. Two results of the full run were outliers
  in code the release did not touch, measured again: the server function's
  calls per second fk 19,797 (Nuxt 22,246), then 25,124 and 22,247 (Nuxt
  21,828 and 21,629), the median run kept; the table at 4× updating every
  10th row fk 4.25 ms (v0.42.0 1.95), then 1.65 alone with Solid and
  Svelte, the whole 4× table run again and kept (fk 1.8). First again:
  clearing 1,000 rows at 4× and the kairo deep and avoidable cases against
  alien-signals. No longer first, within 5%: creating 1,000 rows at 4×
  (Solid 21.4 ms, fk 22.4). SolidStart's home JavaScript 19.7 → 34.8 kB
  (its server functions' runtime, since its pages ask their server).
- **The dashboard's GC replaced (after v0.43.0):** its "garbage collection"
  row (fk 161 ms, Svelte 137) was the only one fk lost in the dashboard, in
  every run since v0.39.0 (Svelte 21–23 collections, plain JS and fk 31–32,
  Solid 26–27). Measured why: the pauses are `MajorGC`, the browser's
  collection of V8's and the DOM's heaps together; the young generation,
  which collects JS garbage, ran once at most (Svelte allocates 50 MB in the
  300 ticks, fk 0.47 MB, as plain JS). Without the DOM text writes, plain JS
  collects 6 times; with them 31, written once per cell, through
  `nodeValue` or cached as Svelte does: the same 31. With memory kept per
  cell that the ticks never touch, the same writes: +128 B 28 collections,
  +512 B 21, +1 kB 16 (140 → 95 ms). A collection comes when the heap grows
  by a share of what the last one left, so the more an app keeps (Svelte
  1,003 B per cell, fk 123) the fewer it pays: the row ranked retained
  memory, which "memory per cell" already measures, the other way round.
  Replaced with the JS the ticks allocate (V8's sampling heap profiler,
  collected objects included, minus the loop without ticks; once per
  framework, every 2 kB, at full CPU: +1 min to the suite): plain JS 0.46
  MB, fk 0.45, Svelte 29, Solid 43, React 363, Vue 669. The dashboard run
  again (`bench/results/v0.43.0/dashboard.json`): fk first in 80 of 90.
  Seen on the way: a signal shown as text writes its node on each write,
  inside `batch()` too (299,697 text writes, Solid and Svelte 285,263: a
  cell changed twice in a tick written twice); not what changes the
  collections, left for its own A/B.
- **Environment variables and page transitions (after v0.43.0):** the
  first 0 B in every bundle (the plugin checks the browser's modules at the
  build: `process.env.PUBLIC_NAME` written in by Bun's `env: "PUBLIC_*"`, one
  not set as `undefined`, any other read a build error). Found on the way: a
  route file with a `load` had `NODE_ENV` written in by Bun.Transpiler from
  the shell (`"development"` when unset), its dev-only code shipped; fixed.
  The second, the router's page change in `document.startViewTransition`
  for an app whose CSS has `@view-transition { navigation: auto; }`: first
  written in the router, +88 B gzip for every router app (test/routes-app
  19,300 → 19,388 B); the transition's logic moved into the function the
  generated client sets, the router keeping a call and the scroll's
  hand-off: +44 B (19,344); an app with the rule +112 B (13,518 → 13,630).
  The router's speed the same (`bench/browser/router.ts`, CPU 4×, A/B in
  two alternating rounds: 100 page changes 264/258 ms before, 259/261
  after).
  Then, for two layouts (the docs' sidebar faded across the architecture
  page): the transition's type `layout` when the layout around the page
  changes, the platform's `:active-view-transition-type()`. Measured on
  test/routes-app and a copy with the rule, each build in an empty folder
  (gzip of every browser JS file): first written in the transition's
  function, +87 B for every app with the rule; moved into `layoutTypes`,
  which the generated client passes only when the CSS reads the type: +12 B
  with the rule (the parameter), +67 B with the type. Tried and dropped:
  the scroll's hand-off moved out of the router into the transition's
  function, −2 B without the rule but +40 B with it. Kept: `swap` and
  `swapping` start undefined, not `null`/`false`: router apps without the
  rule +44 → +35 B (18,650 → 18,685).

- **WebSockets (after v0.43.0):** a route file's `socket`, a router's
  `websocket`, `publish()`. One handler for the server (Bun.serve takes
  one), each event sent to its file by a WeakMap on `ws.data`. Measured: an
  echo with 100 connections × 500 messages, the built server against
  `Bun.serve` alone, three alternating rounds: 153,263 / 153,230 / 148,373
  msg/s alone, 151,990 / 152,438 / 150,913 through fk (the same). The
  browser's bundles the same size chunk for chunk (test/routes-app: the
  gzip total moves ±9 B with the files' hashed names, not their code). A
  router's `fetch` gets a Proxy of the server only on a handshake (its
  `upgrade` notes the file), the server itself otherwise.
  Then a benchmark of its own, `bench/meta/ws.ts` (in `bench/all.sh`, the
  docs' Benchmarks page): the same socket in fk, fk + Hono, Nuxt (Nitro,
  experimental, bun preset: built so only for it, then as before) and
  Bun.serve alone, 4 load processes (the single client of the first
  measure was the bound: 150,000 msg/s; spread, 580,000). fk = Bun alone on
  the echo (583,400 vs 579,669 msg/s, p99 5.14 vs 5.12 ms) and per
  connection (8.1 vs 8.8 KB); its handshake +15 ms for 1,000 (77 vs 62 ms:
  the route and its middleware found per handshake), idle memory +9 MB (the
  app's modules). Against Nuxt: first in all six rows (echo 3.5×), the
  publish's p99 the closest (54 vs 57 ms, within the run-to-run noise).
  fk first in 86 of 96.

- **Element animations (after v0.43.0):** `enter`/`leave` and fk/animate.
  For apps without them: the removal hook first checked in three places
  (`clearRange`, `removeRow`, an only child's `textContent = ""`): +37 B
  gzip on test/routes-app. `removeRow` and the only child now remove through
  `clearRange` (a lone row: its loop; an element emptied whole: `clearAll`,
  the same one call), so one check: +11 B, raw −2 B (the row's own loop
  gone). The table's A/B against HEAD, 6 alternating rounds × 10 runs, CPU
  4×: every operation within the noise (remove row −1.3%, clear 1,000 rows
  −1.0%). For apps with them: `leave` first +195 B (a WeakMap, two waits:
  the CSS's animations, or what the function returned); then one wait for
  both (what it returned and `getAnimations({ subtree: true })`, which sees
  the CSS's and the Web Animations it started) and the function on the
  element (`$l`): +168 B. Presets first +216 B (defaults merged, a branch
  for one keyframe), then one factory, keyframes always both: +183 B.
  Then a benchmark of its own, `bench/browser/animate.ts` (1,000 rows,
  200 ms fade, against Svelte, Vue, Solid, React and by hand; the browser at
  60 fps, `--frames`). fk's exit start was 2,723 ms (by hand 96): each row's
  `getAnimations({ subtree: true })` went through the document's every
  animation (profiled: 379 of 390 ms); then 3,410 ms with the reads after
  every start; then one `document.getAnimations()` per change, only for
  `leave` alone (a returned Animation waited for directly): 173 ms; the rest
  `inert` (70 ms per 1,000, the style changed between starts or not), and
  `pointer-events: none` the same: `data-leaving` on every leaving element
  instead, set once all exits started: 102 ms, as by hand. Presets: one
  `matchMedia` query kept, not one per element (enter 266 → 235 ms). Bytes:
  `leave` +253 B (the per-change reads; a Map first, +264), apps without +9.
  fk first in 4 of its 7 rows (Vue the 3 starts), 90 of 103.
  A review of the feature after it: the presets held their end with `fill:
  "both"`, so every element that entered kept a finished animation for good
  (1,000 rows: 1,000 left in `document.getAnimations()`, which `leave` alone
  reads; now 0). The enter holds its start only (`backwards`, for a delay),
  the exit its end (`forwards`, until removed). That made the exit's start
  2.3× slower (109 → 254 ms): a kept animation left each element ready to
  animate; by hand the same (`both` 100 ms, `backwards` 242), so the floor's
  app does it too. Enters run in one microtask per change, not one per
  element: 226–237 → 213 ms (+47 B); keyframes made once per options: no
  difference measured, dropped. The table's numbers then: fk 219 / 244 ms
  (enter / exit start), by hand 220 / 252; Solid's app (its README's Web
  Animations, plus `fill: "both"` the README does not have) kept its
  enters' animations and exited at 145 ms: 88 of 103. The `fill` removed
  from Solid's app (the README's way, the same work as the others): its
  exit 262 ms, longest frame 258, fk's 250; 90 of 103.

- **Internationalization (after v0.43.0):** an app without routes/i18n.ts
  +14 B gzip (test/routes-app). With it: a page waited for its locale's
  messages after the entry ran (`await import()` before hydrating, nothing
  announcing the file): a network round trip more; the build now maps each
  `messages/<locale>` to its chunk (`FK_LOCALE_JS`) and the page's head
  announces its locale's only (`<link rel="preload" as="script">`). On the
  server, an endpoint answering "ok" (built apps, 4 processes × 16 in flight,
  6 alternating rounds, medians): without i18n 39k req/s, with it on the
  default locale 38k (within the noise), under `/pt` 34k (−13%: the request
  made again without the prefix). `localize` first parsed the URL and set
  the `locale` cookie on any GET without it (endpoints and API clients
  paying a jar and a copied response each time): now the path sliced from
  the string, the cookie for pages a browser asks for only (Accept:
  text/html). Its pieces, timed alone: slicing the path 0.03 µs, the headers
  read 0.04, the new Request 0.24. `format.number` 0.48 µs a call against a
  made-once `Intl.NumberFormat`'s 0.26 (its cache key), `plural` 0.28 against
  `PluralRules.select`'s 0.19. A wrong measure on the way, kept as a
  warning: test servers started with `&` and stopped by `pkill -f` on a path
  their command line does not have kept running, the next ones failed to
  bind, and requests went to older builds (−34%, then +64%, both false):
  servers a measuring script starts, it stops (bench/meta's own do).
  Its bytes, what a page in the default locale downloads (entry, page,
  its locale's messages; the other locale's file not counted), against the
  same page writing the same texts and `Intl` calls by hand: `messages()`
  +174 B gzip, `plural()` +147, `format` +172, all three +493. A first
  comparison against a page of static text gave +1,284 B: most of it was
  the code a live expression in JSX needs (`{t.hello("Ada")}` against
  `Hello, Ada`), which any real page has; a fair baseline uses the same
  expressions. On the way: the browser's build now defines
  `process.env.FK_BROWSER` ("1"), so `locale()`'s and `configureLocales`'
  server branches (the request's scope, the router's base, every locale's
  messages mapped) are left out of it: −99 B.
  Then messages per page: each message an export of its own, a route's
  (and its imports') re-exported by `.fk/messages/<locale>/<route>.ts` and
  imported with its code. An app of 500 messages whose home reads 2: the
  home's messages 291 B gzip, against the whole locale's 4,191 B (minified),
  14× less; a page navigated to fetches its own with its code (checked in
  Edge: the post page's `1-….js` with `[slug]-….js`, its text rendered with
  no reload).
  Against the others (`bench/i18n/size.ts`, in `bench/all.sh`, the docs'
  Benchmarks page): 2 locales × 500 messages, a page showing 3 in
  Portuguese, gzip of what it loads minus the same page written by hand:
  fk 466 B, Paraglide 3 4,284 B (its message functions hold every locale's
  text, and its runtime the locale's strategies; its unused messages are
  dropped, checked: only `m0` of the 500 in the bundle), use-intl 4
  (next-intl's core: its ICU runtime and the locale's 500 messages given to
  the client's provider, as its setup does) 15,432 B. A first run measured
  fk 0 B: the script did not wait for fk's server (`Bun.sleep` not awaited)
  and both pages came back empty; it now fails on a page with no script.
  Then: `dir="rtl"` written for a right-to-left language (Intl.Locale's text
  info), the locales typed from routes/i18n.ts (`locale()`, `alternate()`),
  and `fallback` for a variant's missing messages. fk first in 91 of 104.
- **A built server without the features it does not use** (after v0.44.0):
  a one-page app's `dist/server.js` had grown 54.4 → 60.8 kB (gzip 20.1 →
  22.6) with sessions (AES, SQLite) and WebSocket handshakes it never used:
  the generated server opened sessions on every request, and the
  handshakes were inside `endpointResponse`. Now `openSession` only with
  routes/session.ts (a store's reads are async), `session()` opening a
  cookie's session itself at its first call (synchronous); the handshakes
  an object the server passes only for an app with a socket or a router's
  `websocket`. 55.6 kB (gzip 20.5: +430 B over v0.43.0, the small hooks of
  locales and `dir`); the benchmark app (a socket, no sessions) 89.7 →
  85.6 kB. A test checks neither's code is in a server without them.
- **i18n on the server** (`bench/i18n/server.ts`: requests per second to a
  minimal page and endpoint, an app without locales against the same with
  them, 4 × 16 connections, median of 5 rounds alternated). Measured first:
  a page −21.8% on the default locale and −21.4% under `/pt` with the
  `locale` cookie a browser keeps (−27% / −36% on a first visit, which sets
  it), far over the −3% measured earlier on an endpoint only. Profiled in
  one process (15 → 20.7 µs a page): `localeHead` parsed a `URL` per page and
  ran three replaces per link; the `Cookie` header parsed and every value
  decoded to read `locale`, more than once a request; the path split whole
  for its first segment, twice. Now the path and query sliced from the URL's
  text and escaped only when they hold `&"<`, the `locale` cookie read alone
  (`;` with or without a space, not `xlocale`), the cookies parsed once per
  request (`cookies()` its own copy: its writes its own), the first segment
  by `indexOf`. A page −4.9% / −5.9% with the cookie, −10.7% / −18.0% on a
  first visit; an endpoint 0% on the default, −12.8% under `/pt` (the
  `Request` made again without the prefix, ~1 µs: the routes read the path
  from `request.url` in 13 places, left as it is). `format.number` /
  `format.date` with the same options object as the last call (a constant,
  a loop) skip building their key: 483 → 257 ns (Intl's own 246), none
  425 → 244; inline options and two alternating as before (481 / 505,
  1,400 / 1,416 ns).

#### 32.5 Sitemaps measured against Next.js and Nuxt · ✅
- **The benchmark** (`bench/sitemap/run.ts`, apps of their own so the
  module Nuxt needs leaves the other benchmarks' Nuxt as it was): the same
  site (`/`, `/about`, `/posts/[slug]` with each post's day) and its
  sitemap in each framework's documented way, built for production and
  served by Bun, 64 requests in flight for 8 s, the client asking for gzip.
  Made on each request (fk's endpoint as written, Next.js `force-dynamic`,
  Nuxt's cache off) and built once (fk `paths = prerender()`, Next.js as it
  is, Nuxt `zeroRuntime`: the module takes `/sitemap.xml` out of
  `nitro.prerender.routes`, so that does nothing). SvelteKit and SolidStart
  have none built in.
- **Found by it:** with 50,000 URLs made on each request, fk answered 24
  req/s against Next.js's 40. Its server gzipped only HTML: 5.3 MB of XML
  went out as it was to each crawler. `sitemap()` now marks its Response
  with its body (as `renderToResponse` does a page) and the server gzips it
  on the same path, no stream read: 24 → 30. Then the loop, profiled in one
  process (fk 23 ms against Next.js's 19 with a Date per post): each entry
  one template with its date inside (a date in a string of its own, then in
  the entry's, made ropes the Response flattened: 27% of the time in
  `Response`), and the test of a path that needs no encoding a character
  class (1.5 → 0.9 ms on 50,000: the lookahead went to the slow path).
  Tried and dropped: a date formatter keeping each day's part (45% faster
  alone, 5% in the loop: not its bytes), a body converted to bytes once
  (slower: a Response copies them), a Set dropping duplicates (1.5 ms;
  valid in the protocol).
- **Measured** (req/s, more is better): 1,000 URLs on each request fk 1,662,
  Next.js 916, Nuxt 88; built once fk 11,437, Next.js 1,461, Nuxt 5,537.
  50,000 URLs on each request fk 44, Next.js 40, Nuxt 8; built once fk 524,
  Next.js 96, Nuxt 403. fk first in all four; its p99 at 50,000 on each
  request 2.8 s against Next.js's 2.5. With 50,002 URLs fk stops (the
  protocol's limit), Next.js and Nuxt write the file.
- **Cost:** +987 B gzip for a server with a sitemap (+1,321 before the
  alternates' code went behind FK_LOCALES and the errors' full text behind
  FK_BUILD: in full in fk dev and in the builds, short in a server); a
  server without one +8 B raw (the compressor's check), the same gzip.

### Priority 33: the rows v0.51.0's benchmarks had fk behind (after v0.51.0)

Every row fk was not first in (`bench/results/v0.51.0/`: 10 behind, 11
tied), each measured again alone before anything changed.

#### 33.1 A link's data read as it arrives · ✅
- **Problem:** the mouse click to a post's title styled (`bench/meta/css.ts`,
  CPU 4×, slow 4G) was 13–18 ms in every release since v0.40.0, SolidStart's
  6–8. A trace of the click: the data asked for on hover had arrived ~160 ms
  before it, but the router took it only as a Response, so the page waited
  for its body, read at the click: one task more (the network's), then the
  render, ~10 ms after the click.
- **Now:** the press reads the data as it arrives (`clone().json()`, the
  Response kept for a redirect or a failure); a route's `ready()` takes data
  read ahead (fresh: under 3 s) into the cache, so the click renders the
  page in its own task. The hover's code-only load asks `ready(path,
  false)`: it never takes the data, so a link pointed at and not clicked
  leaves nothing for later (v0.31.0's stale page).
- **Measured:** click → title styled 14 → 5 ms (SolidStart 7), the
  navigation from code the same (191–201 ms, SolidStart 235–241). +85 B
  gzip in a `routes/` app (the blog's client 14,937 → 15,022 B; +102 first,
  with the body re-wrapped as a new Response).

#### 33.2 fk/sound ready on the reader's first press · ✅
- **Problem:** the first sound of a file 18.1 ms, Howler 10–11 (CPU 4×):
  Howler makes its context as the page loads and resumes it on the reader's
  first click, before the app asks for a sound; fk made it, and fetched the
  set's files, with the first sound.
- **Now:** the first `pointerdown` or `keydown` on a page with sounds,
  their setting on, makes the context, resumes it and makes each set's
  output (its files fetched): the button goes down before its click, so
  the click's sound starts at once. It rests after 30 s if nothing sounds.
- **Measured** (`bench/sound/run.ts`): a file's first sound 18.1 → 0.3 ms
  (Howler 10.0, use-sound 10.0), notes' 17.1 → 3.1 (Tone.js 41.4, Web Audio
  by hand 15.0). +56–59 B gzip in an app with fk/sound.

#### 33.3 One object per WebSocket on Bun · ✅
- **Problem:** memory per connection 8.8 → 11.1 KB in v0.51.0 (Nuxt 11.3,
  Bun alone 8.2): each connection kept its room, data and socket in an
  object, and its peer in another.
- **Now:** the peer is what Bun keeps (`ws.data`), made at the upgrade.
- **Measured** (`bench/meta/ws.ts`, three rounds alternated; its RSS reads
  vary by ~2 KB from run to run): 11.19 / 11.05 / 11.11 → 9.40 / 10.69 /
  9.30 KB. Not setting `binaryType` measured within that noise (9.29,
  11.23): kept.

#### 33.4 Measured and left · ❌
- **4× table, append and clear** (Solid 20.5 and 20.3 against fk 22.9 and
  23.2 in the suite): run alone twice, fk 23.2 / 23.5 and 24.2 / 22.4 ms,
  Solid 23.6 / 24.1 and 23.0 / 23.5. The suite's run was Solid's best.
- **Deep chain** (alien-signals 32.2–32.7 ms, fk 34.9–35.6): `run()` with
  try/catch on the error path instead of try/finally (no exception frame
  on the common path): the 14 scenarios +0.9% (3 rounds alternated), the
  deep chain the same. An iterative `updateIfNecessary` was dropped before
  (18.6).
- **50,000-URL sitemap, p99** (Next.js 1,930 ms, fk 2,167): run alone,
  fk 33–42 req/s against Next.js's 40, its p99 2.4–3.2 s against 2.1–2.4.
  The day-keeping date formatter again (32.5): 6 → 2.3 ms for 50,000 dates
  alone, but each date then a rope the Response flattens: one request
  25.5 → 37–41 ms. Dropped again; the work is one request's (~25 ms:
  the dates, the Response, gzip).
- **An exit's start** (Vue 65 ms, fk 214; the enter 137 against 178):
  1,000 `new Animation` cost 153 ms at CPU 4× of the 158 until the next
  frame; Vue only adds classes (4 ms) and its transitions start in the
  frames after (its longest frame 312 ms against fk's 215, 31 dropped
  against 12, its exit done at 675 ms against 264). CSS animations instead
  (`style.animation`): 274 ms until the frame. The promises fk waits on:
  within the noise. fk is as fast as by hand (226 ms).
- **A server function's JavaScript** (fk 681 B, Nuxt 26): Nuxt calls an API
  route with `$fetch`, already in its runtime. fk's call carries files,
  a redirect, `{ data, error }` and `progress()` (441 B before v0.47.0).
- **The bundle** (fk 8.31 kB, Solid 7.28): +141 B since v0.48.0, the
  security fixes of v0.50.0 (a `javascript:` URL from data, markup from a
  spread, `on…` in any case). The `javascript:` test as a replace and a
  short regex: 64 B smaller raw, 3 B larger gzip.

### Priority 4: lists (`For`)

#### 4.1 Map-free diff for small changes 🔥 · S · ✅ v0.2.0
- **Problem:** "swap 2 rows" trims the prefix/suffix and then builds a `Map` +
  `Int32Array` + LIS for the middle (998 items) because of 2 swaps.
- **Evidence:** 3.1 ms vs 0.9 ms for plain JavaScript (4x CPU).
- **Solution:** before the `Map`, test the classic udomdiff/ivi cases: crossed
  ends (a swap) and a single moved item. Only fall back to LIS if those do not
  resolve the diff.

#### 4.2 O(n) index updates 🔥 · S · ✅ v0.2.0
- When `children` uses `index`, every `reconcile` calls `index.set(i)` on all n
  rows. Only the changed `start..newEnd` range needs updating.

### Priority 5: reactive core

The core is already fast: ~35 ns per node and 1M writes in 380 ms on a chain of
10 memos (`bench/reactive.ts`, since replaced by `bench/core/`). In the browser profile it is only ~9% of creation.

- **5.1** `stale()` is recursive. An explicit stack avoids *stack overflows* on
  deep graphs (>10k levels) and is slightly faster. ❌ measured, dropped in v0.3.0 (see Progress). 🔥 · S
- **5.2** `runTop()` walks the owner chain for every effect in a flush. A flag
  set when an ancestor is dirty lets the common case skip that walk. ❌ measured, dropped in v0.3.0 (see Progress). 🔥 · S
- **5.3** Signals holding objects/arrays require a fresh copy on every change
  (`[...list, item]`). A `store()` primitive with per-property reactivity would
  avoid this for large lists. More a feature than an optimization. 🔥🔥 · L

### Priority 6: bundle

Already the smallest (4.8 kB gzip including the example). Still possible:
- `"sideEffects": false` in `package.json`, so tree-shaking drops `For`/`Show`/
  context when they are unused.
- Mangling internal properties (`observerSlots`, `sourceSlots`...) via short
  names or `#private`: −10 to −15%.

---

## 3. Roadmap

| version | items | effort | goal |
|---|---|---|---|
| ✅ v0.2.0 | 1.1, 1.2, 1.3, 3.3, 4.1, 4.2 | S | updates and lists on par with Solid |
| ✅ v0.3.0 | 3.1, 3.2, 3.4 (5.1, 5.2, 2.2 measured and dropped) | M | −35% memory per row |
| ✅ v0.4.0 | 2.1 template cloning (Bun build plugin) | L | creation close to Solid (1.25× vs 1.04× plain JS) |
| ✅ v0.5.0 | 7.1–7.4 compiled bindings | M | less runtime work per element |
| ✅ v0.6.0 | 8.2–8.4, startup benchmark, deep profiler | M | −16% memory per row |
| later | 5.3 `store()`, 6 bundle, SSR + hydration, dev warning for `{count()}` | M–L | features that also help performance |

---

## 4. Measuring again

```bash
cd bench/browser
bun run bench                        # every framework, 1x CPU
bun run.ts --throttle 4              # 4x slower CPU
bun run.ts --runs 5 --only fk,solid  # quick comparison
bun prof.ts                          # fk CPU profile per operation
```

The results behind this analysis (baseline) are in `bench/browser/results/baseline/`.

**Environment caveat:** headless Edge on Windows, driven from WSL. Painting is
slow in this mode and dominates the "total" column, so compare frameworks by
the **script** column.
