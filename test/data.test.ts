// Data files in the browser's build (src/build/data.ts): only the values the page names, a warning for a secret sent (#548).
import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataByName, secretsIn } from "../src/build/data";
import { compile } from "../src/compiler";

const CLI = join(import.meta.dir, "../bin/fk.ts");
const top = mkdtempSync(join(import.meta.dir, ".fk-data-"));
afterAll(() => rmSync(top, { recursive: true, force: true }));
const write = (dir: string, files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
};

describe("a data file imported by name (#548)", () => {
  const dir = join(top, "by-name");
  write(dir, {
    "c.json": '{ "title": "T", "url": "SECRET", "site": { "name": "N", "tags": ["a", "b"] }, "class": "C", "x-y": 1, "default": "D", "n": 3 }',
    "d.json": '{ "title": "D", "url": "SECRET" }',
    "c_d.json": '{ "title": "CD", "url": "SECRET" }',
    "e.json": '{ "título": "É", "t": "x", "d_title": "ED", "url": "SECRET" }',
    "l.json": '["SECRET", "b"]',
    "c.toml": 'title = "TOML"\nurl = "SECRET"\n[site]\nname = "N"\n',
    "c.yaml": "title: YAML\nurl: SECRET\n",
  });
  const I = 'import c from "./c.json";\n';
  let id = 0;
  /** What the module gives `out`, bundled, and whether the bundle has the file's `url`. */
  const run = async (code: string) => {
    const file = join(dir, `m${id++}.ts`);
    writeFileSync(file, code);
    const built = await Bun.build({ entrypoints: [file] });
    const js = await built.outputs[0]!.text();
    const seen: string[] = [];
    new Function("out", js.replace(/export \{[^}]*\};?/g, ""))((...a: unknown[]) => seen.push(JSON.stringify(a)));
    return { seen, whole: js.includes("SECRET") };
  };

  test("read by name only: the rest is left out, and it runs the same", async () => {
    for (const code of [
      I + "out(c.title, c?.title, c!.title, c . title, `${c.title}`, c.site.name, c.site.tags.map((x) => x));",
      'import * as c from "./c.json";\nout(c.title);',
      I + "out(...c.site.tags, { ...c.site }, { title: c.title, c: 1 }, c.class);",
      I + 'out("c.title", c.title /* c.url */); // c.url',
      I + "type C = typeof c;\nconst f = (x: Pick<C, 'title'>) => x.title;\nout(c.title, f({ title: 'x' }));",
      'import c from "./c.json" with { type: "json" };\nout(c.title);',
      'import c, { n, site as s } from "./c.json";\nout(c.title, n, s.name);',
      'import\n  c\n  from "./c.json";\nout(c.title);',
      I + 'import d from "./d.json";\nout(c.title, d.title);',
      'import c from "./c.toml";\nout(c.title, c.site.name);',
      'import c from "./c.yaml";\nout(c.title);',
      I + "const o = { c: { title: 5 } };\nout(o.c.title, c.title);",
      I + "function f() { return c.title; }\nclass A { v = c.n; get w() { return c.site; } }\nout(f(), new A().v, new A().w.name);",
      I + "out(c.n == 3, c.n === 3, c.n >= 3);",
      // two names that join the same way, a letter outside ASCII (#551)
      'import e from "./e.json";\nimport e_d from "./c_d.json";\nout(e.d_title, e_d.title);',
      'import e from "./e.json";\nout(e.título, e.t);',
      'import ação from "./e.json";\nout(ação.título, `${ação?.t}`);',
    ]) {
      const { code: named, uses } = dataByName(code, "ts", dir);
      const [before, after] = [await run(code), await run(named)];
      expect([code, after.seen, after.whole, uses.every((u) => u.names !== null)]).toEqual([code, before.seen, false, true]);
      expect(named.split("\n").length).toBe(code.split("\n").length);
    }
  });

  test("read in any other way, it is left as it was", async () => {
    for (const code of [
      I + "const f = (c: any) => c.title;\nout(f({ title: 9 }), c.title);",
      I + "{ const c = { title: 8 }; out(c.title); }\nout(c.title);",
      I + "const { title } = c;\nout(title);",
      I + "out(Object.keys(c).length);",
      I + 'const k = "title";\nout((c as any)[k]);',
      I + "out((c as any).title, c.title);",
      I + "out((c as any).missing, c.title);",
      I + "out(c.hasOwnProperty('title'));",
      I + "out(c.default);",
      I + "c.n = 4;\nout(c.n);",
      I + "c.n++;\nout(c.n);",
      I + "delete (c as any).n;\nout(c.n);",
      I + "export { c };\nout(c.title);",
      I + "out({ c }.c.title);",
      'import l from "./l.json";\nout(l.map((x) => x), l.length);',
    ]) {
      const { code: same, uses } = dataByName(code, "ts", dir);
      expect(same).toBe(code);
      expect([code, uses.some((u) => u.names === null)]).toEqual([code, true]);
      expect((await run(same)).seen[0]).not.toContain("Error");
    }
    expect(dataByName("export const a = 1;", "ts", dir)).toEqual({ code: "export const a = 1;", uses: [] });
    // for a type only: not read
    expect(dataByName(I + "export type C = typeof c;", "ts", dir).uses).toEqual([]);
  });

  test("a file another module takes whole is left as it was in all: it may write to it (#551)", () => {
    const code = I + 'import d from "./d.json";\nout(c.title, d.title);';
    const { code: named, uses } = dataByName(code, "ts", dir, () => false, new Set([join(dir, "c.json")]));
    expect(named).toBe(code.replace("import d ", "import { title as $fk_0_d_title } ").replace("d.title", "$fk_0_d_title"));
    expect(uses.map((u) => u.names)).toEqual([["title"]]);
  });

  test("what looks like a secret in a data file: less than in code", () => {
    const found = (data: unknown, names: string[] | null = null) => secretsIn({ path: "", data, names });
    const url = "postgres://app:hunter2@db/app";
    expect(found({ title: "Shop", db: { url }, list: [{ url }] })).toEqual(["db.url", "list[0].url"]);
    expect(found({ title: "Shop", db: { url } }, ["title"])).toEqual([]);
    expect(found({ password: "hunter2", smtp_pass: "hunter2", clientSecret: "a1b2c3" })).toEqual(["password", "smtp_pass", "clientSecret"]);
    // a file of texts, of posts, an app's public key
    expect(found({ password: "Password", secret: "Contraseña", key: "getting-started-2024-01", id: "a1b2c3d4e5f6a7b8c9d0", apiKey: "AIzaSy1234567890abcdef", help: "see postgres://user:pass1@host/db", private: true })).toEqual([]);
    expect(found(url)).toEqual([""]);
    expect(found(`A=1\nDATABASE_URL="${url}"\n`)).toEqual([""]);
    expect(found("# Connect\n\nUse postgres://user:pass@host/db here.\n")).toEqual([]);
  });

  test("the compiler passes no object of a data file's: a store's text asks for it", () => {
    const at = (from: string) => compile(`import config from "${from}";\nexport default () => <main>{config.title}</main>;`);
    expect(at("./config")).toContain("(config.title) : (config)");
    for (const f of ["./config.json", "./c.toml", "./c.yaml"]) expect(at(f)).toContain("=> (config.title)");
  });
});

test("fk build sends the values a page names of a data file, and warns of a secret it sends with the rest (#548)", () => {
  const app = join(top, "app");
  const URL_ = "postgres://app:SECRET_K@db.internal/app";
  const C = 'import config from "../lib/config.json";\nimport { connect } from "../lib/connect";\n';
  const page = "export const load = () => db.posts().length;\nexport default ({ data }: any) => <main>{config.title}: {data}</main>;\n";
  const build = (files: Record<string, string>) => {
    rmSync(app, { recursive: true, force: true });
    write(app, {
      "package.json": '{ "name": "app", "type": "module" }',
      "lib/connect.ts": "export const connect = (k: string) => ({ k, posts: () => [k.length] });\n",
      "lib/config.json": JSON.stringify({ title: "KEEP_T", url: URL_, other: "KEEP_O" }),
      ...files,
    });
    const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, stdout: "pipe", stderr: "pipe" });
    const client = join(app, "dist/client");
    const js = b.exitCode === 0 ? readdirSync(client).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(client, f), "utf8")).join("\n") : "";
    return { code: b.exitCode, marks: [...new Set(js.match(/(?:SECRET|KEEP)_\w/g))].sort(), warned: [...b.stderr.toString().matchAll(/(\w+\/[\w.]+): a (?:value|URL)[^\n]*?(?:by (\w+\/\w+)\.tsx?|\(line (\d+)\))/g)].map((m) => [m[1], m[2] ?? m[3]].join(" ")).sort() };
  };
  expect(
    build({
      "routes/a.tsx": C + "const db = connect(config.url);\n" + page,
      "routes/b.tsx": C.replace("import config", "import * as config") + "const db = connect(config.url);\n" + page,
      "routes/c.tsx": 'import { title, db } from "../lib/both";\nexport const load = () => db.posts().length;\nexport default ({ data }: any) => <main>{title}{data}</main>;\n',
      "lib/both.ts": 'import config from "./config.json";\nimport { connect } from "./connect";\nexport const title = config.title;\nexport const db = connect(config.url);\n',
      "routes/d.tsx": C + 'import { server } from "fk/routes";\nconst db = connect(config.url);\nconst posts = server(async () => db.posts());\nexport default () => <main onClick={() => posts()}>{config.title}</main>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_T"], warned: [] });
  // a value another module writes to: the page has the object, not the file's value (#551)
  build({
    "lib/theme.ts": 'import config from "./config.json";\nexport const dark = () => { config.title = "DARK"; };\n',
    "lib/other.json": '{ "name": "KEEP_N", "rest": "REST" }',
    "routes/a.tsx": 'import config from "../lib/config.json";\nimport other from "../lib/other.json";\nimport { dark } from "../lib/theme";\nexport default () => <main onClick={dark}>{config.title}{other.name}</main>;\n',
    "routes/b.tsx": 'import config from "../lib/config.json";\nexport default () => <main>{config.other}</main>;\n',
  });
  const written = readdirSync(join(app, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(app, "dist/client", f), "utf8")).join("\n");
  const object = /([\w$]+)\.title="DARK"/.exec(written)?.[1];
  expect(object).toBeDefined();
  expect(written.split(`${object}.title`).length).toBe(3);
  expect(written).not.toContain("REST");
  // a file a plugin of the app's reads is left to it
  expect(
    build({
      "bunfig.toml": '[serve.static]\nplugins = ["./plugin.ts"]\n',
      "plugin.ts": 'export default { name: "yaml", setup(build: any) { build.onLoad({ filter: /\\.yaml$/g }, () => ({ contents: "export default { title: \\"KEEP_Y\\" }", loader: "js" })); } };\n',
      "lib/c.yaml": "title: KEEP_N\n",
      "routes/a.tsx": 'import c from "../lib/c.yaml";\nimport config from "../lib/config.json";\nexport default () => <main>{c.title}{config.title}</main>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_T", "KEEP_Y"], warned: [] });
  expect(
    build({
      "routes/a.tsx": C + "const { title } = config;\nexport default () => <main>{title}</main>;\n",
      "routes/b.tsx": C + "(globalThis as any).db ??= connect(config.url);\nexport default () => <main>b</main>;\n",
      "routes/c.tsx": 'import { config } from "../lib/config";\nexport default () => <main>{config.title}</main>;\n',
      "lib/config.ts": `export const config = {\n  title: "KEEP_C",\n  db: { url: "${URL_}" },\n};\n`,
      // an example the page shows
      "routes/d.tsx": 'const EXAMPLE = "postgres://user:pass@host/db";\nexport default () => <code title="postgres://user:pass@host/db">{EXAMPLE}</code>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_C", "KEEP_O", "KEEP_T", "SECRET_K"], warned: ["lib/config.json routes/a", "lib/config.json routes/b", "lib/config.ts 3"] });
}, 30_000);
