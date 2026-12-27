// The fk CLI (bin/fk.ts) and plugin, run as real processes: CSS imported from code: CSS modules and global CSS.
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, freePort, reachable, dev, devApp } from "./cli-helpers";

describe("CSS imported from code: CSS modules and global CSS", () => {
  // a component's CSS module (composing another's), a layout's global CSS,
  // a page of its own with its module, a static page
  const APP: Record<string, string> = {
    "app/components/base.module.css": ".base { margin: 0 }\n",
    "app/components/card.module.css": '.card { padding: 1rem }\n.title { composes: base from "./base.module.css"; color: red }\n',
    "app/components/card.tsx": `import s from "./card.module.css";
export const Card = (p: { title: string }) => <div class={s.card}><h1 class={s.title}>{p.title}</h1></div>;
`,
    "app/routes/global.css": "body { font-family: sans-serif }\n",
    "app/routes/layout.tsx": `import "./global.css";
export default (p: { children?: unknown }) => <main>{p.children}</main>;
`,
    "app/routes/index.tsx": `import { Card } from "../components/card";
export default () => <Card title="home" />;
`,
    "app/routes/posts/post.module.css": ".post { color: blue }\n",
    "app/routes/posts/index.tsx": `import { prerender } from "fk/routes";
import s from "./post.module.css";
export const paths = prerender();
export default () => <h1 class={s.post}>posts</h1>;
`,
  };
  const classes = (page: string) => [...page.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
  const links = (page: string) => [...page.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]!);

  /** The app built with `files` over APP (without `drop`), and its server started: its pages, its client's files. */
  async function built(
    files: Record<string, string>,
    check: (app: { dir: string; page: (path: string) => Promise<string>; base: string }) => Promise<void>,
    entry: string[] = [],
    drop = "",
  ) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-css-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries({ ...APP, ...files })) {
        if (drop !== "" && f.startsWith(drop)) continue;
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const app = join(top, "app");
      const b = Bun.spawnSync([process.execPath, CLI, "build", ...entry], { cwd: app, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      // no CSS of the server's
      expect(readdirSync(join(app, "dist")).filter((f) => f.endsWith(".css"))).toEqual([]);
      const port = freePort();
      server = Bun.spawn([process.execPath, join(app, "dist/server.js")], { env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      const deadline = Date.now() + 10000;
      while (!(await reachable(base + "/")) && Date.now() < deadline) await Bun.sleep(50);
      await check({ dir: join(app, "dist/client"), base, page: async (path) => (await fetch(base + path)).text() });
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
    }
  }
  test("fk build: an image a route's CSS names is found from any page (its URL absolute in the CSS written in the page), and one under Bun's 128 kB a file of its own", async () => {
    // (large enough for Bun to write it as a file: up to 128 kB it writes it into the CSS, as a data: URL)
    const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(140 * 1024, 7)]);
    await built(
      {
        "app/routes/global.css": '.hero { background-image: url("./hero.png") }\n.card-bg { background-image: url("./card.jpg") }\n',
        "app/routes/hero.png": png as unknown as string,
        "app/routes/card.jpg": Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(100 * 1024, 9)]) as unknown as string, "app/routes/blog/post.tsx": 'export default () => <div class="hero">post</div>;\n' },
      async ({ base, page }) => {
        const post = await page("/blog/post");
        const url = /background-image:url\(([^)]+)\)/.exec(post)?.[1]?.replace(/["']/g, "");
        // (relative, a page at /blog/post would have asked for /blog/hero-….png)
        expect(url).toMatch(/^\/hero-[a-z0-9]+\.png$/);
        // an image Bun wrote into the CSS (under 128 kB): taken out, a file of its own, not in the page
        expect(post).not.toContain("data:image/jpeg");
        const card = /\.card-bg\{background-image:url\("?([^")]+)"?\)/.exec(post)?.[1];
        expect(card).toMatch(/^\/_fk\/asset\/image-[a-z0-9]+\.jpg$/);
        expect((await fetch(base + card)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
        const res = await fetch(base + url);
        expect(res.status).toBe(200);
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(png));
      },
    );
  }, 60000);

  test("fk build: a route's CSS past 4 kB gzip is linked to its file (kept by the browser for every page), in the chain's order; the router counts it on the page", async () => {
    // (a large stylesheet: a font's hundreds of @font-face, a large Tailwind; here 600 distinct rules, past 4 kB in any gzip)
    const big = Array.from({ length: 600 }, (_, i) => `.r${i} { margin: ${i}px ${(i * 7) % 13}px; color: #${((i * 2654435761) >>> 8).toString(16).padStart(6, "0").slice(0, 6)}; }`).join("\n");
    await built({ "app/routes/global.css": "body { font-family: sans-serif }\n" + big }, async ({ dir, base, page }) => {
      const home = await page("/");
      const link = /<link rel="stylesheet" href="([^"]+\.css)">/.exec(home)?.[1];
      expect(link).toBeDefined();
      // linked before the page's own (small) CSS, written after it
      expect(home.indexOf(link!)).toBeLessThan(home.indexOf("<style>"));
      expect(home).not.toContain(".r399");
      expect(readFileSync(join(dir, link!.slice(1)), "utf8")).toContain(".r399");
      const res = await fetch(base + link);
      expect([res.status, res.headers.get("cache-control")]).toEqual([200, "public, max-age=31536000, immutable"]);
      // the router: the layout's CSS on the page, as a written one is (a navigation does not fetch it again)
      const [files, present] = JSON.parse(/<script type="application\/json" id="fk-css">([^<]*)<\/script>/.exec(home)![1]!) as [Record<string, string>, string[]];
      const layoutId = Object.entries(files).find(([, f]) => f === link)![0];
      expect(present).toContain(layoutId);
    });
  }, 60000);

  test("fk build: an @font-face's font a file of its own (not base64 in every page), its fallback fitted from its metrics, its regular face preloaded", async () => {
    const geist = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2"));
    const mono = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist-mono.woff2"));
    const css = `@font-face { font-family: Geist; src: url("./fonts/geist.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Geist Mono"; src: url("./fonts/geist-mono.woff2") format("woff2"); font-display: swap; }
@font-face { font-family: Geist; src: url("./fonts/geist.woff2") format("woff2"); font-style: italic; }
@font-face { font-family: Geist; src: url("./fonts/geist-cyrillic.woff2") format("woff2"); font-weight: 100 900; unicode-range: U+0400-045F; }
:root { --mono: "Geist Mono", monospace; }
body { font-family: Geist, system-ui, sans-serif; }
h1 { font: 700 2rem/1.2 Geist, sans-serif; }
`;
    // (a script's slice of it, another file: as a family split by unicode-range has)
    const cyrillic = Buffer.concat([geist, Buffer.from([0])]);
    await built({ "app/routes/global.css": css, "app/routes/fonts/geist.woff2": geist as unknown as string, "app/routes/fonts/geist-mono.woff2": mono as unknown as string, "app/routes/fonts/geist-cyrillic.woff2": cyrillic as unknown as string }, async ({ dir, base, page }) => {
      const home = await page("/");
      // the page carries no font: its CSS names the files
      expect(home).not.toContain("data:font");
      const cyr = readFileSync(join(dir, "..", "..", "routes", "fonts", "geist-cyrillic.woff2"));
      const all = readdirSync(join(dir, "_fk/font")).filter((f) => f.endsWith(".woff2")).sort();
      expect(all.length).toBe(3);
      // (the Cyrillic slice: written, never preloaded)
      const cyrFile = all.find((f) => new Uint8Array(readFileSync(join(dir, "_fk/font", f))).length === cyr.length)!;
      const files = all.filter((f) => f !== cyrFile);
      expect(files).toEqual([expect.stringMatching(/^geist-[a-z0-9]+\.woff2$/), expect.stringMatching(/^geist-mono-[a-z0-9]+\.woff2$/)]);
      // each family's fallbacks, fitted (Geist 2.8% wider than Arial and its twins, then Roboto's for Android; Geist Mono as
      // wide as Courier New), after it in each list
      expect(home).toMatch(/font-family:"Geist fallback";src:local\("Arial"\),local\("Helvetica"\),local\("Liberation Sans"\),local\("Arimo"\);size-adjust:102\.\d\d%;ascent-override:97\.\d\d%;descent-override:28\.\d\d%;line-gap-override:0\.00%/);
      expect(home).toContain('font-family:"Geist fallback android";src:local("Roboto")');
      expect(home).toContain('font-family:"Geist Mono fallback";src:local("Courier New"),local("Courier")');
      expect(home).toContain('font-family:Geist,"Geist fallback","Geist fallback android",system-ui');
      expect(home).toContain('--mono:"Geist Mono","Geist Mono fallback",monospace');
      expect(home).toMatch(/font:700 2rem\/1\.2 Geist,"Geist fallback","Geist fallback android",sans-serif/);
      // the Cyrillic slice's face (another script's) not in the head: in a stylesheet at the body's end, not holding
      // the first paint back; the Latin faces and the fallbacks in the head
      const head = home.slice(0, home.indexOf("</head>"));
      expect(head).not.toContain(cyrFile);
      const late = /<link rel="stylesheet" href="(\/_fk\/font\/late-[a-z0-9]+\.css)"><\/body>/.exec(home)?.[1];
      expect(late).toBeDefined();
      expect(readFileSync(join(dir, late!.slice(1)), "utf8")).toContain(cyrFile);
      expect((await fetch(base + late)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      // the regular faces preloaded (the italic one not, the Cyrillic slice not), each once
      const preloads = [...home.matchAll(/<link rel="preload" as="font" type="font\/woff2" crossorigin href="([^"]+)">/g)].map((m) => m[1]);
      expect(preloads).toEqual([`/_fk/font/${files[0]}`, `/_fk/font/${files[1]}`]);
      // sent as a built file: kept by the browser for good
      const res = await fetch(base + preloads[0]);
      expect([res.status, res.headers.get("cache-control"), res.headers.get("content-type")]).toEqual([200, "public, max-age=31536000, immutable", "font/woff2"]);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(geist));
    });
  }, 60000);

  test("fk build with routes/: CSS with `@view-transition { navigation: auto }` gets the router's navigations their view transitions", async () => {
    await built({ "app/routes/global.css": "body { font-family: sans-serif }\n@view-transition {\n  navigation: auto;\n}\n" }, async ({ dir, page }) => {
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("viewTransitions();");
      const js = readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      expect(js).toContain("startViewTransition");
      // its CSS reads no transition type: no code for one
      expect(js).not.toContain('add("layout")');
      // the rule reaches the page too: the browser's own, for a page load
      expect(await page("/")).toContain("@view-transition");
    });
    // in a stylesheet public/ has, linked by hand, reading the type `layout`: the layouts compared too
    await built({ "app/public/site.css": "@view-transition { navigation: auto }\n:active-view-transition-type(layout)::view-transition-old(root) { animation: none }\n" }, async ({ dir }) => {
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("viewTransitions(true, layoutTypes);");
      const js = readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
      expect(js).toContain('add("layout")');
    });
  }, 60000);

  /** The <style> in a page's head (none: ""). */
  const headStyle = (page: string) => /<head>[^]*?<style>([^]*?)<\/style>[^]*?<\/head>/.exec(page)?.[1] ?? "";

  test("fk build with routes/: each page's head has its own CSS and its layouts'; each route file's CSS file for the next pages, none with every page's; one name for a class everywhere", async () => {
    // (rules enough for its file to be worth compressing)
    const rules = Array.from({ length: 20 }, (_, i) => `.r${i} { margin: ${i}px }\n`).join("");
    await built({ "app/routes/global.css": 'body { font-family: sans-serif }\n.quote::after { content: "</style><script>x()</script>" }\n' + rules, "app/routes/error.tsx": "export default () => <h1>gone</h1>;\n" }, async ({ dir, page, base }) => {
      // a CSS file per route file with CSS, for the navigations to it: none with every page's
      const css = readdirSync(dir).filter((f) => f.endsWith(".css"));
      const sheets = css.map((f) => readFileSync(join(dir, f), "utf8"));
      expect(sheets.some((t) => t.includes("post_") && t.includes("card_"))).toBe(false);
      const home = await page("/");
      // which file is each route file's, and which the page has written in it
      const map = (html: string) => JSON.parse(/<script type="application\/json" id="fk-css">([^<]*)<\/script>/.exec(html)![1]!) as [Record<string, string>, string[]];
      const [files, inHome] = map(home);
      // an app with CSS: the client links the next pages' files
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).toContain("styles: routeStyles");
      // its CSS does not ask for view transitions: no code for them
      expect(readFileSync(join(dir, "../../.fk/client.ts"), "utf8")).not.toContain("viewTransitions");
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) expect(readFileSync(join(dir, f), "utf8")).not.toContain("startViewTransition");
      expect(Object.values(files).map((u) => u.slice(1)).sort()).toEqual([...css].sort());
      const text = (id: string) => readFileSync(join(dir, files[id]!), "utf8");
      // the home's: the layout's and its own (with the card's module)
      expect(inHome).toHaveLength(2);
      expect(inHome.some((id) => text(id).includes("body{font-family:sans-serif}"))).toBe(true);
      expect(inHome.some((id) => text(id).includes("card_"))).toBe(true);
      const postsId = Object.keys(files).find((id) => text(id).includes("post_"))!;
      const sheet = text(postsId);
      const [card, title] = classes(home) as [string, string];
      expect(card).toMatch(/^card_[\w-]+$/);
      expect(title).toMatch(/^base_[\w-]+ title_[\w-]+$/);
      // the home's head: the layout's global CSS and the card's module, not the posts' module
      const style = headStyle(home);
      for (const name of [card, ...title.split(" ")]) expect(style).toContain(`.${name}{`);
      expect(style).toContain("body{font-family:sans-serif}");
      expect(style).not.toContain("post_");
      // a </style> in the CSS cannot end the element (escaped: CSS reads it the same)
      expect(style).toContain('content:"<\\/style><script>x()</script>"');
      expect(home.match(/<\/style>/g)).toHaveLength(1);
      // no stylesheet linked: the next pages' CSS comes with them
      expect(links(home)).toEqual([]);
      expect(home).toMatch(/<\/script><\/body><\/html>$/);
      expect(sheet).toMatch(/\.post_[\w-]+\{/);
      expect(sheet).not.toContain(card);
      // the browser's code names them as the server did (hydration)
      const scripts = readdirSync(dir).filter((f) => f.endsWith(".js"));
      expect(scripts.some((f) => readFileSync(join(dir, f), "utf8").includes(`"${card}"`))).toBe(true);
      const layoutId = inHome.find((id) => text(id).includes("body{"))!;
      const res = await fetch(base + files[layoutId], { headers: { "accept-encoding": "br" } });
      expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("content-type")).toStartWith("text/css");
      expect(res.headers.get("content-encoding")).toBe("br");
      // a static page: its own module and the layout's, not the card's
      const posts = await page("/posts");
      const postStyle = headStyle(posts);
      expect(postStyle).toContain(`.${classes(posts)[0]}{`);
      expect(postStyle).toContain("body{font-family:sans-serif}");
      expect(postStyle).not.toContain(card);
      expect(links(posts)).toEqual([]);
      expect(map(posts)[1]).toContain(postsId);
      expect(map(posts)[1]).not.toContain(inHome.find((id) => text(id).includes("card_")));
      // no page there: its error page's, inside the root layout
      const missing = headStyle(await page("/nothing"));
      expect(missing).toContain("body{font-family:sans-serif}");
      expect(missing).not.toContain(card);
      // the scripts each page needs, named in its head: fetched side by side, not each once the one before has loaded
      const preloads = (html: string) => [...html.matchAll(/<link rel="preload" as="script" crossorigin href="([^"]+)">/g)].map((m) => m[1]!);
      const homeJs = preloads(home);
      const postsJs = preloads(posts);
      const entry = /<script type="module" src="([^"]+)">/.exec(home)![1]!;
      expect(homeJs[0]).toBe(entry);
      expect(postsJs[0]).toBe(entry);
      for (const u of [...homeJs, ...postsJs]) expect(existsSync(join(dir, u))).toBe(true);
      // the same entry and layout, each its own page's chunk; every one once
      expect(new Set(homeJs).size).toBe(homeJs.length);
      const own = (a: string[], b: string[]) => a.filter((u) => !b.includes(u));
      expect(own(homeJs, postsJs)).toHaveLength(1);
      expect(own(postsJs, homeJs)).toHaveLength(1);
      expect(readFileSync(join(dir, own(homeJs, postsJs)[0]!), "utf8")).toContain(card);
      // in the head, before the page
      expect(home.indexOf('rel="preload"')).toBeLessThan(home.indexOf("</head>"));
    });
  }, 60000);

  // a server of its own (no routes/): the client's CSS as one stylesheet
  const OWN: Record<string, string> = {
    "app/server.tsx": `import { renderToResponse } from "fk/server";
import { App } from "./App";
export default (request: Request) => renderToResponse(() => <App />, { request });
`,
    "app/client.tsx": `import { hydrate } from "fk";
import { App } from "./App";
hydrate(() => <App />);
`,
    "app/App.tsx": `import "./routes/global.css";
import { Card } from "./components/card";
export const App = () => <Card title="home" />;
`,
  };

  test("fk build server.tsx: a small stylesheet (4 kB gzip at most) is written in each page's head, a larger one is a file each page links", async () => {
    await built(OWN, async ({ dir, page }) => {
      expect(readdirSync(dir).filter((f) => f.endsWith(".css"))).toEqual([]);
      const home = await page("/");
      expect(links(home)).toEqual([]);
      const [card] = classes(home) as [string];
      expect(headStyle(home)).toContain(`.${card}{`);
      expect(headStyle(home)).toContain("body{font-family:sans-serif}");
      // the client's script named in the head too
      const entry = /<script type="module" src="([^"]+)">/.exec(home)![1]!;
      expect(home).toContain(`<link rel="preload" as="script" crossorigin href="${entry}"></head>`);
    }, ["server.tsx"], "app/routes/layout");
    // ~6 kB gzip of rules, every one its own
    let big = "";
    for (let i = 0, x = 7; i < 400; i++) big += `.r${i} { color: #${(x = (x * 48271) % 2147483647).toString(16).slice(-6).padStart(6, "0")}; margin: ${x % 97}px ${x % 89}px }\n`;
    await built({ ...OWN, "app/routes/global.css": big }, async ({ dir, page }) => {
      const css = readdirSync(dir).filter((f) => f.endsWith(".css"));
      expect(css).toHaveLength(1);
      expect(Bun.gzipSync(readFileSync(join(dir, css[0]!))).length).toBeGreaterThan(4096);
      const home = await page("/");
      expect(home).toMatch(new RegExp(`<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/${css[0]!.replace(".", "\\.")}"><link rel="preload" as="script" crossorigin href="[^"]+"></head>`));
      expect(home).not.toContain("<style>");
    }, ["server.tsx"], "app/routes/layout");
  }, 60000);

  test("fk build server.tsx: a font's faces for other scripts at each page's end, its Latin face and fallbacks in the head (written or linked)", async () => {
    const geist = readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2"));
    // (a Chinese slice of it, another file: as a font split by unicode-range has)
    const han = Buffer.concat([geist, Buffer.from([0])]);
    const css = `@font-face { font-family: Noto; src: url("./fonts/latin.woff2") format("woff2"); unicode-range: U+0000-00FF; }
@font-face { font-family: Noto; src: url("./fonts/han.woff2") format("woff2"); unicode-range: U+4E00-9FFF; }
body { font-family: Noto, sans-serif; }
`;
    const fonts = { "app/routes/fonts/latin.woff2": geist as unknown as string, "app/routes/fonts/han.woff2": han as unknown as string };
    const hanFile = (dir: string) => readdirSync(join(dir, "_fk/font")).find((f) => f.endsWith(".woff2") && readFileSync(join(dir, "_fk/font", f)).length === han.length)!;
    const check = async (dir: string, base: string, home: string) => {
      const head = home.slice(0, home.indexOf("</head>"));
      const file = hanFile(dir);
      // the Chinese face not in the head (the Latin one and its fallbacks there: written, or in its file below)
      expect(head).not.toContain(file);
      const late = /<link rel="stylesheet" href="(\/_fk\/font\/late-[a-z0-9]+\.css)"><\/body>/.exec(home)?.[1];
      expect(late).toBeDefined();
      expect(readFileSync(join(dir, late!.slice(1)), "utf8")).toContain(file);
      expect((await fetch(base + late)).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      return head;
    };
    // small: written in the head
    await built({ ...OWN, "app/routes/global.css": css, ...fonts }, async ({ dir, base, page }) => {
      const head = await check(dir, base, await page("/"));
      expect(head).toContain("<style>");
      expect(head).toContain('font-family:"Noto fallback"');
    }, ["server.tsx"], "app/routes/layout");
    // past 4 kB gzip: what is left linked in the head, a file of its own without the Chinese face
    let big = "";
    for (let i = 0, x = 7; i < 400; i++) big += `.r${i} { color: #${(x = (x * 48271) % 2147483647).toString(16).slice(-6).padStart(6, "0")}; margin: ${x % 97}px ${x % 89}px }\n`;
    await built({ ...OWN, "app/routes/global.css": css + big, ...fonts }, async ({ dir, base, page }) => {
      const home = await page("/");
      const head = await check(dir, base, home);
      const link = /<link rel="stylesheet" href="(\/_fk\/font\/critical-[a-z0-9]+\.css)">/.exec(head)?.[1];
      expect(link).toBeDefined();
      const critical = readFileSync(join(dir, link!.slice(1)), "utf8");
      expect(critical).toContain(".r399");
      expect(critical).not.toContain(hanFile(dir));
      expect(critical).toContain('font-family:"Noto fallback"');
      expect(head).not.toContain("<style>");
    }, ["server.tsx"], "app/routes/layout");
  }, 60000);

  test("fk dev: the head links Bun's dev server's CSS, the server has the names; a class added to a module is there on the next page", async () => {
    const d = await devApp(APP, "app");
    try {
      const page = await (await fetch(d.base + "/")).text();
      const sheets = links(page);
      expect(sheets.length).toBeGreaterThan(0);
      expect(page).toMatch(/<head>.*<link rel="stylesheet" href="\/_bun\/asset\/[^"]+\.css">.*<\/head>/);
      const css = (await Promise.all(sheets.map(async (h) => (await fetch(d.base + h)).text()))).join("\n");
      const [card, title] = classes(page) as [string, string];
      for (const name of [card, ...title.split(" ")]) expect(css).toContain(`.${name} {`);
      // the browser's bundle has the names too, the server's (Bun's dev server drops a CSS module's
      // JavaScript: `s` was a binding never declared, a ReferenceError on hydrating)
      const scripts = [...page.matchAll(/src="(\/_bun\/client\/[^"]+\.js)"/g)].map((m) => m[1]!);
      const client = (await Promise.all(scripts.map(async (s) => (await fetch(d.base + s)).text()))).join("\n");
      expect(client).not.toContain("import_card_module");
      expect(client).toContain(JSON.stringify(card));
      expect(client).toContain(JSON.stringify(title));
      // the class used before it exists (undefined), then written into the module alone
      d.write("app/components/card.tsx", APP["app/components/card.tsx"]!.replace("class={s.card}", "class={`${s.card} ${s.wide}`}"));
      for (let i = 0; i < 100 && !classes(await (await fetch(d.base + "/")).text())[0]!.includes("undefined"); i++) await Bun.sleep(50);
      d.write("app/components/card.module.css", APP["app/components/card.module.css"] + ".wide { width: 100% }\n");
      let now = "";
      for (let i = 0; i < 100 && !/ wide_[\w-]+$/.test((now = classes(await (await fetch(d.base + "/")).text())[0]!)); i++) await Bun.sleep(50);
      expect(now).toBe(`${card} ${card.replace("card_", "wide_")}`);
    } finally {
      await d.stop();
    }
  }, 60000);
});
