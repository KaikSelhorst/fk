// fk build --target cloudflare: the Worker, its wrangler.json.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fk } from "../build/plugin";
import { sessionFile } from "../build/routes-scan";
import { serverFiles } from "../build/server-fns";
import { appRoot, deployBase, routesRoot } from "./args";
import { ASSET_NAME, sendAssets, serverAssets } from "./client";
import { scratch } from "./folders";
import { prerenderBuild } from "./prerender";
import { CLOUDFLARE_PLATFORM, stop } from "./report";

/** The Workers runtime fk is tested with: the build writes it, so a deploy behaves as the tests did. */
const COMPATIBILITY_DATE = "2026-11-01";

/** What a Worker may weigh compressed: 3 MB on Workers' free plan, 10 MB on the paid one. */
const WORKER_FREE = 3 * 1024 * 1024;

const WORKER_PAID = 10 * 1024 * 1024;

/** The keys of wrangler.json fk writes, and the bindings it names: an app's own would be overwritten. */
const FK_KEYS = ["main", "assets", "compatibility_date", "compatibility_flags"];

const FK_BINDINGS = ["ASSETS", "FK_ROOMS", "FK_SESSIONS"];

/** JSON with comments and trailing commas (wrangler.jsonc), read as JSON. */
function jsonc(text: string): unknown {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      // a string as it is (an escaped quote in it too)
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") while (i < text.length && text[i] !== "\n") i++;
    else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i === -1) break;
      i++;
    } else {
      // (a trailing comma: the last thing before this bracket, never a string's text)
      if (c === "}" || c === "]") out = out.replace(/,\s*$/, "");
      out += c;
    }
  }
  return JSON.parse(out);
}

/**
 * fk build --target cloudflare: the app as a Cloudflare Worker, in dist/.
 * worker.js (the handler, the static pages' manifest, the Durable Objects of
 * sockets and sessions), assets/ (the client's files and public/, served by
 * Cloudflare, the static pages under /_fk/static/ fetched by the Worker
 * after their middleware), wrangler.json (fk's settings, the app's
 * wrangler.jsonc merged in: its bindings, routes, vars).
 */
export async function workerBuild(server: string, outdir: string, clientDir: string, names: Record<string, string>, t0: number) {
  const root = appRoot(server);
  const at = (p: string) => relative(process.cwd(), p) || ".";
  // sessions in a file: a Worker has no disk
  const sessionPath = sessionFile(join(routesRoot!, "routes"));
  if (sessionPath !== null && /\bsqliteStore\s*\(/.test(readFileSync(sessionPath, "utf8")))
    stop(
      `${at(sessionPath)}: sqliteStore() keeps sessions in a SQLite file, and a Worker has no disk. fk expected, for --target cloudflare, objectStore() (a Durable Object per session, consistent), d1Store("DB") or kvStore("SESSIONS") from fk/routes`,
    );
  // the app's wrangler.jsonc: its bindings, routes and vars, merged into fk's
  const own = ["wrangler.jsonc", "wrangler.json"].map((f) => join(root, f)).find((f) => existsSync(f));
  if (own === undefined && existsSync(join(root, "wrangler.toml")))
    stop(`${at(join(root, "wrangler.toml"))}: fk reads the app's Workers settings from wrangler.jsonc (or wrangler.json), and found wrangler.toml: write it as wrangler.jsonc`);
  let app: Record<string, any> = {};
  if (own !== undefined)
    try {
      app = jsonc(readFileSync(own, "utf8")) as Record<string, any>;
    } catch (e) {
      stop(`${at(own)}: fk expected JSON (comments allowed), and could not read it: ${(e as Error).message}`);
    }
  const taken = FK_KEYS.filter((k) => k in app);
  if (taken.length > 0)
    stop(
      `${at(own!)}: ${taken.join(", ")} ${taken.length === 1 ? "is" : "are"} fk's: fk build --target cloudflare writes ${taken.length === 1 ? "it" : "them"} (the Worker, its assets, the runtime it is tested with). Take ${taken.length === 1 ? "it" : "them"} out; the rest (bindings, routes, vars) is merged in`,
    );
  const bindings = [...(app.durable_objects?.bindings ?? []), ...(app.kv_namespaces ?? []), ...(app.d1_databases ?? []), ...(app.r2_buckets ?? [])].map((b: any) => b.name ?? b.binding);
  const clash = FK_BINDINGS.filter((b) => bindings.includes(b) || (app.vars && b in app.vars));
  if (clash.length > 0) stop(`${at(own!)}: ${clash.join(", ")}: fk's bindings (the assets, the rooms of sockets, the sessions of objectStore()): fk expected the app's under other names`);
  let name: unknown = app.name;
  // (the nearest package.json: the app's, or its repository's)
  let pkg: string | undefined;
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) {
      pkg = join(dir, "package.json");
      break;
    }
    if (dirname(dir) === dir) break;
  }
  if (name === undefined && pkg !== undefined)
    try {
      name = JSON.parse(readFileSync(pkg, "utf8")).name;
    } catch {}
  if (typeof name !== "string" || name === "")
    stop(`the Worker needs a name: fk expected "name" in ${pkg !== undefined ? at(pkg) : "package.json"} (or in wrangler.jsonc), and found none${pkg === undefined ? " (no package.json)" : ""}`);
  // a Worker's name: lowercase letters, digits and dashes (a scope's @ and / dropped)
  const worker = name.replace(/^@[^/]+\//, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 63);

  // the static pages, in the assets (Cloudflare serves them only to the Worker: run_worker_first)
  const staticDir = join(clientDir, "_fk", "static");
  const statics = await prerenderBuild(server, staticDir, names, false);
  const manifest = resolve(staticDir, "manifest.json");
  const hasStatics = existsSync(manifest);
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-worker-")));
  // each static file's ETag, made here from its bytes (Cloudflare's binding gives none): a 304 with no fetch.
  // Weak, as Bun's server sends them. (On workers.dev, Cloudflare drops a Worker's ETag from an HTML answer: a
  // static page is then sent again, ~4 kB in brotli; an endpoint's file keeps its tag)
  if (hasStatics)
    writeFileSync(
      join(temp, "tags.json"),
      JSON.stringify(Object.fromEntries(readdirSync(staticDir).filter((f) => f !== "manifest.json").map((f) => [f, `W/"${Bun.hash(readFileSync(join(staticDir, f))).toString(36)}"`]))),
    );
  const main = join(temp, "worker.ts");
  writeFileSync(
    main,
    [...serverFiles().values()].map((f, i) => `export * as __fn${i} from ${JSON.stringify(f)};\n`).join("") +
      `import handler, * as app from ${JSON.stringify(resolve(server))};
import { worker, rooms, FkSession } from ${JSON.stringify(CLOUDFLARE_PLATFORM)};
${hasStatics ? `import manifest from ${JSON.stringify(manifest)} with { type: "json" };\nimport tags from "./tags.json" with { type: "json" };\n` : ""}export default worker({ handler, app${hasStatics ? `, statics: { manifest, tags, at: ${JSON.stringify(deployBase + "/_fk/static/")} }` : ""} });
// the Durable Objects: a socket's room (one per path), a session of objectStore()
export const FkRoom = rooms(app.routes);
export { FkSession };
`,
  );
  // (a module Bun's bundler refuses for a browser-like target, bun:sqlite, throws: read as a failed build)
  const failed = (e: unknown) => ({ success: false as const, logs: ((e as AggregateError).errors ?? [e]) as BuildMessage[], outputs: [], metafile: undefined });
  const result = await Bun.build({
    entrypoints: [main],
    outdir,
    // workerd: web APIs, node:* with nodejs_compat, cloudflare:* its own
    target: "browser",
    conditions: ["workerd", "worker", "browser"],
    format: "esm",
    minify: true,
    sourcemap: "linked",
    // (an imported file's URL as the browser's bundle has it, under /_fk/: see clientBuild)
    naming: { entry: "worker.[ext]", asset: ASSET_NAME },
    publicPath: deployBase + "/",
    external: ["node:*", "cloudflare:*"],
    metafile: true,
    // (Bun's global renamed where code reads it, not in a string: what is left of it found below; `typeof Bun` checks pass)
    define: { "process.env.NODE_ENV": '"production"', ...names, Bun: "__FK_BUN__" },
    env: "PUBLIC_*",
    plugins: [fk({ ssr: true, root, base: deployBase })],
  }).catch(failed);
  rmSync(temp, { recursive: true, force: true });
  // a load's images, to the assets; a Worker has no disk to read its own copies from
  if (result.success) sendAssets(serverAssets(result, outdir, clientDir), outdir, clientDir);
  rmSync(join(outdir, "_fk"), { recursive: true, force: true });
  if (!result.success) {
    // a module of Bun's (bun:sqlite): named with the file that imports it
    const bun = result.logs.filter((l) => /\bbun:[a-z]+|Bun builtin/.test(l.message));
    if (bun.length > 0)
      stop(
        bun.map((l) => `${l.position?.file ? at(l.position.file) + ": " : ""}${l.message}`).join("\n") +
          `\na Worker does not run Bun: fk expected no bun:* module in the code the server runs (bun:sqlite → D1, Bun.file → R2 or the assets)`,
      );
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  // the server's copies of what its modules import (the CSS and its map, images): the pages ask for the client's, in
  // assets/, and a Worker has no disk to read them from
  for (const n of ["worker.css", "worker.css.map", "_fk"]) rmSync(join(outdir, n), { recursive: true, force: true });
  const file = join(outdir, "worker.js");
  const code = readFileSync(file, "utf8");
  // Bun's own API in the app's code: undefined on Workers
  const used = [...new Set((code.match(/\b__FK_BUN__\.[A-Za-z]+/g) ?? []).map((u) => "Bun" + u.slice(10)))];
  if (used.length > 0) {
    const files: string[] = [];
    const look = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist") continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) look(p);
        else if (/\.[jt]sx?$/.test(e.name) && used.some((u) => readFileSync(p, "utf8").includes(u))) files.push(at(p));
      }
    };
    look(root);
    stop(`the server's code uses ${used.join(", ")}${files.length > 0 ? ` (${files.join(", ")})` : ""}, and a Worker does not run Bun: fk expected web APIs there (fetch, crypto, Response), or Cloudflare's (R2, D1, KV)`);
  }
  if (hasStatics) rmSync(manifest);
  // what a Worker may weigh: its biggest modules named
  const size = Bun.gzipSync(code).length;
  if (size > WORKER_FREE) {
    const meta = result.metafile?.outputs[Object.keys(result.metafile.outputs).find((k) => k.endsWith("worker.js"))!]?.inputs ?? {};
    const big = Object.entries(meta)
      .sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput)
      .slice(0, 3)
      .map(([f, v]) => `${f} ${(v.bytesInOutput / 1024).toFixed(0)} kB`)
      .join(", ");
    const msg = `dist/worker.js is ${(size / 1024 / 1024).toFixed(1)} MB compressed: Workers take 3 MB on the free plan, 10 MB on the paid one (its biggest modules: ${big})`;
    if (size > WORKER_PAID) stop(msg);
    console.warn(`\x1b[33mfk\x1b[0m ${msg}`);
  }
  // the client's files named by their content (under /_fk/), kept by a browser for good; the rest Cloudflare revalidates (its ETags)
  const assetsDir = join(outdir, "assets");
  const headersFile = join(assetsDir, "_headers");
  const rule = `${deployBase}/_fk/*\n  Cache-Control: public, max-age=31536000, immutable\n`;
  writeFileSync(headersFile, existsSync(headersFile) ? readFileSync(headersFile, "utf8").replace(/\n*$/, "\n\n") + rule : rule);
  // a D1's migrations: where the app keeps them (this file is in dist/)
  const d1 = (app.d1_databases ?? []).map((d: any) => ({ ...d, migrations_dir: relative(outdir, join(root, d.migrations_dir ?? "migrations")) }));
  const config = {
    name: worker,
    main: "worker.js",
    compatibility_date: COMPATIBILITY_DATE,
    // node:crypto (sessions), node:async_hooks (locals(), cookies()), process.env from the bindings
    compatibility_flags: ["nodejs_compat"],
    upload_source_maps: true,
    ...app,
    ...(d1.length > 0 ? { d1_databases: d1 } : {}),
    // Cloudflare serves the files; the static pages only to the Worker, after their middleware
    assets: { directory: "assets", binding: "ASSETS", html_handling: "none", not_found_handling: "none", run_worker_first: [`${deployBase}/_fk/static/*`] },
    durable_objects: {
      bindings: [{ name: "FK_ROOMS", class_name: "FkRoom" }, { name: "FK_SESSIONS", class_name: "FkSession" }, ...(app.durable_objects?.bindings ?? [])],
    },
    // fk's classes first, every build the same (a migration once applied stays): the app's own after
    migrations: [{ tag: "fk-1", new_sqlite_classes: ["FkRoom", "FkSession"] }, ...(app.migrations ?? [])],
  };
  writeFileSync(join(outdir, "wrangler.json"), JSON.stringify(config, null, 2) + "\n");
  const count = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(dir, e.name)) : 1), 0);
  console.log(`  ${at(file).padEnd(40)} ${(code.length / 1024).toFixed(2)} kB  (gzip ${(size / 1024).toFixed(2)} kB)`);
  console.log(`  ${(at(assetsDir) + "/").padEnd(40)} ${count(assetsDir)} files`);
  for (const [key, files] of Object.entries(statics)) console.log(`  ${(at(staticDir) + " routes" + (key === "/" ? "/index" : key)).padEnd(40)} ${files.length} ${files[0]!.endsWith(".res") ? "file" : "page"}${files.length === 1 ? "" : "s"}`);
  console.log(`  ${at(join(outdir, "wrangler.json")).padEnd(40)} the Worker "${worker}"${own !== undefined ? `, with ${at(own)}` : ""}`);
  const config_ = at(join(outdir, "wrangler.json"));
  console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: deploy it with wrangler deploy -c ${config_} (run it here: wrangler dev -c ${config_}, on Node)`);
}
