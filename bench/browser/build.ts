// Builds each implementation with Bun.build (minified, production mode).
import type { BunPlugin } from "bun";
import { rmSync } from "node:fs";
import { fk } from "../../src/build/plugin";

export const FRAMEWORKS = ["vanilla", "fk", "fk-store", "solid", "react", "svelte", "vue"] as const;

export const solid: BunPlugin = {
  name: "solid",
  setup(b) {
    b.onLoad({ filter: /frameworks\/solid\/.*\.tsx$/ }, async ({ path }) => {
      const { transformAsync } = await import("@babel/core");
      const out = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        presets: [["babel-preset-solid", {}], ["@babel/preset-typescript", {}]],
      });
      return { contents: out!.code!, loader: "js" };
    });
  },
};

export const svelte: BunPlugin = {
  name: "svelte",
  setup(b) {
    b.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { compile } = await import("svelte/compiler");
      const out = compile(await Bun.file(path).text(), { filename: path, dev: false, css: "injected" });
      return { contents: out.js.code, loader: "js" };
    });
  },
};

/** fk's own compiler, applied to the fk implementation only. */
export const fkCompiler = fk({ filter: /frameworks\/fk(-store)?\/.*\.tsx$/ });

export const vue: BunPlugin = {
  name: "vue",
  setup(b) {
    b.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
      const sfc = await import("vue/compiler-sfc");
      const { descriptor } = sfc.parse(await Bun.file(path).text(), { filename: path });
      const script = sfc.compileScript(descriptor, { id: "app", inlineTemplate: true });
      return { contents: script.content, loader: "js" };
    });
  },
};

export async function build() {
  rmSync("dist", { recursive: true, force: true });
  const page = await Bun.file("shared/page.html").text();
  const sizes: Record<string, { raw: number; gzip: number }> = {};
  for (const fw of FRAMEWORKS) {
    const ext = (await Bun.file(`frameworks/${fw}/main.tsx`).exists()) ? "tsx" : "ts";
    const r = await Bun.build({
      entrypoints: [`frameworks/${fw}/main.${ext}`],
      outdir: `dist/${fw}`,
      target: "browser",
      minify: true,
      conditions: ["browser", "production"],
      define: {
        "process.env.NODE_ENV": '"production"',
        __VUE_OPTIONS_API__: "false",
        __VUE_PROD_DEVTOOLS__: "false",
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
      },
      plugins: [fkCompiler, solid, svelte, vue],
    });
    if (!r.success) {
      console.error(`failed to build ${fw}:`, ...r.logs);
      process.exit(1);
    }
    const js = r.outputs.find((o) => o.kind === "entry-point")!;
    const buf = await js.arrayBuffer();
    sizes[fw] = { raw: buf.byteLength, gzip: Bun.gzipSync(buf).length };
    await Bun.write(`dist/${fw}/index.html`, page.replace("__NAME__", fw).replace("__EXT__", "js"));
  }
  await Bun.write("dist/sizes.json", JSON.stringify(sizes));
  return sizes;
}

if (import.meta.main) {
  const sizes = await build();
  for (const [fw, s] of Object.entries(sizes))
    console.log(`${fw.padEnd(8)} ${(s.raw / 1024).toFixed(1).padStart(6)} kB  gzip ${(s.gzip / 1024).toFixed(1).padStart(5)} kB`);
}
