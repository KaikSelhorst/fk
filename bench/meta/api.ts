// API routes in production: the same endpoint in fk, Next.js, SvelteKit, Nuxt
// and SolidStart (each in its own way: bench/dev/<framework>), built for
// production and run with Bun; fk also with a Hono app mounted (`fetch`),
// and Bun.serve's routes alone as the floor. The data comes back at once
// (BENCH_DELAY=0): what is measured is the framework.
//
//   GET   /api/posts/signals    a post as JSON
//   POST  /api/posts/signals    a JSON body read, JSON back
//
// Requests per second and latency (p50, p99) with 64 requests in flight (4
// processes × 16, keep-alive), 8 s after 2 s of warm-up; the server's memory
// (RSS) after them.
//
// Usage: bun bench/meta/api.ts [--only fk,next] [--skip-build]
import { join } from "node:path";
import { FW } from "../dev/frameworks";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ONLY = opt("only", "bun,fk,fk-hono,next,sveltekit,nuxt,solidstart").split(",");
const SKIP_BUILD = args.includes("--skip-build");
const LOADERS = 4;
const PER_LOADER = 16;
const SECONDS = 8;
const BODY = JSON.stringify({ by: "bench" });
const env = { ...process.env, BENCH_DELAY: "0", NODE_ENV: "production", NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;

async function rss(pgid: number): Promise<number> {
  const out = await Bun.$`ps -o rss= -g ${pgid}`.nothrow().text();
  return out.split("\n").reduce((s, l) => s + (Number(l.trim()) || 0), 0) / 1024;
}

async function load(url: string, seconds: number, method = "GET") {
  const extra = method === "GET" ? [] : [method, BODY];
  const procs = Array.from({ length: LOADERS }, () =>
    Bun.spawn([process.execPath, join(import.meta.dir, "load.ts"), url, String(PER_LOADER), String(seconds), ...extra], { stdout: "pipe", stderr: "inherit" }),
  );
  const outs = await Promise.all(procs.map(async (p) => JSON.parse(await new Response(p.stdout).text()) as { errors: number; latencies: number[] }));
  const lat = outs.flatMap((o) => o.latencies).sort((a, b) => a - b);
  return { rps: lat.length / seconds, p50: pct(lat, 50), p99: pct(lat, 99), errors: outs.reduce((s, o) => s + o.errors, 0) };
}

/** What each entry runs: a framework of bench/dev (its API under /api), fk's Hono mount (/hono), or Bun alone. */
const target = (name: string) => {
  if (name === "bun") return { fw: null, dir: import.meta.dir, prefix: "/api", serve: (p: number) => ({ cmd: [process.execPath, join(import.meta.dir, "api-bun.ts")], env: { PORT: String(p) } }) };
  const fw = FW[name === "fk-hono" ? "fk" : name]!;
  return { fw, dir: fw.dir, prefix: name === "fk-hono" ? "/hono" : "/api", serve: fw.serve };
};

const results: Record<string, Record<string, number>> = {};
const built = new Set<string>();
let port = 4500;
for (const name of ONLY) {
  const t = target(name);
  if (t.fw !== null && !SKIP_BUILD && !built.has(t.dir)) {
    const b = Bun.spawnSync(t.fw.build, { cwd: t.dir, env, stdout: "pipe", stderr: "pipe" });
    if (b.exitCode !== 0) {
      console.error(`  ${name} build failed:\n${b.stderr.toString().slice(-1500)}`);
      continue;
    }
    built.add(t.dir);
  }
  const p = port++;
  const { cmd, env: own } = t.serve(p);
  const server = Bun.spawn(["setsid", ...cmd], { cwd: t.dir, env: { ...env, ...own }, stdout: "ignore", stderr: "pipe" });
  const url = `http://localhost:${p}${t.prefix}/posts/signals`;
  try {
    const t0 = performance.now();
    for (;;) {
      const ok = await fetch(url).then((r) => r.ok, () => false);
      if (ok) break;
      if (performance.now() - t0 > 60000) throw new Error(`${name}: the API did not answer`);
      await Bun.sleep(10);
    }
    // the same answers everywhere
    const got = (await (await fetch(url)).json()) as { title?: string };
    if (got.title !== "Signals, not re-renders") throw new Error(`${name}: GET answered ${JSON.stringify(got)}`);
    const posted = await fetch(url, { method: "POST", body: BODY, headers: { "content-type": "application/json" } });
    const back = (await posted.json()) as { liked?: string; by?: string };
    if (back.liked !== "signals" || back.by !== "bench") throw new Error(`${name}: POST answered ${posted.status} ${JSON.stringify(back)}`);

    await load(url, 2);
    const get = await load(url, SECONDS);
    await load(url, 2, "POST");
    const post = await load(url, SECONDS, "POST");
    if (get.errors + post.errors > 0) console.error(`  ${name}: ${get.errors + post.errors} failed requests`);
    results[name] = { getRps: get.rps, getP50: get.p50, getP99: get.p99, postRps: post.rps, postP50: post.p50, postP99: post.p99, memory: await rss(server.pid) };
    console.error(`  ${name} done`);
  } catch (e) {
    console.error(`  ${name}: ${(e as Error).message}\n${(await new Response(server.stderr).text().catch(() => "")).slice(-800)}`);
  } finally {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {}
    await server.exited;
  }
}

const names = Object.keys(results);
const rows: [string, string, (r: Record<string, number>) => number, boolean][] = [
  ["GET: requests per second", "", (r) => r.getRps!, false],
  ["GET: latency p50", "ms", (r) => r.getP50!, true],
  ["GET: latency p99", "ms", (r) => r.getP99!, true],
  ["POST: requests per second", "", (r) => r.postRps!, false],
  ["POST: latency p50", "ms", (r) => r.postP50!, true],
  ["POST: latency p99", "ms", (r) => r.postP99!, true],
  ["server memory (MB)", "", (r) => r.memory!, true],
];
console.log(`\nAPI routes · production, Bun · ${LOADERS * PER_LOADER} in flight · ${SECONDS} s\n`);
console.log("".padEnd(30) + names.map((n) => n.padStart(12)).join(""));
for (const [label, unit, f] of rows) {
  const v = names.map((n) => f(results[n]!));
  console.log((label + (unit ? ` (${unit})` : "")).padEnd(30) + v.map((x) => (x >= 100 ? Math.round(x).toLocaleString("en") : x.toFixed(2)).padStart(12)).join(""));
}
await Bun.write(join(import.meta.dir, "api.json"), JSON.stringify(results, null, 2));
process.exit(0);
