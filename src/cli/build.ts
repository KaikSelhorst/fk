// fk build.
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { covers, rangeOf } from "../build/fonts";
import { fk } from "../build/plugin";
import { appFile, scanRoutes } from "../build/routes-scan";
import { serverFiles } from "../build/server-fns";
import { appRoot, clientOf, compileBuild, deployBase, entry, flag, routesRoot, ssr, staticBuild, target } from "./args";
import { absoluteUrls, ASSET_NAME, builtFonts, clientAssets, clientBuild, compress, entryCSS, fontPreloads, INLINE_CSS, noPrivateKey, sendAssets, serverAssets } from "./client";
import { workerBuild } from "./cloudflare";
import { checkOutdir, hidden, markBuilt, scratch, setAside } from "./folders";
import { generate, routesOrStop } from "./generate";
import { appPlugins } from "./plugins";
import { prerenderBuild, staticSite } from "./prerender";
import { BUN_PLATFORM, stop } from "./report";

/** A file's path from here, to write in a command: `before` it (`./`), quoted if it has a space; as it is on another drive. */
function runnable(file: string, before = ""): string {
  const path = relative(process.cwd(), file);
  const at = isAbsolute(path) || path.startsWith("..") ? path : before + path;
  return /\s/.test(at) ? `"${at}"` : at;
}

/**
 * `fk build server.tsx`: dist/client/ (the client, minified, and public/)
 * and dist/server.js, a server of its own (the handler behind Bun.serve,
 * serving the client's files; PORT and HOST from the environment).
 */
async function buildSSR(server: string, client: string, outdir: string, site?: string) {
  const t0 = performance.now();
  // a static site (fk build --static): the app built aside, rendered into `site`
  if (site !== undefined) {
    checkOutdir(site, appRoot(server));
    setAside(site);
    outdir = scratch(mkdtempSync(join(tmpdir(), "fk-static-")));
  } else {
    checkOutdir(outdir, appRoot(server));
    setAside(outdir);
  }
  // the client's files: Bun's server sends dist/client; for Workers, Cloudflare serves dist/assets (under the deploy base)
  const clientDir = target === "cloudflare" ? join(outdir, "assets", deployBase) : join(outdir, "client");
  const built = await clientBuild(client, true, clientDir, appRoot(server), undefined, true, server);
  if (!built.success) {
    for (const log of built.logs) console.error(log);
    process.exit(1);
  }
  // its stylesheets' fonts as files, each family's fallback fitted (before the pages read their CSS)
  const fonts = builtFonts(built.outputs, clientDir, deployBase);
  // the CSS the pages get. With routes/: each page's head has its own and
  // its layouts' (each route file's chunk has its CSS: written in the page,
  // see routeHead); a navigation fetches the next page's file with its code
  // (each route file's CSS file kept, the entry's with all of it dropped:
  // no page gets the CSS of pages it is not). Without: the entry's, small
  // (INLINE_CSS) written in each page's head, larger linked. Every other
  // CSS file is used by none
  const entry = entryCSS(built, clientDir);
  const assets = clientAssets(built, clientDir);
  const byRoute = entry !== null ? assets.css : {};
  const routed = Object.keys(byRoute).length > 0;
  const files = new Set(routed ? Object.values(assets.cssFile) : []);
  // a font's faces for other scripts (unicode-range without Latin letters: a Chinese font's hundred slices) out of
  // the page's head, in a stylesheet at its body's end: they no longer hold the first paint back (a page of Chinese,
  // Edge, a slow 4G: 1,344 → 300 ms), the Latin face and the fallbacks still in the head (the line's height from the
  // start: no shift). `text` without them, and their stylesheet's URL (none: undefined)
  const lateFaces = (text: string): [string, string | undefined] => {
    const late = (text.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter((f) => rangeOf(f) !== undefined && !covers(rangeOf(f), 0x61));
    if (late.length === 0) return [text, undefined];
    const body = late.join("");
    const name = `late-${Bun.hash(body).toString(36).slice(0, 8)}.css`;
    mkdirSync(join(clientDir, "_fk", "font"), { recursive: true });
    writeFileSync(join(clientDir, "_fk", "font", name), body);
    hashed.push("/_fk/font/" + name);
    let critical = text;
    for (const f of late) critical = critical.replace(f, "");
    return [critical, "/_fk/font/" + name];
  };
  const full = entry === null || routed ? null : readFileSync(join(clientDir, entry), "utf8");
  // the hashed files the server sends as immutable (filled below, its late faces' first)
  const hashed: string[] = [];
  // without routes/: the client's CSS split the same way, its late faces linked at each page's end
  const [text, clientLate] = full === null ? [null, undefined] : lateFaces(full);
  const inline = text !== null && Bun.gzipSync(text).length <= INLINE_CSS ? text : null;
  let css = inline === null && !routed ? entry : null;
  // (what is left past INLINE_CSS, once its late faces are out: a file of its own, linked in the head)
  if (css !== null && clientLate !== undefined) {
    css = `/_fk/font/critical-${Bun.hash(text!).toString(36).slice(0, 8)}.css`;
    writeFileSync(join(clientDir, css.slice(1)), text!);
    hashed.push(css);
  }
  const outputs = built.outputs.filter((o) => {
    const u = "/" + relative(clientDir, o.path).replaceAll("\\", "/");
    if (o.kind !== "asset" || !o.path.endsWith(".css") || u === css || files.has(u)) return true;
    rmSync(o.path, { force: true });
    return false;
  });
  // the built files, each named by its content (the entry too): the server
  // sends them as immutable; public/'s, named by you, are revalidated
  hashed.push(...outputs.map((o) => "/" + relative(clientDir, o.path).replaceAll("\\", "/")), ...fonts);
  // each page's fonts, fetched with it: its routes' CSS's (or the app's, without routes/)
  const routeFonts = Object.fromEntries(Object.entries(byRoute).map(([id, text]) => [id, fontPreloads(text)]).filter(([, l]) => l !== ""));
  // a route file's CSS past INLINE_CSS (a font's hundreds of @font-face, a large Tailwind): linked to its file, kept by the
  // browser for every page, as an app without routes/ links its own; the smaller written in the page as before.
  // Its faces for other scripts at the body's end (lateFaces); a route file's own CSS file keeps every face, for a
  // navigation to its page
  const routeLate: Record<string, string> = {};
  for (const [id, text] of Object.entries(byRoute)) {
    const [critical, late] = lateFaces(text);
    if (late === undefined) continue;
    routeLate[id] = deployBase + late;
    byRoute[id] = critical;
  }
  // (what a page will have written in it: its relative URLs made absolute, read from its own address otherwise)
  for (const [id, text] of Object.entries(byRoute)) byRoute[id] = absoluteUrls(text, deployBase);
  const routeLinks: Record<string, string> = {};
  for (const [id, text] of Object.entries(byRoute))
    if (assets.cssFile[id] !== undefined && Bun.gzipSync(text).length > INLINE_CSS) {
      // (its own file, unless its faces for other scripts were taken out: then what is left, a file of its own)
      let file = assets.cssFile[id]!;
      if (routeLate[id] !== undefined) {
        file = `/_fk/font/critical-${Bun.hash(text).toString(36).slice(0, 8)}.css`;
        writeFileSync(join(clientDir, file.slice(1)), text);
        hashed.push(file);
      }
      routeLinks[id] = deployBase + file;
      delete byRoute[id];
    }
  const appFonts = routed ? "" : fontPreloads(inline ?? text ?? "");
  // the entry's script (a CSS file imported by the client is an entry too)
  const entryURL = hashed[outputs.findIndex((o) => o.kind === "entry-point" && o.path.endsWith(".js"))]!;
  // what the server's pages name: the client's script, and its CSS (none: the page links none)
  // (the URLs a page names: under the deploy base; the files' own names, for the server to find them, without)
  const at = (u: string) => deployBase + u;
  const atAll = <T extends string | string[]>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Array.isArray(v) ? v.map(at) : at(v as string)]));
  // an endpoint written once (paths = prerender()): its file sent by the server; none, and that code is not in it
  const scanned = routesRoot !== null ? scanRoutes(join(routesRoot, "routes"), () => {}) : [];
  const endpointFiles = scanned.some((r) => r.kind === "endpoint" && r.paths);
  // an app with a socket: Bun's side of them in its server (the others carry none)
  const socketApp = scanned.some((r) => r.socket);
  const names = {
    "process.env.FK_BASE": JSON.stringify(deployBase),
    "process.env.FK_ENDPOINT_FILES": endpointFiles ? '"1"' : '"0"',
    // no routes/i18n.ts: the code for locales is not in the server (sitemap()'s alternates)
    "process.env.FK_LOCALES": routesRoot !== null && appFile(join(routesRoot, "routes"), "i18n") !== null ? '"1"' : '"0"',
    // the server's (the builds that render it set "1"): an error a developer reads in full in fk dev and in a build, short in a server
    "process.env.FK_BUILD": '"0"',
    "process.env.FK_CLIENT": JSON.stringify(at(entryURL)),
    "process.env.FK_CLIENT_CSS": JSON.stringify(css === null ? "" : at(css)),
    "process.env.FK_ROUTE_CSS": JSON.stringify(JSON.stringify(byRoute)),
    "process.env.FK_ROUTE_CSS_FILE": JSON.stringify(JSON.stringify(routed ? atAll(assets.cssFile) : {})),
    // the scripts each page fetches side by side: the entry's, and its routes' (routeHead)
    "process.env.FK_CLIENT_PRELOAD": JSON.stringify(appFonts + assets.entry.map((u) => `<link rel="preload" as="script" crossorigin href="${at(u)}">`).join("")),
    // each route's faces for other scripts, a stylesheet at the body's end, by its id; none: "" (no code for them)
    "process.env.FK_ROUTE_LATE": JSON.stringify(Object.keys(routeLate).length > 0 ? JSON.stringify(routeLate) : ""),
    // without routes/: the client's faces for other scripts, a stylesheet at each page's end; none: ""
    "process.env.FK_CLIENT_LATE": JSON.stringify(clientLate === undefined ? "" : at(clientLate)),
    // each route's stylesheet linked, by its id (its CSS past INLINE_CSS); none: "" (and routeHead has no code for them)
    "process.env.FK_ROUTE_CSS_LINK": JSON.stringify(Object.keys(routeLinks).length > 0 ? JSON.stringify(routeLinks) : ""),
    // each route's fonts' preloads, by its id; none: "" (and routeHead has no code for them)
    "process.env.FK_ROUTE_FONTS": JSON.stringify(Object.keys(routeFonts).length > 0 ? JSON.stringify(routeFonts) : ""),
    "process.env.FK_ROUTE_JS": JSON.stringify(JSON.stringify(atAll(assets.js))),
    // each locale's messages' scripts: a page fetches its own with the entry, not after it
    "process.env.FK_LOCALE_JS": JSON.stringify(JSON.stringify(atAll(assets.locales))),
    // (a "</style" in it would end the element: escaped, as CSS reads it the same)
    "process.env.FK_CLIENT_STYLE": JSON.stringify(inline === null ? "" : absoluteUrls(inline, deployBase).replace(/<\/style/gi, "<\\/style")),
  };
  const pub = join(appRoot(server), "public");
  if (existsSync(pub))
    try {
      // a link's file or folder copied in its place: a link would name this machine's path (another one,
      // a Docker image, has none there), and the server would send a linked folder's files and not a linked file
      cpSync(pub, clientDir, { recursive: true, dereference: true, filter: (from) => !hidden(relative(pub, from)) });
    } catch (e) {
      const at = (e as { path?: string }).path;
      if ((e as { code?: string }).code !== "ENOENT" || at === undefined || !lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) throw e;
      stop(`public/${relative(pub, at).replaceAll("\\", "/")}: a link to ${readlinkSync(at)}, and fk found nothing there (the build copies what a link names): point it at a file or a folder, or remove it`);
    }
  if (site !== undefined) {
    try {
      await staticSite(server, site, names, clientDir, t0);
    } finally {
      rmSync(outdir, { recursive: true, force: true });
    }
    return;
  }
  // a Worker: Cloudflare compresses what it serves
  if (target === "cloudflare") return workerBuild(server, outdir, clientDir, names, t0);
  // compressed while the server builds (it finds the copies when it starts)
  const compressing = compress(clientDir);
  const temp = scratch(mkdtempSync(join(tmpdir(), "fk-build-")));
  const main = join(temp, "server.ts");
  const bundle = () => {
    writeFileSync(
      main,
      // the modules with server functions the client calls: each registers them
      // (exported: a bundle keeps them where a package says it has no side effects)
      [...serverFiles().values()].map((f, i) => `export * as __fn${i} from ${JSON.stringify(f)};\n`).join("") +
        `import handler, * as app from ${JSON.stringify(resolve(server))};
import { serve${socketApp ? ", sockets" : ""} } from ${JSON.stringify(BUN_PLATFORM)};
serve({ handler, app, root: import.meta.dir, hashed: ${JSON.stringify(hashed)}${socketApp ? ", sockets" : ""} });
`,
    );
    return Bun.build({
      entrypoints: [main],
      outdir,
      target: "bun",
      minify: true,
      sourcemap: "linked",
      naming: { entry: "server.[ext]", asset: ASSET_NAME },
      publicPath: deployBase + "/",
      // which files its code imports (see serverAssets)
      metafile: true,
      define: { "process.env.NODE_ENV": '"production"', ...names },
      // the PUBLIC_ variables as the browser's bundle has them (written in at the
      // build), so a page and its hydration agree; the others read when it runs
      env: "PUBLIC_*",
      plugins: [fk({ ssr: true, root: appRoot(server), base: deployBase })],
    });
  };
  let result = await bundle();
  // a load's images, sent with the client's files: with one, the server is built again, naming it among the immutable
  const sent = result.success ? serverAssets(result, outdir, clientDir) : [];
  if (sent.length > 0) {
    hashed.push(...sent.map((n) => "/" + n));
    result = await bundle();
  }
  rmSync(temp, { recursive: true, force: true });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  // the server's copies of what its modules import (the CSS and its map, images): the pages ask for the client's
  // (a file the client does not have, imported by the server's code alone, stays: that code may read it)
  const serverOut = result.outputs.filter((o) => {
    if (!/\.css(\.map)?$/.test(o.path) && !(o.kind === "asset" && existsSync(join(clientDir, relative(outdir, o.path))))) return true;
    rmSync(o.path, { force: true });
    return false;
  });
  await compress(clientDir, sendAssets(sent, outdir, clientDir));
  const statics = routesRoot !== null ? await prerenderBuild(server, join(outdir, "static"), names) : {};
  const gzipped = await compressing;
  for (const out of [...outputs, ...serverOut]) {
    if (out.kind === "sourcemap") continue;
    const gz = gzipped.get(resolve(out.path)) ?? Bun.gzipSync(await out.arrayBuffer()).length;
    console.log(`  ${relative(process.cwd(), out.path).padEnd(40)} ${(out.size / 1024).toFixed(2)} kB  (gzip ${(gz / 1024).toFixed(2)} kB)`);
  }
  // each route's static pages: how many, and their size (each, on average) as written and in brotli
  for (const [key, files] of Object.entries(statics)) {
    const at = (f: string) => join(outdir, "static", f);
    const raw = files.reduce((sum, f) => sum + statSync(at(f)).size, 0) / files.length;
    const br = files.reduce((sum, f) => sum + statSync(existsSync(at(f) + ".br") ? at(f) + ".br" : at(f)).size, 0) / files.length;
    const label = `${relative(process.cwd(), join(outdir, "static"))} routes${key === "/" ? "/index" : key}`;
    console.log(`  ${label.padEnd(40)} ${(raw / 1024).toFixed(2)} kB  (br ${(br / 1024).toFixed(2)} kB)  ${files.length} ${files[0]!.endsWith(".res") ? "file" : "page"}${files.length === 1 ? "" : "s"}${files.length > 1 ? ", each" : ""}`);
  }
  if (compileBuild) {
    // the server compiled ahead of time with Bun's runtime, the client's files and the static pages
    // in it (read beside the server as before: its folder is inside the executable); its .env read
    // where it runs, as bun dist/server.js reads it
    const assets = ["client", "static"].map((d) => join(outdir, d)).filter((d) => existsSync(d));
    const made = await Bun.build({ entrypoints: [join(outdir, "server.js")], compile: { aot: true, outfile: join(outdir, "server"), assets, autoloadDotenv: true }, throw: false });
    if (!made.success) {
      for (const log of made.logs) console.error(log);
      process.exit(1);
    }
    // (as Bun named it: server.exe on Windows)
    const exe = made.outputs[0]!.path;
    console.log(`  ${relative(process.cwd(), exe).padEnd(40)} ${(statSync(exe).size / 1024 / 1024).toFixed(1)} MB  (the server, its client and Bun's runtime)`);
    console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: run it with ${runnable(exe, "./")} (the one file to deploy)`);
    return;
  }
  console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms: run it with bun ${runnable(join(outdir, "server.js"))}`);
}

/** fk build: an app of routes/, a server entry, or a page. */
export async function build(): Promise<void> {
  const outdir = flag("outdir", "dist");
  if (routesRoot !== null) {
    const files = routesOrStop(() => generate(routesRoot!, true));
    await buildSSR(files.server, files.client, outdir, staticBuild ? outdir : undefined);
    return;
  }
  if (ssr) {
    await buildSSR(entry, clientOf(entry), outdir);
    return;
  }
  const t0 = performance.now();
  // the same folder rules as with a server: never the app's, emptied (the last build's chunks gone)
  checkOutdir(outdir, dirname(resolve(entry)));
  setAside(outdir);
  const result = await Bun.build({
    entrypoints: [entry],
    outdir,
    target: "browser",
    minify: true,
    // a dynamic import() (lazy components) becomes its own chunk
    splitting: true,
    // none: a map beside the files would serve the build machine's paths and the code unminified (see clientBuild)
    sourcemap: "none",
    metafile: true,
    define: { "process.env.NODE_ENV": '"production"', "process.env.FK_BROWSER": '"1"' },
    env: "PUBLIC_*",
    plugins: [fk(), ...(await appPlugins(dirname(resolve(entry)), true))],
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  await noPrivateKey(result);
  // the fonts its stylesheets carry, files beside it (any static host serves them)
  builtFonts(result.outputs, outdir, "");
  // what it wrote, for the next build to empty (and GitHub Pages runs no Jekyll)
  markBuilt(outdir);
  for (const out of result.outputs) {
    const size = out.size;
    const gz = Bun.gzipSync(await out.arrayBuffer()).length;
    console.log(`  ${relative(process.cwd(), out.path).padEnd(40)} ${(size / 1024).toFixed(2)} kB  (gzip ${(gz / 1024).toFixed(2)} kB)`);
  }
  console.log(`\x1b[36mfk\x1b[0m build in ${(performance.now() - t0).toFixed(0)}ms`);
}
