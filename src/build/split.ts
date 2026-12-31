// A module split by export (fk build, the browser's bundle: see the plugin's
// `split`). Bun, like every bundler, splits shared code by module: a file of
// many components shared by pages is one chunk with every export some page
// uses, loaded whole by each. Here a module becomes parts, each an export and
// what only it uses, and an import names the parts it needs
// (`import { A } from "./m"` → `"/app/m.tsx?fk-part=2"`).
//
// What the split keeps, so that no app sees a difference:
//
//   - the module's code that does something when it runs (a call, an effect,
//     a `new`, an assignment, a class with static code) is its base part,
//     with all it uses; every part and every import of the module imports
//     the base, so that code runs once, when anything of the module is first
//     imported, as the whole module's did. The modules it imports are the
//     base's imports too (their own code runs as it did). Only code with no
//     effect when it runs is split off: functions, components, literals, the
//     compiler's templates (/* @__PURE__ */), fk's `signal(…)`;
//   - a top-level `let` or `var` and every declaration that uses it are one
//     part (an import is read-only), and declarations that use each other in
//     a cycle are one part (no order to get wrong);
//   - an import that takes the whole module (`import * as m`, `import()`, a
//     package's import) gets the module's file, which re-exports the parts:
//     the same parts, so nothing runs or is loaded twice;
//   - a module fk cannot read with certainty stays whole (see `whole`).
//
// Not a parser: the code is masked (strings, comments, regexes blanked, see
// mask), cut into its top-level statements, and the names each one uses
// listed. A name seen where it is not a reference (a property key, a local
// that shadows it) only adds a dependency: a part can be bigger, never
// missing code. A part keeps the file's text in place, the rest blanked: its
// lines and columns are the file's.
import { mask } from "./server-fns";

/** An import declaration: `import d, { a, b as c } from "spec"`. */
export interface ImportDecl {
  spec: string;
  /** imported name → local name ("default" for a default import) */
  named: [string, string][];
  /** `import * as ns` */
  ns?: string;
  start: number;
  end: number;
}

/** What one of the module's exports is. */
export type Export =
  | { kind: "local"; local: string }
  | { kind: "re"; spec: string; name: string }
  | { kind: "ns"; spec: string };

/** What a route exports for the server. */
export const LOADS = ["load", "paths"];

/** A top-level statement (or one declarator of a `const`/`let`/`var` with several). */
export interface Item {
  start: number;
  end: number;
  /** the runtime names it declares */
  names: string[];
  /** no effect when it runs */
  pure: boolean;
  /** declares a `let`/`var` (written to after) */
  mutable: boolean;
  /** module-level names it reads (filled after) */
  refs: Set<string>;
  /** what its own text exports: its names (`export const`), "default" (`export default`), or nothing */
  exported: "named" | "default" | false;
  /** a declarator's `=` (below 0: none); not of a pattern (`{ a = 1 } = b`), whose defaults are its code too */
  eq?: number;
  /** part of a `const a = 1, b = 2`: the keyword's range and the statement's end */
  decl?: { kw: [number, number]; stmtEnd: number; last: boolean };
}

export interface Analysis {
  imports: ImportDecl[];
  exports: Map<string, Export>;
  /** `export * from "spec"` */
  stars: string[];
  /** re-exports and side-effect imports, in order: the base imports each */
  specs: string[];
  items: Item[];
  /** each item's part; part 0 is the base */
  partOf: number[];
  parts: number;
  /** a part's local names (what other parts import from it), by part */
  locals: string[][];
  /** local name → part */
  where: Map<string, number>;
  /** the base has code that runs (or imports): every import of the module imports it */
  base: boolean;
}

/** A declaration's keyword, whole: `importância` and `import$` are names. */
const KEYWORD_START =
  /^(?:(?:export|const|var|(?:async\s+)?function|(?:abstract\s+)?class|interface|declare|enum)(?![\w$\u0080-\uffff])|import(?![\w$\u0080-\uffff])(?!\s*[.(])|let(?![\w$\u0080-\uffff])(?=\s*[\w$\u0080-\uffff[{])|type\s+[\w$\u0080-\uffff]+\s*[=<]|@)/;
/** A part with fewer characters of code than this goes in the base (see analyze). */
const SMALL = 800;
const IDENT = /[A-Za-z_$\u0080-￿][\w$\u0080-￿]*/g;
const RESERVED = new Set(
  "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await async of as from type get set undefined NaN Infinity satisfies keyof readonly declare abstract".split(" "),
);

/**
 * The module's parts, or why it stays whole (a string). `code` is what the
 * browser's build compiled (no JSX left); `pureCalls`: the local names whose
 * call has no effect (fk's `signal`); `small`: a part with less code goes in
 * the base. `jsx`: see scan.
 */
export function analyze(code: string, pureCalls: (imports: ImportDecl[]) => Set<string> = () => new Set(), small = SMALL, jsx = false): Analysis | string {
  if (/(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)import\s*\.\s*meta\b/.test(mask(code, false))) return "import.meta (a part's URL is not the file's)";
  const read = scan(code, pureCalls, jsx);
  if (typeof read === "string") return read;
  // (a name an eval's text has is not renamed, nor is it known in another part)
  if (HIDING.test(read.m)) return "eval, with or CommonJS";
  const { m, imports, exports, stars, specs, items, declared } = read;

  // parts: union-find over the items
  const parent = items.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  // a name declared twice (`var a; var a`) is one item's
  for (const ks of declared.values()) for (const k of ks) union(k, ks[0]!);
  // a let/var with every item that uses it
  items.forEach((it, k) => {
    for (const r of it.refs) {
      const ks = declared.get(r);
      if (ks !== undefined && ks.some((j) => items[j]!.mutable)) union(k, ks[0]!);
    }
  });
  // cycles: items that reach each other
  const out = items.map((it) => [...it.refs].flatMap((r) => declared.get(r) ?? []));
  for (const scc of components(out)) for (const k of scc) union(k, scc[0]!);
  // the base: what runs, and all it uses
  const inBase = new Set<number>();
  const visit = (k: number) => {
    if (inBase.has(find(k))) return;
    inBase.add(find(k));
    items.forEach((_, j) => {
      if (find(j) === find(k)) for (const n of out[j]!) visit(n);
    });
  };
  items.forEach((it, k) => {
    if (!it.pure) visit(k);
  });
  // a part nothing imports from outside (not exported) and only one part uses goes in that part:
  // no module of its own for a template or a helper of one component
  const exportedLocals = new Set<string>();
  for (const e of exports.values()) if (e.kind === "local") exportedLocals.add(e.local);
  const root = (k: number) => (inBase.has(find(k)) ? -1 : find(k));
  for (let changed = true; changed; ) {
    changed = false;
    const users = new Map<number, Set<number>>();
    const open = new Set<number>();
    items.forEach((it, k) => {
      const r = root(k);
      if (it.exported !== false || it.names.some((n) => exportedLocals.has(n))) open.add(r);
      for (const j of out[k]!) {
        const rj = root(j);
        if (rj !== r) users.set(rj, (users.get(rj) ?? new Set()).add(r));
      }
    });
    for (const [r, us] of users) {
      if (r === -1 || open.has(r) || us.size !== 1) continue;
      const [u] = us;
      const into = items.findIndex((_, k) => root(k) === u);
      // into the base: with all it uses (the base imports from no part)
      if (u === -1) items.forEach((_, k) => find(k) === r && visit(k));
      else union(r, into);
      changed = true;
      break;
    }
  }
  // a part with little code (under SMALL characters) costs more as a chunk of its own (its imports
  // and exports, a request) than in the base, when it brings nothing more there
  const size = new Map<number, number>();
  items.forEach((it, k) => {
    const r = root(k);
    size.set(r, (size.get(r) ?? 0) + code.slice(it.start, it.end).replace(/\s+/g, "").length);
  });
  for (const [r, n] of size) {
    if (r === -1 || n >= small) continue;
    const closed = items.every((_, k) => root(k) !== r || out[k]!.every((j) => root(j) === r || root(j) === -1));
    if (closed) items.forEach((_, k) => find(k) === r && visit(k));
  }
  const ids = new Map<number, number>();
  const partOf = items.map((_, k) => {
    const r = find(k);
    if (inBase.has(r)) return 0;
    if (!ids.has(r)) ids.set(r, ids.size + 1);
    return ids.get(r)!;
  });
  const parts = ids.size + 1;
  // nothing an import could leave out: no part but the base, or one part and a base with no export
  const baseExports = items.some((it, k) => partOf[k] === 0 && (it.exported !== false || it.names.some((n) => exportedLocals.has(n))));
  // (a module that re-exports others is kept: an import from it goes where the export is)
  const reexports = stars.length > 0 || [...exports.values()].some((e) => e.kind !== "local");
  if (!reexports && (parts === 1 || (parts === 2 && !baseExports))) return "one part: nothing to split";
  const locals: string[][] = Array.from({ length: parts }, () => []);
  const where = new Map<string, number>();
  items.forEach((it, k) => {
    for (const n of it.names) {
      if (n === "default" && it.exported === "default") continue;
      if (!where.has(n)) locals[partOf[k]!]!.push(n);
      where.set(n, partOf[k]!);
    }
    if (it.exported === "default") where.set("default", partOf[k]!);
  });
  const base = partOf.includes(0) || specs.length > 0;
  return { imports, exports, stars, specs, items, partOf, parts, locals, where, base };
}

/** Whether the masked code writes to `name` (`name = …`, `name += …`, `name++`): a local of that name too (a bigger part, never a broken one). */
export function assigned(m: string, name: string): boolean {
  const n = name.replace(/\$/g, "\\$");
  return new RegExp(`(?<![\\w$\\u0080-\\uffff.])${n}\\s*(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)?=(?![=>])|(?:\\+\\+|--)\\s*${n}(?![\\w$\\u0080-\\uffff])|(?<![\\w$\\u0080-\\uffff.])${n}\\s*(?:\\+\\+|--)`).test(m);
}

/** A module read (see analyze): its imports, exports and top-level items, each item's references filled. */
export interface Scan {
  /** the code masked */
  m: string;
  /** its top-level statements (see statements) */
  stmts: [number, number][];
  imports: ImportDecl[];
  exports: Map<string, Export>;
  stars: string[];
  specs: string[];
  items: Item[];
  /** a top-level name → the items that declare it */
  declared: Map<string, number[]>;
}

/** What is CommonJS's, or runs a text as code. */
const HIDING = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(?:(?:eval|require|with)\s*\(|module\.exports|exports\.)/;
/** A statement only a module has. */
const MODULE = /^\s*(?:export(?![\w$\u0080-\uffff])|import(?![\w$\u0080-\uffff])(?!\s*[.(]))/;
/** `eval("…")`, which reads the names around it (`window.eval` and `(0, eval)(…)` do not). */
export const EVAL = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)eval\s*\(/;

/**
 * `m`, a module's masked code, with a `#` where each regex and element of `code` starts and ends: all blank, a
 * statement, an `if`'s arm or a value that starts with one was read from after it (`.test(title)`), which is no code (#578).
 */
function marked(m: string, code: string, values: [number, number][]): string {
  const blank = values.filter(([from]) => code[from] === "/" || code[from] === "<");
  if (blank.length === 0) return m;
  const out = m.split("");
  for (const [from, to] of blank) for (const k of [from, to - 1]) if (out[k] === " ") out[k] = "#";
  return out.join("");
}

/**
 * A module's imports, exports and top-level statements, or why fk cannot
 * read it for certain (a string): analyze's reading, without its parts. Its
 * items keep the file's positions. `jsx`: it may have some, as the compiler
 * leaves a `<head>` (the `/` of a `</p>;` starts no regex there).
 */
export function scan(code: string, pureCalls: (imports: ImportDecl[]) => Set<string> = () => new Set(), jsx = false): Scan | string {
  const values: [number, number][] = [];
  const tags: { name: string; at: number }[] = [];
  const masked = mask(code, jsx, tags, false, values);
  const stmts = statements(code, masked, values);
  const m = marked(masked, code, values);
  // (`import x = require("./x")`, `export = x`: TypeScript's, read as the JavaScript they are)
  if (/(?<![\w$\u0080-\uffff])(?:export\s*=|import\s+[\w$\u0080-\uffff]+\s*=\s*require)/.test(m)) return "CommonJS written as TypeScript has it";
  // in a module, `require("./x")` and `module.exports` hide no name, and `with (x)` is an error; what has no import and
  // no export is CommonJS when it has one of them, and says nothing for certain of what it gives the others
  if (HIDING.test(m) && !stmts.some(([s, e]) => MODULE.test(m.slice(s, e)))) return "eval, with or CommonJS";
  const imports: ImportDecl[] = [];
  const exports = new Map<string, Export>();
  const stars: string[] = [];
  const specs: string[] = [];
  const items: Item[] = [];
  /** export lists (`export { a as b }`): their locals, resolved once every item is known */
  const lists: [string, string][] = [];
  const str = (at: number) => {
    const q = m[at]!;
    const end = code.indexOf(q, at + 1);
    return code.slice(at + 1, end);
  };
  for (const [start, end] of stmts) {
    const t = m.slice(start, end);
    const lead = t.length - t.trimStart().length;
    const s = start + lead;
    const head = m.slice(s, end);
    let x: RegExpExecArray | null;
    // import …
    if (/^import(?![\w$\u0080-\uffff])(?!\s*[.(])/.test(head)) {
      const d = parseImport(code, m, head, s, end);
      if (d === "type") continue;
      if (d === null) return "an import fk cannot read";
      specs.push(d.spec);
      imports.push(d);
      continue;
    }
    if ((x = /^export\s+(?:type\s+)?\{/.exec(head))) {
      const close = head.indexOf("}");
      const rest = head.slice(close + 1);
      const typeOnly = /^export\s+type(?![\w$\u0080-\uffff])/.test(head);
      // (from the file's text: a name may be a string, `"a-b"`, blank in the masked one)
      const list = named(code.slice(s + x[0].length, s + close));
      const from = /^\s*from\s*["']/.exec(rest);
      if (from) {
        const spec = str(s + close + 1 + from[0].length - 1);
        if (!typeOnly) {
          specs.push(spec);
          for (const [a, b] of list) exports.set(b, { kind: "re", spec, name: a });
        }
      } else if (!typeOnly) for (const [a, b] of list) lists.push([a, b]);
      continue;
    }
    if ((x = /^export\s*\*\s*(?:as\s+([\w$\u0080-\uffff]+)\s*)?from\s*["']/.exec(head))) {
      const spec = str(s + x[0].length - 1);
      specs.push(spec);
      if (x[1]) exports.set(x[1], { kind: "ns", spec });
      else stars.push(spec);
      continue;
    }
    // types and declarations of types: nothing at runtime
    if (/^(?:export\s+)?(?:(?:declare|interface)(?![\w$\u0080-\uffff])|type\s+[\w$\u0080-\uffff]+\s*[=<])/.test(head)) continue;
    const exported = /^export(?![\w$\u0080-\uffff])/.test(head);
    const body = exported ? head.replace(/^export\s+/, "") : head;
    const off = s + (head.length - body.length);
    // export default …
    if ((x = /^default(?![\w$\u0080-\uffff])\s*/.exec(body))) {
      const rest = body.slice(x[0].length);
      const fn = /^(?:async\s+)?function(?![\w$\u0080-\uffff])\s*\*?\s*([\w$\u0080-\uffff]+)?/.exec(rest) ?? /^class(?![\w$\u0080-\uffff])\s*([\w$\u0080-\uffff]+)?/.exec(rest);
      const local = fn?.[1];
      const cls = fn !== null && /^class(?![\w$\u0080-\uffff])/.test(rest);
      const pure = fn !== null ? !cls || pureClass(m, off + x[0].length, end) : pureExpr(code, m, off + x[0].length, end, new Set());
      items.push({ start: s, end, names: [local ?? "default"], pure, mutable: false, refs: new Set(), exported: "default" });
      exports.set("default", { kind: "local", local: local ?? "default" });
      continue;
    }
    // a namespace's code (TypeScript's, `namespace Util {}`): a value of its own, kept whole
    if (/^(?:namespace|module)\s+[\w$\u0080-\uffff]/.test(body)) return "a namespace";
    if ((x = /^(?:async\s+)?function(?![\w$\u0080-\uffff])\s*\*?\s*([\w$\u0080-\uffff]+)/.exec(body))) {
      // written to (`handler = f`, here or in a function): as a let, one part with what writes it (an import is read-only)
      items.push({ start: s, end, names: [x[1]!], pure: true, mutable: assigned(m, x[1]!), refs: new Set(), exported: exported && "named" });
      if (exported) exports.set(x[1]!, { kind: "local", local: x[1]! });
      continue;
    }
    if ((x = /^(?:abstract\s+)?class\s+([\w$\u0080-\uffff]+)/.exec(body))) {
      items.push({ start: s, end, names: [x[1]!], pure: pureClass(m, off, end), mutable: assigned(m, x[1]!), refs: new Set(), exported: exported && "named" });
      if (exported) exports.set(x[1]!, { kind: "local", local: x[1]! });
      continue;
    }
    if ((x = /^(?:const\s+)?enum\s+([\w$\u0080-\uffff]+)/.exec(body))) {
      items.push({ start: s, end, names: [x[1]!], pure: true, mutable: false, refs: new Set(), exported: exported && "named" });
      if (exported) exports.set(x[1]!, { kind: "local", local: x[1]! });
      continue;
    }
    if ((x = /^(const|let|var)(?![\w$\u0080-\uffff])\s*/.exec(body))) {
      const mutable = x[1] !== "const";
      const kw: [number, number] = [s, off + x[1]!.length];
      const ds = declarators(code, m, off + x[0].length, end);
      if (ds === null) {
        // a pattern alone (a getter may run), or declarators fk cannot tell apart: one item, with effects
        const names = patternNames(m.slice(off + x[0].length, end));
        items.push({ start: s, end, names, pure: false, mutable, refs: new Set(), exported: exported && "named" });
        if (exported) for (const n of names) exports.set(n, { kind: "local", local: n });
        continue;
      }
      const pc = pureCalls(imports);
      ds.forEach((d, k) => {
        items.push({
          start: d.start,
          end: d.end,
          names: d.names,
          // (a pattern: a getter may run)
          pure: d.eq === undefined ? false : d.eq < 0 || pureExpr(code, m, d.eq + 1, d.end, pc),
          mutable,
          refs: new Set(),
          exported: exported && "named",
          eq: d.eq,
          decl: { kw, stmtEnd: end, last: k === ds.length - 1 },
        });
        if (exported) for (const n of d.names) exports.set(n, { kind: "local", local: n });
      });
      continue;
    }
    // an empty statement: nothing
    if (head.trim() === ";") continue;
    // anything else: code that runs (a call, a statement)
    items.push({ start: s, end, names: [], pure: false, mutable: false, refs: new Set(), exported: false });
  }
  if (items.some((it) => it.exported === "named" && it.names.includes("default"))) return "a name default";

  // the names: declared at the top, imported
  const declared = new Map<string, number[]>();
  items.forEach((it, k) => {
    for (const n of it.names) declared.set(n, [...(declared.get(n) ?? []), k]);
  });
  const imported = new Set<string>();
  for (const d of imports) {
    for (const [, l] of d.named) imported.add(l);
    if (d.ns) imported.add(d.ns);
  }
  for (const [a, b] of lists) {
    if (!declared.has(a)) {
      // an imported name exported again (`import { a } …; export { a }`): a re-export
      const d = imports.find((i) => i.named.some(([, l]) => l === a) || i.ns === a);
      if (d === undefined) return `export { ${a} }: fk cannot find ${a}`;
      exports.set(b, d.ns === a ? { kind: "ns", spec: d.spec } : { kind: "re", spec: d.spec, name: d.named.find(([, l]) => l === a)![0] });
    } else exports.set(b, { kind: "local", local: a });
  }
  for (const it of items) {
    // (what an eval's text names, it names: its text is read as code)
    const text = (EVAL.test(m.slice(it.start, it.end)) ? code : m).slice(it.start, it.end);
    for (const id of idents(text)) if ((declared.has(id) || imported.has(id)) && !it.names.includes(id)) it.refs.add(id);
    // (`<Row />`, `<ui.Row />`: blank in the masked code)
    for (const { name, at } of tags) {
      const id = name.split(".")[0]!;
      if (at >= it.start && at < it.end && (declared.has(id) || imported.has(id)) && !it.names.includes(id)) it.refs.add(id);
    }
  }
  return { m, stmts, imports, exports, stars, specs, items, declared };
}

/**
 * Part `part`'s code: the file's text, what is not the part's blanked (lines
 * kept), then its imports: from the module's other parts, from the modules
 * the file imports (the names it uses), and, in the base, every module the
 * file imports in order (what they run runs as it did). `self(k)`: part k's
 * specifier.
 */
export function partCode(code: string, a: Analysis, part: number, self: (k: number) => string): string {
  const out = code.replace(/[^\n]/g, " ").split("");
  const keep = (from: number, to: number) => {
    for (let i = from; i < to; i++) out[i] = code[i]!;
  };
  const written = new Set<string>();
  // a declaration's declarators that are the part's: its keyword once, each kept, a comma between, a `;` after the last
  const lists = new Map<number, Item[]>();
  a.items.forEach((it, k) => {
    if (a.partOf[k] !== part) return;
    if (it.decl === undefined) return keep(it.start, it.end);
    lists.set(it.decl.kw[0], [...(lists.get(it.decl.kw[0]) ?? []), it]);
  });
  let tail = "";
  for (const ds of lists.values()) {
    keep(ds[0]!.decl!.kw[0], ds[0]!.decl!.kw[1]);
    ds.forEach((d, k) => {
      keep(d.start, d.end);
      const sep = k === ds.length - 1 ? ";" : ",";
      if (d.end >= code.length) tail += sep;
      else out[d.end] = code[d.end] === "\n" ? sep + "\n" : sep;
    });
  }
  // (what is above it in the part may be another statement than in the file, and go on with it: see ended)
  for (const [k, it] of a.items.entries()) {
    if (a.partOf[k] !== part || it.decl !== undefined || it.start === 0 || !goesOn(code, it.start) || out[it.start - 1]!.includes(";")) continue;
    const above = out[it.start - 1]!;
    out[it.start - 1] = above === "\n" ? ";\n" : above === " " ? ";" : above + ";";
  }
  const text = out.join("") + tail;
  const used = new Set<string>();
  a.items.forEach((it, k) => {
    if (a.partOf[k] === part) for (const r of it.refs) used.add(r);
  });
  const lines: string[] = [];
  if (part === 0) for (const spec of a.specs) lines.push(`import ${JSON.stringify(spec)};`);
  else if (a.base) lines.push(`import ${JSON.stringify(self(0))};`);
  for (const d of a.imports) {
    const names = d.named.filter(([, l]) => used.has(l));
    if (names.length > 0) lines.push(`import { ${names.map(([i, l]) => (i === l && IDENT_ONLY.test(i) ? i : `${quoted(i)} as ${l}`)).join(", ")} } from ${JSON.stringify(d.spec)};`);
    if (d.ns && used.has(d.ns)) lines.push(`import * as ${d.ns} from ${JSON.stringify(d.spec)};`);
  }
  const from = new Map<number, string[]>();
  for (const r of used) {
    const p = a.where.get(r);
    if (p !== undefined && p !== part) from.set(p, [...(from.get(p) ?? []), r]);
  }
  for (const [p, names] of from) lines.push(`import { ${names.join(", ")} } from ${JSON.stringify(self(p))};`);
  // its names exported (but what its own `export` already does)
  a.items.forEach((it, k) => {
    if (a.partOf[k] === part && it.exported === "named") for (const n of it.names) written.add(n);
  });
  const ex = a.locals[part]!.filter((n) => !written.has(n));
  if (ex.length > 0) lines.push(`export { ${ex.join(", ")} };`);
  return text + "\n;" + lines.join("\n") + "\n";
}

/**
 * The module as a whole (its file, for an import that takes all of it): the
 * base, then each export from the part that has it, the re-exports as they
 * were. The exports are the file's, no more.
 */
/** A name as an export list writes it: itself, or a string (`"a-b"`, ES2022's). */
const IDENT_ONLY = /^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*$/;
export const quoted = (name: string) => (IDENT_ONLY.test(name) ? name : JSON.stringify(name));

export function facadeCode(a: Analysis, self: (k: number) => string): string {
  const lines: string[] = [];
  if (a.base) lines.push(`import ${JSON.stringify(self(0))};`);
  for (const [name, e] of a.exports) {
    if (e.kind === "local") {
      const t = local(a, name, e.local);
      lines.push(`export { ${t.name === name ? name : `${t.name} as ${quoted(name)}`} } from ${JSON.stringify(self(t.part))};`);
    }
    else if (e.kind === "re") lines.push(`export { ${e.name === name && IDENT_ONLY.test(name) ? name : `${quoted(e.name)} as ${quoted(name)}`} } from ${JSON.stringify(e.spec)};`);
    else lines.push(`export * as ${quoted(name)} from ${JSON.stringify(e.spec)};`);
  }
  for (const spec of a.stars) lines.push(`export * from ${JSON.stringify(spec)};`);
  return lines.join("\n") + "\n";
}

/** Where a local export is: its part, and the name that part exports it under (`default` for `export default`'s). */
export function local(a: Analysis, name: string, localName: string): { part: number; name: string } {
  if (name === "default" && a.where.has("default")) return { part: a.where.get("default")!, name: "default" };
  return { part: a.where.get(localName)!, name: localName };
}

/** An import statement at `s` (`head`: its masked text from there), "type" for one of types only, or null. */
function parseImport(code: string, m: string, head: string, s: number, end: number): ImportDecl | "type" | null {
  if (/^import\s+type(?![\w$\u0080-\uffff])/.test(head) && !/^import\s+type\s*(?:,|from(?![\w$\u0080-\uffff]))/.test(head)) return "type";
  // the module's string: after `from` (a name before it may be a string too, `{ "a-b" as ab }`), or the only one
  const from = /(?<![\w$\u0080-\uffff])from\s*["']/.exec(head);
  const q = from !== null ? from.index + from[0].length - 1 : head.search(/["']/);
  if (q < 0) return null;
  const quote = m[s + q]!;
  const spec = code.slice(s + q + 1, code.indexOf(quote, s + q + 1));
  const fromAt = head.lastIndexOf("from", q);
  const clause = head.slice(6, fromAt < 0 ? q : fromAt).trim();
  const d: ImportDecl = { spec, named: [], start: s, end };
  if (clause === "") return d;
  const def = /^([\w$\u0080-\uffff]+)\s*(?:,|$)/.exec(clause);
  if (def) d.named.push(["default", def[1]!]);
  const ns = /\*\s*as\s+([\w$\u0080-\uffff]+)/.exec(clause);
  if (ns) d.ns = ns[1]!;
  const braces = /\{([^}]*)\}/.exec(clause);
  // (from the file's text, as above)
  if (braces) for (const p of named(code.substr(s + 6 + head.slice(6).indexOf(clause) + braces.index + 1, braces[1]!.length))) d.named.push(p);
  return d;
}

/** A module's import statements (not those of types only), for its imports to be pointed at parts. */
export function importsOf(code: string): ImportDecl[] {
  const values: [number, number][] = [];
  const m = mask(code, false, undefined, false, values);
  const out: ImportDecl[] = [];
  for (const [start, end] of statements(code, m, values)) {
    const lead = m.slice(start, end).length - m.slice(start, end).trimStart().length;
    const s = start + lead;
    const head = m.slice(s, end);
    if (!/^import(?![\w$\u0080-\uffff])(?!\s*[.(])/.test(head)) continue;
    const d = parseImport(code, m, head, s, end);
    if (d !== null && d !== "type") out.push(d);
  }
  return out;
}

/** The text of a list (`{ a, b as c }`), its comments blank: what is between two commas is a name (#572). A name may be a string. */
export const listText = (list: string): string =>
  list.replace(/(["'])(?:[^\\\n]|\\.)*?\1|\/\*[^]*?\*\/|\/\/[^\n]*/g, (x) => (x[0] === "/" ? x.replace(/[^\n]/g, " ") : x));

/** `a, b as c, type d` → [["a","a"], ["b","c"]] (types left out). */
function named(list: string): [string, string][] {
  const out: [string, string][] = [];
  for (const raw of listText(list).split(",")) {
    const p = raw.trim();
    if (p === "" || /^type\s/.test(p)) continue;
    const x = /^([\w$\u0080-\uffff]+|"[^"]*"|'[^']*')(?:\s+as\s+([\w$\u0080-\uffff]+|"[^"]*"|'[^']*'))?$/.exec(p);
    if (!x) continue;
    const unq = (s: string) => s.replace(/^["']|["']$/g, "");
    out.push([unq(x[1]!), unq(x[2] ?? x[1]!)]);
  }
  return out;
}

/** Of the keywords that start a declaration, those that may be in a value too (`a =`, then `function () {}` on the next line); no other goes on with one (#561). */
const IN_VALUE = /^(?:(?:(?:async\s+)?function|class)(?![\w$\u0080-\uffff])|declare(?![\w$\u0080-\uffff])(?!\s+[\w$\u0080-\uffff])|@)/;
/** Half a declaration (`export default`), a statement with none yet (`else`), half a cast (`as`, then `const`), half a member (`a.`) or a list (`<A,`, then `const B>`). */
const HALF = /^\s*(?:(?:export|default|declare|abstract)\s*)+$|(?<![\w$\u0080-\uffff.])(?:else|do|as)$|[.,<]$/;
/** An end the next line goes on after: an operator, but for a type's `>` (see typeEnds), `a!`, `a++`; a keyword, but for a member of its name (`a.in`) and `as const`. */
const GOES_ON = /(?:[=,.(\[{:?*/%&|^<~]|=>|(?<!\+)\+|(?<!-)-|(?:^|[^\s\w$\u0080-\uffff)\]}"'`!])(?:\s*!)+|[=,?:&|>(]\s*(?:\+\+|--)|(?<![\w$\u0080-\uffff.])(?:extends|implements|return|new|typeof|instanceof|in|await|yield|else|do|delete|throw|import|export|default|let|var|(?<!\bas\s+)const|function|class|enum|interface|(?<=[\w$\u0080-\uffff)\]}"']\s+)(?:as|satisfies|is)|(?<=(?:^|[;?,=]|&&|\|\|)\s*)void))$/;
/** A line that starts a statement when what is before it is whole: by a name, a text, a number, `!a`, `~a`, `++a` or a decorator, but not a word that goes on with it. */
const STARTS = /^(?:(?!(?:in|instanceof|as|satisfies|extends|implements|else|catch|finally)(?![\w$\u0080-\uffff])(?!\s*(?:=(?!=)|\.)))[\w$\u0080-\uffff"'@#~]|!(?!=)|\+\+|--)/;
/** A `type A = …`: nor of one. */
const TYPE = /^\s*(?:export\s+)?(?:declare\s+)?type\s+[\w$\u0080-\uffff]+\s*[=<]/;
const DECLARES = /^\s*(?:export\s+)?(?:declare\s+)?(?:let|var|const)(?![\w$\u0080-\uffff])/;
/** An import, or an export from a module or of a list: a `(` or a `[` on the next line is not its own. */
const FROM = /^\s*(?:import(?![\w$\u0080-\uffff])(?!\s*[.(]|\s+(?:type\s+)?[\w$\u0080-\uffff]+\s*=)|export\s*(?:type\s*)?[*{])/;

/** Whether the `>` that ends `text` closes a type's arguments (`Map<string, number>`), and is no operator (`a >`). */
function typeEnds(text: string): boolean {
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i]!;
    if (c === ">" && text[i - 1] !== "=") depth++;
    else if (c === "<" && --depth === 0) return /[\w$\u0080-\uffff]$/.test(text.slice(0, i)) && !/&&|\|\||[+*/%^~]|(?<!=)=(?![=>])/.test(text.slice(i));
  }
  return false;
}

/** Whether `text` is a `let a`, given no value: a `(` on the next line is no call of it. (It stops at the `=`: `text` may have thousands of lines, and is read at each one's end.) */
function unset(text: string): boolean {
  if (!DECLARES.test(text)) return false;
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0 && c === "=" && text[i + 1] !== ">") return false;
  }
  return true;
}

/** `text` with what is in its brackets left out: `if (a) { b() }` → `if () {}`. */
function flat(text: string): string {
  let r = "";
  let depth = 0;
  for (const c of text) {
    if (/[)\]}]/.test(c)) depth--;
    if (depth === 0) r += c;
    if (/[([{]/.test(c)) depth++;
  }
  return r;
}

/** Whether `text`, a `do`'s, has its `while (…)`: one after it is another statement. */
const looped = (text: string) => /[;}\n]\s*while\s*\(\)$/.test(flat(text));

/** Whether `text` ends with the body of a `() => { … }`: no call, and nothing else, goes on with one. */
function arrow(text: string): boolean {
  if (!text.endsWith("}")) return false;
  let i = text.length - 1;
  for (let depth = 0; i >= 0; i--) {
    const c = text[i]!;
    if (c === ")" || c === "]" || c === "}") depth++;
    else if ((c === "(" || c === "[" || c === "{") && --depth === 0) break;
  }
  return text.slice(0, Math.max(0, i)).trimEnd().endsWith("=>");
}

/** Whether a statement of `m` ends with `text`, its code so far, at a line's end, with no `;` there: `next` is what the lines below start with (#568). `head`: `text` ends with an `if`'s `( … )`, or a loop's. */
function endsAtLine(text: string, next: string, head: boolean): boolean {
  // (a decorator, then its class)
  if (/^\s*@/.test(text) && !/(?<![\w$\u0080-\uffff.])class(?![\w$\u0080-\uffff])/.test(flat(text))) return false;
  // (a declaration's keyword starts one whatever is before it, but for what may be in a value)
  if (KEYWORD_START.test(next) && !HALF.test(text.slice(-80)) && !(IN_VALUE.test(next) && GOES_ON.test(text.slice(-80)))) return true;
  if (FROM.test(text)) return text.endsWith("}") ? !/^from\s*["']/.test(next) : /["']$/.test(text) && !/^with\s*\{/.test(next);
  // (`do a()`, then `while (b)`: its own; the line after that is not)
  const loop = /^\s*do(?![\w$\u0080-\uffff])/.test(text);
  if (loop && looped(text)) return true;
  if (head || (loop && /^while(?![\w$\u0080-\uffff])/.test(next))) return false;
  if (/^[([+/<-]/.test(next) && arrow(text)) return true;
  if (/^[([+/<-]/.test(next) && (TYPE.test(text) || unset(text))) return !GOES_ON.test(text.slice(-80)) && (!text.endsWith(">") || typeEnds(text));
  if (next[0] === "{" ? /^\s*(?:import|export)\s+type$/.test(text) || BLOCK_WORD.test(text) || /(?<![\w$\u0080-\uffff.])(?:function|class|interface|enum|namespace|module|global)(?![\w$\u0080-\uffff])(?:[^{]|(?<=(?:[:|&<,=?]|=>|(?<![\w$\u0080-\uffff])(?:extends|implements|is|keyof|typeof|readonly|infer))\s*)\{)*$/.test(flat(text)) : !STARTS.test(next)) return false;
  return text.endsWith(">") ? !text.endsWith("=>") && typeEnds(text) : !HALF.test(text.slice(-80)) && !GOES_ON.test(text.slice(-80));
}

/** A statement with a block of its own, which ends it with no `;` (`if (a) { … }`, `try { … }`, `{ … }`). */
const BLOCK_START = /^(?:(?:if|for|while|switch|try|do|with)(?![\w$\u0080-\uffff])|\{|[A-Za-z_$][\w$]*\s*:)/;
/** What its block's parentheses, or the block, come after. */
const BLOCK_HEAD = /(?<![\w$\u0080-\uffff.])(?:if|while|switch|catch|with|for(?:\s+await)?)\s*$/;
const BLOCK_WORD = /(?<![\w$\u0080-\uffff.])(?:else|try|catch|finally|do)$|^\s*[A-Za-z_$][\w$]*\s*:$/;

/** The top-level statements of `code`, a module's: [start, end) each. `m`: it masked; `values`: what that has blank and is a value (see mask). */
export function statements(code: string, m: string, values: [number, number][]): [number, number][] {
  if (values.length > 0) {
    // (each read as `( … )`: a value, which goes on with the line above it, and has no statement's end in it)
    const marked = m.split("");
    for (const [from, to] of values) if (to <= m.length) (marked[from] = "("), (marked[to - 1] = ")");
    m = marked.join("");
  }
  const out: [number, number][] = [];
  let depth = 0;
  let start = 0;
  // code seen since the statement's start; a function's or a class's declaration ends with its body's brace
  let seen = false;
  let declares = false;
  // the open brace is the declaration's body's, not one of a type before it (`function f(): { a: string } {`,
  // `class A<T extends { a: 1 }> {`): what follows the body is another statement, a call's `(` or `[` too (#352)
  let body = false;
  let last = -1;
  // the statement is one with a block (BLOCK_START); where its last `if (…)` closes; the open brace is its block's
  let blocks = false;
  let head = false;
  let headEnd = -1;
  let block = false;
  const close = (end: number) => {
    if (seen) out.push([start, end]);
    start = end;
    seen = false;
    declares = false;
  };
  /** the end of a statement whose line ends at `i`: past the comment that end is in, blank in `m` (`a() /* b`, and its rest below) (#580) */
  const lineEnd = (i: number) => {
    for (let k = last + 1; k < i && !code.startsWith("//", k); k++) {
      if (!code.startsWith("/*", k)) continue;
      const to = code.indexOf("*/", k + 2);
      k = to === -1 ? i : to + 1;
      if (k > i) return k + 1;
    }
    return i + 1;
  };
  for (let i = 0; i < m.length; i++) {
    const c = m[i]!;
    const space = c === " " || c === "\n" || c === "\t" || c === "\r";
    if (depth === 0 && !space && !seen) {
      seen = true;
      declares = /^(?:export\s+(?:default\s+)?)?(?:(?:async\s+)?function|(?:abstract\s+)?class|(?:const\s+)?enum|interface|declare)(?![\w$\u0080-\uffff])/.test(m.slice(i, i + 40));
      blocks = !declares && BLOCK_START.test(m.slice(i, i + 80));
      block = blocks && c === "{";
    } else if (depth === 0 && blocks) {
      if (c === "(") head = BLOCK_HEAD.test(m.slice(Math.max(start, i - 40), i));
      else if (c === "{") block = last === headEnd || BLOCK_WORD.test(m.slice(start, last + 1));
    }
    if (depth === 0 && c === "{" && declares) body = !/(?:[:|&<,=?]|=>|(?<![\w$\u0080-\uffff])(?:extends|implements|is|keyof|typeof|readonly|infer))\s*$/.test(m.slice(Math.max(start, last - 12), last + 1));
    if (!space) last = i;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0 && c === ")" && head) headEnd = i;
      if (depth === 0 && c === "}" && declares && body) close(i + 1);
      else if (depth === 0 && c === "}" && blocks && block) {
        // (its `else`, a `try`'s `catch`, a `do`'s `while` are its own)
        let j = i + 1;
        while (j < m.length && /\s/.test(m[j]!)) j++;
        const next = /^(else|catch|finally|while)(?![\w$\u0080-\uffff])/.exec(m.slice(j, j + 10))?.[1];
        if (next === undefined || (next === "while" && !/(?<![\w$\u0080-\uffff.])do(?![\w$\u0080-\uffff])/.test(m.slice(start, i)))) close(i + 1);
      }
    } else if (depth === 0 && c === ";") {
      // (`if (a) b(); else c();`, `do b(); while (a)`: one statement)
      const next = /^\s*(else|while)(?![\w$\u0080-\uffff])/.exec(m.slice(i + 1, i + 1 + 400))?.[1];
      if (next !== "else" && !(next === "while" && /(?<![\w$\u0080-\uffff.])do(?![\w$\u0080-\uffff])/.test(m.slice(start, i)) && !looped(m.slice(start, i).trimEnd()))) close(i + 1);
    } else if (depth === 0 && c === "\n" && seen) {
      let j = i + 1;
      while (j < m.length && /\s/.test(m[j]!)) j++;
      if (j < m.length && endsAtLine(m.slice(start, last + 1), m.slice(j, j + 200), blocks && last === headEnd)) close(lineEnd(i));
      // (the blank lines after it are read)
      else i = j - 1;
    }
  }
  close(m.length);
  return out;
}

/**
 * Whether the statement at `at` starts with what goes on with a value on the line above it: `["a"].forEach(f)`,
 * `(() => …)()`. What is above ends it, by its `;` or for what it is (a function, an import, a block).
 */
export function goesOn(code: string, at: number): boolean {
  for (let i = at; i < code.length; i++) {
    const c = code[i]!;
    if (/\s/.test(c)) continue;
    const comment = c === "/" ? code[i + 1] : undefined;
    if (comment === "/") while (i + 1 < code.length && !/[\n\r\u2028\u2029]/.test(code[i + 1]!)) i++;
    else if (comment === "*") {
      const end = code.indexOf("*/", i + 2);
      if (end === -1) return false;
      i = end + 1;
    } else return /[([`+\-/<]/.test(c);
  }
  return false;
}

/** What is written in place of a range of a module's code. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

/**
 * The `;` that `edits` need: what is above a statement they take out would go on with the one below it
 * (`const title = "a"`, then `["b"].forEach(f)`), or what they write in its place would (#576). It is in the edit of
 * the line's end, or is one of its own, and moves no line. `edits` with it, themselves as they were.
 */
export function ended(code: string, stmts: [number, number][], edits: Edit[]): Edit[] {
  const more: Edit[] = [];
  const all = [...edits];
  for (const [start, end] of stmts) {
    if (!goesOn(code, end) || !edits.some((e) => e.start < end && e.end > start)) continue;
    const at = code[end - 1] === "\n" ? end - 1 : end;
    const last = all.findIndex((e) => e.start < end && e.end > at);
    if (last === -1) more.push({ start: at, end: at, text: ";" });
    else all[last] = { ...all[last]!, text: all[last]!.text.replace(/\n?$/, ";$&") };
  }
  // (before one that writes at the same place: what it writes is the statement's)
  return [...more, ...all];
}

/**
 * The items a route's `load` and `paths` are, by the names they are exported as: `export { getData as load }` is one,
 * and a function of the page's own called `load` is not (#564).
 */
export const loadsOf = ({ exports, declared }: Pick<Scan, "exports" | "declared">): Set<number> =>
  new Set(LOADS.flatMap((n) => {
    const e = exports.get(n);
    return e?.kind === "local" ? (declared.get(e.local) ?? []) : [];
  }));

/** A part of a module's code: a statement, or a value. */
export interface Part {
  range: [number, number];
  value: boolean;
  /** what is written for it when it goes (a question's answer) */
  by?: string;
}

/** What is written for a part that goes. */
export const without = ({ value, by }: Part) => by ?? (value ? " undefined " : "{}");

/** The part of an item that does something: the statement, a constant's value. */
export function doing({ start, end, eq, names }: Item): Part {
  return names.length === 0 ? { range: [start, end], value: false } : { range: [(eq ?? -1) < 0 ? end : eq! + 1, end], value: true };
}

/** An item's code as a statement of its own: one of a `const a = 1, b = 2` is a const, or a let when it has no value (`last: { title: string }`). */
export const statementOf = (code: string, { start, end, eq, decl }: Item): string => (decl === undefined ? code.slice(start, end) : `${eq !== undefined && eq < 0 ? "let" : "const"} ${code.slice(start, end)};`);

/** A part's code as a statement of its own, without the arms `cut` (in their order). */
export function codeOf(code: string, { range: [at, end], value }: Part, cut: Part[] = []): string {
  let r = "";
  for (const x of cut) (r += code.slice(at, x.range[0]) + without(x)), (at = x.range[1]);
  r += code.slice(at, end);
  return value ? `(${r}\n);` : r;
}

/** A read of a variable of the environment that is not the browser's to have. */
const SERVER_ENV = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(?:process\s*\.\s*env(?!\s*\.\s*(?:NODE_ENV(?![\w$])|PUBLIC_))|Bun\s*\.\s*env)(?![\w$])/;

/** What is asked of a statement's parts. */
export interface Asks {
  /** whether one names the server's (`page`: in a page, `typeof window` answered) */
  names: (part: Part, page: boolean) => boolean;
  /** what a question answers in a page, when it is one of the side (see side.ts) */
  answer: (from: number, to: number) => boolean | undefined;
  /** whether a page that asks one does something besides (see side.ts) */
  does: (from: number, to: number) => boolean;
}

/** What goes of a statement. */
export interface Goes {
  /** all of it, or these parts (none: it stays) */
  cut: true | Part[];
  /** those that go for what they name, and not for a question's answer: each a list of the code that goes as one */
  named: Part[][];
}

/**
 * What goes of a statement: `if (isServer) db.on(…); else start()` keeps what it does in a page. With another
 * question (`if (config.verbose)`) nothing says that its `else` is the page's, and all of it goes with an arm that
 * names the server's in a page; but not where the page's is told in an arm of it. `page`: it is in an arm that a page
 * runs, where any question is the page's.
 */
export function serverArms(m: string, part: Part, asks: Asks, page = false): Goes {
  if (!asks.names(part, false)) return { cut: [], named: [] };
  const all: Goes = { cut: true, named: [[part]] };
  const x = armsOf(m, ...part.range);
  if (x === null) return asks.names(part, true) ? all : { cut: [], named: [] };
  const test: Part = { range: x.test, value: true };
  const says = asks.answer(...x.test);
  if (says === undefined && asks.names(test, true)) return all;
  const arms = x.arms.map((range): Part => ({ range, value: x.values }));
  /** (null: it names nothing of the server's) */
  const of = arms.map((arm, i): Goes | null => (says !== undefined && x.when[i] !== says ? { cut: true, named: [] } : asks.names(arm, false) ? serverArms(m, arm, asks, page || says !== undefined) : null));
  if (says === undefined && !page && of.some((o) => o !== null && o.named.length > 0) && !of.some((o) => o !== null && o.cut !== true)) return { cut: true, named: [arms.flatMap((arm) => asked(m, arm, asks.answer))] };
  const named = of.flatMap((o) => o?.named ?? []);
  // (`if (say() && isServer) db.on(…)`: a page says it; `if (say()) { if (isServer) db.on(…) }` too, where a question
  // takes out all that is the server's (#596). In `if (say()) db.on(…)` nothing tells that a page would)
  const kept = isTest(part, x, says) && !asks.names(test, false);
  const stays = kept || (says !== undefined || (named.length === 0 && of.some((o) => o?.cut === true))) && asks.does(...x.test) && !asks.names(test, true) && !arms.some((arm) => throws(m, ...arm.range));
  // (an `else` that says it is the server's module: the page has nothing of it to stop for)
  if (!stays && arms.every((arm, i) => of[i]?.cut === true || throws(m, ...arm.range))) return { cut: true, named };
  const cut = of.flatMap((o, i) => (o === null ? [] : o.cut === true ? [arms[i]!] : o.cut));
  if (says !== undefined && !stays) cut.unshift(answered(x, says));
  // (what asks the server's environment is not the page's)
  return { cut: SERVER_ENV.test(codeOf(m, part, cut)) ? true : cut, named };
}

/**
 * Whether what is kept of an `a || b`, or an `a && b`, is `a` itself in a page, which never runs `b`: the window, in
 * `const w = globalThis.window || {}`, or a `0`, and not the yes or no that the question answers.
 */
const isTest = (part: Part, x: NonNullable<ReturnType<typeof armsOf>>, says: boolean | undefined) => part.value && x.values && x.arms.length === 1 && says !== undefined && x.when[0] !== says;

/** The arms of a statement that a page never runs, by what its questions answer there; with those `questions` too, but for one that is the value (see isTest). */
export function neverRun(m: string, part: Part, answer: Asks["answer"], questions = false): Part[] {
  const x = armsOf(m, ...part.range);
  if (x === null) return [];
  const says = answer(...x.test);
  const arms = x.arms.flatMap((range, i) => (says !== undefined && x.when[i] !== says ? [{ range, value: x.values }] : neverRun(m, { range, value: x.values }, answer, questions)));
  return questions && says !== undefined && !isTest(part, x, says) ? [answered(x, says), ...arms] : arms;
}

/** What a page may run of a statement, its questions aside. */
function asked(m: string, part: Part, answer: Asks["answer"]): Part[] {
  const x = armsOf(m, ...part.range);
  if (x === null) return [part];
  const says = answer(...x.test);
  return x.arms.flatMap((range, i) => (says !== undefined && x.when[i] !== says ? [] : asked(m, { range, value: x.values }, answer)));
}

/** A question that goes, and its answer in its place. */
const answered = ({ test, values }: NonNullable<ReturnType<typeof armsOf>>, says: boolean): Part => ({ range: test, value: true, by: values ? ` ${says} ` : `(${says})` });

/** Whether a statement throws, and does nothing else. */
function throws(m: string, from: number, to: number): boolean {
  if (/^[\s{]*throw(?![\w$\u0080-\uffff])[^;]*;?[\s}]*$/.test(m.slice(from, to))) return true;
  const x = armsOf(m, from, to);
  return x !== null && !x.values && x.arms.every((arm) => throws(m, ...arm));
}

/**
 * What a statement, or a value, does one of: its question, and its answers' code (`if (a) b(); else c();`,
 * `a ? b() : c()`, `a && b()`), each with the answer it is for (`when`), in the masked code `m` from `from` to `to`.
 * Null when it is no such one, or they cannot be told for sure. A block with an `if` alone in it is that `if`.
 */
export function armsOf(m: string, from: number, to: number): { test: [number, number]; arms: [number, number][]; when: boolean[]; values: boolean } | null {
  const past = (i: number) => {
    while (i < to && /\s/.test(m[i]!)) i++;
    return i;
  };
  /** past the bracket's own, from the one at `i` */
  const closed = (i: number) => {
    let depth = 0;
    for (; i < to; i++) {
      if ("([{".includes(m[i]!)) depth++;
      else if (")]}".includes(m[i]!) && --depth === 0) return i + 1;
    }
    return -1;
  };
  const word = (i: number) => /^[A-Za-z_$][\w$]*/.exec(m.slice(i, i + 20))?.[0];
  /** where the statement at `i` ends; -1 for one not read here */
  const end = (i: number): number => {
    i = past(i);
    if (m[i] === "{") return closed(i);
    const w = word(i);
    if (w === "if") {
      const body = end(closed(past(i + 2)));
      if (body === -1) return -1;
      const next = past(body);
      return word(next) === "else" ? end(next + 4) : body;
    }
    if (w !== undefined && /^(?:for|while|do|switch|try|with|function|class|async|const|let|var)$/.test(w)) return -1;
    // (a label)
    if (w !== undefined && m[past(i + w.length)] === ":") return -1;
    for (let depth = 0; i < to; i++) {
      const c = m[i]!;
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c)) depth--;
      else if (depth === 0 && c === ";") return i + 1;
      else if (depth === 0 && /\s/.test(c) && word(past(i)) === "else") return i;
    }
    return to;
  };
  from = past(from);
  if (m[from] === "{") {
    const close = closed(from);
    if (close === -1 || past(close) !== to) return null;
    // (several statements are no value: `for (…) { … }`, then `a && b()`)
    const inside = m.slice(from + 1, close - 1);
    return statements(inside, inside, []).length > 1 ? null : armsOf(m, from + 1, close - 1);
  }
  // (`await (a ? b : c)`, `void (…)`)
  const open = past(from + (/^(?:await|void)(?![\w$\u0080-\uffff])/.exec(m.slice(from, from + 6))?.[0].length ?? 0));
  if (m[open] === "(") {
    const close = closed(open);
    if (close !== -1 && /^\s*;?\s*$/.test(m.slice(close, to))) return armsOf(m, open + 1, close - 1);
  }
  if (word(from) === "if") {
    const open = past(from + 2);
    const test = m[open] === "(" ? closed(open) : -1;
    const body = test === -1 ? -1 : end(test);
    if (body === -1) return null;
    const next = past(body);
    const arms: [number, number][] = [[past(test), body]];
    if (word(next) === "else") arms.push([past(next + 4), end(next + 4)]);
    return arms.at(-1)![1] === -1 || past(arms.at(-1)![1]) !== to ? null : { test: [open, test], arms, when: [true, false], values: false };
  }
  // (nor is one of another kind: `for (…) a && b()`)
  if (/^(?:for|while|do|switch|try|with|return|throw|const|let|var)$/.test(word(from) ?? "")) return null;
  // `a ? b : c`: the first `?` (no `?.`, `??`, nor a type's `b?: c`), and its `:`
  // (blank at its end: a comment)
  let last = to - 1;
  while (last > from && /\s/.test(m[last]!)) last--;
  if (m[last] === ";") to = last;
  let at = -1;
  let colon = -1;
  // (with none: its last `||`, or `&&`)
  let or = -1;
  let and = -1;
  for (let i = from, depth = 0, open = 0; i < to; i++) {
    const c = m[i]!;
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (depth > 0) continue;
    else if (c === ";" || c === "," || (c === "=" && m[i + 1] !== "=" && !"=!<>".includes(m[i - 1]!) && at === -1)) return null;
    else if ((c === "|" || c === "&") && m[i + 1] === c) c === "|" ? (or = i++) : (and = i++);
    else if (c === "?" && (m[i + 1] === "?" || (m[i + 1] === "." && !/\d/.test(m[i + 2] ?? "")))) i++;
    else if (c === "?") {
      if (at === -1) at = i;
      open++;
    } else if (c === ":") {
      // (one too many: a function's type is among them, `a ? (): T => b : c`)
      if (--open < 0) return null;
      if (open === 0 && colon === -1) colon = i;
    }
  }
  if (colon !== -1) return { test: [from, at], arms: [[at + 1, colon], [colon + 1, to]], when: [true, false], values: true };
  const by = or === -1 ? and : or;
  return at !== -1 || by === -1 ? null : { test: [from, by], arms: [[by + 2, to]], when: [or === -1], values: true };
}

/** What goes on with the value before it, and is no name of another statement. */
const INFIX = /^(?:in|instanceof|as|satisfies|of|is|extends)$/;
/** What a value comes after, and is no part of it. */
const BEFORE = /^(?:return|throw|case|else|do|yield|default|const|let|var|export)$/;
/** What goes with the value after it. */
const PREFIX = /^(?:typeof|void|delete|await|new|async)$/;
/**
 * A value that is one of two, `a || b`, `a ?? b` or `a && b`: where `a` and `b` are, the answer of `a` that `when`
 * runs `b`, and whether a statement may start at `a`, with the line before it having no `;`.
 */
export interface Either {
  a: [number, number];
  b: [number, number];
  when: boolean;
  starts: boolean;
}
/**
 * Every one in the masked code `m`, at any depth: in a call, an object, a function's body. In `a || b || c` there are
 * two: `a` and `b`, `a || b` and `c`. It reads no more than the operators, so the parser is to say that they are right.
 */
export function eithersOf(m: string): Either[] {
  const all: Either[] = [];
  const fresh = (at: number, starts = false) => ({ or: at, and: at, starts, waits: [] as Omit<Either, "b">[], from: [] as number[] });
  let now = fresh(0);
  const around: (typeof now)[] = [];
  /** a value ended just before: a name there is another statement's */
  let ended = false;
  let last = "";
  let past = 0;
  /** the `b`s that end here: all, or only those of an `&&` */
  const end = (at: number, ands = false) => {
    while (now.waits.length > 0 && (!ands || now.waits.at(-1)!.when)) all.push({ ...now.waits.pop()!, b: [now.from.pop()!, at] });
  };
  for (const { 0: x, index: i } of m.matchAll(/\$\{|[\w$\u0080-\uffff]+|\?\.(?!\d)|=>|[=!]==?|[<>]=|(?:\*\*|<<|>>>?|\|\||&&|\?\?|[-+*/%&|^])=|\|\||&&|\?\?|\+\+|--|\S/g)) {
    const word = /[\w$\u0080-\uffff]/.test(x[0]!) && x !== "${";
    const key = last === "." || last === "?.";
    if (ended && !key && ((word && !INFIX.test(x)) || (x === "!" && m.slice(past, i).includes("\n")))) {
      end(i);
      now = fresh(i, true);
      ended = false;
    }
    if (word) {
      // (`for (const x of a || b)`)
      if (!key && (BEFORE.test(x) || (ended && x === "of"))) (now = fresh(i + x.length)), (ended = false);
      else ended = key || !(PREFIX.test(x) || INFIX.test(x));
    } else if (x === "${" || "([{".includes(x)) {
      around.push(now);
      now = fresh(i + x.length);
      ended = false;
    } else if (")]}".includes(x)) {
      end(i);
      now = around.pop() ?? fresh(i + 1);
      ended = true;
    } else if (x === "||" || x === "??") {
      end(i);
      now.waits.push({ a: [now.or, i], when: false, starts: now.starts });
      now.from.push((now.and = i + 2));
      ended = false;
    } else if (x === "&&") {
      end(i, true);
      now.waits.push({ a: [now.and, i], when: true, starts: now.starts && now.and === now.or });
      now.from.push(i + 2);
      ended = false;
    } else if (/^[,;:?]$|^=>?$|^(?![=!<>]=)[^=]+=$/.test(x)) {
      end(i);
      now = fresh(i + x.length, x === ";");
      ended = false;
    } else if (!(ended && /^(?:!|\+\+|--)$/.test(x))) ended = /["'`#]/.test(x) && !/[\w$]/.test(m[i + 1] ?? "");
    last = x;
    past = i + x.length;
  }
  end(m.length);
  return all;
}

/** Where a `<` can only open types: a value starts there (`<A, B>(x: A) => x`, a cast), or it is a function's or a class's own. */
const OPENS_TYPES = /(?:^|[=(,:?&|>]|(?<![\w$\u0080-\uffff.])(?:async|(?:function(?![\w$\u0080-\uffff])\s*\*?|class)(?:\s*[\w$\u0080-\uffff]+)?))$/;

/**
 * The `>` that closes the types opened by the `<` at `at` (masked code, up to `to`): `Map<string, number>`, whose
 * comma is no declarator's (#558). -1 for a comparison (`a = n < 4, b = n > 2`): what is between has a `=`, or it
 * has no end. `type`: it is in a type, not in a value, where types may have a `=` too (`<T = string>(x: T) => T`).
 */
function typesEnd(t: string, at: number, to: number, type: boolean): number {
  // (past a comment, blank here)
  let before = at;
  while (before > 0 && /\s/.test(t[before - 1]!)) before--;
  const defaults = type || OPENS_TYPES.test(t.slice(Math.max(0, before - 80), before));
  let depth = 0;
  let open = 0;
  for (let i = at; i < to; i++) {
    const c = t[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (--depth < 0) return -1;
    } else if (depth > 0) continue;
    else if (c === "<") open++;
    else if (c === "=" && t[i + 1] === ">") i++;
    else if (c === ">") {
      if (--open === 0) return i;
    } else if (c === ";" || (c === "=" && !defaults)) return -1;
  }
  return -1;
}

/** Where the first text of `code` in `[from, to)` starts that is no space, `;` or comment; `to` when there is none. */
function pastComments(code: string, from: number, to: number): number {
  let i = from;
  while (i < to) {
    const comment = code.startsWith("//", i) ? "\n" : code.startsWith("/*", i) ? "*/" : null;
    if (comment !== null) {
      const close = code.indexOf(comment, i + 2);
      i = close < 0 ? to : close + comment.length;
    } else if (/[\s;]/.test(code[i]!)) i++;
    else return i;
  }
  return to;
}

/** Where the text of a declarator in `[start, end)` ends: the statement's `;` is not its own, nor a comment after it. */
function textEnd(code: string, m: string, start: number, end: number): number {
  let e = end;
  while (e > start && /[\s;]/.test(m[e - 1]!)) e--;
  const i = pastComments(code, e, end);
  if (i === end) return e;
  // (blank and no comment, what the mask takes for a regex, a tag's `/>`: all of it)
  return i + code.slice(i, end).replace(/[\s;]+$/, "").length;
}

/** What follows a declarator's comma: another one, a name and what comes after it (`=`, `,`, `;`, `:`, `!` or the end), or a pattern. */
const DECLARATOR = /^\s*(?:[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*\s*(?:[=,;:!]|$)|[{[])/;

/**
 * A declaration's declarators (`a = 1, { b } = c`), or null when the list cannot be told apart for sure. Null for a
 * pattern alone too, whose statement is all its own, and for one with no name (`{} = f()`), which nothing would name.
 */
function declarators(code: string, m: string, from: number, to: number): { names: string[]; start: number; eq: number | undefined; end: number }[] | null {
  const out: { names: string[]; start: number; eq: number | undefined; end: number }[] = [];
  let i = from;
  for (;;) {
    while (i < to && /\s/.test(m[i]!)) i++;
    const pattern = m[i] === "{" || m[i] === "[";
    const name = pattern ? null : /^[A-Za-z_$\u0080-￿][\w$\u0080-￿]*/.exec(m.slice(i, to));
    if (!pattern && name === null) return null;
    const start = i;
    i += name === null ? 0 : name[0].length;
    let eq = -1;
    let depth = 0;
    let end = to;
    for (let j = i; j < to; j++) {
      const c = m[j]!;
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth--;
      else if (depth === 0 && c === "<") j = Math.max(j, typesEnd(m, j, to, eq < 0));
      // (its first: after `Map<string, number>=` too)
      else if (depth === 0 && c === "=" && eq < 0 && m[j + 1] !== "=" && m[j + 1] !== ">") eq = j;
      else if (depth === 0 && c === ",") {
        if (DECLARATOR.test(m.slice(j + 1, to))) {
          end = j;
          break;
        }
        if (eq < 0) return null;
      }
    }
    const names = name === null ? patternNames(m.slice(start, end)) : [name[0]];
    if (names.length === 0 || (pattern && eq < 0)) return null;
    out.push({ names, start, eq: pattern ? undefined : eq, end: textEnd(code, m, start, end) });
    if (end === to) return pattern && out.length === 1 ? null : out;
    i = end + 1;
  }
}

/**
 * The names a declaration's destructuring patterns declare (masked code, from
 * after `const`): their bindings, not their keys (`b` in `{ b: bee }`) nor
 * the names their defaults read (`y = 3`, `{ r = other }`).
 */
function patternNames(t: string): string[] {
  const out = new Set<string>();
  /** the text's parts at depth 0, split at `sep` (a comma, or the `=` of a default: its first) */
  const top = (s: string, sep: string, once = false): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let from = 0;
    // past the part's `=`: in a value, not in a type
    let valued = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!;
      if (c === "(" || c === "[" || c === "{") depth++;
      else if (c === ")" || c === "]" || c === "}") depth--;
      else if (depth > 0) continue;
      else if (c === "<") i = Math.max(i, typesEnd(s, i, s.length, !valued));
      // (its first, not a `=>`: a type's)
      else if (c === "=" && !valued && s[i + 1] !== ">") {
        valued = true;
        if (sep === "=") return [s.slice(0, i), s.slice(i + 1)];
      } else if (c === sep) {
        parts.push(s.slice(from, i));
        from = i + 1;
        valued = false;
        if (once) break;
      }
    }
    parts.push(s.slice(from));
    return parts;
  };
  /** a binding: a name, or a pattern, with an optional type (TypeScript's `: T` after a declarator's) */
  const target = (s: string) => {
    s = s.trim();
    if (s.startsWith("...")) s = s.slice(3).trim();
    if (s.startsWith("{") || s.startsWith("[")) return pattern(s);
    const name = /^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/.exec(s)?.[0];
    if (name !== undefined && !RESERVED.has(name)) out.add(name);
  };
  const pattern = (s: string) => {
    const open = s[0]!;
    let depth = 0;
    let end = s.length;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === "(" || s[i] === "[" || s[i] === "{") depth++;
      else if (s[i] === ")" || s[i] === "]" || s[i] === "}") if (--depth === 0) {
        end = i;
        break;
      }
    }
    for (let el of top(s.slice(1, end), ",")) {
      el = top(el, "=", true)[0]!.trim();
      if (el === "") continue;
      if (open === "{" && !el.startsWith("...")) {
        // `key: target`, `[computed]: target`, or a name that is both
        const colon = top(el, ":", true);
        target(colon.length > 1 ? colon[1]! : colon[0]!);
      } else target(el);
    }
  };
  // each declarator: a pattern or a name, before its `=`
  for (const d of top(t, ",")) target(top(d, "=", true)[0]!);
  return [...out];
}

/** The identifiers that may be references in masked code (not after a single `.`). */
function idents(t: string): Set<string> {
  const out = new Set<string>();
  for (const x of t.matchAll(IDENT)) {
    const at = x.index!;
    if (t[at - 1] === "." && t[at - 2] !== ".") continue;
    if (/\d/.test(t[at - 1] ?? "")) continue;
    out.add(x[0]);
  }
  return out;
}

/** A class with no code that runs when it is declared: no static member or block, no decorator, nothing computed, a plain name after `extends`. */
function pureClass(m: string, from: number, to: number): boolean {
  const t = m.slice(from, to);
  const open = t.indexOf("{");
  if (open < 0) return false;
  const head = t.slice(0, open);
  if (/[(@[]/.test(head)) return false;
  // the body at its own level: members only (their bodies skipped)
  let depth = 0;
  let flat = "";
  for (const c of t.slice(open + 1)) {
    if (c === "{" || c === "(" || c === "[") {
      if (depth === 0) flat += c;
      depth++;
    } else if (c === "}" || c === ")" || c === "]") depth--;
    else if (depth === 0) flat += c;
  }
  return !/\bstatic\b|@|\[|=/.test(flat);
}

/**
 * Whether evaluating `code[from, to)` (masked: `m`) has no effect: calls
 * only of functions known to have none (`/* @__PURE__ *\/`, `pure`'s names),
 * no `new`, no assignment, no member read (a getter may run), no spread, no
 * template substitution; a function's body does not run, so it is skipped.
 */
export function pureExpr(code: string, m: string, from: number, to: number, pure: Set<string>): boolean {
  const t = m.slice(from, to);
  // the ranges of function bodies and parameters: skipped
  const skip = new Array<boolean>(t.length).fill(false);
  const match = (at: number): number => {
    const open = t[at]!;
    const close = open === "(" ? ")" : open === "[" ? "]" : "}";
    let d = 0;
    for (let i = at; i < t.length; i++) {
      if (t[i] === "(" || t[i] === "[" || t[i] === "{") d++;
      else if (t[i] === ")" || t[i] === "]" || t[i] === "}") {
        d--;
        if (d === 0) return t[i] === close ? i : -1;
      }
    }
    return -1;
  };
  const mark = (a: number, b: number) => {
    for (let i = a; i <= b && i < t.length; i++) skip[i] = true;
  };
  for (let i = 0; i < t.length; i++) {
    // function (…) { … }, function name(…) { … }
    const fn = (t[i] === "f" || t[i] === "a") && (i === 0 || !/[\w$\u0080-\uffff]/.test(t[i - 1]!)) ? /^(?:async\s+)?function(?![\w$\u0080-\uffff])\s*\*?\s*[\w$\u0080-\uffff]*\s*/.exec(t.slice(i, i + 200)) : null;
    if (fn && (i === 0 || !/[\w$\u0080-\uffff]/.test(t[i - 1]!))) {
      const p = i + fn[0].length;
      if (t[p] !== "(") return false;
      const pe = match(p);
      const bo = t.indexOf("{", pe);
      if (pe < 0 || bo < 0) return false;
      const be = match(bo);
      // (`function () { … }()`: it runs)
      if (be < 0 || /^\s*(?:\?\.\s*)?[(`]/.test(t.slice(be + 1))) return false;
      mark(i, be);
      i = be;
      continue;
    }
    // (…) => body, x => body
    if (t[i] === "=" && t[i + 1] === ">") {
      let ps = i - 1;
      while (ps >= 0 && /\s/.test(t[ps]!)) ps--;
      if (t[ps] === ")") {
        let d = 0;
        for (; ps >= 0; ps--) {
          if (t[ps] === ")") d++;
          else if (t[ps] === "(") {
            d--;
            if (d === 0) break;
          }
        }
      } else while (ps > 0 && /[\w$\u0080-\uffff]/.test(t[ps - 1]!)) ps--;
      if (ps < 0) return false;
      // a generic's or `async`'s head before it is part of the function
      let bs = i + 2;
      while (bs < t.length && /\s/.test(t[bs]!)) bs++;
      let be: number;
      if (t[bs] === "{") be = match(bs);
      else {
        // an expression body: to the end of its level
        let d = 0;
        be = t.length - 1;
        for (let j = bs; j < t.length; j++) {
          const c = t[j]!;
          if (c === "(" || c === "[" || c === "{") d++;
          else if (c === ")" || c === "]" || c === "}") {
            if (d === 0) {
              be = j - 1;
              break;
            }
            d--;
          } else if (d === 0 && c === ",") {
            be = j - 1;
            break;
          }
        }
      }
      if (be < 0) return false;
      mark(ps, be);
      i = be;
      continue;
    }
    // a method in an object literal: name(…) { … }
    if (t[i] === "(" && !skip[i]) {
      const pe = match(i);
      if (pe > 0 && /^\s*\{/.test(t.slice(pe + 1)) && /[\w$\u0080-\uffff]\s*$/.test(t.slice(0, i))) {
        const bo = t.indexOf("{", pe);
        const be = match(bo);
        if (be < 0) return false;
        mark(i, be);
        i = be;
      }
    }
  }
  let rest = "";
  for (let i = 0; i < t.length; i++) rest += skip[i] ? " " : t[i];
  if (/(?<![\w$\u0080-\uffff])(?:new|delete|await|yield|class|import|instanceof|in|this|super)(?![\w$\u0080-\uffff])/.test(rest)) return false;
  if (/\+\+|--|\.\.\.|\$\{|[\w$\u0080-\uffff)\]]\s*`/.test(rest)) return false;
  if (/(?<![=!<>])=(?![=>])/.test(rest)) return false;
  // a member read (not a number's point, not a spread)
  if (/(?<![\d.])\.(?=\s*[A-Za-z_$\u0080-\uffff])|\?\.|[\w$\u0080-\uffff)\]]\s*\[/.test(rest)) return false;
  // calls: only /* @__PURE__ */ ones and the known pure functions
  for (let p = rest.indexOf("("); p >= 0; p = rest.indexOf("(", p + 1)) {
    // the word just before the parenthesis, if any (spaces between allowed)
    let e = p;
    while (e > 0 && /\s/.test(rest[e - 1]!)) e--;
    let b0 = e;
    while (b0 > 0 && /[\w$\u0080-\uffff]/.test(rest[b0 - 1]!)) b0--;
    const at = b0;
    const callee = b0 < e ? rest.slice(b0, e) : undefined;
    const before = rest.slice(Math.max(0, e - 200), e).trimEnd();
    if (callee === undefined) {
      // a group `(a + b)`, unless it follows a value (a call of a call's result)
      if (/[\w$\u0080-\uffff)\]]$/.test(before)) return false;
      continue;
    }
    // `typeof (x)`, `void (0)`: not calls
    if (callee === "typeof" || callee === "void") continue;
    if (pure.has(callee)) continue;
    const src = code.slice(from + Math.max(0, at - 40), from + at);
    if (/[#@]__PURE__\s*\*\/\s*$/.test(src)) continue;
    return false;
  }
  return true;
}

/** The strongly connected components of a graph (Tarjan), each with more than one node or a loop. */
function components(out: number[][]): number[][] {
  const index = new Array<number>(out.length).fill(-1);
  const low = new Array<number>(out.length).fill(0);
  const on = new Array<boolean>(out.length).fill(false);
  const stack: number[] = [];
  const found: number[][] = [];
  let n = 0;
  const strong = (v: number) => {
    index[v] = low[v] = n++;
    stack.push(v);
    on[v] = true;
    for (const w of out[v]!) {
      if (index[w] === -1) {
        strong(w);
        low[v] = Math.min(low[v]!, low[w]!);
      } else if (on[w]) low[v] = Math.min(low[v]!, index[w]!);
    }
    if (low[v] === index[v]) {
      const scc: number[] = [];
      let w: number;
      do {
        w = stack.pop()!;
        on[w] = false;
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) found.push(scc);
    }
  };
  for (let v = 0; v < out.length; v++) if (index[v] === -1) strong(v);
  return found;
}
