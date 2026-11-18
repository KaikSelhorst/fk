// Server functions in production: the browser calls code that runs on the
// server, each framework in its own way (bench/dev/<framework>: Next.js a
// server action, SvelteKit a remote command, SolidStart "use server", Nuxt an
// API route and $fetch, as it has no server functions; fk `server()`). The
// same function everywhere: `like(slug)` → `{ slug, likes }`.
//
//   js        the JavaScript the browser loads for /like, a page with a button
//             calling it, less the same page with no server function (/plain):
//             what the call costs an app (gzip, each file compressed here)
//   call      the browser, CPU 4× slower: from a click on the button to the
//             count shown (median of the runs)
//   server    the request the browser sent, replayed: calls per second and
//             latency (p50, p99) with 64 in flight (4 processes × 16,
//             keep-alive), 8 s after 2 s of warm-up
//
// Usage: bun bench/meta/fn.ts [--only fk,next] [--runs 10] [--skip-build]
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

const env = { ...process.env, BENCH_DELAY: "0", NODE_ENV: "production", NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;
// the browser runs on the Windows side under WSL: it reaches the servers at this machine's address
const ip = (await Bun.$`hostname -I`.text()).trim().split(" ")[0];
// headers the replay leaves to fetch
const DROP = new Set(["host", "content-length", "connection", "accept-encoding", "user-agent"]);

interface Sent {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

async function replay(r: Sent, seconds: number) {
  const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !DROP.has(k.toLowerCase()) && !k.startsWith(":")));
  const procs = Array.from({ length: LOADERS }, () =>
    Bun.spawn([process.execPath, join(import.meta.dir, "load.ts"), r.url, String(PER_LOADER), String(seconds), r.method, r.body ?? "", JSON.stringify(headers)], {
      stdout: "pipe",
      stderr: "inherit",
    }),
  );
  const outs = await Promise.all(procs.map(async (p) => JSON.parse(await new Response(p.stdout).text()) as { errors: number; latencies: number[] }));
  const lat = outs.flatMap((o) => o.latencies).sort((a, b) => a - b);
  return { rps: lat.length / seconds, p50: pct(lat, 50), p99: pct(lat, 99), errors: outs.reduce((s, o) => s + o.errors, 0) };
}

type Result = Record<string, number | null>;
const results: Record<string, Result> = {};
const browser = await openBrowser(await defaultBrowser());
const { cdp } = browser;
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

/** The scripts the browser loads for a page (first load), gzip bytes in all. */
async function scriptsOf(url: string, p: number): Promise<number> {
  const scripts = new Set<string>();
  await cdp.navigate("about:blank");
  cdp.on("Network.responseReceived", (e) => {
    if (e.type === "Script") scripts.add(e.response.url);
  });
  await cdp.navigate(url);
  await cdp.eval("new Promise((r) => setTimeout(r, 1000))");
  cdp.on("Network.responseReceived", null);
  let js = 0;
  for (const s of scripts) js += Bun.gzipSync(await (await fetch(s.replace(`http://${ip}:${p}`, `http://localhost:${p}`))).arrayBuffer()).length;
  return js;
}

let port = 4600;
for (const name of ONLY) {
  const fw = FW[name]!;
  const r: Result = {};
  if (!SKIP_BUILD) {
    const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env, stdout: "pipe", stderr: "pipe" });
    if (b.exitCode !== 0) {
      console.error(`  ${name} build failed:\n${(b.stderr.toString() + b.stdout.toString()).slice(-2000)}`);
      continue;
    }
  }
  const p = port++;
  const { cmd, env: own } = fw.serve(p);
  const base = `http://${ip}:${p}`;
  // the address the browser calls from (SvelteKit's adapter refuses a call from another origin than ORIGIN)
  const server = Bun.spawn(["setsid", ...cmd], { cwd: fw.dir, env: { ...env, ...own, ORIGIN: base }, stdout: "ignore", stderr: "pipe" });
  try {
    const t0 = performance.now();
    for (;;) {
      const body = await fetch(`http://localhost:${p}/like`).then((res) => res.text(), () => "");
      if (body.includes(">Like</h1>")) break;
      if (performance.now() - t0 > 60000) throw new Error(`${name}: /like did not answer`);
      await Bun.sleep(10);
    }
    r.js = (await scriptsOf(base + "/like", p)) - (await scriptsOf(base + "/plain", p));

    // the browser: a click, the count shown; the request it sent kept for the replay
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
    const calls: number[] = [];
    let sent: Sent | null = null;
    for (let i = 0; i < RUNS; i++) {
      await cdp.navigate("about:blank");
      await cdp.navigate(base + "/like");
      await cdp.eval("new Promise((r) => setTimeout(r, 500))"); // hydrated
      if (i === 0)
        cdp.on("Network.requestWillBeSent", (e) => {
          if (e.request.method === "POST" && !sent) sent = { url: e.request.url, method: e.request.method, headers: e.request.headers, body: e.request.postData };
        });
      const ms = await cdp.eval<number>(`new Promise((resolve) => {
        const n = document.querySelector("#n");
        const before = n.textContent;
        const t0 = performance.now();
        new MutationObserver((_, o) => { if (n.textContent !== before) { o.disconnect(); resolve(performance.now() - t0); } }).observe(n, { subtree: true, childList: true, characterData: true });
        setTimeout(() => resolve(-1), 10000);
        document.querySelector("#b").click();
      })`);
      if (ms < 0) throw new Error(`${name}: the count did not change in 10 s after a click`);
      calls.push(ms);
      cdp.on("Network.requestWillBeSent", null);
    }
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    r.call = median(calls);
    if (!sent) throw new Error(`${name}: the click sent no POST`);
    const req = sent as Sent;
    // the browser adds Origin after the event that gave the request: same-origin, as it sent
    if (!Object.keys(req.headers).some((k) => k.toLowerCase() === "origin")) req.headers.Origin = base;
    // the same answer outside the browser
    const check = await fetch(req.url, { method: req.method, body: req.body, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !DROP.has(k.toLowerCase()))) });
    const text = await check.text();
    if (check.status !== 200 || !text.includes("likes")) throw new Error(`${name}: the replayed call answered ${check.status} ${text.slice(0, 200)}`);

    await replay(req, 2);
    const s = await replay(req, SECONDS);
    Object.assign(r, { rps: s.rps, p50: s.p50, p99: s.p99 });
    if (s.errors > 0) console.error(`  ${name}: ${s.errors} failed calls`);
    results[name] = r;
    console.error(`  ${name} done`);
  } catch (e) {
    // the server's log once it is stopped (reading it before waits for its end)
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    console.error(`  ${name} failed: ${(e as Error).message}\n${(await new Response(server.stderr).text().catch(() => "")).slice(-1500)}`);
  } finally {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    await server.exited;
  }
}
await browser.close();

const ms = (v: number | null | undefined) => (v == null ? "—" : v >= 10 ? `${v.toFixed(0)} ms` : `${v.toFixed(2)} ms`);
const kb = (v: number | null | undefined) => (v == null ? "—" : `${(v / 1024).toFixed(2)} kB`);
const n = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en"));
const ROWS: [string, string, (v: number | null | undefined) => string][] = [
  ["js", "JavaScript for the call (gzip)", kb],
  ["call", "click → count shown", ms],
  ["rps", "calls/s", n],
  ["p50", "latency p50", ms],
  ["p99", "latency p99", ms],
];
console.log(`\nServer functions · Bun ${Bun.version} · browser CPU ${THROTTLE}× · median of ${RUNS} clicks\n`);
const W = 13;
const names = Object.keys(results);
console.log("".padEnd(32) + names.map((x) => x.padStart(W)).join(""));
for (const [key, label, f] of ROWS) console.log(label.padEnd(32) + names.map((x) => f(results[x]![key]).padStart(W)).join(""));
await Bun.write(join(import.meta.dir, "fn.json"), JSON.stringify({ bun: Bun.version, throttle: THROTTLE, runs: RUNS, results }, null, 2));
