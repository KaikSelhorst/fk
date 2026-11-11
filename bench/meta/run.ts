// In production: fk against Next.js, SvelteKit, Nuxt and SolidStart, each
// with the same small blog (the apps of bench/dev: a layout, a home listing
// posts from `load`, a post page by slug), built for production and run with
// Bun. The data comes back at once (BENCH_DELAY=0): what is measured is the
// framework, not a database.
//
//   build         the production build, from the command to its end
//   start         the built server, from the command to the home answered
//   server        requests per second and latency (p50, p99) with 64
//                 requests in flight (4 processes × 16, keep-alive), 8 s
//                 after 2 s of warm-up, for the home and for a post; the
//                 server's memory (RSS, every process) after it
//   page          the HTML of the home and the JavaScript the browser loads
//                 for it (requests, gzip: each file compressed here, as the
//                 servers differ in what they compress)
//   browser       Edge, CPU 4× slower, no cache, median of 10 loads of the
//                 home: first contentful paint, largest contentful paint,
//                 script time during the load (parse, compile, run,
//                 hydrate), and the time from a click on a post's link to
//                 the post shown (a client-side navigation, with its data)
//
// Usage: bun bench/meta/run.ts [--only fk,next] [--runs 10] [--skip-build]
import { join } from "node:path";
import { defaultBrowser, openBrowser } from "../browser/cdp";
import { FW } from "../dev/frameworks";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ONLY = opt("only", "fk,next,sveltekit,nuxt,solidstart").split(",");
const RUNS = Number(opt("runs", "10"));
const SKIP_BUILD = args.includes("--skip-build");
const THROTTLE = 4;
const LOADERS = 4;
const PER_LOADER = 16;
const SECONDS = 8;
const POST = "/posts/signals";
const POST_TITLE = "Signals, not re-renders";

const env = { ...process.env, BENCH_DELAY: "0", NODE_ENV: "production", NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;
// the browser runs on the Windows side under WSL: it reaches the servers at this machine's address
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];

/** Memory of a process group (the server and what it started), in MB. */
async function rss(pgid: number): Promise<number> {
  const out = await Bun.$`ps -o rss= -g ${pgid}`.nothrow().text();
  return out.split("\n").reduce((s, l) => s + (Number(l.trim()) || 0), 0) / 1024;
}

/** Runs the load generators at `url`: requests per second, latency percentiles. */
async function load(url: string, seconds: number) {
  const procs = Array.from({ length: LOADERS }, () =>
    Bun.spawn([process.execPath, join(import.meta.dir, "load.ts"), url, String(PER_LOADER), String(seconds)], { stdout: "pipe", stderr: "inherit" }),
  );
  const outs = await Promise.all(procs.map(async (p) => JSON.parse(await new Response(p.stdout).text()) as { count: number; errors: number; latencies: number[] }));
  const lat = outs.flatMap((o) => o.latencies).sort((a, b) => a - b);
  return { rps: lat.length / seconds, p50: pct(lat, 50), p99: pct(lat, 99), errors: outs.reduce((s, o) => s + o.errors, 0) };
}

type Result = Record<string, number | null>;
const results: Record<string, Result> = {};
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
// the data at once in the browser too (Nuxt and SolidStart load it there on a navigation)
await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__BENCH_DELAY = 0" });
const metric = async (name: string) => ((await cdp.send("Performance.getMetrics")).metrics as { name: string; value: number }[]).find((m) => m.name === name)!.value;

let port = 4400;
for (const name of ONLY) {
  const fw = FW[name]!;
  const r: Result = {};
  results[name] = r;
  if (!SKIP_BUILD) {
    const t0 = performance.now();
    const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env, stdout: "pipe", stderr: "pipe" });
    r.build = performance.now() - t0;
    if (b.exitCode !== 0) {
      console.error(`  ${name} build failed:\n${b.stderr.toString().slice(-1500)}`);
      continue;
    }
  }
  const p = port++;
  const { cmd, env: own } = fw.serve(p);
  const t0 = performance.now();
  const server = Bun.spawn(["setsid", ...cmd], { cwd: fw.dir, env: { ...env, ...own }, stdout: "ignore", stderr: "pipe" });
  const base = `http://localhost:${p}`;
  try {
    for (;;) {
      const body = await fetch(base + "/").then((res) => res.text(), () => "");
      if (body.includes(">Posts</h1>")) break;
      if (performance.now() - t0 > 60000) throw new Error(`${name}: the server did not answer`);
      await Bun.sleep(5);
    }
    r.start = performance.now() - t0;
    const post = await (await fetch(base + POST)).text();
    if (!post.includes(POST_TITLE)) throw new Error(`${name}: the post page lacks its title`);

    // the server
    await load(base + "/", 2);
    const home = await load(base + "/", SECONDS);
    Object.assign(r, { homeRps: home.rps, homeP50: home.p50, homeP99: home.p99 });
    await load(base + POST, 2);
    const postL = await load(base + POST, SECONDS);
    Object.assign(r, { postRps: postL.rps, postP50: postL.p50, postP99: postL.p99 });
    r.memory = await rss(server.pid);
    if (home.errors + postL.errors > 0) console.error(`  ${name}: ${home.errors + postL.errors} failed requests`);

    // the page: the home's HTML and the scripts the browser loads for it
    const html = await (await fetch(base + "/")).arrayBuffer();
    r.html = Bun.gzipSync(html).length;
    // the scripts of the first load (not the navigation's)
    const scripts = new Set<string>();
    const url = `http://${ip}:${p}/`;

    // the browser: cold loads of the home, then a navigation to a post
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
    const fcp: number[] = [];
    const lcp: number[] = [];
    const script: number[] = [];
    const nav: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      await cdp.navigate("about:blank");
      if (i === 0)
        cdp.on("Network.responseReceived", (e) => {
          if (e.type === "Script") scripts.add(e.response.url);
        });
      const before = await metric("ScriptDuration");
      await cdp.navigate(url);
      const paints = await cdp.eval<{ fcp: number; lcp: number }>(`new Promise((resolve) => {
        let lcp = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        const done = () => {
          const p = performance.getEntriesByName("first-contentful-paint")[0];
          p && lcp ? resolve({ fcp: p.startTime, lcp }) : requestAnimationFrame(done);
        };
        done();
      })`);
      // what the load ran: until the page is idle (hydration included)
      await cdp.eval("new Promise((r) => setTimeout(r, 1000))");
      cdp.on("Network.responseReceived", null);
      script.push(((await metric("ScriptDuration")) - before) * 1000);
      fcp.push(paints.fcp);
      lcp.push(paints.lcp);
      // a client-side navigation: from the click to the post's title on the page
      const ms = await cdp.eval<number>(`new Promise((resolve) => {
        window.__same = 1;
        const a = document.querySelector('a[href="${POST}"]');
        const t0 = performance.now();
        const check = () => document.querySelector("h1")?.textContent === ${JSON.stringify(POST_TITLE)};
        new MutationObserver((_, o) => { if (check()) { o.disconnect(); resolve(performance.now() - t0); } }).observe(document, { subtree: true, childList: true, characterData: true });
        a.click();
      })`).catch(() => -1);
      const same = await cdp.eval<boolean>("window.__same === 1").catch(() => false);
      if (ms >= 0 && same) nav.push(ms);
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    let js = 0;
    for (const s of scripts) js += Bun.gzipSync(await (await fetch(s.replace(`http://${ip}:`, "http://localhost:"))).arrayBuffer()).length;
    r.scripts = scripts.size;
    r.js = js;
    Object.assign(r, { fcp: median(fcp), lcp: median(lcp), script: median(script), navigate: nav.length > 0 ? median(nav) : null });
    console.error(`  ${name} done`);
  } catch (e) {
    console.error(`  ${name} failed: ${(e as Error).message}\n${(await new Response(server.stderr).text().catch(() => "")).slice(-1500)}`);
  } finally {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    await server.exited;
  }
}
await browser.close();

const ms = (v: number | null | undefined) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : v >= 10 ? `${v.toFixed(0)} ms` : `${v.toFixed(2)} ms`);
const kb = (v: number | null | undefined) => (v == null ? "—" : `${(v / 1024).toFixed(1)} kB`);
const n = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en"));
const ROWS: [string, string, (v: number | null | undefined) => string][] = [
  ["build", "production build", ms],
  ["start", "server start", ms],
  ["homeRps", "home: requests/s", n],
  ["homeP50", "home: latency p50", ms],
  ["homeP99", "home: latency p99", ms],
  ["postRps", "post: requests/s", n],
  ["postP50", "post: latency p50", ms],
  ["postP99", "post: latency p99", ms],
  ["memory", "server memory (MB)", n],
  ["html", "home HTML (gzip)", kb],
  ["js", "home JavaScript (gzip)", kb],
  ["scripts", "home script files", n],
  ["fcp", "first contentful paint", ms],
  ["lcp", "largest contentful paint", ms],
  ["script", "script time, load", ms],
  ["navigate", "navigation to a post", ms],
];
console.log(`\nIn production · Bun ${Bun.version} · browser CPU ${THROTTLE}× · median of ${RUNS} loads\n`);
const W = 13;
console.log("".padEnd(26) + ONLY.map((x) => x.padStart(W)).join(""));
for (const [k, label, f] of ROWS) console.log(label.padEnd(26) + ONLY.map((x) => f(results[x]?.[k]).padStart(W)).join(""));
await Bun.write(join(import.meta.dir, "results.json"), JSON.stringify({ bun: Bun.version, throttle: THROTTLE, runs: RUNS, results }, null, 2));
