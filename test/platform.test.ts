// What a built server runs knows no platform: Bun's is src/platform/bun.ts, the
// others' will sit beside it (PLAN-DEPLOY.md). The CLI and the build's plugins
// stay on Bun: they run at the build, never on a platform.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../src");
/** Files that run at the build or in fk dev only, on Bun: never in a built server. */
const BUILD_ONLY = new Set(["plugin.ts", "ssr-plugin.ts", "dev-plugin.ts", "dev-overlay.ts", "fonts.ts", "routes-scan.ts", "server-fns.ts", "hot.ts"]);

test("the code a built server runs uses no Bun API (src/platform/ holds the platforms')", () => {
  const files = [
    ...readdirSync(SRC).filter((f) => /\.tsx?$/.test(f) && !BUILD_ONLY.has(f)),
    ...readdirSync(join(SRC, "server")).map((f) => "server/" + f),
    ...readdirSync(join(SRC, "public")).map((f) => "public/" + f),
  ];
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
