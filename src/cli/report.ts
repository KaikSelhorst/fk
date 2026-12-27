// What stops fk, said in its terminal, and how it is used. Where fk's own files are.
import { resolve } from "node:path";

/** fk check is running: what would stop fk is one of its problems (see check). (Declared before any code that may stop.) */
let checking = false;
/** fk check starts, or is done. */
export const setChecking = (on: boolean): void => {
  checking = on;
};

export class Stopped extends Error {}

// in development: the plugin with hot components (see src/dev/hot.ts)
/** The fk command's own file: fk runs itself again with it. */
export const CLI = resolve(import.meta.dir, "../../bin/fk.ts");
export const PLUGIN = resolve(import.meta.dir, "../build/dev-plugin.ts");

export const USAGE = `usage:
  fk dev   [index.html] [--port 3000] [--host]   development server with hot components
                                                 (--host: reachable from the network, not only this machine)
  fk build [index.html] [--outdir dist]          minified production build

  with a routes/ folder (file-based routing, fk/routes), in that folder or
  given as the entry; fk writes the server and the client into .fk/:
  fk dev   [folder] [--port 3000] [--host]       pages rendered on the server, hot components
  fk build [folder] [--outdir dist]              dist/server.js (run it: bun dist/server.js) and dist/client/
  fk build [folder] --static [--base /repo/]     dist/: a folder of files for any static host (GitHub Pages),
                                                 no server; --base: the path the site is served under
  fk build [folder] --compile                    dist/server: the server as one executable, its client in it
                                                 (starts ~3× faster; run it: ./dist/server)
  fk build [folder] --target cloudflare          dist/: a Cloudflare Worker (worker.js, assets/, wrangler.json);
                                                 deploy it: wrangler deploy -c dist/wrangler.json

  with a server entry (a .tsx/.ts module whose default export is the
  request handler, renderToResponse from fk/server), the app is rendered
  on the server and hydrated in the browser:
  fk dev   server.tsx [--client client.tsx] [--port 3000] [--host]
                                                 hot components; the app's modules load again in place
  fk build server.tsx [--client client.tsx] [--outdir dist]
                                                 dist/server.js (run it: bun dist/server.js) and dist/client/

  what is wrong, found without running the app (after an edit, in CI, by an assistant):
  fk check [folder | server.tsx | index.html] [--json]
                                                 the build's errors and warnings and other frameworks' habits
                                                 (useState, "use client", <Show>), each at its file and line
                                                 with the fix; exits 1 on an error. --json: as JSON

  with locales (routes/i18n.ts, messages/<locale>.ts), for translators:
  fk messages export                             translations/<locale>.json: each locale's messages as text
  fk messages import translations/pt.json        its texts written back into messages/pt.ts`;

/** fk dev's server process could not listen: its parent (fk dev itself) stops too, instead of waiting for a save. */
export const NO_SERVER = 3;

/** fk dev's server process asking to be started again (a module Bun's loader keeps failed: see serveSSR's update). */
export const RESTART = 4;

/** Bun.serve's failure to listen, said as what fk tried; the process exits (NO_SERVER: see above). */
export function cannotListen(e: unknown, port: number, host: string): never {
  const inUse = (e as { code?: string }).code === "EADDRINUSE";
  console.error(
    `\x1b[31mfk\x1b[0m ${inUse ? `port ${port} is in use: another server listens there (another fk dev?). Stop it, or give another port: fk dev --port ${port + 1}` : `fk could not listen on ${host}:${port}: ${(e as Error).message}`}`,
  );
  process.exit(NO_SERVER);
}

/** A command written wrong (an unknown option, a value missing): what is wrong, then how fk is used. */
export function fail(message: string): never {
  console.error(`\x1b[31mfk\x1b[0m ${message}\n${USAGE}`);
  process.exit(1);
}

/** Anything else that stops fk (a folder, a file, a config, the build): what fk expected, what it found and the fix, without the usage (the command was right). */
export function stop(message: string): never {
  // (fk check: one of its problems, in its list)
  if (checking) throw new Stopped(message);
  console.error(`\x1b[31mfk\x1b[0m ${message}`);
  process.exit(1);
}

// the server a build writes for Bun (dist/server.js imports it)
export const BUN_PLATFORM = resolve(import.meta.dir, "../platform/bun.ts");

/** fk's module for Workers (src/platform/cloudflare.ts), imported by the Worker's entry. */
export const CLOUDFLARE_PLATFORM = resolve(import.meta.dir, "../platform/cloudflare.ts");
