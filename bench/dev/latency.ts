// A page in development against the same page in production: the same blog
// in each framework (bench/dev/<framework>), its home asked for again and
// again. Development: the first request once the dev server listens (what it
// compiles on demand), then each one after; production: built, then served.
// Usage: bun bench/dev/latency.ts [--only fk,next]
import { connect } from "bun";
import { env, FW } from "./frameworks";

const args = Bun.argv.slice(2);
const only = (args.includes("--only") ? args[args.indexOf("--only") + 1]! : "fk,next,sveltekit,nuxt,solidstart").split(",");
const N = 30;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const listening = async (port: number) => {
  try {
    const s = await connect({ hostname: "127.0.0.1", port, socket: { data() {} } });
    s.end();
    return true;
  } catch {
    return false;
  }
};
async function timed(url: string) {
  const t0 = performance.now();
  const r = await fetch(url, { headers: { accept: "text/html" } });
  const text = await r.text();
  return { ms: performance.now() - t0, ok: r.ok && text.includes("Posts") };
}
const results: Record<string, { prod: number; first: number; dev: number }> = {};
let port = 4900;
for (const name of only) {
  const fw = FW[name]!;
  // production
  const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env: { ...env, NODE_ENV: "production", BENCH_DELAY: "0" }, stdout: "pipe", stderr: "pipe" });
  if (b.exitCode !== 0) {
    console.error(`${name}: build failed\n${b.stderr.toString().slice(-800)}`);
    continue;
  }
  const p = port++;
  const { cmd, env: own } = fw.serve(p);
  const prod = Bun.spawn(["setsid", ...cmd], { cwd: fw.dir, env: { ...env, NODE_ENV: "production", BENCH_DELAY: "0", ...own }, stdout: "ignore", stderr: "ignore" });
  const purl = `http://127.0.0.1:${p}/`;
  for (let i = 0; i < 400 && !(await fetch(purl).then((r) => r.ok, () => false)); i++) await Bun.sleep(50);
  for (let i = 0; i < 5; i++) await timed(purl);
  const prodMs: number[] = [];
  for (let i = 0; i < N; i++) prodMs.push((await timed(purl)).ms);
  try {
    process.kill(-prod.pid, "SIGKILL");
  } catch {}
  await prod.exited;
  // development
  const d = port++;
  // (its data at once, as production's: BENCH_DELAY=0)
  const devProc = Bun.spawn(["setsid", ...fw.dev(d)], { cwd: fw.dir, env: { ...env, BENCH_DELAY: "0" }, stdout: "pipe", stderr: "pipe" });
  const dev = { stop: async () => { try { process.kill(-devProc.pid, "SIGKILL"); } catch {} await devProc.exited; } };
  const t0 = performance.now();
  while (!(await listening(d))) {
    if (performance.now() - t0 > 60000) break;
    await Bun.sleep(20);
  }
  const listen = performance.now() - t0;
  const durl = `http://127.0.0.1:${d}/`;
  let first = await timed(durl).catch(() => ({ ms: NaN, ok: false }));
  // (a server that answers before it has compiled: until the page is there)
  let extra = 0;
  while (!first.ok && extra < 200) {
    await Bun.sleep(50);
    extra++;
    first = await timed(durl).catch(() => ({ ms: NaN, ok: false }));
  }
  const devMs: number[] = [];
  for (let i = 0; i < N; i++) devMs.push((await timed(durl)).ms);
  await dev.stop();
  results[name] = { prod: median(prodMs), first: first.ms, dev: median(devMs) };
  console.log(
    `${name.padEnd(11)} prod ${median(prodMs).toFixed(1).padStart(6)} ms | dev: listening ${listen.toFixed(0).padStart(5)} ms, first page ${first.ms.toFixed(0).padStart(5)} ms, then ${median(devMs).toFixed(1).padStart(6)} ms (${(median(devMs) / median(prodMs)).toFixed(1)}× prod)`,
  );
}
await Bun.write(new URL("./latency.json", import.meta.url).pathname, JSON.stringify({ n: N, results }, null, 2));
