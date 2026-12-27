// Static pages at build time: the built server run once to render them.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fk } from "../build/plugin";
import { appFile, scanRoutes, sessionFile } from "../build/routes-scan";
import { serverFiles } from "../build/server-fns";
import { appRoot, deployBase, routesRoot } from "./args";
import { ASSET_NAME, compressPages, sendAssets, serverAssets } from "./client";
import { markBuilt, scratch } from "./folders";
import { stop } from "./report";

/**
 * fk build --static: the app as a folder of files any static host serves
 * (GitHub Pages, Netlify, S3), no server running. Every page is a file
 * (`docs/x.html`; one with parameters, each path of its list), each route's
 * data the file a navigation asks for (`docs/x/__fk/2.json`, see dataPath),
 * the error page `404.html`, the client's files beside them (no compressed
 * copies: a host compresses itself). What needs a server is an error that
 * names it; what a static host drops (headers, cookies) a warning.
 */
/**
 * A script the build runs once, on Bun, with the app's server code (the static
 * site's, the pages prerender() names): `outdir`/`name`.js. An error: its logs,
 * and the build stops.
 */
async function buildToRun(entry: string, outdir: string, name: string, names: Record<string, string>, server: string): Promise<Bun.BuildOutput> {
  const built = await Bun.build({
    entrypoints: [entry],
    outdir,
    target: "bun",
    // (an imported file's URL as the browser's bundle has it: see clientBuild)
    naming: { entry: name + ".[ext]", asset: ASSET_NAME },
    publicPath: deployBase + "/",
    // which files its code imports (see serverAssets)
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"', ...names, "process.env.FK_BUILD": '"1"' },
    env: "PUBLIC_*",
    plugins: [fk({ ssr: true, root: appRoot(server), base: deployBase })],
  });
  if (!built.success) {
    for (const log of built.logs) console.error(log);
    process.exit(1);
  }
  return built;
}

export async function staticSite(server: string, out: string, names: Record<string, string>, clientDir: string, t0: number) {
  const root = join(routesRoot!, "routes");
  const routes = scanRoutes(root, () => {});
  const at = (f: string) => relative(process.cwd(), f);
  const problems: string[] = [];
  // an endpoint's GET is written as a file (prerenderEndpoints); WebSockets need a server
  for (const r of routes.filter((r) => r.kind === "endpoint" && r.socket))
    problems.push(`${at(r.file)}: WebSockets answer requests, and a static site has no server to run them`);
  for (const f of serverFiles().keys()) problems.push(`${f}: server functions run on a server, and a static site has none: call an API of your own, or deploy where Bun runs (fk build, then bun dist/server.js)`);
  const session = sessionFile(root);
  if (session !== null) problems.push(`${at(session)}: sessions are kept by a server, and a static site has none`);
  if (problems.length > 0) stop(`fk build --static: what needs a server:\n  ${problems.join("\n  ")}\nfk expected an app whose every page is known when it builds; build it for a server instead (fk build, then bun dist/server.js)`);
  if (appFile(root, "i18n") !== null)
    console.warn(`\x1b[33mfk\x1b[0m fk build --static: each locale's pages are files under its prefix; the root shows the default locale (a static host cannot send a reader to theirs: a link to alternate() can)`);
  // beside the generated server: fk/routes found from the app, one module for both
  const entry = scratch(join(dirname(server), "static.ts"));
  writeFileSync(
    entry,
    `// written by fk build --static (do not edit): every page and its data, as files
import { answer, routes } from "./server.ts";
import { prerenderEndpoints, prerenderPages } from "fk/internal/routes";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
const out = resolve(process.env.FK_SITE!);
const write = (path: string, body: string | Uint8Array) => {
  const to = join(out, path);
  // (a page's path from data: never a file out of the site's folder)
  if (!to.startsWith(out + sep)) throw new Error("fk build --static: fk expected a file under " + out + " and found " + to + ": not written");
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, body);
};
// a path's file, as a host finds it: it decodes the URL's path first (/posts/c%2B%2B is the file posts/c++.html)
const fileOf = (path: string) =>
  path
    .split("/")
    .filter((s) => s !== "")
    .map((s) => {
      const name = decodeURIComponent(s);
      if (name.includes("/") || name.includes("\\\\") || name === "." || name === "..")
        throw new Error("fk build --static: " + path + ": a parameter's value " + JSON.stringify(name) + " cannot be a file's name (a host reads a / in it as a folder): fk expected none in it; take it out of prerender()'s list, or use a [...rest] parameter");
      return name;
    })
    .join("/");
// what fk's own answer has; any other header is the app's, which a static host drops
const OWN = new Set(["content-type", "content-length", "vary", "cache-control", "etag", "set-cookie"]);
try {
  const pages = await prerenderPages(routes, answer, true);
  let data = 0;
  let redirects = 0;
  const headers = new Set<string>();
  for (const p of pages) {
    if (p.redirect !== undefined) redirects++;
    const file = fileOf(p.path);
    write(file === "" ? "index.html" : file + ".html", p.html);
    for (const [key, json] of p.data) {
      write((file === "" ? "" : file + "/") + "__fk/" + key.slice(0, key.indexOf(" ")) + ".json", json);
      data++;
    }
    for (const [h] of p.headers) if (!OWN.has(h) && !h.startsWith("x-fk-")) headers.add(h);
  }
  // each endpoint's GET a file at its path (a sitemap's pages() knows the pages by now)
  const files = await prerenderEndpoints(routes, answer);
  for (const f of files) write(fileOf(f.path), f.body);
  // any other path: the error page (a 404), as GitHub Pages and Netlify send it
  const missing = await answer(new Request("http://localhost/__fk/not-found", { headers: { host: "localhost", accept: "text/html" } }));
  write("404.html", await missing.text());
  console.log(JSON.stringify({ pages: pages.length - redirects, redirects, data, files: files.map((f) => fileOf(f.path)), headers: [...headers] }));
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
`,
  );
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-site-")));
  try {
    // (emptied by setAside: its own folder stays, a link or a mounted volume)
    mkdirSync(out, { recursive: true });
    const built = await buildToRun(entry, temp, "static", names, server);
    // (a load's images: with the client's files, copied into the site below)
    sendAssets(serverAssets(built, temp, clientDir), temp, clientDir);
    const run = Bun.spawnSync([process.execPath, join(temp, "static.js")], {
      env: { ...process.env, NODE_ENV: "production", FK_SITE: resolve(out), FK_STATIC: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (run.exitCode !== 0) stop(`fk build --static: the site could not be written: ${run.stderr.toString().trim()}`);
    const made = JSON.parse(run.stdout.toString().trim().split("\n").pop()!) as { pages: number; redirects: number; data: number; files: string[]; headers: string[] };
    if (made.headers.length > 0)
      console.warn(`\x1b[33mfk\x1b[0m fk build --static: the pages' answers have headers of the app's (${made.headers.join(", ")}): a static host sends none of them (Netlify and Cloudflare Pages take a _headers file; GitHub Pages, none)`);
    // the client's files and public/'s, as they are: the host compresses them
    for (const e of readdirSync(clientDir, { recursive: true, withFileTypes: true })) {
      if (!e.isFile() || /\.(br|gz|map)$/.test(e.name)) continue;
      const from = join(e.parentPath, e.name);
      const to = join(out, relative(clientDir, from));
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to);
    }
    // GitHub Pages' Jekyll leaves out folders that begin with _ (__fk/): off; it lists what fk wrote
    markBuilt(out);
    console.log(`  ${at(out)}/  ${made.pages} page${made.pages === 1 ? "" : "s"}, ${made.data} data file${made.data === 1 ? "" : "s"}${made.redirects > 0 ? `, ${made.redirects} redirect${made.redirects === 1 ? "" : "s"}` : ""}${made.files.length > 0 ? `, ${made.files.join(", ")}` : ""}, 404.html`);
    console.log(`\x1b[36mfk\x1b[0m build --static in ${(performance.now() - t0).toFixed(0)}ms: ${at(out)}/ for any static host${deployBase === "" ? "" : `, served under ${deployBase}/`}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
    rmSync(entry, { force: true });
  }
}

/**
 * The static pages (prerender() in a route file): the app built as for its
 * server, run once, each page rendered as a request and written into `out`
 * with its loads' data. Gives how many; a failure (a guard, a page that does
 * not answer 200, a list that does not fit the route) stops the build.
 */
export async function prerenderBuild(server: string, out: string, names: Record<string, string>, compressed = true): Promise<Record<string, string[]>> {
  if (!scanRoutes(join(routesRoot!, "routes"), () => {}).some((r) => r.paths)) return {};
  // beside the generated server: fk/routes found from the app, one module for both
  const entry = scratch(join(dirname(server), "prerender.ts"));
  writeFileSync(
    entry,
    `// written by fk build (do not edit): the static pages, rendered once
import { answer, routes } from "./server.ts";
import { pathKey, prerenderEndpoints, prerenderPages } from "fk/internal/routes";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const out = process.env.FK_STATIC!;
try {
  const pages = await prerenderPages(routes, answer);
  mkdirSync(out, { recursive: true });
  const m: { pages: Record<string, string>; data: Record<string, string>; files: Record<string, [string, Record<string, string>]> } = { pages: {}, data: {}, files: {} };
  // each route's pages, for the build's summary
  const byRoute: Record<string, string[]> = {};
  let n = 0;
  for (const p of pages) {
    // (by the path's one form: the browser's /tags/c++ is href()'s /tags/c%2B%2B)
    const page = (m.pages[pathKey(p.path)] = n++ + ".html");
    writeFileSync(join(out, page), p.html);
    (byRoute[p.route] ??= []).push(page);
    // a layout's data is the same for the pages under its folder: once
    for (const [k, json] of p.data) {
      const key = k.slice(0, k.indexOf(" ") + 1) + pathKey(k.slice(k.indexOf(" ") + 1));
      if (m.data[key] === undefined) writeFileSync(join(out, (m.data[key] = n++ + ".json")), json);
    }
  }
  // the endpoints written once (paths = prerender()), after the pages: a sitemap's pages() knows them
  for (const f of await prerenderEndpoints(routes, answer, false)) {
    const file = n++ + ".res";
    writeFileSync(join(out, file), f.body);
    m.files[pathKey(f.path)] = [file, Object.fromEntries(f.headers)];
    (byRoute[f.route] ??= []).push(file);
  }
  writeFileSync(join(out, "manifest.json"), JSON.stringify(m));
  console.log(JSON.stringify(byRoute));
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
`,
  );
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-prerender-")));
  try {
    await buildToRun(entry, temp, "prerender", names, server);
    // its own process: the app's modules (a database, timers) end with it
    const run = Bun.spawnSync([process.execPath, join(temp, "prerender.js")], {
      env: { ...process.env, NODE_ENV: "production", FK_STATIC: resolve(out) },
      stdout: "pipe",
      stderr: "pipe",
    });
    if (run.exitCode !== 0) {
      console.error(`\x1b[31mfk\x1b[0m a static page could not be written: ${run.stderr.toString().trim()}`);
      process.exit(1);
    }
    // compressed (a page of 19 kB: 0.8 kB in brotli), unless the platform does it
    if (compressed) await compressPages(out);
    return JSON.parse(run.stdout.toString().trim().split("\n").pop()!);
  } finally {
    rmSync(temp, { recursive: true, force: true });
    rmSync(entry, { force: true });
  }
}
