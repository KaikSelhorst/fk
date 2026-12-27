// docs/llms-small.md (/llms-small.txt) is written by hand, unlike the guides' Markdown: these
// checks keep it from naming what fk does not have. Every name its code imports from an fk
// module is one that module exports, every code block parses, and the reserved files of
// routes/ it lists are the ones fk's scan looks for.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const text = await Bun.file(join(ROOT, "docs/llms-small.md")).text();
const pkg = await Bun.file(join(ROOT, "package.json")).json();

/** The ts/tsx code blocks, with the line each starts at. */
const blocks = [...text.matchAll(/^```(tsx?)\n([\s\S]*?)^```$/gm)].map((m) => ({
  lang: m[1] as "ts" | "tsx",
  code: m[2]!,
  line: text.slice(0, m.index).split("\n").length,
}));

/** Each `import { a, type B } from "fk…"` of the blocks: the module and its names, each a type or a value. */
const imports = blocks.flatMap((b) =>
  [...b.code.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"(fk(?:\/[\w-]+)?)"/g)].map((m) => ({
    from: m[3]!,
    line: b.line,
    names: m[2]!
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean)
      .map((n) => ({ name: n.replace(/^type\s+/, ""), type: m[1] !== undefined || n.startsWith("type ") })),
  })),
);

describe("llms-small.md", () => {
  test("its code imports from fk's public modules only, never fk/internal", () => {
    expect(imports.length).toBeGreaterThan(10);
    for (const i of imports) {
      expect(i.from.startsWith("fk/internal")).toBe(false);
      expect(pkg.exports[i.from === "fk" ? "." : "./" + i.from.slice(3)], `${i.from} (line ${i.line})`).toBeDefined();
    }
  });

  test("every name it imports is one its module exports", async () => {
    const missing: string[] = [];
    for (const i of imports) {
      const file = join(ROOT, pkg.exports[i.from === "fk" ? "." : "./" + i.from.slice(3)]);
      const mod = await import(file);
      const source = await Bun.file(file).text();
      for (const { name, type } of i.names) {
        // a value at run time; a type in the module's export lists (types are gone at run time)
        const ok = type ? new RegExp(`\\b(type|interface)\\s+${name}\\b|[{,]\\s*(type\\s+)?${name}\\s*[,}]`).test(source) : name in mod;
        if (!ok) missing.push(`${name} from "${i.from}" (line ${i.line})`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("every code block parses", () => {
    const failed: string[] = [];
    for (const b of blocks) {
      try {
        new Bun.Transpiler({ loader: b.lang }).transformSync(b.code);
      } catch (e) {
        failed.push(`line ${b.line}: ${(e as Error).message.split("\n")[0]}`);
      }
    }
    expect(failed).toEqual([]);
  });

  test("the reserved files of routes/ it lists are those fk's scan looks for", async () => {
    const scan = await Bun.file(join(ROOT, "src/build/routes-scan.ts")).text();
    for (const name of ["layout", "error", "middleware", "session", "i18n"]) {
      expect(text).toContain(`routes/${name === "layout" || name === "error" ? name + ".tsx" : name + ".ts"}`);
      expect(scan).toContain(`"${name}"`);
    }
    // a socket is an export of any route file, not a file name
    expect(scan).toContain(`exports("socket")`);
  });
});
