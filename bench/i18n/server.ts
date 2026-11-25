// What fk/i18n costs the server: requests per second to a minimal endpoint
// (GET returning a short text) and a minimal page, in an app without
// locales, and in the same app with them, on the default's path (`/api`)
// and under another's prefix (`/pt/api`). Built apps, their own servers,
// 4 load generators × 16 connections, rounds alternated, median of 5.
// Usage: bun bench/i18n/server.ts [--seconds 3] [--rounds 5]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const SECONDS = Number(arg("--seconds", "3"));
const ROUNDS = Number(arg("--rounds", "5"));
const FK = join(import.meta.dir, "../..");
const LOAD = join(FK, "bench/meta/load.ts");
// (inside fk's repository: "fk" resolves to its sources)
const DIR = join(FK, "test/.fk-bench-i18n-server");

const write = (f: string, text: string) => {
  mkdirSync(join(f, ".."), { recursive: true });
  writeFileSync(f, text);
};
function app(dir: string, i18n: boolean) {
  write(join(dir, "routes/api.ts"), `export const GET = () => new Response("ok");\n`);
  write(join(dir, "routes/index.tsx"), `export default () => <p>hello</p>;\n`);
  if (i18n) {
    write(join(dir, "routes/i18n.ts"), `import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n`);
    write(join(dir, "messages/en.ts"), `export const hello = () => "hello";\n`);
    write(join(dir, "messages/pt.ts"), `export const hello = () => "olá";\n`);
  }
  const b = Bun.spawnSync([process.execPath, join(FK, "bin/fk.ts"), "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  if (b.exitCode !== 0) throw new Error(b.stderr.toString());
}

async function serve(dir: string) {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  s.stop(true);
  const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", NODE_ENV: "production" }, stdout: "ignore", stderr: "inherit" });
  for (let i = 0; i < 200; i++) {
    if (await fetch(`http://127.0.0.1:${port}/api`).then((r) => r.ok, () => false)) break;
    await Bun.sleep(25);
  }
  return { port, stop: async () => (proc.kill(), await proc.exited) };
}

async function rps(url: string, h?: Record<string, string>): Promise<number> {
  const headers = h === undefined ? undefined : JSON.stringify(h);
  const procs = Array.from({ length: 4 }, () => Bun.spawn([process.execPath, LOAD, url, "16", String(SECONDS), "GET", ...(headers ? ["", headers] : [])], { stdout: "pipe", stderr: "inherit" }));
  const outs = await Promise.all(procs.map(async (p) => JSON.parse(await new Response(p.stdout).text()) as { count: number; errors: number }));
  if (outs.some((o) => o.errors > 0)) throw new Error(`${url}: ${outs.reduce((s, o) => s + o.errors, 0)} errors`);
  return outs.reduce((s, o) => s + o.count, 0) / SECONDS;
}

rmSync(DIR, { recursive: true, force: true });
app(join(DIR, "plain"), false);
app(join(DIR, "i18n"), true);
const cases = [
  ["endpoint, no locales", "plain", "/api"],
  ["endpoint, default locale", "i18n", "/api"],
  ["endpoint, under /pt", "i18n", "/pt/api"],
  ["page, no locales", "plain", "/"],
  ["page, default locale", "i18n", "/"],
  ["page, under /pt", "i18n", "/pt"],
  ["page, default, its cookie", "i18n", "/"],
  ["page, under /pt, its cookie", "i18n", "/pt"],
] as const;
const got = new Map<string, number[]>(cases.map(([n]) => [n, []]));
try {
  const servers = { plain: await serve(join(DIR, "plain")), i18n: await serve(join(DIR, "i18n")) };
  for (let r = 0; r < ROUNDS; r++)
    for (const [name, which, path] of cases) {
      // a page as a browser asks for it (the default locale's root would send a reader of another language away: none asked)
      const page = !path.includes("api");
      // with its cookie: a browser's second page (the locale remembered, nothing to set)
      const cookie = name.endsWith("its cookie") ? { cookie: `locale=${path === "/" ? "en" : "pt"}` } : {};
      got.get(name)!.push(await rps(`http://127.0.0.1:${servers[which].port}${path}`, page ? { accept: "text/html", ...cookie } : undefined));
    }
  await servers.plain.stop();
  await servers.i18n.stop();
} finally {
  if (!process.argv.includes("--keep")) rmSync(DIR, { recursive: true, force: true });
}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
console.log(`\nRequests per second (median of ${ROUNDS} rounds of ${SECONDS} s, alternated)\n`);
const out: Record<string, number> = {};
for (const [name] of cases) {
  const m = median(got.get(name)!);
  out[name] = m;
  const base = name.startsWith("endpoint") ? out["endpoint, no locales"]! : out["page, no locales"]!;
  console.log(`  ${name.padEnd(28)} ${Math.round(m).toLocaleString("en").padStart(8)}  ${name.includes("no locales") ? "" : `${(((m - base) / base) * 100).toFixed(1)}%`}`);
}
await Bun.write(join(import.meta.dir, "server.json"), JSON.stringify(out, null, 2));
process.exit(0);
