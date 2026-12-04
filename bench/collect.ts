// The results of bench/all.sh, gathered for the docs' Benchmarks page:
//   bun bench/collect.ts <name>   (bench/results/<name>/*.json → docs/benchmarks.json)
// Each section is a group of rows; each row a metric with a value per
// framework (null: not measured, or the framework has no equivalent).
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const name = Bun.argv[2];
if (!name) throw new Error("usage: bun bench/collect.ts <name>");
const R = join(import.meta.dir, "results", name);
const read = async (f: string) => (existsSync(join(R, f)) ? await Bun.file(join(R, f)).json() : null);

export interface Row {
  label: string;
  unit: string;
  /** false: higher is better */
  lower?: boolean;
  values: Record<string, number | null>;
}
export interface Section {
  id: string;
  group: string;
  title: string;
  /** how it is measured, and where */
  source: string;
  rows: Row[];
}

/** Three significant digits (and whole numbers from 1,000 on). */
const round = (v: number | null | undefined): number | null =>
  v == null || !Number.isFinite(v) ? null : Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(3));
const row = (label: string, unit: string, values: Record<string, number | null | undefined>, lower = true): Row => ({
  label,
  unit,
  ...(lower ? {} : { lower: false }),
  values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, round(v)])),
});
const each = <T,>(results: Record<string, T>, f: (r: T) => number | null | undefined) =>
  Object.fromEntries(Object.entries(results).map(([k, r]) => [k, f(r)]));
const geomean = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);

const sections: Section[] = [];

// ---------------------------------------------------------------- meta-frameworks
const meta = await read("meta.json");
if (meta) {
  const r = meta.results as Record<string, Record<string, number | null>>;
  const pick = (k: string) => each(r, (x) => x[k]);
  const src = `bench/meta/run.ts: the same blog (a layout, a home listing posts from its loader, a post by slug) built for production and served by Bun; data returned at once, by the server in every app (Nuxt useFetch on its endpoint, SolidStart a "use server" query, SvelteKit +page.server, Next.js a server component)`;
  sections.push({
    id: "meta-server",
    group: "Meta-frameworks",
    title: "Server, in production",
    source: `${src}. 64 requests in flight for 8 s; memory after them. Every page rendered on each request: Next.js with force-dynamic (its default renders the home once, at build time, then serves that file: 2,796/s; on Node instead of Bun it renders 471/s); its post page is rendered per request by default`,
    rows: [
      row("home: requests per second", "req/s", pick("homeRps"), false),
      row("home: latency p50", "ms", pick("homeP50")),
      row("home: latency p99", "ms", pick("homeP99")),
      row("post: requests per second", "req/s", pick("postRps"), false),
      row("post: latency p99", "ms", pick("postP99")),
      row("server memory", "MB", pick("memory")),
      row("server start", "ms", pick("start")),
    ],
  });
  sections.push({
    id: "meta-browser",
    group: "Meta-frameworks",
    title: "Page, in the browser",
    source: `${src}. Edge, CPU 4× slower, no cache, median of ${meta.runs} loads; JavaScript as the browser loads it for the home, each file gzipped`,
    rows: [
      row("JavaScript for the home (gzip)", "kB", each(r, (x) => (x.js == null ? null : x.js / 1024))),
      row("HTML of the home (gzip)", "kB", each(r, (x) => (x.html == null ? null : x.html / 1024))),
      row("script time while loading (with hydration)", "ms", pick("script")),
      row("first contentful paint", "ms", pick("fcp")),
      row("navigation to a post (click → shown)", "ms", pick("navigate")),
    ],
  });
}

// ---------------------------------------------------------------- API routes
const api = await read("api.json");
if (api) {
  const pick = (k: string) => each(api as Record<string, Record<string, number>>, (x) => x[k]);
  sections.push({
    id: "meta-api",
    group: "Meta-frameworks",
    title: "API routes, in production",
    source:
      "bench/meta/api.ts: the same endpoint in each framework's own way (GET a post as JSON, POST a JSON body read), built for production and served by Bun; data returned at once. 64 requests in flight for 8 s; memory after them. fk + Hono: the same API in a Hono app mounted in fk (`export const fetch`); Bun alone: Bun.serve's routes, the floor",
    rows: [
      row("GET: requests per second", "req/s", pick("getRps"), false),
      row("GET: latency p99", "ms", pick("getP99")),
      row("POST: requests per second", "req/s", pick("postRps"), false),
      row("POST: latency p99", "ms", pick("postP99")),
      row("server memory", "MB", pick("memory")),
    ],
  });
}

// ---------------------------------------------------------------- WebSockets
const ws = await read("ws.json");
if (ws) {
  const pick = (k: string) => each(ws as Record<string, Record<string, number>>, (x) => x[k]);
  sections.push({
    id: "meta-ws",
    group: "Meta-frameworks",
    title: "WebSockets, in production",
    source:
      "bench/meta/ws.ts: the same socket in each framework's own way (fk a route file's socket; Nuxt Nitro's defineWebSocketHandler, experimental, its bun preset; fk + Hono: hono/bun's upgradeWebSocket in the Hono app mounted in fk), built for production and served by Bun; Bun alone: Bun.serve's websocket, the floor. Next.js, SvelteKit and SolidStart 2 have none built in. Echo: 100 connections, 16 messages in flight each, 8 s. 1,000 connections opened at once; one of them publishes 100 messages to the others' topic, the time until the last has each. Memory: the server idle, and per connection with the 1,000 open",
    rows: [
      row("echo: messages per second", "msg/s", pick("echoRate"), false),
      row("echo: round trip p99", "ms", pick("echoP99")),
      row("1,000 connections opened", "ms", pick("connect")),
      row("publish to 1,000: p99", "ms", pick("fanP99")),
      row("server memory, idle", "MB", pick("memory")),
      row("memory per connection", "KB", pick("perConnection")),
    ],
  });
}

// ---------------------------------------------------------------- translations
const i18n = await read("i18n.json");
if (i18n) {
  sections.push({
    id: "meta-i18n",
    group: "Meta-frameworks",
    title: "Translations, in the browser",
    source: `bench/i18n/size.ts: 2 locales × ${i18n.messages} messages, a page showing 3 of them in Portuguese (a parameter, a plural, one of the ${i18n.messages}), each library in its documented way (fk: fk/i18n; Paraglide: compiled message functions, its runtime; next-intl: use-intl's provider and useTranslations, given the locale's messages as its setup does). gzip of the minified JavaScript the page loads (fk: the scripts its built page announces), minus the same page with its texts written by hand`,
    rows: [row("JavaScript for the translations (gzip)", "B", { fk: i18n.fk, paraglide: i18n.paraglide, "use-intl": i18n.useIntl })],
  });
}

// ---------------------------------------------------------------- server functions
const sitemapRun = await read("sitemap.json");
if (sitemapRun) {
  const r = sitemapRun.results as Record<string, Record<string, number>>;
  const [small, large] = sitemapRun.urls as number[];
  const at = (k: string) => ({ ...each(r, (x) => x[k]), sveltekit: null, solidstart: null });
  const rows: Row[] = [];
  for (const [n, label] of [[small, "1,000 URLs"], [large, "50,000 URLs"]] as const)
    for (const [c, how] of [["each", "made on each request"], ["once", "built once"]] as const) {
      rows.push(row(`${label}, ${how}: requests per second`, "req/s", at(`${n} ${c} rps`), false));
      rows.push(row(`${label}, ${how}: latency p99`, "ms", at(`${n} ${c} p99`)));
    }
  sections.push({ id: "meta-sitemap", group: "Meta-frameworks", title: "A sitemap, in production", source: "bench/sitemap/run.ts: the same site (/, /about, /posts/[slug] with each post's day) and its sitemap in each framework's documented way, built for production and served by Bun: fk sitemap() from pages() and the posts; Next.js app/sitemap.ts; Nuxt @nuxtjs/sitemap with a source for the posts. Each request: fk's endpoint as written, Next.js with dynamic = \"force-dynamic\", Nuxt with its cache off. Built once: fk paths = prerender(), Next.js as it is (static by default), Nuxt zeroRuntime. 1,000 and 50,000 URLs (the protocol's limit; fk refuses one more, Next.js and Nuxt write it), each answer checked first. 64 requests in flight for 8 s, the client asking for gzip. SvelteKit and SolidStart have none built in", rows });
}
const fn = await read("fn.json");
if (fn) {
  const pick = (k: string) => each(fn.results as Record<string, Record<string, number>>, (x) => x[k]);
  sections.push({
    id: "meta-fn",
    group: "Meta-frameworks",
    title: "Server functions, in production",
    source:
      "bench/meta/fn.ts: the browser calls a function that runs on the server, each framework in its own way (fk server(), Next.js a server action, SvelteKit a remote command, SolidStart \"use server\", Nuxt an API route and $fetch: it has none). The JavaScript of the page with the call less the same page without it; a click to the result shown (CPU 4×, median of 10); the request the browser sent replayed, 64 in flight for 8 s",
    rows: [
      row("calls per second", "req/s", pick("rps"), false),
      row("call latency p99", "ms", pick("p99")),
      row("click → result shown", "ms", pick("call")),
      row("JavaScript for the call (gzip)", "kB", each(fn.results as Record<string, Record<string, number>>, (x) => (x.js == null ? null : x.js / 1024))),
    ],
  });
}

// ---------------------------------------------------------------- CSS modules
const css = await read("css.json");
if (css) {
  const pick = (k: string) => each(css.results as Record<string, Record<string, number | null>>, (x) => x[k]);
  sections.push({
    id: "meta-css",
    group: "Meta-frameworks",
    title: "CSS modules, in production",
    source: `bench/meta/css.ts: the same blog styled the same way in each framework (a global stylesheet from the layout, a CSS module for the layout, the home, the post page and a page not opened, ~4 kB each), built for production and served by Bun. Edge, CPU 4× slower, a slow 4G network (150 ms, 1.6 Mbps), no cache, median of ${css.runs} loads; CSS as the home gets it (files and inline, each gzipped). The navigation: a click on a post's link until its title shows with its style; clicked from code (no pointer, as Enter on the link), and with the mouse (over the link 300 ms, pressed 100 ms, then released: from the click). Development: the home's module saved with another color, until the page shows it`,
    rows: [
      row("first contentful paint", "ms", pick("fcp")),
      row("home: CSS (gzip, files + inline)", "kB", each(css.results as Record<string, Record<string, number | null>>, (x) => (x.css == null ? null : x.css / 1024))),
      row("navigation: title shown styled", "ms", pick("navigate")),
      row("navigation with the mouse: click → title styled", "ms", pick("pointer")),
      row("dev: module saved → page updated", "ms", pick("save")),
    ],
  });
}

// ---------------------------------------------------------------- development
const dev = await read("dev.json");
const hmr = await read("hmr.json");
const metaBuild = meta ? each(meta.results as Record<string, any>, (x) => x.build) : null;
if (dev || hmr) {
  const d = (dev ?? {}) as Record<string, Record<string, number | null>>;
  const rows: Row[] = [];
  if (hmr) rows.push(row("save → page updated in the browser", "ms", each(hmr as Record<string, any>, (x) => x.save)));
  // a page in development against production (bench/dev/latency.ts): the first once the dev server listens, then each one
  const latency = await read("latency.json");
  if (latency) {
    const l = latency.results as Record<string, { prod: number; first: number; dev: number }>;
    rows.push(row("dev: first page once listening", "ms", each(l, (x) => x.first)));
    rows.push(row("dev: a page, each after", "ms", each(l, (x) => x.dev)));
    rows.push(row("dev: a page, × production's", "×", each(l, (x) => x.dev / x.prod)));
  }
  if (dev) {
    rows.push(row("dev server start, no cache", "ms", each(d, (x) => x.cold)));
    rows.push(row("dev server start, with its cache", "ms", each(d, (x) => x.warm)));
    rows.push(row("save → server answers with it", "ms", each(d, (x) => x.save)));
  }
  if (metaBuild ?? dev) rows.push(row("production build", "ms", metaBuild ?? each(d, (x) => x.build)));
  sections.push({
    id: "dev",
    group: "Meta-frameworks",
    title: "Development",
    source: "bench/dev: the same blog; a save changes the home's heading (median of 3 to 5); hot updates measured in the page, without a reload in any. A page in development (bench/dev/latency.ts): its home asked for once the dev server listens (what it compiles on demand), then 30 times, against the same page built and served (data at once in both)",
    rows,
  });
}

// ---------------------------------------------------------------- server rendering
const ssr = await read("ssr.json");
const hydrate = await read("hydrate.json");
if (ssr || hydrate) {
  const rows: Row[] = [];
  if (ssr) {
    rows.push(row("render to a string", "ms", each(ssr.results, (x: any) => x.ms)));
    rows.push(row("stream the whole page", "ms", each(ssr.results, (x: any) => x.stream)));
  }
  if (hydrate) rows.push(row("hydrate in the browser (CPU 4×)", "ms", hydrate.results));
  sections.push({
    id: "ssr",
    group: "Rendering",
    title: "Server rendering and hydration",
    source: `bench/browser/ssr.ts and hydrate.ts: a header and ${ssr?.rows ?? 1000} rows of a Row component, median of ${ssr?.runs ?? 10}`,
    rows,
  });
}

// ---------------------------------------------------------------- the table
for (const [file, cpu] of [["table-4x.json", "4×"], ["table-1x.json", "1×"]] as const) {
  const t = await read(file);
  if (!t) continue;
  const res = t.results as Record<string, { script: Record<string, number>; memory?: number }>;
  delete res["fk-store"];
  const ops = Object.keys(Object.values(res)[0]!.script);
  const ratio: Record<string, number[]> = {};
  for (const op of ops) {
    const best = Math.min(...Object.values(res).map((r) => r.script[op]!));
    for (const [fw, r] of Object.entries(res)) (ratio[fw] ??= []).push(r.script[op]! / best);
  }
  const rows = [row("geometric mean, × the fastest", "×", each(ratio, geomean))];
  if (cpu === "4×") {
    for (const op of ops) rows.push(row(op, "ms", each(res, (r) => r.script[op])));
    rows.push(row("memory with 1,000 rows", "MB", each(res, (r) => r.memory)));
  }
  sections.push({
    id: `table-${cpu === "4×" ? "4x" : "1x"}`,
    group: "In the browser",
    title: cpu === "4×" ? "Table operations (CPU 4×)" : "Table operations (CPU 1×)",
    source: `bench/browser/run.ts: the js-framework-benchmark app; script time from the click to the next frame, median of ${t.runs}`,
    rows,
  });
}

const fw4 = async (file: string, id: string, title: string, source: string, rows: (r: Record<string, any>) => Row[]) => {
  const j = await read(file);
  if (j) sections.push({ id, group: "In the browser", title, source: source.replace("{runs}", j.runs), rows: rows(j.results) });
};
await fw4("router.json", "router", "Routing (CPU 4×)", "bench/browser/router.ts: 100 navigations, median of {runs}", (r) => [
  row("page change", "ms", each(r, (x) => x.pageChange)),
  row("parameter change", "ms", each(r, (x) => x.paramChange)),
  row("link click", "ms", each(r, (x) => x.linkClick)),
]);
await fw4("async.json", "async", "Async data (CPU 4×)", "bench/browser/async.ts: 1,000 cards loading through resource/Suspense and each framework's equivalent, median of {runs}", (r) => [
  row("mount", "ms", each(r, (x) => x.mount)),
  row("refetch", "ms", each(r, (x) => x.refetch)),
  row("unmount", "ms", each(r, (x) => x.unmount)),
  row("memory per card", "bytes", each(r, (x) => x.bytesPerCard)),
]);
await fw4("dashboard.json", "dashboard", "Live dashboard (CPU 4×)", "bench/browser/dashboard.ts: 10,000 reactive cells, ticks of 1,000 changes, median of {runs}; JS allocated: V8's sampling heap profiler over the 300 ticks, collected objects included, minus the same loop without them (the GC pauses are not shown: on this page they follow the DOM text written, the same everywhere, spaced by the memory an app keeps, so they ranked by retained memory, not by garbage)", (r) => [
  row("create", "ms", each(r, (x) => x.create)),
  row("tick, median", "ms", each(r, (x) => x.tickMedian)),
  row("tick, p95", "ms", each(r, (x) => x.tickP95)),
  row("JS allocated by 300 ticks", "MB", each(r, (x) => x.allocated)),
  row("memory per cell", "bytes", each(r, (x) => x.bytesPerCell)),
]);
await fw4("virtual.json", "virtual", "Virtual list (CPU 4×)", "bench/browser/virtual.ts: 100,000 rows, a 600 px viewport, 30 px rows, overscan 5; fk/virtual against Solid with TanStack Virtual (@tanstack/solid-virtual); scrolling is 600 steps of 17 px, each forcing layout; median of {runs}", (r) => [
  row("mount 100,000 rows", "ms", each(r, (x) => x.mount)),
  row("scroll step", "µs", each(r, (x) => x.step)),
  row("memory of the list", "kB", each(r, (x) => x.heap / 1024)),
  row("bundle (gzip)", "kB", each(r, (x) => x.bundle / 1024)),
]);
await fw4("control.json", "control", "Dynamic, Switch, Portal and lazy (CPU 4×)", "bench/browser/control.ts: 1,000 of each against each framework's equivalent, median of {runs}", (r) => [
  row("Dynamic: mount", "ms", each(r, (x) => x.dynamicMount)),
  row("Dynamic: switch", "ms", each(r, (x) => x.dynamicSwitch)),
  row("Switch: change", "ms", each(r, (x) => x.switchChange)),
  row("Portal: mount", "ms", each(r, (x) => x.portalMount)),
  row("lazy: mount", "ms", each(r, (x) => x.lazyMount)),
  row("memory per slot", "bytes", each(r, (x) => x.bytesPerSlot)),
]);

const anim = await read("animate.json");
if (anim) {
  const r = anim.results as Record<string, Record<string, number>>;
  const sizes = anim.sizes as Record<string, { gzip: number; plain: number }>;
  sections.push({
    id: "animate",
    group: "In the browser",
    title: "Enter and exit animations (CPU 4×)",
    source: `bench/browser/animate.ts: ${anim.n} rows fading in as they are added and out as they are removed, 200 ms, each framework in its own way (fk enter/leave with fk/animate's fade, Svelte in:/out: fade, Vue <TransitionGroup>, Solid solid-transition-group with Web Animations, React Motion's AnimatePresence; vanilla: Web Animations by hand). The browser at 60 fps; seen: from the call to the first frame where a row's opacity has moved (a CSS transition's style is computed in a later frame, Web Animations' before the next task: the end of a framework's script is not what the reader sees); frames dropped at 60 fps while the rows leave; JS for animating: the app minus the same list without animations. Median of ${anim.runs}`,
    rows: [
      row("enter: seen", "ms", each(r, (x) => x.enterSeen)),
      row("enter: longest frame", "ms", each(r, (x) => x.enterLongest)),
      row("exit: seen", "ms", each(r, (x) => x.exitSeen)),
      row("exit: longest frame", "ms", each(r, (x) => x.exitLongest)),
      row("exit: frames dropped", "", each(r, (x) => x.exitDropped)),
      row("exit: all removed", "ms", each(r, (x) => x.exitDone)),
      row("JS for animating (gzip)", "B", each(sizes, (x) => x.gzip - x.plain)),
    ],
  });
}

// ---------------------------------------------------------------- a UI's sounds
const snd = await read("sound.json");
if (snd) {
  const r = snd.results as Record<string, { first: number; call: number }>;
  const z = snd.sizes as Record<string, number>;
  const notes = (f: (x: string) => number) => ({ fk: f("fk"), tone: f("tone"), vanilla: f("vanilla") });
  const files = (f: (x: string) => number) => ({ fk: f("fk-file"), howler: f("howler"), "use-sound": f("use-sound") });
  sections.push({
    id: "sound",
    group: "In the browser",
    title: "A UI's sounds (CPU 4×)",
    source: `bench/sound/run.ts: the same cue in each library, its documented way. Notes: a note of a scale (fk/sound; Tone.js as Effect's site plays its cues, a PolySynth through a volume; Web Audio by hand, the floor). A file: a 100 ms WAV (fk/sound's file(); Howler.js; use-sound, React's hook over Howler). JS: what each adds to a page of its framework (gzip; fk's against a page with its runtime, use-sound's against a React page). Edge, CPU 4×: the first sound asked 1 s after the page loaded, until it can be heard (its source started, its context running; Howler fetches its files as the page loads, use-sound loads Howler once mounted, fk/sound fetches a set's files with its first sound); a call after it, until a task later, median of 30. Median of ${snd.runs} page loads`,
    rows: [
      row("notes: JS (gzip)", "B", notes((x) => z[x]!)),
      row("notes: first sound", "ms", notes((x) => r[x]!.first)),
      row("notes: a call", "ms", notes((x) => r[x]!.call)),
      row("a file: JS (gzip)", "B", files((x) => z[x]!)),
      row("a file: first sound", "ms", files((x) => r[x]!.first)),
      row("a file: a call", "ms", files((x) => r[x]!.call)),
    ],
  });
}

// ---------------------------------------------------------------- startup, memory, size
const startup = await read("startup.json");
if (startup) {
  const res = startup.results as Record<string, { fcp: number; script: number }>;
  delete res["fk-store"];
  const sizes = startup.sizes as Record<string, { gzip: number }>;
  sections.push({
    id: "startup",
    group: "Size and memory",
    title: "Startup and size",
    source: `bench/browser/startup.ts: the table app opened cold, CPU ${startup.throttle}×, median of ${startup.runs}; bundle: the whole app, framework included`,
    rows: [
      row("bundle (gzip)", "kB", Object.fromEntries(Object.keys(res).map((f) => [f, sizes[f] ? sizes[f].gzip / 1024 : null]))),
      row("first paint", "ms", each(res, (x) => x.fcp)),
      row("script time while loading", "ms", each(res, (x) => x.script)),
    ],
  });
}
const memory: Record<string, { js: number; native: number }> = {};
for (const f of existsSync(R) ? readdirSync(R) : []) {
  const m = /^memory-(.+)\.json$/.exec(f);
  if (m) memory[m[1]!] = await read(f);
}
const gc = await read("gc.json");
if (Object.keys(memory).length > 0 || gc) {
  const rows: Row[] = [];
  if (Object.keys(memory).length > 0) {
    rows.push(row("JS heap per row", "bytes", each(memory, (x) => x.js)));
    rows.push(row("DOM and layout per row", "bytes", each(memory, (x) => x.native)));
  }
  if (gc) {
    const first = Object.keys(Object.values(gc.results as Record<string, Record<string, unknown>>)[0]!)[0]!;
    rows.push(row(`allocated: ${first}`, "MB", each(gc.results, (x: any) => x[first].allocated)));
    // (not its GC pauses: as on the dashboard, they come when V8 chooses to collect, not as each
    // app's garbage asks; 0 ms for every framework, one pause for vanilla, says nothing of any)
  }
  sections.push({
    id: "memory",
    group: "Size and memory",
    title: "Memory",
    source: "bench/browser/memory.ts (heap snapshots with 0 and 1,000 rows: what each row retains) and gc.ts (allocation and collection per operation)",
    rows,
  });
}

// ---------------------------------------------------------------- reactive core
const core = await read("core.json");
if (core) {
  const res = core.results as Record<string, Record<string, number>>;
  sections.push({
    id: "core",
    group: "Reactive core",
    title: "Signals",
    source: `bench/core/run.ts: fk's reactive core against Solid, Preact signals, alien-signals and Vue's reactivity, in Bun ${core.bun}, median of ${core.runs}; the kairo scenarios are js-reactivity-benchmark's`,
    rows: [row("geometric mean, × the fastest", "×", core.geomean), ...Object.entries(res).map(([s, v]) => row(s, "ms", v))],
  });
}

// the day the results were measured: when they were committed, else when their files were written
const committed = Bun.spawnSync(["git", "log", "-1", "--format=%cs", "--", R], { cwd: import.meta.dir }).stdout.toString().trim();
const written = readdirSync(R).reduce((t, f) => Math.max(t, Bun.file(join(R, f)).lastModified), 0);
const date = committed || new Date(written).toISOString().slice(0, 10);
const env = { name, date, bun: meta?.bun ?? core?.bun ?? Bun.version, browser: (await read("table-4x.json"))?.version ?? null };
const out = join(import.meta.dir, "../docs/benchmarks.json");
await Bun.write(out, JSON.stringify({ env, sections }, null, 2) + "\n");
console.log(`${sections.length} sections → docs/benchmarks.json`);
