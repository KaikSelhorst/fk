// Hot components (fk dev): a component registered again with new code
// updates its instances in place; signals made outside it keep their values.
// In both modes (compiled by test/preload.ts, or FK_COMPILE=0).
import { container, fire } from "./dom-shim";
import { describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { For, hydrate, onCleanup, render, signal } from "fk";
import { $register } from "fk/internal/hot";
import { fk } from "../src/build/plugin";
import { serverRender } from "./ssr-helpers";
import * as hot from "./ssr/hot";

const html = (root: any) => root.innerHTML.replace(/<!--[^>]*-->/g, "");
const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe("hot components", () => {
  test("a component's instances take its new code; a store keeps its value", async () => {
    const count = signal(0);
    const V1 = (p: { label: string }) => (
      <button onClick={() => count.value++}>
        {p.label} one: {() => count.value}
      </button>
    );
    $register("/app/Counter.tsx", { Counter: V1 });
    const root = container();
    render(
      () => (
        <div>
          <V1 label="a" />
          <p>x</p>
          <V1 label="b" />
        </div>
      ),
      root,
    );
    fire((root.firstElementChild as any).firstElementChild, "click");
    expect(html(root)).toBe("<div><button>a one: 1</button><p>x</p><button>b one: 1</button></div>");
    const p = (root.firstElementChild as any).firstElementChild.nextElementSibling;
    // the module runs again (a save): a new function under the same name
    const V2 = (props: { label: string }) => <i>{props.label} two: {() => count.value}</i>;
    $register("/app/Counter.tsx", { Counter: V2 });
    await tick();
    expect(html(root)).toBe("<div><i>a two: 1</i><p>x</p><i>b two: 1</i></div>");
    // what is around it stays: the same node
    expect((root.firstElementChild as any).firstElementChild.nextElementSibling).toBe(p);
    count.value = 5;
    expect(html(root)).toBe("<div><i>a two: 5</i><p>x</p><i>b two: 5</i></div>");
    // new instances, from the old reference too, render the new code
    const more = container();
    render(() => <V1 label="c" />, more);
    expect(html(more)).toBe("<i>c two: 5</i>");
  });

  test("a component's own signals start again; its cleanups run", async () => {
    let cleaned = 0;
    const A = () => {
      const n = signal(10);
      onCleanup(() => cleaned++);
      return <b onClick={() => n.value++}>{() => n.value}</b>;
    };
    $register("/app/Own.tsx", { A });
    const root = container();
    render(() => <A />, root);
    fire(root.firstElementChild, "click");
    expect(html(root)).toBe("<b>11</b>");
    $register("/app/Own.tsx", {
      A: () => {
        const n = signal(10);
        return <b>{() => n.value} new</b>;
      },
    });
    await tick();
    expect(html(root)).toBe("<b>10 new</b>");
    expect(cleaned).toBe(1);
  });

  test("inside a list, each row updates", async () => {
    const Row = (p: { v: string }) => <li>{p.v}</li>;
    $register("/app/Row.tsx", { Row });
    const items = signal(["a", "b"]);
    const root = container();
    render(() => <ul><For each={items}>{(v: string) => <Row v={v} />}</For></ul>, root);
    $register("/app/Row.tsx", { Row: (p: { v: string }) => <li>{p.v}!</li> });
    await tick();
    expect(html(root)).toBe("<ul><li>a!</li><li>b!</li></ul>");
    items.value = ["a", "b", "c"];
    expect(html(root)).toBe("<ul><li>a!</li><li>b!</li><li>c!</li></ul>");
  });

  test("a component another module exports again stays its own module's", async () => {
    const Home = () => <p>one</p>;
    $register("/app/home.tsx", { Home });
    // routes/index.tsx: export default Home
    $register("/app/routes/index.tsx", { default: Home });
    const root = container();
    render(() => <Home />, root);
    $register("/app/home.tsx", { Home: () => <p>two</p> });
    await tick();
    expect(html(root)).toBe("<p>two</p>");
  });

  test("a component whose output is one live expression keeps its state: only the expression updates (#271)", async () => {
    for (const shape of ["and", "ternary"]) {
      let mounts = 0;
      let toggle = () => {};
      const Alone = () => {
        mounts++;
        const open = signal(false);
        toggle = () => (open.value = !open.value);
        return shape === "and" ? <>{() => open.value && <p>hello</p>}</> : <>{() => (open.value ? <p>odd</p> : <p>even</p>)}</>;
      };
      $register(`/app/Alone-${shape}.tsx`, { Alone });
      const root = container();
      render(() => <div><Alone /></div>, root);
      toggle();
      expect([mounts, html(root)]).toEqual([1, shape === "and" ? "<div><p>hello</p></div>" : "<div><p>odd</p></div>"]);
      toggle();
      expect([mounts, html(root)]).toEqual([1, shape === "and" ? "<div></div>" : "<div><p>even</p></div>"]);
      // new code still renders it again, from the start
      $register(`/app/Alone-${shape}.tsx`, { Alone: () => <b>two</b> });
      await tick();
      expect(html(root)).toBe("<div><b>two</b></div>");
    }
  });

  test("the same function registered again changes nothing", async () => {
    let runs = 0;
    const S = () => (runs++, <span>s</span>);
    $register("/app/Same.tsx", { S });
    const root = container();
    render(() => <S />, root);
    $register("/app/Same.tsx", { S });
    await tick();
    expect(runs).toBe(1);
  });
});

describe("hot components, server rendered", () => {
  test("hydrated in place, then updated by new code", async () => {
    const markup = await serverRender("hot", (app) => app.Page());
    const root = container();
    root.innerHTML = markup;
    const h1 = root.firstElementChild!.firstElementChild;
    hydrate(() => hot.Page(), root);
    // the server's nodes, taken over
    expect(root.firstElementChild!.firstElementChild).toBe(h1);
    expect(html(root)).toBe("<main><h1>hot</h1><b>7</b><button>1</button></main>");
    hot.count.value = 2;
    expect(html(root)).toBe("<main><h1>hot</h1><b>7</b><button>2</button></main>");
    $register("/app/hot.tsx", { Badge: (p: { n: number }) => <em>{p.n * 2}</em> });
    await tick();
    expect(html(root)).toBe("<main><h1>hot</h1><em>14</em><button>2</button></main>");
    expect(root.firstElementChild!.firstElementChild).toBe(h1);
  });
});

describe("hot components, server rendered: one live expression (#271)", () => {
  test("hydrated in place with no mismatch, mounted once, its expression updated", async () => {
    const markup = await serverRender("hot", (app) => app.LonePage());
    const root = container();
    root.innerHTML = markup;
    const i = root.querySelector("i");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      hot.lone.mounts = 0;
      hydrate(() => hot.LonePage(), root);
      expect(warn.mock.calls).toEqual([]);
    } finally {
      warn.mockRestore();
    }
    // the server's nodes, taken over
    expect(root.querySelector("i")).toBe(i);
    expect(html(root)).toBe("<main><i>closed</i><b>after</b></main>");
    hot.lone.toggle();
    expect([hot.lone.mounts, html(root)]).toEqual([1, "<main><p>open</p><b>after</b></main>"]);
  });
});

/** The plugin's output for `source` (as fk dev's hot option compiles it). */
async function transform(source: string, options: { ssr?: boolean; root?: string; routes?: string } = {}): Promise<string> {
  let load: any;
  fk({ hot: true, ...options }).setup({ onLoad: (o: any, f: any) => String(o.filter).includes("sx") && (load = f) } as any);
  const path = `/tmp/fk-hot-${Math.random().toString(36).slice(2)}.tsx`;
  await Bun.write(path, source);
  return (await load({ path })).contents;
}

describe("the plugin's hot option", () => {
  test("a module of components registers them and accepts its update", async () => {
    const out = await transform('export const Counter = () => <b>1</b>;\nfunction Inner() { return <i /> }\nexport default () => <Counter />;\n');
    expect(out).toContain('import { $register as _$register } from "fk/internal/hot"');
    expect(out).toMatch(/_\$register\("[^"]+", \{ Counter, Inner, default: \$\$default \}\)/);
    expect(out).toContain("const $$default = ");
    expect(out).toContain("export default $$default;");
    expect(out).toContain("import.meta.hot.accept();");
  });

  test("a default export on line 1, after the templates the compiler writes there: registered as on the server (#143)", async () => {
    for (const source of ["export default () => <ul><li>x</li></ul>;\n", 'export default () => <p>{"a;export default b"}</p>;\n']) {
      const out = await transform(source);
      expect(out).toMatch(/_\$register\("[^"]+", \{ default: \$\$default \}\)/);
      expect(out.split("\n")[0]).toContain("const $$default = ");
      expect(out).toContain("export default $$default;");
      // the server's registers it too: the same regions on both sides
      expect(await transform(source, { ssr: true })).toContain("default: $$default");
      expect(() => new Bun.Transpiler({ loader: "tsx" }).transformSync(out.replace("import.meta.hot.accept();", ""))).not.toThrow();
    }
  });

  test("a route's load does not stop it; another export does", async () => {
    expect(await transform("export const load = () => 1;\nexport const Page = () => <b />;\n")).toContain("import.meta.hot.accept();");
    const store = await transform("export const count = 1;\nexport const Page = () => <b />;\n");
    expect(store).toContain("_$register(");
    expect(store).not.toContain("import.meta.hot");
  });

  test("a component's name in a comment, a template or JSX's text is none (#278)", async () => {
    const source = 'export const code = `\nconst Counter = () => <button>+</button>;\n`;\n/*\nfunction Example() {}\n*/\nexport default function Page() { return <pre>{code}\nconst Shown = 1\n</pre>; }\n';
    for (const ssr of [false, true]) expect(await transform(source, { ssr })).toMatch(/_\$register\("[^"]+", \{ Page \}\)/);
    // nor an export there: the module takes its update
    expect(await transform("/*\nexport const count = 1;\n*/\nexport const Page = () => <b>it's</b>;\nexport const Next = () => <i />;\n")).toMatch(/\{ Page, Next \}\);\nimport\.meta\.hot\.accept/);
  });

  test("a page's component that only its load renders is not in the browser's code, nor named there (#663)", async () => {
    const source = 'const Card = () => <b>card</b>;\nfunction Mail() { return <i />; }\nconst Row = () => <u />, Both = () => <s />;\nexport const load = async () => ({ embed: [<Card />, <Mail />, <Both />] });\nexport default function Page() { return <main><Row /><Both /></main>; }\n';
    const page = { root: "/tmp", routes: "/tmp" };
    expect(await transform(source, page)).toMatch(/_\$register\("[^"]+", \{ Row, Page \}\)/);
    expect(await transform(source, page)).not.toContain("Card");
    expect(await transform(source, { ...page, ssr: true })).toMatch(/_\$register\("[^"]+", \{ Card, Mail, Row, Page \}\)/);
  });

  test("on the server: registered, no accept", async () => {
    const out = await transform("export const Page = () => <b />;\n", { ssr: true });
    expect(out).toContain("_$register(");
    expect(out).not.toContain("import.meta.hot");
  });

  test("a module without components is left as it is", async () => {
    expect(await transform("export const count = 1;\n")).not.toContain("$register");
  });
});

describe("fk dev's browser bundle (Bun's dev server: no define)", () => {
  test("fk's own variables are written in: no `process` read in the browser", async () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-devbundle-"));
    try {
      // what a page's bundle reaches: the JSX runtime (a <script> goes through it) and fk/routes (locales)
      writeFileSync(join(dir, "entry.ts"), 'import { jsx } from "fk/jsx-runtime";\nimport { locale } from "fk/i18n";\n(globalThis as any).x = [jsx, locale];\n');
      const r = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "browser", plugins: [fk({ hot: true })] });
      expect(r.success).toBe(true);
      const code = await r.outputs[0]!.text();
      expect(code).not.toMatch(/process\.env\.FK_/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
