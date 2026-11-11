// The development servers compared (see run.ts and hmr.ts): the same small
// app in each, run with Bun (`bun --bun`: no Node here).
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

export interface Framework {
  dir: string;
  /** the dev server's command; `host`: reachable from other machines (a browser on the Windows side) */
  dev: (port: number, host?: boolean) => string[];
  build: string[];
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
    build: [process.execPath, join(ROOT, "bin/fk.ts"), "build", "--outdir", "/tmp/fk-dev-bench-dist"],
    caches: [".fk"],
    page: "routes/index.tsx",
  },
  next: {
    dir: D("next"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("next"), "next"), "dev", "--port", String(port), ...(host ? ["-H", "0.0.0.0"] : [])],
    build: [process.execPath, "--bun", bin(D("next"), "next"), "build"],
    caches: [".next"],
    page: "app/page.tsx",
  },
  sveltekit: {
    dir: D("sveltekit"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "dev", "--port", String(port), "--strictPort", ...(host ? ["--host"] : [])],
    build: [process.execPath, "--bun", bin(D("sveltekit"), "vite"), "build"],
    caches: [".svelte-kit", "node_modules/.vite", "build"],
    page: "src/routes/+page.svelte",
  },
  nuxt: {
    dir: D("nuxt"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "dev", "--port", String(port), ...(host ? ["--host", "0.0.0.0"] : [])],
    build: [process.execPath, "--bun", bin(D("nuxt"), "nuxt"), "build"],
    caches: [".nuxt", ".output", "node_modules/.cache", "node_modules/.vite"],
    page: "app/pages/index.vue",
  },
  solidstart: {
    dir: D("solidstart"),
    dev: (port, host) => [process.execPath, "--bun", bin(D("solidstart"), "vite"), "dev", "--port", String(port), "--strictPort", ...(host ? ["--host"] : [])],
    build: [process.execPath, "--bun", bin(D("solidstart"), "vite"), "build"],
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

