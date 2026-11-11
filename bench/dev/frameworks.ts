// The frameworks compared (bench/dev: run.ts and hmr.ts; bench/meta: in
// production): the same small app in each, run with Bun (`bun --bun`: no
// Node here).
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

export interface Framework {
  dir: string;
  /** the dev server's command; `host`: reachable from other machines (a browser on the Windows side) */
  dev: (port: number, host?: boolean) => string[];
  build: string[];
  /** the production server, built (listens on every address: the browser may run on Windows) */
  serve: (port: number) => { cmd: string[]; env?: Record<string, string> };
  /** caches a start with no cache removes */
  caches: string[];
  /** the file with the home's <h1>Posts…</h1> */
  page: string;
}

const bin = (dir: string, name: string) => join(dir, "node_modules/.bin", name);
const D = (name: string) => join(import.meta.dir, name);
export const FW: Record<string, Framework> = {
  fk: {
    // file-based routing with load, as the others
    dir: D("fk"),
    dev: (port, host) => [process.execPath, join(ROOT, "bin/fk.ts"), "dev", "--port", String(port), ...(host ? ["--host"] : [])],
    build: [process.execPath, join(ROOT, "bin/fk.ts"), "build"],
    serve: (port) => ({ cmd: [process.execPath, "dist/server.js"], env: { PORT: String(port), HOST: "0.0.0.0" } }),
    caches: [".fk"],
    page: "routes/index.tsx",
  },
  next: {
    dir: D("next"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("next"), "next"), "dev", "--port", String(port), ...(host ? ["-H", "0.0.0.0"] : [])],
    build: [process.execPath, "--bun", bin(D("next"), "next"), "build"],
    serve: (port) => ({ cmd: [process.execPath, "--bun", bin(D("next"), "next"), "start", "-p", String(port), "-H", "0.0.0.0"] }),
    caches: [".next"],
    page: "app/page.tsx",
  },
  sveltekit: {
    dir: D("sveltekit"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "dev", "--port", String(port), "--strictPort", ...(host ? ["--host"] : [])],
    build: [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "build"],
    serve: (port) => ({ cmd: [process.execPath, "build/index.js"], env: { PORT: String(port), HOST: "0.0.0.0" } }),
    caches: [".svelte-kit", "node_modules/.vite", "build"],
    page: "src/routes/+page.svelte",
  },
  nuxt: {
    dir: D("nuxt"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "dev", "--port", String(port), ...(host ? ["--host", "0.0.0.0"] : [])],
    build: [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "build"],
    serve: (port) => ({ cmd: [process.execPath, ".output/server/index.mjs"], env: { PORT: String(port), HOST: "0.0.0.0" } }),
    caches: [".nuxt", ".output", "node_modules/.cache", "node_modules/.vite"],
    page: "app/pages/index.vue",
  },
  solidstart: {
    dir: D("solidstart"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("solidstart"), "vite"), "dev", "--port", String(port), "--strictPort", ...(host ? ["--host"] : [])],
    build: [process.execPath, "--bun", bin(D("solidstart"), "vite"), "build"],
    // SolidStart 2 builds a fetch handler (no server of its own without a Nitro preset): served by Bun.serve
    serve: (port) => ({ cmd: [process.execPath, join(import.meta.dir, "solidstart/serve.ts")], env: { PORT: String(port) } }),
    caches: ["node_modules/.vite", ".output", ".solid", "dist"],
    page: "src/routes/index.tsx",
  },
};

export const env = { ...process.env, NUXT_TELEMETRY_DISABLED: "1", NEXT_TELEMETRY_DISABLED: "1", BROWSER: "none" };

/** Starts `cmd` in a process group of its own (a dev server's workers stop with it). */
export function start(cmd: string[], cwd: string) {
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

