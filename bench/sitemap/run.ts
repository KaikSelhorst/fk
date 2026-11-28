// A sitemap in production: the same site (/, /about, /posts/[slug] with
// SITEMAP_URLS posts, each with the day it changed) in fk, Next.js and Nuxt
// (@nuxtjs/sitemap), each in its documented way, built and run with Bun:
//
//   each request   fk's endpoint as written; Next.js's app/sitemap.ts with
//                  `dynamic = "force-dynamic"`; Nuxt's module with its cache off
//   built once     fk's `paths = prerender()`; Next.js's sitemap.ts as it is
//                  (static by default); Nuxt's sitemap prerendered by Nitro
//
// SvelteKit and SolidStart have none built in (a hand-written endpoint is not
// an equivalent): left out. Each answer is checked first (every URL there,
// absolute, XML). Requests per second and latency (p50, p99) with 64 in
// flight (4 processes × 16, keep-alive), 8 s after 2 s of warm-up, as
// bench/meta/api.ts; the client asks for gzip, as fetch does.
//
// Usage: bun bench/sitemap/run.ts [--only fk,next,nuxt] [--urls 1000,50000]
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = Bun.argv.slice(2);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const ONLY = opt("only", "fk,next,nuxt").split(",");
const URLS = opt("urls", "1000,50000").split(",").map(Number);
const ROOT = resolve(import.meta.dir, "../..");
const D = (name: string) => join(import.meta.dir, name);
const bin = (dir: string, name: string) => join(dir, "node_modules/.bin", name);
const LOADERS = 4;
const PER_LOADER = 16;
const SECONDS = 8;
const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!;

/** Each framework: its folder, its build and server, and the file its sitemap is written in (each case's version of it). */
const FW: Record<string, { dir: string; build: string[]; serve: (port: number) => string[]; file: string; once: (code: string) => string; each: (code: string) => string; clean: string[] }> = {
  fk: {
    dir: D("fk"),
    build: [process.execPath, join(ROOT, "bin/fk.ts"), "build"],
    serve: () => [process.execPath, "dist/server.js"],
    file: "routes/sitemap.xml.ts",
    once: (code) => code.replace('import { pages, sitemap } from "fk/routes";', 'import { pages, prerender, sitemap } from "fk/routes";\nexport const paths = prerender();'),
    each: (code) => code,
    clean: ["dist", ".fk"],
  },
  next: {
    dir: D("next"),
    build: [process.execPath, "--bun", bin(D("next"), "next"), "build"],
    serve: (port) => [process.execPath, "--bun", bin(D("next"), "next"), "start", "-p", String(port)],
    file: "app/sitemap.ts",
    once: (code) => code,
    each: (code) => code + '\nexport const dynamic = "force-dynamic";\n',
    clean: [".next"],
  },
  nuxt: {
    dir: D("nuxt"),
    build: [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "build"],
    serve: () => [process.execPath, ".output/server/index.mjs"],
    // (its case is read from BENCH_ONCE in nuxt.config.ts, at the build)
    file: "nuxt.config.ts",
    once: (code) => code,
    each: (code) => code,
    clean: [".nuxt", ".output"],
  },
};

async function load(url: string, seconds: number) {
  const procs = Array.from({ length: LOADERS }, () =>
    Bun.spawn([process.execPath, join(ROOT, "bench/meta/load.ts"), url, String(PER_LOADER), String(seconds)], { stdout: "pipe", stderr: "inherit" }),
  );
  const outs = await Promise.all(procs.map(async (p) => JSON.parse(await new Response(p.stdout).text()) as { errors: number; latencies: number[] }));
  const lat = outs.flatMap((o) => o.latencies).sort((a, b) => a - b);
  return { rps: lat.length / seconds, p50: pct(lat, 50), p99: pct(lat, 99), errors: outs.reduce((s, o) => s + o.errors, 0) };
}

const results: Record<string, Record<string, number>> = {};
let port = 4600;
for (const n of URLS)
  for (const name of ONLY) {
    const fw = FW[name]!;
    for (const once of [false, true]) {
      const key = `${n} ${once ? "once" : "each"}`;
      const env = { ...process.env, NODE_ENV: "production", SITEMAP_URLS: String(n), BENCH_ONCE: once ? "1" : "0", NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
      // the same posts in every app; this case's sitemap file
      cpSync(D("data.ts"), join(fw.dir, "data.ts"));
      const file = join(fw.dir, fw.file);
      const original = readFileSync(file, "utf8");
      writeFileSync(file, once ? fw.once(original) : fw.each(original));
      for (const c of fw.clean) rmSync(join(fw.dir, c), { recursive: true, force: true });
      try {
        const b = Bun.spawnSync(fw.build, { cwd: fw.dir, env, stdout: "pipe", stderr: "pipe" });
        if (b.exitCode !== 0) {
          console.error(`  ${name} ${key}: the build failed\n${(b.stdout.toString() + b.stderr.toString()).slice(-1500)}`);
          continue;
        }
      } finally {
        writeFileSync(file, original);
      }
      const p = port++;
      const server = Bun.spawn(["setsid", ...fw.serve(p)], { cwd: fw.dir, env: { ...env, PORT: String(p), HOST: "127.0.0.1" }, stdout: "ignore", stderr: "pipe" });
      const url = `http://127.0.0.1:${p}/sitemap.xml`;
      try {
        const t0 = performance.now();
        while (!(await fetch(url).then((r) => r.ok, () => false))) {
          if (performance.now() - t0 > 60000) throw new Error(`${name}: /sitemap.xml did not answer`);
          await Bun.sleep(20);
        }
        // the same answer everywhere: every URL, absolute, as XML
        const res = await fetch(url);
        const xml = await res.text();
        const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!.replace(/\/$/, ""));
        const want = ["https://acme.example", "https://acme.example/about", `https://acme.example/posts/post-number-${n - 1}`];
        if (locs.length !== n + 2 || want.some((w) => !locs.includes(w)) || !/xml/.test(res.headers.get("content-type") ?? ""))
          throw new Error(`${name} ${key}: ${locs.length} URLs (expected ${n + 2}), ${res.headers.get("content-type")}`);
        await load(url, 2);
        const r = await load(url, SECONDS);
        if (r.errors > 0) throw new Error(`${name} ${key}: ${r.errors} errors`);
        (results[name] ??= {})[`${key} rps`] = r.rps;
        results[name]![`${key} p50`] = r.p50;
        results[name]![`${key} p99`] = r.p99;
        results[name]![`${n} bytes`] = xml.length;
        console.log(`  ${name.padEnd(5)} ${key.padEnd(11)} ${r.rps.toFixed(0).padStart(6)} req/s  p50 ${r.p50.toFixed(2)} ms  p99 ${r.p99.toFixed(2)} ms  (${(xml.length / 1024).toFixed(0)} kB)`);
      } catch (e) {
        console.error(`  ${e instanceof Error ? e.message : e}`);
      } finally {
        try {
          process.kill(-server.pid, "SIGKILL");
        } catch {}
        await server.exited;
      }
    }
  }
for (const fw of Object.values(FW)) if (existsSync(join(fw.dir, "data.ts"))) rmSync(join(fw.dir, "data.ts"));
await Bun.write(join(import.meta.dir, "results.json"), JSON.stringify({ urls: URLS, seconds: SECONDS, inFlight: LOADERS * PER_LOADER, results }, null, 2));
