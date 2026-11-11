// Development servers compared: fk (example-ssr) against Next.js, SvelteKit,
// Nuxt and SolidStart, each with the same small app (a home with 50 ms of
// data, a post with 300 ms), run with Bun (`bun --bun`: no Node here).
//   - start: from the command to the home page served with its content
//     (Vite and Next compile a route on its first request: included), with
//     no cache, then again with the cache the first start left
//   - save: the home's <h1> changed on disk, until the page shows it
//     (median of 3)
//   - build: the production build
// Usage: bun bench/dev/run.ts [--only fk,next]
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const args = Bun.argv.slice(2);
const ONLY = (args.includes("--only") ? args[args.indexOf("--only") + 1]! : "fk,next,sveltekit,nuxt,solidstart").split(",");

interface Framework {
  dir: string;
  dev: (port: number) => string[];
  build: string[];
  /** caches a start with no cache removes */
  caches: string[];
  /** the file with the home's <h1>Posts…</h1> */
  page: string;
}

const bin = (dir: string, name: string) => join(dir, "node_modules/.bin", name);
const D = (name: string) => join(import.meta.dir, name);
const FW: Record<string, Framework> = {
  fk: {
    // file-based routing with load, as the others
    dir: D("fk"),
    dev: (port) => [process.execPath, join(ROOT, "bin/fk.ts"), "dev", "--port", String(port)],
    build: [process.execPath, join(ROOT, "bin/fk.ts"), "build", "--outdir", "/tmp/fk-dev-bench-dist"],
    caches: [".fk"],
    page: "routes/index.tsx",
  },
  next: {
    dir: D("next"),
    dev: (port) => [process.execPath, "--bun", bin(D("next"), "next"), "dev", "--port", String(port)],
    build: [process.execPath, "--bun", bin(D("next"), "next"), "build"],
    caches: [".next"],
    page: "app/page.tsx",
  },
  sveltekit: {
    dir: D("sveltekit"),
    dev: (port) => [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "dev", "--port", String(port), "--strictPort"],
    build: [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "build"],
    caches: [".svelte-kit", "node_modules/.vite", "build"],
    page: "src/routes/+page.svelte",
  },
  nuxt: {
    dir: D("nuxt"),
    dev: (port) => [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "dev", "--port", String(port)],
    build: [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "build"],
    caches: [".nuxt", ".output", "node_modules/.cache", "node_modules/.vite"],
    page: "app/pages/index.vue",
  },
  solidstart: {
    dir: D("solidstart"),
    dev: (port) => [process.execPath, "--bun", bin(D("solidstart"), "vite"), "dev", "--port", String(port), "--strictPort"],
    build: [process.execPath, "--bun", bin(D("solidstart"), "vite"), "build"],
    caches: ["node_modules/.vite", ".output", ".solid", "dist"],
    page: "src/routes/index.tsx",
  },
};

const env = { ...process.env, NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1", BROWSER: "none" };

/** Starts `cmd` in a process group of its own (a dev server's workers stop with it). */
function start(cmd: string[], cwd: string) {
  const p = Bun.spawn(["setsid", ...cmd], { cwd, env, stdout: "pipe", stderr: "pipe" });
  return {
    async stop() {
      try {
        process.kill(-p.pid, "SIGKILL");
      } catch {}
      await p.exited;
    },
    output: async () => (await new Response(p.stderr).text()).slice(-2000),
  };
}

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
