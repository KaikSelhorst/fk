// The fk CLI (bin/fk.ts) and plugin, run as real processes: its commands and flags, fk dev's host and SIGTERM, the plugin, the routes' types, environment variables.
import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fk } from "../src/build/plugin";
import { CLI, EXAMPLE, freePort, lanAddress, reachable, devTemps, dev, devWith } from "./cli-helpers";

describe("cli", () => {
  test("flags may come before the entry, or with no entry at all", async () => {
    const out = mkdtempSync(join(tmpdir(), "fk-cli-"));
    try {
      const r = Bun.spawnSync([process.execPath, CLI, "build", "--outdir", out], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(0);
      expect(existsSync(join(out, "index.html"))).toBe(true);
      // no source map beside a page's scripts, nor the comment asking for one
      const files = readdirSync(out);
      expect(files.filter((f) => f.endsWith(".map"))).toEqual([]);
      for (const f of files.filter((f) => f.endsWith(".js"))) expect(readFileSync(join(out, f), "utf8")).not.toContain("sourceMappingURL");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 30000);

  test("an outdir that is a link: its folder gets the build, the link stays; the last build back when one fails or was killed (#301)", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-page-"));
    try {
      mkdirSync(join(dir, "routes"));
      mkdirSync(join(dir, "real"));
      symlinkSync("real", join(dir, "out"));
      const page = (code: string) => writeFileSync(join(dir, "routes/index.tsx"), code);
      const build = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "build", "--outdir", "out", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      const kept = () => [lstatSync(join(dir, "out")).isSymbolicLink(), readdirSync(join(dir, "real")).sort()];
      const whole = ["client", "server.js", "server.js.map"];
      page("export default () => <p>one</p>;\n");
      for (let i = 0; i < 2; i++) {
        expect(build().exitCode).toBe(0);
        expect(kept()).toEqual([true, whole]);
      }
      const last = readFileSync(join(dir, "real/server.js"), "utf8");
      page("export default () => <p>two</b>;\n");
      expect(build().exitCode).toBe(1);
      expect(kept()).toEqual([true, whole]);
      expect(readFileSync(join(dir, "real/server.js"), "utf8")).toBe(last);
      // killed as it built: what it had written, beside the last build
      mkdirSync(join(dir, "real/.fk-previous"));
      for (const n of whole) renameSync(join(dir, "real", n), join(dir, "real/.fk-previous", n));
      mkdirSync(join(dir, "real/client"));
      expect(build().exitCode).toBe(1);
      expect(kept()).toEqual([true, whole]);
      expect(readFileSync(join(dir, "real/server.js"), "utf8")).toBe(last);
      page("export default () => <p>three</p>;\n");
      expect(build().exitCode).toBe(0);
      expect(kept()).toEqual([true, whole]);
      // a static site too, over it
      expect(build("--static").exitCode).toBe(0);
      expect(kept()[0]).toBe(true);
      expect(readdirSync(join(dir, "real"))).toContain("index.html");
      expect(readdirSync(join(dir, "real"))).not.toContain(".fk-previous");
      expect(build("--static").exitCode).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  test("a build that fails leaves nothing of its own behind: in .fk/, in the temporary folder (#302)", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-page-"));
    const temp = mkdtempSync(join(tmpdir(), "fk-cli-"));
    try {
      mkdirSync(join(dir, "routes"));
      writeFileSync(join(dir, "package.json"), '{ "name": "left" }');
      const build = (code: string, ...a: string[]) => {
        writeFileSync(join(dir, "routes/index.tsx"), 'import { prerender } from "fk/routes";\nexport const paths = prerender();\n' + code);
        const r = Bun.spawnSync([process.execPath, CLI, "build", ...a], { cwd: dir, env: { ...process.env, TMPDIR: temp }, stdout: "pipe", stderr: "pipe" });
        return [r.exitCode, readdirSync(temp).filter((f) => f.startsWith("fk-")), readdirSync(join(dir, ".fk")).filter((f) => f === "prerender.ts" || f === "static.ts")];
      };
      for (const args of [[], ["--static"], ["--target", "cloudflare"]]) {
        expect(build('export default () => { throw new Error("no page"); };\n', ...args)).toEqual([1, [], []]);
        expect(build('import "./none";\nexport default () => <p>x</p>;\n', ...args)).toEqual([1, [], []]);
      }
      expect(build("export default () => <p>x</p>;\n")).toEqual([0, [], []]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(temp, { recursive: true, force: true });
    }
  }, 60000);

  test("a folder of yours whose entries have a build's names (server/, client/, assets/): refused, kept (#273)", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-page-"));
    try {
      cpSync(EXAMPLE, dir, { recursive: true });
      rmSync(join(dir, "dist"), { recursive: true, force: true });
      const files = ["packages/server/index.ts", "packages/client/main.ts", "lib/assets/logo.svg", "api/server.js", "api/client/main.js", "bundles/server.js/a.js", "bundles/server.js.map/a.js", "bundles/client/a.js", "styles/server.css.map", "styles/client/a.js"];
      for (const f of files) {
        mkdirSync(join(dir, f, ".."), { recursive: true });
        writeFileSync(join(dir, f), "mine");
      }
      for (const [out, names] of [["packages", "client, server"], ["lib", "assets"], ["api", "client, server.js"], ["bundles", "client, server.js, server.js.map"], ["styles", "client, server.css.map"]] as const) {
        const r = Bun.spawnSync([process.execPath, CLI, "build", "--outdir", out], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        expect(r.exitCode).toBe(1);
        const found = /has files fk build did not write \(([^)]*)\)/.exec(r.stderr.toString())?.[1];
        expect(found?.split(", ").sort().join(", ")).toBe(names);
      }
      for (const f of files) expect(readFileSync(join(dir, f), "utf8")).toBe("mine");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);

  test("an app importing CSS and images builds again over its own dist/, --compile too, and over one from fk 0.57.4 (#430)", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-page-"));
    try {
      const dist = join(dir, "dist");
      mkdirSync(join(dir, "routes"));
      // (past 128 kB: a file, not written into the CSS)
      writeFileSync(join(dir, "routes/photo.png"), Buffer.alloc(200_000, 1));
      writeFileSync(join(dir, "routes/hero.png"), Buffer.alloc(200_000, 2));
      writeFileSync(join(dir, "routes/app.css"), '.a { background: url("./hero.png") }\n');
      writeFileSync(join(dir, "routes/index.tsx"), 'import "./app.css";\nimport photo from "./photo.png";\nexport default () => <img class="a" src={photo} />;\n');
      const build = (...a: string[]) => {
        const r = Bun.spawnSync([process.execPath, CLI, "build", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        return [r.exitCode, r.stderr.toString(), readdirSync(dist).sort()];
      };
      const whole = ["client", "server.js", "server.js.map"];
      expect(build()).toEqual([0, "", whole]);
      expect(build("--compile")).toEqual([0, "", [...whole, process.platform === "win32" ? "server.exe" : "server"].sort()]);
      expect(build()).toEqual([0, "", whole]);
      // the images are the client's, the page's URL naming one
      const images = readdirSync(join(dist, "client")).filter((f) => f.endsWith(".png")).sort();
      expect(images.map((f) => f.replace(/-[a-z0-9]{8}\./, "."))).toEqual(["hero.png", "photo.png"]);
      expect(readFileSync(join(dist, "server.js"), "utf8")).toContain(`"/${images[1]}"`);
      // what fk 0.57.4 left beside server.js: the CSS's map, the server's copies of the images
      const old = () => {
        writeFileSync(join(dist, "server.css.map"), "{}");
        for (const f of images) cpSync(join(dist, "client", f), join(dist, f));
      };
      old();
      expect(build()).toEqual([0, "", whole]);
      // a file of yours beside them, named as they are: refused, kept
      old();
      writeFileSync(join(dist, "photo-abcdefgh.png"), "mine");
      writeFileSync(join(dist, images[0]!), "mine");
      const [code, err] = build();
      expect(code).toBe(1);
      expect(/did not write \(([^)]*)\)/.exec(err as string)?.[1]?.split(", ").sort()).toEqual([images[0]!, "photo-abcdefgh.png"]);
      expect(readFileSync(join(dist, "photo-abcdefgh.png"), "utf8")).toBe("mine");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60000);

  test("fk build index.html: the outdir checked and emptied as with routes/ (#148)", () => {
    const dir = mkdtempSync(join(import.meta.dir, ".fk-page-"));
    try {
      cpSync(EXAMPLE, dir, { recursive: true });
      rmSync(join(dir, "dist"), { recursive: true, force: true });
      const source = readFileSync(join(dir, "index.html"), "utf8");
      const build = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "build", ...a], { cwd: dir, stdout: "pipe", stderr: "pipe" });
      const here = build("--outdir", ".");
      expect(here.exitCode).toBe(1);
      expect(here.stderr.toString()).toContain("is the app's folder");
      expect(readFileSync(join(dir, "index.html"), "utf8")).toBe(source);
      expect(build().exitCode).toBe(0);
      writeFileSync(join(dir, "dist", "chunk-old.js"), "");
      // a file fk did not write: refused
      expect(build().exitCode).toBe(1);
      rmSync(join(dir, "dist", "chunk-old.js"));
      expect(build().exitCode).toBe(0);
      expect(build().exitCode).toBe(0);
      expect(readdirSync(join(dir, "dist"))).toContain("index.html");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30000);

  test("a missing value or an unknown option is an error with the usage", () => {
    for (const args of [["build", "--outdir"], ["build", "--outdir", "--port"], ["dev", "--nope"], ["build", "a.html", "b.html"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain("usage:");
    }
  });

  test("an option the command does not take, a value that is an option, a short option: errors naming them; --help and -h on a command, the usage (#247)", () => {
    const err = (...args: string[]) => {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(1);
      return r.stderr.toString();
    };
    expect(err("build", "--host")).toContain("--host is not an option of fk build: fk build takes --outdir, --client, --base, --static, --target, --compile");
    expect(err("build", "--port", "9")).toContain("--port is not an option of fk build");
    expect(err("check", "--outdir", "x")).toContain("--outdir is not an option of fk check: fk check takes --json, --client");
    expect(err("check", "--port", "1")).toContain("--port is not an option of fk check");
    expect(err("build", "--client", "nope.tsx")).toContain("--client names a server entry's client (fk build server.tsx --client app.tsx): fk expected a server's .tsx entry, and found index.html");
    expect(err("build", "--outdir", "-x")).toContain("--outdir needs a value, and found -x");
    expect(err("build", "-o", "x")).toContain("unknown option -o");
    for (const args of [["build", "--help"], ["build", "-h"], ["dev", "index.html", "-h"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect([r.exitCode, r.stdout.toString().includes("usage:")]).toEqual([0, true]);
    }
  });

  test("a command fk does not have is an error naming it; none, or help, is the usage (#30)", () => {
    for (const args of [["biuld"], ["serve", "--port", "3000"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain(`fk expected a command, dev, build, check or messages, and found ${args[0]}`);
    }
    for (const args of [[], ["help"], ["--help"], ["-h"]]) {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd: EXAMPLE });
      expect(r.exitCode).toBe(0);
      expect(r.stdout.toString()).toContain("usage:");
    }
  });

  test("with nothing to run, fk says what it looks for (not a module error)", () => {
    const dir = mkdtempSync(join(tmpdir(), "fk-cli-"));
    try {
      mkdirSync(join(dir, "src", "pages"), { recursive: true });
      for (const command of ["dev", "build"]) {
        const r = Bun.spawnSync([process.execPath, CLI, command], { cwd: dir });
        expect(r.exitCode).toBe(1);
        const err = r.stderr.toString();
        expect(err).toContain("looks for a routes/ folder or an index.html");
        expect(err).toContain("src/pages/ found");
        expect(err).not.toContain("Cannot find module");
      }
      const r = Bun.spawnSync([process.execPath, CLI, "dev", "app.html"], { cwd: dir });
      expect(r.exitCode).toBe(1);
      expect(r.stderr.toString()).toContain("app.html: fk expected a folder holding routes/, an index.html or a server's .tsx, and found nothing there");
      // not the command written wrong: no usage after it
      expect(r.stderr.toString()).not.toContain("usage:");
      // a folder given without routes/ in it
      const s = Bun.spawnSync([process.execPath, CLI, "dev", "./src/"], { cwd: dir });
      expect(s.exitCode).toBe(1);
      expect(s.stderr.toString()).toContain("has no routes/ folder");
      expect(s.stderr.toString()).toContain("src/pages/ found: fk's pages go in src/routes/");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("fk dev serves this machine only; --host serves the network", async () => {
    const lan = lanAddress();
    const local = await dev();
    try {
      if (lan) expect(await reachable(`http://${lan}:${local.port}/`)).toBe(false);
    } finally {
      local.proc.kill("SIGINT");
      await local.proc.exited;
    }
    if (!lan) return; // no network address to check --host against
    const host = await dev("--host");
    try {
      expect(await reachable(`http://${lan}:${host.port}/`)).toBe(true);
    } finally {
      host.proc.kill("SIGINT");
      await host.proc.exited;
    }
  }, 40000);

  test("SIGTERM stops the server (no orphan on the port) and removes its temporary config", async () => {
    // its own temporary folder: other test files run fk dev meanwhile
    const tmp = mkdtempSync(join(tmpdir(), "fk-test-tmp-"));
    try {
      const { proc, port } = await devWith({ TMPDIR: tmp });
      expect(devTemps(tmp).length).toBe(1);
      proc.kill("SIGTERM");
      await proc.exited;
      expect(await reachable(`http://localhost:${port}/`)).toBe(false);
      expect(devTemps(tmp)).toEqual([]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 30000);

  test("the plugin skips node_modules with either path separator", async () => {
    // a backslash is a plain character in a Linux file name: this path reads
    // as a Windows one to the plugin's check
    const dir = mkdtempSync(join(tmpdir(), "fk-plugin-"));
    try {
      const nested = join(dir, "app\\node_modules\\lib");
      mkdirSync(nested, { recursive: true });
      const file = join(nested, "view.tsx");
      const source = "export const v = <p class=\"a\">x</p>;\n";
      writeFileSync(file, source);
      let onLoad: ((args: { path: string }) => Promise<{ contents: string }>) | undefined;
      fk().setup({ onLoad: (o: { filter: RegExp }, fn: typeof onLoad) => String(o.filter).includes("sx") && (onLoad = fn) } as any);
      expect((await onLoad!({ path: file })).contents).toBe(source);
      // the same file outside node_modules is compiled (unless FK_COMPILE=0
      // turns the compiler off everywhere: then its JSX goes to fk's runtime)
      const plain = join(dir, "view.tsx");
      writeFileSync(plain, source);
      const compiled = (await onLoad!({ path: plain })).contents;
      if (process.env.FK_COMPILE === "0") expect(compiled).toBe(`/** @jsxImportSource fk */ ${source}`);
      else expect(compiled).not.toContain('<p class="a">');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a CSS module run as it is (fk dev's server, tests) has the names a bundle gives it", async () => {
    // in the repo: the names come from the file's path, as in an app
    const dir = mkdtempSync(join(import.meta.dir, ".fk-css-"));
    try {
      writeFileSync(join(dir, "base.module.css"), ".base { margin: 0 }\n");
      writeFileSync(join(dir, "card.module.css"), '.card { padding: 1rem }\n.title { composes: base from "./base.module.css"; color: red }\n');
      writeFileSync(join(dir, "entry.ts"), 'export { default } from "./card.module.css";\n');
      // Bun.plugin(fk()) (test/preload.ts): Bun alone gives {}
      const ran = (await import(join(dir, "card.module.css"))).default;
      // the module as a bundle has it (its JavaScript run, not read)
      const built = await Bun.build({ entrypoints: [join(dir, "entry.ts")], target: "bun", outdir: join(dir, "out") });
      expect(built.success).toBe(true);
      const bundled = (await import(join(dir, "out", "entry.js"))).default;
      expect(ran.card).toMatch(/^card_[\w-]+$/);
      expect(ran.title).toMatch(/^base_[\w-]+ title_[\w-]+$/);
      expect(ran).toEqual(bundled);
      // one naming a file of public/ (url(/img/bg.svg)): its names all the same (#68)
      writeFileSync(join(dir, "hero.module.css"), ".hero { background: url(/img/bg.svg) }\n.sub { background: url('/img/a b.svg') }\n");
      const hero = (await import(join(dir, "hero.module.css"))).default;
      expect(Object.keys(hero)).toEqual(["hero", "sub"]);
      expect(hero.hero).toMatch(/^hero_[\w-]+$/);
      // the names a bundle gives it (the browser's, its URL left to the page)
      writeFileSync(join(dir, "hero.ts"), 'export { default } from "./hero.module.css";\n');
      const heroBuilt = await Bun.build({ entrypoints: [join(dir, "hero.ts")], target: "bun", outdir: join(dir, "out2"), plugins: [{ name: "public", setup: (b) => void b.onResolve({ filter: /^\/img\// }, (a) => ({ path: a.path, external: true })) }] });
      expect(heroBuilt.success).toBe(true);
      expect(hero).toEqual((await import(join(dir, "out2", "hero.js"))).default);
      // a file Bun cannot bundle: its error, with the file
      writeFileSync(join(dir, "bad.module.css"), '.a { composes: b from "./missing.module.css" }\n');
      await expect(import(join(dir, "bad.module.css"))).rejects.toThrow("bad.module.css");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("typed routes (fk-env.d.ts and .fk/routes.d.ts)", () => {
  const TYPED = resolve(import.meta.dir, "typed-app");
  const TSC = resolve(import.meta.dir, "../node_modules/typescript/bin/tsc");
  const build = (app: string) => {
    const out = mkdtempSync(join(tmpdir(), "fk-typed-"));
    const r = Bun.spawnSync([process.execPath, CLI, "build", app, "--outdir", out], { stdout: "pipe", stderr: "pipe" });
    rmSync(out, { recursive: true, force: true });
    expect(r.exitCode).toBe(0);
  };
  const tsc = (app: string) => {
    const r = Bun.spawnSync([process.execPath, TSC, "-p", app], { stdout: "pipe", stderr: "pipe" });
    return { ok: r.exitCode === 0, out: r.stdout.toString() + r.stderr.toString() };
  };

  test("fk build writes the routes' types; links, navigate, loads and calls are checked against the files", () => {
    build(TYPED);
    expect(readFileSync(join(TYPED, "fk-env.d.ts"), "utf8")).toContain('/// <reference path="./.fk/routes.d.ts" />');
    expect(readFileSync(join(TYPED, ".fk/routes.d.ts"), "utf8")).toContain('"/posts/[slug]": { kind: "page"');
    // usage.tsx marks each misuse as an expected error: tsc passes only if each is one, and nothing else is
    const r = tsc(TYPED);
    expect(r.out).toBe("");
    expect(r.ok).toBe(true);
  }, 60000);

  test("a route file renamed ([slug] to [id]): every link, navigate, load and call that names it is an error", () => {
    // beside typed-app (its tsconfig extends the repo's); typed-app* is out of the repo's tsconfig
    const app = resolve(import.meta.dir, `typed-app-renamed-${process.pid}`);
    try {
      cpSync(TYPED, app, { recursive: true, filter: (f) => !f.includes(".fk") });
      renameSync(join(app, "routes/posts/[slug].tsx"), join(app, "routes/posts/[id].tsx"));
      renameSync(join(app, "routes/api/posts/[slug].ts"), join(app, "routes/api/posts/[id].ts"));
      build(app);
      const r = tsc(app);
      expect(r.ok).toBe(false);
      const at = (file: string) => r.out.split("\n").filter((l) => l.includes(`/${file}(`) || l.startsWith(`${file}(`)).length;
      // the files themselves name their old key
      expect(at("routes/posts/[id].tsx")).toBeGreaterThan(0);
      expect(at("routes/api/posts/[id].ts")).toBeGreaterThan(0);
      // the link on the home page, and the uses elsewhere: href, navigate, api, LoadArgs
      expect(at("routes/index.tsx")).toBeGreaterThan(0);
      expect(at("usage.tsx")).toBeGreaterThanOrEqual(6);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  }, 60000);
});

describe("environment variables", () => {
  const ENV_APP: Record<string, string> = {
    "app/.env": "PUBLIC_SITE=My site\nDATABASE_URL=postgres://ENV-SECRET\n",
    "app/lib/db.ts": 'export const dbUrl = () => "db:" + process.env.DATABASE_URL;\n',
    "app/routes/unset.tsx": "export default () => <p id=\"unset\">{process.env.PUBLIC_NOT_SET ?? \"none\"}</p>;\n",
    "app/routes/index.tsx":
      'import { dbUrl } from "../lib/db";\nexport const load = () => ({ db: dbUrl() });\n' +
      "// process.env.IN_A_COMMENT, and in a string below: not reads\n" +
      'export default (p: { data: { db: string } }) => <main title="process.env.IN_A_STRING"><p id="site">{process.env.PUBLIC_SITE}</p><p id="db">{p.data.db}</p><p id="mode">{process.env.NODE_ENV}</p></main>;\n',
  };
  async function envApp(files: Record<string, string>, run: (app: string) => Promise<void>) {
    const top = mkdtempSync(join(import.meta.dir, ".fk-env-"));
    try {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      await run(join(top, "app"));
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }
  // (the app's .env only: none of this process's own)
  const env = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PUBLIC_") && k !== "DATABASE_URL"));

  test("fk build <app> from another folder: the app's .env read, as Bun reads the current folder's; .env.local over it, a variable set kept (#244)", async () => {
    const local = { "app/.env.local": 'PUBLIC_LOCAL="from local"\nPUBLIC_KEPT=file\n', "app/routes/local.tsx": "export default () => <p>{process.env.PUBLIC_LOCAL} {process.env.PUBLIC_KEPT}</p>;\n" };
    await envApp({ ...ENV_APP, ...local }, async (app) => {
      const top = join(app, "..");
      const b = Bun.spawnSync([process.execPath, CLI, "build", "app", "--outdir", "app/dist"], { cwd: top, env: { ...env(), PUBLIC_KEPT: "set" }, stdout: "pipe", stderr: "pipe" });
      expect(b.exitCode).toBe(0);
      const server = readFileSync(join(app, "dist/server.js"), "utf8");
      expect(server).toContain("My site");
      expect(server).toContain("from local");
      expect(server).toContain('"set"');
      expect(server).not.toContain('"file"');
      expect(server).not.toContain("ENV-SECRET");
    });
  }, 60000);

  test("fk build: PUBLIC_ variables written into the browser's bundle and the server's, the others read by the server when it runs", async () => {
    await envApp(ENV_APP, async (app) => {
      const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, env: env(), stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      const client = readdirSync(join(app, "dist/client")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(app, "dist/client", f), "utf8")).join("\n");
      expect(client).toContain("My site");
      expect(client).not.toContain("ENV-SECRET");
      expect(client).not.toContain("DATABASE_URL");
      // (a string in the page is not a read)
      expect(client).not.toMatch(/process\.env\.(?!IN_A_STRING)/);
      // a route file with a load: NODE_ENV the build's, not the process's (this test runs with "test")
      expect(client).toContain('"production"');
      expect(client).not.toContain('"test"');
      const server = readFileSync(join(app, "dist/server.js"), "utf8");
      expect(server).toContain("My site");
      expect(server).not.toContain("ENV-SECRET");
      // run elsewhere, with another secret: the server's is the one it runs with
      const port = freePort();
      const proc = Bun.spawn([process.execPath, join(app, "dist/server.js")], {
        cwd: tmpdir(),
        env: { ...env(), PORT: String(port), HOST: "localhost", DATABASE_URL: "postgres://RUNTIME", PUBLIC_SITE: "not this one", PUBLIC_NOT_SET: "not this one" },
        stdout: "pipe",
        stderr: "pipe",
      });
      try {
        const base = `http://localhost:${port}`;
        for (let i = 0; i < 100 && !(await reachable(`${base}/`)); i++) await Bun.sleep(50);
        const page = await (await fetch(`${base}/`)).text();
        expect(page).toContain('<p id="site">My site</p>');
        expect(page).toContain('<p id="db">db:postgres://RUNTIME</p>');
        expect(page).toContain('<p id="mode">production</p>');
        // a PUBLIC_ variable not set at the build: undefined, in both (the server's not read when it runs)
        expect(client).not.toContain("PUBLIC_NOT_SET");
        expect(await (await fetch(`${base}/unset`)).text()).toContain('<p id="unset">none</p>');
      } finally {
        proc.kill();
        await proc.exited;
      }
    });
  }, 60000);

  test("fk build: any other read in code that runs in the browser is a build error naming the variable, where it is and the fix", async () => {
    const fails = async (code: string, said: string[]) =>
      envApp({ ...ENV_APP, "app/routes/oops.tsx": code }, async (app) => {
        const b = Bun.spawnSync([process.execPath, CLI, "build"], { cwd: app, env: env(), stdout: "pipe", stderr: "pipe" });
        expect(b.exitCode).toBe(1);
        const err = b.stderr.toString();
        for (const s of said) expect(err).toContain(s);
        expect(err).not.toContain("ENV-SECRET");
      });
    await fails("export default () => <p>{process.env.DATABASE_URL}</p>;\n", ["routes/oops.tsx:1: process.env.DATABASE_URL", "in the page's load or a server() function", "PUBLIC_DATABASE_URL"]);
    // a module the browser's code imports
    await fails('import { dbUrl } from "../lib/db";\nexport default () => <p>{dbUrl()}</p>;\n', ["lib/db.ts:1: process.env.DATABASE_URL"]);
    await fails("export default () => {\n  const { PUBLIC_SITE } = process.env;\n  return <p>{PUBLIC_SITE}</p>;\n};\n", ["routes/oops.tsx:2: process.env is read whole", "process.env.PUBLIC_NAME"]);
    // (right after `...`, #720)
    await fails("export default () => <p>{[...process.env.DATABASE_URL!]}</p>;\n", ["routes/oops.tsx:1: process.env.DATABASE_URL"]);
    await fails("export default () => <p>{Object.keys({ ...process.env })}</p>;\n", ["routes/oops.tsx:1: process.env is read whole"]);
    await fails('export default () => <p>{process.env["PUBLIC_SITE"]}</p>;\n', ["routes/oops.tsx:1: process.env[…]", "written out"]);
    await fails("export default () => <p>{import.meta.env.PUBLIC_SITE}</p>;\n", ["import.meta.env.PUBLIC_SITE", "Write process.env.PUBLIC_SITE"]);
  }, 60000);
});
