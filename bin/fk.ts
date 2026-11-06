#!/usr/bin/env bun
// fk CLI — uses only Bun.serve and Bun.build (no Vite, Babel, esbuild...).
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { fk } from "../src/plugin";

const PLUGIN = resolve(import.meta.dir, "../src/plugin.ts");

const USAGE = `usage:
  fk dev   [index.html] [--port 3000] [--host]   development server with HMR
                                                 (--host: reachable from the network, not only this machine)
  fk build [index.html] [--outdir dist]          minified production build`;

// Flags may come before or after the entry: `fk dev --port 4000` has none.
const VALUE_FLAGS = new Set(["--port", "--outdir"]);
const BOOLEAN_FLAGS = new Set(["--host"]);
const [command, ...args] = Bun.argv.slice(2);
const flags = new Map<string, string | true>();
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (VALUE_FLAGS.has(a)) {
    const v = args[++i];
    if (v === undefined || v.startsWith("--")) fail(`${a} needs a value`);
    flags.set(a, v);
  } else if (BOOLEAN_FLAGS.has(a)) flags.set(a, true);
  else if (a.startsWith("--")) fail(`unknown option ${a}`);
  else positional.push(a);
}
if (positional.length > 1) fail(`one entry file, got ${positional.join(", ")}`);
const entry = positional[0] ?? "index.html";
const flag = (name: string, fallback: string) => {
  const v = flags.get(`--${name}`);
  return typeof v === "string" ? v : fallback;
};

function fail(message: string): never {
  console.error(`\x1b[31mfk\x1b[0m ${message}\n${USAGE}`);
  process.exit(1);
}

switch (command) {
  case "dev": {
    // The dev server only loads bundler plugins from bunfig.toml, so the CLI
    // re-runs itself with a config that enables the fk compiler.
    if (!process.env.FK_DEV_SERVER) {
      const own = resolve("bunfig.toml");
      let config = own;
      // a config of our own lives in a temporary folder, removed on exit
      let temp: string | null = null;
      if (!existsSync(own)) {
        temp = mkdtempSync(join(tmpdir(), "fk-dev-"));
        config = join(temp, "bunfig.toml");
        writeFileSync(config, `[serve.static]\nplugins = [${JSON.stringify(PLUGIN)}]\n`);
      } else if (!/\[serve\.static\][^[]*plugins/.test(await Bun.file(own).text())) {
        console.warn('\x1b[33mfk\x1b[0m bunfig.toml found: add `[serve.static] plugins = ["fk/plugin"]` to compile JSX templates in dev');
      }
      const child = Bun.spawn([process.execPath, `--config=${config}`, import.meta.path, ...Bun.argv.slice(2)], {
        env: { ...process.env, FK_DEV_SERVER: "1" },
        stdio: ["inherit", "inherit", "inherit"],
      });
      // the server runs in the child: pass on every signal that stops this
      // process, or the child is left running with the port taken
      for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
      const code = await child.exited;
      if (temp !== null) rmSync(temp, { recursive: true, force: true });
      process.exit(code);
    }
    const html = (await import(resolve(entry))).default;
    const server = Bun.serve({
      port: Number(flag("port", "3000")),
      // only this machine unless asked: Bun.serve listens on every interface by default
      hostname: flags.has("--host") ? "0.0.0.0" : "localhost",
      routes: { "/*": html },
      development: { hmr: true, console: true },
    });
    console.log(`\x1b[36mfk\x1b[0m dev → ${server.url}${flags.has("--host") ? " (reachable from the network)" : ""}`);
    break;
  }
  case "build": {
    const outdir = flag("outdir", "dist");
    const t0 = performance.now();
    const result = await Bun.build({
      entrypoints: [entry],
      outdir,
      target: "browser",
      minify: true,
      // a dynamic import() (lazy components) becomes its own chunk
      splitting: true,
      sourcemap: "linked",
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [fk()],
    });
    if (!result.success) {
      for (const log of result.logs) console.error(log);
      process.exit(1);
    }
    for (const out of result.outputs) {
      if (out.kind === "sourcemap") continue;
      const size = out.size;
      const gz = Bun.gzipSync(await out.arrayBuffer()).length;
      console.log(`  ${relative(process.cwd(), out.path).padEnd(40)} ${(size / 1024).toFixed(2)} kB  (gzip ${(gz / 1024).toFixed(2)} kB)`);
    }
    console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms`);
    break;
  }
  default:
    console.log(USAGE);
}
