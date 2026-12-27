// The fk CLI (bin/fk.ts) and plugin, run as real processes: locales.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable } from "./cli-helpers";

describe("locales", () => {
  const APP: Record<string, string> = {
    "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"], timeZone: "UTC", origin: "https://acme.com" });\n',
    // one export per message; `unused` read by no page: never sent to a browser
    "app/messages/en.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Hello, ${name}`;\nexport const items = (n: number) => plural(n, { one: "1 item", other: `${n} items` });\nexport const unused = () => "NEVER_SENT_EN";\nexport const about = () => "About us";\n',
    "app/messages/pt.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Olá, ${name}`;\nexport const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} itens` });\nexport const unused = () => "NEVER_SENT_PT";\nexport const about = () => "Sobre nós";\n',
    // a static page: written once per locale
    "app/routes/about.tsx": 'import { prerender } from "fk/routes";\nimport { messages } from "fk/i18n";\nexport const paths = prerender();\nexport default () => <h1 id="about">{messages().about()}</h1>;\n',
    "app/routes/index.tsx":
      'import { href } from "fk/router";\nimport { alternate, format, locale, messages } from "fk/i18n";\n' +
      "export default () => {\n  const t = messages();\n  const other = locale() === \"en\" ? \"pt\" : \"en\";\n" +
      '  return (\n    <main>\n      <p id="hello">{t.hello("Ada")}</p>\n      <p id="items">{t.items(2)}</p>\n      <p id="date">{format.date(new Date(0), { dateStyle: "long" })}</p>\n      <a id="post" href={href("/posts/[slug]", { params: { slug: "x" } })}>post</a>\n      <a id="switch" href={alternate(other)} hreflang={other}>switch</a>\n    </main>\n  );\n};\n',
    // a load that sends the reader on: to the page in their language (#207)
    "app/routes/old.tsx": 'import { redirect } from "fk/routes";\nexport const load = () => { throw redirect("/about"); };\nexport default () => <p>old</p>;\n',
    "app/routes/posts/[slug].tsx":
      'import { type PageProps } from "fk/routes";\nimport { locale, messages } from "fk/i18n";\nexport const load = () => ({ l: locale(), m: messages().hello("load") });\nexport default (p: PageProps<typeof load>) => <p id="loaded">{p.data.l}: {p.data.m}</p>;\n',
  };
  async function app(files: Record<string, string>, run: (dir: string, build: { exitCode: number | null; stderr: Buffer }) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-i18n-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const dir = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      await run(dir, { exitCode: b.exitCode, stderr: b.stderr });
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  const text = (html: string, id: string) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1];
  const attr = (html: string, id: string, name: string) => new RegExp(`id="${id}"[^>]*\\b${name}="([^"]*)"`).exec(html)?.[1] ?? new RegExp(`\\b${name}="([^"]*)"[^>]*id="${id}"`).exec(html)?.[1];

  test("the locale in the URL: its messages, plurals, dates, links and lang; the root sends a reader to theirs; hreflang; loads and data requests", async () => {
    await app(APP, async (dir, b) => {
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      // messages typed by the default locale's file
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('messages: typeof import("../messages/en");');
      // the browser's: a message no page reads is in no file; a locale's are never with another's
      const client = join(dir, "dist/client");
      const files = readdirSync(client).filter((f) => f.endsWith(".js"));
      const js = (f: string) => readFileSync(join(client, f), "utf8");
      expect(files.some((f) => js(f).includes("NEVER_SENT"))).toBe(false);
      const pt = files.filter((f) => js(f).includes("Olá"));
      expect(pt.length).toBeGreaterThan(0);
      for (const f of pt) expect(js(f)).not.toContain("Hello, ");
      // each locale's static page written
      const statics = JSON.parse(readFileSync(join(dir, "dist/static/manifest.json"), "utf8")).pages as Record<string, string>;
      expect(Object.keys(statics).sort()).toEqual(["/about", "/pt/about"]);
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/posts/x`)); i++) await Bun.sleep(50);
        // (as a browser asks for a page: its root redirected, its locale remembered)
        const get = (path: string, headers: Record<string, string> = {}) => fetch(base + path, { headers: { accept: "text/html", ...headers }, redirect: "manual" });
        // the root: the reader's language
        const sent = await get("/", { "accept-language": "pt-BR,pt;q=0.9,en;q=0.5" });
        expect([sent.status, sent.headers.get("location")]).toEqual([302, "/pt"]);
        const en = await get("/", { "accept-language": "en-US" });
        expect(en.status).toBe(200);
        const page = await en.text();
        expect(page).toContain('<html lang="en">');
        expect([text(page, "hello"), text(page, "items"), text(page, "date")]).toEqual(["Hello, Ada", "2 items", "January 1, 1970"]);
        expect([attr(page, "post", "href"), attr(page, "switch", "href")]).toEqual(["/posts/x", "/pt"]);
        // hreflang: full URLs on the site's origin (locales({ origin })), never on a host the request names
        expect(page).toContain(`<link rel="alternate" hreflang="pt" href="https://acme.com/pt">`);
        expect(page).toContain(`<link rel="alternate" hreflang="x-default" href="https://acme.com/">`);
        const forwarded = await (await get("/", { "accept-language": "en-US", "x-forwarded-host": "evil.example", "x-forwarded-proto": "http" })).text();
        expect(forwarded).not.toContain("evil.example");
        expect(forwarded).toContain(`<link rel="alternate" hreflang="pt" href="https://acme.com/pt">`);
        // a page in Portuguese: its messages, its plural, its date, its links under /pt; the choice remembered
        const pt = await get("/pt");
        const ptPage = await pt.text();
        expect(ptPage).toContain('<html lang="pt">');
        expect([text(ptPage, "hello"), text(ptPage, "items"), text(ptPage, "date")]).toEqual(["Olá, Ada", "2 itens", "1 de janeiro de 1970"]);
        expect([attr(ptPage, "post", "href"), attr(ptPage, "switch", "href")]).toEqual(["/pt/posts/x", "/en/"]);
        // (search engines are given the page, not the link that chooses it)
        expect(ptPage).toContain(`<link rel="alternate" hreflang="en" href="https://acme.com/">`);
        expect(pt.headers.getSetCookie().join()).toContain("locale=pt");
        // an endpoint or a call: no locale cookie, no redirect of the root
        expect((await fetch(`${base}/pt/posts/x`, { headers: { accept: "application/json" } })).headers.getSetCookie().join()).not.toContain("locale=");
        // each page announces its messages, in its locale only
        const announced = [...ptPage.matchAll(/<link rel="preload" as="script" crossorigin href="\/([^"]+)">/g)].map((m) => m[1]!);
        expect(announced.some((f) => js(f).includes("Olá"))).toBe(true);
        expect(announced.some((f) => js(f).includes("Hello, "))).toBe(false);
        // the static page, in each locale, its own file
        expect(await (await get("/about")).text()).toContain('<h1 id="about">About us</h1>');
        expect(await (await get("/pt/about")).text()).toContain('<h1 id="about">Sobre nós</h1>');
        // the root with the choice made: there, whatever Accept-Language says
        expect((await get("/", { cookie: "locale=pt", "accept-language": "en" })).headers.get("location")).toBe("/pt");
        // the switcher's link to the default's home, from /pt: chosen, shown, and there on the next visit (#435)
        const chosen = await get(attr(ptPage, "switch", "href")!, { cookie: "locale=pt", "accept-language": "pt" });
        expect([chosen.status, chosen.headers.get("location"), chosen.headers.get("cache-control")]).toEqual([302, "/", "no-store"]);
        const cookie = chosen.headers.getSetCookie()[0]!.split(";")[0]!;
        expect(cookie).toBe("locale=en");
        const home = await get("/", { cookie, "accept-language": "pt" });
        expect(home.status).toBe(200);
        expect(text(await home.text(), "hello")).toBe("Hello, Ada");
        // among others, with or without a space after ";" (not another cookie ending in "locale")
        expect((await get("/", { cookie: "a=b;locale=pt", "accept-language": "en" })).headers.get("location")).toBe("/pt");
        expect((await get("/", { cookie: "a=b; xlocale=pt", "accept-language": "en" })).headers.get("location")).toBeNull();
        // the default's prefix: the page without it
        const prefixed = await get("/en/posts/x");
        expect([prefixed.status, prefixed.headers.get("location")]).toEqual([301, "/posts/x"]);
        // HEAD as GET (#208)
        const head = await fetch(`${base}/en/posts/x`, { method: "HEAD", redirect: "manual" });
        expect([head.status, head.headers.get("location")]).toEqual([301, "/posts/x"]);
        // its leading slashes one: a path on this site, never another's (//evil.com)
        for (const p of ["/en//evil.com/login", "/en///evil.com/login", "/en/\\evil.com/login", "/en/%5Cevil.com/login"])
          expect((await get(p)).headers.get("location")).toMatch(/^\/(?![/\\])/);
        expect((await get("/en//evil.com/login")).headers.get("location")).toBe("/evil.com/login");
        // a load: its page's locale, and so does a navigation's data request
        // (fk's markers between a text's parts left out)
        const postPage = (await (await get("/pt/posts/x")).text()).replace(/<!--[^>]*-->/g, "");
        expect(text(postPage, "loaded")).toBe("pt: Olá, load");
        const data = await (await get(`/pt/posts/x/__fk/${readFileSync(join(dir, ".fk/server.ts"), "utf8").match(/id: "(\d+)", kind: "page", dir: \["posts"\]/)![1]!}.json`)).text();
        expect(data).toContain("Olá, load");
        // a load's redirect: under the page's locale, on a direct load and in a navigation (#207)
        const oldId = readFileSync(join(dir, ".fk/server.ts"), "utf8").match(/id: "(\d+)", kind: "page", dir: \[\], seg: "old"/)![1]!;
        expect((await get("/pt/old")).headers.get("location")).toBe("/pt/about");
        expect((await get(`/pt/old/__fk/${oldId}.json`)).headers.get("x-fk-redirect")).toBe("/pt/about");
        expect((await get("/old")).headers.get("location")).toBe("/about");
        // the header alone, at a page's URL, is no data request (#206)
        expect(await (await get("/pt/posts/x", { "x-fk-data": "1" })).text()).toContain("<!doctype html>");
        expect(data).toContain("Olá, load");
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("a static page's layout data under a folder with parameters: its own per page in each locale (#204)", async () => {
    const files = {
      "app/routes/i18n.ts": APP["app/routes/i18n.ts"]!,
      "app/messages/en.ts": 'export const hi = () => "hi";\n',
      "app/messages/pt.ts": 'export const hi = () => "oi";\n',
      "app/routes/index.tsx": "export default () => <p>home</p>;\n",
      "app/routes/users/[id]/layout.tsx": 'import type { Children } from "fk";\nimport { type LayoutProps } from "fk/routes";\nexport const load = ({ params }: { params: { id: string } }) => ({ user: params.id });\nexport default (p: LayoutProps<typeof load> & { children: Children }) => <section data-user={p.data.user}>{p.children}</section>;\n',
      "app/routes/users/[id]/index.tsx": 'import { prerender } from "fk/routes";\nexport const paths = prerender(() => [{ id: "1" }, { id: "2" }]);\nexport default () => <p>user</p>;\n',
    };
    await app(files, async (dir, b) => {
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      const m = JSON.parse(readFileSync(join(dir, "dist/static/manifest.json"), "utf8")) as { data: Record<string, string> };
      const keys = Object.keys(m.data).map((k) => k.slice(k.indexOf(" ") + 1)).sort();
      expect(keys).toEqual(["/pt/users/1", "/pt/users/2", "/users/1", "/users/2"]);
      const user2 = Object.entries(m.data).find(([k]) => k.endsWith(" /pt/users/2"))![1];
      expect(JSON.parse(readFileSync(join(dir, "dist/static", user2), "utf8"))).toEqual({ user: "2" });
    });
  });

  test("a variant's missing messages from its fallback; a right-to-left language's dir; the locales typed", async () => {
    const files = {
      "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["ar", "pt-BR", "pt-PT"], fallback: { "pt-PT": "pt-BR" } });\n',
      "app/messages/en.ts": 'export const hello = () => "Hello";\nexport const colour = () => "colour";\n',
      "app/messages/ar.ts": 'export const hello = () => "مرحبا";\nexport const colour = () => "لون";\n',
      "app/messages/pt-BR.ts": 'export const hello = () => "Olá";\nexport const colour = () => "cor";\n',
      // only what differs
      "app/messages/pt-PT.ts": 'export const colour = () => "cor (PT)";\n',
      "app/routes/index.tsx": 'import { messages } from "fk/i18n";\nexport default () => <p id="m">{messages().hello()} {messages().colour()}</p>;\n',
    };
    await app(files, async (dir, b) => {
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(readFileSync(join(dir, ".fk/routes.d.ts"), "utf8")).toContain('locales: typeof import("../routes/i18n")["default"];');
      // the variant's page module: its own message, the rest from its fallback's file
      const own = readFileSync(join(dir, ".fk/messages/pt-PT/" + readdirSync(join(dir, ".fk/messages/pt-PT"))[0]), "utf8");
      expect(own).toContain("messages/pt-PT.ts");
      expect(own).toContain("messages/pt-BR.ts");
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(dir, "dist/server.js")], { cwd: dir, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        const page = async (p: string) => (await (await fetch(base + p, { headers: { accept: "text/html" } })).text()).replace(/<!--[^>]*-->/g, "");
        const pt = await page("/pt-PT");
        expect(text(pt, "m")).toBe("Olá cor (PT)");
        // no origin in routes/i18n.ts: hreflang links from the site's root
        expect(pt).toContain('<link rel="alternate" hreflang="ar" href="/ar">');
        const ar = await page("/ar");
        expect(ar).toContain('<html lang="ar" dir="rtl">');
        expect(await page("/")).toContain('<html lang="en">');
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
    // without the fallback: the variant's missing message is the build's error, naming what to add
    await app({ ...files, "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["ar", "pt-BR", "pt-PT"] });\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr.toString()).toContain('messages/pt-PT.ts: fk expected `hello` (in messages/en.ts) and found none: add it, or a page in "pt-PT" shows nothing there (or name a fallback for "pt-PT" in routes/i18n.ts)');
    });
  }, 60000);

  test("fk messages export and import: the texts for a translator, written back with the default's parameters; logic left in the code", async () => {
    const files = {
      "app/routes/i18n.ts": 'import { locales } from "fk/i18n";\nexport default locales({ default: "en", others: ["pt"] });\n',
      "app/messages/en.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Hello, ${name}`;\nexport const greet = () => "Welcome";\nexport const items = (n: number) => plural(n, { one: "1 item", other: `${n} items` });\n',
      "app/messages/pt.ts": 'import { plural } from "fk/i18n";\nexport const hello = (name: string) => `Olá, ${name}`;\nexport const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} itens` });\n',
      "app/routes/index.tsx": 'import { messages } from "fk/i18n";\nexport default () => <p>{messages().hello("Ada")}</p>;\n',
    };
    await app(files, async (dir) => {
      const run = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "messages", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      const out = run("export");
      expect(out.exitCode).toBe(0);
      expect(out.stdout.toString()).toContain("translations/pt.json  2 messages, 1 to translate");
      expect(out.stdout.toString()).toContain("with logic, edited in messages/<locale>.ts: items");
      expect(JSON.parse(readFileSync(join(dir, "translations/en.json"), "utf8"))).toEqual({ hello: "Hello, {name}", greet: "Welcome" });
      expect(JSON.parse(readFileSync(join(dir, "translations/pt.json"), "utf8"))).toEqual({ hello: "Olá, {name}", greet: "" });
      // the translator's work, back
      writeFileSync(join(dir, "translations/pt.json"), JSON.stringify({ hello: "Oi, {name}", greet: "Bem-vindo", items: "x" }));
      const back = run("import", "translations/pt.json");
      expect(back.exitCode).toBe(0);
      expect(back.stderr.toString()).toContain("`items` has logic (a plural, JSX): edit it in messages/pt.ts");
      const pt = readFileSync(join(dir, "messages/pt.ts"), "utf8");
      expect(pt).toContain("export const hello = (name: string) => `Oi, ${name}`;");
      expect(pt).toContain("export const greet = () => `Bem-vindo`;");
      // its plural untouched
      expect(pt).toContain('plural(n, { one: `${n} item`, other: `${n} itens` })');
      // and the app builds with it
      expect(Bun.spawnSync([process.execPath, CLI, "build"], { cwd: dir, stdout: "pipe", stderr: "pipe" }).exitCode).toBe(0);
      // a text with line breaks: escaped on one line, never code of its own, imported once and again
      const evil = 'Oi {name}\nrequire("fs").writeFileSync("PWNED","x");//\r\u2028`${1}\\';
      for (let i = 0; i < 2; i++) {
        writeFileSync(join(dir, "translations/pt.json"), JSON.stringify({ hello: evil }));
        expect(run("import", "translations/pt.json").exitCode).toBe(0);
      }
      const again = readFileSync(join(dir, "messages/pt.ts"), "utf8");
      expect(again.split("\n").filter((l) => l.includes("PWNED"))).toEqual(['export const hello = (name: string) => `Oi ${name}\\nrequire("fs").writeFileSync("PWNED","x");//\\r\\u2028\\`\\${1}\\\\`;']);
      expect(existsSync(join(dir, "PWNED"))).toBe(false);
      // and read back as the translator wrote it
      expect(run("export").exitCode).toBe(0);
      expect(JSON.parse(readFileSync(join(dir, "translations/pt.json"), "utf8")).hello).toBe(evil);
         // a quoted text's escapes read as JavaScript reads them, not kept as text (#246)
      writeFileSync(join(dir, "messages/pt.ts"), readFileSync(join(import.meta.dir, "fixtures/escaped-messages.ts"), "utf8"));
      const exported = run("export");
      expect(exported.stderr.toString()).toBe("");
      expect(exported.exitCode).toBe(0);
      const read = JSON.parse(readFileSync(join(dir, "translations/pt.json"), "utf8"));
      expect([read.greet, read.hello]).toEqual(["It's a line\nbreak\tA\u{1F600}", "Oi, ` {name}"]);
      // a locale routes/i18n.ts does not name, or the default one (the source): refused, nothing written (#245)
      writeFileSync(join(dir, "translations/es.json"), JSON.stringify({ hello: "Hola, {name}" }));
      const es = run("import", "translations/es.json");
      expect([es.exitCode, es.stderr.toString().includes('"es" (its file\'s name) is not a locale of routes/i18n.ts: fk expected one of pt')]).toEqual([1, true]);
      expect(existsSync(join(dir, "messages/es.ts"))).toBe(false);
      const en = readFileSync(join(dir, "messages/en.ts"), "utf8");
      writeFileSync(join(dir, "translations/en.json"), JSON.stringify({ hello: "Hi, {name}" }));
      const def = run("import", "translations/en.json");
      expect([def.exitCode, def.stderr.toString().includes('"en" is the default locale')]).toEqual([1, true]);
      expect(readFileSync(join(dir, "messages/en.ts"), "utf8")).toBe(en);
    });
  }, 60000);

  test("fk dev: each locale's page rendered on the server, and again after a save (#140)", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-i18n-dev-"));
    const dir = join(top, "app");
    for (const [f, text] of Object.entries(APP)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    const about = async (path: string) => text(await (await fetch(base + path)).text(), "about");
    try {
      for (let i = 0; i < 200 && !(await reachable(`${base}/about`)); i++) await Bun.sleep(100);
      // (the app's elements, not "[object Object]": fk's runtime the server's)
      expect(await about("/about")).toBe("About us");
      expect(await about("/pt/about")).toBe("Sobre nós");
      // a save: the routes written again, routes/i18n.ts and the messages read again
      writeFileSync(join(dir, "messages/pt.ts"), APP["app/messages/pt.ts"]!.replace("Sobre nós", "Quem somos"));
      writeFileSync(join(dir, "routes/about.tsx"), APP["app/routes/about.tsx"]!.replace('id="about"', 'id="about" class="saved"'));
      let saved: string | undefined;
      for (let i = 0; i < 100 && (saved = await about("/pt/about")) !== "Quem somos"; i++) await Bun.sleep(100);
      expect(saved).toBe("Quem somos");
      expect(proc.exitCode).toBeNull();
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("messages as a default export: the build stops, saying each message is an export of its own", async () => {
    await app({ ...APP, "app/messages/pt.ts": 'export default { hello: (n: string) => n };\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      expect(b.stderr.toString()).toContain("messages/pt.ts: fk expected each message as an export of its own");
    });
  }, 60000);

  test("a translation missing or with other parameters: the build stops, naming the key and the file", async () => {
    await app({ ...APP, "app/messages/pt.ts": 'export const hello = () => "Olá";\nexport const extra = () => "?";\nexport const unused = () => "";\nexport const about = () => "";\n' }, async (_dir, b) => {
      expect(b.exitCode).not.toBe(0);
      const err = b.stderr.toString();
      expect(err).toContain("messages/pt.ts: fk expected `items` (in messages/en.ts) and found none");
      expect(err).toContain("messages/pt.ts: `hello` takes 0 parameter(s) where messages/en.ts's takes 1");
      expect(err).toContain("messages/pt.ts: `extra` is not in messages/en.ts");
    });
  }, 60000);
});
