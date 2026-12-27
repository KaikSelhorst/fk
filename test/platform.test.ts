// What a built server runs knows no platform: Bun's is src/platform/bun.ts, the
// others' will sit beside it (PLAN-DEPLOY.md). The CLI and the build's plugins
// stay on Bun: they run at the build, never on a platform.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../src");
/** Folders that run at the build or in fk dev only, on Bun, never in a built server; and the platforms' own. */
const ELSEWHERE = /^(build|cli|compiler|dev|platform)[\\/]/;

test("the code a built server runs uses no Bun API (src/platform/ holds the platforms')", () => {
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !ELSEWHERE.test(f));
  // (the walk reads the folders below: a file of each)
  expect(files.map((f) => f.replaceAll("\\", "/"))).toEqual(expect.arrayContaining(["dom.ts", "routes/pages.ts", "server/dom.ts", "public/routes.ts"]));
  const found: string[] = [];
  for (const f of files) {
    const lines = readFileSync(join(SRC, f), "utf8").split("\n");
    lines.forEach((line, i) => {
      // comments aside, and a type of Bun's that the build erases
      const code = line.replace(/\/\/.*$/, "").replace(/^\s*\*.*$/, "").replace(/typeof import\("bun:[a-z]+"\)/g, "");
      if (/\bBun\.|["']bun:|from ["']bun["']/.test(code)) found.push(`src/${f}:${i + 1}: ${line.trim()}`);
    });
  }
  expect(found).toEqual([]);
});
