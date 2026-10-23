#!/usr/bin/env bun
// fk CLI — uses only Bun.serve and Bun.build (no Vite, Babel, esbuild...).
import { resolve, relative } from "node:path";

const [command, entry = "index.html", ...rest] = Bun.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? rest[i + 1]! : fallback;
};

switch (command) {
  case "dev": {
    const html = (await import(resolve(entry))).default;
    const server = Bun.serve({
      port: Number(flag("port", "3000")),
      routes: { "/*": html },
      development: { hmr: true, console: true },
    });
    console.log(`\x1b[36mfk\x1b[0m dev → ${server.url}`);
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
      sourcemap: "linked",
      define: { "process.env.NODE_ENV": '"production"' },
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
    console.log(`usage:
  fk dev   [index.html] [--port 3000]   development server with HMR
  fk build [index.html] [--outdir dist] minified production build`);
}
