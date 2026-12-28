// The client's build, and its files as the server sends them: styles, fonts,
// compressed copies.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip as gzipCb } from "node:zlib";
import { covers, cssImages, fitFonts, rangeOf } from "../build/fonts";
import { COMPRESSIBLE } from "../platform/bun";
import { fk, MEDIA } from "../build/plugin";
import { scanRoutes } from "../build/routes-scan";
import { deployBase, routesRoot, staticBuild, target } from "./args";
import { guards } from "./generate";
import { appPlugins, noted } from "./plugins";
import { stop } from "./report";

const brotli = promisify(brotliCompress);

export const gzip = promisify(gzipCb);

/**
 * A built asset's name (an imported image), the same in the browser's bundle and in every build of
 * the server's code: its URL is one. (for Workers, under /_fk/: one rule of its _headers makes them
 * immutable, as Bun's server sends them)
 */
export const ASSET_NAME = target === "cloudflare" ? "_fk/[name]-[hash].[ext]" : "[name]-[hash].[ext]";

/** The client's bundle, named as renderToResponse refers to it (`/<name>.js`). */
// (split: by export, production's own, see src/build/split.ts; fk check builds without it: it finds nothing of the app's, 110 of 370 ms for the docs)
const browserBuild = async (client: string, production: boolean, outdir?: string, root?: string, warn?: (file: string, message: string) => void, split = production, server?: string) => {
  const reads: RegExp[] = [];
  return Bun.build({
    entrypoints: [client],
    outdir,
    // a file the code imports (import logo from "./logo.svg") by its URL from the site's
    // root, the same on any page (Bun's own, "./logo-1a2b.svg", is /docs/a's /docs/logo-1a2b.svg)
    publicPath: deployBase + "/",
    target: "browser",
    minify: production,
    splitting: true,
    // in production none: a map would serve the build machine's paths (its `sources`) and the code unminified
    sourcemap: production ? "none" : "inline",
    // in production every file is named by its content, the entry too: a
    // browser keeps them for good (see buildSSR)
    naming: { entry: production ? ASSET_NAME : "[name].[ext]", chunk: ASSET_NAME, asset: ASSET_NAME },
    // FK_BROWSER: fk's code for the server alone left out of the browser's (see routes.ts' locale())
    define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development"), "process.env.FK_BROWSER": '"1"', "process.env.FK_BASE": JSON.stringify(deployBase), ...(staticBuild ? { "process.env.FK_STATIC": '"1"' } : {}), ...(guards ? {} : { "process.env.FK_UNGUARDED": '"1"' }) },
    // process.env.PUBLIC_NAME written in; any other variable is the plugin's build error
    env: "PUBLIC_*",
    // which CSS file is the entry's (see entryCSS)
    metafile: true,
    // fk's, then the app's own (bunfig.toml's: Tailwind's)
    // (split by export in production: a page loads the exports it imports, see src/build/split.ts)
    plugins: [fk({ routes: routesRoot !== null ? join(routesRoot, "routes") : undefined, server: routesRoot !== null ? undefined : server, root, base: deployBase, split, warn, reads }), ...(await appPlugins(root ?? process.cwd(), true)).map((p) => noted(p, reads))],
  });
};

export const clientBuild = async (...args: Parameters<typeof browserBuild>) => noPrivateKey(await browserBuild(...args));

/** A private key's text (PEM), its newlines as a string writes them or as they are; not the mention of one, with no key after it. */
const PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----(?:\\[nr]|\s)*([A-Za-z0-9+/=]{40})/;

/**
 * The browser's build, stopped when a private key is in it: whatever way it came (a file read as text, a
 * string in the code) and whoever uses it, anyone could read it. Named: the file it is in, and who imports that.
 */
export async function noPrivateKey(built: Bun.BuildOutput): Promise<Bun.BuildOutput> {
  for (const o of built.outputs) {
    if (!o.path.endsWith(".js")) continue;
    const key = PRIVATE_KEY.exec(await o.text())?.[1];
    if (key === undefined) continue;
    const inputs = Object.entries(built.metafile?.inputs ?? {}).map(([f, i]) => ({ file: f.replace(/\?fk-part=\d+$/, ""), imports: i.imports.map((x) => x.path.replace(/\?fk-part=\d+$/, "")) }));
    const from = inputs.find(({ file }) => existsSync(file) && readFileSync(file, "utf8").includes(key))?.file;
    const by = [...new Set(inputs.filter((i) => i.file !== from && i.imports.includes(from ?? "")).map((i) => relative(process.cwd(), resolve(i.file))))];
    stop(
      `${from === undefined ? "the browser's bundle" : relative(process.cwd(), resolve(from))}: a private key is in the browser's code${by.length > 0 ? `, by ${by.join(", ")}` : ""}: anyone could read it. fk expected it in code only the server uses: a load, a server() function, or a module that only they import.`,
    );
  }
  return built;
}

/**
 * The client's CSS, as the page links it: the entry's CSS file, which Bun
 * fills with the CSS of every module the client reaches, those it loads
 * later (a route's) too (one file for the app, as for a page Bun bundles
 * from its HTML). Null without CSS.
 */
export function entryCSS(built: Awaited<ReturnType<typeof clientBuild>>, dir: string): string | null {
  const entry = built.outputs.find((o) => o.kind === "entry-point" && o.path.endsWith(".js"));
  if (entry === undefined) return null;
  // (the metafile names its outputs from the build's folder: "./client-1a2b.js")
  const css = built.metafile?.outputs["./" + relative(dir, entry.path).replaceAll("\\", "/")]?.cssBundle;
  return css === undefined ? null : "/" + relative(dir, resolve(dir, css)).replaceAll("\\", "/");
}

/**
 * The largest stylesheet (gzip) written into each page instead of linked:
 * with the HTML, it arrives in the first round trip (a slow 4G network: the
 * first paint 70 ms sooner), and costs little on each page (Astro inlines
 * under 4 kB too).
 */
export const INLINE_CSS = 4096;

/**
 * What the client's build gives the pages: the scripts the entry imports as
 * it loads (itself first), and with routes/, each route file's (a layout's,
 * a page's) own CSS (its chunk's CSS file, with the CSS of every module the
 * file reaches; escaped for a <style>) and scripts (its chunk and what it
 * imports as it loads, the entry's left out), by its id. The page names
 * them in its head: the browser fetches them side by side, not each after
 * the one importing it. `cssFile`: each route file's CSS file, by its id,
 * for the pages a navigation goes to (their CSS is fetched with their code).
 */
export function clientAssets(built: Awaited<ReturnType<typeof clientBuild>>, dir: string) {
  const outputs = built.metafile?.outputs ?? {};
  const url = (file: string) => "/" + relative(dir, resolve(dir, file)).replaceAll("\\", "/");
  /** A chunk and every chunk it imports as it loads (not those it loads later, import()). */
  const loaded = (file: string, into = new Set<string>()) => {
    if (into.has(file)) return into;
    into.add(file);
    for (const i of outputs[file]?.imports ?? []) if (i.kind === "import-statement") loaded(i.path, into);
    return into;
  };
  const main = built.outputs.find((o) => o.kind === "entry-point" && o.path.endsWith(".js"));
  const entry = main === undefined ? new Set<string>() : loaded("./" + relative(dir, main.path).replaceAll("\\", "/"));
  const css: Record<string, string> = {};
  const cssFile: Record<string, string> = {};
  const js: Record<string, string[]> = {};
  /** each locale's messages, its chunks (messages/<locale>.ts): the page announces its own (see localeHead) */
  const locales: Record<string, string[]> = {};
  if (routesRoot !== null) {
    const routes = scanRoutes(join(routesRoot, "routes"), () => {});
    // .fk/messages/<locale>/<route id>.ts: a route's messages in a locale ("pt 3")
    const messages = join(routesRoot, ".fk", "messages") + sep;
    for (const [file, o] of Object.entries(outputs)) {
      if (o.entryPoint === undefined || !file.endsWith(".js")) continue;
      const source = resolve(o.entryPoint);
      if (source.startsWith(messages)) {
        const [l, id] = relative(messages, source).replace(/\.ts$/, "").split(sep);
        locales[`${l} ${id}`] = [...loaded(file)].filter((f) => !entry.has(f)).map(url);
        continue;
      }
      const r = routes.find((x) => (x.kind === "page" || x.kind === "layout" || x.kind === "error") && x.file === resolve(o.entryPoint!));
      if (r === undefined) continue;
      js[r.id] = [...loaded(file)].filter((f) => !entry.has(f)).map(url);
      if (o.cssBundle !== undefined) {
        css[r.id] = readFileSync(resolve(dir, o.cssBundle), "utf8").replace(/<\/style/gi, "<\\/style");
        cssFile[r.id] = url(o.cssBundle);
      }
    }
  }
  return { entry: [...entry].map(url), css, cssFile, js, locales };
}

/**
 * The built stylesheets' fonts, and images past 4 kB, as files of their own (after every plugin,
 * Tailwind's too: see fonts.ts), all of them at once (a family declared in
 * one is fitted in the others'): each font written to `dir`/_fk/font/,
 * named by its content (sent as immutable), each family's fallbacks fitted;
 * a line for each in the build's output. Gives the fonts' URLs.
 */
export function builtFonts(outputs: { path: string; kind: string }[], dir: string, base: string): string[] {
  const sheets = outputs.filter((o) => o.path.endsWith(".css")).map((o) => o.path);
  const before = sheets.map((f) => readFileSync(f, "utf8"));
  const written = new Set<string>();
  const { sheets: after, fonts } = fitFonts(
    before,
    base,
    (url, i) => {
      const path = url.replace(/[?#].*$/, "");
      // (a file the bundle wrote: by its URL from the site's root, under the base, see clientBuild)
      const f = path.startsWith(base + "/") ? join(dir, path.slice(base.length)) : resolve(dirname(sheets[i]!), path);
      return existsSync(f) ? new Uint8Array(readFileSync(f)) : null;
    },
    (name, bytes) => {
      mkdirSync(join(dir, "_fk", "font"), { recursive: true });
      writeFileSync(join(dir, "_fk", "font", name), bytes);
      written.add("/_fk/font/" + name);
    },
  );
  // and its images past 4 kB (Bun writes any up to 128 kB into the CSS, as base64): files of their own too
  after.forEach((css, i) => {
    const done = cssImages(css, base, (name, bytes) => {
      mkdirSync(join(dir, "_fk", "asset"), { recursive: true });
      writeFileSync(join(dir, "_fk", "asset", name), bytes);
      written.add("/_fk/asset/" + name);
    });
    if (done !== before[i]) writeFileSync(sheets[i]!, done);
  });
  for (const f of fonts)
    console.log(`  font ${JSON.stringify(f.family)} → _fk/font/${f.file}, fallback ${f.fallbacks.map((x) => `${x.local}${x.size === null ? " (no width: its lines fitted)" : " " + x.size}`).join(", ")}`);
  return [...written];
}

/**
 * The preload links for the fonts a stylesheet's regular faces use (not
 * italic, their weight 400 or a range holding it, for Latin text: no
 * unicode-range, or one with its letters): what a page shows first,
 * fetched with the page instead of after its CSS is read. woff2 only (every
 * browser that preloads reads it).
 */
export function fontPreloads(css: string): string {
  let out = "";
  for (const face of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    if (/font-style\s*:\s*(italic|oblique)/i.test(face)) continue;
    // a family split by unicode-range: its Latin face alone (a Chinese font's hundred slices are fetched as the text needs them)
    if (!covers(rangeOf(face), 0x61)) continue;
    const w = /font-weight\s*:\s*([^;}]+)/i.exec(face)?.[1]?.trim().split(/\s+/).map((x) => (x === "normal" ? 400 : x === "bold" ? 700 : Number(x)));
    if (w !== undefined && !(w.length === 2 ? w[0]! <= 400 && 400 <= w[1]! : w[0] === 400)) continue;
    const url = /url\(\s*["']?([^"')]*\/_fk\/font\/[^"')]+\.woff2)["']?\s*\)/i.exec(face)?.[1];
    if (url !== undefined && !out.includes(url)) out += `<link rel="preload" as="font" type="font/woff2" crossorigin href="${url}">`;
  }
  return out;
}

/**
 * A built stylesheet's relative URLs made absolute (an image, a cursor: a
 * file Bun wrote beside it, `url(./hero-1a2b.jpg)`), for CSS written in a
 * page: there a relative URL is read from the page's address, so a page at
 * /blog/post would ask for /blog/hero-1a2b.jpg. `base`: the deploy base.
 */
export function absoluteUrls(css: string, base: string): string {
  return css.replace(/url\(\s*(["']?)(?![a-z][\w+.-]*:|\/|#)([^"')]+)\1\s*\)/gi, (_, q: string, url: string) => `url(${q}${base}/${url.replace(/^\.\//, "")}${q})`);
}

/**
 * The files the server's code imports and the browser's bundle does not have (a `load`'s image), to
 * be sent with the client's: their names, from the build's folder (`outdir`) as from the client's.
 * Images, fonts, sounds and videos (MEDIA) imported as such. Any other stays the server's: one
 * imported `with { type: "file" }` (a key, a template read from the disk), and one of another type,
 * with a warning (it may be a secret).
 */
export function serverAssets(result: Bun.BuildOutput, outdir: string, clientDir: string): string[] {
  // each file imported by code for its URL: the modules that do (a stylesheet's url() is the client's)
  const importers = new Map<string, string[]>();
  for (const [file, input] of Object.entries(result.metafile?.inputs ?? {}))
    for (const i of input.imports)
      if (i.with === undefined && /^(import-statement|dynamic-import|require-call)$/.test(i.kind)) importers.set(i.path, [...(importers.get(i.path) ?? []), file]);
  const names: string[] = [];
  for (const o of result.outputs) {
    if (o.kind !== "asset") continue;
    const name = relative(outdir, o.path).replaceAll("\\", "/");
    if (existsSync(join(clientDir, name))) continue;
    const sources = Object.keys(result.metafile?.outputs["./" + name]?.inputs ?? {}).filter((f) => importers.has(f));
    if (sources.length === 0) continue;
    if (MEDIA.test(name)) names.push(name);
    else {
      // (a package's own files, a native module's, are its business)
      const by = importers.get(sources[0]!)!.find((f) => !/(^|[\\/])node_modules[\\/]/.test(f));
      if (by !== undefined && !/\.(css|node)$/.test(name))
        console.warn(
          `\x1b[33mfk\x1b[0m ${by}: ${basename(sources[0]!)} is not sent to the browser: fk expected an image, a font, a sound or a video there, and any other file only the server's code imports stays private. ` +
            `Read by the server: import it with { type: "file" }. For the browser: put it in public/, and name it by its path there`,
        );
    }
  }
  return names;
}

/** Those files copied into the client's folder: the server keeps its own, which its code may read from the disk. */
export function sendAssets(names: string[], outdir: string, clientDir: string): string[] {
  return names.map((n) => {
    const to = join(clientDir, n);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(outdir, n), to);
    return to;
  });
}

/**
 * Writes a brotli (`.br`) and a gzip (`.gz`) copy beside each compressible
 * file of `dir` that they make smaller (done once, at build time; the server
 * finds them beside their files), and returns each file's gzip size.
 * `files`: those alone (default: every one there).
 */
export async function compress(dir: string, files = readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((e) => (e.isFile() ? [join(e.parentPath, e.name)] : []))): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  // each file in Bun's thread pool, side by side
  await Promise.all(
    files.filter((f) => COMPRESSIBLE.test(f)).map(async (file) => {
      const data = readFileSync(file);
      // brotli at 11: with Bun 1.5's brotli, the docs' 100 files in 35 ms (10: 31 ms, 0.8% larger)
      const [br, gz] = await Promise.all([
        brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } }),
        gzip(data, { level: 9 }),
      ]);
      // only a copy at least 10% smaller is worth it
      if (br.length < data.length * 0.9) writeFileSync(file + ".br", br);
      if (gz.length < data.length * 0.9) writeFileSync(file + ".gz", gz);
      // by absolute path, as Bun.build names its outputs
      sizes.set(resolve(file), gz.length);
    }),
  );
  return sizes;
}

/**
 * The static pages' copies, as compress() writes the client's: brotli 11 and
 * gzip 6, as many pages at once as the machine has cores (1,000 pages of
 * 8 kB: 13.5% smaller than at brotli 5, the build 1.0 → 1.1 s), and none for
 * a file under 1 kB (a load's data, mostly: a packet either way).
 */
export async function compressPages(dir: string) {
  const names = readdirSync(dir).filter((n) => /\.(html|json|res)$/.test(n));
  let next = 0;
  // as many at once as the machine has cores (each lane waits for its own)
  const lane = async () => {
    while (next < names.length) {
      const file = join(dir, names[next++]!);
      const data = readFileSync(file);
      if (data.length < 1024) continue;
      const br = await brotli(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
      const gz = Bun.gzipSync(data, { level: 6 });
      if (br.length < data.length * 0.9) writeFileSync(file + ".br", br);
      if (gz.length < data.length * 0.9) writeFileSync(file + ".gz", gz);
    }
  };
  await Promise.all(Array.from({ length: navigator.hardwareConcurrency }, lane));
}
