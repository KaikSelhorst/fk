// The files only the server's code imports (a load's image), run as real processes: fk build (Bun's server,
// --compile, --static, --target cloudflare, --base) and fk dev. What goes to the browser, and what stays private.
import { afterAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLI, devApp, freePort } from "./cli-helpers";

const bytes = (n: number) => String.fromCharCode(n).repeat(3000);
const SVG = `<svg xmlns="http://www.w3.org/2000/svg">${"<g></g>".repeat(300)}</svg>`;
const APP: Record<string, string> = {
  "package.json": '{ "name": "shop" }',
  "cover.png": bytes(1),
  "shared.png": bytes(2),
  "stamp.png": bytes(3),
  "logo.svg": SVG,
  "secret.pem": "the key",
  // (in a module of its own, exported from there, and imported when called)
  "lib/images.ts": 'export { default as logo } from "../logo.svg";\nexport const late = async () => (await import("../cover.png")).default;\n',
  "routes/index.tsx": `import { join } from "node:path";
import type { PageProps } from "fk/routes";
import cover from "../cover.png";
import shared from "../shared.png";
import { late, logo } from "../lib/images";
import secret from "../secret.pem" with { type: "file" };
import stamp from "../stamp.png" with { type: "file" };
// (its path on the disk in fk dev, its URL's name beside server.js in a build)
const read = async (file: string) => ((await Bun.file(file).exists()) ? Bun.file(file) : Bun.file(join(import.meta.dir, file)));
export const load = async () => ({ cover, logo, late: await late(), key: (await (await read(secret)).text()).length, stamp: (await read(stamp)).size });
export default (p: PageProps<typeof load>) => (
  <main>
    <img id="cover" src={p.data.cover} />
    <img id="late" src={p.data.late} />
    <img id="logo" src={p.data.logo} />
    <img id="shared" src={shared} />
    <p>
      {p.data.key} {p.data.stamp}
    </p>
  </main>
);
`,
};
/** The app with its page written once, and no Bun API (a Worker has none). */
const STATIC: Record<string, string> = {
  ...APP,
  "routes/index.tsx": `import { prerender, type PageProps } from "fk/routes";
import cover from "../cover.png";
import shared from "../shared.png";
import secret from "../secret.pem" with { type: "file" };
export const paths = prerender();
export const load = () => ({ cover, key: secret.length > 0 });
export default (p: PageProps<typeof load>) => <main><img id="cover" src={p.data.cover} /><img id="shared" src={shared} />{p.data.key}</main>;
`,
  "routes/live.tsx": `import type { PageProps } from "fk/routes";
import cover from "../cover.png";
import shared from "../shared.png";
export const load = () => ({ cover });
export default (p: PageProps<typeof load>) => <main><img id="cover" src={p.data.cover} /><img id="shared" src={shared} /></main>;
`,
};

const tops: string[] = [];
afterAll(() => {
  for (const t of tops) rmSync(t, { recursive: true, force: true });
});
/** An app written in test/ (fk resolves from the repository). */
function app(files: Record<string, string>) {
  const top = mkdtempSync(join(import.meta.dir, ".fk-assets-"));
  tops.push(top);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(top, f, ".."), { recursive: true });
    writeFileSync(join(top, f), text);
  }
  const build = (...args: string[]) => {
    const r = Bun.spawnSync([process.execPath, CLI, "build", ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
    return { code: r.exitCode, err: r.stderr.toString().replace(/\x1b\[[0-9;]*m/g, "") };
  };
  return { top, dist: join(top, "dist"), build };
}
/** Each <img> of a page: its id, its URL. */
const images = (html: string) => Object.fromEntries([...html.matchAll(/<img id="(\w+)" src="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
const files = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => f.replaceAll("\\", "/"));

/** Runs a built server (`cmd`), and gives what `use` does with its URL. */
async function served(cmd: string[], cwd: string, use: (base: string) => Promise<void>) {
  const port = freePort();
  const proc = Bun.spawn(cmd, { cwd, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" }, stdout: "ignore", stderr: "inherit" });
  try {
    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 15000;
    // (any answer: under --base, the root is a 404)
    while (!(await fetch(`${base}/up`).then(() => true, () => false)) && Date.now() < deadline) await Bun.sleep(50);
    await use(base);
  } finally {
    proc.kill();
    await proc.exited;
  }
}

describe("a file only the server's code imports (#456)", () => {
  test("fk build: a load's image is sent, immutable and compressed; a file imported as one stays private, read from the disk", async () => {
    const { top, dist, build } = app(APP);
    expect(build()).toEqual({ code: 0, err: "" });
    const check = async (base: string) => {
      const html = await (await fetch(base + "/")).text();
      const img = images(html);
      expect(img).toEqual({
        cover: expect.stringMatching(/^\/cover-\w{8}\.png$/),
        late: img.cover!,
        logo: expect.stringMatching(/^\/logo-\w{8}\.svg$/),
        shared: expect.stringMatching(/^\/shared-\w{8}\.png$/),
      });
      const cover = await fetch(base + img.cover);
      expect([cover.status, cover.headers.get("content-type"), cover.headers.get("cache-control")]).toEqual([200, "image/png", "public, max-age=31536000, immutable"]);
      expect(await cover.text()).toBe(APP["cover.png"]!);
      const logo = await fetch(base + img.logo, { headers: { "accept-encoding": "br" } });
      expect([logo.status, logo.headers.get("content-encoding"), logo.headers.get("cache-control")]).toEqual([200, "br", "public, max-age=31536000, immutable"]);
      expect(await logo.text()).toBe(SVG);
      expect((await fetch(base + img.shared)).status).toBe(200);
      return html;
    };
    const own = readdirSync(dist).filter((f) => /^(secret|stamp)-/.test(f)).sort();
    expect(own.map((f) => f.replace(/-\w{8}/, ""))).toEqual(["secret.pem", "stamp.png"]);
    await served([process.execPath, join(dist, "server.js")], top, async (base) => {
      expect((await check(base)).replace(/<!--[^>]*-->/g, "")).toContain("7 3000");
      for (const f of own) expect((await fetch(`${base}/${f}`)).status).toBe(404);
    });
    expect(files(join(dist, "client")).filter((f) => /secret|stamp/.test(f))).toEqual([]);

    // its own dist/ built over, --compile too: the images in the executable
    expect(build("--compile")).toEqual({ code: 0, err: "" });
    const alone = join(top, "alone");
    mkdirSync(alone);
    const exe = process.platform === "win32" ? "server.exe" : "server";
    cpSync(join(dist, exe), join(alone, exe));
    const cover = files(join(dist, "client")).find((f) => /^cover-/.test(f))!;
    await served([join(alone, exe)], alone, async (base) => {
      expect(await (await fetch(`${base}/${cover}`)).text()).toBe(APP["cover.png"]!);
    });
    expect(build()).toEqual({ code: 0, err: "" });

    // files of yours beside them, named as they are, one with the name of an image sent: refused, kept
    const mine = [cover, "photo-abcdefgh.png"];
    for (const f of mine) writeFileSync(join(dist, f), "mine");
    const refused = build();
    expect(refused.code).toBe(1);
    expect(/did not write \(([^)]*)\)/.exec(refused.err)?.[1]?.split(", ").sort()).toEqual(mine);
    for (const f of mine) expect(readFileSync(join(dist, f), "utf8")).toBe("mine");
  }, 90000);

  test("fk build: a file of another type stays private, with a warning that says what to write", () => {
    const { dist, build } = app({
      "notes.pem": "the key",
      "routes/index.tsx": 'import notes from "../notes.pem";\nexport const load = () => ({ notes });\nexport default (p: { data: { notes: string } }) => <a href={p.data.notes}>notes</a>;\n',
    });
    const { code, err } = build();
    expect(code).toBe(0);
    expect(err).toMatch(/^fk \S*routes\/index\.tsx: notes\.pem is not sent to the browser: .*import it with \{ type: "file" \}.*public\//);
    expect(err.trim().split("\n").length).toBe(1);
    expect(files(join(dist, "client")).filter((f) => /notes/.test(f))).toEqual([]);
  }, 30000);

  test("--base: the image's URL has it, and the server answers there", async () => {
    const { top, dist, build } = app(STATIC);
    expect(build("--base", "/repo")).toEqual({ code: 0, err: "" });
    await served([process.execPath, join(dist, "server.js")], top, async (base) => {
      const page = images(await (await fetch(base + "/repo/")).text());
      expect(page.cover).toMatch(/^\/repo\/cover-\w{8}\.png$/);
      expect(images(await (await fetch(base + "/repo/live")).text())).toEqual(page);
      for (const url of Object.values(page)) expect((await fetch(base + url)).status).toBe(200);
    });
  }, 30000);

  test("--static: the image is a file of the site; a private one is not", () => {
    const { "routes/live.tsx": _, ...pages } = STATIC;
    const { dist, build } = app(pages);
    expect(build("--static", "--base", "/repo")).toEqual({ code: 0, err: "" });
    const page = images(readFileSync(join(dist, "index.html"), "utf8"));
    expect(Object.keys(page)).toEqual(["cover", "shared"]);
    expect(readFileSync(join(dist, page.cover!.replace("/repo/", "")), "utf8")).toBe(APP["cover.png"]!);
    expect(existsSync(join(dist, page.shared!.replace("/repo/", "")))).toBe(true);
    expect(files(dist).filter((f) => /secret/.test(f))).toEqual([]);
    expect(build("--static", "--base", "/repo")).toEqual({ code: 0, err: "" });
  }, 30000);

  test.each([[""], ["/repo"]])("--target cloudflare, --base %p: one URL in the Worker, a prerendered page and the assets (#460)", (base) => {
    const { dist, build } = app(STATIC);
    const args = ["--target", "cloudflare", ...(base === "" ? [] : ["--base", base])];
    expect(build(...args)).toEqual({ code: 0, err: "" });
    const assets = join(dist, "assets");
    const page = images(readFileSync(join(assets, base, "_fk/static/0.html"), "utf8"));
    expect(Object.keys(page)).toEqual(["cover", "shared"]);
    const worker = readFileSync(join(dist, "worker.js"), "utf8");
    for (const [name, url] of Object.entries(page)) {
      expect(url).toMatch(new RegExp(`^${base}/_fk/${name}-\\w{8}\\.png$`));
      expect(worker).toContain(`"${url}"`);
      expect(readFileSync(join(assets, url), "utf8")).toBe(APP[`${name}.png`]!);
    }
    expect(files(assets).filter((f) => /secret/.test(f))).toEqual([]);
    // the Worker's own copies: nothing serves them
    expect(readdirSync(dist).sort()).toEqual(["assets", "worker.js", "worker.js.map", "wrangler.json"]);
    expect(build(...args)).toEqual({ code: 0, err: "" });
  }, 30000);

  test("fk dev: the image by a URL of fk's, never its path on the disk; no other file is read", async () => {
    const dev = await devApp(APP, ".");
    try {
      const html = await (await fetch(dev.base + "/")).text();
      expect(html).not.toContain(dev.top);
      const img = images(html);
      for (const url of Object.values(img)) expect(url).toMatch(/^\/__fk\/asset\/\w+\.(png|svg)$/);
      expect(img.late).toBe(img.cover!);
      const cover = await fetch(dev.base + img.cover);
      expect([cover.status, cover.headers.get("content-type"), await cover.text()]).toEqual([200, "image/png", APP["cover.png"]!]);
      expect(await (await fetch(dev.base + img.logo)).text()).toBe(SVG);
      // the private ones: read by the server, their paths
      expect(html.replace(/<!--[^>]*-->/g, "")).toContain("7 3000");
      // the image saved again: as it is now
      dev.write("cover.png", "changed");
      expect(await (await fetch(dev.base + img.cover)).text()).toBe("changed");
      // a path of the disk, whole or from there: not a file fk sends
      for (const path of [join(dev.top, "secret.pem"), join(dev.top, "cover.png"), "/cover.png", "/secret.pem", "/..%2f..%2fsecret.pem"]) {
        const r = await fetch(`${dev.base}/__fk/asset${path}`);
        expect([path, r.status]).toEqual([path, 404]);
      }
    } finally {
      await dev.stop();
    }
  }, 30000);
});
