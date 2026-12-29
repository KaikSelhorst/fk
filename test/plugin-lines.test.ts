// The plugin, for the browser: a route file loses its load and what only it
// uses, and keeps the file's lines and columns (#138): DevTools, a stack,
// Bun's source map point at the file's own lines.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";

const dir = mkdtempSync(join(import.meta.dir, ".fk-lines-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
mkdirSync(join(dir, "routes"), { recursive: true });

/** The plugin's output for the route file `source`, as the browser's bundle (fk dev, fk build) gets it. */
async function browser(source: string, name = "page.tsx"): Promise<string> {
  let load: any;
  fk({ root: dir, routes: join(dir, "routes"), hot: true }).setup({ onLoad: (o: any, f: any) => String(o.filter).includes("sx") && (load = f), onResolve() {}, config: {} } as any);
  const path = join(dir, "routes", name);
  writeFileSync(path, source);
  return (await load({ path, loader: "tsx" })).contents;
}

/** The line (1-based) of the first line holding `text`. */
const lineOf = (code: string, text: string) => code.split("\n").findIndex((l) => l.includes(text)) + 1;

describe("a route file in the browser keeps its lines (#138)", () => {
  test("its load and the imports only load uses gone; every other line where the file has it", async () => {
    const source = [
      'import { onMount, signal } from "fk";',
      'import { Database } from "bun:sqlite";',
      'import type { PageProps } from "fk/routes";',
      "",
      "const label = (n: number) => `n=${n}`;",
      "",
      "export const load = () => {",
      "  return { n: new Database(':memory:').query('select 1').get() };",
      "};",
      "",
      "export default (p: PageProps<typeof load>) => {",
      "  const count = signal(0);",
      "  onMount(() => {",
      '    console.warn("here");',
      "  });",
      "  return <button onClick={() => count.value++}>{count.value}</button>;",
      "};",
      "",
    ].join("\n");
    const out = await browser(source);
    for (const text of ['console.warn("here")', "onMount(() => {", "const count = signal(0)", "(p: PageProps<typeof load>) => {"]) expect(lineOf(out, text)).toBe(lineOf(source, text));
    // and its column
    const warn = lineOf(source, "console.warn");
    expect(out.split("\n")[warn - 1]!.indexOf("console.warn")).toBe(source.split("\n")[warn - 1]!.indexOf("console.warn"));
    expect(out).not.toContain("export const load");
    expect(out).not.toContain("bun:sqlite");
    expect(out).not.toContain("new Database");
    // a helper the transpiler keeps stays where it is (the bundle drops what nothing uses)
    expect(lineOf(out, "const label")).toBe(5);
    expect(out).toContain('import { onMount, signal } from "fk"');
  });

  test("a pattern beside what only load uses keeps its lines (#560)", async () => {
    const source = [
      'import { connect, site } from "../lib/c";',
      "",
      "const { title } = site,",
      "  {",
      "    posts,",
      "    key,",
      '  } = connect("SECRET");',
      "",
      "export const load = () => posts(key);",
      "",
      "export default () => <b>{title}</b>;",
      "",
    ].join("\n");
    const out = await browser(source, "pattern.tsx");
    expect(out).not.toContain("SECRET");
    expect(lineOf(out, "const { title } = site")).toBe(3);
    expect(lineOf(out, "const $$default = () =>")).toBe(11);
  });

  test("an import some of whose names only load used keeps the others, on its line", async () => {
    const source = [
      'import { signal, untrack } from "fk";',
      "",
      "export const load = () => untrack(() => 1);",
      "",
      "export default () => {",
      "  const n = signal(1);",
      "  return <b>{n.value}</b>;",
      "};",
      "",
    ].join("\n");
    const out = await browser(source, "partial.tsx");
    expect(out).toMatch(/import \{ signal \} from "fk";/);
    expect(out).not.toContain("untrack");
    expect(lineOf(out, "const n = signal(1)")).toBe(6);
  });

  test("its paths goes too, the line kept", async () => {
    const source = [
      'import { prerender } from "fk/routes";',
      "export const paths = prerender();",
      "export const load = () => ({ ok: true });",
      "",
      "export const Page = () => <i>ok</i>;",
      "",
    ].join("\n");
    const out = await browser(source, "static.tsx");
    expect(out).not.toContain("prerender");
    expect(out).not.toContain("const paths");
    expect(lineOf(out, "const Page = ")).toBe(5);
  });

  test("a module fk cannot cut in place (a `const` whose declarators only some go) is the transpiler's: still without its paths", async () => {
    const source = ['import { prerender } from "fk/routes";', "export const paths = prerender(), other = 2;", "", "export default () => <i>ok</i>;", ""].join("\n");
    const out = await browser(source, "mixed.tsx");
    expect(out).not.toContain("prerender");
    expect(out).toContain("other = 2");
  });

  test("the code it keeps runs as the transpiler's did", async () => {
    const source = [
      'import { signal } from "fk";',
      'import { readFileSync } from "node:fs";',
      "",
      "export const load = () => readFileSync('/etc/hostname', 'utf8');",
      "",
      "const label = (n: number) => `n=${n}`;",
      "export const Badge = (p: { n: number }) => <b>{label(p.n)}</b>;",
      "export default () => <Badge n={signal(2).value} />;",
      "",
    ].join("\n");
    const out = await browser(source, "runs.tsx");
    expect(out).not.toContain("node:fs");
    expect(out).toContain("const label = (n: number)");
    // it parses, its types and all, as the browser's bundle reads it
    expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out)).not.toThrow();
  });

  test("an import for its effect stays; a namespace only load used goes; import.meta stays: lines kept", async () => {
    const source = [
      'import "./theme.css";',
      'import * as db from "bun:sqlite";',
      'import { signal } from "fk";',
      "",
      "export const load = () => new db.Database(':memory:');",
      "",
      "export default () => {",
      "  const dev = import.meta.env?.DEV;",
      "  return <b>{signal(1).value}{dev}</b>;",
      "};",
      "",
    ].join("\n");
    const out = await browser(source, "ns.tsx");
    expect(out).toContain('import "./theme.css";');
    expect(out).not.toContain("bun:sqlite");
    expect(lineOf(out, "import.meta.env")).toBe(8);
  });

  test("a server function defined in the page: its body's imports gone from the browser's, the lines kept", async () => {
    const source = [
      'import { server } from "fk/routes";',
      'import { Database } from "bun:sqlite";',
      "",
      "const save = server(async (n: number) => {",
      "  new Database(':memory:').run('insert', [n]);",
      "});",
      "",
      "export default () => <button onClick={() => save(1)}>save</button>;",
      "",
    ].join("\n");
    const out = await browser(source, "fns.tsx");
    expect(out).not.toContain("bun:sqlite");
    expect(lineOf(out, "save(1)")).toBe(8);
    expect(lineOf(out, "const save = ")).toBe(4);
  });

  test("a dropped import whose name kept code still holds (a property): the transpiler's output, never a reference to nothing", async () => {
    const source = [
      'import { db } from "bun:sqlite";',
      "",
      "export const load = () => db;",
      "",
      "export default () => <i>{({ db: 1 }).db}</i>;",
      "",
    ].join("\n");
    const out = await browser(source, "prop.tsx");
    expect(out).not.toContain("bun:sqlite");
    expect(out).toContain(".db");
    expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out)).not.toThrow();
  });
});
