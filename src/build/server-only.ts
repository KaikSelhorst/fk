// What only the server uses of a module, out of the browser's (#488).
//
// A route's `load` and the server functions' code are removed from the
// browser's module; what only they used goes with them. A bundler leaves that
// out by itself when it has no effect (a literal, a function), not when it is
// a call: `const mailer = connect(key)` stayed, with the key, and ran in the
// reader's browser. Whose a declaration is, is told by who names it, asked of
// Bun's own parser (see named): a local or a parameter of the same name is no
// use of it.
//
//   - named by the removed code, and by nothing that stays: removed;
//   - named by both: kept, and marked as a call with no effect
//     (/* @__PURE__ */), so that the bundler drops it when no page uses
//     what names it (`export const all = () => db.all()`, in a module of
//     which the browser takes a server function only);
//   - named by neither: the app's own code that runs, kept (see kept.ts).
//
// A statement of the module's top level (`db.on("error", …)`) goes with the
// declarations it names, and so does a constant nothing uses (`const off =
// db.on(…)`). One that names the browser's too belongs to neither for
// certain: the build stops, and says which. What only such a statement uses
// and names the server's, or is made from it, is the server's too, with it
// (`function setup() { db = connect(key) }`, then `setup()`; `const posts =
// db.table("posts")`, then `posts.on(…)`, #582): the statement is told as if
// it named that itself (but what only an export that nobody uses names is no
// side's: what is made from it says nothing). A statement is read as a page
// runs it: `if (typeof window === "undefined") db.on(…)` has nothing of the
// server's there, and what its `else` does stays (#566). What it
// names for the server only is the server's, as what `load` names is. So is one
// that asks it another way (`if (isServer) db.on(…); else start()`, see
// side.ts). Any other question (`if (config.verbose)`) goes with its arms.
// One that names no more of the server's than a text or a function is not told
// by it: see whose.ts (#569).
import { isBuiltin } from "node:module";
import { askWindow, asJavaScript, eachSide, forBrowser, live as reached, named } from "./kept";
import { askingWindow, type Imported, sidesOf } from "./side";
import { codeOf, doing, type Edit, ended, type Goes, listText, LOADS, loadsOf, neverRun, type Part, pureExpr, type Scan, scan, serverArms, statementOf, without } from "./split";
import { DOES, type Whose, whoseOf, WRITTEN } from "./whose";

/**
 * Stops the build for a module fk cannot read that has code for the server: Bun takes `load` out, or fk a server()'s
 * code, and what only that used would be sent, with nothing said (#573). So would an export only the server uses (`gone`).
 */
function unread(js: string, bodies: string[], route: boolean, file: string, why: string, gone: Set<string> = new Set()): void {
  const load = route ? new Bun.Transpiler({ loader: "js" }).scan(js).exports.find((n) => LOADS.includes(n)) : undefined;
  if (load === undefined && bodies.length === 0 && gone.size === 0) return;
  const [uses, by] = load !== undefined ? [load, load] : bodies.length > 0 ? ["a server() function", "the server() function"] : ["the server", "only the server's code"];
  throw new Error(`${file}: fk cannot read this file for certain (${why}), nor tell what only ${uses} uses in it, which is not for the browser. fk expected that code in a module of its own, which ${by} imports.`);
}

/**
 * `code` (a module for the browser, `load` still in it when `route`) without
 * what only the server uses; `bodies`: the server functions' code, removed
 * from it already; `gone`: its exports only the server uses (see
 * server-exports.ts), removed too; `used`: whether the browser's code
 * imports an export: one with an effect that nothing imports runs as a
 * statement does; `worth`: what the exports it imports are worth on each
 * side (see side.ts); `shared`: filled with what gives the names both sides
 * of a statement had, before its arm for the server went (see keptSecrets);
 * `needed`: whether the server's code uses one of `gone` (not one that nothing
 * imports: what only that names is no side's); `asked`: whether the module that
 * one of `gone` is listed from (`export { define } from "./el"`) loads all the same.
 * Its lines are kept. As it came when Bun cannot read it.
 */
export function withoutServerOnly(code: string, bodies: string[], route: boolean, loader: "tsx" | "ts" | "js", file: string, gone: Set<string> = new Set(), imported: ((name: string) => boolean) | undefined = undefined, worth: Imported = () => undefined, shared: (() => string[])[] = [], needed: (name: string) => boolean = () => true, asked: (name: string) => boolean = () => false): string {
  /** (fk dev does not know what the browser's code imports) */
  const build = imported !== undefined;
  const used = imported ?? (() => true);
  let a: Scan | string;
  ({ code, read: a } = askingWindow(code, loader, worth));
  if (typeof a === "string") {
    // (a namespace: read as the JavaScript it is, or the whole module would keep what only the server uses)
    const js = asJavaScript(code, loader);
    if (js === undefined) return code;
    if (typeof (a = scan(js)) === "string") {
      unread(js, bodies, route, file, a);
      return code;
    }
    code = js;
  }
  const { items, declared, m } = a;
  const text = (k: number) => statementOf(code, items[k]!);
  /** the items of the exports that go */
  const going = new Set([...gone].flatMap((n) => {
    const e = a.exports.get(n);
    return e?.kind === "local" ? (declared.get(e.local) ?? []) : [];
  }));
  const loads = route ? loadsOf(a) : new Set<number>();
  const isLoad = (k: number) => going.has(k) || loads.has(k);
  const listed = new Map<string, string[]>();
  for (const [name, e] of a.exports) if (e.kind === "local") listed.set(e.local, [...(listed.get(e.local) ?? []), name]);
  /** another module takes it */
  const given = (k: number) => items[k]!.names.some((n) => listed.get(n)?.some((as) => as === "default" || used(as)));
  const exported = (k: number) => {
    const as = items[k]!.names.flatMap((n) => listed.get(n) ?? []);
    return as.length > 0 && (items[k]!.pure || as.some((n) => n === "default" || used(n)));
  };
  const names = [...declared.keys()].filter((n) => n !== "default" && /^[\w$\u0080-\uffff]+$/.test(n));
  /** a name of the module's */
  const ours = (n: string) => declared.has(n) || a.imports.some((d) => d.ns === n || d.named.some(([, l]) => l === n));
  /** the items the code of the item `k` names */
  const namesOf = (k: number, code: string, as: typeof loader) => [...named(code, names.filter((n) => !items[k]!.names.includes(n)), as)].flatMap((n) => declared.get(n)!);
  /** those a part of it names in a page: not what it asks `typeof window` to do on the server only */
  const shownBy = (k: number, code: string) => {
    const page = askWindow(code, loader, ours)?.page;
    return page === undefined ? namesOf(k, code, loader) : namesOf(k, reached(page), "js");
  };
  const sides = sidesOf(code, a, loader, worth);
  const known = new Map<number, number[]>();
  /** the items an item names */
  const out = (k: number): number[] => {
    let r = known.get(k);
    // (its own text first: most name none, and are not parsed)
    if (r === undefined) known.set(k, (r = [...items[k]!.refs].some((n) => declared.has(n)) ? namesOf(k, text(k), loader) : []));
    return r;
  };
  const shown = new Map<number, number[]>();
  /** the items an item names in a page */
  const inPage = (k: number): number[] => {
    let r = shown.get(k);
    if (r === undefined) {
      // (a statement's `if (isServer) …`, a constant's `isServer ? … : …`: its arm goes, see below)
      const never = out(k).length === 0 || (items[k]!.names.length > 0 && items[k]!.pure) ? [] : neverRun(m, doing(items[k]!), sides.inPage);
      const page = out(k).length === 0 || never.length > 0 ? undefined : askWindow(text(k), loader, ours)?.page;
      shown.set(k, (r = never.length > 0 ? shownBy(k, codeOf(code, doing(items[k]!), never)) : page === undefined ? out(k) : namesOf(k, reached(page), "js")));
    }
    return r;
  };
  /** those it names in a page, but for what its questions of the side do: their answer is written in their place */
  const asPage = (k: number): number[] => {
    const cuts = out(k).length === 0 ? [] : neverRun(m, doing(items[k]!), sides.inPage, true).filter(({ by, range }) => by === undefined || !sides.does(...range));
    return cuts.length === 0 ? inPage(k) : shownBy(k, codeOf(code, doing(items[k]!), cuts));
  };
  const reach = (from: Iterable<number>, into = new Set<number>(), of = out) => {
    const next = [...from];
    for (let k = next.pop(); k !== undefined; k = next.pop()) if (!into.has(k)) into.add(k), next.push(...of(k));
    return into;
  };
  /** the names that an item's part for the server has (`arms`, which go), and what is left of it too, by themselves or through a function */
  const sharedBy = (k: number, arms: Part[]): string[] => {
    const each = eachSide(text(k), loader, ours);
    // (one that does not ask `typeof window` is read as a whole, see keptSecrets)
    if (each === undefined || forBrowser(each.server, ours, "js")) return [];
    const there = reach(arms.filter((part) => part.by === undefined).flatMap((part) => namesOf(k, codeOf(code, part), loader)));
    return [...reach(shownBy(k, codeOf(code, doing(items[k]!), arms)), undefined, inPage)].flatMap((j) => (there.has(j) ? items[j]!.names : []));
  };
  const all = items.map((_, k) => k);
  let removed: Set<number>;
  let live: Set<number>;
  /**
   * what a statement of the page's names of the server's code (#569): it stays, and tells nothing of another
   * statement that names it (`track(API)` in a page's `if`, beside `createTable(API)`)
   */
  const lent = new Set<number>();
  /** the statements that stay, and what they name */
  const ran: number[] = [];
  const cut = new Set<number>();
  /** the arms that go of a statement that stays */
  const armsCut: Part[] = [];
  const armed = new Set<number>();
  const cutArms = (k: number, arms: Part[]) => {
    armed.add(k);
    armsCut.push(...arms);
    if (arms.length > 0) shared.push(() => sharedBy(k, arms));
  };
  /**
   * Stops for a name the page uses that goes with `load` or `paths` (see dropLoad): one of them, called there too
   * (#571), or another that the same pattern takes (`export const { load, title } = blog("news")`, #565).
   */
  const usesDropped = (statements: number[], lost: number[] = []) => {
    const dropped = [...loads].filter((k) => items[k]!.exported === "named");
    const goes = new Set(dropped.flatMap((k) => items[k]!.names));
    // (most name none, and nothing is parsed)
    if (!items.some((it, k) => !loads.has(k) && [...it.refs].some((n) => goes.has(n))) && ![...goes].some((n) => !LOADS.includes(n))) return;
    // (an export nothing is known to take is not told: the bundler drops it, and what it names)
    const page = reach(all.filter((k) => lost.includes(k) || !loads.has(k) && !cut.has(k) && (statements.includes(k) || items[k]!.names.some((n) => listed.get(n)?.some((as) => as === "default" || (build && used(as)))))), undefined, (k) => (loads.has(k) ? [] : inPage(k)));
    for (const k of dropped) {
      const { names, start } = items[k]!;
      const at = (from: number) => `${file}:${code.slice(0, from).split("\n").length}`;
      const taken = build ? names.find((n) => !LOADS.includes(n) && listed.get(n)?.some((as) => used(as))) : undefined;
      const by = page.has(k) ? [...page].filter((j) => !loads.has(j) && inPage(j).includes(k)).sort((x, y) => items[x]!.start - items[y]!.start)[0] : undefined;
      if (by === undefined && taken === undefined) continue;
      const its = by === undefined ? [] : [...named(text(by), names, loader)];
      const other = its.find((n) => !LOADS.includes(n)) ?? taken;
      const load = names.find((n) => LOADS.includes(n))!;
      if (other !== undefined) throw new Error(`${at(start)}: the page uses ${other}, which is declared with ${load}, and fk does not send what gives ${load} to the browser. fk expected ${load} in a declaration of its own, and ${other} in another.`);
      const { start: from, end } = items[by!]!;
      const use = [...m.slice(from, end).matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${its[0]}(?![\\w$\\u0080-\\uffff])`, "g"))].at(-1)?.index ?? 0;
      throw new Error(`${at(from + use)}: the page uses ${its[0]}, which fk does not send to the browser. fk expected ${its[0] === "paths" ? "the paths in a constant of their own, that both use" : "what both do in a function of its own, that load and the page call, or in a server function when it is for the server"}.`);
    }
  };
  let whose: ReturnType<typeof whoseOf>;
  /**
   * A statement that goes only for a name that `load`'s pattern gives and nothing of the server's uses: `start(title)`
   * may be the page's. One on `load` itself goes with it, `load();`, and so does `db.on(…)` where a server function uses `db`.
   */
  const lone = (k: number) => {
    if (![...loads].some((j) => items[j]!.names.length > 1)) return false;
    const of = reach([k], undefined, (j) => (loads.has(j) ? [] : inPage(j)));
    const gives = [...loads].filter((j) => of.has(j) && items[j]!.exported === "named").flatMap((j) => items[j]!.names).filter((n) => !LOADS.includes(n));
    if (gives.length === 0) return false;
    const its = new Set([...bodies.flatMap((b) => [...named(`f(${b});`, gives, loader)]), ...[...removed].flatMap((j) => [...items[j]!.refs])]);
    if (![...of].some((j) => !loads.has(j) && whose.inPage(j).some((n) => gives.includes(n) && !its.has(n)))) return false;
    return whose.is(k, { server: (j) => isLoad(j) ? !loads.has(j) : removed.has(j), live: () => false, load: (j) => loads.has(j), used: () => [] }).is !== "server";
  };
  try {
    // a `load` in a list (`export { load }`, `export { getData as load }`) goes as an export only the server uses does
    // (one written `export const load` is left for the step after this, see dropLoad); but not one the page's own code
    // names, or takes by another name
    const inList = [...loads].filter((k) => items[k]!.exported !== "named");
    if (inList.length > 0) {
      const page = reach(all.filter((k) => !isLoad(k) && exported(k)), undefined, inPage);
      const other = (k: number) => items[k]!.names.some((n) => listed.get(n)?.some((as) => !LOADS.includes(as) && !gone.has(as) && used(as)));
      for (const k of inList) page.has(k) || other(k) ? loads.delete(k) : going.add(k);
    }
    if (route) gone = new Set([...gone, ...LOADS.filter((n) => a.exports.has(n) && !items.some((it) => it.exported === "named" && it.names.includes(n)))]);
    // what the removed code names, and what that names
    const byBodies = bodies.map((b) => `f(${b});`).flatMap((b) => [...named(b, names, loader)]).flatMap((n) => declared.get(n)!);
    removed = reach([...byBodies, ...all.filter(isLoad).flatMap(out)]);
    /** the same, but for what only an export that nobody uses names (`export const pause = () => keys.pause()`, not imported yet) */
    const its = reach([...byBodies, ...all.filter((k) => isLoad(k) && (loads.has(k) || items[k]!.names.some((n) => listed.get(n)?.some((as) => gone.has(as) && needed(as))))).flatMap(out)]);
    // (that says nothing of whose it is: when a statement of the page's names it, `keys.on("k", open)`, both stay, as
    // they do with no such export (#587); when none does, it goes with the export)
    if (removed.size > its.size) {
      const own = all.filter((k) => !isLoad(k) && !removed.has(k) && (items[k]!.names.length === 0 || !items[k]!.pure)).map((k) => reach([k], undefined, inPage));
      for (const of of own) if (![...of].some((j) => its.has(j) || isLoad(j))) for (const j of of) removed.delete(j);
    }
    // and what is named where there is no window only, unless the page's own code names it: an export, a statement, a
    // constant with an effect (but `const client = connect(url)`, named there only, is the server's, and so is `url`)
    const onServer = reach(all.flatMap((k) => (inPage(k) === out(k) ? [] : out(k).filter((j) => !inPage(k).includes(j)))));
    if (onServer.size > 0) {
      const own = all.filter((k) => !isLoad(k) && !its.has(k));
      const does = own.filter((k) => items[k]!.names.length === 0 || (!items[k]!.pure && !onServer.has(k))).map(asPage);
      const pages = reach([...own.filter(exported), ...does.filter((of) => !of.some((j) => removed.has(j) || isLoad(j))).flat()], undefined, inPage);
      for (const j of onServer) if (!pages.has(j)) removed.add(j), its.add(j);
    }
    // (a statement on load itself, `load.max = 3`, goes with it)
    const runs = (k: number) => items[k]!.names.length === 0 || !items[k]!.pure;
    if (removed.size === 0 && gone.size === 0 && !all.some((k) => !isLoad(k) && runs(k) && inPage(k).some(isLoad))) {
      usesDropped(all.filter(runs));
      return code;
    }
    // what the module gives the others, and what that names (one that nothing takes is there for a statement of the
    // module's own: not when it names the server's)
    const pages = reach(all.filter((k) => (given(k) || (exported(k) && ![...reach([k], undefined, inPage)].some((j) => its.has(j)))) && !isLoad(k) && !(removed.has(k) && !items[k]!.pure)), undefined, inPage);
    live = new Set(pages);
    const onlyLent = (j: number) => lent.has(j) && !pages.has(j);
    const isLent = (k: number) => lent.size > 0 && [...reach(inPage(k), undefined, (j) => (pages.has(j) ? [] : inPage(j)))].some(onlyLent);
    /** an arm of it that a page never runs names what is lent: it goes, as it does where nothing of the page's names that */
    const lentThere = (k: number) => out(k).some(onlyLent) && neverRun(m, doing(items[k]!), sides.inPage).some((part) => namesOf(k, codeOf(code, part), loader).some(onlyLent));
    const keep = (from: number[], as: Set<number>) => {
      ran.push(...from);
      for (const j of reach(from, as, inPage)) live.add(j);
    };
    // the statements: each stays, with what it names, unless it names what is the server's
    const server = (k: number) => (removed.has(k) || isLoad(k)) && !live.has(k);
    /** holds a value only: named by both sides, it says nothing of whose what names it is */
    const inert = (k: number) => {
      const { start, end, eq, pure, mutable } = items[k]!;
      if (mutable || /=>|\bfunction\b|\bclass\b/.test(m.slice(start, end))) return false;
      // (`process.env.NODE_ENV === "production"`: written out by the build)
      const [text, masked] = [code, m].map((t) => t.slice((eq ?? 0) + 1, end).replace(WRITTEN, (x) => "0".padEnd(x.length)));
      return pure || (eq !== undefined && eq >= 0 && pureExpr(text!, masked!, 0, masked!.length, new Set()));
    };
    const asked = new Map<number, boolean>();
    const ofBrowser = (k: number) => asked.get(k) ?? (asked.set(k, forBrowser(text(k), ours, loader)), asked.get(k)!);
    /** the statements that stay without an arm */
    const split = new Set<number>();
    /** a constant only statements use, or an export that nobody does */
    const made = (k: number) => items[k]!.names.length > 0 && !items[k]!.pure && !exported(k) && !isLoad(k) && !its.has(k);
    /** a constant nothing exports or removes: it runs as a statement does */
    const runsAs = (k: number) => made(k) && !removed.has(k);
    /** the imports the browser's part names */
    const taken = () => new Set([...live].flatMap((k) => [...items[k]!.refs].filter((r) => !declared.has(r))));
    /** what another part of the page's uses too */
    const shares = (of: number[]) => of.some((j) => live.has(j) && !inert(j));
    /**
     * The server's, or what only statements use that names it or is made from it: a function, `const posts =
     * db.table("posts")` (#582). What only an export nobody uses names is no side's (`sure`: not that): what is made
     * from it says nothing, nor does a function that uses something of the page's too.
     */
    const theirs = (k: number, sure = false): boolean => {
      // (what stays only grows: one that was not theirs never is, one that was may not be any more)
      if (is.at !== live.size + split.size) (is.at = live.size + split.size), (is.yes = [new Set(), new Set()]), (is.imports = undefined);
      const [yes, no] = [is.yes[+sure]!, is.no[+sure]!];
      const seen = new Set<number>();
      const ask = (k: number): boolean => {
        if (yes.has(k) || (server(k) && (!sure || its.has(k) || isLoad(k)))) return true;
        if (seen.has(k) || no.has(k) || live.has(k) || split.has(k) || !(items[k]!.pure || made(k))) return false;
        seen.add(k);
        const of = inPage(k);
        const by = sure ? of.some(ask) : of.some((j) => theirs(j, true)) || (items[k]!.pure && of.some(ask) && !shares(of) && ![...items[k]!.refs].some((r) => (is.imports ??= taken()).has(r)) && !ofBrowser(k));
        return by && (yes.add(k), true);
      };
      const found = ask(k);
      if (!found) for (const j of seen) if (!yes.has(j)) no.add(j);
      return found;
    };
    const is: { at: number; yes: [Set<number>, Set<number>]; no: [Set<number>, Set<number>]; imports?: Set<string> } = { at: -1, yes: [new Set(), new Set()], no: [new Set(), new Set()] };
    /** what goes of an item that names the server's: all of it, or the parts that do */
    const goes = (k: number): Goes => {
      const names = (part: Part, page: boolean) => (page ? shownBy(k, codeOf(code, part)).some((j) => theirs(j)) : namesOf(k, codeOf(code, part), loader).some((j) => theirs(j) || onlyLent(j)));
      return serverArms(m, doing(items[k]!), { names, answer: sides.inPage, does: sides.does });
    };
    /** what is known to stay */
    const staying = function* () {
      yield* live;
      yield* split;
    };
    whose = whoseOf(code, a, loader, sides);
    const whoseIs = (k: number): Whose =>
      whose.is(k, { server: (j) => (removed.has(j) || isLoad(j)) && !pages.has(j), sure: (j) => its.has(j) || isLoad(j), live: (j) => pages.has(j), load: (j) => loads.has(j), used: staying });
    /** it names what another statement of the page's does, and is not told to be the page's too */
    const notIts = (k: number) => isLent(k) && whoseIs(k).is !== "page";
    /** statements that name the server's where a page never runs it, in a function: with nothing else for the page, they go */
    const asking = items.some(({ start, end, names, pure }) => (names.length === 0 || pure) && /(?<![\w$\u0080-\uffff.])typeof[\s(]+(?:window|document)(?![\w$\u0080-\uffff])/.test(m.slice(start, end)));
    const empty = (k: number) => {
      if (!asking || items[k]!.names.length > 0) return false;
      const all = reach([k], undefined, (j) => (live.has(j) ? [] : out(j)));
      return [...all].some(server) && !whose.does(k, (j) => live.has(j));
    };
    let left = all.filter((k) => items[k]!.names.length === 0 || runsAs(k));
    for (const k of left) if (empty(k)) cut.add(k);
    left = left.filter((k) => !cut.has(k));
    for (let more = true; more; ) {
      left = left.filter((k) => !live.has(k) || items[k]!.names.length === 0);
      const stay = left.filter((k) => {
        const of = inPage(k);
        if (notIts(k)) return false;
        // (what it names where there is no window only: see its arms)
        if (!of.some((j) => theirs(j))) return !out(k).some((j) => theirs(j)) && !lentThere(k);
        // (a function of its own, that uses what nobody does)
        return !of.some((j) => server(j) || theirs(j, true)) && shares(of);
      });
      more = stay.length > 0;
      left = left.filter((k) => !stay.includes(k));
      for (const k of stay) {
        // (its arm for the server goes, as that of one that is split does: an import it names may not be there, see server-exports.ts)
        cutArms(k, neverRun(m, doing(items[k]!), sides.inPage));
        keep([k], isLent(k) ? lent : pages);
      }
      if (more) continue;
      // one that names a text or a function of the server's code, and is the page's: so is what it names (#569)
      for (const k of left.filter((k) => inPage(k).some((j) => theirs(j)))) {
        if (whoseIs(k).is !== "page") continue;
        const before = live.size;
        // (`const off = isServer ? db.on(…) : track(API)`: not what its other arm names)
        keep(whose.inPage(k).flatMap((n) => declared.get(n) ?? []), lent);
        more ||= live.size > before;
      }
      if (more) continue;
      // one with an arm for each side: what the page's names is the page's
      const were = split.size;
      for (const k of left.filter((k) => !split.has(k) && !notIts(k) && !(items[k]!.names.length > 0 && items[k]!.eq === undefined))) {
        const { cut } = goes(k);
        if (cut === true) continue;
        split.add(k);
        const before = live.size;
        keep(shownBy(k, codeOf(code, doing(items[k]!), cut)), isLent(k) ? lent : pages);
        if ((more = live.size > before)) break;
      }
      // (and so is an import: one that waited for it is asked again)
      more ||= split.size > were;
    }
    // (a constant the page's code names: what its arm for the server names is not there)
    for (const k of live) if (items[k]!.names.length > 0 && !items[k]!.pure && !armed.has(k)) cutArms(k, neverRun(m, doing(items[k]!), sides.inPage));
    for (const k of all) if (!removed.has(k) && !isLoad(k) && theirs(k)) cut.add(k);
    /** a text, a number, a yes or no: read, and never written to (`plans.push(…)`), it says nothing of whose what names it is */
    const value = (k: number, path: number[] = []): boolean => {
      const { start, end, eq, refs } = items[k]!;
      const its = m.slice(eq === undefined || eq < 0 ? start : eq + 1, end);
      return inert(k) && !path.includes(k) && !/\[|(?<!\$)\{|\bnew\b/.test(its) && ![...refs].some((r) => !declared.has(r) && ours(r)) && out(k).every((j) => value(j, [...path, k]));
    };
    /** a name a statement uses, and what it names that uses it: `db (by posts)` */
    const nameIn = (k: number, name: string) => {
      const js = declared.get(name) ?? [];
      const by = js.length === 0 || out(k).some((j) => js.includes(j)) ? undefined : out(k).find((j) => js.some((x) => reach([j]).has(x)));
      return by === undefined ? name : `${name} (by ${items[by]!.names[0]})`;
    };
    const both = (k: number, named: number[]) => {
      // (and through what is the server's by what it names)
      const of = [...reach(named, undefined, (j) => (theirs(j) && !server(j) ? inPage(j) : []))];
      const shared = of.some(server) ? of.find((j) => pages.has(j) && (!value(j) || ofBrowser(k))) : undefined;
      if (shared !== undefined) {
        const [mine, theirs] = [of.find(server)!, shared].map((j) => items[j]!.names[0]!);
        throw new Error(
          `${file}:${code.slice(0, items[k]!.start).split("\n").length}: this statement uses ${nameIn(k, mine!)}, which only the server's code uses (load, or a server function), and ${nameIn(k, theirs!)}, which the browser's does: fk cannot tell which of the two it is for, and does not send ${mine} to the browser. fk expected the server's part in a module of its own, that load or the server function imports.`,
        );
      }
    };
    /** stops for one that would go, and may be the page's (#569) */
    const told = (k: number, whole: boolean) => {
      const { is, name, only, by, shared, hidden } = whoseIs(k);
      // (what is left of it is the page's: only an arm goes)
      if (is !== "either" && !(is === "lost" && whole)) return;
      // (a constant may do no more than hold a value: `const size = config.size`; one the server's code alone names is its own)
      const { names, start, end } = items[k]!;
      if (is === "either" && names.length > 0 && ((by === undefined && !DOES.test(m.slice(start, end))) || all.some((j) => cut.has(j) && out(j).includes(k)))) return;
      const at = `${file}:${code.slice(0, items[k]!.start).split("\n").length}: this statement`;
      const uses = `${nameIn(k, name)}, which only the server's code uses (load, or a server function)`;
      throw new Error(
        only
          ? `${at} is for the browser, and uses ${nameIn(k, name)}, which only a server has. fk expected what it gives to be sent with the page's data, by load, or by a server function.`
          : hidden
            ? `${at} ${by === name ? `names ${uses},` : `uses ${uses}, and names ${by}`} where a page never runs it: fk cannot take that part out of it, and does not send it to the browser. fk expected typeof window === "undefined" written there, or that part in a statement of its own.`
            : is === "lost"
              ? `${at} is for the browser, and uses ${uses}: fk does not send it to the browser. fk expected ${name} in a module of its own, that both import, or a value of its own for this statement.`
              : `${at} uses ${uses}${by === undefined ? "" : `, and ${by}, which ${shared ? "either side may call" : "nothing else of the page's does"}`}: fk cannot tell which of the two it is for, and does not send ${name} to the browser. fk expected it inside if (typeof window !== "undefined") { … } when it is for the browser, or if (typeof window === "undefined") { … } when it is for the server.`,
      );
    };
    const lost = left.filter(lone);
    if (lost.length > 0) usesDropped(ran, lost);
    const gones: [k: number, whole: boolean][] = [];
    for (const k of left) {
      // (a pattern has nothing to take apart: `const { url } = db`)
      const { cut: parts, named }: Goes = items[k]!.names.length > 0 && items[k]!.eq === undefined ? { cut: true, named: [] } : goes(k);
      if (named.length === 0 && parts === true) both(k, inPage(k));
      for (const of of named) both(k, of.flatMap((part) => shownBy(k, codeOf(code, part))));
      const whole = parts === true || !split.has(k);
      if (whole || named.length > 0) gones.push([k, whole]);
      if (whole) cut.add(k);
      else cutArms(k, parts);
    }
    for (const [k, whole] of gones) told(k, whole);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith(file + ":")) throw e;
    // (code Bun cannot parse: its own error comes with the build. What it can, fk took apart where it should not (#578))
    const js = asJavaScript(code, loader);
    const it = js === undefined ? undefined : items.find((it) => asJavaScript(statementOf(code, it), loader) === undefined);
    if (js !== undefined) unread(js, bodies, route, it === undefined ? file : `${file}:${code.slice(0, it.start).split("\n").length}`, `${it === undefined ? "a statement of it" : "the statement here"} is not whole as fk reads it`, gone);
    return code;
  }
  // what an exported declaration names stays with it, for the bundler to tell
  const kept = reach(all.filter((k) => exported(k) && !isLoad(k)), new Set(live));
  for (const k of removed) if (!kept.has(k) && !isLoad(k)) cut.add(k);
  // (one a statement of the page's names, by itself or through a function, stays there)
  const run = reach(ran, undefined, inPage);
  for (const k of going) if (loads.has(k) || !run.has(k)) cut.add(k);
  usesDropped(ran);
  const edits: Edit[] = [];
  const blank = (start: number, end: number, by = "") => edits.push({ start, end, text: by + "\n".repeat(code.slice(start, end).split("\n").length - 1) });
  for (const part of armsCut) blank(...part.range, without(part));
  const own = new Set(["$fkServer", ...a.imports.filter((d) => d.spec === "fk").flatMap((d) => d.named.map(([, l]) => l))]);
  const lists = new Map<number, number[]>();
  for (const k of all) {
    const it = items[k]!;
    if (it.decl !== undefined) lists.set(it.decl.kw[0], [...(lists.get(it.decl.kw[0]) ?? []), k]);
    else if (cut.has(k)) blank(it.start, it.end);
  }
  for (const [start, ks] of lists) {
    if (ks.every((k) => cut.has(k))) {
      blank(start, items[ks[0]!]!.decl!.stmtEnd);
      continue;
    }
    for (const k of ks) {
      const { start: at, eq, end, pure, names } = items[k]!;
      // (a pattern: its names, as there is nothing to take apart)
      if (eq === undefined && cut.has(k)) blank(at, end, `${/[\w$]/.test(code[at - 1] ?? "") ? " " : ""}${names.map((n) => `${n} = undefined`).join(", ")}`);
      if (eq === undefined || eq < 0) continue;
      if (cut.has(k)) blank(eq + 1, end, " undefined");
      else if (removed.has(k) && !pure && !isLoad(k) && !/\bawait\b/.test(m.slice(eq, end))) {
        // (a server function's call, a signal: no effect, and fk dev reads `const n = signal(` to name it)
        if (own.has(/^\s*([\w$\u0080-\uffff]*)/.exec(m.slice(eq + 1, end))![1]!)) continue;
        const from = eq + 1;
        edits.push({ start: from, end: from, text: " /* @__PURE__ */ (() => (" }, { start: end, end, text: "))()" });
      }
    }
  }
  for (const k of cut) for (const n of items[k]!.names) for (const as of listed.get(n) ?? []) if (!isLoad(k)) gone = new Set([...gone, as]);
  /** `import "./b"`, of an `export { a } from "./b"` */
  const bareOf = (start: number, end: number) => {
    const from = /(?<![\w$\u0080-\uffff])from\s*(?=["'])/.exec(m.slice(start, end));
    return from === null ? "" : `import ${/^(["'])[^"']*\1/.exec(code.slice(start + from.index + from[0].length, end))![0]};`;
  };
  // the lists they are in (`export { a, b }`, `export { a } from "./b"`)
  if (gone.size > 0)
    for (const [start, end] of a.stmts) {
      const x = /^\s*export\s*(?:\{([^}]*)\}|\*\s*as\s+([\w$\u0080-\uffff]+))/.exec(m.slice(start, end));
      if (x === null) continue;
      if (x[2] !== undefined) {
        if (gone.has(x[2])) blank(start, end, asked(x[2]) ? bareOf(start, end) : "");
        continue;
      }
      const open = start + x[0].indexOf("{") + 1;
      const list = listText(code.slice(open, start + x[0].length - 1)).split(",").filter((s) => s.trim() !== "");
      const nameOf = (s: string) => s.trim().replace(/^[^]*\sas\s+/, "").replace(/^(["'])([^]*)\1$/, "$2");
      const stay = list.filter((s) => !gone.has(nameOf(s)));
      if (stay.length === list.length) continue;
      if (stay.length === 0) blank(start, end, list.some((s) => asked(nameOf(s))) ? bareOf(start, end) : "");
      else blank(open, start + x[0].length - 1, stay.join(",").replace(/\s*\n\s*/g, " "));
    }
  let res = code;
  for (const e of ended(code, a.stmts, edits).sort((x, y) => y.start - x.start || y.end - x.end)) res = res.slice(0, e.start) + e.text + res.slice(e.end);
  return res;
}

/**
 * A module's code without what the page never comes to that names an import its module does not have there: with
 * `const report = () => send(…)`, not called yet, Bun looks for `send` before it drops `report`, and `lib/stats.ts` is
 * without it when nothing of the page's uses it (#584). `idle`: the names of such, and of such imports, by the graph
 * (see server-exports.ts); one that something here names stays. What is imported still loads, for what it does then,
 * but for what only the server uses (`false` there).
 */
export function withoutIdle(code: string, idle: Map<string, boolean>, loader: "tsx" | "ts" | "js"): string {
  const a = idle.size === 0 ? "" : scan(code, undefined, loader === "tsx");
  if (typeof a === "string") return code;
  const { items } = a;
  const listed = new Set([...a.exports.values()].flatMap((e) => (e.kind === "local" ? [e.local] : [])));
  const goes = new Set(items.keys().filter((k) => items[k]!.names.length > 0 && items[k]!.pure && items[k]!.names.every((n) => idle.has(n) && !listed.has(n))));
  for (let size = -1; size !== goes.size; ) {
    size = goes.size;
    for (const [k, it] of items.entries()) if (!goes.has(k)) for (const r of it.refs) for (const j of a.declared.get(r) ?? []) goes.delete(j);
  }
  const edits: Edit[] = [];
  const blank = (start: number, end: number, by = "") => edits.push({ start, end, text: by + "\n".repeat(code.slice(start, end).split("\n").length - 1) });
  for (const k of goes) {
    const { start, end, eq, decl } = items[k]!;
    if (decl === undefined) blank(start, end);
    else if (items.every((it, j) => it.decl?.kw[0] !== decl.kw[0] || goes.has(j))) decl.last && blank(decl.kw[0], decl.stmtEnd);
    else if (eq !== undefined && eq >= 0) blank(eq + 1, end, " undefined");
  }
  const stays = new Set([...listed, ...items.flatMap((it, k) => (goes.has(k) ? [] : [...it.refs]))]);
  const went = new Set([...goes].flatMap((k) => [...items[k]!.refs]));
  for (const { spec, named, ns, start, end } of a.imports) {
    const out = named.filter(([, l]) => (idle.has(l) || went.has(l)) && !stays.has(l));
    if (out.length === 0) continue;
    // (a type's name goes too: with nothing else there, Bun would take the import for one of types only)
    const left = named.filter(([, l]) => stays.has(l));
    const from = /(?<![\w$\u0080-\uffff])from(?=\s*["'])/.exec(a.m.slice(start, end))!.index + start;
    if (left.length === 0 && ns === undefined && (isBuiltin(spec) || out.some(([, l]) => idle.get(l) === false))) {
      blank(start, end);
      continue;
    }
    const byDefault = left.find(([n]) => n === "default")?.[1];
    const list = left.filter(([, l]) => l !== byDefault).map(([n, l]) => (n === l ? n : `${/^[\w$\u0080-\uffff]+$/.test(n) ? n : JSON.stringify(n)} as ${l}`));
    const clause = [...(byDefault === undefined ? [] : [byDefault]), ...(ns === undefined ? [] : [`* as ${ns}`]), ...(list.length === 0 ? [] : [`{ ${list.join(", ")} }`])].join(", ");
    blank(start + "import".length, clause === "" ? from + "from".length : from, clause === "" ? "" : ` ${clause} `);
  }
  let res = code;
  for (const e of ended(code, a.stmts, edits).sort((x, y) => y.start - x.start || y.end - x.end)) res = res.slice(0, e.start) + e.text + res.slice(e.end);
  return res;
}
