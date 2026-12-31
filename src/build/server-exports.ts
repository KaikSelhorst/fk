// Which exports of the app's modules only the server uses (#519): for the browser's production build.
//
// A bundler keeps what a route file exports (it is loaded whole, with import()), and what a module runs as it
// loads: `const mailer = connect(key)`, behind `export const inbox = () => mailer.posts()`, stayed with the key
// though only a `load` calls inbox. One module does not tell: whose an export is depends on who imports it. So
// the app's modules are read before the build, and walked twice, from an export to what its code names, in its
// module and in those it imports:
//
//   - the server's side: from all of routes/ (or the app's own server), and from the server functions;
//   - the browser's: from the build's entry and the routes' default exports, without `load`, `paths` and the
//     server functions' code. What a module runs as it loads is the browser's too (`export const stop =
//     analytics()`), unless it names what the server's side uses and the browser's does not (`db.on(…)`).
//
// An export the browser's side does not use goes, as `load` does (see withoutServerOnly). Names are read from
// the text (see scan): one that is no reference only makes the browser's side bigger. An export removed by
// mistake is a build error ("No matching export"), never a page that breaks.
import { readdirSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { DATA_FILE, TYPED } from "./data";
import { askWindow, eachSide, forBrowser, live, named, onBoth, runsAtLoad } from "./kept";
import { fileOf, plain, type Files, newFiles } from "./files";
import { askingWindow, importedBy, sidesOf } from "./side";
import { serverName } from "./server-fns";
import { codeOf, doing, LOADS, loadsOf, scan, serverArms, type Scan, statementOf } from "./split";
import { whoseOf } from "./whose";

/** What fk takes of a page's module (see RouteModule in routes/types.ts). */
const PAGE = /^(?:default|load|paths|GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|fetch|socket|origins)$/;
const APP_MODULE = /\.m?[jt]sx?$/;
const isApps = (path: string) => APP_MODULE.test(path) && !/[\\/]node_modules[\\/]/.test(path);
/** Modules a plugin of the app's compiles: fk cannot tell what they import. */
const OTHER_MODULE = /\.(?:mdx|svelte|vue|astro|civet|marko|c[jt]s)$/;

/** What an `import(` or a `require(` is given, a text, from there on. */
const GIVEN = /(?:\s|\/\*[^]*?\*\/|\/\/[^\n]*)*(["'`])([^"'`$\n]+)\1/y;

/**
 * Whether a file is a page's or a layout's: in routes/, no part of its name with a `_` or a `.` first (see
 * routes-scan.ts). Its `load` is the server's; one beside them (`routes/_data.ts`) has a `load` as any other function.
 */
export const inRoutes = (path: string, routes: string | undefined): boolean =>
  routes !== undefined && path.startsWith(routes + sep) && !path.slice(routes.length).split(sep).some((n) => /^[_.]/.test(n));

interface Module extends Scan {
  code: string;
  /** the items that are server functions (`const save = server(…)`): their code is the server's */
  fns: Set<number>;
  /** a name imported → from where (`name` null: the whole module) */
  from: Map<string, { path: string | null; name: string | null }>;
  /** the modules it imports, in any way */
  loads: string[];
  /** an import of its says what its file is (`with { type: "text" }`) */
  typed: boolean;
  /** a name of its stands for a question of the side (`if (isServer)`, see side.ts) */
  asks: boolean;
  /** fk cannot read it for certain: all it imports (its stars) is used */
  opaque: boolean;
  /** the names an item has in a page, where they are fewer: not what is inside `if (typeof window === "undefined")` */
  inPage: Map<number, Set<string>>;
  /** each item's import("…") and require("…"): the module's path */
  dynamic: Map<number, string[]>;
  /** each item's uses of `import * as ns`: the names read (`ns.list`), or null (ns itself) */
  members: Map<number, Map<string, string[] | null>>;
}

/** What one side uses: each module's items and names, and the modules it loads. */
interface Side {
  items: Map<string, Set<number>>;
  names: Map<string, Set<string>>;
  loaded: Set<string>;
}

/** The app's exports only the server uses, by module. `entries`: the browser build's; `routes`: the app's routes/, `own`: its server, if it has one; `skip`: fk's own source; `files`: the modules read. */
export function serverExports(entries: string[], routes: string | undefined, own: string | undefined, skip: string, files: Files = newFiles()): { gone: (path: string) => Set<string>; idle: (path: string) => Map<string, boolean>; imports: (path: string, local: string) => boolean; used: (path: string, name: string) => boolean; needed: (path: string, name: string) => boolean; loads: (path: string, name: string) => boolean; ran: (path: string, name: string) => boolean; readsData: (path: string) => boolean; asks: (path: string) => boolean; data: () => string[] } {
  const modules = new Map<string, Module | null>();
  /** names imported from a module fk cannot find (an alias of a plugin's): the browser's, whichever module they are of */
  const unknown = new Set<string>();
  let blind = false;
  const isRoute = (path: string) => inRoutes(path, routes);
  const ours = (path: string) => APP_MODULE.test(path) && !/[\\/]node_modules[\\/]/.test(path) && !path.startsWith(skip + sep);

  /** A module read (null: not the app's, or one fk cannot read for certain: all it imports is used). */
  const read = (path: string): Module | null => {
    let mod = modules.get(path);
    if (mod !== undefined) return mod;
    modules.set(path, null);
    if (OTHER_MODULE.test(path) && !/[\\/]node_modules[\\/]/.test(path)) blind = true;
    if (!ours(path)) return null;
    const dir = dirname(path);
    const find = (spec: string, names: string[], whole: boolean): string | null => {
      try {
        return Bun.resolveSync(spec, dir);
      } catch {
        for (const n of names) unknown.add(n);
        if (whole && !/\.\w+$/.test(spec)) blind = true;
        return null;
      }
    };
    const file = fileOf(path, files);
    // (its own error comes with the build)
    if (file === null) return null;
    let { code, read: s } = askingWindow(file.code, "js", importedBy(path, files), file.read);
    // (where it asks, it is asked as it is written, as the build asks it: what is only read with the types gone,
    // `(env as { f(): void }).isServer`, would leave an import there of an export that is gone, #690)
    if (code !== file.code) (code = plain(askingWindow(file.source, /\.m?ts$/.test(path) ? "ts" : /\.m?js$/.test(path) ? "js" : "tsx", importedBy(path, files)).code, path)), (s = scan(code));
    const asks = code !== file.code;
    const typed = TYPED.test(file.source);
    const asked = askWindow(code, "js");
    if (asked !== undefined) (code = asked.code), (s = scan(code));
    if (typeof s === "string") {
      // all of what it imports is used, by both sides
      mod = { code: "", m: "", stmts: [], imports: [], exports: new Map(), stars: [], specs: [], items: [], declared: new Map(), fns: new Set(), from: new Map(), loads: [], typed, asks, opaque: true, dynamic: new Map(), members: new Map(), inPage: new Map() };
      for (const d of new Bun.Transpiler({ loader: "js" }).scanImports(code)) {
        const at = find(d.path, [], true);
        if (at !== null) mod.stars.push(at);
      }
      modules.set(path, mod);
      return mod;
    }
    const local = serverName(code, s.m);
    const fn = local === null ? null : new RegExp(`^\\s*${local.replace(/\$/g, "\\$")}\\s*[(<]`);
    const from: Module["from"] = new Map();
    const loads: string[] = [];
    for (const d of s.imports) {
      const at = find(d.spec, d.named.map(([n]) => n), d.ns !== undefined);
      // (one with names is loaded by what uses them: what only load uses is not imported)
      if (at !== null && d.named.length === 0 && d.ns === undefined) loads.push(at);
      for (const [name, l] of d.named) from.set(l, { path: at, name });
      if (d.ns !== undefined) from.set(d.ns, { path: at, name: null });
    }
    const exports: Scan["exports"] = new Map();
    for (const [name, e] of s.exports) {
      const at = e.kind === "local" ? "" : find(e.spec, e.kind === "re" ? [e.name] : [], e.kind === "ns");
      if (at === null) continue;
      if (e.kind !== "local") loads.push(at);
      exports.set(name, e.kind === "local" ? e : { ...e, spec: at });
    }
    const stars = s.stars.flatMap((spec) => find(spec, [], true) ?? []);
    const dynamic: Module["dynamic"] = new Map();
    const members: Module["members"] = new Map();
    const { m } = s;
    const page: Module["inPage"] = new Map();
    // (the same statements, but for the answer)
    const there = asked === undefined ? null : scan(asked.page);
    s.items.forEach((it, k) => {
      const own = there === null || typeof there === "string" ? undefined : there.items[k];
      if (own !== undefined && it.refs.size > 0) {
        const text = asked!.page.slice(own.start, own.end);
        try {
          if (text !== code.slice(it.start, it.end)) page.set(k, named(live(it.decl === undefined ? text : `const ${text};`), [...it.refs].filter((n) => !it.names.includes(n) && /^[\w$\u0080-\uffff]+$/.test(n)), "js"));
        } catch {
          // (all its names, then)
        }
      }
      const text = m.slice(it.start, it.end);
      for (const { ns } of (s as Scan).imports) {
        if (ns === undefined || !it.refs.has(ns)) continue;
        const uses = [...text.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${ns.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])(?:\\s*\\??\\.\\s*([\\w$\\u0080-\\uffff]+))?`, "g"))].map((x) => x[1]);
        const of = members.get(k) ?? new Map<string, string[] | null>();
        members.set(k, of.set(ns, uses.includes(undefined) ? null : (uses as string[])));
      }
      // (a `require` of its own is a function as any other)
      for (const x of text.matchAll(/(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(import|require)\s*\(/g)) {
        GIVEN.lastIndex = it.start + x.index + x[0].length;
        const spec = GIVEN.exec(code)?.[2];
        const at = spec === undefined || (x[1] === "require" && (s as Scan).declared.has("require")) ? null : find(spec, [], true);
        if (at !== null) dynamic.set(k, [...(dynamic.get(k) ?? []), at]);
      }
    });
    mod = { ...s, code, exports, stars, fns: new Set(s.items.flatMap((it, k) => (fn !== null && it.eq !== undefined && it.eq >= 0 && fn.test(m.slice(it.eq + 1, it.end)) ? [k] : []))), from, loads: [...loads, ...stars], typed, asks, opaque: false, dynamic, members, inPage: page };
    modules.set(path, mod);
    return mod;
  };

  /** names of a module that imports which nothing names ask for (see listed) */
  const bare = new Map<string, Set<string>>();
  const walk = (server?: Side): Side & { lent: Map<string, Set<number>>; use: (path: string, name: string | null) => void; load: (path: string) => void; run: () => void } => {
    const browser = server !== undefined;
    const side: Side = { items: new Map(), names: new Map(), loaded: new Set() };
    const next: (() => void)[] = [];
    /** statements that name what the server's side uses: the browser's only if all of it is (see withoutServerOnly) */
    const waiting: { path: string; k: number; on: number[]; asked?: boolean }[] = [];
    const tells = new Map<string, ReturnType<typeof whoseOf>>();
    /** (a server function's code is not the page's) */
    const codes = function* (path: string, used: Set<number>, fns: Set<number>) {
      for (const j of used) if (!fns.has(j)) yield j;
      yield* split.get(path)?.keys() ?? [];
    };
    /** the statements that stay without an arm, and what each names then */
    const split = new Map<string, Map<number, Set<string>>>();
    /** who names each item of a module, as a page has it */
    const namedBy = new Map<string, Map<number, number[]>>();
    const asked = new Map<string, { at: number; missing: Set<number>; lent: Set<number> }>();
    /**
     * The items of a module that are the server's and the page does not have (`missing`), or has for one statement
     * only (`lent`), and what is made from them or names them, by what only statements use: `const posts =
     * db.table("posts")` (#582).
     */
    const theirsIn = (path: string) => {
      let r = asked.get(path);
      if (r?.at === found) return r;
      const [mod, theirs, its] = [read(path)!, server?.items.get(path) ?? new Set<number>(), side.items.get(path)];
      let by = namedBy.get(path);
      if (by === undefined) {
        namedBy.set(path, (by = new Map()));
        for (let k = 0; k < mod.items.length; k++)
          if (mod.items[k]!.names.length > 0) for (const n of split.get(path)?.get(k) ?? mod.inPage.get(k) ?? mod.items[k]!.refs) for (const j of mod.declared.get(n) ?? []) if (j !== k) by.set(j, [...(by.get(j) ?? []), k]);
      }
      const back = (from: number[]) => {
        const all = new Set<number>();
        for (let k = from.pop(); k !== undefined; k = from.pop()) if (!all.has(k)) all.add(k), from.push(...(by.get(k) ?? []).filter((j) => !theirs.has(j)));
        return all;
      };
      asked.set(path, (r = { at: found, missing: back([...theirs].filter((k) => !its?.has(k))), lent: back([...theirs].filter((k) => lent.get(path)?.has(k))) }));
      return r;
    };
    /** Whether one that names a text or a function of the server's side is the page's (see whose.ts). */
    const isPages = ({ path, k }: { path: string; k: number }, known: Map<string, Set<number>>) => {
      const mod = read(path)!;
      let whose = tells.get(path);
      if (whose === undefined) tells.set(path, (whose = whoseOf(mod.code, mod, "js", sidesOf(mod.code, mod, "js", importedBy(path, files)))));
      const used = side.items.get(path) ?? new Set<number>();
      let its = known.get(path);
      if (its === undefined) known.set(path, (its = new Set([...used].filter((j) => !lent.get(path)?.has(j)))));
      const live = its;
      try {
        return whose.is(k, { server: (j) => server!.items.get(path)?.has(j) === true && !live.has(j), live: (j) => live.has(j), load: (j) => isLoad(path, j), used: () => codes(path, used, mod.fns) }).is === "page";
      } catch {
        // (not told: it goes)
        return false;
      }
    };
    const isLoad = (path: string, k: number) => isRoute(path) && loadsOf(read(path)!).has(k);
    /** what a statement of the page's names of the server's side: it tells nothing of another one that names it (see withoutServerOnly) */
    const lent = new Map<string, Set<number>>();
    /** how many items were found, and how many when the statements were asked whose they are */
    let [found, told] = [0, -1];
    const inside = (path: string, k: number, there = browser ? (split.get(path)?.get(k) ?? read(path)!.inPage.get(k)) : undefined, lend = false) => {
      const mod = read(path)!;
      if (browser && mod.fns.has(k)) return;
      for (const r of there ?? mod.items[k]!.refs) {
        for (const j of mod.declared.get(r) ?? []) item(path, j, lend);
        const d = mod.from.get(r);
        if (d === undefined || d.path === null) continue;
        const members = d.name === null ? mod.members.get(k)?.get(r) : null;
        if (members != null) for (const n of members) use(d.path, n);
        else use(d.path, d.name);
      }
      // (the client fk writes loads a route for its default export; any other import() may read them all)
      for (const at of mod.dynamic.get(k) ?? []) use(at, isRoute(at) && /[\\/]\.fk[\\/]/.test(path) ? "default" : null);
    };
    const item = (path: string, k: number, lend = false) => {
      let set = side.items.get(path);
      if (set === undefined) side.items.set(path, (set = new Set()));
      if (set.has(k) && (lend || !lent.get(path)?.has(k))) return;
      set.add(k);
      found++;
      if (lend) lent.set(path, (lent.get(path) ?? new Set()).add(k));
      else lent.get(path)?.delete(k);
      next.push(() => inside(path, k, undefined, lend));
    };
    /** A module loaded: what it runs, and the modules it imports. */
    const load = (path: string) => {
      if (side.loaded.has(path)) return;
      side.loaded.add(path);
      const mod = read(path);
      if (mod === null) return;
      if (mod.opaque) return use(path, null);
      for (const at of mod.loads) load(at);
      if (!browser) for (const { path: at } of mod.from.values()) if (at !== null) load(at);
      const theirs = server?.items.get(path);
      mod.items.forEach((it, k) => {
        if (!browser) {
          // (its server functions are called by their ids. What else it runs, runs in the browser too: naming a
          // function there does not make it the server's)
          if (mod.fns.has(k)) item(path, k);
          return;
        }
        if (isLoad(path, k)) return;
        if (!it.pure && !theirs?.has(k)) waiting.push({ path, k, on: [...it.refs].flatMap((r) => mod.declared.get(r) ?? []).filter((j) => j !== k) });
      });
      // an import no code of its names: its module loads, and what it names is not used (it goes from the code, see
      // withoutIdle and plugin.ts's loadingUnnamed): `close`, forgotten, would have the browser get `db`, which it names
      if (browser) {
        const used = new Set(mod.items.flatMap((it) => [...it.refs]));
        // (but one it only exports as its `load`)
        const its = isRoute(path) ? LOADS.map((n) => mod.exports.get(n)) : [];
        for (const [l, d] of mod.from) if (!used.has(l) && d.path !== null && !its.some((e) => e?.kind === "re" && e.spec === d.path && e.name === d.name)) load(d.path), listed(d.path, d.name);
      }
    };
    /** `name` of a module that only lists it (`export { define } from "./el"`), asked by an import nothing names: `./el` loads. */
    const listed = (path: string, name: string | null) => {
      const mod = read(path);
      if (mod === null) return;
      for (const n of name === null ? mod.exports.keys() : [name]) {
        const e = mod.exports.get(n);
        if (e?.kind === "local" || bare.get(path)?.has(n)) continue;
        bare.set(path, (bare.get(path) ?? new Set()).add(n));
        if (e === undefined) for (const at of mod.stars) listed(at, n);
        else listed(e.spec, e.kind === "re" ? e.name : null);
      }
    };
    /** `name` of the module (null: all of it) used. */
    const use = (path: string, name: string | null) => {
      load(path);
      const mod = read(path);
      // (a route's `load` is not there: what the page's own code names of it is reached from that)
      if (mod === null || (browser && name !== null && LOADS.includes(name) && isRoute(path))) return;
      let set = side.names.get(path);
      if (set === undefined) side.names.set(path, (set = new Set()));
      const key = name ?? "*";
      if (set.has(key)) return;
      set.add(key);
      if (name === null) {
        for (const n of mod.exports.keys()) use(path, n);
        for (const at of mod.stars) use(at, null);
        return;
      }
      const e = mod.exports.get(name);
      if (e === undefined) for (const at of mod.stars) use(at, name);
      else if (e.kind === "local") for (const k of mod.declared.get(e.local) ?? []) item(path, k);
      else use(e.spec, e.kind === "re" ? e.name : null);
    };
    const run = () => {
      for (;;) {
        for (let f = next.pop(); f !== undefined; f = next.pop()) f();
        const lends = (w: { path: string; on: number[] }) => w.on.some((k) => theirsIn(w.path).lent.has(k));
        const ready = waiting.filter((w) => !w.on.some((k) => theirsIn(w.path).missing.has(k)) && !lends(w));
        for (const w of ready) waiting.splice(waiting.indexOf(w), 1), item(w.path, w.k);
        if (ready.length > 0) continue;
        // (each is asked again only when more is known to be the page's)
        const known = new Map<string, Set<number>>();
        const pages = told === found ? [] : waiting.filter((w) => isPages(w, known));
        told = found;
        for (const w of pages) {
          waiting.splice(waiting.indexOf(w), 1);
          side.items.set(w.path, (side.items.get(w.path) ?? new Set()).add(w.k));
          found++;
          inside(w.path, w.k, new Set(tells.get(w.path)!.inPage(w.k)), true);
        }
        if (pages.length > 0) continue;
        // one with an arm for each side: the page's names are there, the others are not (see serverArms)
        const w = waiting.find((w) => !w.asked);
        if (w === undefined) return;
        w.asked = true;
        if (lends(w)) continue;
        const { code, m, items, declared } = read(w.path)!;
        const names = [...items[w.k]!.refs].filter((n) => !items[w.k]!.names.includes(n) && /^[\w$\u0080-\uffff]+$/.test(n));
        const own = (n: string) => declared.has(n) || read(w.path)!.from.has(n);
        const shown = (part: string) => named(live(askWindow(part, "js", own)?.page ?? part), names, "js");
        const part = doing(items[w.k]!);
        try {
          const sides = sidesOf(code, read(w.path)!, "js", importedBy(w.path, files));
          const { cut } = serverArms(m, part, {
            names: (p, page) => [...(page ? shown(codeOf(code, p)) : named(codeOf(code, p), names, "js"))].some((n) => declared.get(n)?.some((j) => j !== w.k && theirsIn(w.path).missing.has(j))),
            answer: sides.inPage,
            does: sides.does,
          });
          if (cut === true) continue;
          const its = shown(codeOf(code, part, cut));
          split.set(w.path, (split.get(w.path) ?? new Map<number, Set<string>>()).set(w.k, its));
          inside(w.path, w.k, its);
          found++;
          // (what names this constant names no more than that)
          if (items[w.k]!.names.length > 0) {
            namedBy.delete(w.path);
            for (const x of waiting) if (x.path === w.path && x.on.includes(w.k)) x.asked = false;
          }
        } catch {
          // (not told: it goes)
        }
      }
    };
    return { ...side, lent, use, load, run };
  };

  const server = walk();
  const starts: string[] = [];
  const all = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) all(path);
      else if (APP_MODULE.test(name) && !/\.(test|spec|d)\./.test(name)) starts.push(path);
    }
  };
  if (routes !== undefined) all(routes);
  if (own !== undefined) starts.push(resolve(own));
  // (before any is read: what one changes of another's object is asked on the way)
  files.entries = [...entries.map((e) => resolve(e)), ...starts];
  // (of a page, what fk takes of it: an export of another name is there for who imports it, as any module's (#587))
  for (const path of starts) {
    const mod = isRoute(path) ? read(path) : null;
    const page = mod?.exports.has("default") === true && !mod.opaque && mod.stars.length === 0;
    for (const n of page ? mod!.exports.keys() : [null]) if (n === null || PAGE.test(n)) server.use(path, n);
  }
  // (and the server functions of the modules only the browser imports)
  const seen = new Set<string>();
  const reach = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const mod = read(path);
    if (mod === null) return;
    if (mod.fns.size > 0) for (const [name, e] of mod.exports) if (e.kind === "local" && mod.declared.get(e.local)?.some((k) => mod.fns.has(k))) server.use(path, name);
    for (const at of [...mod.loads, ...[...mod.from.values()].flatMap((d) => d.path ?? []), ...[...mod.dynamic.values()].flat()]) reach(at);
  };
  for (const e of entries) reach(resolve(e));
  server.run();
  const browser = walk(server);
  for (const e of entries) browser.use(resolve(e), null);
  browser.run();
  // (what only a function nothing calls names is loaded all the same: `const later = () => define()`, of a module that
  // does something as it loads. Not what the server's code uses, as with an import only `load` names, or one that is
  // named where there is no window: `if (isServer) db.on(…)`)
  if (!blind)
    for (const path of browser.loaded) {
      const mod = read(path);
      if (mod === null) continue;
      const left = [...mod.items.entries()].filter(([k, it]) => it.names.length > 0 && it.pure && it.exported === false && ![browser, server].some((s) => s.items.get(path)?.has(k)));
      const idle = new Set(left.map(([k]) => k));
      // (what something here runs may be the page's, though it names `load` too: `go(1)`. An import it names is used)
      const runs = new Set<number>();
      const named = new Set<string>();
      const run = (k: number) => {
        if (runs.has(k)) return;
        runs.add(k);
        for (const r of mod.inPage.get(k) ?? mod.items[k]!.refs) named.add(r), (mod.declared.get(r) ?? []).forEach(run);
      };
      for (const [k, it] of mod.items.entries()) if (it.names.length === 0 || !it.pure) run(k);
      const arms = new Set([...mod.inPage].flatMap(([k, page]) => (idle.has(k) ? [] : [...mod.items[k]!.refs].filter((r) => !page.has(r)))));
      for (const r of new Set(left.flatMap(([, it]) => [...it.refs]))) {
        const d = mod.from.get(r);
        if (d === undefined || d.path === null || d.name === null || !isApps(d.path) || arms.has(r) || server.names.get(d.path)?.has(d.name)) continue;
        if (named.has(r)) browser.use(d.path, d.name);
        else browser.load(d.path);
        browser.run();
      }
    }

  const goneOf = (path: string) => {
    const gone = new Set<string>();
    const mod = blind || !browser.loaded.has(path) ? null : read(path);
    if (mod === null || browser.names.get(path)?.has("*")) return gone;
    for (const [name, e] of mod.exports) {
      if (LOADS.includes(name) ? isRoute(path) : unknown.has(name)) continue;
      const ks = e.kind === "local" ? (mod.declared.get(e.local) ?? []) : [];
      // (one a statement of its own module names only is that module's to keep: see withoutServerOnly)
      if (!browser.names.get(path)?.has(name) && !ks.some((k) => browser.items.get(path)?.has(k) && !(browser.lent.get(path)?.has(k) && server.items.get(path)?.has(k)))) gone.add(name);
    }
    return gone;
  };
  const used = (path: string, name: string) => blind || unknown.has(name) || browser.names.get(path)?.has(name) === true || browser.names.get(path)?.has("*") === true;

  /**
   * What of a module the page never comes to and names an import that is not there (`const report = () => send(…)`, not
   * called yet), and those imports: not in its code (see withoutIdle, #584). By name; `false`: an import whose module
   * the page does not load.
   */
  const idle = (path: string) => {
    const names = new Map<string, boolean>();
    const mod = blind || !browser.loaded.has(path) ? null : read(path);
    if (mod === null) return names;
    for (const [local, d] of mod.from) if (d.path !== null && d.name !== null && isApps(d.path) && !used(d.path, d.name)) names.set(local, browser.loaded.has(d.path));
    if (names.size === 0) return names;
    const left = [...mod.items.entries()].filter(([k, it]) => it.names.length > 0 && it.pure && it.exported === false && !browser.items.get(path)?.has(k) && !mod.fns.has(k));
    for (let size = -1; size !== names.size; ) {
      size = names.size;
      for (const [k, it] of left) if ([...(mod.inPage.get(k) ?? it.refs)].some((r) => names.has(r))) for (const n of it.names) names.set(n, true);
    }
    return names;
  };

  /** Whether the server's code uses what a module imports by a name (`import { db } from "./db"`), there or anywhere (of a namespace: anything). */
  const imports = (path: string, local: string) => {
    const d = blind ? undefined : read(path)?.from.get(local);
    const names = d === undefined || d.path === null ? undefined : server.names.get(d.path);
    return names !== undefined && (d!.name === null || names.has(d!.name) || names.has("*"));
  };

  /** Whether the server's code uses an export: one that goes may be there for nobody (a helper not used yet). */
  const needed = (path: string, name: string) => {
    const [names, e] = [server.names.get(path), read(path)?.exports.get(name)];
    return names?.has(name) === true || names?.has("*") === true || (e?.kind === "local" && read(path)!.declared.get(e.local)?.some((k) => server.items.get(path)?.has(k)) === true);
  };

  /** Whether what a module lists of another (`export { define } from "./el"`) goes, and that one loads all the same. */
  const loads = (path: string, name: string) => bare.get(path)?.has(name) === true && !needed(path, name);

  /** The exports that what another module runs as it loads names, or a function it calls. Asked for a module with what looks like a secret only (see kept.ts). */
  const running = () => {
    const names = new Map<string, Set<string>>();
    const seen = new Map<string, Set<number>>();
    const next: [path: string, k: number][] = [];
    const name = (path: string | null, n: string) => {
      const mod = path === null ? null : read(path);
      if (path === null || mod === null || names.get(path)?.has(n)) return;
      names.set(path, (names.get(path) ?? new Set()).add(n));
      const e = mod.exports.get(n);
      if (e === undefined) for (const at of mod.stars) name(at, n);
      else if (e.kind === "re") name(e.spec, e.name);
      else if (e.kind === "local") for (const k of mod.declared.get(e.local) ?? []) next.push([path, k]);
    };
    for (const path of browser.loaded) {
      const mod = read(path);
      // (the client fk writes names the whole app)
      if (mod !== null && !/[\\/]\.fk[\\/]/.test(path)) for (const k of runsAtLoad(mod, (n) => used(path, n))) next.push([path, k]);
    }
    for (let x = next.pop(); x !== undefined; x = next.pop()) {
      const [path, k] = x;
      const mod = read(path)!;
      const it = mod.items[k]!;
      if (seen.get(path)?.has(k) || mod.fns.has(k) || !browser.items.get(path)?.has(k)) continue;
      seen.set(path, (seen.get(path) ?? new Set()).add(k));
      // (a component's code is the app's to send)
      const text = mod.code.slice(it.start, it.end);
      if (it.pure && it.names.some((n) => n === "default" || /^\p{Lu}.*\p{Ll}/u.test(n)) && /=>|\bfunction\b|\bclass\b/.test(text)) continue;
      const whole = statementOf(mod.code, it);
      const own = (n: string) => mod.declared.has(n) || mod.from.has(n);
      const sides = eachSide(whole, "js", own);
      try {
        if (forBrowser(sides?.server ?? whole, own, "js")) continue;
      } catch {
        // (not told: followed)
      }
      for (const r of it.refs) {
        if (!onBoth(sides, r)) continue;
        for (const j of mod.declared.get(r) ?? []) next.push([path, j]);
        const d = mod.from.get(r);
        if (d === undefined) continue;
        for (const n of d.name === null ? (mod.members.get(k)?.get(r) ?? []) : [d.name]) name(d.path, n);
      }
    }
    return names;
  };
  let run: Map<string, Set<string>> | undefined;
  const ran = (path: string, name: string) => (run ??= running()).get(path)?.has(name) === true;

  /** Whether a name of a module's stands for a question of the side (one not read may have one). */
  const asks = (path: string) => read(path)?.asks !== false;
  /** Whether a module imports a data file (see data.ts). */
  const readsData = (path: string) => {
    const mod = read(path);
    const isData = (at: string | null) => at !== null && DATA_FILE.test(at);
    return mod === null || mod.typed || [...mod.loads, ...mod.stars, ...[...mod.dynamic.values()].flat()].some(isData) || [...mod.from.values()].some((d) => isData(d.path));
  };
  /** The browser's modules that do. */
  const data = () => [...browser.loaded].filter((path) => read(path) !== null && readsData(path));
  return { gone: goneOf, idle, imports, used, needed, loads, ran, readsData, asks, data };
}
