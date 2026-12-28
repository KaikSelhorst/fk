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
// and names the server's (`function setup() { db = connect(key) }`, then
// `setup()`) is the server's too, with it, unless it also names something of
// the browser's that does more than hold a value: then both stay.
import { asJavaScript, BROWSER } from "./kept";
import { importsOf, scan, statements } from "./split";

const PROBE = "fk:probe";

/** Which of `names` the code names, by Bun's parser: each an import, the ones it keeps are used. */
function named(code: string, names: string[], loader: "tsx" | "ts" | "js"): Set<string> {
  if (names.length === 0 || code.trim() === "") return new Set();
  const out = new Bun.Transpiler({ loader, trimUnusedImports: true, tsconfig: { compilerOptions: { jsx: "react-jsx", jsxImportSource: "fk" } } }).transformSync(`import { ${names.join(", ")} } from "${PROBE}";\n${code}`);
  return new Set(importsOf(out).flatMap((d) => (d.spec === PROBE ? d.named.map(([, l]) => l) : [])));
}

/**
 * `code` (a module for the browser, `load` still in it when `route`) without
 * what only the server uses; `bodies`: the server functions' code, removed
 * from it already; `gone`: its exports only the server uses (see
 * server-exports.ts), removed too; `used`: whether the browser's code
 * imports an export: one with an effect that nothing imports runs as a
 * statement does. Its lines are kept. As it came when fk
 * cannot read it.
 */
export function withoutServerOnly(code: string, bodies: string[], route: boolean, loader: "tsx" | "ts" | "js", file: string, gone: Set<string> = new Set(), used: (name: string) => boolean = () => true): string {
  let a = scan(code);
  if (typeof a === "string") {
    // (a namespace: read as the JavaScript it is, or the whole module would keep what only the server uses)
    const js = asJavaScript(code, loader);
    if (js === undefined || typeof (a = scan(js)) === "string") return code;
    code = js;
  }
  const { items, declared, m } = a;
  const text = (k: number) => {
    const it = items[k]!;
    return it.decl === undefined ? code.slice(it.start, it.end) : `const ${code.slice(it.start, it.end)};`;
  };
  /** the items of the exports that go */
  const going = new Set([...gone].flatMap((n) => {
    const e = a.exports.get(n);
    return e?.kind === "local" ? (declared.get(e.local) ?? []) : [];
  }));
  const isLoad = (k: number) => going.has(k) || (route && items[k]!.names.some((n) => n === "load" || n === "paths"));
  const listed = new Map<string, string[]>();
  for (const [name, e] of a.exports) if (e.kind === "local") listed.set(e.local, [...(listed.get(e.local) ?? []), name]);
  const exported = (k: number) => {
    const as = items[k]!.names.flatMap((n) => listed.get(n) ?? []);
    return as.length > 0 && (items[k]!.pure || as.some((n) => n === "default" || used(n)));
  };
  /** what the removed code may name: every declaration but load's own */
  const names = [...declared.keys()].filter((n) => n !== "default" && /^[\w$\u0080-\uffff]+$/.test(n) && (gone.size > 0 || !declared.get(n)!.some(isLoad)));
  const known = new Map<number, number[]>();
  /** the items an item names */
  const out = (k: number): number[] => {
    let r = known.get(k);
    // (its own text first: most name none, and are not parsed)
    if (r === undefined) known.set(k, (r = [...items[k]!.refs].some((n) => declared.has(n)) ? [...named(text(k), names.filter((n) => !items[k]!.names.includes(n)), loader)].flatMap((n) => declared.get(n)!) : []));
    return r;
  };
  const reach = (from: Iterable<number>, into = new Set<number>()) => {
    const next = [...from];
    for (let k = next.pop(); k !== undefined; k = next.pop()) if (!into.has(k)) into.add(k), next.push(...out(k));
    return into;
  };
  const all = items.map((_, k) => k);
  let removed: Set<number>;
  let live: Set<number>;
  const cut = new Set<number>();
  try {
    // what the removed code names, and what that names
    removed = reach([...bodies.map((b) => `f(${b});`).flatMap((b) => [...named(b, names, loader)]).flatMap((n) => declared.get(n)!), ...all.filter(isLoad).flatMap(out)]);
    if (removed.size === 0 && gone.size === 0) return code;
    // what the module gives the others, and what that names
    live = reach(all.filter((k) => exported(k) && !isLoad(k) && !(removed.has(k) && !items[k]!.pure)));
    // the statements: each stays, with what it names, unless it names what is the server's
    const server = (k: number) => removed.has(k) && !live.has(k);
    /** holds a value only: named by both sides, it says nothing of whose what names it is */
    const inert = (k: number) => items[k]!.pure && !items[k]!.mutable && !/=>|\bfunction\b|\bclass\b/.test(m.slice(items[k]!.start, items[k]!.end));
    /** the imports the browser's part names */
    const taken = () => new Set([...live].flatMap((k) => [...items[k]!.refs].filter((r) => !declared.has(r))));
    /** a declaration only statements use, that names the server's (see the top) */
    const theirs = (k: number, imported: Set<string>, path: number[] = []): boolean =>
      server(k) ||
      (items[k]!.pure && !live.has(k) && !path.includes(k) && !BROWSER.test(m.slice(items[k]!.start, items[k]!.end)) && out(k).some((j) => theirs(j, imported, [...path, k])) && !out(k).some((j) => live.has(j) && !inert(j)) && ![...items[k]!.refs].some((r) => imported.has(r)));
    // (a constant nothing exports or removes runs as a statement does)
    let left = all.filter((k) => items[k]!.names.length === 0 || (!items[k]!.pure && !exported(k) && !isLoad(k) && !removed.has(k)));
    for (let more = true; more; ) {
      const imported = taken();
      left = left.filter((k) => !live.has(k) || items[k]!.names.length === 0);
      const stay = left.filter((k) => {
        const of = out(k);
        return !of.some((j) => theirs(j, imported)) || (!of.some(server) && of.some((j) => live.has(j) && !inert(j)));
      });
      more = stay.length > 0;
      left = left.filter((k) => !stay.includes(k));
      reach(stay, live);
    }
    const imported = taken();
    for (const k of all) if (!removed.has(k) && !isLoad(k) && theirs(k, imported)) cut.add(k);
    for (const k of left) {
      const of = out(k);
      const shared = of.some(server) ? of.find((j) => live.has(j)) : undefined;
      if (shared !== undefined) {
        const [mine, theirs] = [of.find(server)!, shared].map((j) => items[j]!.names[0]);
        throw new Error(
          `${file}:${code.slice(0, items[k]!.start).split("\n").length}: this statement uses ${mine}, which only the server's code uses (load, or a server function), and ${theirs}, which the browser's does: fk cannot tell which of the two it is for, and does not send ${mine} to the browser. fk expected the server's part in a module of its own, that load or the server function imports.`,
        );
      }
      cut.add(k);
    }
  } catch (e) {
    // (code Bun cannot parse: its own error comes with the build)
    if (e instanceof Error && e.message.startsWith(file + ":")) throw e;
    return code;
  }
  // what an exported declaration names stays with it, for the bundler to tell
  const kept = reach(all.filter((k) => exported(k) && !isLoad(k)), new Set(live));
  for (const k of removed) if (!kept.has(k) && !isLoad(k)) cut.add(k);
  for (const k of going) cut.add(k);
  const edits: { start: number; end: number; text: string }[] = [];
  const blank = (start: number, end: number, by = "") => edits.push({ start, end, text: by + "\n".repeat(code.slice(start, end).split("\n").length - 1) });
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
      const { eq, end, pure } = items[k]!;
      if (eq === undefined || eq < 0) continue;
      if (cut.has(k)) blank(eq + 1, end, " undefined");
      else if (removed.has(k) && !pure && !isLoad(k) && !/\bawait\b/.test(m.slice(eq, end))) {
        // (a server function's call, a signal: no effect, and fk dev reads `const n = signal(` to name it)
        if (own.has(/^\s*([\w$]*)/.exec(m.slice(eq + 1, end))![1]!)) continue;
        const from = eq + 1;
        const to = from + m.slice(from, end).trimEnd().length;
        edits.push({ start: from, end: from, text: " /* @__PURE__ */ (() => (" }, { start: to, end: to, text: "))()" });
      }
    }
  }
  for (const k of cut) for (const n of items[k]!.names) for (const as of listed.get(n) ?? []) if (!isLoad(k)) gone = new Set([...gone, as]);
  // the lists they are in (`export { a, b }`, `export { a } from "./b"`)
  if (gone.size > 0)
    for (const [start, end] of statements(m)) {
      const x = /^\s*export\s*(?:\{([^}]*)\}|\*\s*as\s+([\w$]+))/.exec(m.slice(start, end));
      if (x === null) continue;
      if (x[2] !== undefined) {
        if (gone.has(x[2])) blank(start, end);
        continue;
      }
      const open = start + x[0].indexOf("{") + 1;
      const list = code.slice(open, start + x[0].length - 1).split(",").filter((s) => s.trim() !== "");
      const stay = list.filter((s) => !gone.has(s.trim().replace(/^[^]*\sas\s+/, "").replace(/^(["'])([^]*)\1$/, "$2")));
      if (stay.length === list.length) continue;
      if (stay.length === 0) blank(start, end);
      else blank(open, start + x[0].length - 1, stay.join(",").replace(/\s*\n\s*/g, " "));
    }
  let res = code;
  for (const e of edits.sort((x, y) => y.start - x.start || y.end - x.end)) res = res.slice(0, e.start) + e.text + res.slice(e.end);
  return res;
}
