// Development servers compared: fk (bench/dev/fk, file routes) against Next.js, SvelteKit,
// Nuxt and SolidStart, each with the same small app (a home with 50 ms of
// data, a post with 300 ms), run with Bun (`bun --bun`: no Node here).
//   - start: from the command to the home page served with its content
//     (Vite and Next compile a route on its first request: included), with
//     no cache, then again with the cache the first start left
//   - save: the home's <h1> changed on disk, until the server answers with
//     it (in the browser, see hmr.ts)
//     (median of 3)
//   - build: the production build
// Usage: bun bench/dev/run.ts [--only fk,next]
import { rmSync } from "node:fs";
import { join } from "node:path";
import { env, FW, start } from "./frameworks";

const args = Bun.argv.slice(2);
const ONLY = (args.includes("--only") ? args[args.indexOf("--only") + 1]! : "fk,next,sveltekit,nuxt,solidstart").split(",");

/** Polls the page until it has `text`; ms from `t0`, or null after 120 s. */
async function until(url: string, text: string, t0: number): Promise<number | null> {
  const deadline = t0 + 120000;
  while (performance.now() < deadline) {
    const body = await fetch(url, { signal: AbortSignal.timeout(60000) }).then((r) => (r.ok ? r.text() : ""), () => "");
    if (body.includes(text)) return performance.now() - t0;
    await Bun.sleep(10);
  }
  return null;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const H1 = /<h1>Posts[^<]*<\/h1>/;
let port = 4100;
const results: Record<string, Record<string, number | null>> = {};

for (const name of ONLY) {
  const fw = FW[name]!;
  const r: Record<string, number | null> = {};
  results[name] = r;
  const pagePath = join(fw.dir, fw.page);
  const original = await Bun.file(pagePath).text();
  try {
    for (const c of fw.caches) rmSync(join(fw.dir, c), { recursive: true, force: true });
    for (const kind of ["cold", "warm"] as const) {
      const p = port++;
      const t0 = performance.now();
      const s = start(fw.dev(p), fw.dir);
      // the heading's text (frameworks add attributes to the tag: Solid's data-hk)
      r[kind] = await until(`http://localhost:${p}/`, ">Posts</h1>", t0);
      if (r[kind] === null) console.error(`  ${name} ${kind} start failed:\n${await s.output()}`);
      if (kind === "warm" && r.warm !== null) {
        const saves: number[] = [];
        for (let i = 1; i <= 3; i++) {
          await Bun.sleep(500);
          const t1 = performance.now();
          await Bun.write(pagePath, original.replace(H1, `<h1>Posts ${i}</h1>`));
          const t = await until(`http://localhost:${p}/`, `>Posts ${i}</h1>`, t1);
          if (t !== null) saves.push(t);
        }
        r.save = saves.length > 0 ? median(saves) : null;
        await Bun.write(pagePath, original);
      }
      await s.stop();
    }
    const t2 = performance.now();
    const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env, stdout: "pipe", stderr: "pipe" });
    r.build = b.exitCode === 0 ? performance.now() - t2 : null;
    if (b.exitCode !== 0) console.error(`  ${name} build failed:\n${b.stderr.toString().slice(-1500)}`);
  } finally {
    await Bun.write(pagePath, original);
  }
  console.error(`  ${name} done`);
}

const fmt = (v: number | null | undefined) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`);
console.log(`\nDevelopment servers · Bun ${Bun.version} · the same small app\n`);
const W = 13;
console.log("".padEnd(28) + ONLY.map((n) => n.padStart(W)).join(""));
for (const [k, label] of [["cold", "start, no cache"], ["warm", "start, with its cache"], ["save", "save → page updated"], ["build", "production build"]] as const)
  console.log(label.padEnd(28) + ONLY.map((n) => fmt(results[n]![k]).padStart(W)).join(""));
await Bun.write(join(import.meta.dir, "results.json"), JSON.stringify(results, null, 2));
