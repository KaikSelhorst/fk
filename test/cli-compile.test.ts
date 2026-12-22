// The fk CLI (bin/fk.ts), run as a real process: fk build --compile, the server as one executable.
import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI, EXAMPLE, freePort, reachable } from "./cli-helpers";

const APP: Record<string, string> = {
  "routes/index.tsx": `import { signal } from "fk";
export const load = () => ({ greeting: process.env.GREETING ?? "unset" });
export default (p: { data: { greeting: string } }) => {
  const n = signal(0);
  return <main><h1>{p.data.greeting}</h1><button onClick={() => n.value++}>{n.value}</button></main>;
};
`,
  "routes/about.tsx": `import { prerender } from "fk/routes";
export const paths = prerender();
export default () => <article><h1>About</h1><p>{"words of a page ".repeat(200)}</p></article>;
`,
};

describe("fk build --compile", () => {
  test("one executable: run alone in another folder, its pages, its static pages, its scripts, its .env", async () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-compile-"));
    const alone = mkdtempSync(join(tmpdir(), "fk-compile-run-"));
    let server: ReturnType<typeof Bun.spawn> | null = null;
    try {
      for (const [f, text] of Object.entries(APP)) {
        mkdirSync(join(top, f, ".."), { recursive: true });
        writeFileSync(join(top, f), text);
      }
      const b = Bun.spawnSync([process.execPath, CLI, "build", "--compile"], { cwd: top, stdout: "pipe", stderr: "pipe" });
      expect(b.stderr.toString()).toBe("");
      expect(b.exitCode).toBe(0);
      expect(b.stdout.toString()).toContain("run it with ./dist/server (the one file to deploy)");
      // built again over it, and without --compile: dist/server is fk's, the folder emptied
      for (const args of [["--compile"], []]) {
        const again = Bun.spawnSync([process.execPath, CLI, "build", ...args], { cwd: top, stdout: "pipe", stderr: "pipe" });
        expect([again.exitCode, again.stderr.toString()]).toEqual([0, ""]);
      }
      expect(existsSync(join(top, "dist/server"))).toBe(false);
      Bun.spawnSync([process.execPath, CLI, "build", "--compile"], { cwd: top });
      // the executable alone, beside an .env, with no dist/ around it
      copyFileSync(join(top, "dist/server"), join(alone, "server"));
      expect(statSync(join(alone, "server")).mode & 0o111).not.toBe(0);
      writeFileSync(join(alone, ".env"), "GREETING=from the .env\n");
      const port = freePort();
      server = Bun.spawn([join(alone, "server")], { cwd: alone, env: { ...process.env, PORT: String(port), HOST: "localhost" }, stdout: "pipe", stderr: "pipe" });
      const base = `http://localhost:${port}`;
      const deadline = Date.now() + 10000;
      while (!(await reachable(base + "/")) && Date.now() < deadline) await Bun.sleep(50);
      const home = await (await fetch(base + "/")).text();
      expect(home).toContain("<h1>from the .env</h1>");
      // its scripts, from inside the executable
      const scripts = [...home.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]!);
      expect(scripts.length).toBeGreaterThan(0);
      for (const s of scripts) expect((await fetch(base + s)).status).toBe(200);
      // a static page, its brotli copy
      const about = await fetch(base + "/about", { headers: { "accept-encoding": "br" }, decompress: false } as RequestInit);
      expect(about.status).toBe(200);
      expect(about.headers.get("content-encoding")).toBe("br");
    } finally {
      server?.kill();
      await server?.exited;
      rmSync(top, { recursive: true, force: true });
      rmSync(alone, { recursive: true, force: true });
    }
  }, 60000);

  test("its file named as Bun names it (server.exe on Windows): fk's own, built over; run with its path quoted (#281)", () => {
    const top = mkdtempSync(join(import.meta.dir, ".fk-compile-"));
    try {
      mkdirSync(join(top, "routes"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <p>x</p>;\n");
      const build = (...a: string[]) => Bun.spawnSync([process.execPath, CLI, "build", "--outdir", "my out", ...a], { cwd: top, stdout: "pipe", stderr: "pipe" });
      const b = build("--compile");
      expect([b.exitCode, b.stderr.toString()]).toEqual([0, ""]);
      expect(b.stdout.toString()).toContain('run it with "./my out/server" (the one file to deploy)');
      renameSync(join(top, "my out/server"), join(top, "my out/server.exe"));
      const again = build();
      expect([again.exitCode, again.stderr.toString()]).toEqual([0, ""]);
      expect(again.stdout.toString()).toContain('run it with bun "my out/server.js"');
      expect(existsSync(join(top, "my out/server.exe"))).toBe(false);
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  }, 60000);

  test("with a command, a target or an app it does not build: an error naming what to write", () => {
    const err = (cwd: string, ...args: string[]) => {
      const r = Bun.spawnSync([process.execPath, CLI, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
      expect(r.exitCode).toBe(1);
      return r.stderr.toString();
    };
    expect(err(EXAMPLE, "dev", "--compile")).toContain("--compile is for fk build: fk expected fk build [folder] --compile, and found fk dev");
    expect(err(EXAMPLE, "build", "--compile")).toContain("--compile builds a server into one executable: fk expected a routes/ folder or a server's .tsx entry, and found index.html");
    const top = mkdtempSync(join(import.meta.dir, ".fk-compile-"));
    try {
      mkdirSync(join(top, "routes"));
      writeFileSync(join(top, "routes/index.tsx"), "export default () => <h1>hi</h1>;\n");
      expect(err(top, "build", "--compile", "--static")).toContain("--compile and --static: --compile builds Bun's server into one executable; --static writes a site with no server");
      expect(err(top, "build", "--compile", "--target", "cloudflare")).toContain("--compile and --target cloudflare");
    } finally {
      rmSync(top, { recursive: true, force: true });
    }
  });
});
