// What only the server uses of a module, out of the browser's bundle (src/build/server-only.ts).
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { askWindow, forPage, looksSecret } from "../src/build/kept";
import { withoutIdle, withoutServerOnly } from "../src/build/server-only";

const CLI = join(import.meta.dir, "../bin/fk.ts");
/** The module without its blank lines, one line. */
const left = (code: string, bodies: string[] = []) =>
  withoutServerOnly(code, bodies, bodies.length === 0, "tsx", "routes/x.tsx").split("\n").map((l) => l.trim()).filter(Boolean).join(" ");

describe("a declaration only the server's code uses (#488)", () => {
  const END = "export const load = () => jwt.a; export default () => n;";
  test("removed with what only it names; one the browser's uses, or that nothing uses, stays", () => {
    expect(left(`const key = read("k"); const jwt = signer(key); const n = go(); const unused = track(); ${END}`)).toBe(`const n = go(); const unused = track(); ${END}`);
    expect(left(`const { jwt, b } = make("k"); class K { static x = go(); } function n() {} ${END.replace("jwt.a", "K.x + jwt")}`)).toBe(`function n() {} ${END.replace("jwt.a", "K.x + jwt")}`);
    // one of a list: its value gone, the others in place, and the lines
    expect(withoutServerOnly(`const jwt = signer(\n  "k",\n), n = go();\n${END}`, [], true, "tsx", "x")).toBe(`const jwt = undefined\n\n, n = go();\n${END}`);
  });
  test("a local or a parameter of its name is no use of it", () => {
    const code = `const jwt = track(); export const load = (n) => { const jwt = n; return jwt; }; export default () => 1;`;
    expect(left(code)).toBe(code);
    expect(left(`const jwt = signer("k"); export const load = () => jwt; export default (jwt) => jwt.a;`)).toBe("export const load = () => jwt; export default (jwt) => jwt.a;");
  });
  test("used by both: a call the bundler may drop, when nothing the page takes names it; fk's own as it is", () => {
    expect(left(`const jwt = signer("k") as J; export const all = () => jwt.all(); export const like = $fkServer("u");`, ["async () => jwt.b"])).toBe(
      `const jwt = /* @__PURE__ */ (() => ( signer("k") as J))(); export const all = () => jwt.all(); export const like = $fkServer("u");`,
    );
    // (a regex at its end is its own: #561)
    expect(left(`const jwt = signer("k") || /x/g /* c */; export const all = () => jwt.all();`, ["async () => jwt.b"])).toBe(`const jwt = /* @__PURE__ */ (() => ( signer("k") || /x/g))() /* c */; export const all = () => jwt.all();`);
    const code = `import { signal } from "fk"; const jwt = signal(0); export const load = () => jwt.value; export default () => jwt;`;
    expect(left(code)).toBe(code);
  });
  test("a statement goes with what it names; one that names the browser's too stops the build, naming both", () => {
    expect(left(`const jwt = signer("k"); jwt.on("error", () => 1); const n = go(); setup(n); ${END}`)).toBe(`const n = go(); setup(n); ${END}`);
    expect(() => left(`const jwt = signer("k");\nconst n = go();\njwt.on("error", () => n.b());\n${END}`)).toThrow("routes/x.tsx:3: this statement uses jwt, which only the server's code uses (load, or a server function), and n, which the browser's does");
  });
  test("a statement on load itself, or on an export only the server uses, goes with it (#566)", () => {
    const page = "const n = go(); export default () => n;";
    for (const on of ["load.max = 3;", "Object.assign(load, { max: 3 });", "if (dev) { load.max = 3; }", "const was = track(load);"]) expect(left(`export const load = () => 1;\n${on}\n${page}`)).toBe(`export const load = () => 1; ${page}`);
    const code = (on: string) => `export const db = connect("k");\n${on}\nexport const n = 1;`;
    const gone = (on: string) => withoutServerOnly(code(on), [], false, "ts", "lib/db.ts", new Set(["db"]), (n) => n === "n").trim();
    for (const on of ['db.on("error", () => 1);', "db.max = 3;", "Object.assign(db, { max: 3 });", "if (db) db.max = 3;", "for (const e of events) { db.on(e, log); }", 'const off = db.on("error", () => 1);', "globalThis.db = db;"]) expect([on, gone(on)]).toEqual([on, "export const n = 1;"]);
    // (a constant's value is no side's; what does more is the page's)
    expect(gone("db.max = n;")).toBe("export const n = 1;");
    expect(() => withoutServerOnly('export const db = connect("k");\ndb.on("x", () => n.b());\nexport const n = go();', [], false, "ts", "lib/db.ts", new Set(["db"]), (n) => n === "n")).toThrow("lib/db.ts:2: this statement uses db, which only the server's code uses (load, or a server function), and n, which the browser's does");
    // (the next one is not a part of it)
    expect(gone("if (dev) { db.max = 3; }\nstart();")).toBe("start();\nexport const n = 1;");
  });
  test("the page uses load, or a name declared with it: the build stops, with the line and the way out (#565, #571)", () => {
    const I = 'import { blog, posts, start } from "../lib/blog";\n\n', L = "export const load = () => posts();\n", D = "export default () => <p>{start(1)}</p>;\n";
    const read = (on: string, dev = false) => withoutServerOnly(I + on, [], true, "tsx", "routes/x.tsx", new Set(), dev ? undefined : (n) => n === "default");
    const WAY = "fk expected what both do in a function of its own, that load and the page call, or in a server function when it is for the server.";
    for (const dev of [false, true]) {
      for (const [on, line] of [
        [`${L}export default () => <button onClick={() => load()}>x</button>;`, 4], [`${L}export default () => (\n  <p>{load()}</p>\n);`, 5], ["export async function load() { return posts(); }\nexport default () => <p>{load()}</p>;", 4],
        [`${L}const one = () => load();\nconst two = () => one();\nexport default () => <p>{two()}</p>;`, 4], [`${L}const up = () => load();\n${D}if (typeof window !== "undefined") up();`, 4],
        // (with something of the server's too)
        [`const db = blog("k");\nexport const load = () => db.all();\n${D.replace("start(1)", "load()")}`, 5],
      ] as const) expect(() => read(on, dev)).toThrow(`routes/x.tsx:${line}: the page uses load, which fk does not send to the browser. ${WAY}`);
      expect(() => read('export const paths = ["a"];\nexport default () => <p>{paths.length}</p>;', dev)).toThrow("routes/x.tsx:4: the page uses paths, which fk does not send to the browser. fk expected the paths in a constant of their own, that both use.");
      for (const [on, name] of [["export const { load, title } = blog(1);\nexport default () => <p>{title}</p>;", "title"], ["export const { load, title: t } = blog(1);\nexport default () => <p>{t}{load()}</p>;", "t"], ["export const [load, title] = blog(1);\nconst up = () => start(title);\nexport default () => <p>{up()}</p>;", "title"]])
        expect(() => read(on!, dev)).toThrow(`routes/x.tsx:3: the page uses ${name}, which is declared with load, and fk does not send what gives load to the browser. fk expected load in a declaration of its own, and ${name} in another.`);
      for (const on of [
        `const load = () => posts();\nexport { load };\n${D.replace("start(1)", "load()")}`, `${L}export default (p: { data?: ReturnType<typeof load> }) => <p>{p.data}</p>;`, `${L}const o = { load: 1 };\nexport default () => <p>{o.load}</p>;`, `${L}export default () => { const load = () => 2; return <p>{load()}</p>; };`, `${L}export default () => <p>{"load()"}</p>;`,
        `${L}if (typeof window === "undefined") load();\n${D}`, `${L}const again = () => load();\n${D}`, `${L}export const again = () => load();\n${D}`, `export const load = (n = 0): any => (n > 1 ? posts() : load(n + 1));\n${D}`, `export const paths = ["a"];\nexport const load = () => paths.length;\n${D}`, `export const { load, title } = blog(1);\n${D}`, `export const { load } = blog(1), { title } = blog(2);\nexport default () => <p>{title}</p>;`,
      ]) expect(() => read(on, dev)).not.toThrow();
    }
    // where only the server runs it, however that is asked (#585, #589)
    const S = 'const isServer = typeof window === "undefined";\nconst env = { server: isServer };\nconst onServer = () => isServer;\n';
    for (const dev of [false, true])
      for (const on of ["const go = () => { if (isServer) load(); else start(2); };\ngo();", "const go = () => { if (isServer) return load(); return start(2); };\ngo();", "const first = () => (isServer ? load() : null);\nstart(first());", "const go = () => { if (!globalThis.window) load(); else start(2); };\ngo();", "const go = () => { if (env.server) load(); else start(2); };\ngo();", "const go = () => { if (onServer()) load(); else start(2); };\ngo();", 'const go = () => { const s = typeof window === "undefined"; if (s) load(); else start(2); };\ngo();', "const View = () => { const n = isServer ? load() : null; return <p onClick={() => { if (isServer) load(); start(3); }}>{n}</p>; };\nstart(View);"])
        expect([on, read(`${S}${L}${on}\n${D}`, dev).includes("start(")]).toEqual([on, true]);
    // a line that uses such a name, and nothing of the server's: it may be the page's
    const B = "export const { load, title } = blog(1);\n";
    for (const on of ["start(title);", "const go = () => start(title);\ngo();", "document.title = title;", 'if (typeof window !== "undefined") start(title);', "const big = title + 1;\nstart(big);", "let last = title;\nstart(last, load);", "const cart = posts();\nstart(title, cart);\nstart(cart);"]) expect(() => read(`${B}${on}\n${D}`)).toThrow("routes/x.tsx:3: the page uses title, which is declared with load, and fk does not send what gives load to the browser. fk expected load in a declaration of its own, and title in another.");
    for (const [on, bodies] of [["load();", []], ["start(load);", []], ["if (isServer) start(title);", []], ['writeFileSync("x", title);', []], ["title.on(1);", ["async () => title.all()"]], ["const go = () => start(title);", []]] as [string, string[]][])
      expect([on, withoutServerOnly(`import { writeFileSync } from "node:fs";\n${I}${S}${B}${on}\n${D}`, bodies, true, "tsx", "routes/x.tsx", new Set(), (n) => n === "default").includes("start(1)")]).toEqual([on, true]);
    // (another module of the browser's takes it)
    expect(() => withoutServerOnly(`${I}export const { load, title } = blog(1);\n${D}`, [], true, "tsx", "routes/x.tsx", new Set(), (n) => n === "default" || n === "title")).toThrow("routes/x.tsx:3: the page uses title, which is declared with load");
  });

  test("a route's load is what it exports as load, in a list too; a function of the page's own called load is not (#564)", () => {
    const D = "export default () => <p>{n}</p>;";
    const read = (code: string, used = (x: string): boolean => x === "default") => withoutServerOnly(code, [], true, "tsx", "routes/index.tsx", new Set(), used).replace(/\n+/g, "\n").trim();
    for (const on of [
      "const load = () => connect(1);\nexport { load };",
      "export { load };\nasync function load() { return connect(1); }",
      "const db = connect(1);\nconst get = () => db.x, paths = () => [db.y];\nexport { get as load, paths };",
      'function get() { return connect(1); }\nget.max = 3;\nexport { get as "load" };',
      "const { load: l } = page(1);\nexport { l as load };",
      "let load: any;\nload = () => connect(1);\nexport { load };",
      'export { load } from "./data";',
      'export { get as load, paths } from "./data";',
      'export * as load from "./data";',
    ])
      expect([on, read(`${on}\n${D}`)]).toEqual([on, D]);
    expect(read(`const load = () => connect(1);\nconst Page = () => 1;\nexport { load, Page as default };`)).toBe("const Page = () => 1;\nexport { Page as default };");
    // (a tag the compiler leaves, as a `<head>`: the `/` of its end is no regex's, which hid the list)
    expect(read(`const db = connect(1);\nconst load = () => db.x;\nconst Page = () => <main>{other}</main>;\nexport { load, Page as default };`)).toBe("const Page = () => <main>{other}</main>;\nexport { Page as default };");
    // a comment in the list is no name's (#572)
    for (const list of ["\n  load, // the server's\n  Page as default,\n", "\n  // the server's\n  load,\n  Page as default\n", " Page as default, // the page's, { and }\n  load ", " /* a, b */ load, /* } */ Page as default /* load */ ", " load /* as x */ as /* y */ load, // z\n Page as default"])
      expect([list, read(`const load = () => connect(1);\nconst Page = () => 1;\nexport {${list}};`).replace(/\s+/g, " ")]).toEqual([list, "const Page = () => 1; export { Page as default };"]);
    // the page's own by that name, called where it loads too; one the page's code names, or takes by another name, is the page's too
    for (const on of [
      "const load = () => more();\nload();",
      "const load = () => more();\nconst get = () => 1;\nload();",
      "const paths = [more()];\nstart(paths);",
    ])
      expect([on, read(`${on}\n${D}`)]).toEqual([on, `${on}\n${D}`]);
    expect(read(`const load = () => more();\nconst get = () => connect(1);\nload();\nexport { get as load };\n${D}`)).toBe(`const load = () => more();\nload();\n${D}`);
    expect(read(`const get = () => more(1);\nexport { get as load };\nexport default () => <b onClick={() => get()} />;`)).toBe("const get = () => more(1);\nexport default () => <b onClick={() => get()} />;");
    expect(read(`const get = () => more(1);\nexport { get as load, get as again };\n${D}`, () => true)).toContain("const get = () => more(1);");
  });

  test("a type guard whose types are on the next line is one function: it goes, with what it names, and stays whole (#568)", () => {
    const read = (code: string) => withoutServerOnly(code, [], true, "tsx", "routes/index.tsx", new Set(), (n) => n === "default").replace(/\n+/g, "\n").trim();
    const D = "export default () => <main>Shop</main>;", guard = "function isPost(\n  value: unknown,\n): value is\n  Published | Archived {\n  return db.has(value);\n}";
    expect(read(`const db = connect("SECRET");\n${guard}\nexport const load = () => isPost(1);\n${D}`)).toBe(`export const load = () => isPost(1);\n${D}`);
    expect(read(`const db = connect(1);\n${guard}\nexport const load = () => 1;\nexport default () => isPost(1);`)).toContain(guard);
  });

  test("a shift with no spaces in a .tsx is no tag, and hides nothing below it (#568)", () => {
    for (const x of ["1<<n", "a[0]<<b.c", "(1<<n)>>>0"])
      expect(withoutServerOnly(`const flag = ${x};\nconst db = connect("SECRET");\nconst load = () => db.x;\nexport { load };\nexport default () => flag;`, [], true, "tsx", "routes/index.tsx", new Set(), (n) => n === "default").replace(/\n+/g, "\n")).toBe(`const flag = ${x};\nexport default () => flag;`);
  });

  test("a component only a tag names is the page's: one the compiler leaves, in a page with a <head> (#568)", () => {
    const D = "export default () => <html><head><title>x</title></head><body><Row /><ui.Box /></body></html>;";
    for (const [on, kept] of [["const Row = () => 1;", "const Row = "], ["const Row = make(1);", "make(1)"], ["const ui = { Box: () => 1 };", "const ui = "], ["function Row() { return 1; }", "function Row()"]] as const)
      expect(withoutServerOnly(`${on}\nexport const load = () => [Row.name, ui.Box.name];\n${D}`, [], true, "tsx", "routes/layout.tsx", new Set(), (x) => x === "default")).toContain(kept);
  });

  test("a module with require, eval or module.exports is read as any other; an eval's text names what it names (#573)", () => {
    const D = "export default () => <p>{n}</p>;";
    const read = (code: string, bodies: string[] = [], route = true) => withoutServerOnly(code, bodies, route, "tsx", "routes/index.tsx", new Set(), (x) => x === "default").replace(/\n+/g, "\n").trim();
    const db = 'const db = connect("SECRET");\n', load = "export const load = () => db.x;";
    for (const v of ['const v = () => require("./x").x;', 'const v = () => eval("1 + 1");', "const v = () => module.exports;", "exports.a = 1;", "const v = { with(x) { return x; } };", 'const v = () => window.eval("db");', 'const v = () => { /* db */ return eval("1"); // db\n };'])
      expect([v, read(`${db}${v}\n${load}\n${D}`)]).toEqual([v, `${v}\n${load}\n${D}`]);
    // (`import x = require("./x")`: read as the JavaScript it is)
    expect(read(`${db}import x = require("./x");\n${load}\nexport const v = () => x.y;`)).not.toContain("SECRET");
    for (const own of ['eval("db.x")', "eval(`db.x + ${1}`)", '{ const s = "db.x"; return eval(s); }']) {
      expect([own, read(`${db}export const load = () => ${own};\n${D}`)]).toEqual([own, `export const load = () => ${own};\n${D}`]);
      // the page's: it stays, as for one it names
      expect(read(`${db}${load}\nexport default () => ${own};`)).toContain('connect("SECRET")');
    }
    expect(read(`const load = () => eval("1");\nexport { load };\n${D}`)).toBe(D);
    // what is CommonJS with a server()'s code out of it: fk does not know what it gives the others
    expect(() => read('const go = $fkServer("1");\nmodule.exports = { go };', ["() => db.x"], false)).toThrow("routes/index.tsx: fk cannot read this file for certain (eval, with or CommonJS), nor tell what only a server() function uses in it, which is not for the browser. fk expected that code in a module of its own, which the server() function imports.");
    expect(read("module.exports = { a: 1 };", [], false)).toBe("module.exports = { a: 1 };");
  });

  test("a statement is read as a page runs it: what it does with no window is not the page's, and its else stays (#566)", () => {
    for (const ex of ["export ", ""]) {
      const read = (on: string) => withoutServerOnly(`${ex}const db = connect("k");\n${on}\nexport const n = 1;\nexport const all = () => db.all();\n`, [], false, "ts", "lib/db.ts", new Set(["db", "all"]), (x) => /^n\d?$/.test(x));
      for (const on of [
        'if (typeof window === "undefined") db.on("x", () => n);\nelse start(n);',
        'if (typeof window === "undefined") {\n  db.on("x", () => 1);\n} else {\n  start();\n}',
        'if (typeof document !== "undefined") start(n);\nelse db.max = n;',
        'typeof window === "undefined" ? db.on("x") : start(n);',
      ]) {
        const out = read(on);
        expect([on, /\bdb\.(?:on|max)|connect\(/.test(out), out.includes("start(")]).toEqual([on, false, true]);
      }
      // the question asked another way: the arm that names the server's goes, the page's stays, with the answer for it
      const L = 'const isServer = typeof window === "undefined", env = { url: "x", server: isServer };\nconst onServer = () => isServer;\n';
      for (const [q, not] of [["isServer", "!isServer"], ["onServer()", "!onServer()"], ["env.server", "!env.server"], ['!("window" in globalThis)', '"window" in globalThis'], ["isServer && config.verbose", "!(isServer && config.verbose)"]])
        for (const [on, stays] of [
          [`if (${q}) db.on("x", () => 1);\nelse start(n);`, "if (false) {}\nelse start(n);"],
          [`if (${not}) {\n  start(n);\n} else {\n  db.on("x", () => 1);\n}`, "if (true) {\n  start(n);\n} else {"],
          [`if (${q}) db.max = n;\nelse if (n) start();\nelse db.max = 2;`, "if (false) {}\nelse if (n) start();\nelse {}"],
          [`${q} ? db.on("x") : start(n);`, "false ? undefined : start(n);"],
          [`const off = ${q} ? db.on("x") : start(n);`, "const off = false ? undefined : start(n);"],
          [`await (${q} ? db.on("x") : start(n));`, "await ( false ? undefined : start(n));"],
          [`${q} && db.on("x");\n(${not}) && start(n);`, '!(typeof window === "undefined")&& start(n);'],
        ]) {
          const out = read(L + on);
          expect([on, out.replace(/ +(?=false \?|undefined|:)/g, " ").includes(stays!), /\bdb\.(?:on|max)|connect\(/.test(out)]).toEqual([on, true, false]);
        }
      // another question says nothing of whose its arms are: it goes with them, and what it names is not sent
      for (const q of ["config.verbose", 'existsSync("x")', "dev", "process.env.REDIS"])
        for (const on of [`if (${q}) db.on("x");\nelse console.log("none");`, `if (${q}) db.on("x");\nelse throw new Error("none");`, `const off = ${q} ? db.on("x") : null;`, `${q} && db.on("x");`]) expect([on, read(on).trim()]).toEqual([on, "export const n = 1;"]);
      // but where the page's is told inside it, or in what the page runs
      expect(read(`${L}if (dev) {\n  if (isServer) db.on("x");\n  else start();\n}`)).toContain("if (dev) {\n  if (false) {}\n  else start();\n}");
      expect(read(`${L}if (isServer) db.on("x");\nelse if (dev) start();\nelse db.on("y");`)).toContain("if (false) {}\nelse if (dev) start();\nelse {}");
      // (an else that only throws: the page has nothing of it to stop for)
      expect(read(`${L}if (isServer) db.on("x");\nelse {\n  throw new Error("the server's");\n}`)).not.toContain("throw");
      // a list or an object is written to: the page would have it empty
      for (const [has, on] of [["[]", "list.push(...db.all());"], ["[]", "for (const x of db.all()) list.push(x);"], ["{ n: 0 }", "list.n = db.all().length;"], ["new Map()", "list.set(1, db.all());"], ["other", "list.push(...db.all());"]])
        expect(() => read(`const other: any = [];\nexport const list: any = ${has};\n${on}`.replace("export const list", "const list") + "\nexport { list as n2 };")).toThrow("this statement uses db");
      expect(read('const size = 20, same = size;\nexport { size as n2, same as n3 };\ndb.on(String(same), size);')).not.toContain("db.on");
      // (what the page does with the server's is not sent, and does not go with nothing said: #569)
      expect(() => read('if (typeof window !== "undefined") window.db = db;')).toThrow("lib/db.ts:2: this statement is for the browser, and uses db, which only the server's code uses");
    }
  });

  test("a statement that names a text, a number or a function load uses too is told by what else it names (#569)", () => {
    const W = 'if (typeof window !== "undefined") ', I = 'import { track, ready } from "./track";\nimport { signal } from "fk";\nimport { existsSync } from "node:fs";\n';
    const has = 'const API = "/api", EVERY = Number("3") * 60, URL2 = `${API}/v1`;\nconst tags = ["a"], conf = { a: 1 }, KEY = "sk_live_4eC39HqLyjWDarjtT1zdp7dc";\nlet n = 0, size = 3;\nconst db = connect("k");\nconst list: string[] = [];\nlist.push("a");\nconst log = (s: string) => void console.log(s, API);\nfunction all() { return db.all(API); }\nclass Post { id = API; }\n';
    const read = (on: string) => withoutServerOnly(`${I}${has}${on}\nexport const load = () => [API, EVERY, URL2, tags, conf, KEY, n++, size, db, list, log, all, Post];\nexport default () => <a onClick={ready}>x</a>;\n`, [], true, "tsx", "routes/x.tsx");
    // the page's: it stays, with what it names
    for (const [on, ...names] of [
      [`${W}setInterval(track, EVERY);`, "EVERY ="], [`${W}track(URL2);`, "URL2 =", "API ="], [`${W}{ track(tags, conf, size); }`, "tags =", "conf =", "size ="], [`${W}track(new Post().id);`, "class Post"], [`${W}log("a");`, "const log =", "API ="], [`${W}switch (API) { case "x": break; default: track(API); }`, "API ="], ['typeof window !== "undefined" && track(API);', "API ="],
      ['const isServer = typeof window === "undefined";\nif (!isServer) track(API);\n', 'if (typeof window !== "undefined") track(API);', "API ="], ['const isServer = typeof window === "undefined";\nif (isServer) track(API, 1);\nelse track(API);', "API =", "else track(API)"], [`const go = () => track(API);\n${W}go();`, "const go =", "API ="], ['const go = () => { if (typeof window === "undefined") return; track(API); };\ngo();', "const go =", "go();", "API ="],
      // on both sides, with nothing in it that may be the server's alone
      ['log("page up");', "const log =", "API ="], ["console.log(API, EVERY);", "API =", "EVERY ="], ["(globalThis as any).api ??= API;", "API ="], ["window.api = API;", "API ="], ["ready(API);", "API ="], ['const bytes = (s: string) => (typeof Buffer === "undefined" ? s.length : Buffer.byteLength(s));\nconsole.log(bytes(API));', "const bytes =", "API ="], ["console.log(API, globalThis.process?.pid);", "API ="], [`${W}fetch(API);`, "API ="], ["const c = signal(EVERY);\nsetTimeout(() => c.value++, EVERY);", "EVERY ="], ['const env = () => (typeof process === "undefined" ? API : process.pid);\nconsole.log(env());', "const env =", "API ="],
      // (what one statement tells is told of its import too)
      [`${W}track(1);\ntrack(API);`, "track(API)", "API ="],
    ]) {
      const out = read(on!);
      expect([on, ...[on!.split("\n").at(-1)!, ...names].filter((x) => !out.includes(x)), /connect\(|sk_live|list\.push/.test(out)]).toEqual([on, false]);
    }
    // the server's: it names what only the server has
    for (const on of ["db.on(API);", "all();", "n++;", "list.push(API);", "existsSync(API);", 'process.on("exit", () => log("bye"));', "Bun.gc(size > 1);", "console.log(Buffer.byteLength(API));", 'setImmediate(() => log("up"));', "(global as any).api = API;", 'globalThis.process.on("exit", () => log("bye"));', "conf.a = size;", "Object.assign(conf, { a: API });", "load.max = size;", 'if (typeof window === "undefined") track(API);']) {
      const out = read(on);
      expect([on, out.includes(on), /API =|connect\(/.test(out)]).toEqual([on, false, false]);
    }
    // neither for certain: the build stops, with the line and what tells nothing
    for (const [on, name, by] of [["track(API);", "API", "track"], ["const go = () => track(API);\ngo();", "API (by go)", "track"], ["const off = track(EVERY);", "EVERY", "track"], ['import("./db").then((m) => m.start(API));', "API", "import()"], ["track(all);\ntrack(API);".split("\n")[1]!, "API", "track"], ["for (const t of tags) console.log(t);", "tags"], ["console.log(conf);", "conf"], ["console.log(KEY);", "KEY"], ["ready(KEY);", "KEY"], ["fetch(API);", "API", "fetch"], ["const send = (s: string) => fetch(URL2, { body: s });\nsend(API);", "API", "fetch"], ["(globalThis as any).fetch(API);", "API", "fetch"], ["const ws = new WebSocket(API);", "API", "WebSocket"], [`${W}track(API);\ncreateTable(tags);`, "tags"]])
      expect(() => read(on!)).toThrow(new RegExp(`^routes/x\\.tsx:\\d+: this statement uses ${name!.replace(/[()]/g, "\\$&")}, which only the server's code uses \\(load, or a server function\\)${by === undefined ? "" : `, and ${by.replace(/[()]/g, "\\$&")}, which ${/^(?:import\(\)|fetch|WebSocket)$/.test(by) ? "either side may call" : "nothing else of the page's does"}`}: fk cannot tell which of the two it is for`));
    // for the browser, with what only the server has
    for (const [on, name] of [[`${W}track(db.url);`, "db"], [`${W}track(all());`, "db (by all)"], [`${W}track(n);`, "n"], [`${W}track(list);`, "list"]]) expect(() => read(on!)).toThrow(`this statement is for the browser, and uses ${name}, which only the server's code uses`);
    expect(() => read(`${W}track(existsSync(API));`)).toThrow("this statement is for the browser, and uses existsSync, which only a server has");
  });

  test("what a statement of the page's has for the server goes from it, with an import only that names; inside the page's own part too (#569, #585)", () => {
    const Q = 'const isServer = typeof window === "undefined";\n';
    const read = (on: string, loader: "ts" | "tsx" = "tsx") => withoutServerOnly(`import { track, ready } from "./track";\nimport { db } from "./db";\nconst API = "/api";\n${Q}${on}\nexport const load = () => db.all(API);\nexport default () => track(1);\n`, [], true, loader, "routes/x.tsx");
    for (const on of ['if (isServer) db.on("x");\nelse track(API);', 'if (!isServer) track(API);\nelse { db.on("x"); }', 'isServer ? db.on("x") : track(API);', 'const off = isServer ? db.on("x") : track(API);', 'if (isServer) db.on("x");\nelse if (API) track(API);', 'if (isServer) import("./db").then((m) => m.db.on("x"));\nelse track(API);', 'if (isServer) fetch("http://10.0.0.5/up");\nelse track(API);', 'if (isServer) db.on(API);\nelse track(API);']) {
      const r = read(on);
      expect([on, /db\.on|import\(|10\.0/.test(r), r.includes("track(API)"), r.includes('const API = "/api"')]).toEqual([on, false, true, true]);
    }
    // inside the page's own part, or in a function it calls: what is left of it in the page's code
    const parts = (not: string, is: string) => [`if (${not}) track(${is} ? db.url : API);`, `if (${not}) { track(API); if (${is}) db.on("x"); }`, `const go = () => (${is} ? db.on("x") : ready(API));\nif (${not}) go();`, `if (${not}) { track(API); if (${is}) import("./db"); }`, `if (${not}) { track(API); if (${is}) fetch("http://10.0.0.5/up"); }`];
    for (const on of [...parts("!isServer", "isServer"), ...parts('typeof window !== "undefined"', 'typeof window === "undefined"'), "if (!isServer) track([API, isServer]);", 'if (!isServer) { track(API); if (!isServer) import("./track"); }', "const go = () => track([API, isServer ? 1 : 2]);\nif (!isServer) go();"]) {
      const page = forPage(read(on), "tsx").split("export const load")[0]!;
      expect([on, /db|10\.0/.test(page.replace(/^import.*$/gm, "")), /(?:track|ready)\([^)]*API/.test(page)]).toEqual([on, false, true]);
    }
    // (asked in a way that is not read there: `typeof window` is)
    ["db", "db", "db", "import()", "fetch"].forEach((by, i) => {
      const on = parts("!isServer", "!globalThis.window")[i]!;
      expect(() => read(on)).toThrow(`routes/x.tsx:${i === 2 ? 6 : 5}: this statement uses API${i === 2 ? " (by go)" : ""}, which only the server's code uses (load, or a server function), and names ${by} where a page never runs it: fk cannot take that part out of it, and does not send it to the browser. fk expected typeof window === "undefined" written there`);
    });
  });

  test("a statement may name more than one import of the page's (#569)", () => {
    const read = (on: string) => withoutServerOnly(`import { track, label, short } from "./track";\nconst API = "/api";\n${on}\nexport const load = () => API;\nexport default () => track(label(short("x")));\n`, [], true, "tsx", "routes/x.tsx");
    for (const on of ["track(API);", "track(label(API));", "track(label(short(API)));", "const go = () => label(short(API));\ntrack(go());"]) expect(read(on)).toContain(on);
  });

  test("a constant made from the server's, that nothing or the server's code names, goes with it; what a function called there gives is no function (#569)", () => {
    const read = (on: string) => withoutServerOnly(`import { track, join } from "./track";\nconst TABLES = ["posts"], conf = { size: 3 };\nconst db = connect("k");\n${on}\nexport const load = () => db.all(TABLES, conf);\nexport default () => 1;\n`, [], true, "tsx", "routes/x.tsx");
    for (const on of ["const sql = `create ${TABLES.join()}`;\ndb.run(sql);", "const sql = join(TABLES);\ndb.run(sql);", "const size = conf.size;", "const first = TABLES[0];"]) expect([on, /sql|TABLES =|conf =|connect\(/.test(read(on))]).toEqual([on, false]);
    // (one that calls what may be either's)
    expect(() => read("const timer = setInterval(() => show(conf), 1000);")).toThrow("uses conf, which only the server's code uses (load, or a server function): fk cannot tell");
    expect(() => read("const sql = join(TABLES);")).toThrow("uses TABLES, which only the server's code uses (load, or a server function), and join, which nothing else of the page's does");
    const key = (value: string) => () => withoutServerOnly(`import { track } from "./track";\nconst key = ${value};\nif (typeof window !== "undefined") track(key);\nexport const load = () => key;\n`, [], true, "ts", "routes/x.ts");
    for (const value of ['function () { return connect("k").all(); }()', 'function () { return connect("k").all(); }.call(null)', 'function () { return connect("k"); }() || {}', "async function () { return 1; }?.()"]) expect(key(value)).toThrow("this statement is for the browser, and uses key");
    for (const value of ["function () { return 1; }", "async function up(a: string): Promise<string> { return a; } as any", "class { a = 1; }", "class extends Object {}", "<T,>(a: T): T => a", "async (a: { b: string }) => ({ b: a.b })"]) expect([value, key(value)().includes(value)]).toEqual([value, true]);
  });

  test("what is made from the server's, or names it, is the server's when only statements use it: they go, or the build stops, as with what it is made from (#582)", () => {
    const read = (on: string, end = "export const load = () => db.all();\nexport default () => 1;") => withoutServerOnly(`import { track } from "./track";\nconst db = connect("k");\n${on}\n${end}\n`, [], true, "tsx", "routes/x.tsx", new Set(), (n) => n === "default");
    const Q = 'const isServer = typeof window === "undefined";\n';
    for (const on of [
      'const posts = db.table("p");\nposts.on("x");',
      'const posts = db.table("p");\nconst one = posts.one();\nconst two = one.two;\nconsole.log(two);',
      "const { url } = db;\nconsole.log(url.length);",
      "const [url, { b }] = db.all();\nconsole.log(b);",
      'let posts = db.table("p");\nposts.on("x");\nposts = null;',
      'const open = () => db.table("p");\nconst posts = open();\nposts.on("x");',
      'const posts = db.table("p");\nconst timer = setInterval(() => posts.refresh(), 1000);\ntimer.unref();',
      "class Repo { all() { return db.all(); } }\nconst repo = new Repo();\nrepo.all();",
      // (the page's import in a function tells no more than in a statement on db)
      "const up = () => { db.ping(); track(1); };\nup();",
    ]) {
      expect([on, read(on).split("\n").slice(1, -3).join("").trim()]).toEqual([on, ""]);
      expect(read(`${on}\ntrack("page");`)).toContain('\ntrack("page");');
    }
    // what each side does with it
    for (const on of [`const posts = db.table("p");\nif (typeof window === "undefined") posts.on("x");\nelse track("page");`, `${Q}const posts = db.table("p");\nif (isServer) posts.on("x");\nelse track("page");`, `${Q}const off = isServer ? db.table("p") : track("page");\nconsole.log(off);`]) expect([on, /db\.|posts|connect\(/.test(read(on).split("export const load")[0]!), read(on).includes('track("page")')]).toEqual([on, false, true]);
    // the page's component uses it: it is the page's, with what it is made from
    expect(read('const posts = db.table("p");\nposts.on("x");', "export const load = () => db.all();\nexport default () => posts.length;")).toMatch(/connect\("k"\)[^]*db\.table\("p"\)[^]*posts\.on\("x"\)/);
    for (const [on, says] of [
      ['const posts = db.table("p");\nif (typeof window !== "undefined") track(posts);', "routes/x.tsx:4: this statement is for the browser, and uses db (by posts), which only the server's code uses"],
      ["const since = Date.now();\nconst up = () => db.all(since);\nsetTimeout(up, since % 100);", "routes/x.tsx:5: this statement uses db (by up), which only the server's code uses (load, or a server function), and since, which the browser's does: fk cannot tell which of the two it is for, and does not send db to the browser"],
      ["const page = start();\nconst posts = db.table(page);\nposts.on(1);", "routes/x.tsx:4: this statement uses db, which only the server's code uses (load, or a server function), and page, which the browser's does"],
    ] as const)
      expect(() => read(on)).toThrow(says);
  });

  test("what a statement of the page's names of load's tells nothing of another one that names it (#569)", () => {
    const I = 'import { track } from "./track";\nimport { createTable } from "./db";\nconst API = "/api";\nconst db = connect("k");\n', E = "\nexport const load = () => db.all(API);\nexport default () => 1;\n", W = 'if (typeof window !== "undefined") track(API);';
    const read = (on: string) => withoutServerOnly(I + on + E, [], true, "tsx", "routes/x.tsx");
    for (const on of [`${W}\ncreateTable(API);`, `createTable(API);\n${W}`, `${W}\nconst setup = () => createTable(API);\nsetup();`]) expect(() => read(on)).toThrow(`uses API${on.includes("setup") ? " (by setup)" : ""}, which only the server's code uses (load, or a server function), and createTable, which nothing else of the page's does`);
    for (const on of [`${W}\ndb.on(API);`, `process.on("exit", () => log(API));\n${W}`, `${W}\nif (typeof window === "undefined") createTable(API);`, `${W}\nconst isServer = typeof window === "undefined";\nif (isServer) createTable(API);`]) {
      const out = read(on);
      expect([on, out.includes(W), out.includes('API = "/api"'), /db\.on|process|connect\(/.test(out), /isServer\) createTable/.test(out)]).toEqual([on, true, true, false, false]);
    }
    // an import a server's arm names is not the page's by it; one the page's arm names is
    const Q = 'const isServer = typeof window === "undefined";\n';
    for (const on of ['if (typeof window === "undefined") track(1);\ntrack(API);', `${Q}if (isServer) track(1);\ntrack(API);`]) expect(() => read(on)).toThrow("and track, which nothing else of the page's does");
    for (const on of [`${Q}if (isServer) log(API);\nelse track(API, 1);\ntrack(API);`, `${Q}track(API);\nif (isServer) log(API);\nelse track(API, 1);`]) expect([on, read(on).includes("\ntrack(API);"), read(on).includes("else track(API, 1);")]).toEqual([on, true, true]);
    // a constant with an arm for each side: what its server's arm names is not sent for the page's
    for (const on of [`${Q}const off = isServer ? db.on(API) : track(1);`, `${Q}const off = isServer ? db.on(API) : track(API);`]) expect([on, read(on).includes(": track("), /db\.on|connect\(/.test(read(on))]).toEqual([on, true, false]);
  });

  test("what a server's arm names is the page's too where the page's own code names it (#566)", () => {
    const T = 'typeof window === "undefined"', I = `const isServer = ${T};\n`, LOG = "const log = (s: string) => console.log(s);\n";
    for (const ex of [false, true]) {
      const read = (on: string) => withoutServerOnly(`${ex ? "export " : ""}const db = connect("k");\n${on}\n${ex ? "" : "export const load = () => db.all();\n"}`, [], !ex, "ts", "routes/index.tsx", new Set(ex ? ["db", "ready"] : ["load", "ready"]), (x) => !["db", "load", "ready"].includes(x));
      for (const [on, ...stays] of [
        [`${LOG}if (${T}) log("up");\nlog("page");`, "const log =", 'log("page")'],
        [`${I}${LOG}if (isServer) log("up");\nif (!isServer) log("page");`, "const log =", 'if (typeof window !== "undefined") log("page")'],
        [`${I}${LOG}if (isServer) log("up");\nelse log("page");`, "const log =", 'else log("page")'],
        [`${LOG}const boot = () => log("page");\nif (typeof window !== "undefined" && typeof document.createElement !== "function") console.log("old");\nelse boot();`, "const log =", "const boot =", "else boot()"],
        [`const NAME = "posts";\nif (${T}) console.log(NAME);\nstart(NAME);`, 'const NAME = "posts"', "start(NAME)"],
        [`const bus = make();\nfunction boot() { bus.on("b"); }\nif (${T}) bus.on("a");\nboot();`, "const bus =", "boot();"],
        [`const bus = make();\nif (${T}) bus.on("a");\nconst off = bus.on("c");`, "const bus =", 'bus.on("c")'],
        [`export const bus = make();\nif (${T}) bus.on("a");`, "export const bus ="],
        [`const dev = flag();\nif (${T} && dev) db.on("x");\nif (dev) start();`, "const dev =", "if (dev) start()"],
      ]) {
        const out = read(on!);
        expect([on, ...stays.filter((x) => !out.includes(x)), out.includes("connect(")]).toEqual([on, false]);
      }
      // (named there only: the server's, with what it is made from)
      const out = read(`const url = open("SECRET");\nconst client = connect(url);\nlet it: any;\nif (${T}) it = client.all();\nexport const ready = () => it;`);
      expect(out.trim().replace(/export \{\s*\};?/, "")).toBe("");
      // an arm that only a question of the side takes out: the others are the page's, whatever they are asked by
      for (const [on, stays] of [
        [`${LOG}if (dev) start();\nelse if (${T}) log("up");`, "if (dev) start();"],
        [`${I}if (dev) start();\nelse if (isServer) db.on("x");`, "if (dev) start();"],
        [`${I}if (!dev) { if (isServer) db.on("x"); } else start();`, "else start();"],
        [`${I}dev ? start() : isServer ? db.on("x") : null;`, "dev ? start() :"],
        [`if (typeof document !== "undefined" && typeof document.createElement === "function") start();\nelse db.on("x");`, "if (true) start();"],
        [`const root = typeof window === "undefined" ? null : document.documentElement;\nif (typeof root === "object" && root !== null) start();\nelse db.on("x");`, "if (true) start();"],
      ]) {
        const out = read(on!);
        expect([on, out.includes(stays!), /db\.on|connect\(/.test(out)]).toEqual([on, true, false]);
      }
      expect(read(`${I}if (dev) { if (isServer) db.on("x"); }`)).not.toContain("dev");
      expect(read('if (dev) start();\nelse db.on("x");')).not.toContain("start");
    }
  });
});

test("fk build: no key, password or host given to a call only the server uses is in the browser's bundle (#488)", () => {
  const top = mkdtempSync(join(import.meta.dir, ".fk-so-"));
  try {
    const inits = [
      `connect("SECRET_1")`,
      `Buffer.from("SECRET_2", "base64")`,
      `Object.freeze({ a: "SECRET_3" })`,
      `"SECRET_4".trim()`,
      `(() => "SECRET_5")()`,
      `new (class { constructor(public a = connect("SECRET_6")) {} })()`,
      "`${connect('SECRET_7')}`",
      `connect(pem)`,
      `connect(account.private_key)`,
    ];
    const files: Record<string, string> = {
      "data/key.pem": "SECRET_PEM",
      "data/account.json": '{ "private_key": "SECRET_JSON" }',
      "lib/connect.ts": "export const connect = (a: unknown) => ({ a, all: () => [a], on: (_: string, f: () => void) => f });\n",
      "routes/index.tsx":
        'import { connect } from "../lib/connect";\nimport pem from "../data/key.pem" with { type: "text" };\nimport account from "../data/account.json";\nimport { save } from "../lib/mail";\n' +
        inits.map((s, i) => `const s${i} = ${s};\n`).join("") +
        `s0.on("error", () => {});\nexport const load = () => ({ n: [${inits.map((_, i) => "s" + i)}].length });\nexport default ({ data }: { data: { n: number } }) => <button onClick={() => save()}>{data.n} PAGE</button>;\n`,
      // the browser takes `save` alone: what `all` names is not its
      "lib/mail.ts":
        'import { server } from "fk/routes";\nimport { connect } from "./connect";\nimport account from "../data/account.json";\nconst client = connect(account.private_key);\nexport const other = connect("SECRET_8");\nexport const all = () => client.all();\nexport const save = server(async () => client.all().length + other.all().length);\n',
    };
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
    const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
    expect(b.stderr.toString()).toBe("");
    expect(b.exitCode).toBe(0);
    const dir = join(top, "dist/client");
    expect(existsSync(dir)).toBe(true);
    const client = readdirSync(dir).filter((f) => /\.(js|map)$/.test(f)).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(client).toContain("PAGE");
    expect(client.match(/SECRET_\w+/g)).toBeNull();
    // the server has them
    const server = readFileSync(join(top, "dist/server.js"), "utf8");
    for (const s of ["SECRET_1", "SECRET_8", "SECRET_JSON"]) expect(server).toContain(s);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
}, 30_000);

describe("an export only the server uses (#519)", () => {
  /** The app built: the marks in the browser's files, and the server. */
  const built = (files: Record<string, string>, args: string[] = []) => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-so-"));
    try {
      // (a package.json with a name: Bun reads fk's in place of one without, and that says its modules have no effects)
      files = { "package.json": '{ "name": "app", "type": "module" }', "lib/connect.ts": "export const connect = (k: string) => ({ k, posts: () => [k.length], on: (_: string, f: () => void) => f });\n", ...files };
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const b = Bun.spawnSync([process.execPath, CLI, "build", ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
      const dir = join(top, "dist/client");
      const client = b.exitCode === 0 ? readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n") : "";
      return { code: b.exitCode, err: b.stderr.toString(), left: existsSync(join(top, "dist")), marks: [...new Set(client.match(/(?:SECRET|KEEP)_\w+/g))].sort(), server: b.exitCode === 0 ? readFileSync(join(top, "dist/server.js"), "utf8") : "" };
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  };
  const C = 'import { connect } from "../lib/connect";\n';
  const L = 'import { connect } from "./connect";\n';
  const S = 'import { server } from "fk/routes";\n';

  test("from a route file, behind an exported helper, in a module with no server(), awaited, through a barrel, a namespace, an import(), a middleware: not in the browser's files", () => {
    const b = built({
      "routes/a.tsx": C + 'export const c = connect("SECRET_A");\nexport const load = () => c.posts().length;\nexport default () => <p>KEEP_A</p>;\n',
      "routes/b.tsx": C + 'const c = connect("SECRET_B");\nexport const latest = () => c.posts();\nexport const load = () => latest().length;\nexport default () => <p>KEEP_B</p>;\n',
      "routes/c.tsx": S + C + 'const c = connect("SECRET_C");\nexport const latest = () => c.posts();\nexport const go = server(async () => latest().length);\nexport default () => <button onClick={() => go()}>KEEP_C</button>;\n',
      "lib/d.ts": L + 'const mailer = connect("SECRET_D");\nmailer.on("error", () => console.log("SECRET_D2"));\nexport const inbox = () => mailer.posts();\nexport const plural = (n: number) => (n === 1 ? "KEEP_D" : "KEEP_D2");\n',
      "routes/d.tsx": 'import { inbox, plural } from "../lib/d";\nexport const load = () => inbox().length;\nexport default (p: { data: number }) => <p>{plural(p.data)}</p>;\n',
      "lib/e.ts": S + L + 'const c = connect("SECRET_E");\nexport const getPosts = () => c.posts();\nexport const like = server(async () => 1);\nexport const lone = await connect("SECRET_E2");\nexport const all = server(async () => lone.posts().length);\n',
      "routes/e.tsx": 'import { all, getPosts, like } from "../lib/e";\nexport const load = () => getPosts().length;\nexport default () => <button onClick={() => (like(), all())}>KEEP_E</button>;\n',
      // two modules deep, a default export, through a barrel, its list's other names there
      "lib/db.ts": L + 'const pool = connect("SECRET_F");\nexport default pool;\nexport const NAME = "KEEP_F";\n',
      "lib/repo.ts": 'import db, { NAME } from "./db";\nconst cache = Object.assign({}, db, { x: "SECRET_F2" });\nconst rows = () => cache.posts();\nconst title = NAME + "KEEP_F2";\nexport { rows, title as heading };\n',
      "lib/index.ts": 'export { rows, heading } from "./repo";\nexport * from "./fmt";\nexport * as adm from "./adm";\n',
      "lib/fmt.ts": 'export const fmt = () => "KEEP_F3";\nexport const mask = () => "SECRET_F3";\n',
      "lib/adm.ts": L + 'const c = connect("SECRET_F4");\nexport const list = () => c.posts();\n',
      "routes/f.tsx": 'import { adm, fmt, heading, mask, rows } from "../lib";\nexport const load = () => rows().length + adm.list().length + mask().length;\nexport default () => <p>{heading}{fmt()}</p>;\n',
      "lib/ns.ts": L + 'const c = connect("SECRET_G");\nexport const list = () => c.posts();\nexport const view = () => "KEEP_G";\n',
      "lib/dyn.ts": L + 'const c = connect("SECRET_G2");\nexport const q = () => c.posts();\nexport const label = () => "KEEP_G2";\n',
      "routes/g.tsx": 'import * as ns from "../lib/ns";\nimport { label } from "../lib/dyn";\nexport const load = async () => ns.list().length + (await import("../lib/dyn")).q().length;\nexport default () => <p>{ns.view()}{label()}</p>;\n',
      "lib/auth.ts": L + 'const c = connect("SECRET_H");\nexport const who = () => c.posts();\nexport const role = () => "KEEP_H";\nexport const unused = () => c.posts();\n',
      "routes/middleware.ts": 'import { who } from "../lib/auth";\nexport default () => ({ n: who().length });\n',
      "routes/h.tsx": 'import { role } from "../lib/auth";\nexport default () => <p>{role()}</p>;\n',
    });
    expect(b.err).toBe("");
    expect(b.marks.filter((m) => m.startsWith("SECRET"))).toEqual([]);
    expect(b.marks).toEqual(["KEEP_A", "KEEP_B", "KEEP_C", "KEEP_D", "KEEP_D2", "KEEP_E", "KEEP_F", "KEEP_F2", "KEEP_F3", "KEEP_G", "KEEP_G2", "KEEP_H"]);
    for (const m of ["A", "B", "C", "D", "D2", "E", "E2", "F", "F2", "F4", "G", "G2", "H"]) expect(b.server).toContain("SECRET_" + m);
  }, 30_000);

  test("what the browser uses stays: code that runs as a module loads, though nothing names what it declares; an import(); a route's export another page shows; a server function's own", () => {
    const b = built({
      "lib/analytics.ts": 'const start = (id: string) => ((globalThis as { on?: string }).on = id, () => {});\nexport const stop = start("KEEP_1");\nstart("KEEP_2");\n',
      "lib/lazy.ts": 'export const one = () => "KEEP_3";\nexport const two = () => "KEEP_4";\n',
      "lib/both.ts": L + 'const c = connect("KEEP_5");\nexport const size = () => c.posts().length;\n',
      "lib/dead.ts": 'import { size } from "./both";\nimport { Card } from "../routes/index";\nexport const dead = () => [size(), Card];\nexport const alive = () => "KEEP_6";\n',
      "routes/index.tsx":
        'import "../lib/analytics";\nimport { size } from "../lib/both";\nimport { alive } from "../lib/dead";\nexport const Card = () => <b>KEEP_7</b>;\nexport const load = () => size();\nexport default () => <main onClick={async () => { const m = await import("../lib/lazy"); alert(m.one() + m.two()); }}>{size()}{alive()}</main>;\n',
      "routes/other.tsx": 'import { Card } from "./index";\nexport default () => <Card />;\n',
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_6", "KEEP_7"]]);
  }, 30_000);

  test("one of a declaration's names, beside a type with a comma: the others are there, and the server's is not sent (#558)", () => {
    const shows = (from: string, names: string) => `import { ${names} } from "../lib/${from}";\nexport default () => <main>{String([${names}])}</main>;\n`;
    const b = built({
      "lib/a.ts": 'export const a = 1, b: Map<string, string> = new Map([["x", "KEEP_1"]]);\n',
      "lib/b.ts": 'export let a = 1, b: Map<string, string> = new Map([["x", "KEEP_2"]]);\n',
      "lib/c.ts": 'export const a: Record<string, number> = { x: 1 }, b: Record<string, string>= { y: "KEEP_3" };\n',
      "lib/d.ts": 'class Foo<A, B, C> { a?: A; b?: B; c?: C }\nexport const a = new Foo<string, number, boolean>(), b = "KEEP_4";\n',
      "lib/e.ts": 'export const a = <A, B, C = A>(x: A) => x, b = "KEEP_5";\n',
      "lib/f.ts": 'export const a = 1, { b }: Record<string, string> = { b: "KEEP_6" };\n',
      ...Object.fromEntries([..."abcdef"].map((n) => [`routes/${n}.tsx`, shows(n, "b")])),
      "lib/keys.ts": 'export const title = "KEEP_7", keys: Record<string, string> = { stripe: "SECRET_1" };\n',
      "routes/keys.tsx": 'import { keys, title } from "../lib/keys";\nexport const load = () => keys.stripe!.length;\nexport default () => <main>{title}</main>;\n',
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_6", "KEEP_7"]]);
    // a call only load uses, and a regex: blank, as a comment is, where a declarator's end is looked for
    const page = (declared: string, used: string) => `${C}const ${declared};\nexport const load = () => ${used};\nexport default () => <main>{String(title)}</main>;\n`;
    const c = built({
      "routes/a.tsx": page('title = "KEEP_1", db: Record<string, any> = connect("SECRET_1")', "db.posts().length"),
      "routes/b.tsx": page('db: Map<string, () => void> | any = connect("SECRET_2"), title = "KEEP_2"', "db.posts().length"),
      "routes/c.tsx": page('title: Map<string, string> = new Map([["x", "KEEP_3"]]), re = /SECRET_3,y/', 're.test("a")'),
      "routes/d.tsx": page('re = /SECRET_4[/]/, title: Map<string, string> = new Map([["x", "KEEP_4"]])', 're.test("a")'),
      "routes/e.tsx": page('title = "KEEP_5", re = /SECRET_5/gi', 're.test("a")'),
      "routes/f.tsx": page('title = "KEEP_6", n = 1 /* /x/ */, m = 2 // it\'s /y/\n', "n + m"),
      "routes/g.tsx": S + 'const title: Record<string, string> = { a: "KEEP_7" }, re = () => /SECRET_7/;\nexport const go = server(async () => re().test("a"));\nexport default () => <main onClick={() => go()}>{title.a}</main>;\n',
    });
    expect([c.err, c.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_6", "KEEP_7"]]);
  }, 30_000);

  test("one of a declaration's names, beside a pattern: what only the server uses is not sent, by either (#560)", () => {
    const site = 'const site: any = { title: "KEEP_S", other: "KEEP_O" };\n';
    const page = (declared: string, used: string, shown = "title") => `${C}${site}${declared}\nexport const load = () => String(${used}).length;\nexport default () => <main>{String(${shown})}</main>;\n`;
    const b = built({
      "routes/a.tsx": page('const { title } = site, db = connect("SECRET_1");', "db.posts()"),
      "routes/b.tsx": page('const db = connect("SECRET_2"), { title } = site;', "db.posts()"),
      "routes/c.tsx": page('const title = "KEEP_1", { posts, k: key } = connect("SECRET_3") as any;', "posts() + key"),
      "routes/d.tsx": page('const [db] = [connect("SECRET_4")], title = "KEEP_2";', "db.posts()"),
      "routes/e.tsx": page('const{title,...rest}=site,{posts,...more}=connect("SECRET_5") as any;', "[posts(), more]", "[title, rest]"),
      "routes/f.tsx": page('let { title }: Record<string, string> = site, { posts }: Map<string, any> | any = connect("SECRET_6")', "posts()"),
      "routes/g.tsx": page('const title = "KEEP_3", { key = "SECRET_7" } = site;', "key"),
      "routes/h.tsx": page('const { title } = site, { posts } = connect("SECRET_8") as any;\nexport { title, posts };', "posts()"),
      "routes/i.tsx": `${S}${C}${site}const { title } = site, db = connect("SECRET_9");\nexport const go = server(async () => db.posts().length);\nexport default () => <main onClick={() => go()}>{title}</main>;\n`,
      // one the page's code uses too stays
      "routes/j.tsx": page('const title = "KEEP_4", { k } = connect("KEEP_5") as any;', "k", "[title, k]"),
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_O", "KEEP_S"]]);
    // load itself in one: it goes with what it is given, the page's stay
    const own = (declared: string, k: number) => ({ [`routes/${k}.tsx`]: `import { blog } from "../lib/blog";\n${declared}\nexport default () => <main>{String(size)}</main>;\n` });
    const c = built({
      "lib/blog.ts": "export const blog = (url: string): any => ({ load: () => [url.length], paths: () => [] });\n",
      ...own('export const { load } = blog("SECRET_1"), size = "KEEP_1";', 1),
      ...own('export const size = "KEEP_2", { load } = blog("SECRET_2");', 2),
      ...own('export let [load] = [blog("SECRET_3").load], size = "KEEP_3";', 3),
      ...own('export const { load } = blog("SECRET_4"), { size } = { size: "KEEP_4" };', 4),
      ...own('const q = { load: () => ["SECRET_5"] };\nexport const { load } = q, size = "KEEP_5";', 5),
      ...own('const { size } = { size: "KEEP_6" }, { load: read } = blog("SECRET_6");\nexport const { load } = { load: () => read() };', 6),
      ...own('export const size = "KEEP_7", { load: read } = blog("SECRET_7");\nexport const load = () => read();', 7),
      // (a member by the name of an import that goes)
      "lib/db.ts": "export const db = (k: string) => k.length;\n",
      ...own('import { db } from "../lib/db";\nconst size = { db: "KEEP_8" }.db;\nexport const { load } = blog("SECRET_8");\nexport const paths = () => [db("SECRET_9")];', 8),
    });
    expect([c.err, c.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_6", "KEEP_7", "KEEP_8"]]);
    // a module only that load names is not the browser's: what it reads there does not stop the build
    const from = (lib: string, declared: string) => `import { make } from "../lib/${lib}";\nexport const ${declared};\nexport default () => <main>{String(size)}</main>;\n`;
    const make = "export const make = (t: string): any => ({ load: () => [t, String(it).length] });\n";
    const d = built({
      "lib/env.ts": `const it = process.env.DATABASE_URL ?? "";\n${make}`,
      "lib/sqlite.ts": `import { Database } from "bun:sqlite";\nconst it = new Database(":memory:");\n${make}`,
      "lib/fs.ts": `import { existsSync } from "node:fs";\nconst it = existsSync("SECRET_1");\n${make}`,
      ...Object.fromEntries(["env", "sqlite", "fs"].flatMap((lib, k) => [
        [`routes/${lib}-a.tsx`, from(lib, `{ load } = make("SECRET_2"), size = "KEEP_${k}"`)],
        [`routes/${lib}-b.tsx`, from(lib, `{ load } = make("SECRET_3");\nconst size = "KEEP_${k}"`)],
      ])),
    });
    expect([d.err, d.marks]).toEqual(["", ["KEEP_0", "KEEP_1", "KEEP_2"]]);
  }, 30_000);

  test("what a module names where there is no window only is the server's: a connection opened there is not sent (#566)", () => {
    const U = "postgres://app:SECRET_@db.internal/app";
    const lib = (ex: string, rest: string) => `${C}${ex}const client = connect("${U}");\n${rest}\nexport const title = "KEEP_T";\n`;
    const page = (name: string) => `import { posts, title } from "../lib/${name}";\nexport const load = () => posts();\nexport default () => <main>{title}</main>;\n`;
    const app: Record<string, string> = {};
    for (const [n, rest] of [
      'let ready: any;\nif (typeof window === "undefined") ready = client.posts();\nexport const posts = async () => (await ready).length;',
      'let conn: any;\nif (typeof window === "undefined") {\n  conn = client;\n}\nexport const posts = () => conn.posts();',
      'if (typeof window === "undefined") client.on("x", () => {});\nexport const posts = () => 1;',
      'const isServer = typeof window === "undefined";\nlet pool: any;\nif (isServer) pool = connect("SECRET_POOL");\nelse (globalThis as any).shown = "KEEP_ELSE";\nexport const posts = () => pool.posts();',
    ].entries())
      for (const ex of ["", "export "]) {
        const name = `m${n}${ex === "" ? "" : "e"}`;
        app[`lib/${name}.ts`] = n === 3 ? lib(ex, rest).replace(`${ex}const client = connect("${U}");\n`, "") : lib(ex, rest);
        app[`routes/${name}.tsx`] = page(name);
      }
    // the question from another module, which load asks too: it is still there for the page
    app["lib/env.ts"] = 'export const isServer = typeof window === "undefined";\nexport const start = () => ((globalThis as any).started = "KEEP_START");\nexport const say = (s: string) => console.log(s);\nexport const canUse = !!(typeof window !== "undefined" && window.document && window.document.createElement);\n';
    app["lib/both.ts"] = `import { isServer, start } from "./env";\nexport { isServer, start };\n${C}const db = connect("SECRET_BOTH");\nif (isServer) db.on("SECRET_ON", () => {});\nelse start();\nexport const posts = () => db.posts();\nexport const title = "KEEP_T";\n`;
    app["routes/both.tsx"] = 'import { isServer, posts, start, title } from "../lib/both";\nexport const load = () => [posts(), isServer, start].length;\nexport default () => <main>{title}</main>;\n';
    // what another question names is not the page's (its password, a module of node's), nor what a server's arm does
    app["lib/config.ts"] = `export const config = { url: "${U}", verbose: true, from: process.env.DATABASE_URL };\n`;
    for (const [n, rest] of [
      'if (config.verbose) db.on("SECRET_Q", () => {});\nelse console.log("SECRET_ELSE");',
      'const sub = config.verbose ? db.on("SECRET_Q", () => {}) : null;',
      'if (existsSync("SECRET_FILE")) db.on("SECRET_Q", () => {});\nelse console.log("SECRET_ELSE");',
      'if (isServer && config.verbose) db.on("SECRET_Q", () => {});\nelse start();',
      'if (existsSync("SECRET_FILE") && isServer) db.on("SECRET_Q", () => {});\nelse start();',
      'let ready: any;\nif (isServer) ready = db.posts();\nexport const first = async () => (await ready)[0];',
      'if (isServer) say("up");\nsay("KEEP_PAGE");',
      'if (canUse) say("KEEP_DOM");\nelse db.on("SECRET_Q", () => {});',
    ].entries())
      for (const ex of ["", "export "]) {
        const name = `q${n}${ex === "" ? "" : "e"}`;
        const imports = [["config", "./config"], ["existsSync", "node:fs"], ["isServer", "./env"], ["start", "./env"], ["say", "./env"], ["canUse", "./env"]].flatMap(([x, from]) => (x === "config" || rest.includes(x!) ? [`import { ${x} } from "${from}";\n`] : [])).join("");
        app[`lib/${name}.ts`] = `${imports}${C}${ex}const db = connect(config.url);\n${rest}\n${ex === "" ? "export const posts = () => db.posts();\n" : ""}export const title = "KEEP_T";\n`;
        app[`routes/${name}.tsx`] = ex === "" ? page(name) : `import { db, title } from "../lib/${name}";\nexport const load = () => db.posts();\nexport default () => <main>{title}</main>;\n`;
      }
    const b = built(app);
    expect([b.err, b.marks]).toEqual(["", ["KEEP_DOM", "KEEP_ELSE", "KEEP_PAGE", "KEEP_START", "KEEP_T"]]);
  }, 30_000);

  test("a statement on an export only the server uses is not sent without it: the page's script runs (#566)", () => {
    const P = '\nexport const title = "KEEP_T";\n';
    const page = (names: string, used: string) => `import { ${names}, title } from "../lib/NAME";\nexport const load = () => ${used};\nexport default () => <main>{title}</main>;\n`;
    const app: Record<string, [lib: string, names: string, used: string]> = {
      on: [`${C}export const db = connect("SECRET_1");\ndb.on("SECRET_ON", () => {});${P}`, "db", "db.posts()"],
      set: [`export const blog: any = () => "SECRET_2";\nblog.max = "SECRET_MAX";${P}`, "blog", "blog()"],
      fn: [`export function blog() { return "SECRET_3"; }\nObject.assign(blog, { max: "SECRET_FN" });${P}`, "blog", "blog()"],
      cls: [`export class Blog { static k = "SECRET_4"; }\nif (Blog) (Blog as any).max = "SECRET_CLS";${P}`, "Blog", "Blog.k"],
      later: [`export let blog: any;\nblog = () => "SECRET_5";${P}`, "blog", "blog()"],
      list: [`${C}const db = connect("SECRET_6");\ndb.on("SECRET_LIST", () => {});\nexport { db as pool };${P}`, "pool", "pool.posts()"],
      other: [`${C}export const db = connect("SECRET_7");\nif (typeof window === "undefined") db.on("SECRET_WIN", () => {});\nelse (globalThis as any).shown = "KEEP_ELSE";${P}`, "db", "db.posts()"],
      block: [`${C}export const db = connect("SECRET_8");\nif (db) { db.on("SECRET_BLOCK", () => {}); }\n(globalThis as any).after = "KEEP_AFTER";${P}`, "db", "db.posts()"],
    };
    const b = built(Object.fromEntries(Object.entries(app).flatMap(([name, [lib, names, used]]) => [[`lib/${name}.ts`, lib], [`routes/${name}.tsx`, page(names, used).replace("NAME", name)]])));
    expect([b.err, b.marks]).toEqual(["", ["KEEP_AFTER", "KEEP_ELSE", "KEEP_T"]]);
  }, 30_000);

  test("load in a list is not sent, whatever it is called, nor what only it uses of another module; the page's own load has what it uses (#564)", () => {
    const D = "export default () => <main>{other}</main>;\n", I = 'import { connect } from "../lib/connect";\nimport { more, only, other } from "../lib/api";\n';
    const b = built({
      "lib/api.ts": 'export const more = (s: string) => ((globalThis as any).more = s + "KEEP_MORE");\nexport const only = () => "SECRET_ONLY";\nexport const other = "KEEP_OTHER";\n',
      "lib/env.ts": 'export const url = process.env.DB_URL! + "SECRET_URL";\n',
      "routes/a.tsx": `${I}const load = () => connect("SECRET_1").posts() + only();\nexport { load };\n${D}`,
      "routes/b.tsx": `${I}const db = connect("SECRET_2");\nconst load = () => db.posts(), Page = () => <main>{other}</main>;\nexport { load, Page as default };\n`,
      "routes/c.tsx": `${I}import { url } from "../lib/env";\nasync function getData() { return connect(url).posts() + only(); }\nexport { getData as load };\n${D}`,
      "routes/d.tsx": `${I}import { Database } from "bun:sqlite";\nconst load = () => new Database("SECRET_4").filename;\nexport { load };\n${D}`,
      "routes/e/layout.tsx": `${I.replaceAll("../lib", "../../lib")}const load = () => connect("SECRET_5").posts();\nexport { load };\nexport default ({ children }: any) => <main>{other}{children}</main>;\n`,
      "routes/e/index.tsx": "export default () => <p>KEEP_E</p>;\n",
      "routes/f.tsx": `import { only as load, other } from "../lib/api";\nexport { load };\n${D}`,
      // (the build stopped with "No matching export": what load uses was taken for the server's)
      "routes/g.tsx": `${I}import { signal } from "fk";\nconst load = () => more("KEEP_G");\nexport default () => { const n = signal(0); return <main onClick={() => { n.value++; load(); }}>{other}{n.value}</main>; };\n`,
      "routes/h.tsx": `${I}const load = () => more("KEEP_H");\nconst getData = () => connect("SECRET_8").posts();\nif (typeof window !== "undefined") load();\nexport { getData as load };\n${D}`,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_E", "KEEP_G", "KEEP_H", "KEEP_MORE", "KEEP_OTHER"]]);
    expect(b.server).toContain("SECRET_1");
  }, 30_000);

  test("a comment in a list, of imports or of exports: its names are known, and what only the server uses is not sent (#572)", () => {
    const I = 'import { connect } from "../lib/connect";\n', A = '} from "../lib/api";\n', D = "export const load = () => [only(), connect('SECRET_L')];\nexport default () => <main>{other}</main>;\n";
    // (a mark for each page: a name lost by one is a mark that is not there)
    const lib = (k: string) => `import { connect } from "./connect";\nconst db = connect("SECRET_${k}");\nconst title = "KEEP_${k}";\n`;
    const uses = (k: string) => `import { db, title } from "../lib/${k}";\nexport const load = () => db.posts();\nexport default () => <main>{title}</main>;\n`;
    const b = built({
      "lib/api.ts": 'export const only = () => "SECRET_ONLY";\nexport const d = "KEEP_D", e = "KEEP_E", f = "KEEP_F", g = "KEEP_G";\n',
      "lib/a.ts": `${lib("A")}export {\n  db, // the server's\n  title,\n};\n`,
      "lib/b.ts": `${lib("B")}export { /* the server's */ db, title };\n`,
      "lib/deep.ts": `${lib("C")}export { db, title };\n`,
      "lib/c.ts": 'export {\n  title, // the page\'s\n  db,\n} from "./deep";\n',
      "routes/a.tsx": uses("a"),
      "routes/b.tsx": uses("b"),
      "routes/c.tsx": uses("c"),
      "routes/d.tsx": `${I}import {\n  only, // for load\n  d as other,\n${A}${D}`,
      "routes/e.tsx": `${I}import {\n  only,\n  // the page's\n  e as other,\n${A}${D}`,
      "routes/f.tsx": `${I}import { /* for load */ only, /* a, b */ f as other ${A}${D}`,
      "routes/g.tsx": `${I}import { server } from "fk/routes";\nimport {\n  only, // for go\n  g as other,\n${A}export const go = server(async () => only());\nexport default () => <main onClick={() => go()}>{other}</main>;\n`,
      "routes/h/layout.tsx": `${I}const load = () => connect("SECRET_H").posts();\nconst Page = ({ children }: any) => <main>{"KEEP_H"}{children}</main>;\nexport {\n  load, // the server's\n  Page as default,\n};\n`.replace("../lib", "../../lib"),
      "routes/h/index.tsx": "export default () => <p>KEEP_P</p>;\n",
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_A", "KEEP_B", "KEEP_C", "KEEP_D", "KEEP_E", "KEEP_F", "KEEP_G", "KEEP_H", "KEEP_P"]]);
  }, 30_000);

  test("with no semicolons: the statement on the line after load, or after what only load uses, stays, and what only load uses goes (#568)", () => {
    const I = 'import { connect } from "../lib/connect"\nimport { start } from "../lib/start"\n', D = "export const load = () => db.posts()\n";
    const page = (k: string) => `export default () => <main>{"KEEP_${k}"}</main>\n`;
    const b = built({
      "lib/start.ts": "export const start = (k: string) => ((globalThis as any)[k] = 1)\n",
      "lib/g.ts": 'import { connect } from "./connect"\nimport { start } from "./start"\nexport const db = connect("SECRET_G")\nstart("KEEP_G1")\nexport const title = "KEEP_G2"\ndb.on("x", () => console.log("SECRET_G2"))\n',
      "routes/a.tsx": `${I}export const load = () => connect("SECRET_A").posts()\nstart("KEEP_A1")\n${page("A")}`,
      "routes/b.tsx": `${I}const db = connect("SECRET_B")\n\n// it starts\nstart("KEEP_B1")\n${D}if (globalThis.document) start("KEEP_B2")\n${page("B")}`,
      "routes/c.tsx": `${I}export const load = async () => {\n  return connect("SECRET_C").posts()\n}\nglobalThis.name = "KEEP_C1"\n${page("C")}start("KEEP_C2")\n`,
      "routes/d.tsx": `${I}const db = connect("SECRET_D")\nexport const size = 20\ndb.on("error", () => console.log("SECRET_D2"))\n${D}${page("D")}`,
      "routes/e.tsx": `${I}let db: ReturnType<typeof connect>\ndb = connect("SECRET_E")\nstart("KEEP_E1")\nconst load = () => db.posts()\nexport { load }\n${page("E")}`,
      "routes/f/layout.tsx": `${I.replaceAll("../lib", "../../lib")}const Row = () => <b>{"KEEP_F1"}</b>\nexport const load = () => connect(Row.name + "SECRET_F").posts()\nexport default ({ children }: any) => <html>\n  <head>\n    <title>KEEP_F2</title>\n  </head>\n  <body>\n    <Row />\n    {children}\n  </body>\n</html>\nstart("KEEP_F3")\n`,
      "routes/f/index.tsx": page("F"),
      "routes/g.tsx": `import { db, title } from "../lib/g"\n${D}export default () => <main>{title}</main>\n`,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_A", "KEEP_A1", "KEEP_B", "KEEP_B1", "KEEP_B2", "KEEP_C", "KEEP_C1", "KEEP_C2", "KEEP_D", "KEEP_E", "KEEP_E1", "KEEP_F", "KEEP_F1", "KEEP_F2", "KEEP_F3", "KEEP_G1", "KEEP_G2"]]);
  }, 30_000);

  test("a page's or a module's statement that names what load uses too is in the browser; one fk cannot tell stops the build (#569)", () => {
    const D = 'import { connect } from "../lib/connect";\nimport { start } from "../lib/start";\nconst db = connect("SECRET_1");\n', W = 'if (typeof window !== "undefined") ';
    const lib = { "lib/start.ts": 'export const start = (...x: any) => ((globalThis as any).got = ["KEEP_start", x]);\n', "lib/table.ts": 'import { connect } from "./connect";\nconst own = connect("SECRET_table");\nexport const createTable = (t: string) => own.on(t, () => {});\n' };
    // (a connection of a module's own: only the server's arm and load name it)
    const shared = (k: string, on: string) => ({ [`lib/${k}-db.ts`]: `import { connect } from "./connect";\nexport const db = connect("SECRET_${k}");\n`, [`routes/${k}.tsx`]: `import { db } from "../lib/${k}-db";\nimport { start } from "../lib/start";\nconst isServer = typeof window === "undefined";\nconst NAME = "KEEP_${k}";\n${on}\nexport const load = () => [NAME, db.posts()];\nexport default () => <main>Posts</main>;\n` });
    const page = (k: string, on: string) => `${D}const NAME = "KEEP_${k}";\n${on}\nexport const load = () => [NAME, db.posts()];\nexport default () => <main>Posts</main>;\n`;
    // (a module's: TABLE is an export only the server's code imports)
    const module = (k: string, on: string) => ({ [`lib/${k}.ts`]: `import { connect } from "./connect";\nimport { start } from "./start";\nimport { createTable } from "./table";\nexport const TABLE = "KEEP_${k}";\nexport const title = "KEEP_t${k}";\nexport const db = connect("SECRET_${k}");\nexport const all = () => [TABLE, db.posts()];\n${on}\n`, [`routes/${k}.tsx`]: `import { all, title } from "../lib/${k}";\nexport const load = () => all();\nexport default () => <main>{title}</main>;\n` });
    const b = built({
      ...lib,
      "routes/a.tsx": page("a", `${W}start(NAME);`),
      "routes/b.tsx": page("b", `const go = () => start(NAME);\n${W}go();\ndb.on(NAME, () => {});`),
      "routes/c.tsx": page("c", "(globalThis as any).name = NAME;"),
      ...module("m", `${W}start(TABLE);\ndb.on(TABLE, () => {});`),
      // (what a function of the module's, exported too, names of the server's is there with it)
      ...module("p", `export const path = () => TABLE + "/p";\n${W}start(TABLE + path());`),
      ...module("n", 'const isServer = typeof window === "undefined";\nif (isServer) createTable(TABLE);\nelse start(TABLE);'),
      ...shared("q", 'if (isServer) db.on("x", () => {});\nelse start(NAME);'),
      ...shared("r", 'const off = isServer ? import("../lib/r-db").then((m) => m.db.on("x", () => {})) : start(NAME);'),
      // (the arm names an export of a module whose others the page uses)
      "lib/s-db.ts": 'export const title = "KEEP_ts";\nexport const db = { on() {}, posts: () => ["SECRET_s"] };\n',
      "routes/s.tsx": 'import { db, title } from "../lib/s-db";\nimport { start } from "../lib/start";\nconst isServer = typeof window === "undefined";\nconst NAME = "KEEP_s";\nif (isServer) db.on();\nelse start(NAME);\nexport const load = () => [NAME, db.posts()];\nexport default () => <main>{title}</main>;\n',
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_a", "KEEP_b", "KEEP_c", "KEEP_m", "KEEP_n", "KEEP_p", "KEEP_q", "KEEP_r", "KEEP_s", "KEEP_start", "KEEP_tm", "KEEP_tn", "KEEP_tp", "KEEP_ts"]]);
    const stops = built({ ...lib, "routes/a.tsx": page("a", "start(NAME);") });
    expect([stops.code, stops.left, stops.err]).toEqual([1, false, expect.stringContaining("routes/a.tsx:5: this statement uses NAME, which only the server's code uses (load, or a server function), and start, which nothing else of the page's does")]);
    for (const on of ["createTable(TABLE);", `${W}start(TABLE);\ncreateTable(TABLE);`]) {
      const m = built({ ...lib, ...module("m", on) });
      expect([on, m.code, m.err]).toEqual([on, 1, expect.stringContaining("this statement uses TABLE, which only the server's code uses (load, or a server function), and createTable, which nothing else of the page's does")]);
    }
  }, 30_000);

  test("with no semicolons, a comment over lines that starts on a statement's line goes or stays with it (#580)", () => {
    const X = " /* the pool: a; (\n   one's for { all */\n", I = `import { connect } from "../lib/connect"${X}`, D = 'const db = connect("SECRET")', L = "export const load = () => db.posts()\n";
    const page = (k: string) => `export default () => <main>{"KEEP_${k}"}</main>\n`, long = (n: string) => `export function ${n}(a: number) {\n${"  a += 12345 * a\n".repeat(100)}  return a\n}\n`;
    const b = built({
      "lib/start.ts": "export const start = (k: string) => ((globalThis as any)[k] = 1)\n",
      "lib/two.ts": long("one") + long("two"),
      "lib/site.json": '{ "title": "KEEP_J", "note": "SECRET_J" }',
      "routes/a.tsx": `${I}import { start } from "../lib/start"\n${D}${X}start("KEEP_A1")\n${L}${page("A")}`,
      "routes/b.tsx": `${I}import { start } from "../lib/start"\n${D}\ndb.on("error", () => console.log("SECRET_B"))${X}start("KEEP_B1")\n${L}${page("B")}`,
      "routes/c.tsx": `${I}${D}\nconst load = () => db.posts()\nexport { load }${X}${page("C")}`,
      // (an import fk writes again: a part of a module, a data file's names)
      "routes/d.tsx": `import { one } from "../lib/two"${X}export default () => <main>{"KEEP_D"}{one(1)}</main>\n`,
      "routes/e.tsx": `import { two } from "../lib/two"${X}export default () => <main>{"KEEP_E"}{two(1)}</main>\n`,
      "routes/f.tsx": `import site from "../lib/site.json"${X}export default () => <main>{"KEEP_F"}{site.title}</main>\n`,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_A", "KEEP_A1", "KEEP_B", "KEEP_B1", "KEEP_C", "KEEP_D", "KEEP_E", "KEEP_F", "KEEP_J"]]);
  }, 30_000);

  test("a page's line that starts with a regex, or an arm that does, does not send the server's code (#578)", () => {
    const read = (code: string) => withoutServerOnly(code, [], true, "tsx", "routes/index.tsx", new Set(), (n) => n === "default").replace(/\s*\n\s*/g, "\n").trim();
    const T = 'const title = "Posts";', D = 'const db = connect("SECRET");', L = "const load = () => db.posts();\nexport { load };", P = "export default () => title;";
    // [what is written, what stays of it: a question of the side, answered]
    const rows: [string, string][] = [
      ["/P/.test(title) && start();", "/P/.test(title) && start();"],
      ["/* a */ /[/{]P/g.exec(title);", "/* a */ /[/{]P/g.exec(title);"],
      ["/x/.test(db.url) && db.on();", ""],
      ["if (/P/.test(title)) start();", "if (/P/.test(title)) start();"],
      ['if (typeof window === "undefined") /x/.test(db.url);\nelse /P/.test(title) && start();', 'if (false) {}\nelse /P/.test(title) && start();'],
      ['if (typeof window !== "undefined") { /P/.test(title) && start(); } else { /x/.test(db.url); }', 'if (true) { /P/.test(title) && start(); } else {}'],
      ['typeof window === "undefined" ? /x/.test(db.url) : /P/.test(title) && start();', 'false ? undefined : /P/.test(title) && start();'],
      ["const on = /P/.test(title);\nstart(on);", "const on = /P/.test(title);\nstart(on);"],
      // (a `let` given no value, whose type has a name of the module's)
      ["let last: { title: string } | undefined;\nstart(last);", "let last: { title: string } | undefined;\nstart(last);"],
      ["let last: typeof db | undefined;\nstart(1);", "let last: typeof db | undefined;\nstart(1);"],
    ];
    const js = (code: string) => new Bun.Transpiler({ loader: "tsx" }).transformSync(code);
    for (const [line, stays] of rows) {
      const got = read(`${T}\n${D}\n${line}\n${L}\n${P}`);
      expect([line, got.includes("SECRET")]).toEqual([line, false]);
      expect([line, js(got)]).toEqual([line, js(`${T}\n${stays}\n${P}`)]);
    }
  });

  test("a file fk takes apart where Bun does not stops the build: all of it was sent, with nothing said (#578)", () => {
    // (no one breaks a line after a `keyof`: fk reads two statements)
    const odd = 'const title = "Posts"\nconst key = title as keyof\n  typeof names\n', D = 'const db = connect("SECRET")\n', P = "export default () => title\n";
    const read = (code: string, bodies: string[] = [], route = true, gone: string[] = []) => withoutServerOnly(code, bodies, route, "ts", "lib/a.ts", new Set(gone), (n) => n === "default" || n === "key");
    expect(() => read(`${odd}${D}export const load = () => db.posts()\nexport { key }\n${P}`)).toThrow("lib/a.ts:2: fk cannot read this file for certain (the statement here is not whole as fk reads it), nor tell what only load uses in it, which is not for the browser. fk expected that code in a module of its own, which load imports.");
    expect(() => read(`${odd}${D}export { key }\n${P}`, ["async () => db.posts()"], false)).toThrow("what only a server() function uses in it");
    expect(() => read(`${odd}export ${D}export { key }\n${P}`, [], false, ["db"])).toThrow("what only the server uses in it, which is not for the browser. fk expected that code in a module of its own, which only the server's code imports.");
    // (nothing of the server's in it; and what Bun cannot read either, whose error comes with the build)
    expect(read(`${odd}export { key }\n${P}`, [], false)).toContain(odd);
    expect(read(`${odd}${D}export const load = () => db.posts() +\n`)).toContain("SECRET");
  });

  test("what is above a statement that goes does not go on with the one below it: a line that starts with a bracket (#576)", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-so-"));
    try {
      const I = 'import { connect } from "../lib/connect"\nimport { track } from "../lib/track"\n', T = 'const title = "Posts"\n', DB = 'const db = connect("SECRET")\n', L = "export const load = () => db.posts()\n", P = "track(title)\nexport default () => <main>{title}</main>\n";
      const list = '["one", "two"].forEach(track)\n', call = '(() => ["one", "two"].forEach(track))()\n';
      const pages: Record<string, string> = {
        a: `${I}${T}${DB};${list}${L}${P}`,
        b: `${I}${T}${DB}// the (clicks)\n;${call}${L}${P}`,
        c: `${I}${T}${DB}db.on("error", () => {})\n;\`one,two\`.split(",").forEach(track)\n${L}${P}`,
        d: `${I}${T}export const load = () => connect("SECRET").posts()\n;${list}${P}`,
        e: `${I}${T}export async function load() {\n  return connect("SECRET").posts()\n}\n${call}${P}`,
        f: `${I}${T}export const load = async () => {\n  return connect("SECRET").posts()\n}\n${list}${P}`,
        g: `${I}${T}${DB}if (db) { db.on("error", () => {}) }\n// [\n${call}${L}${P}`,
        h: `import { track } from "../lib/track"\n${T}import { connect } from "../lib/connect"\n${list}${DB}${L}${P}`,
        i: `${I}const title = "Posts", posts = () => { return connect("SECRET").posts() }\n${call}export const load = () => posts()\n${P}`,
        j: `import { db, title } from "../lib/m"\nimport { track } from "../lib/track"\n${L}${P}`,
        k: `import { track } from "../lib/track"\n${T}import "../lib/pure"\n${call}${P}`,
        l: `${I}${T}export const { load } = connect("SECRET").page\n;/o/.test("o") && ${list}${P}`,
      };
      const long = (n: string) => `export function ${n}(a: number) {\n${"  a += 12345 * a\n".repeat(100)}  return a\n}\n`;
      const files: Record<string, string> = {
        "package.json": '{ "name": "app", "type": "module" }',
        "lib/connect.ts": "export const connect = (k: string) => ({ posts: () => [k.length], on: (_: string, f: () => void) => f, page: { load: () => k } })\n",
        "lib/track.ts": "export const track = (x: string) => void ((globalThis as any).got ??= []).push(x)\n",
        "lib/m.ts": `import { connect } from "./connect"\nimport { track } from "./track"\nexport const title = "Posts"\nexport const db = connect("SECRET")\n;${list}`,
        "lib/pure.ts": long("one") + long("two"),
        // (each takes a part of it: page k's import of it runs nothing, and is left out)
        "routes/x.tsx": 'import { one } from "../lib/pure"\nexport default () => <main>{one(1)}</main>\n',
        "routes/y.tsx": 'import { two } from "../lib/pure"\nexport default () => <main>{two(1)}</main>\n',
        ...Object.fromEntries(Object.entries(pages).map(([k, text]) => [`routes/p${k}.tsx`, text])),
      };
      for (const [f, text] of Object.entries(files)) mkdirSync(join(top, f, ".."), { recursive: true }), writeFileSync(join(top, f), text);
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect([b.exitCode, b.stderr.toString()]).toEqual([0, ""]);
      // each page's script run, as the browser does on its way to it
      const dir = join(top, "dist/client"), js = readdirSync(dir).filter((f) => f.endsWith(".js"));
      for (const f of js) writeFileSync(join(dir, f), readFileSync(join(dir, f), "utf8").replace(/(["'`])\/([\w-]+\.js)/g, (all, q, name) => (js.includes(name) ? `${q}./${name}` : all)));
      const names = Object.keys(pages).map((k) => js.find((f) => f.startsWith(`p${k}-`))!);
      writeFileSync(join(dir, "run.mjs"), `const out = []; for (const f of ${JSON.stringify(names)}) { globalThis.got = []; try { await import("./" + f); } catch (e) { got.push(String(e)); } out.push(f[1] + " " + got.join()); } console.log(out.join("\\n")); process.exit(0);`);
      const run = Bun.spawnSync([process.execPath, join(dir, "run.mjs")], { stdout: "pipe", stderr: "pipe" });
      expect(run.stdout.toString().trim().split("\n")).toEqual(Object.keys(pages).map((k) => `${k} one,two,Posts`));
      for (const f of js) expect(readFileSync(join(dir, f), "utf8")).not.toContain("SECRET");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 30_000);

  test("the `;` left for a line that starts with a bracket moves no line, and is left for no other (#576)", () => {
    const read = (code: string) => withoutServerOnly(code, [], true, "tsx", "routes/index.tsx", new Set(), (n) => n === "default");
    const rest = "\nconst load = () => db.x\nexport { load }\nexport default () => title";
    const gone = "\n\n\nexport default () => title";
    expect(read(`const title = "a"\nconst db = connect()\n;["b"].forEach(f)${rest}`)).toBe(`const title = "a"\n\n;["b"].forEach(f)${gone}`);
    expect(read(`const title = "a"\nfunction db() {\n  c()\n}\n["b"].forEach(f)${rest}`)).toBe(`const title = "a"\n\n\n;\n["b"].forEach(f)${gone}`);
    for (const next of ["b()", "if (b) c()", '"b"', "!b()", "// (b)\nc()", "/* [ */ b()"]) expect(read(`const title = "a"\nconst db = connect()\n${next}${rest}`)).toBe(`const title = "a"\n\n${next}${gone}`);
  });

  test("a route or a module with require, eval or module.exports: what only the server uses is not sent; what the page requires is there (#573)", () => {
    const C = 'import { connect } from "../lib/connect";\n', D = "export const load = () => db.posts();\n";
    const page = (k: string, more = "") => `export default () => <main onClick={() => { v(); ${more} }}>{"KEEP_${k}"}</main>;\n`;
    const b = built({
      "lib/x.ts": 'export const x = () => "KEEP_X";\n',
      // (load uses `a` only: with `b` there for the page's require)
      "lib/two.ts": 'export const a = () => 1;\nexport const b = () => "KEEP_TWO";\n',
      "lib/hid.ts": 'export const h = () => "SECRET_HID";\n',
      "lib/d.ts": 'import { connect } from "./connect";\nexport const db = connect("SECRET_D");\nexport const title = () => require("./x").x() + "KEEP_D";\n',
      "routes/a.tsx": `${C}const db = connect("SECRET_A");\nconst v = () => require("../lib/x").x();\n${D}${page("A")}`,
      "routes/b.tsx": `${C}const db = connect("SECRET_B");\ndb.on("x", () => console.log("SECRET_ON"));\nconst v = () => eval("1 + 1");\nconst load = () => db.posts();\nexport { load };\n${page("B")}`,
      "routes/c.tsx": `${C}import { server } from "fk/routes";\nconst db = connect("SECRET_C");\nconst v = () => ({ with(x: number) { return x; } });\nexport const go = server(async () => db.posts());\n${page("C", "go();")}`,
      "routes/d.tsx": `import { db, title } from "../lib/d";\nconst v = () => (module as any).exports;\n${D}${page("D1", "title();")}`,
      "routes/e.tsx": `const { h } = require("../lib/hid");\nimport { a } from "../lib/two";\nconst v = () => 1;\nexport const load = () => [h(), a()];\n${page("E", "require(`../lib/two`).b();")}`,
      "routes/f/layout.tsx": `import { connect } from "../../lib/connect";\nconst db = connect("SECRET_F");\nconst v = () => 1;\nexport const load = () => eval("db.posts()");\nexport default ({ children }: any) => <main onClick={() => v()}>{"KEEP_F"}{children}</main>;\n`,
      "routes/f/index.tsx": "export default () => <p>x</p>;\n",
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_A", "KEEP_B", "KEEP_C", "KEEP_D", "KEEP_D1", "KEEP_E", "KEEP_F", "KEEP_TWO", "KEEP_X"]]);
    // a CommonJS module, sent whole: a secret in it is a warning
    const c = built({
      "lib/c.js": 'const { connect } = require("./connect");\n\nconst db = connect("postgres://app:SECRET_P@db.internal/app");\nmodule.exports = { db, title: "KEEP_T" };\n',
      "routes/index.tsx": 'import { title } from "../lib/c.js";\nexport default () => <p>{title}</p>;\n',
    });
    expect(c.code).toBe(0);
    expect(c.err).toContain("lib/c.js: a value that looks like a secret is in code that runs as the module loads, in the browser too");
  }, 30_000);

  test("with no semicolons: what the server's code only uses, after a line that ends in a regex, a type's > or a!, is not sent; an export there is found (#561)", () => {
    const page = (above: string, shown: string) => `import { connect } from "../lib/connect"\n${above}\nexport const load = () => db.posts().length\nexport default () => <main>{String(${shown})}</main>\n`;
    const exported = (above: string) => `${above}\nexport const b = "KEEP_B"\n`;
    const files = {
      "routes/a.tsx": page('const re = /KEEP_1/\nconst db = connect("SECRET_1")', "re"),
      "routes/b.tsx": page('const db = connect("SECRET_2")\nconst re = /KEEP_2/gi', "re"),
      "routes/c.tsx": page('let seen: Map<string, number>\nconst title = "KEEP_3" as string | Partial<string>\nconst db = connect("SECRET_3")', "[title, seen]"),
      "routes/d.tsx": page('const title = ["KEEP_4"][0]!\nconst db = connect("SECRET_4")', "title"),
      "routes/e.tsx": page('const title = "KEEP_5"\nconst db = connect("SECRET_5") || /SECRET_6/', "title"),
      ...Object.fromEntries(["export const re = /x/", "export let seen: Map<string, number>", "export type T = Map<string, number>", "let n = 1\nexport const m = n++"].flatMap((above, k) => [[`lib/m${k}.ts`, exported(above)], [`routes/m${k}.tsx`, `import { b } from "../lib/m${k}"\nexport default () => <main>{b}</main>\n`]])),
    };
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", ["KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5", "KEEP_B"]]);
    // a value on a line of its own, by a name that starts as a keyword does
    const c = built({
      "lib/names.ts": 'export const importância = (k: string) => k.length;\nexport const export$ = (k: string) => k.length;\nexport const enum$1 = { a: (k: string) => k.length };\n',
      ...Object.fromEntries(['importância("SECRET_1")', 'export$("SECRET_2")', 'enum$1.a("SECRET_3")', 'constância + "SECRET_4"', 'importância > 1 && export$("SECRET_5")', '["SECRET_6"] as\n  const'].flatMap((value, k) =>
        [";", ""].map((end) => [`routes/${end === "" ? "n" : "s"}${k}.tsx`, `import { importância, export$, enum$1 } from "../lib/names"${end}\nconst constância = 2${end}\nconst title = "KEEP_${k}"${end}\nconst key =\n  ${value}${end}\nexport const load = () => [key, importância, export$, enum$1, constância].length${end}\nexport default () => <main>{title}</main>${end}\n`]),
      )),
    });
    expect([c.err, c.marks]).toEqual(["", ["KEEP_0", "KEEP_1", "KEEP_2", "KEEP_3", "KEEP_4", "KEEP_5"]]);
  }, 30_000);

  test("an app with a server of its own: what only server.tsx uses of a module the client imports", () => {
    const b = built(
      {
        "lib/m.ts": L + 'const c = connect("SECRET_1");\nexport const rows = () => c.posts();\nexport const title = "KEEP_1";\n',
        "App.tsx": 'import { title } from "./lib/m";\nexport const App = () => <h1>{title}</h1>;\n',
        "client.tsx": 'import { hydrate } from "fk";\nimport { App } from "./App";\nhydrate(() => <App />);\n',
        "server.tsx": 'import { renderToResponse } from "fk/server";\nimport { App } from "./App";\nimport { rows } from "./lib/m";\nexport default (request: Request) => (rows(), renderToResponse(() => <App />, { request }));\n',
      },
      ["server.tsx"],
    );
    expect([b.err, b.marks]).toEqual(["", ["KEEP_1"]]);
    expect(b.server).toContain("SECRET_1");
  }, 30_000);

  const KEY = "postgres://app:SECRET_K@db.internal/app";
  const T = "export const load = () => db.posts().length;\nexport default () => <p>KEEP_T</p>;\n";

  test("what only the server uses through a function called at the top, a constant nothing uses, a namespace: not in the browser's files, no warning (#531)", () => {
    const b = built({
      "routes/a.tsx": C + `let db: any;\nfunction setup() { db = connect("${KEY}"); }\nsetup();\n` + T,
      "routes/b.tsx": C + `let db: any;\nconst init = (k: string) => { db = connect(k); };\nconst setup = () => init("${KEY}");\nconst ok = setup();\n` + T,
      "routes/c.tsx": S + C + `let db: any;\nfunction setup() { db = connect("${KEY}"); }\nsetup();\nexport const go = server(async () => db.posts().length);\nexport default () => <button onClick={() => go()}>KEEP_C</button>;\n`,
      "lib/d.ts": L + `let db: any;\nfunction setup() { db = connect("${KEY}"); }\nsetup();\nexport const off = db.on("x", () => console.log("SECRET_CB"));\nexport const rows = () => db.posts();\nexport const title = "KEEP_D";\n`,
      "routes/d.tsx": 'import { rows, title } from "../lib/d";\nexport const load = () => rows().length;\nexport default () => <p>{title}</p>;\n',
      "routes/e.tsx": C + `namespace N { export const db = connect("${KEY}"); }\nnamespace M { export const n = "KEEP_E"; }\nconst own = connect("${KEY}");\nexport const load = () => N.db.posts().length + own.posts().length;\nexport default () => <p>{M.n}</p>;\n`,
      // (its db went and it stayed: an error in the browser)
      "routes/f.tsx": C + `const db = connect("${KEY}");\nconst off = db.on("x", () => console.log("SECRET_CB"));\n` + T,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_C", "KEEP_D", "KEEP_E", "KEEP_T"]]);
    expect(b.server).toContain("SECRET_K");
  }, 30_000);

  test("what fk cannot tell whose it is stays, and a value there that looks like a secret is a warning with its line, in fk check too; what the browser runs has none (#531)", () => {
    const files = {
      "routes/a.tsx": C + `\n(globalThis as any).db ??= connect("${KEY}");\nexport const load = () => (globalThis as any).db.posts().length;\nexport default () => <p>KEEP_A</p>;\n`,
      "lib/init.ts": L + `(globalThis as any).db2 ??= connect("${KEY}");\n`,
      "lib/mail.ts": L + `export const title = "KEEP_B";\n// a comment\nexport const mailer = connect("${KEY}");\n`,
      "routes/b.tsx": 'import "../lib/init";\nimport { title } from "../lib/mail";\nexport default () => <p>{title}</p>;\n',
      // no warning: the browser's own, in a function called at the top, in a constant, under a typeof
      "lib/an.ts": 'export const start = (id: string) => void ((globalThis as any).on = id);\nexport const other = () => "KEEP_O";\n',
      "routes/d.tsx": 'import { other, start } from "../lib/an";\nfunction boot() { start("KEEP_D1"); }\nboot();\nconst off = start("KEEP_D2");\nif (typeof window !== "undefined") start("KEEP_D3-9f8e7d6c5b4a3210");\nexport default () => <p>{other()}</p>;\n',
    };
    const b = built(files);
    expect(b.code).toBe(0);
    expect(b.err.replace(/\x1b\[\d+m/g, "").trim().split("\n").map((l) => `${/^fk (\S+): a value that looks like a secret/.exec(l)?.[1]} ${/\(line (\d+)\)$/.exec(l)?.[1]}`).sort()).toEqual(["lib/init.ts 2", "lib/mail.ts 4", "routes/a.tsx 3"]);
    expect(b.err).not.toContain("SECRET_K");
    // of both sides: it stops, as with the same written in a statement (#582)
    const c = built({ "routes/c.tsx": C + `let db: any;\nlet seen = 0;\nfunction setup() {\n  db = connect("${KEY}");\n  seen++;\n}\nsetup();\nexport const load = () => db.posts().length;\nexport default () => <p>{seen}</p>;\n` });
    expect([c.code, c.left, c.err]).toEqual([1, false, expect.stringContaining("routes/c.tsx:8: this statement uses db (by setup), which only the server's code uses (load, or a server function), and seen (by setup), which the browser's does")]);
    expect(b.marks).toEqual(["KEEP_A", "KEEP_B", "KEEP_D1", "KEEP_D2", "KEEP_D3", "KEEP_O", "SECRET_K"]);
  }, 30_000);

  test("an option, a local or a parameter called as one of the browser's globals does not make the code the browser's; the global does (#536)", () => {
    const at = { a: ['location: "eu"', ""], b: ['history: 10, document: "posts", navigator: true', ""], c: ["location", 'const location = "eu";'], d: ["location, history", "const { location, a: history } = { location: 1, a: 2 };"] };
    const files: Record<string, string> = Object.fromEntries(Object.entries(at).map(([k, [option, before]]) => [`routes/${k}.tsx`, C + `let db: any;\nfunction setup() {\n  ${before}\n  db = connect("${KEY}", { ${option} });\n}\nsetup();\n` + T]));
    files["lib/connect.ts"] = "export const connect = (k: string, o?: object) => ({ k, o, posts: () => [k.length] });\n";
    files["routes/e.tsx"] = C + `let db: any;\nconst location = "eu";\nconst setup = (history: number) => { db = connect("${KEY}", { location, history }); };\nsetup(1);\n` + T;
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", ["KEEP_T"]]);
    const G = (k: string, code: string) => ({ [`routes/${k}.tsx`]: C + code + "\nexport const load = () => (globalThis as any).db.posts().length;\nexport default () => <p>KEEP_G</p>;\n" });
    const kept = built({
      "lib/connect.ts": files["lib/connect.ts"],
      ...G("a", `(globalThis as any).db ??= connect("${KEY}", { location: "eu" });`),
      ...G("b", '(globalThis as any).db ??= connect("db", { host: "db", pass: "SECRET_P" });'),
      ...G("c", '(globalThis as any).db ??= connect("db", { "key": "SECRET_Q" });'),
      ...G("d", `if (typeof window !== "undefined") (globalThis as any).db = connect("${KEY}");`),
      ...G("e", `function go() { (globalThis as any).db = connect("${KEY}", { at: location.href }); }\ngo();`),
      ...G("f", `(globalThis as any).db = connect("${KEY}", { location });`),
    });
    expect([...kept.err.matchAll(/routes\/(\w)\.tsx: a value that looks like a secret/g)].map((m) => m[1]).sort()).toEqual(["a", "b", "c"]);
  }, 30_000);

  test("what is for the server only, by typeof window or document, is not sent; what else holds a secret there is a warning (#540)", () => {
    const G = "\nexport const load = () => (globalThis as any).db.posts().length;\nexport default () => <p>KEEP_G</p>;\n";
    const db = `(globalThis as any).db ??= connect("${KEY}");`;
    const P = 'import { pool } from "../lib/pool";\n';
    const lib = { "lib/connect.ts": "export const connect = (k: string, o?: object) => ({ k, o, posts: () => [k.length] });\n" };
    const b = built({
      ...lib,
      "lib/pool.ts": `import { connect } from "./connect";\nexport const pool: any = connect("${KEY}");\n`,
      "routes/a.tsx": C + `if (typeof window === "undefined") { ${db} }` + G,
      "routes/b.tsx": C + `if ("undefined" == typeof document) ${db}` + G,
      "routes/c.tsx": C + `typeof window === "undefined" && ((globalThis as any).db = connect("${KEY}"));` + G,
      "routes/d.tsx": C + `(globalThis as any).db = typeof window === "undefined" ? connect("${KEY}") : null;` + G,
      "routes/e.tsx": C + `let db: any;\nfunction setup() {\n  if (typeof window !== "undefined") return;\n  db = connect("${KEY}");\n}\nsetup();\n` + T,
      // (the same name in the module, elsewhere)
      "routes/f.tsx": C + `if (typeof window === "undefined") ${db}\n(globalThis as any).on?.(window, { document });` + G,
      // (another module's, that only this names in the browser's build)
      "routes/g.tsx": P + 'if (typeof window === "undefined") pool.on?.("x");\nexport const load = () => pool.posts();\nexport default () => <p>KEEP_G</p>;\n',
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_G", "KEEP_T"]]);

    const kept = built({
      ...lib,
      "routes/b.tsx": C + `if (typeof navigator === "undefined") ${db}` + G,
      "routes/c.tsx": '(globalThis as any).password ??= "SECRET_P";' + G,
      // for the browser: nothing said
      "routes/d.tsx": C + `if (typeof window === "undefined") {} else ${db}` + G,
      "routes/e.tsx": C + `(globalThis as any).db = typeof document === "undefined" ? null : connect("${KEY}");` + G,
      "routes/f.tsx": C + `function go() {\n  if (typeof window === "undefined") return;\n  ${db}\n}\ngo();` + G,
      // a parameter of that name is not the global
      "routes/g.tsx": 'const f = (document?: string) => (typeof document === "undefined" ? "KEEP_U" : "KEEP_D");\n(globalThis as any).f = f;' + G,
    });
    expect([...kept.err.matchAll(/routes\/(\w)\.tsx: a value that looks like a secret/g)].map((m) => m[1]).sort()).toEqual(["b", "c"]);
    expect(kept.marks).toEqual(expect.arrayContaining(["KEEP_U", "KEEP_D"]));
  }, 30_000);

  test("typeof window, however it is written, is one test; a member's and process.env.NODE_ENV are left (#544)", () => {
    const tests = ["typeof(window)", "typeof (document)", "typeof ((window))", "typeof /* here */ window", "typeof\n  // here\n  window", "typeof (window as any)", "(typeof window)"];
    const files: Record<string, string> = Object.fromEntries(
      tests.map((t, i) => [`routes/t${i}.tsx`, C + `if (${t} === "undefined") {\n  (globalThis as any).db ??= connect("${KEY}");\n}\nexport const load = () => (globalThis as any).db.posts().length;\nexport default () => <p title="KEEP_G">{typeof(document)}</p>;\n`]),
    );
    files["lib/connect.ts"] = "export const connect = (k: string) => ({ k, posts: () => [k.length] });\n";
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", ["KEEP_G"]]);

    const page = (code: string) => askWindow(code, "tsx")?.page;
    expect(page('if (typeof(window) === "undefined") a();')).toContain('"object" === "undefined"');
    expect(page("a(typeof window.fetch, typeof window?.x, window);")).toBeUndefined();
    expect(page("const f = (window?: string) => typeof window;")).toBeUndefined();
    expect(page('if (typeof window === "object" && process.env.NODE_ENV !== "production") a();')).toContain('process.env.NODE_ENV !== "production"');
  }, 30_000);

  test("a module that asks typeof window: written again with its declarations, pure marks and import attributes; what only the server's side imports goes (#544)", () => {
    const out = forPage(
      `import { make, K } from "./make";
import text from "./a.sql" with { type: "text" };
import { start } from "./start";
const t = /* @__PURE__ */ make(1);
export const a = () => /*#__PURE__*/ new K.Of(text), b = /* @__PURE__ */ (() => t)();
if (typeof(window) === "undefined") start();
export const c = typeof window;
export const d = 1;`,
      "ts",
    );
    // (make and K are named by what has a mark only: still imported)
    for (const kept of ['import { make, K } from "./make";', 'from "./a.sql" with { type: "text" };', "const t = /* @__PURE__ */ make(1);", "/*#__PURE__*/ new K.Of(text)", "b = /* @__PURE__ */ (() => t)()", 'export const c = "object";\nexport const d = 1;']) expect(out).toContain(kept);
    expect(out).not.toMatch(/start|fk_/);
    // (an example of them in a text is the text's)
    const texts = "'import t from \"./a.txt\" with { type: \"text\" };', \"new /*#__PURE__*/ foo(1)\", `/* @__PURE__ */\n  new  foo(2)`, \"/*@__PURE__*/  new  K\"";
    expect(forPage(`export const a = [${texts}];\nif (typeof window === "undefined") start();`, "ts")).toContain(`export const a = [${texts}];`);

    const b = built({
      "tsconfig.json": '{ "extends": "../../tsconfig.json", "compilerOptions": { "verbatimModuleSyntax": true } }',
      "lib/connect.js": "export const connect = (k) => ({ k, on: (n) => n, posts: () => [k.length] });\n",
      "lib/pool.js": `import { connect } from "./connect.js";\nexport const pool = connect("${KEY}");\nexport const color = "KEEP_C";\n`,
      "lib/uses.js": `import { pool, color } from "./pool.js"
export const document = { n: 1 }
export const own = typeof document === "object" ? "KEEP_O" : "KEEP_X", a = typeof(window) === "undefined" ? pool.on("x") : "KEEP_A"
let n = 0
if (typeof window !== "undefined") [1].forEach(() => n++)
export function s() { if (typeof window !== "undefined") return color; return pool.on("x") }
export class K { static v = typeof window === "undefined" ? pool.on("y") : "KEEP_V" }
`,
      "routes/index.tsx": 'import { pool } from "../lib/pool.js";\nimport { s, a, own, K } from "../lib/uses.js";\nexport const load = () => pool.posts().length;\nexport default () => <p>{s()}{a}{own}{K.v}</p>;\n',
    });
    expect([b.err, b.marks.filter((m) => m !== "KEEP_X")]).toEqual(["", ["KEEP_A", "KEEP_C", "KEEP_O", "KEEP_V"]]);
  }, 30_000);

  test("a function with a part for each side, called at the top of a file: the page's part stays, and the server's goes, or the build stops (#582, #585)", () => {
    const read = (on: string) => withoutServerOnly(`import { track, make } from "./track";\nconst isServer = typeof window === "undefined";\nlet seen = 0;\nconst API = "/api";\nconst list = globalThis.list;\nconst made = make();\nconst db = connect("k");\n${on}\nexport const load = () => [db.all(), API];\nexport default () => <a onClick={() => seen++}>x</a>;\n`, [], true, "tsx", "routes/x.tsx", new Set(), (n) => n === "default");
    const page = (on: string) => forPage(read(on), "tsx").split("export const load")[0]!.replace(/^import.*$|^(?:const|let) (?:isServer|seen|list|made)\b.*$/gm, "");
    const setup = (body: string) => `function setup() { ${body} }\nsetup();`;
    /** each with a part for the page, asked by `is` */
    const each = (is: string, not = `!${is}`) => [
      setup(`if (${is}) db.on("x"); else track(1);`),
      setup(`if (${is}) return db.on("x"); track(1);`),
      setup(`${is} ? db.on("x") : track(1);`),
      setup(`if (${is}) db.on("x"); else document.title = "x";`),
      setup(`console.log("starting"); if (${is}) db.on("x");`),
      `const go = track;\n${setup(`if (${is}) db.on("x"); else go();`)}`,
      `const b = () => { if (${is}) db.on("x"); else track(1); };\nconst setup = () => b();\nsetup();`,
      // (what it calls names nothing of the module's)
      `const go = () => console.log("page");\n${setup(`if (${is}) db.on("x"); else go();`)}`,
      `function go() { globalThis.ready = true; }\n${setup(`if (${is}) return db.on("x"); go();`)}`,
      `(() => { if (${is}) db.on("x"); else track(1); })();`,
      `class Boot { go() { if (${is}) db.on("x"); else track(1); } }\nnew Boot().go();`,
      `const boot = { go() { if (${is}) db.on("x"); else track(1); } };\nboot.go();`,
      `const url = () => (${is} ? db.url : "/api");\ntrack(url());`,
      `const url = () => (${is} ? db.url : track(1));\nconst off = url();`,
      `function setup() { if (${is}) db.on("x"); else track(1); }\nif (${not}) setup();`,
      setup(`if (${is}) db.on("x"); else seen++;`),
      setup(`if (${is}) db.on("x"); else list.push(1);`),
      setup(`if (${is}) db.on("x"); else made.go();`),
    ];
    for (const on of [...each("isServer"), ...each('(typeof window === "undefined")'), ...each("!globalThis.window", "globalThis.window")]) expect([on, /\bdb\b|connect/.test(page(on)), /track\(|document\.title|starting|go\(\)|seen\+\+|list\.push/.test(page(on))]).toEqual([on, false, true]);
    // (asked in a way that is not read inside a function)
    for (const on of each("!Boolean(globalThis.window)", "Boolean(globalThis.window)").slice(0, -3))
      expect(() => read(on)).toThrow(/^routes\/x\.tsx:\d+: this statement names db(?: \(by \w+\))?, which only the server's code uses \(load, or a server function\), where a page never runs it: fk cannot take that part out of it, and does not send it to the browser\. fk expected typeof window === "undefined" written there/);
    for (const [does, name] of [["seen++", "seen"], ["list.push(1)", "list"], ["made.go()", "made"]]) expect(() => read(setup(`if (!Boolean(globalThis.window)) db.on("x"); else ${does};`))).toThrow(`routes/x.tsx:9: this statement uses db (by setup), which only the server's code uses (load, or a server function), and ${name} (by setup), which the browser's does`);
    // nothing of it is for the page, or the page uses the server's there too: it goes
    const none = (is: string) => [
      setup(`if (${is}) db.on("x");`),
      setup(`if (!${is}) return; db.on("x");`),
      setup(`if (!${is}) throw new Error("server only"); db.on("x");`),
      setup(`if (${is}) db.on("x"); else throw new Error("server only");`),
      setup(`db.on("x"); if (!${is}) track(1);`),
      `const b = () => { if (${is}) db.on("x"); };\nfunction setup() { b(); }\nsetup();`,
      `(async () => { if (${is}) await db.on("x"); })();`,
      `async function setup() { if (${is}) await db.on("x"); }\nsetup();`,
      `(async function () { if (${is}) await db.on("x"); })();`,
      // (a default value is no write)
      `function setup(n = 1, { a = 2 } = {}) { if (${is}) db.on("x"); }\nsetup();`,
      `class Boot { go() { if (${is}) db.on("x"); } }\nnew Boot().go();`,
      `const boot = { go() { if (${is}) db.on("x"); } };\nboot.go();`,
    ];
    for (const on of [...none("isServer"), ...none('(typeof window === "undefined")'), ...none("(!globalThis.window)")]) expect([on, /\bdb\b|connect|^(?:setup|boot\.go|new Boot|\()|track\(/m.test(page(on))]).toEqual([on, false]);
    // what the page itself runs of it uses the server's: said, not taken out
    for (const is of ["isServer", '(typeof window === "undefined")']) expect(() => read(`const one = () => (${is} ? 1 : db.on("x"));\nfunction setup() { one(); track(1); }\nsetup();`)).toThrow("routes/x.tsx:10: this statement is for the browser, and uses db (by setup), which only the server's code uses");
    // `process` there is nothing to take out
    for (const is of ["!globalThis.window", 'typeof window === "undefined"']) expect(read(setup(`if (${is}) process.on("exit", () => {}); else console.log(API);`))).toContain("console.log(API)");
  });

  test("an arm for the server goes with the import only it names, however the side is asked and wherever it is (#585)", () => {
    const SIDE = 'export const isServer = typeof window === "undefined";\nexport const isBrowser = !isServer;\nexport const onServer = () => typeof window === "undefined";\nexport const env = { server: isServer, verbose: true };\nexport const side = isServer ? "server" : "client";\nexport default isServer;\n';
    const I = 'import { db } from "../lib/db";\nimport { track } from "../lib/track";\nimport byDefault, { env, isBrowser, isServer, onServer, side } from "../lib/side";\nimport { there } from "../lib/again";\nimport * as sides from "../lib/side";\nconst here = typeof window === "undefined", asked = !globalThis.window;\n';
    const own = (is: string, k: string) => `if (${is}) db.on("x", track);\nelse track("KEEP_${k}");`;
    const bodies: Record<string, string> = {
      // how it is asked
      ...Object.fromEntries(['typeof window === "undefined"', "isServer", "!isBrowser", "onServer()", "env.server", 'side === "server"', "byDefault", "there", "sides.isServer", "here", "asked", "isServer && env.verbose"].map((q, i) => [`q${i}`, own(q, `Q${i}`)])),
      // where it is
      fn: 'function setup() { if (isServer) db.on("x", track); else track("KEEP_FN"); }\nsetup();',
      early: 'function setup() { if (isServer) return db.on("x", track); track("KEEP_EARLY"); }\nsetup();',
      tern: 'const go = () => (isServer ? db.on("x", track) : track("KEEP_TERN"));\ngo();',
      loop: 'for (const x of [1]) { if (isServer) db.on("x", track); else track("KEEP_LOOP", x); }',
      cls: 'class Boot { go() { if (isServer) db.on("x", track); else track("KEEP_CLS"); } }\nnew Boot().go();',
      text: 'track(`KEEP_TEXT ${isServer ? db.on("x", track) : "page"}`);',
    };
    const files: Record<string, string> = {
      "lib/side.ts": SIDE,
      "lib/again.ts": 'export { isServer as there } from "./side";\n',
      "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n",
      "lib/db.ts": `${L}export const db = connect("SECRET_DB");\n`,
    };
    for (const [k, on] of Object.entries(bodies)) {
      files[`routes/${k}.tsx`] = `${I}${on}\nexport const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      files[`lib/m_${k}.ts`] = `${I.replaceAll("../lib/", "./")}${on.replaceAll("KEEP_", "KEEP_M_")}\nexport const all = () => db.posts().length;\nexport const title = () => "x";\n`;
      files[`routes/m_${k}.tsx`] = `import { all, title } from "../lib/m_${k}";\nexport const load = () => all();\nexport default () => <p>{title()}</p>;\n`;
    }
    const b = built(files);
    const keeps = Object.values(bodies).map((on) => on.match(/KEEP_\w+/)![0]);
    expect([b.err, b.marks]).toEqual(["", [...keeps, ...keeps.map((k) => k.replace("KEEP_", "KEEP_M_"))].sort()]);
    expect(b.server).toContain("SECRET_DB");
  }, 30_000);

  test("a side asked through an object: its key by its name alone, as a text, in Object.freeze() or with a type (#675)", () => {
    const D = (i: number) => `type Env = object;\nconst isServer${i} = typeof window === "undefined", isBrowser${i} = !isServer${i};\nconst rest${i} = JSON.parse('{"a":true}');\n`;
    // each has names of its own: a key is watched by its name, in the whole app
    const gone = ["{ isServer, isBrowser }", "{ a: 1, isServer, }", "{ /* a */ isServer, // b\n isBrowser }", "{ isServer, isBrowser } as const", "{ isServer } as const satisfies Env", "{ isServer: isServer } as Env", "({ isServer })", "Object.freeze({ isServer, isBrowser })", '{ "isServer": isServer, "a-b": 1 }', '{ ["isServer"]: isServer }', "{ isServer() { return rest; }, isServer }"];
    const stay = ["{ isServer, ...rest }", "{ isServer, isServer: rest.a }", '{ isServer, "isServer": rest.a }', '{ isServer, ["isServer"]: rest.a }', "{ isServer, isServer() { return rest; } }", "{ isServer, get isServer() { return rest.a; } }", "{ isServer: rest.a, isBrowser }", "{ isServer } && rest", "Object.assign({ isServer }, rest)", "Object.freeze({ isServer }) && rest"];
    const files: Record<string, string> = { "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n" };
    [...gone, ...stay].forEach((is, i) => {
      const env = `const env: any = ${is};\n`.replace(/\b(isServer|isBrowser|rest)\b/g, `$1${i}`);
      files[`lib/env${i}.ts`] = `${D(i)}export ${env}`;
      for (const at of ["M", "P"]) {
        files[`lib/db_${at}${i}.ts`] = `${L}export const db = connect("SECRET_${at}${i}_");\n`;
        files[`routes/${at}${i}.tsx`] = `${at === "M" ? `import { env } from "../lib/env${i}";\n` : D(i) + env}import { db } from "../lib/db_${at}${i}";\nimport { track } from "../lib/track";\nif (env.isServer${i}) db.on("x", track);\nelse track("KEEP_${at}${i}_");\nexport const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      }
    });
    const b = built(files);
    const all = [...gone, ...stay];
    const sent = all.filter((_, i) => b.marks.some((k) => k === `SECRET_M${i}_` || k === `SECRET_P${i}_`));
    expect([b.err, sent]).toEqual(["", stay]);
    expect(all.filter((_, i) => !b.marks.includes(`KEEP_M${i}_`) || !b.marks.includes(`KEEP_P${i}_`))).toEqual([]);
  }, 30_000);

  test("a side asked two keys down, by a key as a text or by one that is a function; not in an object that the app changes (#678)", () => {
    type Row = [env: string, asks?: string, before?: string];
    const [E, N] = ["env.isServer", "env.side.isServer"];
    const nested = "{ side: { isServer } }";
    const gone: Row[] = [
      [nested, N], ["Object.freeze({ side: { isServer: isServer }, n: 1 })", N], ["{ a: { side: { isServer } } }", "env.a?.side.isServer"], [nested, 'env["side"]["isServer"]'], ["{ isServer }", 'env?.["isServer"]'],
      ["{ onServer: () => isServer }", "env.onServer()"], ["{ onServer() { return isServer; } }", "env.onServer()"], ["{ side: { onServer: function () { return isServer; } } }", "env.side.onServer()"], ["{ get isServer(): boolean { return isServer; } }"],
      ["{ isServer } satisfies Record<string, boolean>"], ["{ isServer } as { isServer: boolean }"], ["({ isServer }) as Env"], ["Object.freeze<Env>({ isServer })"], ["{ side: { isServer } as Record<string, boolean> } satisfies Env", N], ["{ ...rest, isServer }"], ["{ ...{ isServer }, n: 1 }"],
      // what only reads it, or changes another part of it
      [nested, "took", "const { isServer: took } = env.side;"], [nested, N, "console.log(env.side.isServer, JSON.stringify(env));"], ["{ side: { isServer }, n: { m: 1 } }", N, "((x: any) => { x.m = 2; })(env.n);"],
    ];
    const set = "const set = (x: any) => { x.isServer = true; };\n";
    const stay: Row[] = [
      ["{ isServer, [String(\"isServer\")]: true }"], ['{ isServer, "isServer"() { return 1; } }'], ["{ isServer, async *isServer() {} }"], ["{ async onServer() { return isServer; } }", "env.onServer()"], ["{ onServer() { return isServer; } }", "env.onServer"], ["{ side: { isServer }, side: rest }", N], ["{ side: { isServer }, ...rest }", N], ["{ isServer } && (rest as Env)"],
      ...["env.side.isServer = true;", "env.side = { isServer: true };", 'env["side"].isServer = true;', "const it = env.side;\nit.isServer = true;", "const { side } = env;\nside.isServer = true;", "const copy = { ...env };\ncopy.side.isServer = true;", "Object.assign(env.side, { isServer: true });", `${set}set(env.side);`, "const set = (x: any) => { x.side.isServer = true; };\nset(env);", "for (const v of Object.values<any>(env)) v.isServer = true;"].map((before): Row => [nested, N, before]),
      ["{ side: { isServer, go() { this.isServer = true; } } }", N, "env.side.go();"], ["{ side: { isServer }, go() { this.side.isServer = true; } }", N, "env.go();"], ["{ side }", "side.isServer", "env.side.isServer = true;"],
    ];
    const all = [...gone, ...stay];
    const files: Record<string, string> = { "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n" };
    all.forEach(([env, asks = E, before = ""], i) => {
      // (each has names of its own: a key is watched by its name, in the whole app)
      const own = (text: string) => text.replace(/\b(isServer|onServer|rest|side)\b/g, `$1${i}`);
      const has = own(`type Env = object;\nconst isServer = typeof window === "undefined";\nconst rest = JSON.parse('{"a":true}');\n${env === "{ side }" ? "const side: any = { isServer };\nexport { side };\n" : ""}export const env: any = ${env};\n`);
      files[`lib/env${i}.ts`] = has;
      for (const at of ["M", "P"]) {
        files[`lib/db_${at}${i}.ts`] = `${L}export const db = connect("SECRET_${at}${i}_");\n`;
        files[`routes/${at}${i}.tsx`] = `${at === "M" ? `import { env${env === "{ side }" ? own(", side") : ""} } from "../lib/env${i}";\n` : has.replace(/export \{.*\n|export /g, "")}import { db } from "../lib/db_${at}${i}";\nimport { track } from "../lib/track";\n${own(`${before}\nif (${asks})`)} db.on("x", track);\nelse track("KEEP_${at}${i}_");\nexport const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      }
    });
    const b = built(files);
    const sent = (at: string) => all.filter((_, i) => b.marks.includes(`SECRET_${at}${i}_`));
    expect([b.err, sent("M"), sent("P")]).toEqual(["", stay, stay]);
    expect(b.marks.filter((k) => k.startsWith("KEEP_")).length).toBe(2 * all.length);
  }, 30_000);

  test("a name right after `...` is one: an export a namespace is spread for stays, and what is written there counts (#720)", () => {
    const b = built({
      "lib/two.ts": 'export const a = "KEEP_A";\nexport const b = { n: "KEEP_B" };\nexport const l = ["KEEP_L"];\nexport const none = "SECRET_NONE";\n',
      "lib/named.ts": 'const s: any = { n: "KEEP_D" };\nexport { s };\nexport default s;\n',
      "lib/d.ts": 'import s from "./named";\nexport const d = { s };\n',
      "lib/list.ts": 'import { a } from "./two";\nimport { s } from "./named";\nexport const list = [a, s];\n',
      "lib/all.ts": 'import * as two from "./two";\nimport * as ns from "./d";\nexport const all = { ...two.b, more: [...two.l], ...ns.d };\n',
      "routes/index.tsx": 'import { list } from "../lib/list";\nimport { all } from "../lib/all";\nconsole.log(list, all);\nexport default () => <p>x</p>;\n',
      "lib/copy.ts": `${L}export const copy = connect("KEEP_COPY");\n`,
      "routes/c.tsx": `import { copy } from "../lib/copy";\nconst side: any = { isServer: typeof window === "undefined" };\nconst env: any = { side, all() { return { ...this }; } };\nconst put = (o: any, k: string) => { o.side[k] = true; };\nput(env.all(), "isServer");\nif (env.side.isServer) copy.on("x", console.log);\nexport default () => <p>x</p>;\n`,
      "lib/db.ts": `${L}export const db = connect("KEEP_DB");\n`,
      "routes/b.tsx": `import { db } from "../lib/db";\nconst isServer = typeof window === "undefined";\nconst env: any = { isServer };\nconst all = { ...Object.assign(env, { isServer: true }) };\nconsole.log(all);\nif (env.isServer) db.on("x", console.log);\nexport default () => <p>x</p>;\n`,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_A", "KEEP_B", "KEEP_COPY", "KEEP_D", "KEEP_DB", "KEEP_L"]]);
  }, 30_000);

  test("a side asked of an object with a type, a `!` or parentheses on it: the page builds, and is as with none; a call stays one (#690)", () => {
    type Row = [env: string, asks: string, before?: string];
    const [flat, deep, fn] = ["{ isServer }", "{ side: { isServer } }", "{ onServer: () => isServer }"];
    const gone: Row[] = [
      [flat, "(env as any).isServer"], [flat, "env!.isServer"], [flat, "(env).isServer"], [flat, "(env satisfies object).isServer"], [flat, "((env as any)).isServer"], [flat, "((env as unknown) as Record<string, boolean>)?.isServer"], [flat, '(env as any)["isServer"]'], [flat, "((env as any).isServer as boolean)"], [flat, "!!(env as { isServer: boolean; n?: [string, any] }).isServer!"],
      [deep, "(env as any).side.isServer"], [deep, "(env.side as any).isServer"], [deep, "((env as any).side as any).isServer"], [deep, "env!.side!.isServer"], [deep, "(env).side.isServer"], [deep, '(env as any)["side"]!.isServer'],
      [fn, "(env as any).onServer()"], [fn, "(env.onServer as any)()"], [fn, "env!.onServer!()"], ["() => isServer", "(env as any)()"], ["isServer", "(env as boolean)"], ["isServer", "env!"],
      // (of a .ts module only)
      [flat, "(<any>env).isServer"], [deep, "(<any>env.side).isServer"], ["isServer", "(<boolean>env)"],
    ];
    const pick = "const pick = (x: any): any => ({ isServer: !!x });";
    const stay: Row[] = [
      // a call, however far its name is; and what is not read: it builds
      [flat, "pick(env).isServer", pick], [flat, `pick /* ${"far ".repeat(20)}*/ (env).isServer`, pick], [flat, "of(env).isServer", pick.replace("pick", "of")], [flat, "pick!(env).isServer", pick],
      [flat, "(env as any || pick).isServer", pick], [flat, "(env as { isServer: boolean; f(x: any): any }).isServer"], [fn, "env.onServer?.()"],
      [flat, "(env as any).isServer", "(env as any).isServer = true;"], [deep, "env.side.isServer", "(env!.side as any).isServer = true;"],
    ];
    const all = [...gone, ...stay];
    const files: Record<string, string> = { "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n" };
    const asked: string[] = [];
    all.forEach(([env, asks, before = ""], i) => {
      const own = (text: string) => text.replace(/\b(isServer|onServer|side)\b/g, `$1${i}`);
      files[`lib/env${i}.ts`] = own(`const isServer = typeof window === "undefined";\nexport const env = ${env};\n`);
      for (const at of asks.includes("(<") ? ["T"] : ["T", "P"]) {
        const k = `${at}${i}_`;
        asked.push(k);
        const code = (up: string) => `import { env } from "${up}/env${i}";\nimport { db } from "${up}/db_${k}";\nimport { track } from "${up}/track";\n${own(`${before}\nif (${asks})`)} db.on("x", track);\nelse track("KEEP_${k}");\n${own(`track(${asks});`)}\n`;
        files[`lib/db_${k}.ts`] = `${L}export const db = connect("SECRET_${k}");\n`;
        if (at === "T") files[`lib/m${i}.ts`] = `${code(".")}export const count = () => db.posts().length;\nexport const title = "KEEP_T${i}";\n`;
        files[`routes/${k}.tsx`] = at === "T" ? `import { count, title } from "../lib/m${i}";\nexport const load = () => count();\nexport default () => <p>{title}</p>;\n` : `${code("../lib")}export const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      }
    });
    const b = built(files);
    const isSent = (k: string) => +k.slice(1, -1) >= gone.length;
    expect([b.err, asked.filter((k) => b.marks.includes(`SECRET_${k}`) !== isSent(k)).map((k) => [k, all[+k.slice(1, -1)]])]).toEqual(["", []]);
    // (one that is sent only may ask in the page: the others have its answer)
    expect(asked.filter((k) => !b.marks.includes(`KEEP_${k}`))).toEqual([]);
  }, 30_000);

  test("a side asked of an object with another name, in the page or in a module: followed, in a function too; not where either name changes it, or gives it to what may (#687)", () => {
    type Row = [declares: string, asks: string, before?: string];
    const flat = "const env: any = { isServer };";
    const deep = "const config: any = { side: { isServer }, list: [1] };";
    const held = "const side: any = { isServer };\nconst config: any = { side, api: 1 };";
    const gone: Row[] = [
      [`${flat}\nconst config = env;`, "config.isServer"], [`${flat}\nconst config = env;`, "env.isServer"], [`${flat}\nconst config = env;`, "env.isServer", "config.port = 1;"], [`${flat}\nconst config = Object.freeze(env);`, "config.isServer"],
      [held, "config.side.isServer"], [held, "side.isServer"], [held, "config.side.isServer", "track(JSON.stringify(config));"], ["const side = { isServer };\nconst config = Object.freeze({ a: { side } });", "config.a.side.isServer"], ["const side = { isServer };\nconst config = { on: side } as any;", "config.on.isServer"],
      [`${deep}\nconst { side } = config;`, "side.isServer"], [`${deep}\nconst side = config.side;`, "config.side.isServer"], [`${deep}\nconst { side: on } = config;`, "on.isServer"], [`${flat}\nconst a = env;\nconst b = { a };\nconst { a: c } = b;`, "c.isServer"],
      [deep, "config.side.isServer", "((x: any) => x.push(2))(config.list);"], [`${deep}\nconst all = { ...config };`, "all.side.isServer"],
      // in a function
      [deep, "side.isServer", "FN const { side } = config;"], [deep, "side.isServer", "FN const side = config.side;"], [deep, "on.isServer", "FN const { side: on }: { side: any } = config;"], [deep, "on.isServer", "FN const on = config.side as any"], [flat, "c.isServer", "FN const c = env;"],
    ];
    const set = "const set = (x: any) => { x.isServer = true; };\n";
    const stay: Row[] = [
      [`${flat}\nconst config = env;`, "env.isServer", "config.isServer = true;"], [`${flat}\nconst config = env;`, "config.isServer", "env.isServer = true;"], [`${flat}\nconst config = env;`, "env.isServer", 'Object.assign(config, JSON.parse("{}"));'],
      [held, "side.isServer", "config.side.isServer = true;"], [held, "config.side.isServer", "side.isServer = true;"], [held, "config.side.isServer", `${set}set(side);`], [held, "side.isServer", "((x: any) => { x.side.isServer = true; })(config);"], [held, "config.side.isServer", "config.side = { isServer: true };"],
      [`${deep}\nconst { side } = config;`, "config.side.isServer", `${set}set(side);`], [`${deep}\nconst all = { ...config };`, "config.side.isServer", `${set}set(all.side);`], [`${deep}\nconst { ...all } = config;`, "config.side.isServer", "all.side.isServer = true;"],
      [flat, "env.isServer", "const all = [env];\nfor (const e of all) e.isServer = true;"], [`${flat}\nconst config = Math.random() < 2 ? env : {};`, "env.isServer", "config.isServer = true;"], [`${flat}\nconst config = { get: () => env };`, "env.isServer", "config.get().isServer = true;"],
      [flat, "env.isServer", "(() => { const c = env; c.isServer = true; })();"], [deep, "config.side.isServer", `${set}(() => { const { side } = config; set(side); })();`],
      // in a function: written to there, another's of that name, and what is not all of the line
      [deep, "side.isServer", "FN const { side } = config;\nside.isServer = true;"], [deep, "side.isServer", "FN const { side } = { side: { isServer: true } };"], [deep, "on.isServer", "FN const on = config.side\n && config.list as any;"], [deep, "on.isServer", "FN const on = config.side as any && config.list;"],
    ];
    const all = [...gone, ...stay];
    const files: Record<string, string> = { "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n" };
    const asked: string[] = [];
    all.forEach(([declares, asks, before = ""], i) => {
      const own = (text: string) => text.replace(/\b(isServer|side|env|config|list|all)\b/g, `$1${i}`);
      const code = own(`const isServer = typeof window === "undefined";\n${declares}`);
      const names = [...code.matchAll(/^const (?:\{ (?:\w+: |\.{3})?(\w+) \}|(\w+))/gm)].map(([, a, b]) => a ?? b!);
      files[`lib/env${i}.ts`] = `${code}\nexport { ${names.join(", ")} };\n`;
      // in the page, by name from another module, and by that module's namespace
      for (const at of ["P", "M", "N"]) {
        const k = `${at}${i}_`;
        asked.push(k);
        files[`lib/db_${k}.ts`] = `${L}export const db = connect("SECRET_${k}");\n`;
        const [fn, first] = before.startsWith("FN ") ? [true, before.slice(3)] : [false, before];
        const run = own(`${first}\nif (${asks})`) + ` db.on("x", track);\nelse track("KEEP_${k}");\n`;
        const by = at === "P" ? `${code}\n` : at === "M" ? `import { ${names.join(", ")} } from "../lib/env${i}";\n` : `import * as ns from "../lib/env${i}";\nconst { ${names.join(", ")} } = ns;\n`;
        files[`routes/${k}.tsx`] = `${by}import { db } from "../lib/db_${k}";\nimport { track } from "../lib/track";\n${fn ? `function go() {\n${run}}\ngo();\n` : run}export const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      }
    });
    const b = built(files);
    const isSent = (k: string) => +k.slice(1, -1) >= gone.length;
    expect([b.err, asked.filter((k) => b.marks.includes(`SECRET_${k}`) !== isSent(k)).map((k) => [k, all[+k.slice(1, -1)]])]).toEqual(["", []]);
    expect(asked.filter((k) => !b.marks.includes(`KEEP_${k}`))).toEqual([]);
    // a namespace with another name
    const ns = (before: string) => built({ "lib/env.ts": 'const isServer = typeof window === "undefined";\nexport const side: any = { isServer };\n', "lib/db.ts": `${L}export const db = connect("SECRET_NS");\n`, "routes/a.tsx": `import * as ns from "../lib/env";\nimport { db } from "../lib/db";\nconst all = { ns };\n${before}\nif (ns.side.isServer) db.on("x", console.log);\nelse console.log("KEEP_NS");\nexport const load = () => db.posts();\nexport default () => <p>x</p>;\n` }).marks;
    expect([ns("console.log(1);"), ns("((x: any) => { x.isServer = true; })(all.ns.side);")]).toEqual([["KEEP_NS"], ["KEEP_NS", "SECRET_NS"]]);
  }, 30_000);

  test("a name is read as the side's only where it is that one: not a parameter, a key, or one that is written to (#585)", () => {
    const b = built({
      "lib/side.ts": 'export const isServer = typeof window === "undefined";\n',
      "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n",
      "routes/a.tsx": `import { isServer } from "../lib/side";
import { track } from "../lib/track";
const given = (isServer: boolean) => { if (isServer) track("KEEP_GIVEN"); };
given(true);
const all = { isServer, a: [isServer] };
track("KEEP_KEYS", all.isServer, all.a);
const c = { server: isServer };
c.server = true;
if (c.server) track("KEEP_WRITTEN");
{
  const isServer = Math.random() < 2;
  if (isServer) track("KEEP_BLOCK");
}
export default () => <p title={String(isServer)}>{isServer ? "SECRET_ARM" : "KEEP_JSX"}</p>;
`,
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_BLOCK", "KEEP_GIVEN", "KEEP_JSX", "KEEP_KEYS", "KEEP_WRITTEN"]]);
  }, 30_000);

  test("the question written in a name's place changes nothing else of what a page does (#585)", () => {
    const A = 'const isServer = typeof window === "undefined"\nconst isBrowser = !isServer\nconst onServer = () => typeof window === "undefined"\nconst side = isServer ? "server" : "client"\nconst env = { server: isServer, n: 1 }\nconst say = (x) => { start(x); return true }\n';
    /** what a page does with a code, and whether it names the connection */
    const runs = (code: string): [string, boolean] => {
      const got: string[] = [];
      const js = new Bun.Transpiler({ loader: "ts", minifyWhitespace: false }).transformSync(code).replace(/^export const load\b.*$/gm, "").replace(/^import .*$/gm, "");
      new Function("window", "start", "db", js)({}, (...x: unknown[]) => (got.push(JSON.stringify(x.map((y) => (typeof y === "function" ? "fn" : y)))), x[0]), { on: () => got.push("db"), url: "db" });
      return [got.join(), /\bdb\b/.test(js)];
    };
    const rows: [string][] = [
      // a line with no `;` above it
      ['start("a")\nisServer || start("p")\nstart("b")'], ['function go() {\n  start("a")\n  isBrowser && start("p")\n}\ngo()'], ['start("a")\nonServer() || start("p")'], ['start("a")\nenv.server || start("p")'], ['const n = start\nisServer || start("p")\nstart(n)'],
      ['start("a")\nisServer && db.on("x")\nstart("b")'], ['start("a")\nside === "server" || start("p")'], ['start("a")\nside.length\nstart(side.length)'], ['const s = "x"\nside.length\nstart(s)'], ['const s = /x/\nside.length\nstart(String(s))'], ['const s = `x`\nisServer || start(s)'], ['start("a") // x;\n/* ; */ isServer || start("p")'], ['start("a")\nisServer.toString()\nstart(isServer.toString(), `${isServer}`, -isServer, side + 1)'],
      // what a test does
      ['if (say("t") && isServer) db.on("x"); else start("p");'], ['if (say("t") && isServer) db.on("x");'], ['if (say("t") && typeof window === "undefined") db.on("x"); else start("p");'], ['if (isServer && say("t")) db.on("x"); else start("p");'], ['if (!(say("t") && isServer)) start("p"); else db.on("x");'], ['say("t") && isServer && db.on("x");'], ['const off = say("t") && isServer ? db.on("x") : start("p");'], ['let n = 0;\nif (n++ > 5 || !isServer) start("p", n);'], ['function go() { if (say("t") && isServer) return db.on("x"); start("p"); }\ngo();'],
      // several statements in a block, with no `;` between them, and a constant only the server's code uses
      ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  for (const x of [1, 2]) { start(x); }\n  isServer && log.info("x");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  try { start("t"); } catch {}\n  isServer ? log.info("x") : start("p");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  for (const x of [1]) { if (isServer) log.info(x); start(x); }\n  say(2) ? start("y") : start("n");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  start("a")\n  isServer && log.info("x")\n}'], ['const log = { info: (x) => db.on(x) };\nif (isServer) log.info("x"); else {\n  for (const x of [1, 2]) { start(x); }\n  isServer || start("p")\n}'], ['const log = { info: (x) => db.on(x) };\nfor (const x of [1, 2]) isServer ? log.info("x") : start(x);'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  for (const x of [1, 2]) { start(x); }\n  typeof window === "undefined" && log.info("x");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  try { start("t"); } catch {}\n  typeof window === "undefined" ? log.info("x") : start("p");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  for (const x of [1]) { if (typeof window === "undefined") log.info(x); start(x); }\n  say(2) ? start("y") : start("n");\n}'], ['const log = { info: (x) => db.on(x) };\nif (say(1)) {\n  start("a")\n  typeof window === "undefined" && log.info("x")\n}'], ['const log = { info: (x) => db.on(x) };\nif (typeof window === "undefined") log.info("x"); else {\n  for (const x of [1, 2]) { start(x); }\n  typeof window === "undefined" || start("p")\n}'], ['const log = { info: (x) => db.on(x) };\nfor (const x of [1, 2]) typeof window === "undefined" ? log.info("x") : start(x);'],
      // what a test does, when only an arm in it asks (#596)
      ['const log = { info: (x) => db.on(x) };\nif (say("t")) { if (isServer) log.info("x"); }'], ['const log = { info: (x) => db.on(x) };\nsay("t") && (isServer && log.info("x"));'], ['const log = { info: (x) => db.on(x) };\nsay("") || isServer && log.info("x");'], ['const log = { info: (x) => db.on(x) };\nif (say("")) start("p"); else { if (isServer) log.info("x"); }'], ['const log = { info: (x) => db.on(x) };\nif (say("t")) { if (say("u")) { if (isServer) log.info("x"); } }'], ['const log = { info: (x) => db.on(x) };\nif (say("t")) { if (typeof window === "undefined") log.info("x"); }'], ['const log = { info: (x) => db.on(x) };\nsay("t") && (typeof window === "undefined" && log.info("x"));'], ['const log = { info: (x) => db.on(x) };\nsay("") || typeof window === "undefined" && log.info("x");'], ['const log = { info: (x) => db.on(x) };\nif (say("")) start("p"); else { if (typeof window === "undefined") log.info("x"); }'], ['const log = { info: (x) => db.on(x) };\nif (say("t")) { if (say("u")) { if (typeof window === "undefined") log.info("x"); } }'],
      // a name after `...`
      ["const o = { isServer: 1, ...isServer && { a: 1 } }\nstart(o)"], ["start([1, ...isServer ? [db.url] : []])"], ['start("p", ...isServer ? [db.url] : [])'],
      // `window`: another's, or given
      ['if (isServer) db.on("x"); else start("p");\nconst kind = (w) => typeof w;\nif (!isServer) start(kind(window), Object.keys({ window: 1 }));'], ['const f = (window) => (isServer ? "no" : "p");\nif (isServer) db.on("x"); else start(f());'], ['const f = ({ window }) => (isServer ? "no" : "p");\nif (isServer) db.on("x"); else start(f({}));'], ['function f() { const window = undefined; return isServer ? "no" : "p"; }\nstart(f());'], ['try { throw undefined; } catch (window) { start(isServer ? "no" : "p"); }'],
      // another name, in a function
      ['(() => {\n  const e = env\n  start(e.n)\n  if (e.server) db.on("x"); else start("p")\n})()'], ['(() => {\n  const o = { env }, { server } = env\n  e(env)\n  function e(e) { if (e.server) start(server); else start("p"); }\n})()\nif (isServer) db.on("x")'], ['const f = () => { const e = env; return { e, k: { server: e.server }, "t": `${e.server}` }; };\nif (isServer) db.on("x")\nstart(f())'],
      // a key that is written to
      ['[env.server] = [true];\nstart(env.server);'], ["({ a: env.server } = { a: true });\nstart(env.server);"], ["for (env.server of [true]);\nstart(env.server);"], ["for ([env.server = 2] of [[]]);\nstart(env.server);"], ['const { a = env.server } = {};\nif (env.server) db.on("x"); else start(a);'],
      ['const own = { server: isServer, set(k, v) { this[k] = v; } };\nown.set("server", true);\nstart(own.server);'], ['function set(k, v) { this[k] = v; }\nconst own = { server: isServer, set };\nown.set("server", true);\nstart(own.server);'], ["const own = { server: isServer, n: 1, up() { return this.n; } };\nif (own.server) db.on(1); else start(own.up());"],
    ];
    for (const [on] of rows) {
      const code = `import { db, start } from "./x";\n${A}${on}\nexport const load = () => db.all();\n`;
      expect([on, ...runs(forPage(withoutServerOnly(code, [], true, "ts", "routes/x.ts"), "ts"))]).toEqual([on, runs(code)[0], false]);
    }
    // what only a server has is not asked in a page
    expect(withoutServerOnly(`import { existsSync } from "node:fs";\n${A}if (existsSync("x") && isServer) db.on("x"); else start();\n`, [], true, "ts", "routes/x.ts")).not.toContain("if (existsSync");
  });

  const A = 'const isServer = typeof window === "undefined";\nconst isBrowser = !isServer;\nconst LIMIT = isServer ? 50 : 0;\nconst NAME = isServer ? null : "page";\n';
  /** what a page keeps, and whether it names the connection */
  const kept = (code: string): [unknown[], boolean] => {
    const js = new Bun.Transpiler({ loader: "ts" }).transformSync(code).replace(/^export const load\b.*$/gm, "").replace(/^import .*$/gm, "");
    const page: Record<string, unknown> = { document: "the document" };
    page.window = page;
    const got: unknown[] = [];
    new Function("window", "globalThis", "keep", "db", js)(page, page, (x: unknown) => void got.push(x === page ? "the window" : x), { x: "db", y: "too", all: () => 0 });
    return [got, /\bdb\b/.test(js)];
  };
  test("what is kept of an `a || b` is the value of `a`, and no yes or no (#585)", () => {
    const rows: [string, unknown][] = [
      ["globalThis.window || {}", "the window"], ["globalThis.document || {}", "the document"], ["isServer ? 1 : globalThis.window || 2", "the window"], ["globalThis.window || db.x", "the window"], ["(globalThis.window || db.x)", "the window"], ["isBrowser && globalThis.window || db.x", "the window"],
      ["globalThis.window\n  || db.x // the server's\n", "the window"], ["globalThis.window || { a: db.x,\n  b: 1 }", "the window"], ["LIMIT && db.x", 0], ["NAME || db.x", "page"], ["isServer && db.x", false], ["isBrowser || db.x", true], ["isBrowser && 3", 3], ["isServer || 4", 4],
    ];
    for (const [on, is] of rows)
      for (const kind of ["const", "let"]) {
        const code = `import { db, keep } from "./x";\n${A}${kind} w = ${on};\nkeep(w);\nexport const load = () => db.all();\n`;
        const page = withoutServerOnly(code, [], true, "ts", "routes/x.ts");
        expect([on, kept(code)[0], ...kept(forPage(page, "ts")), page.split("\n").length]).toEqual([on, [is], [is], false, code.split("\n").length]);
      }
  });

  test("wherever an `a || b` is, the `b` that a page never comes to is not sent (#626)", () => {
    const W = "globalThis.window";
    const page = "the window";
    const rows: [string, unknown[]][] = [
      // more than one
      [`const w = ${W} || db.x || db.y;\nkeep(w);`, [page]], [`const w = (${W} || db.x) || db.y;\nkeep(w);`, [page]], [`const w = ${W} || db.x || db.y || db.z;\nkeep(w);`, [page]], [`const w = ${W} ?? db.x;\nkeep(w);`, [page]],
      // not a declaration's
      [`let w;\nw = ${W} || db.x;\nkeep(w);`, [page]], [`let w;\nw = NAME || db.x;\nkeep(w);`, ["page"]], [`let w;\nw = LIMIT && db.x;\nkeep(w);`, [0]], [`const o: any = {};\no.k = ${W} || db.x;\nkeep(o.k);`, [page]],
      [`keep(${W} || db.x);`, [page]], [`keep({ k: ${W} || db.x }.k);`, [page]], [`keep([1, ${W} || db.x][1]);`, [page]], ["keep(`${NAME || db.x} || b`.length);", [9]], [`keep(${W} || db.x ? 1 : 2);`, [1]],
      // in a function
      [`const f = () => ${W} || db.x;\nkeep(f());`, [page]], [`function f() {\n  keep(1)\n  const w = ${W} || db.x\n  return w\n}\nkeep(f());`, [1, page]], [`const f = () => {\n  keep(1)\n  ${W} || keep(db.x)\n  keep(2)\n};\nf();`, [1, 2]],
      [`class K { w = ${W} || db.x; go() { return this.w || 1; } }\nkeep(new K().go());`, [page]], ["for (const x of NAME || db.x) keep(x);", ["p", "a", "g", "e"]],
      // over lines, with comments
      [`keep(\n  ${W} // the page's\n    || db.x, // the server's || none\n);`, [page]], [`keep(${W} || (() => {\n  return db.x;\n})());`, [page]],
    ];
    for (const [on, is] of rows) {
      const code = `import { db, keep } from "./x";\n${A}${on}\nexport const load = () => db.all();\n`;
      const out = withoutServerOnly(code, [], true, "ts", "routes/x.ts");
      expect([on, kept(code)[0], ...kept(forPage(out, "ts")), out.split("\n").length]).toEqual([on, is, is, false, code.split("\n").length]);
    }
    // what a page reads stays: a name that is another's there, a question that is none of the side, the other answer
    const stay: [string, unknown[]][] = [
      ["const f = (NAME: any) => NAME || db.x;\nkeep(f(0));", ["db"]], ["const f = (window: any) => window || db.x;\nkeep(f(0));", ["db"]], ["const f = (globalThis: any) => globalThis.window || db.x;\nkeep(f({}));", ["db"]],
      ["function f() {\n  const isBrowser = false;\n  return isBrowser || db.x;\n}\nkeep(f());", ["db"]], [`keep(${W} && db.x);`, ["db"]], ["keep(LIMIT || db.x);", ["db"]], ["keep(keep(0) || db.x);", [0, "db"]], ["keep(LIMIT ?? db.x, keep(db.x));", ["db", 0]],
      ["const env = { isBrowser };\nenv.isBrowser = false;\nkeep(env.isBrowser || db.x);", ["db"]],
    ];
    for (const [on, is] of stay) {
      const code = `import { db, keep } from "./x";\n${A}${on}\nexport const load = () => db.all();\n`;
      expect([on, kept(code)[0], ...kept(forPage(withoutServerOnly(code, [], true, "ts", "routes/x.ts"), "ts"))]).toEqual([on, is, is, true]);
    }
  });

  test("an object's key is the side's only while the app's code does not change it (#585)", () => {
    const T = 'typeof window === "undefined"';
    const files: Record<string, string> = {
      "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n",
      "lib/db.ts": `${L}export const db = connect("SECRET_DB");\n`,
    };
    const keeps: string[] = [];
    /** `here`: the route's code; `its`: in the object's module; `third`: in one the route imports */
    const row = (k: string, here: string, its = "", third = "", page = true) => {
      files[`lib/env_${k}.ts`] = `export const env_${k}: any = { server_${k}: ${T}, n: 1 };\n${its}\n`;
      files[`lib/third_${k}.ts`] = `import { env_${k} as env } from "./env_${k}";\nimport * as all from "./env_${k}";\n${third}\n`;
      const [yes, no] = [`track("KEEP_YES_${k}")`, `track("KEEP_NO_${k}")`];
      files[`routes/${k}.tsx`] = `import "../lib/third_${k}";\nimport { env_${k} as env } from "../lib/env_${k}";\nimport { track } from "../lib/track";\nimport { db } from "../lib/db";\n${here}\nfunction go() { if (env.server_${k}) ${page ? yes : 'db.on("x", track)'}; else ${no}; }\ngo();\nexport const load = () => db.posts().length;\nexport default () => <p>x</p>;\n`;
      if (page) keeps.push(`KEEP_YES_${k}`);
      keeps.push(`KEEP_NO_${k}`);
    };
    row("a", "env.server_a = true;");
    row("b", "Object.assign(env, { server_b: true });");
    row("c", "", "export const set = () => { env_c.server_c = true; };\nset();");
    row("d", "", "", "env.server_d = true;");
    row("e", "", "", "Object.assign(env, { server_e: true });");
    row("f", "", "", "Object.assign(all.env_f, { server_f: true });");
    row("g", "", "", 'env["server_g"] = true;');
    row("h", "", "", 'for (const k of ["server_h"]) env[k] = true;');
    // nothing changes it: the server's arm goes
    row("i", "", "", "", false);
    row("j", "const { n } = env, copy = { ...env };\nconsole.log(env, n, copy);", "", "console.log(env.server_j);", false);
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", keeps.sort()]);
  }, 30_000);

  test("a function nothing calls does not stop the build for an import its module no longer has in the page (#584)", () => {
    const files: Record<string, string> = {
      "lib/stats.ts": 'export const track = (event: string) => void navigator.sendBeacon("/stats", event);\nexport const send = (message: string) => track("error " + message);\n',
      "lib/db.ts": `${L}export const db = connect("SECRET_DB");\n`,
      "lib/fx.ts": '(globalThis as any).fx = "KEEP_FX";\nexport const define = (x: string) => x;\n',
      "lib/fx2.ts": '(globalThis as any).fx2 = "KEEP_FY";\nexport const later = (x: string) => x;\nexport type Later = typeof later;\n',
    };
    const forms: [string, string][] = [
      ["a", "function report(error: Error) { send(error.message); }"],
      ["b", "const report = (error: Error) => send(error.message);"],
      ["c", 'const A = "KEEP_LIST", report = () => send("x"), B = 2;\ntrack(A + B);'],
      ["d", 'const one = () => send("x");\nconst two = async () => { await one(); };'],
      ["e", 'class Report { go() { return send("x"); } }'],
      ["f", "const all = { send };"],
      ["g", 'const report = () => <p>{send("x")}</p>;'],
      ["h", 'const report = () => { if (typeof window === "undefined") db.on("x", () => {}); else send("x"); };'],
      // the server's connection, that such a function names too
      ["i", 'const report = () => { db.on("x", () => {}); send("x"); };'],
      // what its module does as it loads stays
      ["j", 'import { define } from "../lib/fx";\nconst report = () => { define("x"); send("x"); };'],
      ["k", 'import { later, type Later } from "../lib/fx2";\nconst report = (x: Later) => { later("x"); send("x"); };'],
    ];
    for (const [k, on] of forms) {
      const code = `import { send, track } from "../lib/stats";\nimport { db } from "../lib/db";\n${on}\n`;
      files[`routes/${k}.tsx`] = `${code}export const load = () => db.posts().length;\nexport default () => <p onClick={() => track("KEEP_P${k}")}>x</p>;\n`;
      files[`lib/m_${k}.tsx`] = `${code.replaceAll("KEEP_LIST", "KEEP_MLIST").replaceAll("../lib/", "./")}export const rows = () => db.posts().length;\nexport const View = () => <p onClick={() => track("KEEP_M${k}")}>x</p>;\n`;
      files[`routes/m_${k}.tsx`] = `import { rows, View } from "../lib/m_${k}";\nexport const load = () => rows();\nexport default () => <View />;\n`;
    }
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", ["KEEP_FX", "KEEP_FY", "KEEP_LIST", "KEEP_MLIST", ...forms.flatMap(([k]) => [`KEEP_M${k}`, `KEEP_P${k}`])].sort()]);
  }, 30_000);

  test("a function that names load, and that a line of the page calls, is told as it is, not by its import (#584, #571)", () => {
    const W = 'if (typeof window !== "undefined") ';
    const go = (server: string, k: string) => `const go = (n: number) => { if (n > 5) ${server}; else start("KEEP_${k}"); return 1; };\n`;
    const rows: [string, string][] = [
      ["a", `${go("load()", "a")}${W}go(1);`], ["b", `${go("load()", "b")}go(1);`], ["c", `${go("paths()", "c")}${W}go(1);`], ["d", `function go(n: number) { try { if (n > 5) load(); } catch {} start("KEEP_d"); }\n${W}go(1);`],
      ["e", `${go("load()", "e")}const again = () => go(1);\nfunction more() { again(); }\n${W}more();`], ["f", `${go("load()", "f")}const one = go(1);`], ["g", `class Go { go(n: number) { if (n > 5) load(); else start("KEEP_g"); } }\n${W}new Go().go(1);`],
      // (the line itself names it, and one nothing calls does too)
      ["h", `const go = (n: number) => { if (n > 5) load(); return n; };\nconst one = go(1);\n${W}start("KEEP_h" + one);\nconst later = () => start("later");`],
    ];
    const app = (k: string, on: string) => ({ [`lib/${k}.ts`]: "export const start = (x: string) => { (globalThis as any).got = x; };\nexport const more = 1;\n", [`routes/${k}.tsx`]: `import { start } from "../lib/${k}";\nexport const load = () => ["a"];\nexport const paths = () => [{ id: "a" }];\n${on}\nexport default () => <main>x</main>;\n` });
    const b = built(Object.assign({}, ...rows.map(([k, on]) => app(k, on))));
    const told = rows.map(([k, on]) => `routes/${k}.tsx:${4 + on.split("\n").findIndex((l) => /load\(\)|paths\(\)/.test(l))}: the page uses ${k === "c" ? "paths" : "load"}, which fk does not send to the browser.`);
    expect([told.filter((x) => !b.err.includes(x)), b.err.includes("No matching export")]).toEqual([[], false]);
  });

  test("what the page never comes to goes with its import, which still loads its module; what anything names stays (#584)", () => {
    const out = (code: string, idle: [string, boolean][], loader: "ts" | "js" = "ts") => withoutIdle(code, new Map(idle), loader);
    expect(out('import { a, b as c } from "./x";\nconst f = () => a(c);\nrun();\n', [["a", true], ["c", true], ["f", true]])).toBe('import "./x";\n\nrun();\n');
    expect(out('import d, { a } from "./x";\nconst f = () => a();\nrun(d);\n', [["a", true], ["f", true]])).toBe('import d from "./x";\n\nrun(d);\n');
    expect(out('import {\n  a,\n  b as c,\n} from "./x";\nconst f = () => a();\nrun(c);\n', [["a", true], ["f", true]], "js")).toBe('import { b as c } \n\n\nfrom "./x";\n\nrun(c);\n');
    // the server's module, and what Node has: not loaded
    expect(out('import { db } from "./db";\nimport { readFileSync } from "node:fs";\nconst f = () => db(readFileSync);\nrun();\n', [["db", false], ["f", true]])).toBe("\n\n\nrun();\n");
    // one that a statement names, or that is exported, stays, with its import
    for (const code of ['import { a } from "./x";\nconst f = () => a();\nrun(f);\n', 'import { a } from "./x";\nconst f = () => a();\nexport { f };\n', 'import { a } from "./x";\nconst f = () => a();\nconst g = make(f);\n']) expect(out(code, [["a", true], ["f", true]])).toBe(code);
  });

  test("a statement of the page's whose function uses what load uses too does not go with nothing said (#582)", () => {
    // `total` is exported, and nothing imports it; `quote` is load's
    const read = (on: string) => withoutServerOnly(`import { createCart, start } from "./cart";\nconst cart = createCart();\n${on}\nexport const quote = () => withTax(100);\nexport const label = "x";\n`, [], false, "ts", "lib/cart.ts", new Set(["total", "quote"]), (n) => n === "label", undefined, undefined, (n) => n === "quote");
    for (const [has, by] of [
      ["const withTax = (n: number) => n * 2;\nexport const total = () => withTax(cart.sum);", "withTax (by total)"],
      ["const TAX = 2, withTax = (n: number) => n * TAX;\nexport const total = () => cart.sum * TAX;", "TAX (by total)"],
      ["const withTax = (n: number) => n * 2;\nexport function total() { return start(cart.sum * withTax(1)); }", "withTax (by total)"],
    ] as const)
      expect(() => read(`${has}\nstart(total());`)).toThrow(`lib/cart.ts:5: this statement uses ${by}, which only the server's code uses (load, or a server function), and cart, which nothing else of the page's does: fk cannot tell which of the two it is for`);
    // for the browser, or with nothing `load` uses, it runs; without `cart` too, `start` may be for either
    const app = (total: string, on: string, quote: string) => built({
      "lib/make.ts": 'export const make = (n: number) => ({ n: n + Math.random() });\nexport const start = (n: number) => console.log("KEEP_START", n);\n',
      "lib/cart.ts": `import { make, start } from "./make";\nconst cart = make(1);\nconst withTax = (n: number) => n * 2;\nexport const total = () => ${total};\n${on}\nexport const quote = () => ${quote};\nexport const label = "x";\n`,
      "routes/index.tsx": 'import { label, quote } from "../lib/cart";\nexport const load = () => quote();\nexport default () => <p>{label}</p>;\n',
    });
    for (const [total, on, quote] of [["withTax(cart.n)", 'if (typeof window !== "undefined") start(total());', "withTax(100)"], ["withTax(cart.n)", "start(total());", "100"]] as const) expect([total, on, app(total, on, quote).marks]).toEqual([total, on, ["KEEP_START"]]);
    for (const total of ["withTax(cart.n)", "withTax(20)"]) expect([total, app(total, "start(total());", "withTax(100)").err.includes("lib/cart.ts:5: this statement uses")]).toEqual([total, true]);
  });

  test("a key the app's code changes does not say the side, in a module either (#591)", () => {
    const files: Record<string, string> = { "lib/db.ts": 'export const db = { all: () => ["SECRET_DB"], on: (...a: any[]) => a };\n', "lib/track.ts": "export const track = (...a: any[]) => void ((globalThis as any).seen ??= []).push(a);\n" };
    const want: string[] = [];
    /** `its`: at the end of the object's module; `third`: a module's that the page loads; `own`: in the module that asks */
    const row = (k: string, changes: boolean, { its = "", third = "", own = "" }) => {
      // (a key of its own: what one row's code writes to says nothing of another's)
      const key = `server_${k}`;
      [its, third, own] = [its, third, own].map((c) => c.replaceAll("KEY", key)) as [string, string, string];
      files[`lib/env_${k}.ts`] = `export const env: any = { ${key}: typeof window === "undefined", n: 1, set(k: string, v: any) { this[k] = v; } };\nexport const other: any = { ${key}: 1 };\n${its}\n`;
      files[`lib/third_${k}.ts`] = `import { env, other } from "./env_${k}";\nimport * as all from "./env_${k}";\n${third}\nexport const init = (x: any) => { x.${changes ? key : "n"} = true; };\n`;
      files[`lib/m_${k}.ts`] = `import { init } from "./third_${k}";\nimport { db } from "./db";\nimport { env } from "./env_${k}";\nimport { track } from "./track";\n${own}\nif (env.${key}) track("KEEP_YES_${k}"); else track("KEEP_NO_${k}");\nexport const all = () => [db.all(), init];\nexport const title = "page";\n`;
      files[`routes/${k}.tsx`] = `import "../lib/third_${k}";\nimport { all, title } from "../lib/m_${k}";\nexport const load = () => all();\nexport default () => <p>{title}</p>;\n`;
      want.push(...(changes ? [`KEEP_YES_${k}`] : []), `KEEP_NO_${k}`);
    };
    row("a", true, { own: "init(env);" });
    row("b", true, { own: "Object.assign(env, { n: 2, KEY: true });" });
    row("c", true, { own: 'env.set("KEY", true);' });
    row("d", true, { own: "[env.KEY] = [true];" });
    row("e", true, { own: "for (env.KEY of [true]);" });
    row("f", true, { third: "env.KEY = true;" });
    row("g", true, { third: "all.env.KEY = true;" });
    row("h", true, { third: 'Object.defineProperty(env, "KEY", { value: true });' });
    row("i", true, { its: "export const config = env;", own: `import { config } from "./env_i";\nconfig.KEY = true;` });
    row("j", true, { third: "const e = env;\ne.KEY = true;" });
    row("k", true, { own: "const merge = (to: any, from: any) => { for (const k in from) to[k] = from[k]; };\nmerge(env, { n: 2, KEY: true });" });
    row("l", true, { its: "env.put = function (o: any) { Object.assign(this, o); };", own: "env.put({ KEY: true });" });
    // another key, another object's of that name, or one only read: it says it, as before
    row("o", false, {});
    row("p", false, { own: "init(env);" });
    row("q", false, { third: "other.KEY = 2;\nclass Box { KEY = 1; go() { this.KEY = 2; } }\nnew Box().go();", own: "init(env);" });
    row("r", false, { third: "Object.assign(other, env, { KEY: 3 });", own: 'env.set("n", 2);' });
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", want.sort()]);
  }, 30_000);

  test("the side asked inside a function, or by globalThis, takes the server's part out too (#589)", () => {
    const Q = 'typeof window === "undefined"', IF = 'if (isServer) db.on("x"); else start("p");';
    const inside = (body: string) => `function setup() {\n  ${body}\n}\nsetup();`;
    /** what a page does with a code, and whether it names the connection */
    const runs = (code: string): [string, boolean] => {
      const got: string[] = [];
      const js = new Bun.Transpiler({ loader: "ts" }).transformSync(code).replace(/^export const load\b.*$/gm, "").replace(/^import .*$/gm, "");
      const page: Record<string, unknown> = { document: {} };
      page.window = page;
      new Function("window", "globalThis", "start", "db", js)(page, page, (...x: unknown[]) => void got.push(JSON.stringify(x)), { on: () => got.push("db"), all: () => 0 });
      return [got.join(), /\bdb\b/.test(js)];
    };
    const away = [
      ...[`const isServer = ${Q};\n  ${IF}`, `const isBrowser = typeof window !== "undefined", isServer = !isBrowser;\n  ${IF}`, `let isServer = ${Q};\n  ${IF}`, `const isServer = ${Q} && Date.now() > 0;\n  ${IF}`, `const side = ${Q} ? "server" : "page";\n  if (side === "server") db.on("x"); else start(side);`, `const isServer = ${Q};\n  if (!isServer) return start("p");\n  db.on("x");`],
      // the name is a parameter's, a key's, a text's, or another block's too
      ...[`const isServer = ${Q};\n  [true, false].forEach((isServer) => { if (isServer) start("a"); else start("b"); });\n  ${IF}`, `const isServer = ${Q};\n  start({ isServer, k: { isServer: 1 } }.k.isServer, { isServer }, "isServer", \`\${isServer} isServer\`);\n  ${IF}`, `{ const isServer = ${Q}; ${IF} }\n  { const isServer = "own"; start(isServer); }`, `const isServer = ${Q};\n  const g = (a, isServer = ${Q}, c = isServer) => [a, isServer, c];\n  start(g(1, 5), g(1), isServer);\n  ${IF}`, `const { a, isServer = ${Q}, b = isServer } = { isServer: 9 };\n  start(b);`, `const isServer = ${Q};\n  { let isServer = ${Q}; isServer = 3; start(isServer); }\n  ${IF}`],
      ...["!globalThis.window", "globalThis.window === undefined", "globalThis.document == null", 'typeof globalThis.window === "undefined"', '!("window" in globalThis)'].flatMap((q) => [`if (${q}) db.on("x"); else start("p");`, `return ${q} ? db.on("x") : start("p");`, `const isServer = ${q};\n  ${IF}`]),
      `if (globalThis.window) start("p"); else db.on("x");`, `globalThis.window && start("p");\n  !globalThis.window && db.on("x");`,
    ].map(inside);
    away.push(`const env = { isServer: ${Q}, n: 1 };\n${inside(`const { isServer, n } = env;\n  start(n);\n  ${IF}`)}`, `const env = { server: ${Q}, n: 1 };\nconst { server: isServer, n } = env;\nstart(n);\n${IF}`, `const { isServer } = { isServer: ${Q} };\n${IF}`, `let isServer = ${Q};\n${inside(IF)}`, `const isServer = "mine";\n${inside(`const isServer = ${Q};\n  ${IF}`)}\nstart(isServer);`);
    // (by an object in another)
    away.push(...[`const { isServer, n } = env.side;\n  start(n);\n  ${IF}`, 'if (env["side"].isServer) db.on("x"); else start("p");'].map((body) => `const env = { side: { isServer: ${Q}, n: 1 } };\n${inside(body)}`));
    // what cannot be told is as it was
    const stays = [
      ...["isServer = true;", "[isServer] = [true];", "({ isServer } = { isServer: true });", "for (isServer of [true]) start(1);", "(() => { isServer = true; })();"].map((w) => inside(`let isServer = ${Q};\n  ${w}\n  ${IF}`)),
      ...["isServer = true;", "[isServer] = [true];", "for (isServer of [true]) start(1);"].map((w) => `let isServer = ${Q};\n${w}\n${inside(IF)}`),
      `const env = { isServer: ${Q} };\nenv.isServer = true;\nconst { isServer } = env;\n${inside(IF)}`, `const env = { side: { isServer: ${Q} } };\nenv.side.isServer = true;\n${inside(`const { isServer } = env.side;\n  ${IF}`)}`, inside('const w = globalThis.window;\n  if (w === globalThis.window) db.on(1);\n  start(typeof w, (globalThis.window || 1) === w, globalThis.window?.k);'), 'function setup(globalThis) {\n  if (!globalThis.window) db.on("x"); else start("p");\n}\nsetup({});', 'function setup(window) {\n  const isServer = typeof window === "undefined";\n  if (isServer) db.on("x"); else start("p");\n}\nsetup();',
    ];
    for (const [rows, names] of [[away, false], [stays, true]] as const)
      for (const on of rows) {
        const code = `import { db, start } from "./x";\n${on}\nexport const load = () => db.all();\n`;
        const page = forPage(withoutServerOnly(code, [], true, "ts", "routes/x.ts"), "ts");
        expect([on, ...runs(page), page.includes("$fk_")]).toEqual([on, runs(code)[0], names, false]);
      }
  });

  test("what a .js module imports and names nowhere still loads, beside an export only load uses (#590)", () => {
    const V = 'export const all = () => db.all();\nexport const view = () => "x";\n', DB = 'import { db } from "./db.js";\n';
    /** a module's code, and whether what it imports is in the page (`E`), and the connection (`S`) */
    const forms: Record<string, [string, string]> = {
      a: [`${DB}import { define } from "./EL.js";\n${V}`, "E"], b: [`${DB}import define from "./EL.js";\n${V}`, "E"], c: [`${DB}import * as el from "./EL.js";\n${V}`, "E"], d: [`${DB}${V}import { define, other } from "./EL.js";\n`, "E"], e: [`${DB}import { define } from "./EL.js";\n${V}export { define };\n`, "E"],
      // only `load` names it, or the server's code does elsewhere; what only a server has
      f: [`${DB}import { define } from "./EL.js";\nexport const all = () => (define(), db.all());\nexport const view = () => "x";\n`, ""], g: [`${DB}import { define } from "./EL.js";\nimport { again } from "./again.js";\nexport const all = () => again();\nexport const view = () => "x";\n`, "E"], h: [`${DB}import { readFileSync } from "node:fs";\nimport { define } from "./EL.js";\n${V}`, "E"],
    };
    const files: Record<string, string> = { "lib/db.js": 'export const db = { all: () => ["SECRET_1"], n: ((globalThis).got = "SECRET_2") };\n', "lib/again.js": `${DB}export const again = () => db.all();\n` };
    const want: string[] = [];
    for (const [k, [on, is]] of Object.entries(forms))
      for (const ext of ["js", "jsx", "ts"]) {
        const n = `${k}_${ext}`;
        files[`lib/el_${n}.js`] = `globalThis.el_${n} = "KEEP_${n}";\nexport const define = () => 1;\nexport const other = 2;\nexport default define;\n`;
        files[`lib/m_${n}.${ext}`] = on.replace("EL", `el_${n}`);
        files[`routes/${n}.tsx`] = `import { all, view } from "../lib/m_${n}.${ext}";\nexport const load = () => all();\nexport default () => <p>{view()}</p>;\n`;
        // (TypeScript drops an import that nothing names)
        if (is === "E" && (ext !== "ts" || k === "e")) want.push(`KEEP_${n}`);
      }
    // (and in one with nothing of `load`'s that asks which side it is on)
    for (const [k, on] of [["w", 'if (typeof window === "undefined") db.all();'], ["v", 'const isServer = typeof window === "undefined";\nif (isServer) db.all();']]) {
      files[`lib/el_${k}.js`] = `globalThis.el_${k} = "KEEP_${k}";\nexport const define = () => 1;\n`;
      files[`lib/m_${k}.js`] = `${DB}import { define } from "./el_${k}.js";\n${on}\nexport const view = () => "x";\n`;
      files[`routes/${k}.tsx`] = `import { view } from "../lib/m_${k}.js";\nexport default () => <p>{view()}</p>;\n`;
      want.push(`KEEP_${k}`);
    }
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", want.sort()]);
  }, 30_000);

  test("a forgotten import loads its module, and no more: not the connection what it names uses (#590)", () => {
    const T = 'export const title = "Posts";\n', ALL = "export const all = () => again();\n", AG = 'import { again } from "./again.js";\n';
    /** a module's code, and whether the module it imports for nothing loads (`E`) and has the connection (`S`), in JavaScript; in TypeScript */
    const forms: Record<string, [string, string, string]> = {
      a: [`${AG}import { close } from "./DB.js";\n${ALL}${T}`, "E", ""],
      b: [`import { db } from "./DB.js";\nimport { close } from "./DB.js";\nexport const all = () => db.all();\n${T}`, "E", ""],
      c: [`${AG}import { close as end } from "./index_DB.js";\n${ALL}${T}`, "E", ""],
      d: [`${AG}import { close } from "./star_DB.js";\n${ALL}${T}`, "E", ""],
      e: [`${AG}import { close, tag } from "./DB.js";\n${ALL}export const title = "Posts" + tag;\n`, "E", "E"],
      f: [`${AG}import { close } from "./DB.js";\n${ALL}${T}export { close };\n`, "E", "E"],
      // in a module with nothing of the server's
      g: [`import { close } from "./DB.js";\nexport const all = () => [title];\n${T}`, "E", ""],
      h: [`import * as all_ from "./DB.js";\nexport const all = () => [];\n${T}`, "E", ""],
      i: [`import { close } from "./index_DB.js";\nexport const all = () => [];\n${T}`, "E", ""],
      // the page names it
      j: [`${AG}import { close } from "./DB.js";\n${ALL}export const title = "Posts" + close.name;\n`, "ES", "ES"],
    };
    const files: Record<string, string> = { "lib/driver.js": "export const connect = (u) => ({ u, all: () => [u], end() {} });\n" };
    const want: string[] = [];
    for (const [k, [on, js, ts]] of Object.entries(forms))
      for (const ext of ["js", "jsx", "ts"]) {
        const n = `${k}_${ext}`;
        files[`lib/db_${n}.js`] = `import { connect } from "./driver.js";\nglobalThis.db_${n} = "KEEP_${n}";\nexport const db = connect("SECRET_${n}");\nexport const close = () => db.end();\nexport const tag = "tag";\n`;
        files[`lib/index_db_${n}.js`] = `export { close, tag } from "./db_${n}.js";\n`;
        files[`lib/star_db_${n}.js`] = `export * from "./db_${n}.js";\n`;
        files[`lib/again_${n}.js`] = `import { db } from "./db_${n}.js";\nexport const again = () => db.all();\n`;
        files[`lib/m_${n}.${ext}`] = on.replaceAll("again.js", `again_${n}.js`).replaceAll("DB", `db_${n}`);
        files[`routes/${n}.tsx`] = `import { all, title } from "../lib/m_${n}.${ext}";\nexport const load = () => all();\nexport default () => <p>{title}</p>;\n`;
        const is = ext === "ts" ? ts : js;
        if (is.includes("E")) want.push(`KEEP_${n}`);
        if (is.includes("S")) want.push(`SECRET_${n}`);
      }
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", want.sort()]);
  }, 30_000);

  test("an export nothing imports takes no statement of the page's with it, in a module or in a route (#587)", () => {
    const K = 'import { keysOf } from "./keys";\n';
    const files: Record<string, string> = { "lib/keys.ts": 'export const keysOf = (k: string): any => ({ k: k + Math.random(), on: (e: string) => void ((globalThis as any).heard = e), pause() {}, group: (g: string) => keysOf(k + g) });\n' };
    const forms: Record<string, string> = {
      a: 'const keys = keysOf("KEEP_A");\nkeys.on("KEEP_ON_A");\nexport const pause = () => keys.pause();',
      b: 'const keys = keysOf("KEEP_B");\nconst setup = () => keys.on("KEEP_ON_B");\nsetup();\nexport const pause = () => keys.pause();',
      c: 'const keys = keysOf("KEEP_C");\nif (typeof window !== "undefined") keys.on("KEEP_ON_C");\nexport function pause() { keys.pause(); }',
      d: 'const keys = keysOf("KEEP_D"), menu = keys.group("m");\nmenu.on("KEEP_ON_D");\nexport const pause = () => keys.pause(), stop = () => menu.pause();',
      // no statement names it: it goes with the export, as before
      e: 'const keys = keysOf("SECRET_E");\nexport const pause = () => keys.pause();\nconsole.log("KEEP_ON_E");',
      // the server's: `load` uses it too, or a page never runs what names it
      f: 'const db = keysOf("SECRET_F");\ndb.on("SECRET_ON");\nexport const pause = () => db.pause();\nexport const LOAD = () => String(db.k);\nconsole.log("KEEP_ON_F");',
      g: 'const db = keysOf("SECRET_G"), posts = db.group("p");\nposts.on("SECRET_ON2");\nexport const pause = () => posts.pause();\nexport const LOAD = () => String(db.k);\nconsole.log("KEEP_ON_G");',
      h: 'const db = keysOf("SECRET_H");\nif (typeof window === "undefined") db.on("SECRET_ON3");\nexport const pause = () => db.pause();\nconsole.log("KEEP_ON_H");',
    };
    for (const [k, on] of Object.entries(forms)) {
      const load = on.includes("LOAD");
      files[`routes/${k}.tsx`] = `${K.replace("./", "../lib/")}${on.replace("LOAD", "load")}\nexport default () => <p>x</p>;\n`;
      files[`lib/m_${k}.ts`] = `${K}${on.replace("LOAD", "rows").replace(/(KEEP|SECRET)_/g, "$1_M")}\nexport const title = "x";\n`;
      files[`routes/m_${k}.tsx`] = `import { ${load ? "rows, " : ""}title } from "../lib/m_${k}";\n${load ? "export const load = () => rows();\n" : ""}export default () => <p>{title}</p>;\n`;
    }
    const b = built(files);
    const keeps = Object.values(forms).flatMap((on) => on.match(/KEEP_\w+/g)!);
    expect([b.err, b.marks]).toEqual(["", [...keeps, ...keeps.map((k) => k.replace("KEEP_", "KEEP_M"))].sort()]);
  }, 30_000);

  test("what is made from what only an unused export names is the page's (#582)", () => {
    const menu = (k: string, on: string, more = "") => ({
      [`lib/${k}.ts`]: `import { connect } from "./connect";\nimport { start } from "./start";\nconst keys = connect("KEEP_${k}");\n${on}\nexport const pause = () => keys.posts();\n${more}export const label = "Ctrl K";\n`,
      [`routes/${k}.tsx`]: `import { label } from "../lib/${k}";\nexport default () => <main>{label}</main>;\n`,
    });
    const b = built({
      "lib/start.ts": "export const start = (...x: any) => ((globalThis as any).got = x);\n",
      ...menu("a", 'const menu = keys.on("KEEP_a1", () => {});\nstart(menu);'),
      ...menu("b", 'const n = keys.max;\nstart("KEEP_b1", n);'),
      ...menu("c", "const { max } = keys;\nstart(max);"),
      ...menu("d", 'const menu = keys.on("KEEP_d1", () => {});\nif (typeof window !== "undefined") start(menu);'),
      ...menu("e", 'const menu = keys.on("KEEP_e1", () => {});\nexport const open = () => start(menu, "KEEP_e2");\nopen();'),
      ...menu("f", 'const n = start("KEEP_f1");\nconst on = (x: any) => keys.on(x, () => {});\non(n);'),
      // (an export of its own that a statement calls, and the unused one too)
      ...menu("g", 'export const open = () => keys.on("KEEP_g1", () => {});\nopen();', "export const again = () => open();\n"),
      // (load uses what it is made from: it is the server's)
      "lib/h.ts": 'import { connect } from "./connect";\nconst db = connect("SECRET_h");\nconst posts = db.on("SECRET_h1", () => {});\nposts();\nexport const unused = () => posts();\nexport const all = () => db.posts();\nexport const title = "KEEP_h";\n',
      "routes/h.tsx": 'import { all, title } from "../lib/h";\nexport const load = () => all();\nexport default () => <main>{title}</main>;\n',
    });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_a", "KEEP_a1", "KEEP_b", "KEEP_b1", "KEEP_c", "KEEP_d", "KEEP_d1", "KEEP_e", "KEEP_e1", "KEEP_e2", "KEEP_f", "KEEP_f1", "KEEP_g", "KEEP_g1", "KEEP_h"]]);
  }, 30_000);

  test("in a module, an export only a statement of its own names is the server's when it is made from it (#582)", () => {
    const module = (k: string, on: string, db = "const db") => ({ [`lib/${k}.ts`]: `import { connect } from "./connect";\nimport { start } from "./start";\n${db} = connect("SECRET_${k}");\n${on}\nexport const all = () => db.posts();\nexport const title = "KEEP_${k}";\nstart("KEEP_s${k}");\n`, [`routes/${k}.tsx`]: `import { all, title } from "../lib/${k}";\nexport const load = () => all();\nexport default () => <main>{title}</main>;\n` });
    const lib = { "lib/start.ts": "export const start = (...x: any) => ((globalThis as any).got = x);\n" };
    const forms = {
      a: 'const posts = db.on("SECRET_x", () => {});\nposts();',
      b: 'export const posts = db.on("SECRET_x", () => {});\nposts();',
      c: "export const reload = () => db.posts();\nreload();",
      d: "export const reload = () => db.posts();\nexport const again = () => reload();\nsetInterval(again, 1000);",
      e: 'const isServer = typeof window === "undefined";\nconst off = isServer ? db.posts() : start("KEEP_e2");\nstart(off);',
    };
    const b = built({ ...lib, ...Object.assign({}, ...Object.entries(forms).map(([k, on]) => module(k, on))), ...module("f", forms.b, "export const db") });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_a", "KEEP_b", "KEEP_c", "KEEP_d", "KEEP_e", "KEEP_e2", "KEEP_f", "KEEP_sa", "KEEP_sb", "KEEP_sc", "KEEP_sd", "KEEP_se", "KEEP_sf"]]);
  }, 30_000);

  test("a secret both sides use has its warning, though a statement's part for the server is not in the page's code (#569)", () => {
    const [E, P, T] = ['client.on("KEEP_G")', 'client.on("b")', 'typeof window === "undefined"'];
    const Q = `const isServer = ${T};\n`;
    const body = (on: string) => `const client = connect("postgres://app:SECRET_K@db.internal/app");\nconst up = (s: string) => client.on(s);\n${on}\n`;
    const names = "abcdefghijklmnopqrstuvwxyz";
    const warned = (all: string[]) => {
      const files = all.flatMap((on, i): [string, string][] => [
        [`lib/m${names[i]}.ts`, `import { connect } from "./connect";\n${body(on)}export const log = () => client.on("KEEP_G");\nexport const last = () => client.posts();\n`],
        [`routes/m${names[i]}.tsx`, `import { last, log } from "../lib/m${names[i]}";\nexport const load = () => last();\nexport default () => <p onClick={() => log()}>Logs</p>;\n`],
        [`routes/r${names[i]}.tsx`, `import { connect } from "../lib/connect";\n${body(on)}export const load = () => client.posts();\nexport default () => <p onClick={() => client.on("KEEP_G")}>Logs</p>;\n`],
      ]);
      const b = built({ "lib/connect.ts": "export const connect = (k: any) => ({ k, on: (n: string) => n, posts: () => [1] });\n", ...Object.fromEntries(files) });
      expect(b.code).toBe(0);
      const said = new Set([...b.err.matchAll(/(?:routes|lib)\/(\w+)\.tsx?: a value that looks like a secret.*?\(line 2\)$/gm)].map((m) => m[1]));
      return all.map((on, i) => [on, said.has(`m${names[i]}`), said.has(`r${names[i]}`)]);
    };
    const both = [
      `if (${T}) ${E};\nelse ${P};`,
      `if (typeof window !== "undefined") ${P};\nelse ${E};`,
      `${T} ? ${E} : ${P};`,
      `const off = ${T} ? ${E} : ${P};`,
      `if (typeof document === "undefined") { ${E}; } else { ${P}; }`,
      `if ("undefined" === typeof window) ${E};\nelse ${P};`,
      `${Q}if (${T} || isServer) ${E};\nelse ${P};`,
      `${Q}if (isServer) ${E};\nelse if (typeof window !== "undefined") ${P};`,
      `${Q}if (isServer) ${E};\nelse ${P};`,
      // (through a function on one side)
      `if (${T}) ${E};\nelse up("b");`,
      `if (${T}) up("a");\nelse ${P};`,
    ];
    expect(warned(both)).toEqual(both.map((on) => [on, true, true]));
    // what one side only uses has none, as its code says whose it is
    const one = [`if (${T}) console.log("a");\nelse ${P};`, `if (${T}) ${E};\nelse console.log("b");`, `${Q}if (isServer) ${E};\nelse console.log("b");`, `if (typeof window !== "undefined") ${P};\nif (${T}) ${E};`];
    expect(warned(one)).toEqual(one.map((on) => [on, false, false]));
  }, 30_000);

  test("a secret Bun writes another way, and one another module holds, have their warning (#543)", () => {
    const G = "\nexport const load = () => (globalThis as any).db.posts().length;\nexport default () => <p>KEEP_G</p>;\n";
    const db = (key: string) => `(globalThis as any).db ??= connect(${key});`;
    const I = 'import { KEY } from "../lib/config";\n';
    const POOL = 'import { pool } from "../lib/pool";\n';
    const lib = { "lib/connect.ts": "export const connect = (k: any) => ({ k, on: (n: string) => n, posts: () => [1] });\n" };
    const warned = (files: Record<string, string>) => {
      const b = built({ ...lib, ...files });
      expect([b.code, b.marks]).toEqual([0, expect.arrayContaining(["KEEP_G"])]);
      return [...b.err.matchAll(/((?:routes|lib)\/\w+)\.tsx?: a value that looks like a secret.*?(\(line \d+\))?$/gm)].map((m) => `${m[1]} ${m[2]}`).sort();
    };
    const HOST = 'const HOST = "db.internal", N = 42;\n';
    expect(
      warned({
        "routes/a.tsx": C + HOST + db("`postgres://app:SECRET_K@${HOST}/app`") + G,
        "routes/b.tsx": C + HOST + db("{ password: `SECRET_P-${N}` }") + G,
        "routes/c.tsx": C + HOST + db('{ password: "SECRET_P🔑" }') + G,
        "routes/d.tsx": C + HOST + db("{ password: `${N}-SECRET_P` }") + G,
        // on the server only, or in the browser only: none
        "routes/e.tsx": C + HOST + 'if (typeof window === "undefined") ' + db("`postgres://app:SECRET_K@${HOST}/app`") + G,
        "routes/f.tsx": C + HOST + 'if (typeof window !== "undefined") ' + db("{ password: `SECRET_P-${N}` }") + G,
        // what only the server's side calls
        "routes/g.tsx": C + `function open() { ${db(`"${KEY}"`)} }\nif (typeof window === "undefined") open();` + G,
        // a test for the browser beside it does not make it the browser's
        "routes/h.tsx": C + `function go() {\n  if (typeof window !== "undefined") (globalThis as any).x = 1;\n  ${db(`"${KEY}"`)}\n}\ngo();` + G,
        "routes/i.tsx": C + `if (typeof(navigator) === "undefined") ${db(`"${KEY}"`)}` + G,
      }),
    ).toEqual(["routes/a (line 3)", "routes/b (line 3)", "routes/c (line 3)", "routes/d (line 3)", "routes/h (line 4)", "routes/i (line 2)"]);

    // another module's: named by what runs as the page loads, or by a function that calls
    const config = { "lib/config.ts": `const K = "${KEY}";\nexport { K as KEY };\n` };
    const pool = { "lib/pool.ts": `import { connect } from "./connect";\nexport const pool = connect("${KEY}");\n` };
    expect(warned({ ...config, "routes/a.tsx": I + C + db("KEY") + G })).toEqual(["lib/config (line 1)"]);
    expect(warned({ ...config, "routes/a.tsx": 'import * as config from "../lib/config";\n' + C + `const open = () => { ${db("config.KEY")} };\nopen();` + G })).toEqual(["lib/config (line 1)"]);
    expect(warned({ ...pool, "routes/a.tsx": POOL + 'pool.on("x");' + G })).toEqual(["lib/pool (line 2)"]);
    // a component's is the app's to send; the browser's has none
    expect(warned({ ...config, "routes/a.tsx": I + "export default () => <p title={KEY}>KEEP_G</p>;\n" })).toEqual([]);
    expect(warned({ ...config, "routes/a.tsx": I + C + 'if (typeof window !== "undefined") ' + db("KEY") + G })).toEqual([]);
    expect(warned({ ...config, "routes/a.tsx": I + C + `(globalThis as any).a = typeof(window) === "undefined" ? null : connect(KEY);` + G })).toEqual([]);
  }, 60_000);

  test("statements with an else, or a do's while, run as they are written (#547)", () => {
    const run = (code: string, on: boolean) => {
      const ran: string[] = [];
      const f = (n: string) => () => (ran.push(n), true);
      new Function("a", "b", "c", "on", "window", new Bun.Transpiler({ loader: "ts" }).transformSync(code))(f("a"), f("b"), f("c"), on, {});
      return ran.join("");
    };
    let n = 0;
    for (const t of ['typeof window === "undefined"', 'typeof window !== "undefined"'])
      for (const code of [
        `if (${t}) a(); else b();`,
        `if (${t}) a();\nelse b();`,
        `if (${t}) a(); // else\nelse b();`,
        `if (${t}) a()\nelse b()\nc()`,
        `if (${t}) a(); else if (on) b(); else c();`,
        `if (${t}) ; else b();`,
        `x: if (${t}) a(); else b();`,
        `for (const i of [1, 2]) if (${t}) a(); else b();`,
        `let n = 0; while (n++ < 2) if (${t}) a(); else b();`,
        `let n = 0; do a(); while (${t} && n++ < 2);`,
        `let n = 0; do a(); while (n++ < 1) if (${t}) b(); else c();`,
        `if (on) if (${t}) a(); else b();`,
        `if (on) for (const i of [1]) if (${t}) a(); else b();`,
        `if (on) a(); else if (${t}) b(); else c();`,
        `if (on) a(); else b(); if (${t}) c();`,
        `if (on) { if (${t}) a(); else b(); }`,
        `if (${t}) { a(); }\nelse { b(); }`,
        `if (on)\n  var x = ${t} ? a() : b();\nelse\n  var x = c();`,
      ])
        for (const on of [true, false]) expect([code, on, run(forPage(code, "ts"), on)]).toEqual([code, on, run(code, on)]), n++;
    expect(n).toBe(72);

    // what only the server names goes from both sides of an else
    const b = built({ "routes/index.tsx": C + `const db = connect("${KEY}");\nif (db) db.on("x", () => {}); else db.on("y", () => {});\nexport const load = () => db.posts().length;\nexport default () => <p>KEEP_E</p>;\n` });
    expect([b.err, b.marks]).toEqual(["", ["KEEP_E"]]);
  }, 30_000);

  test("what looks like a secret: a URL with a password, a long random text, one called so; not a word, a path, a public key, a date", () => {
    for (const [text, name] of [[KEY, ""], ["sk_live_51H8abcdefGHIJ", ""], ["hunter2", "password"], ["abcdef", "apiKey"], ["hunter2", "pass"], ["hunter2", "SMTP_PASS"], ["hunter2", "dbPass"], ["hunter2", "key"], ["0123456789abcdef0123", "x"]] as const) expect([text, looksSecret(text, name)]).toEqual([text, true]);
    for (const [text, name] of [["chat", ""], ["pt-BR", "locale"], ["https://acme.com/a1b2c3d4e5f6", "url"], ["./chunks/a1b2c3d4e5f6g7", "path"], ["pk_live_51H8abcdefGHIJ", "key"], ["2026-12-28T10:00:00Z", "at"], ["G-ABC1234567", "id"], ["two words 1234567890 here", "token"], ["north-east", "compass"], ["id", "key"]] as const) expect([text, looksSecret(text, name)]).toEqual([text, false]);
  });

  test("a page or a layout in a .ts or .js file: its load, and what only that uses, is not sent; a load beside the pages is a function as any other (#635)", () => {
    const V = "export const View = (p: { data?: number; children?: unknown }) => <p>{p.data}{p.children}</p>;\nexport default View;\n";
    /** the page's code, with `X` its name */
    const pages: Record<string, string> = {
      a: 'import { db } from "../lib/db_X";\nexport { default } from "../lib/view";\nexport const load = () => db.posts().length;\n',
      b: 'import { db } from "../lib/db_X";\nimport { View } from "../lib/view";\nexport async function load() { return db.posts().length; }\nexport default View;\n',
      c: 'import { connect } from "../lib/connect";\nexport { View as default } from "../lib/view";\nconst db = connect("SECRET_X");\nconst load = () => db.posts().length;\nexport { load };\n',
      // what the page's own code does stays
      d: 'import { db } from "../lib/db_X";\nexport { default } from "../lib/view";\nexport const load = () => db.posts().length;\nif (typeof window !== "undefined") document.title = "KEEP_X";\n',
    };
    const files: Record<string, string> = { "lib/view.tsx": V };
    const want: string[] = [];
    for (const [k, on] of Object.entries(pages))
      for (const ext of ["ts", "js", "tsx"]) {
        const n = `${k}_${ext}`;
        files[`lib/db_${n}.ts`] = `import { connect } from "./connect";\nexport const db = connect("SECRET_${n}");\n`;
        files[`routes/${n}.${ext}`] = on.replaceAll("X", n);
        if (k === "d") want.push(`KEEP_${n}`);
      }
    files["lib/db_layout.ts"] = 'import { connect } from "./connect";\nexport const db = connect("SECRET_layout");\n';
    files["routes/in/layout.ts"] = pages.a!.replaceAll("X", "layout").replaceAll("../lib", "../../lib");
    files["routes/in/index.tsx"] = "export default () => <p>KEEP_in</p>;\n";
    // not a page's: a name with a `_` first
    files["routes/_get.ts"] = 'export const load = () => "KEEP_get";\n';
    files["routes/_view.tsx"] = 'export const load = () => <b>KEEP_view</b>;\n';
    files["routes/_lib/get.ts"] = 'export const load = () => "KEEP_lib";\nexport default load;\n';
    files["routes/helped.tsx"] = 'import { load as get } from "./_get";\nimport { load as view } from "./_view";\nimport { load as more } from "./_lib/get";\nexport default () => <button onClick={() => alert(get() + more())}>{view()}</button>;\n';
    want.push("KEEP_in", "KEEP_get", "KEEP_view", "KEEP_lib");
    const b = built(files);
    expect([b.err, b.marks]).toEqual(["", want.sort()]);
  }, 30_000);

  test("a private key the page's own code uses stops the build, naming the file and who imports it, and leaves nothing; its mention is no key", () => {
    const pem = `-----BEGIN PRIVATE KEY-----\n${"A".repeat(64)}\n-----END PRIVATE KEY-----\n`;
    const files = { "keys/a.pem": pem, "lib/k.ts": 'import key from "../keys/a.pem" with { type: "text" };\nexport const size = () => key.length;\n', "routes/index.tsx": 'import { size } from "../lib/k";\nexport default () => <p>{size()}</p>;\n' };
    const b = built(files);
    expect([b.code, b.left]).toEqual([1, false]);
    expect(b.err).toContain("keys/a.pem: a private key is in the browser's code, by lib/k.ts: anyone could read it. fk expected it in code only the server uses");
    expect(built({ ...files, "routes/index.tsx": 'import { size } from "../lib/k";\nexport const load = () => size();\nexport default () => <p>-----BEGIN PRIVATE KEY----- KEEP_1</p>;\n' }).marks).toEqual(["KEEP_1"]);
  }, 30_000);
});
