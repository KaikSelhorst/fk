// The compiler marks <a href> for fk/router only in apps that use it (see the
// `links` option of the compiler and the plugin).
import { describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "../src/compiler";
import { fk } from "../src/build/plugin";

const LINK = `const N = () => <nav><a href="/">home</a></nav>;`;

/** The client code fk's plugin compiles for `app/x.tsx`, in an app folder made of `files`. */
async function built(files: Record<string, string>, options: Parameters<typeof fk>[0] = {}): Promise<string> {
  const app = mkdtempSync(join(import.meta.dir, ".links-"));
  try {
    for (const [name, code] of Object.entries(files)) {
      mkdirSync(join(app, name, ".."), { recursive: true });
      writeFileSync(join(app, name), code);
    }
    writeFileSync(join(app, "x.tsx"), LINK);
    const r = await Bun.build({ entrypoints: [join(app, "x.tsx")], plugins: [fk({ root: app, ...options })], external: ["fk", "fk/*"] });
    return await r.outputs[0]!.text();
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
}

describe("links for the router", () => {
  test("the compiler marks each <a href> unless told the app has no router", () => {
    expect(compile(LINK)).toContain("_$link(");
    expect(compile(LINK, { links: false })).not.toContain("_$link(");
    expect(compile(LINK, { ssr: true })).toContain("_$scur(");
    expect(compile(LINK, { ssr: true, links: false })).not.toContain("_$scur(");
  });

  test("a link whose href may change is watched (`, 1`); one set once is not", () => {
    const links = (jsx: string) => compile(`const h = signal("/"); const N = (p) => <nav>${jsx}</nav>;`).match(/_\$link\([^)]*\)/g);
    // set once: written in the tag, or a string
    expect(links(`<a href="/">a</a><a href={"/x"}>b</a>`)).toEqual(["_$link(n1)", "_$link(n2)"]);
    // may change: a signal read, a function, a spread, anything computed
    expect(links(`<a href={h.value}>a</a><a href={() => h.value}>b</a><a {...p}>c</a><a href={\`/p/\${p.id}\`}>d</a>`)).toEqual([
      "_$link(n1, 1)",
      "_$link(n2, 1)",
      "_$link(n3, 1)",
      "_$link(n4, 1)",
    ]);
  });

  test.skipIf(process.env.FK_COMPILE === "0")("a build with root: marked when the app imports fk/router or fk/routes, or has routes/; not otherwise", async () => {
    expect(await built({})).not.toContain("$link");
    expect(await built({ "nav.tsx": `import { navigate } from "fk/router";\nexport const go = () => navigate("/");` })).toContain("$link");
    expect(await built({ "lib/a.ts": `export const r = () => import("fk/routes");` })).toContain("$link");
    expect(await built({ "lib/b.ts": `import "fk/router";` })).toContain("$link");
    expect(await built({ "routes/index.tsx": `export default () => <p>home</p>;` })).toContain("$link");
    // development, or an option given: as told
    expect(await built({}, { hot: true })).toContain("$link");
    expect(await built({ "nav.tsx": `import "fk/router";` }, { links: false })).not.toContain("$link");
  });
});

describe("JSX that skipped the compiler", () => {
  test.skipIf(process.env.FK_COMPILE === "0")("says so once in development; what the compiler leaves (<head>…) stays quiet", async () => {
    const { jsx } = await import("fk/jsx-runtime");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      jsx("head", {});
      expect(warn).not.toHaveBeenCalled();
      jsx("div", {});
      jsx("p", {});
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toContain("fk: <div> went through the JSX runtime: its module was not compiled");
    } finally {
      warn.mockRestore();
    }
  });
});
