// A module split by export (src/build/split.ts, the plugin's `split`): the parts
// it finds, and an app built with it: each page loads the exports it
// imports, and the module does what its file says (its code run once, its
// state one, its exports the file's).
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { type Analysis, analyze, armsOf, facadeCode, importsOf, partCode, pureExpr, scan, statements } from "../src/build/split";
import { mask } from "../src/build/server-fns";

const parts = (code: string, pure: string[] = []) => {
  const a = analyze(code, () => new Set(pure), 0);
  if (typeof a === "string") throw new Error(a);
  return a;
};
/** Each top-level name's part. */
const where = (a: Analysis) => Object.fromEntries(a.items.flatMap((it, k) => it.names.map((n) => [n, a.partOf[k]])));
/** Every part, parsed by Bun's transpiler (a broken part throws). */
const parse = (code: string, a: Analysis) => {
  for (let k = 0; k < a.parts; k++) new Bun.Transpiler({ loader: "ts" }).transformSync(partCode(code, a, k, (j) => `/m.ts?fk-part=${j}`));
};

/** The statements of a module (see statements). */
const lines = (code: string, jsx = false) => {
  const values: [number, number][] = [];
  const m = mask(code, jsx, undefined, false, values);
  return statements(code, m, values);
};

describe("a module's parts", () => {
  test("a call right after a function, a class or an enum is a statement of its own: the base's (#352)", () => {
    for (const call of ["(async () => { start(); })();", "[1, 2].forEach((x) => start(x));", "(() => start())();"])
      for (const decl of ["function A() { return 1; }", "async function A(): Promise<{ a: number } | null> { return null; }", "function A(x: number): { a: number } { return { a: x }; }", "class A<T extends { a: 1 }> { x() { return 2; } }", "class A extends Object { y() {} }"]) {
        const code = `import { start } from "./s";\nexport ${decl}\n${call}\nexport function B() { return "b"; }\n`;
        const a = parts(code);
        expect(a.items.map((it, k) => [it.names.join(), it.pure, a.partOf[k] === 0])).toEqual([["A", true, false], ["", false, true], ["B", true, false]]);
        parse(code, a);
      }
  });

  test("each export its own part; what runs, and what it uses, the base (part 0)", () => {
    const code = `import { log } from "./log";
const shape = (s: string) => "<" + s + ">";
export const A = () => shape("a");
export function B() { return "b"; }
const label = "x";
log(label);
export default () => A();
`;
    const a = parts(code);
    const w = where(a);
    expect(w.label).toBe(0);
    expect(w.A).not.toBe(w.B);
    expect(w.A).not.toBe(0);
    // shape is A's only: in A's part
    expect(w.shape).toBe(w.A);
    expect(a.base).toBe(true);
    parse(code, a);
  });

  test("a let and every declaration that uses it: one part (an import cannot be assigned)", () => {
    const code = `let n = 0;\nexport const inc = () => ++n;\nexport const read = () => n;\nexport const other = () => 1;\n`;
    const w = where(parts(code));
    expect(w.inc).toBe(w.n);
    expect(w.read).toBe(w.n);
    expect(w.other).not.toBe(w.n);
  });

  test("a function or a class written to (handler = f) and every item that writes it: one part; a namespace keeps the module whole (#167)", () => {
    const code = `function handler() { return 1; }\nexport function setHandler(f: () => number) { handler = f; }\nexport const call = () => handler();\nexport const other = () => 2;\nclass K {}\nK = class {};\nexport const k = () => new K();\n`;
    const a = parts(code);
    const w = where(a);
    expect(w.setHandler).toBe(w.handler);
    expect(w.call).toBe(w.handler);
    expect(w.other).not.toBe(w.handler);
    expect(w.k).toBe(w.K);
    parse(code, a);
    expect(analyze(`namespace Util { export const x = 1; }\nexport const a = () => Util.x;\nexport const b = () => 2;\n`, undefined, 0)).toContain("a namespace");
  });

  test("declarations that use each other: one part", () => {
    const code = `export function even(n: number): boolean { return n === 0 || odd(n - 1); }\nexport function odd(n: number): boolean { return n !== 0 && even(n - 1); }\nexport const z = () => 0;\n`;
    const w = where(parts(code));
    expect(w.even).toBe(w.odd);
    expect(w.z).not.toBe(w.even);
  });

  test("a declaration list split between parts stays valid code", () => {
    const code = `export const a = () => "a", b = () => "b", c = 1;\nexport const d = () => a();\n`;
    const a = parts(code);
    const w = where(a);
    expect(w.a).not.toBe(w.b);
    parse(code, a);
    // every part the file's lines, then its imports and exports
    const p = partCode(code, a, w.b!, (j) => `/m.ts?fk-part=${j}`);
    expect(p.split("\n")[0]).toMatch(/^export const\s+b = \(\) => "b";\s*$/);
  });

  test("a module fk cannot read for sure stays whole", () => {
    expect(analyze(`export const u = new URL("./x.png", import.meta.url);\nexport const v = () => 1;\n`, undefined, 0)).toContain("import.meta");
    expect(analyze(`export const a = () => eval("1");\nexport const b = () => 2;\n`, undefined, 0)).toContain("eval");
    expect(analyze(`module.exports = {};\n`, undefined, 0)).toContain("CommonJS");
    // one export: nothing to split
    expect(analyze(`export const a = () => 1;\n`, undefined, 0)).toContain("one part");
  });

  test("a small part goes in the base when it brings nothing more there", () => {
    const code = `export const a = () => 1;\nexport const b = () => 2;\nexport const big = () => "${"x".repeat(900)}";\n`;
    const a = analyze(code);
    expect(typeof a).not.toBe("string");
    const w = where(a as Analysis);
    expect(w.a).toBe(0);
    expect(w.b).toBe(0);
    expect(w.big).not.toBe(0);
  });

  /** The module split, its parts run: its exports' values (a function's: called), as the whole file's. */
  const sameRun = async (code: string, others: Record<string, string> = {}) => {
    const a = parts(code);
    const dir = mkdtempSync(join(tmpdir(), "fk-split-"));
    try {
      for (const [f, text] of Object.entries(others)) writeFileSync(join(dir, f), text);
      writeFileSync(join(dir, "whole.ts"), code);
      for (let k = 0; k < a.parts; k++) writeFileSync(join(dir, `p${k}.ts`), partCode(code, a, k, (j) => `./p${j}.ts`));
      writeFileSync(join(dir, "split.ts"), facadeCode(a, (j) => `./p${j}.ts`));
      const values = (m: Record<string, unknown>) => JSON.stringify(Object.keys(m).sort().map((k) => [k, typeof m[k] === "function" ? (m[k] as () => unknown)() : m[k]]));
      expect(values(await import(join(dir, "split.ts")))).toBe(values(await import(join(dir, "whole.ts"))));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return a;
  };

  test("a destructured export: its bindings, not its keys nor its defaults' names; a rest too; split, the same values", async () => {
    const a = await sameRun(`const obj = { a: 1, b: 2, p: { q: 3 }, extra: 4 };
const arr = [5, 6, 7, 8];
const other = 9;
export const { a, b: bee, p: { q: deep }, r = other, ...more } = obj as any;
export const [x, y = other === 9 ? 1 : 2, , ...rest] = arr;
export const sum = () => a + bee + deep;
`);
    expect([...a.exports.keys()].sort()).toEqual(["a", "bee", "deep", "more", "r", "rest", "sum", "x", "y"]);
  });

  test("a statement with a block ends at its brace, with no semicolon; its else, catch and while are its own (#566)", () => {
    const read = (code: string) => lines(code).map(([start, end]) => code.slice(start, end).trim());
    const after = ["b();", "(b)();", "[b].c();", "`b`;", "if (b) { c(); }", "elsewhere();"];
    for (const block of ["if (a) { b(); }", "if (a) b(); else { c(); }", "if (a) {} else if (b) {} else {}", "for (const x of y) { b(); }", "for await (const x of y) { b(); }", "while (a) { b(); }", "switch (a) { case 1: b(); }", "try { a(); } catch { b(); }", "try { a(); } catch (e) { b(); } finally { c(); }", "{ a(); }", "a: { b(); }", "a: for (;;) { break a; }", "if (a) for (;;) { b(); } else { c(); }"])
      for (const next of after) for (const gap of ["\n", " ", " // else\n", ` /* ${"x".repeat(500)} */\n`]) expect(read(`${block}${gap}${next}`).map((s) => s.replace(/^\/[/*].*\n/, ""))).toEqual([block, next]);
    for (const code of ["if (a) b = function () { c(); }.bind(d);", "if (a) b = () => { c(); }, d();", "if (a) b = c ? d : { x: 1 }.y;", "do { a(); } while (b);", `if (a) { b(); } /* ${"x".repeat(500)} */\nelse c();`, "if$(a) || { b: 1 }.c;", "iffy(a, { b: 1 }).c();"]) expect(read(code)).toEqual([code]);
  });

  test("with no semicolon, a statement ends at the line's end where the next line cannot go on with it (#568)", () => {
    const read = (code: string, jsx = false) => lines(code, jsx).map(([start, end]) => code.slice(start, end).trim());
    const whole = ["const a = b", "let a", "let a: Map<string, () => void>", "let a: () => void", "a.b(c)", "a = [1]", "const a = { b }", 'import "a"', 'import a from "a"', 'export * from "a"', "export { a }", 'import a = require("a")', "import a = b.c", "const a = b++", "const a = b!", "const a = /b/g", "const a = `b\n${c}\nd`", 'const a = "b\\\nc"', 'const a = ["b"] as const', "const a = b.in", "const a = readonly", "if (a) b()", "if (a) b()\nelse c()", "do a()\nwhile (b)", "for (const a of b) c()", "const a = b\n  ? c\n  : d", "const a = b\n  .c()\n  .d()", "const a =\n  b", "const a = () =>\n  b", "const a = async () => {\n  b()\n}", "const a = (b\nc)", "type A = B", "@a()\nclass A {}", "export default a", "export default () => {}"];
    for (const one of whole)
      for (const next of ["b()", "if (b) c()", "await b()", "new B()", "void b()", '"b"', "1", "!b", "~b", "++b", "{\n  b()\n}", "throw b", "b: c()", "asB()", "input()", "elsewhere = 1", "as = 1", "assert(b)", "from(b)", "const b = 1", "type B = 1", 'import b from "b"'])
        for (const gap of ["\n", " // c\n\n  /* d */\n"]) expect(read(`${one}${gap}${next}`).map((x) => x.replace(/ \/\/ c|\/\* d \*\//g, "").trim())).toEqual([one, next]);
    // a `(` or a `[` goes on with a value, and not with what is none
    for (const one of ["let a", "let a: () => void", 'import a from "a"', "export { a }"]) for (const next of ["(b)()", "[b].c()", "`b`.c()"].slice(0, one === "export { a }" ? 3 : 2)) expect(read(`${one}\n${next}`)).toEqual([one, next]);
    for (const code of ["const a = b\n(c)", "const a = b\n[c]", "const a = b\n`c`", "const a = b\n/ c /\nd", "const a = b\n+ c", "const a = b >\nc", "const a = b < c && d >\ne", "const a = b\nin c", "const a = b\ninstanceof C", "const a = b\nas C", "const a = b as\nC", "function f(a: any): a is\nB | C { }", "const f = (a: any): a is\nB | C => d", "function f(a: any): asserts a is\nB { }", "const a = typeof\nb", "const a = !\nb", "const a = void\nb", "if (a)\nb()", "if (a) b()\nelse\nc()", "else_\n? a\n: b", "for (;;)\na()", "while (a)\nb()", "do\na()\nwhile (b)", "try\n{ a() }\ncatch\n{ b() }", "if (a)\n{ b() }", "function f()\n{ a() }", "function f(): { a: 1 }\n{ a() }", "class A\nextends B\n{ }", "const f = function ()\n{ a() }", "const A = class\n{ }", "interface A\n{ a: 1 }", 'import a\nfrom "a"', "import a,\n{ b }\nfrom\n'a'", "export type\n{ A }", 'import a from "a"\nwith { type: "json" }', "export\n{ a }", "@a\nclass A {}", "type A =\n| B\n| C", "type A<\nB,\nC> = B"])
      expect([code, read(code).length]).toEqual([code, 1]);
    expect(read("function f(a: string): void\nfunction f(a: any) {}\nb()")).toEqual(["function f(a: string): void", "function f(a: any) {}", "b()"]);
    expect(read("do a(); while (b);\nwhile (c) d();\ndo { a(); } while (b)\nwhile (c) d()")).toEqual(["do a(); while (b);", "while (c) d();", "do { a(); } while (b)", "while (c) d()"]);
    // (`is`, a name)
    expect(read("const a = is\nb()")).toEqual(["const a = is", "b()"]);
    // each line of a long value is read once, not the value again at each line's end
    for (const [first, last] of [["+ ", ""], ["", " +"]]) {
      const long = `const a = "b"${last}\n${Array.from({ length: 20_000 }, (_, k) => `  ${first}"c${k}"${k < 19_999 ? last : ""}\n`).join("")}`;
      const t = performance.now();
      expect(lines(`${long}b()\n`).length).toBe(2);
      expect(performance.now() - t).toBeLessThan(2000);
    }
    // an element's lines are its own; a shift is none
    expect(read("const a = 1<<b\nconst c = d<<b<<1\nb()", true)).toEqual(["const a = 1<<b", "const c = d<<b<<1", "b()"]);
    for (const el of ["<b\n  a\n  c={d}\n>\n  e\n  {f}\n  {g}\n  h()\n</b>", "<>\n  a\n  b\n</>", "<b\n/>"]) expect(read(`const a = () => ${el}\nb()`, true)).toEqual([`const a = () => ${el}`, "b()"]);
  });

  test("a `(` or a `[` on the line below goes on with a value, and not with a `() => { … }`, a type or a `do … while` (#576)", () => {
    const read = (code: string) => lines(code).map(([start, end]) => code.slice(start, end).trim());
    for (const one of ["const a = () => {}", "const a = async (b = {}) => {\n  c()\n}", "const a = (b: any): b is C => { d }", "const a = b ? c : () => {}", "a = b = () => {}", "const a = 1, b = () => {}", "export default () => {}", "type A = B", "type A = { b: 1 }", "type A = () => {}", "type A<T> = T[]", "do a()\nwhile (b)", "do { a() } while (b)"])
      for (const next of ["(b)()", "[b].c()", "`b`.c()", "/b/.c()", "+b", "-b", "// c\n(b)()"]) expect(read(`${one}\n${next}\nz()`)).toEqual([one, next, "z()"]);
    for (const code of ["const a = function () {}\n(b)", "const a = class {}\n[b]", "const a = {}\n[b]", "const a = () => ({})\n[b]", "const a = () => b\n(c)", "a(() => {})\n(b)", "type A =\n(B)", "type A = B |\n(C)", "type A\n<B> = C", "do a\n(b)\nwhile (c)"]) expect([code, read(code).length]).toEqual([code, 1]);
  });

  test("a part's statement does not go on with the one above it there, which had another between them in the file (#576)", async () => {
    const seen = "((globalThis as any).fk576 ??= [])";
    for (const next of ['["a", "b"].forEach((x) => ran(x));', '(() => ran("c"))();', '`d`.split("").forEach((x) => ran(x));', '+ran("e");', '// (f\n  /* [ */ ["g"].forEach((x) => ran(x));'])
      for (const between of ["export function big() { return 1; }\n", "export const big = () => { return 1; }\n", "export const big = 1\n;", 'import "node:path"\n', "function ran(x: any) { return SEEN.push(x), 1; }\n"].map((x) => x.replace("SEEN", seen))) {
        const code = `${between.includes("ran(") ? "" : `const ran = (x: any) => (${seen}.push(x), 1);\n`}ran("start")\n${between}${next}\nexport const seen = ${seen}.splice(0).join();\nexport const other = () => 2;\n`;
        const a = await sameRun(code.replace("ran(\"start\")", between.includes("ran(") ? "" : "ran(\"start\")"));
        expect(a.parts).toBeGreaterThan(1);
      }
  });

  test("with no semicolon, a comment that starts on a statement's line and ends on another is whole in it (#580)", () => {
    const read = (code: string) => lines(code).map(([start, end]) => code.slice(start, end));
    const over = ["/* a; (\n  one's { */", "/** a\n * b\n **/", "/* a */ /* b\n c */", "/*\n*/", "/* // a\n */", "/* a\r\n b */"];
    for (const one of ["a()", "const a = b", "export { a }", 'import a from "a"', "const a = /b/", "if (a) b()", "type A = B", "do a()\nwhile (b)", "const a = () => {}"])
      for (const comment of over)
        for (const next of ["\nb()", " b()", "\n\n// c\nb()", " // c\nb()", ' /* c */ import b from "b"']) expect(read(`${one} ${comment}${next}`)).toEqual([`${one} ${comment}`, next]);
    // (a second one is the next statement's, and so is one below; a `//` ends with its line)
    expect(read("a() /* b\n*/ /* c\n*/\nd()")).toEqual(["a() /* b\n*/", " /* c\n*/\nd()"]);
    expect(read("a()\n/* b\n*/\nc()")).toEqual(["a()\n", "/* b\n*/\nc()"]);
    expect(read("a() // b /*\nc() /* d */\ne()")).toEqual(["a() // b /*\n", "c() /* d */\n", "e()"]);
    expect(read("a() /* b\n*/\n.c() /* d\n*/ + e\nf()")).toEqual(["a() /* b\n*/\n.c() /* d\n*/ + e\n", "f()"]);
    const imports = importsOf('import a from "a" /* one\'s\n  own */\nimport { b } from "b" /* c\n*/ import "d"\ne()');
    expect(imports.map((d) => d.spec)).toEqual(["a", "b", "d"]);
  });

  test("a statement that starts with a regex starts there, and so does a tag's: neither is blank (#578)", async () => {
    const read = (code: string, jsx = false) => {
      const a = scan(code, undefined, jsx);
      if (typeof a === "string") throw new Error(a);
      return a.items.map((it) => code.slice(it.start, it.end));
    };
    for (const one of ["/a/.test(b) && c()", "/[/]a/g.exec(b)", "/a\\/b/"])
      for (const above of ["", "// c\n", "/* c */ "]) {
        expect(read(`f();\n${above}${one};\ng();`)).toEqual(["f();", `${one};`, "g();"]);
        expect(read(`f()\n;${above}${one}\ng()`)).toEqual(["f()\n;", `${one}\n`, "g()"]);
      }
    expect(read("<b>{a}</b>;\nf();", true)).toEqual(["<b>{a}</b>;", "f();"]);
    // a value that ends with one ends there
    expect(read("const a = /b/g, c = /d;/ // e\nf()")).toEqual(["a = /b/g", "c = /d;/", "f()"]);
    // (in a part of its own: below a function that is in another)
    for (const next of ['/c/.test("abc") && ran("c")', '/c/.test("x") || ran("d")'])
      for (const [a, b] of [["", "\n"], ["", "\n;"], [";", "\n"]])
        for (const big of ["export function big() { return 1 }", "export const big = () => { return 1 }"]) {
          const code = `const ran = (x: string) => ((globalThis as any).fk578 = [...((globalThis as any).fk578 ?? []), x])${a}\nran("a")${a}\n${big}${b}${next}${a}\nexport const seen = String((globalThis as any).fk578)${a}\ndelete (globalThis as any).fk578${a}\nexport const other = () => 2${a}\n`;
          expect((await sameRun(code)).parts).toBeGreaterThan(1);
        }
  });

  test("the arms of an if, a ternary, && and ||: each answer's code; none where they cannot be told (#566)", () => {
    const read = (code: string) => {
      const x = armsOf(mask(code, false), 0, code.length);
      return x && [code.slice(...x.test).trim(), ...x.arms.map((r, i) => `${x.when[i] ? "yes" : "no"}: ${code.slice(...r).trim()}`)];
    };
    expect(read("if (a) b(); else c();")).toEqual(["(a)", "yes: b();", "no: c();"]);
    expect(read("if (a) {\n  b();\n} else if (c) d();\nelse { e(); }")).toEqual(["(a)", "yes: {\n  b();\n}", "no: if (c) d();\nelse { e(); }"]);
    expect(read("if (a) if (b) c(); else d();")).toEqual(["(a)", "yes: if (b) c(); else d();"]);
    expect(read("if (a) b()\nelse c()")).toEqual(["(a)", "yes: b()", "no: c()"]);
    expect(read("{ if (a) b(); }")).toEqual(["(a)", "yes: b();"]);
    expect(read("a ? b : c ? d : e;")).toEqual(["a", "yes: b", "no: c ? d : e"]);
    expect(read("a ? b ? c : d : e")).toEqual(["a", "yes: b ? c : d", "no: e"]);
    expect(read("a?.b ?? c ? { d: 1 } : /[?:]/")).toEqual(["a?.b ?? c", "yes: { d: 1 }", "no: /[?:]/"]);
    expect(read("a && b && c();")).toEqual(["a && b", "yes: c()"]);
    expect(read("a && b || c()")).toEqual(["a && b", "no: c()"]);
    for (const code of ["(a ? b : c);", "await (a ? b : c)", "void (a ? b : c);", "((a ? b : c))"]) expect([code, read(code)]).toEqual([code, ["a", "yes: b", "no: c"]]);
    // (the comma's second runs either way; a `:` may be a type's; a loop, a try or a label is not read)
    for (const code of ["a ? b : c, d();", "a ? (): T => b : c", "x = a ? b : c;", "(a ? b : c).d();", "(a)(b);", "a();", "if (a) for (;;) b(); else c();", "if (a) x: b(); else c();", "try { a(); } catch {}", "{ if (a) b(); c(); }"]) expect([code, read(code)]).toEqual([code, null]);
  });

  test("a pattern beside other declarators is one of its own, with the names it declares; alone, its statement is (#560)", async () => {
    const read = (code: string) => {
      const s = scan(code);
      return typeof s === "string" ? s : s.items.map((it) => `${it.names.join()}: ${code.slice(it.start, it.end)}`);
    };
    expect(read("const { title } = site, db = f();")).toEqual(["title: { title } = site", "db: db = f()"]);
    expect(read("let a, { b: c = 1, ...d }: Of<A, { e: 1 }> = f<A, [B]>(1), [g, , [h]] = i;")).toEqual(["a: a", "c,d: { b: c = 1, ...d }: Of<A, { e: 1 }> = f<A, [B]>(1)", "g,h: [g, , [h]] = i"]);
    expect(read("const a = x < y, [b] = c, d = e > (1);")).toEqual(["a: a = x < y", "b: [b] = c", "d: d = e > (1)"]);
    expect(read("const { a, b } = c;")).toEqual(["a,b: const { a, b } = c;"]);
    // one that names nothing still runs: with the others, as nothing would ask for it alone
    expect(read("const {} = f(), a = 1;")).toEqual(["a: const {} = f(), a = 1;"]);
    // each part has what it uses, and the values are the same
    const a = await sameRun(`const site = { title: "Shop", at: { x: 1, y: 2 }, other: 3 } as any;
export const { title, at: { x, y: up = 5 } } = site, twice = (n: number) => n * 2 + up, [first, ...rest] = [title, x, up];
export let count = 1, { other = 4 } = site;
export const sum = () => twice(x) + rest.length + count + other;
export const long = (n: number) => { let s = ""; for (let i = 0; i < n; i++) s += "a text long enough for a part of its own, " + i + title; return s + "and some more of it, so that it is not left in the base with the rest"; };
`);
    expect([...a.exports.keys()].sort()).toEqual(["count", "first", "long", "other", "rest", "sum", "title", "twice", "up", "x"]);
  });

  test("a comma in a type, before a declaration's = or in its value, is no declarator's; one after a comparison is (#558)", async () => {
    const types = ["Map<string, number>", "Foo<A, B, C>", "Map<A, Map<A, B>>", "(x: Map<A, B>, y: A) => Map<A, B>", "<T, U = Map<T, A>>(x: T) => U", "Map<A, () => void>", "A extends Map<A, B> ? Foo<A, B, C> : A"];
    const values = ["new Foo<A, B, C>(1, 2)", "f<A, B, C>(1)", "<T, U, V = Foo<A, B, C>>(x: T) => x", "async <T, U, V>(x: T) => x", "(x: A): Foo<A, B, C> => x", "n as Foo<A, B, C>", "<Foo<A, B, C>>n", "function <T, U, V = 1>(x: T) { return x < 1; }", "class<T, U, V> {}", "n < 4", "n > 2", "n << 2", "n >>> 1", "p < q && r > s", "[n < 1, n > 2]"];
    const read = (code: string) => {
      const s = scan(code);
      return typeof s === "string" ? s : { names: [...s.exports.keys()].sort(), items: s.items.length };
    };
    const bun = new Bun.Transpiler({ loader: "ts" });
    for (const t of types)
      for (const v of values)
        for (const eq of [" = ", "="]) {
          for (const code of [`export const a: ${t}${eq}${v}, b = ${v}, c: ${t}${eq}${v};`, `export let a = ${v}, b: ${t}, c${eq}${v};`]) expect([code, read(code)]).toEqual([code, { names: bun.scan(code).exports.sort(), items: 3 }]);
          // (a pattern is a declarator too: #560)
          for (const code of [`export const { a, k: b }: ${t}${eq}${v}, c = ${v};`, `export const a = ${v}, [b, { c }]: ${t}${eq}${v};`]) expect([code, read(code)]).toEqual([code, { names: bun.scan(code).exports.sort(), items: 2 }]);
        }
    // a regex at a declarator's end is its own; a comment is not
    const code = "const a = /x,y/, b: Map<A, B> = /[/]\\//gi /* /z/ */, c = () => /x/ // it's /y/\n, d = 1 /* /x/ */, e = n / 2 / 3;\n";
    const s = scan(code);
    expect(typeof s === "string" ? s : s.items.map((it) => code.slice(it.start, it.end))).toEqual(["a = /x,y/", "b: Map<A, B> = /[/]\\//gi", "c = () => /x/", "d = 1", "e = n / 2 / 3"]);
    const a = await sameRun(`type Foo<A, B, C> = { a?: A; b?: B; c?: C };
const n = 3;
export const a = 1, b: Record<string, number> = { x: 2 };
export let c: Map<string, number>, d: Record<string, number>= { x: 4 };
export const pick = <T, U = string, V = U>(x: T) => x, { x: g }: Record<string, number> = { x: 5 };
export const foo = (): Foo<string, number, boolean> => ({ b: n }), less = n < 4, more = n > 2;
export const sum = () => a + b.x! + d.x! + g! + foo().b!;
`);
    expect([...a.exports.keys()].sort()).toEqual(["a", "b", "c", "d", "foo", "g", "less", "more", "pick", "sum"]);
  });

  test("with no semicolons, a line's end is told by what is on it: a regex, a type's >, a! and a++ end a value; an operator does not (#561)", async () => {
    const ends = ["/x/", "/[/]/gi", "/x/ // it's /y/", "/x/ /* a\n b */", "b || /x/", "b ||\n  /x/", "b ? /x/ : /y/", "() => /x/", 'f("x")!', "b++", "b as Map<A, B>", "b.in", "b.default", "b", "1 // =", "`${b}`"];
    const goesOn = ["function () {}", "async function () {}", "class {}"].flatMap((v) => ["", "b ||", "() =>", "!", "b ? c :", "typeof", "// /x/", "/* /x/ */", "b ||\n  // c =\n "].map((x) => `${x}\n  ${v}`));
    const bun = new Bun.Transpiler({ loader: "ts" });
    const nexts = ["export const z = 1", "export function z() {}", "export class z {}", "type T = Map<A, B>\nexport let z: Map<A, B>\nconst y = 1"];
    for (const v of [...ends, ...goesOn])
      for (const next of nexts) {
        const code = `export const a = ${v}\n${next}\n`;
        const s = scan(code);
        expect([code, typeof s === "string" ? s : [...s.exports.keys()].sort()]).toEqual([code, bun.scan(code).exports.sort()]);
        for (const it of typeof s === "string" ? [] : s.items) bun.transformSync(it.decl === undefined ? code.slice(it.start, it.end) : `let ${code.slice(it.start, it.end)}\n;`);
      }
    // one statement, over the line's end
    for (const code of ["export default\nfunction f() {}", "export default\nclass A {}", "export\nconst a = 1", "declare\nconst a: 1", "export abstract\nclass A {}", "if (a) b()\nelse\nvar c = 1", "export function f<\nconst A,\nconst B>(a: A, b: B) {}", 'const a =\nimport("x")', "const a =\ndeclare(1)", 'const a = ["b"] as\nconst']) expect([code, lines(code).length]).toEqual([code, 1]);
    // a name that starts as a keyword does is a name
    for (const word of ["import", "export", "const", "let", "var", "function", "class", "enum", "interface", "declare", "default", "async", "type"])
      for (const n of [`${word}ância`, `${word}$`, `${word}$1`, `${word}_a`]) {
        const read = (code: string) => {
          const s = scan(code);
          return [code, typeof s === "string" ? s : s.items.map((it) => it.names.join()), typeof s === "string" ? [] : [...s.exports.keys()]];
        };
        for (const value of [`${n} + "x"`, `${n}("x")`, `${n}.a("x")`, `b ||\n  ${n}("x")`]) {
          const code = `const a =\n  ${value}\nexport const z = 1`;
          expect(read(code)).toEqual([code, ["a", "z"], ["z"]]);
        }
        for (const code of [`${n}("x");\nexport const z = 1;`, `${n} = 1;\nexport const z = 1;`]) expect(read(code)).toEqual([code, ["", "z"], ["z"]]);
      }
    const a = await sameRun(`const n = 3
export const re = /x,y/
export let map: Map<string, number>
export const word = /[/]/gi, last = [n]![0]!
type T = Map<string, number>
export const pick = () => /z/
export function sum() { return re.source + word.flags + last + pick().source }
export default /q/
export const end = n as Partial<number>
`);
    expect([...a.exports.keys()].sort()).toEqual(["default", "end", "last", "map", "pick", "re", "sum", "word"]);
  });

  test("names that are strings (ES2022's), exported and imported: split, the same values", async () => {
    const a = await sameRun(`import { "x-y" as xy } from "./dep.ts";\nconst a = () => 1;\nconst b = () => xy();\nexport { a as "a-b", b };\nexport { "x-y" as "re-x" } from "./dep.ts";\n`, {
      "dep.ts": 'const x = () => "dep";\nexport { x as "x-y" };\n',
    });
    expect([...a.exports.keys()].sort()).toEqual(["a-b", "b", "re-x"]);
    expect(a.imports[0]!.spec).toBe("./dep.ts");
  });

  test("the module's exports are the file's: types left out, re-exports kept", () => {
    const code = `export interface T { a: number }\nexport type U = string;\nexport { x as y } from "./x";\nexport * from "./z";\nexport * as ns from "./n";\nconst a = () => 1;\nexport { a as alias };\nexport const b = () => 2;\n`;
    const a = parts(code);
    expect([...a.exports.keys()].sort()).toEqual(["alias", "b", "ns", "y"]);
    expect(a.exports.get("y")).toEqual({ kind: "re", spec: "./x", name: "x" });
    expect(a.stars).toEqual(["./z"]);
    // the base imports each module the file did, in order: their code runs as it did
    expect(a.specs).toEqual(["./x", "./z", "./n"]);
  });
});

describe("what runs when a module is loaded", () => {
  const pure = (expr: string, names: string[] = []) => {
    const code = `const x = ${expr};`;
    return pureExpr(code, mask(code, false), 10, code.length - 1, new Set(names));
  };
  test("no effect: functions (their bodies do not run), literals, the compiler's templates, fk's signal", () => {
    expect(pure(`() => { fetch("/x"); }`)).toBe(true);
    expect(pure(`function () { return go(); }`)).toBe(true);
    expect(pure(`async (a: number) => run(a)`)).toBe(true);
    expect(pure(`{ a: 1, b: [1, 2], m() { return go(); } }`)).toBe(true);
    expect(pure(`/* @__PURE__ */ _$template("<b>", 0, 1)`)).toBe(true);
    expect(pure(`signal(0)`, ["signal"])).toBe(true);
    expect(pure(`1 + 2 * 3`)).toBe(true);
  });
  test("an effect, or maybe one: calls, new, assignments, member reads, spreads, tagged templates", () => {
    expect(pure(`go()`)).toBe(false);
    expect(pure(`signal(0)`)).toBe(false);
    expect(pure(`new Map()`)).toBe(false);
    expect(pure(`(y = 1)`)).toBe(false);
    expect(pure(`obj.value`)).toBe(false);
    expect(pure(`[...list]`)).toBe(false);
    expect(pure("css`a`")).toBe(false);
    expect(pure(`signal(go())`, ["signal"])).toBe(false);
  });
});

describe("an app built with the split", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fk-split-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const big = (tag: string) => `"${tag.repeat(300)}"`;
  const files: Record<string, string> = {
    "log.ts": `export const runs: string[] = [];\nexport const mark = (s: string) => { runs.push(s); };\n`,
    "m.ts": `import { mark } from "./log";
let count = 0;
export const bump = () => ++count;
export const seen = () => count;
const shape = (s: string) => "<" + s + ">";
export function A() { return shape("A" + ${big("AAAA")}); }
export function B() { return shape("B" + ${big("BBBB")}); }
mark("m");
export default function Main() { return A().length + B().length; }
`,
    "extra.ts": `import { mark } from "./log";\nmark("extra");\nexport const Extra = () => "extra";\nexport const Unused = () => ${big("UUUU")};\n`,
    "barrel.ts": `export { A } from "./m";\nexport * from "./extra";\n`,
    "p1.ts": `import { A } from "./m";\nimport { runs } from "./log";\nexport const result = A().slice(0, 2);\nexport const ran = [...runs];\n`,
    "p2.ts": `import { bump, B } from "./m";\nexport { bump };\nexport const result = B().slice(0, 2);\n`,
    "p3.ts": `import * as all from "./m";\nexport { all };\n`,
    "p4.ts": `import { A as AA, Extra } from "./barrel";\nimport { runs } from "./log";\nexport const result = AA().slice(0, 2) + Extra();\nexport const ran = [...runs];\n`,
  };
  for (const [name, code] of Object.entries(files)) writeFileSync(join(dir, name), code);
  const out = join(dir, "out");
  const r = await Bun.build({
    entrypoints: ["p1", "p2", "p3", "p4"].map((p) => join(dir, `${p}.ts`)),
    outdir: out,
    target: "browser",
    splitting: true,
    plugins: [fk({ root: dir, split: true })],
  });
  /** A page's code: its file and every chunk it imports. */
  const loads = (page: string) => {
    const seen = new Set<string>();
    const walk = (f: string) => {
      if (seen.has(f)) return;
      seen.add(f);
      for (const x of readFileSync(join(out, f), "utf8").matchAll(/from\s*"\.\/([^"]+)"|import\s*"\.\/([^"]+)"/g)) walk(x[1] ?? x[2]!);
    };
    walk(`${page}.js`);
    return [...seen].map((f) => readFileSync(join(out, f), "utf8")).join("\n");
  };

  test("it builds", () => {
    expect(r.success).toBe(true);
  });

  test("a page loads the exports it imports: A's page has no B", () => {
    expect(loads("p1")).toContain("AAAA");
    expect(loads("p1")).not.toContain("BBBB");
    expect(loads("p2")).toContain("BBBB");
    expect(loads("p2")).not.toContain("AAAA");
  });

  test("the module's code runs once, as the whole module's did; its state is one", async () => {
    const p1 = await import(join(out, "p1.js"));
    expect(p1.result).toBe("<A");
    expect(p1.ran).toEqual(["m"]);
    const p2 = await import(join(out, "p2.js"));
    expect(p2.result).toBe("<B");
    p2.bump();
    p2.bump();
    // the whole module (a namespace import): the same parts, the same count
    const { all } = await import(join(out, "p3.js"));
    expect(all.seen()).toBe(2);
    expect(Object.keys(all).sort()).toEqual(["A", "B", "bump", "default", "seen"]);
    expect(all.default()).toBeGreaterThan(600);
  });

  test("an import from a barrel goes where the export is; the barrel's modules still run", async () => {
    const page = loads("p4");
    expect(page).not.toContain("BBBB");
    const p4 = await import(join(out, "p4.js"));
    expect(p4.result).toBe("<Aextra");
    expect(p4.ran).toContain("extra");
  });
});

// What a bundle leaves out: fk's code for the server, and what no part of the app uses.

/** The browser's bundle of an app with file routes whose page is `page`. */
async function routesBundle(page: string): Promise<string> {
  const dir = mkdtempSync(join(import.meta.dir, ".fk-bundle-"));
  try {
    writeFileSync(join(dir, "page.tsx"), page);
    writeFileSync(
      join(dir, "client.ts"),
      `import { hydrate } from "fk";
import { FileRouter, preloadRoutes } from "fk/internal/routes";
const routes: any[] = [{ id: "0", kind: "page", dir: [], seg: "", load: true, mod: () => import("./page.tsx") }];
await preloadRoutes(routes);
hydrate(() => FileRouter({ routes }));
`,
    );
    const r = await Bun.build({ entrypoints: [join(dir, "client.ts")], target: "browser", minify: true, define: { "process.env.NODE_ENV": '"production"' }, plugins: [fk({ root: dir })] });
    return (await Promise.all(r.outputs.map((o) => o.text()))).join("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test.skipIf(process.env.FK_COMPILE === "0")("a routes/ app's bundle has none of the server's rendering, nor, for a <title>, what sets any attribute", async () => {
  // (a boolean compared: a failure does not print the bundle)
  const js = await routesBundle(`export default () => <main><title>Home</title><h1>Home</h1></main>;`);
  expect(js.includes("fk/data")).toBe(true);
  // a resource's value sent as JSON; a <Navigate>'s answer; the router's guard against running there
  expect(js.includes("goes to the browser as JSON")).toBe(false);
  expect(js.includes("status:302")).toBe(false);
  expect(js.includes("on the server, render inside")).toBe(false);
  // createElement's, a spread's and Dynamic's
  expect(js.includes("defaultPlaybackRate")).toBe(false);
  // an ErrorBoundary's
  expect(js.includes("whose log has its error")).toBe(false);
});

test("what is used is there", async () => {
  const js = await routesBundle(`import { ErrorBoundary } from "fk";
export default (p: any) => <main {...p.data}><ErrorBoundary fallback="failed">{() => p.data.name}</ErrorBoundary></main>;`);
  expect(js.includes("defaultPlaybackRate")).toBe(true);
  expect(js.includes("whose log has its error")).toBe(true);
});
