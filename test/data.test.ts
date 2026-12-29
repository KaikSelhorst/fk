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
      // taken apart by plain names; what nothing names after it is left out (#552)
      I + "const { title, url } = c;\nout(title);",
      I + "const { title: t, n, } = c as any, { name } = c.site;\nout(t, n, name, c.title);",
      I + "const {\n  title, // c.url\n  n: m,\n}: any = c\nlet { n } = c\nn++;\nout(title, m, n);",
      I + "export const { title } = c;\nconst f = () => { const { title: n } = c; return { n }; };\nout(f(), ((title: any) => title)(2));",
      I + "const { url } = c;\n{ const { url } = c; }\nout(c.title);",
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
      I + "const { title, ...rest } = c;\nout(title);",
      I + "const { site: { name } } = c;\nout(name);",
      I + 'const { title = "x" } = c;\nout(title);',
      I + "const { title } = c ?? {};\nout(title);",
      I + "let title;\n({ title } = c);\nout(title);",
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
    // a token says it by its start, whatever its name; a password beside a host needs no digit (#552)
    const long = "aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xYz1aB";
    for (const token of ["sk_live_", "rk_live_", "sk_test_", "whsec_", "ghp_", "github_pat_", "glpat-", "xoxb-", "npm_", "sk-proj-"].map((t) => t + long).concat("AKIAIOSFODNN7EXAMPLE", `SG.${long}.${long}`, "-----BEGIN PRIVATE KEY-----\nMIIE")) expect([token, found({ a: token })]).toEqual([token, ["a"]]);
    expect(found({ a: `pk_live_${long}`, b: `phc_${long}`, c: long, d: `see sk_live_${long}`, e: "sk_live_…", f: "npm_config_user_agent_and_more_of_it", g: "sk-loading-spinner-wrapper-element-large" })).toEqual([]);
    expect(found({ db: { host: "db", password: "hunterhunter" }, smtp: { port: 25, pass: "hunterhunter" } })).toEqual(["db.password", "smtp.pass"]);
    expect(found({ form: { host: "Host", password: "Password" }, login: { user: "User", password: "Your-password" }, lower: { host: "host", password: "password" } })).toEqual([]);
    expect(found(`A=1\nTOKEN='ghp_${long}'\n`)).toEqual([""]);
    expect(found(url)).toEqual([""]);
    expect(found(`A=1\nDATABASE_URL="${url}"\n`)).toEqual([""]);
    expect(found("# Connect\n\nUse postgres://user:pass@host/db here.\n")).toEqual([]);
  });

  test("the compiler passes no object of a data file's: a store's text asks for it", () => {
    const at = (from: string, data?: (spec: string) => boolean) => compile(`import config from "${from}";\nexport default () => <main>{config.title}</main>;`, { data });
    expect(at("./config")).toContain("(config.title) : (config)");
    for (const f of ["./config.json", "./c.toml", "./c.yaml"]) expect(at(f)).toContain("=> (config.title)");
    // one with no extension: as fk build finds it
    expect(at("./config", (spec) => spec === "./config")).toContain("=> (config.title)");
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
    return { code: b.exitCode, marks: [...new Set(js.match(/(?:SECRET|KEEP)_\w/g))].sort(), warned: [...b.stderr.toString().matchAll(/(\w+\/[\w.]+): a (?:value|secret)[^\n]*?(?:by (\w+\/\w+)\.tsx?|\(line (\d+)\))/g)].map((m) => [m[1], m[2] ?? m[3]].join(" ")).sort() };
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
      "routes/a.tsx": C + "const { title, ...rest } = config;\nexport default () => <main>{title}</main>;\n",
      "routes/b.tsx": C + "(globalThis as any).db ??= connect(config.url);\nexport default () => <main>b</main>;\n",
      "routes/c.tsx": 'import { config } from "../lib/config";\nexport default () => <main>{config.title}</main>;\n',
      "lib/config.ts": `export const config = {\n  title: "KEEP_C",\n  db: { url: "${URL_}" },\n};\n`,
      // an example the page shows
      "routes/d.tsx": 'const EXAMPLE = "postgres://user:pass@host/db";\nexport default () => <code title="postgres://user:pass@host/db">{EXAMPLE}</code>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_C", "KEEP_O", "KEEP_T", "SECRET_K"], warned: ["lib/config.json routes/a", "lib/config.json routes/b", "lib/config.ts 3"] });
  // taken apart, or imported with no extension: by name too; a token in what is sent has its warning (#552)
  const token = "sk_live_SECRET_Tabcdef123456";
  expect(
    build({
      "lib/keys.json": JSON.stringify({ title: "KEEP_J", stripe: token }),
      "routes/a.tsx": C + "const { title, url } = config;\nconst db = connect(url);\nexport const load = () => db.posts().length;\nexport default () => <main>{title}</main>;\n",
      "routes/b.tsx": 'import keys from "../lib/keys";\nexport default () => <main>{keys.title}</main>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_J", "KEEP_T"], warned: [] });
  expect(
    build({
      "lib/keys.json": JSON.stringify({ title: "KEEP_J", stripe: token }),
      "routes/a.tsx": 'import keys from "../lib/keys";\nexport default () => <main>{Object.keys(keys).length}</main>;\n',
      "routes/b.tsx": 'import { config } from "../lib/config";\nexport default () => <main>{config.title}</main>;\n',
      "lib/config.ts": `export const config = {\n  title: "KEEP_C",\n  stripe: "${token}",\n};\n`,
      "routes/c.tsx": 'import { account } from "../lib/account";\nexport default () => <main>{account.id}</main>;\n',
      "lib/account.ts": 'export const account = {\n  id: "KEEP_I",\n  private_key: "-----BEGIN PRIVATE KEY-----\\nSECRET_P",\n};\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_C", "KEEP_I", "KEEP_J", "SECRET_P", "SECRET_T"], warned: ["lib/account.ts 3", "lib/config.ts 3", "lib/keys.json routes/a"] });
  // a token wherever the page's code has it, a login's password in a module, and an exported list's unused names (#556)
  const main = "export default () => <main>{config.title}</main>;\n";
  const shows = (name: string) => `import { config } from "../lib/${name}";\n${main}`;
  expect(
    build({
      "lib/fn.ts": `export const config = {\n  title: "KEEP_A",\n  price: (n: number) => \`$\${n}\`,\n  stripe: "${token}",\n};\n`,
      "lib/list.ts": `export const config = {\n  title: "KEEP_B",\n  keys: ["${token}"],\n};\n`,
      "lib/named.ts": `const KEY = "${token}";\nexport const config = { title: "KEEP_C", stripe: KEY };\n`,
      "lib/bearer.ts": `export const config = {\n  title: "KEEP_D",\n  auth: "Bearer ${token}",\n};\n`,
      "lib/login.ts": 'export const config = {\n  title: "KEEP_E",\n  db: {\n    password: "hunter",\n    host: "db.internal",\n  },\n  on() {},\n};\n',
      "lib/pay.ts": `export const pay = () =>\n  fetch("/x", { headers: { Authorization: "Bearer ${token}" } });\n`,
      ...Object.fromEntries(["fn", "list", "named", "bearer", "login"].map((n) => [`routes/${n}.tsx`, shows(n)])),
      "routes/click.tsx": `const KEY = "${token}";\nexport default () => <button onClick={() => fetch("/x", { headers: { Authorization: KEY } })}>x</button>;\n`,
      "routes/call.tsx": 'import { pay } from "../lib/pay";\nexport default () => <button onClick={() => pay()}>x</button>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_A", "KEEP_B", "KEEP_C", "KEEP_D", "KEEP_E", "SECRET_T"], warned: ["lib/bearer.ts 3", "lib/fn.ts 4", "lib/list.ts 3", "lib/login.ts 4", "lib/named.ts 1", "lib/pay.ts 2", "routes/click.tsx 1"] });
  expect(
    build({
      // public keys, a form's texts and rules, a token's form, an example of a URL, a token of the server's
      "lib/form.ts": 'export const config = {\n  title: "KEEP_F",\n  pk: "pk_live_abcdef1234567890",\n  ph: "phc_abcdef1234567890",\n  texts: { host: "Host", password: "Password" },\n  rules: { password: "min:8|max:64" },\n  hint: "sk_live_...",\n  show: () => "postgres://user:pass@host/db",\n};\n',
      "routes/form.tsx": shows("form").replace("<main>", '<main title="sk_live_xxxxxxxxxxxxxxxx" id="sk_live_your_key_here">'),
      "routes/load.tsx": `import { connect } from "../lib/connect";\nconst db = connect("Bearer ${token}");\nexport const load = () => db.posts().length;\nexport default () => <main>x</main>;\n`,
      "lib/taken.ts": 'import config from "./config.json";\nexport const { title, url } = config;\n',
      "routes/taken.tsx": 'import { title, url } from "../lib/taken";\nexport const load = () => url.length;\nexport default () => <main>{title}</main>;\n',
    }),
  ).toEqual({ code: 0, marks: ["KEEP_F", "KEEP_T"], warned: [] });
  // beside a comment, after a tag left as JSX, after a cast; not one in the server's branch
  expect(
    build({
      "lib/noted.ts": 'export const config = {\n  title: "KEEP_G",\n  db: {\n    user: "app", // read only\n    host: "db.internal",\n    password: "hunter2",\n  },\n};\n',
      "lib/vault.ts": 'export const config = {\n  title: "KEEP_H",\n  host: "db.internal",\n  // password: in the vault\n  label: "shop-front-2",\n};\n',
      "lib/cast.ts": `export const config = <any>{\n  title: "KEEP_I",\n  url: "${URL_}",\n};\n`,
      "lib/typed.ts": `type Of<A, B> = any;\nexport const config: Of<string, () => void> = {\n  title: "KEEP_J",\n  url: "${URL_}",\n};\n`,
      ...Object.fromEntries(["noted", "vault", "cast", "typed"].map((n) => [`routes/${n}.tsx`, shows(n)])),
      "routes/tag.tsx": `const THEME = "x";\nexport default () => <main><script innerHTML={THEME} /><button onClick={() => fetch("/x", { headers: { Authorization: "Bearer ${token}" } })}>go</button></main>;\n`,
      "lib/get.ts": "export const get = (p: string) => {\n  if (typeof window === \"undefined\") return fetch(`https://api.example.com/${p}?key=" + token + "`, { headers: { a: `Basic ${btoa(\"" + token + ":\")}` } });\n  return fetch(\"/api/\" + p);\n};\n",
      "routes/get.tsx": 'import { get } from "../lib/get";\nexport default () => <button onClick={() => get("a")}>x</button>;\n',
      // (what Bun writes another way: a tab as \\t, </script as <\\/script)
      ...Object.fromEntries([["tab", "\t"], ["end", "</script>"]].map(([n, x]) => [`routes/${n}.tsx`, `const send = (p: string) =>\n  fetch(typeof window === "undefined" ? "https://api.example.com" + p : "/api" + p, {\n    body: \`key:${x} ${token}\`,\n  });\nexport default () => <button onClick={() => send("a")}>x</button>;\n`])),
    }),
  ).toEqual({ code: 0, marks: ["KEEP_G", "KEEP_H", "KEEP_I", "KEEP_J", "SECRET_K", "SECRET_T"], warned: ["lib/cast.ts 3", "lib/noted.ts 6", "lib/typed.ts 4", "routes/end.tsx 3", "routes/tab.tsx 3", "routes/tag.tsx 2"] });
}, 60_000);
