// Server functions at build time (src/build/server-fns.ts): what the plugin finds
// in a module, what the server's and the browser's builds get of it, and the
// misuses it refuses. Their runtime is in routes.test.ts, an app end to end in
// cli-routes.test.ts.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { browserSide, checkLocals, fileId, findServerCalls, leftover, mask, serverFiles, serverName, serverSide } from "../src/build/server-fns";

const MODULE = `import { error, server } from "fk/routes";
import { db } from "./db";
// a comment: server( is not a call here
const note = "server(", re = /\\)server\\(/;
export const like = server(async (slug: string): Promise<{ n: number }> => {
  const s = \`) } \${slug} \\\` (\`;
  if (/[)]/.test(s)) throw error({ code: "PAREN" }, 400);
  return { n: await db.like(slug) };
});
const quiet = server<[string], void>(async (id) => {
  await db.forget(id);
});
export default function Like() {
  return <button title="server(" onClick={() => like("a")}>don't {"server("}</button>;
}
`;

const ids = (m: string) => findServerCalls(mask(m), "server", "a.tsx").map((c) => c.name);

describe("finding server functions", () => {
  test("`const name = server(…)` at the top level, exported or not, with type arguments; strings, comments, regexes and JSX are not code", () => {
    expect(ids(MODULE)).toEqual(["like", "quiet"]);
    const masked = mask(MODULE);
    expect(masked.length).toBe(MODULE.length);
    expect(masked.split("\n").length).toBe(MODULE.split("\n").length);
    expect(masked).not.toContain("a comment");
    expect(masked).not.toContain("don't");
  });

  test("a `/` after a postfix `++` or `--` is a division, not a regex: the code after it on its line is still code", () => {
    for (const code of ["let i = 0; const half = i++ / 2; export const load = () => 1;", "let n = 4; const q = n-- / 2 / 1; export const load = () => 1;"])
      expect(mask(code)).toBe(code);
    // a prefix one: a regex can follow an operator before it
    expect(mask("const t = 1 + ++x; const r = /re/;")).toBe("const t = 1 + ++x; const r =     ;");
  });

  test("a `/` after a non-null `x!` divides, one after `if (…)` starts a regex: what follows is still code (#319)", () => {
    const after = " export const load = () => 1;";
    for (const code of ["const half = n! / 2;", "const q = a.b! / 2 / 1;", "const ne = a != b / 2;"]) expect(mask(code + after)).toBe(code + after);
    for (const [code, masked] of [
      ["if (!s) /\\(/.test(s);", "if (!s)     .test(s);"],
      ["while (a(b)) /['\"]/.exec(s);", "while (a(b))       .exec(s);"],
      ["const x = o.if(1) / 2 / 1;", "const x = o.if(1) / 2 / 1;"],
      ["const x = !/\\(/.test(s);", "const x = !    .test(s);"],
      ["a\n!/\\(/.test(s);", "a\n!    .test(s);"],
    ])
      expect(mask(code + after)).toBe(masked + after);
  });

  test("a type's `<T>(…)` is no markup; a tag's comments and type arguments are the tag's (#319)", () => {
    const after = "\nexport const load = () => 1;";
    for (const code of [
      "type F = <T>(x: T) => T;",
      "type F = <T = any>(x: (y: T) => 1) => T;",
      "type N = new <T>(x: T) => T;",
      "interface I { map: <T>(x: T) => T; <U>(x: U): U }",
      "const f = <const T,>(x: T) => x;",
    ])
      expect(mask(code + after)).toBe(code + after);
    // (an element of the same name, elsewhere)
    expect(mask("type F = <b>(x: b) => b;" + after + " const E = <b>x</b>;")).toStartWith("type F = <b>(x: b) => b;" + after);
    for (const tag of [
      `<div /* don't */ id="a">x</div>`,
      `<div // it's > {\n id="a" />`,
      `<List<Item> each={x} />`,
      `<List<{ a: "}>" }, () => void> each={x}>y</List>`,
      `<b>(x) =&gt; y</b>`,
      `<b>(x): y</b>`,
      `<b>({x})</b>`,
    ]) {
      const m = mask(`const E = ${tag};${after}`);
      expect(m).toEndWith(";" + after);
      expect(m.slice(10, -after.length - 1).replace(/\{x\}/, "").trim()).toBe("");
    }
  });

  test("the name server is imported under: fk/routes' only, not a type import, not one in a string", () => {
    const name = (code: string) => serverName(code, mask(code));
    expect(name(MODULE)).toBe("server");
    expect(name(`import { redirect, server as remote } from "fk/routes";`)).toBe("remote");
    expect(name(`import { server } from "./mine";`)).toBeNull();
    expect(name(`import type { server } from "fk/routes";`)).toBeNull();
    expect(name("const code = `\nimport { server } from \"fk/routes\";\n`;")).toBeNull();
    expect(name(`import { redirect } from "fk/routes";`)).toBeNull();
  });

  test("anywhere else it is an error that says where and why", () => {
    const inside = `import { server } from "fk/routes";\nexport function Post() {\n  const like = server(async () => 1);\n}\n`;
    expect(() => ids(inside)).toThrow("a.tsx:3: server() is called here, not as `const name = server(…)` at the module's top level");
    expect(() => ids(`import { server } from "fk/routes";\nexport default server(async () => 1);\n`)).toThrow("a.tsx:2:");
    expect(() => ids(`import { server } from "fk/routes";\nexport const fns = { like: server(async () => 1) };\n`)).toThrow("a.tsx:2:");
    expect(() => ids(`import { server } from "fk/routes";\nlet like = server(async () => 1);\n`)).toThrow("a.tsx:2:");
    // a property or another name is not it
    expect(ids(`import { server } from "fk/routes";\nconst a = api.server(1), b = myserver(2);\n`)).toEqual([]);
  });
});

describe("what each build gets", () => {
  test("the server: each function given its id, nothing else changed (its lines kept)", () => {
    const out = serverSide(MODULE, mask(MODULE), "server", "lib/like.tsx", "lib/like.tsx");
    expect(out).toContain('export const like = server("lib/like.tsx#like", async (slug: string)');
    expect(out).toContain('const quiet = server<[string], void>("lib/like.tsx#quiet", async (id) =>');
    expect(out).toContain("db.like(slug)");
    expect(out.split("\n").length).toBe(MODULE.split("\n").length);
  });

  test("the browser: each a call by its id from fk/fn, its code gone (blank lines in its place)", () => {
    const { code, count } = browserSide(MODULE, mask(MODULE), "server", "lib/like.tsx", "lib/like.tsx");
    expect(count).toBe(2);
    expect(code).toContain('export const like = $fkServer("/__fk/fn/lib%2Flike.tsx%23like"');
    expect(code).toContain('const quiet = $fkServer<[string], void>("/__fk/fn/lib%2Flike.tsx%23quiet"');
    expect(code).toContain('import { remote as $fkServer } from "fk/internal/fn";');
    expect(code).not.toContain("db.like");
    expect(code).not.toContain("db.forget");
    expect(code).not.toContain("PAREN");
    // the rest as it was, on its lines
    const lines = code.split("\n");
    expect(lines.findIndex((l) => l.includes("export default function Like"))).toBe(MODULE.split("\n").findIndex((l) => l.includes("export default function Like")));
  });

  test("an id is the file's path from the app's folder, with forward slashes", () => {
    expect(fileId("/app", "/app/lib/posts.ts")).toBe("lib/posts.ts");
    expect(fileId("C:\\app", "C:\\app\\routes\\admin\\index.tsx")).toBe("routes/admin/index.tsx");
    // a drive's letter in another case, a root written with its slash
    expect(fileId("c:\\app\\", "C:\\app\\routes\\index.tsx")).toBe("routes/index.tsx");
    // a folder whose name only starts as the app's is outside it: its path from the app, not the machine's
    expect(fileId("/srv/app", "/srv/app2/lib/posts.ts")).toBe("../app2/lib/posts.ts");
    expect(fileId("/srv/app", "/srv/shared/fns.ts")).toBe("../shared/fns.ts");
  });

  test("a file of a folder linked into routes/: its id through the link, as the routes are scanned (its middleware runs) (#258)", () => {
    const top = mkdtempSync(join(tmpdir(), "fk-link-"));
    try {
      mkdirSync(join(top, "app/routes/shop"), { recursive: true });
      mkdirSync(join(top, "real/admin/users"), { recursive: true });
      writeFileSync(join(top, "real/admin/_actions.ts"), "");
      writeFileSync(join(top, "real/admin/users/_fns.ts"), "");
      writeFileSync(join(top, "real/one.ts"), "");
      symlinkSync("../../real/admin", join(top, "app/routes/admin"));
      symlinkSync("../../../real/one.ts", join(top, "app/routes/shop/_one.ts"));
      const app = join(top, "app");
      // (Bun gives the real path of a linked file)
      expect(fileId(app, join(top, "real/admin/_actions.ts"))).toBe("routes/admin/_actions.ts");
      expect(fileId(app, join(top, "real/admin/users/_fns.ts"))).toBe("routes/admin/users/_fns.ts");
      expect(fileId(app, join(top, "real/one.ts"))).toBe("routes/shop/_one.ts");
      // not linked: its path from the app, the root's middleware only
      writeFileSync(join(top, "real/other.ts"), "");
      expect(fileId(app, join(top, "real/other.ts"))).toBe("../real/other.ts");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });

  test("locals<key>(): the file's folder or one above it; outside routes/, the root's only", () => {
    const uses = (key: string) => `import { locals } from "fk/routes";\nconst a = 1;\nconst l = locals<"${key}">();\n`;
    const ok = (key: string, rel: string) => checkLocals(uses(key), mask(uses(key)), rel);
    for (const [key, rel] of [["/admin", "routes/admin/index.tsx"], ["/admin", "routes/admin/users/_fns.ts"], ["/", "routes/admin/index.tsx"], ["/", "lib/posts.ts"]] as const)
      expect(() => ok(key, rel)).not.toThrow();
    expect(() => ok("/blog", "routes/admin/index.tsx")).toThrow('routes/admin/index.tsx:3: locals<"/blog">(): the middleware that runs for this file\'s server functions is that of /admin and the folders above it');
    expect(() => ok("/admin", "routes/administration/index.tsx")).toThrow("that of /administration");
    expect(() => ok("/admin", "lib/posts.ts")).toThrow("the root's only (it is outside routes/)");
    // in a string it is not a call
    const text = 'const doc = `locals<"/blog">()`;';
    expect(() => checkLocals(text, mask(text), "lib/x.ts")).not.toThrow();
  });
});

describe("the plugin", () => {
  /** The plugin's loaders for `options`: the JSX one and the plain one. */
  const loaders = (options: Parameters<typeof fk>[0]) => {
    const found: { filter: RegExp; fn: (a: { path: string }) => Promise<{ contents: string; loader: string }> }[] = [];
    fk(options).setup({ onLoad: (o: { filter: RegExp }, fn: any) => found.push({ filter: o.filter, fn }) } as any);
    return (path: string) => found.find((l) => l.filter.test(path) && !String(l.filter).includes("dom"))!.fn({ path });
  };

  test("a .ts module: on the server its ids; in the browser its calls, what only the functions imported trimmed, the file kept for the server to load", async () => {
    const root = mkdtempSync(join(tmpdir(), "fk-fns-"));
    try {
      const file = join(root, "posts.ts");
      writeFileSync(
        file,
        `import { locals, server } from "fk/routes";\nimport { secret } from "./secret";\nimport { shared } from "./shared";\n\nexport const like = server(async (slug: string) => ({ slug, key: secret, user: locals().user }));\nexport const label = shared("x");\n`,
      );
      const onServer = await loaders({ ssr: true, root })(file);
      expect(onServer.loader).toBe("ts");
      expect(onServer.contents).toContain('server("posts.ts#like", async (slug: string)');
      const inBrowser = await loaders({ root })(file);
      expect(inBrowser.contents).toContain('$fkServer("/__fk/fn/posts.ts%23like")');
      expect(inBrowser.contents).not.toContain("secret");
      expect(inBrowser.contents).not.toContain("locals");
      expect(inBrowser.contents).toContain("shared");
      expect(serverFiles().get("posts.ts")).toBe(file);
      // a module without one is as it was
      const plain = join(root, "plain.ts");
      writeFileSync(plain, "export const server = (x: number) => x;\nexport const y = server(1);\n");
      expect((await loaders({ root })(plain)).contents).toBe("export const server = (x: number) => x;\nexport const y = server(1);\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("server under another name, or through a namespace: an error, not its code in the browser; a .ts cast and a generic arrow are no markup", async () => {
    const root = mkdtempSync(join(tmpdir(), "fk-fns-"));
    try {
      const write = (name: string, code: string) => {
        writeFileSync(join(root, name), code);
        return join(root, name);
      };
      const alias = write("alias.ts", 'import { server } from "fk/routes";\nimport { secret } from "./secret";\nconst make = server;\nexport const a = make(async () => secret);\n');
      await expect(loaders({ root })(alias)).rejects.toThrow("alias.ts:3: server is used here other than called as `const name = server(…)`");
      await expect(loaders({ ssr: true, root })(alias)).rejects.toThrow("alias.ts:3:");
      const ns = write("ns.ts", 'import * as routes from "fk/routes";\nimport { secret } from "./secret";\nexport const b = routes.server(async () => secret);\n');
      await expect(loaders({ root })(ns)).rejects.toThrow("ns.ts:3: server is used through `import * as routes`: import it by name");
      // (right after `...`, #720)
      const dots = write("dots.ts", 'import * as routes from "fk/routes";\nimport { secret } from "./secret";\nexport const b = { ...routes.server(async () => secret) };\n');
      await expect(loaders({ root })(dots)).rejects.toThrow("dots.ts:3: server is used through `import * as routes`: import it by name");
      // a type of it, its import: no use
      const typed = write("typed.ts", 'import { server } from "fk/routes";\ntype S = typeof server;\nexport const c = server(async () => 1);\n');
      expect((await loaders({ root })(typed)).contents).toContain('$fkServer("/__fk/fn/typed.ts%23c")');
      // <number>x in a .ts module is a cast: the call after it is found, its code gone
      const cast = write("cast.ts", 'import { server } from "fk/routes";\nimport { secret } from "./secret";\nconst n = <number>(<unknown>1);\nexport const d = server(async () => secret + n);\n');
      const castOut = (await loaders({ root })(cast)).contents;
      expect(castOut).toContain('$fkServer("/__fk/fn/cast.ts%23d")');
      expect(castOut).not.toContain("secret");
      // <T,>(x: T) => x in a .tsx module is a generic arrow
      const generic = write("generic.tsx", 'import { server } from "fk/routes";\nimport { secret } from "./secret";\nconst id = <T,>(x: T) => x;\nexport const e = server(async () => id(secret));\n');
      const genericOut = (await loaders({ root })(generic)).contents;
      expect(genericOut).toContain('$fkServer("/__fk/fn/generic.tsx%23e")');
      expect(genericOut).not.toContain("secret");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("the last check, a parser's: a browser's module that still uses server is refused (whatever the scan missed)", () => {
    expect(leftover('import { server } from "fk/routes";\nexport const a = server(1);\n', false)).toBe(true);
    expect(leftover('import { redirect } from "fk/routes";\nimport { remote as $fkServer } from "fk/internal/fn";\nexport const a = $fkServer("/__fk/fn/a.ts%23a");\n', false)).toBe(false);
  });

  test("a misuse fails the module's build with the message", async () => {
    const root = mkdtempSync(join(tmpdir(), "fk-fns-"));
    try {
      const file = join(root, "Post.tsx");
      writeFileSync(file, `import { server } from "fk/routes";\nexport const Post = () => {\n  const like = server(async () => 1);\n  return <button onClick={() => like()} />;\n};\n`);
      await expect(loaders({ root })(file)).rejects.toThrow("Post.tsx:3: server() is called here");
      await expect(loaders({ ssr: true, root })(file)).rejects.toThrow("Post.tsx:3: server() is called here");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

test("a server function's type annotation may hold a ; and a function type (#332)", () => {
  const names = (code: string) => {
    const masked = mask(`import { server } from "fk/routes";\n${code}`);
    return findServerCalls(masked, serverName(`import { server } from "fk/routes";\n${code}`, masked)!, "a.ts").map((c) => c.name);
  };
  expect(names("export const save: ServerFn<[{ a: string; b: number }], void> = server(async () => {});")).toEqual(["save"]);
  expect(names("const save: {\n  (a: string): Promise<void>;\n  url: string;\n} = server(async () => {});")).toEqual(["save"]);
  expect(names("function a() {} const save = server(async () => {});")).toEqual(["save"]);
  expect(() => names("let x: { a: 1; b: 2 }; x = server(async () => {});")).toThrow("server() is called here");
});

test("a server function given as a value is never called as a page renders: a form's action is its URL, anywhere else is an error (#490)", () => {
  // a process of its own: the server's renderer turns the effects off
  const script = `
    const { $sa, $sh } = await import(${JSON.stringify(join(import.meta.dir, "../src/server/dom.ts"))});
    let calls = 0;
    const fn = Object.assign(async () => void calls++, { url: "/__fk/fn/lib%2Ff.ts%23wipe" });
    const said = (f) => { try { return f(); } catch (e) { return e.message.split(":")[0]; } };
    console.log([said(() => $sa("action", fn)), said(() => $sa("formaction", () => fn)), said(() => $sa("title", fn)), said(() => $sh(() => fn)), calls].join("|"));
  `;
  const r = Bun.spawnSync([process.execPath, "-e", script], { stdout: "pipe", stderr: "pipe" });
  expect(r.stderr.toString()).toBe("");
  const url = "/__fk/fn/lib%2Ff.ts%23wipe";
  expect(r.stdout.toString()).toBe(` action="${url}"| formaction="${url}"|a server function (lib/f.ts#wipe) in the attribute title|a server function (lib/f.ts#wipe) as an element's content|0\n`);
});
