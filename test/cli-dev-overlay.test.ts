// The fk CLI (bin/fk.ts) and plugin, run as real processes: fk dev: the error overlay.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, dev, devApp } from "./cli-helpers";

describe("fk dev: the error overlay", () => {
  const write = (top: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(join(top, f, ".."), { recursive: true });
      writeFileSync(join(top, f), text);
    }
  };
  const APP: Record<string, string> = {
    "routes/index.tsx": "export default () => <h1>Home</h1>;\n",
    "routes/boom.tsx": 'export const load = () => {\n  throw new Error("the database is down");\n};\nexport default () => <h1>never</h1>;\n',
  };
  /** fk dev in a new app; its live channel's messages as they come. */
  async function devApp(files: Record<string, string>, run: (base: string, top: string, live: () => Promise<string[]>) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-overlay-"));
    write(top, files);
    const port = freePort();
    const proc = Bun.spawn([process.execPath, CLI, "dev", "--port", String(port)], { cwd: top, stdout: "pipe", stderr: "pipe" });
    const base = `http://localhost:${port}`;
    const ctl = new AbortController();
    try {
      for (let i = 0; i < 300 && !(await fetch(`${base}/__fk/live`, { method: "HEAD" }).then((r) => r.status === 204, () => false)); i++) await Bun.sleep(50);
      const messages: string[] = [];
      const stream = await fetch(`${base}/__fk/live`, { signal: ctl.signal });
      (async () => {
        const reader = stream.body!.getReader();
        let rest = "";
        for (;;) {
          const r = await reader.read().catch(() => ({ done: true, value: undefined }));
          if (r.done) return;
          rest += new TextDecoder().decode(r.value);
          const parts = rest.split("\n\n");
          rest = parts.pop()!;
          for (const p of parts) if (p.startsWith("data: ")) messages.push(p.slice(6));
        }
      })();
      await run(base, top, async () => messages);
    } finally {
      ctl.abort();
      proc.kill();
      await proc.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }
  const sent = (html: string) => {
    const m = /<script type="application\/json" id="fk-error">(.*?)<\/script>/.exec(html);
    return m === null ? null : JSON.parse(m[1]!);
  };
  // (a restart of fk dev can take seconds on a slow CI runner: wait up to 20 s, and say what never came)
  const until = async (f: () => Promise<boolean>, what: string) => {
    for (let i = 0; i < 400; i++) {
      if (await f()) return;
      await Bun.sleep(50);
    }
    throw new Error(`fk dev: ${what} within 20 s`);
  };

  /** `url`, asked again while nothing listens: a route file added starts the server again, once the old one may have served it. */
  const answered = async (url: string) => {
    let res: Response | null = null;
    await until(async () => (res = await fetch(url).catch(() => null)) !== null, `${url} did not answer`);
    return res!;
  };

  test("a page whose load throws carries its error for the overlay: fk's message, the file and line, the code around it; a page that renders, none", async () => {
    await devApp(APP, async (base) => {
      const res = await fetch(`${base}/boom`);
      expect(res.status).toBe(500);
      const html = await res.text();
      const e = sent(html);
      expect(e).toMatchObject({ kind: "request", title: "Server error", where: "GET /boom", message: "the database is down", file: "routes/boom.tsx", line: 2 });
      expect(e.frame.find((l: { at?: boolean }) => l.at).text).toBe('  throw new Error("the database is down");');
      expect(e.stack.filter((f: { app: boolean }) => f.app)[0].file).toBe("routes/boom.tsx");
      // the overlay's script, and a JSON that cannot end its element early
      expect(html).toContain("fk-error-overlay");
      expect(sent(await (await fetch(`${base}/`)).text())).toBeNull();
    });
  }, 60000);

  test("a navigation's data that fails reaches the open pages on the live channel", async () => {
    await devApp(APP, async (base, top, live) => {
      const ids = readFileSync(join(top, ".fk/server.ts"), "utf8");
      const id = [...ids.matchAll(/import \* as m(\d+) from "([^"]+)"/g)].find((x) => x[2]!.endsWith("boom.tsx"))![1]!;
      await fetch(`${base}/boom/__fk/${id}.json`);
      await until(async () => (await live()).some((m) => m.startsWith("error ")), "no error reached the live channel");
      const e = JSON.parse((await live()).find((m) => m.startsWith("error "))!.slice(6));
      expect(e).toMatchObject({ kind: "request", where: "GET /boom (data)", message: "the database is down", file: "routes/boom.tsx" });
    });
  }, 60000);

  test("a route file added with an error: fk dev stays up, every page shows why, and the save that fixes it serves the app", async () => {
    await devApp(APP, async (base, top, live) => {
      writeFileSync(join(top, "routes/api.ts"), "export const GET = () => ({ ok: true }\n");
      // (a route added restarts the server; it answers again, with the error)
      let e: { kind: string; file?: string } | null = null;
      await until(async () => (e = sent(await fetch(`${base}/`).then((r) => r.text(), () => ""))) !== null, "/ did not carry the load error");
      expect(e).toMatchObject({ kind: "load", title: "The server's code failed to load", file: "routes/api.ts" });
      writeFileSync(join(top, "routes/api.ts"), "export const GET = () => ({ ok: true });\n");
      // (until the server that loaded it answers: during its restart, a 200 can still be a page)
      await until(async () => (await fetch(`${base}/api`).then((r) => (r.ok ? r.headers.get("content-type") : null), () => null))?.includes("json") === true, "/api did not answer with JSON");
      expect(await (await answered(`${base}/api`)).json()).toEqual({ ok: true });
      expect(sent(await (await answered(`${base}/`)).text())).toBeNull();
    });
  }, 90000);

  test("a route added whose import fails to load (a wrong named import): the save that fixes the imported file serves the app (#43)", async () => {
    await devApp(APP, async (base, top) => {
      mkdirSync(join(top, "lib"), { recursive: true });
      writeFileSync(join(top, "lib/likes.ts"), 'import { nothing } from "fk/routes";\nexport const likes = () => String(nothing ?? 3);\n');
      writeFileSync(join(top, "routes/likes.tsx"), 'import { likes } from "../lib/likes";\nexport default () => <p id="likes">{likes()}</p>;\n');
      await until(async () => (await fetch(`${base}/`).then((r) => r.status, () => 0)) === 500, "/ did not answer 500");
      writeFileSync(join(top, "lib/likes.ts"), "export const likes = () => String(3);\n");
      await until(async () => (await fetch(`${base}/likes`).then((r) => (r.ok ? r.text() : ""), () => "")).includes('<p id="likes">3</p>'), "/likes did not answer once fixed");
      expect((await answered(`${base}/`)).status).toBe(200);
    });
  }, 90000);

  test("a page that failed with no error page: a save that loads loads it again, once, a form's answer without posting it again; a page that renders stays (#434)", async () => {
    // the page's scripts run as fk dev wrote them, in a page of the test's own: what they did to its location
    const opened = (html: string) => {
      const did: string[] = [];
      const page = new EventTarget();
      let live: { onmessage?: (m: { data: string }) => void } = {};
      const globals = {
        EventSource: function (this: object) {
          live = this;
        },
        location: { pathname: "/boom", search: "?a=1", reload: () => did.push("reload"), replace: (to: string) => did.push("replace " + to) },
        document: { querySelector: (s: string) => (s === "script[type=module]" && html.includes('<script type="module"') ? {} : null) },
        addEventListener: page.addEventListener.bind(page),
        dispatchEvent: page.dispatchEvent.bind(page),
      };
      // (the overlay and the relay, which need a whole DOM, have tests of their own)
      const scripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)].map((m) => m[1]!).filter((s) => s.includes("EventSource(") || s.startsWith("addEventListener("));
      for (const s of scripts) new Function(...Object.keys(globals), s)(...Object.values(globals));
      return { did, tell: (data: string) => live.onmessage!({ data }) };
    };
    await devApp({ ...APP, "routes/gone.tsx": 'import { error } from "fk/routes";\nexport const load = () => error({ code: "GONE" }, 410);\nexport default () => <h1>never</h1>;\n' }, async (base) => {
      const html = async (path: string, init?: RequestInit) => (await fetch(base + path, init)).text();
      for (const path of ["/boom", "/gone", "/nowhere"]) {
        const p = opened(await html(path));
        // (as it connects, and at a save that does not load: nothing)
        p.tell("ok");
        p.tell("error {}");
        expect([path, p.did]).toEqual([path, []]);
        p.tell("server");
        expect([path, p.did]).toEqual([path, ["reload"]]);
      }
      const posted = opened(await html("/boom?a=1", { method: "POST", body: new URLSearchParams({ a: "b" }), headers: { origin: base } }));
      posted.tell("server");
      expect(posted.did).toEqual(["replace /boom?a=1"]);
      const fine = opened(await html("/"));
      fine.tell("server");
      expect(fine.did).toEqual([]);
    });
  }, 60000);

  test("a <div> in a <p>, a link in a link, through a component: the page carries it for the overlay, each once; none for what HTML keeps (#771)", async () => {
    const files = {
      "lib/Card.tsx": 'export const Card = (p: { title: string }) => <div class="card">{p.title} <button>Like</button></div>;\nexport const Go = (p: { to: string }) => <a href={p.to}>go</a>;\n',
      "routes/index.tsx": 'import { Card, Go } from "../lib/Card";\nexport default () => <main><p class="intro"><Card title="Ada" /><Card title="Bob" /></p><a href="/x"><Go to="/y" /></a></main>;\n',
      // (rows and an open <li> in the app's own HTML; a component where it may be)
      "routes/fine.tsx": 'import { Card, Go } from "../lib/Card";\nconst html = "<p>one<p>two<ul><li>a<li>b</ul><table><tr><td>x</table>";\nexport default () => <main><Card title="Ada" /><p><Go to="/y" /></p><div innerHTML={html} /></main>;\n',
      "routes/raw.tsx": 'const html = "<h2>From the editor</h2>";\nexport default () => <main><p innerHTML={html} /></main>;\n',
    };
    await devApp(files, async (base, top) => {
      const page = async (path: string) => sent(await (await fetch(base + path)).text());
      const e = await page("/");
      expect([e.kind, e.title, e.where]).toEqual(["markup", "Markup that HTML does not keep", "GET /"]);
      const lines = e.message.split("\n");
      expect(lines.length).toBe(3);
      expect(lines[0]).toMatch(/^<div class="card"> in <p class="intro"> \(.*main > p > div\): HTML ends the <p> where a <div> starts: make the <p> a <div>$/);
      expect(lines[1]).toMatch(/^<a href="\/y"> in <a href="\/x"> \(.*main > a > a\): HTML ends the outer <a> where this one starts: an <a> cannot hold another$/);
      expect(await page("/fine")).toBe(null);
      expect((await page("/raw")).message).toStartWith("<h2> in <p> (");
      // the save that puts it right: the page is loaded again (it is another tree than the one its code has)
      expect(await (await fetch(base)).text()).toContain('<script>addEventListener("fk:server",()=>{location.reload()})</script>');
      write(top, { "routes/index.tsx": 'import { Card } from "../lib/Card";\nexport default () => <main><div class="intro"><Card title="Ada" /></div></main>;\n' });
      await until(async () => (await page("/")) === null, "the page put right still had an error");
      expect(await (await fetch(base)).text()).not.toContain("location.reload()})</script>");
    });
  });
  test("fk build: none of it in the server or the browser", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-overlay-"));
    try {
      write(top, APP);
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const server = readFileSync(join(top, "dist/server.js"), "utf8");
      expect(server).not.toContain("fk.devError");
      expect(server).not.toContain("fk-error-overlay");
      expect(server).not.toContain('id="fk-error"');
      const client = readdirSync(join(top, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(top, "dist/client", f), "utf8")).join("");
      expect(client).not.toContain("fk-error-overlay");
      expect(client).not.toContain("fk:data");
      expect(client).not.toContain("fk:hot");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);
});
