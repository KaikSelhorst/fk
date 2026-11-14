// How fast tsc checks typed calls to routes, three ways (the Lab's "typed
// routes" study): N endpoint files and N calls typed by a generated map keyed
// by the file's path (registry), by the URL string matched against every
// route's pattern (url, Nuxt-style) and by nested RPC types (rpc, Hono-style).
// Prints check time, type instantiations and memory per way and N.
// Usage: bun bench/types/run.ts [N…] (default 100 500 2000)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dir, "out");
const tsc = join(import.meta.dir, "../../node_modules/typescript/bin/tsc");
const sizes = Bun.argv.slice(2).map(Number);

function generate(N: number) {
  rmSync(dir, { recursive: true, force: true });
  for (const d of ["routes", "registry", "url", "rpc"]) mkdirSync(join(dir, d), { recursive: true });
  const w = (f: string, s: string) => writeFileSync(join(dir, f), s);
  const keys: string[] = [];
  for (let i = 0; i < N; i++) {
    w(`routes/r${i}.ts`, `export const GET = (a: { params: { slug: string } }) => ({ id: ${i}, slug: a.params.slug, at: new Date(), tags: ["a"] as string[], n${i}: true });\n`);
    keys.push(`/api/g${i % 25}/r${i}/[slug]`);
  }
  const json = `type Json<T> = T extends Date ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;\n`;
  // registry: a lookup per call
  let reg = json + `export interface Routes {\n`;
  keys.forEach((k, i) => (reg += `  "${k}": { params: { slug: string }; GET: typeof import("../routes/r${i}").GET };\n`));
  reg += `}
type Params<K extends keyof Routes> = Routes[K]["params"];
export declare function href<K extends keyof Routes>(k: K, p: Params<K>): string;
export declare const api: { get<K extends keyof Routes>(k: K, p: Params<K>): Promise<Json<ReturnType<Routes[K]["GET"]>>> };\n`;
  w("registry/types.ts", reg);
  let calls = `import { api, href } from "./types";\nexport async function f() {\n`;
  keys.forEach((k) => (calls += `  { const r = await api.get("${k}", { slug: "x" }); const s: string = r.at; const n: number = r.id; href("${k}", { slug: s + n }); }\n`));
  w("registry/calls.ts", calls + "}\n");
  // url: every call matched against a union of [pattern, handler]
  let url = json + `type Routes =\n`;
  keys.forEach((k, i) => (url += `  | [\`${k.replace("[slug]", "${string}")}\`, typeof import("../routes/r${i}").GET]\n`));
  url += `;
type Find<U extends string, R = Routes> = R extends [infer P extends string, infer H] ? (U extends P ? H : never) : never;
export declare function $fetch<U extends string>(u: U): Promise<Json<ReturnType<Find<U> & ((...a: any) => any)>>>;\n`;
  w("url/types.ts", url);
  calls = `import { $fetch } from "./types";\nexport async function f() {\n`;
  keys.forEach((k) => (calls += `  { const r = await $fetch("${k.replace("[slug]", "x")}"); const s: string = r.at; const n: number = r.id; }\n`));
  w("url/calls.ts", calls + "}\n");
  // rpc: a nested object type per path segment
  type Tree = { [segment: string]: Tree | number };
  const tree: Tree = {};
  keys.forEach((k, i) => {
    let t = tree;
    for (const s of k.slice(1).split("/")) t = (t[s] ??= {}) as Tree;
    t.$i = i;
  });
  const emit = (t: Tree): string =>
    Object.entries(t)
      .map(([k, v]) =>
        typeof v === "number"
          ? `$get(a: { param: { slug: string } }): Promise<Json<ReturnType<typeof import("../routes/r${v}").GET>>>;`
          : `"${k.replace("[slug]", ":slug")}": { ${emit(v)} };`,
      )
      .join(" ");
  w("rpc/types.ts", json + `export declare const client: { ${emit(tree)} };\n`);
  calls = `import { client } from "./types";\nexport async function f() {\n`;
  keys.forEach((k) => {
    const path = k.slice(1).split("/").map((s) => `["${s.replace("[slug]", ":slug")}"]`).join("");
    calls += `  { const r = await client${path}.$get({ param: { slug: "x" } }); const s: string = r.at; const n: number = r.id; }\n`;
  });
  w("rpc/calls.ts", calls + "}\n");
  const options = { strict: true, noEmit: true, target: "ESNext", module: "ESNext", moduleResolution: "bundler", lib: ["ESNext"], skipLibCheck: true, types: [] };
  for (const d of ["registry", "url", "rpc"]) w(`${d}/tsconfig.json`, JSON.stringify({ compilerOptions: options, include: ["*.ts", "../routes/*.ts"] }));
}

for (const N of sizes.length ? sizes : [100, 500, 2000]) {
  generate(N);
  for (const way of ["registry", "url", "rpc"]) {
    const p = Bun.spawnSync(["bun", tsc, "-p", join(dir, way), "--extendedDiagnostics"]);
    const out = p.stdout.toString();
    const get = (label: string) => out.match(new RegExp(`${label}:\\s+(\\S+)`))?.[1];
    const errors = (out.match(/error TS/g) ?? []).length;
    console.log(`${N} routes, ${way}: check ${get("Check time")}, ${get("Instantiations")} instantiations, ${get("Memory used")}${errors ? `, ${errors} errors` : ""}`);
  }
}
rmSync(dir, { recursive: true, force: true });
