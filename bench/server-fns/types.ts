// Experiment: what `server(schema, fn)` costs the type checker. N server
// functions, each with a schema of five fields and a call site reading its
// result, in two forms per library: the input's type written by hand from
// the schema (`z.infer<typeof S>`: what an app writes today) and inferred
// by `server(schema, fn)` (Standard Schema's types). The difference is the
// inference's. tsc's check time and type instantiations, median of 3.
// Usage: bun bench/server-fns/types.ts [--n 500]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const N = Number(process.argv[process.argv.indexOf("--n") + 1] || 500);
const OUT = join(import.meta.dir, "out/types");
const TSC = join(import.meta.dir, "../../node_modules/.bin/tsc");

// the API as the study proposes it (types only)
const API = `
export interface StandardSchemaV1<I = unknown, O = I> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => unknown;
    readonly types?: { readonly input: I; readonly output: O } | undefined;
  };
}
type InputOf<S extends StandardSchemaV1> = NonNullable<S["~standard"]["types"]>["input"];
type OutputOf<S extends StandardSchemaV1> = NonNullable<S["~standard"]["types"]>["output"];
declare const ERR: unique symbol;
export interface ErrorResponse<E> extends Response { readonly [ERR]: E }
export declare function error<E>(body: E, status: number): ErrorResponse<E>;
type Issues = { issues: { path: string; message: string }[] };
type ErrorOf<R> = R extends ErrorResponse<infer E> ? E : never;
type DataOf<R> = Exclude<R, ErrorResponse<any>>;
export type Result<R> =
  | { data: DataOf<Awaited<R>>; error?: undefined }
  | { data?: undefined; error: ErrorOf<Awaited<R>> | Issues; status: number };
export declare function server<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => Promise<Result<R>>;
export declare function server<S extends StandardSchemaV1, R>(schema: S, fn: (input: OutputOf<S>) => R): (input: InputOf<S>) => Promise<Result<R>>;
`;

const LIBS = {
  zod: {
    imp: `import { z } from "zod";`,
    schema: (i: number) => `z.object({ name${i}: z.string().min(2), email: z.email(), age: z.coerce.number().int(), tags: z.array(z.string()), terms: z.stringbool() })`,
    infer: (s: string) => `z.output<typeof ${s}>`,
  },
  valibot: {
    imp: `import * as v from "valibot";`,
    schema: (i: number) => `v.object({ name${i}: v.pipe(v.string(), v.minLength(2)), email: v.pipe(v.string(), v.email()), age: v.pipe(v.string(), v.toNumber()), tags: v.array(v.string()), terms: v.optional(v.literal("on")) })`,
    infer: (s: string) => `v.InferOutput<typeof ${s}>`,
  },
  arktype: {
    imp: `import { type } from "arktype";`,
    schema: (i: number) => `type({ name${i}: "string >= 2", email: "string.email", age: "string.numeric.parse", tags: "string[]", "terms?": "'on'" })`,
    infer: (s: string) => `typeof ${s}.infer`,
  },
} as const;

function project(lib: keyof typeof LIBS, inferred: boolean): string {
  const dir = join(OUT, `${lib}-${inferred ? "inferred" : "by-hand"}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "api.ts"), API);
  const L = LIBS[lib];
  const per = 50;
  for (let f = 0; f < N / per; f++) {
    const lines = [L.imp, `import { error, server } from "./api";`];
    for (let k = 0; k < per; k++) {
      const i = f * per + k;
      lines.push(`export const S${i} = ${L.schema(i)};`);
      lines.push(
        inferred
          ? `export const fn${i} = server(S${i}, async (input) => (input.age > 1 ? { id: input.name${i}, n: input.tags.length } : error({ tag: "YOUNG" as const }, 400)));`
          : `export const fn${i} = server(async (input: ${L.infer(`S${i}`)}) => (input.age > 1 ? { id: input.name${i}, n: input.tags.length } : error({ tag: "YOUNG" as const }, 400)));`,
      );
      lines.push(`export async function call${i}(x: Parameters<typeof fn${i}>[0]) { const r = await fn${i}(x); if (r.error) return "tag" in r.error ? r.error.tag : r.error.issues[0]?.message; return r.data.id; }`);
    }
    writeFileSync(join(dir, `f${f}.ts`), lines.join("\n") + "\n");
  }
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: "esnext", module: "esnext", moduleResolution: "bundler", skipLibCheck: true, lib: ["esnext", "dom"], types: [] }, include: ["*.ts"] }),
  );
  return dir;
}

function tsc(dir: string): { check: number; total: number; instantiations: number; errors: string } {
  const r = Bun.spawnSync([process.execPath, TSC, "-p", dir, "--extendedDiagnostics"], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  const num = (label: string) => Number(new RegExp(`${label}:\\s+([\\d.]+)`).exec(out)?.[1] ?? NaN);
  return { check: num("Check time"), total: num("Total time"), instantiations: num("Instantiations"), errors: out.split("\n").filter((l) => l.includes("error TS")).slice(0, 3).join("\n") };
}

console.log(`\ntsc over ${N} server functions with a call site each (median of 3)\n`);
console.log(`  ${"".padEnd(22)} ${"check s".padStart(8)} ${"total s".padStart(8)} ${"instantiations".padStart(15)}`);
const results: Record<string, unknown> = {};
for (const lib of Object.keys(LIBS) as (keyof typeof LIBS)[])
  for (const inferred of [false, true]) {
    const dir = project(lib, inferred);
    const runs = [tsc(dir), tsc(dir), tsc(dir)].sort((a, b) => a.check - b.check);
    const m = runs[1]!;
    if (m.errors) console.log(`  ${lib} ${inferred ? "inferred" : "by hand"}: type errors\n${m.errors}`);
    const name = `${lib}, ${inferred ? "inferred" : "by hand"}`;
    results[name] = m;
    console.log(`  ${name.padEnd(22)} ${m.check.toFixed(2).padStart(8)} ${m.total.toFixed(2).padStart(8)} ${m.instantiations.toLocaleString("en").padStart(15)}`);
  }
writeFileSync(join(import.meta.dir, "types.json.out"), JSON.stringify({ n: N, results }, null, 2));
