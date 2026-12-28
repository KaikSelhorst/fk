// Named signals, for fk dev's assistant tools: the plugin names each `const x = signal(…)` in fk dev's
// browser bundle (only there), and src/dev/hot.ts lists those alive with their values.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { $named, namedSignals } from "../src/dev/hot";
import { createRoot as root, memo, signal } from "../src/reactive";
import { store } from "../src/store";

const dir = mkdtempSync(join(import.meta.dir, ".fk-named-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, "routes"), { recursive: true });

/** The plugin's output for `source` at routes/<name>: fk dev's browser bundle by default. */
async function compiled(source: string, name: string, options: { hot?: boolean; ssr?: boolean; target?: string } = {}): Promise<string> {
  const loads: [RegExp, any][] = [];
  const { target = "browser", ...rest } = options;
  fk({ root: dir, routes: join(dir, "routes"), hot: true, ...rest }).setup({ onLoad: (o: any, f: any) => loads.push([o.filter, f]), onEnd() {}, onResolve() {}, config: { target } } as any);
  const path = join(dir, "routes", name);
  writeFileSync(path, source);
  // (the hook a bundler would call for this file: a .tsx's, a .ts's)
  const load = loads.find(([filter]) => filter.test(path))![1];
  return (await load({ path, loader: name.endsWith("x") ? "tsx" : "ts" })).contents;
}

const SOURCE = [
  'import { signal, memo as derived, store } from "fk";',
  "",
  "const total = signal(0);",
  "",
  "export default () => {",
  "  const count: { value: number } = signal<number>(0);",
  "  const double = derived(() => count.value * 2);",
  "  const cart = store({ items: [] as string[], add: (x: string) => x });",
  "  const max = Math.max(1, 2);",
  "  return <b>{count.value}{double.value}{total.value}{max}</b>;",
  "};",
  "",
].join("\n");

describe("named signals: the plugin", () => {
  test("in fk dev's browser bundle, each `const x = signal(…)`, memo, store named with its file and line, the lines kept", async () => {
    const out = await compiled(SOURCE, "named.tsx");
    // (the module's own: `1`, made anew when the module runs again)
    expect(out).toContain('const total = _$named(signal(0), "total", "routes/named.tsx:3", 1);');
    expect(out).toContain('const count: { value: number } = _$named(signal<number>(0), "count", "routes/named.tsx:6");');
    expect(out).toContain('const double = _$named(derived(() => count.value * 2), "double", "routes/named.tsx:7");');
    expect(out).toContain('_$named(store({ items: [] as string[], add: (x: string) => x }), "cart", "routes/named.tsx:8")');
    expect(out).toContain("const max = Math.max(1, 2);");
    expect(out).toContain('import { $named as _$named } from "fk/internal/hot";');
    for (const name of ["total", "count", "double", "cart"]) expect(out.split("\n").findIndex((l) => l.includes(`const ${name}`)) + 1).toBe(SOURCE.split("\n").findIndex((l) => l.includes(`const ${name}`)) + 1);
    expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out)).not.toThrow();
  });

  test("a module without JSX (a store in lib/), one that ends in a // comment, a type argument with type arguments", async () => {
    const source = 'import { signal, store } from "fk";\nexport const cart = store({ items: [] as string[] });\nexport const counts = signal<Map<string, number>>(new Map());\n// end';
    const out = await compiled(source, "cart.ts");
    expect(out).toContain('export const cart = _$named(store({ items: [] as string[] }), "cart", "routes/cart.ts:2", 1);');
    expect(out).toContain('export const counts = _$named(signal<Map<string, number>>(new Map()), "counts", "routes/cart.ts:3", 1);');
    // the import past the comment, not in it
    expect(out).toContain('// end\n;import { $named as _$named } from "fk/internal/hot";');
    expect(() => new Bun.Transpiler({ loader: "ts" }).transformSync(out)).not.toThrow();
  });

  test("nothing named on the server, in a build (no hot option), or for a `signal` not fk's", async () => {
    expect(await compiled(SOURCE, "ssr.tsx", { ssr: true })).not.toContain("_$named");
    expect(await compiled(SOURCE, "build.tsx", { hot: false })).not.toContain("_$named");
    const other = 'import { signal } from "./my-signals";\nexport default () => { const s = signal(1); return <b>{s}</b>; };\n';
    expect(await compiled(other, "other.tsx")).not.toContain("_$named");
  });
});

describe("named signals: what the page holds", () => {
  test("those alive, one entry a declaration: its name, file and line, how many, the first values", () => {
    const keep = [
      $named(signal(41), "views", "routes/post.tsx:5"),
      ...[1, 2, 3, 4].map((n) => $named(signal(n), "likes", "routes/row.tsx:9")),
      $named(store({ items: ["a"] }), "cart", "routes/cart.tsx:3"),
    ];
    const total = $named(memo(() => (keep[0] as { value: number }).value + 1), "total", "routes/post.tsx:6");
    expect((total as { value: number }).value).toBe(42);
    const listed = namedSignals();
    expect(listed.find((s) => s.name === "views")).toEqual({ name: "views", at: "routes/post.tsx:5", count: 1, values: [41] });
    expect(listed.find((s) => s.name === "likes")).toEqual({ name: "likes", at: "routes/row.tsx:9", count: 4, values: [1, 2, 3] });
    expect(listed.find((s) => s.name === "total")!.values).toEqual([42]);
    expect(JSON.parse(JSON.stringify(listed.find((s) => s.name === "cart")!.values[0]))).toEqual({ items: ["a"] });
    expect(total).toBeDefined();
  });

  test("a memo nothing has read: said, not run by asking (asking never changes the page); read, its value", () => {
    let runs = 0;
    const source = signal(1);
    const unread = $named(memo(() => (runs++, source.value * 10)), "unread", "routes/me.tsx:2");
    expect(namedSignals().find((s) => s.name === "unread")!.values).toEqual(["(not computed: nothing has read it since it changed)"]);
    expect(runs).toBe(0);
    expect(unread.value).toBe(10);
    expect(namedSignals().find((s) => s.name === "unread")!.values).toEqual([10]);
    // changed, and not read since: the same, its old value never shown as if current
    source.value = 2;
    expect(namedSignals().find((s) => s.name === "unread")!.values).toEqual(["(not computed: nothing has read it since it changed)"]);
    expect(runs).toBe(1);
  });

  test("a memo that throws when read: what it threw, the others listed", () => {
    const keep = $named(
      memo(() => {
        throw new Error("no user");
      }),
      "user",
      "routes/me.tsx:4",
    );
    expect(() => keep.value).toThrow("no user");
    expect(namedSignals().find((s) => s.name === "user")!.values).toEqual(["[threw: no user]"]);
    expect(keep).toBeDefined();
  });

  test("gone from the page, though not collected yet: its owner disposed (a page left), its module run again (saved)", () => {
    let dispose!: () => void;
    const rows = root((d) => {
      dispose = d;
      return [1, 2].map((n) => $named(signal(n), "row", "routes/rows.tsx:4"));
    });
    expect(namedSignals().find((s) => s.name === "row")!.count).toBe(2);
    dispose();
    expect(namedSignals().some((s) => s.name === "row")).toBe(false);
    const first = $named(signal(3), "theme", "routes/theme.ts:2", 1);
    // the module run again, its declaration a line lower
    const again = $named(signal(10), "theme", "routes/theme.ts:3", 1);
    expect(namedSignals().filter((s) => s.name === "theme")).toEqual([{ name: "theme", at: "routes/theme.ts:3", count: 1, values: [10] }]);
    expect([rows, first, again]).toBeDefined();
  });

  test("a value that is not an object (a compiler's guess on a call that returned one): passed through, not listed", () => {
    expect($named(5 as unknown as object, "five", "routes/x.tsx:1")).toBe(5 as unknown as object);
    expect(namedSignals().some((s) => s.name === "five")).toBe(false);
  });
});
