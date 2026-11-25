// Experiment: a form's FormData turned into the object a schema validates,
// so one server function serves a form posted without JavaScript and a call
// from code. The hard cases of a form's fields, through Zod, Valibot and
// ArkType (Standard Schema each), with the rules below; for each case, what
// the schema has to say for the form's value to pass.
// Usage: bun bench/server-fns/formdata.ts
import { type } from "arktype";
import * as v from "valibot";
import { z } from "zod";

type Std = { "~standard": { validate: (x: unknown) => unknown } };

/**
 * The candidate rules: a name with dots is nested (`address.street`), a
 * number segment an index (`items.0.name`); a name sent more than once, or
 * ending in `[]`, an array; an empty text ("") and an empty file input (a
 * File with no name and no bytes) are absent (undefined), not "" or a File:
 * a required field then says so, an optional one passes. Everything else as
 * the browser sent it: strings and Files, coercion the schema's.
 */
export function formObject(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const seen = new Map<string, number>();
  for (const k of form.keys()) seen.set(k, (seen.get(k) ?? 0) + 1);
  for (const raw of new Set(form.keys())) {
    const list = raw.endsWith("[]");
    const name = list ? raw.slice(0, -2) : raw;
    const values = form.getAll(raw).filter((x) => !(x === "" || (x instanceof File && x.name === "" && x.size === 0)));
    const value = list || seen.get(raw)! > 1 ? values : values[0];
    if (value === undefined) continue;
    const path = name.split(".");
    let at: any = out;
    for (let i = 0; i < path.length - 1; i++) at = at[path[i]!] ??= /^\d+$/.test(path[i + 1]!) ? [] : {};
    at[path.at(-1)!] = value;
  }
  return out;
}

const file = new File(["x"], "a.png", { type: "image/png" });
const empty = new File([], "", { type: "application/octet-stream" });
/** Each case: the form as a browser sends it, and each library's schema written the way its docs show for it. */
const cases: { name: string; form: [string, string | File][]; expect: unknown; zod: Std; valibot: Std; arktype: Std }[] = [
  {
    name: "a number (<input type=number>)",
    form: [["age", "42"]],
    expect: { age: 42 },
    zod: z.object({ age: z.coerce.number() }),
    valibot: v.object({ age: v.pipe(v.string(), v.toNumber()) }),
    arktype: type({ age: "string.numeric.parse" }),
  },
  {
    name: "a checkbox, checked and not",
    form: [["terms", "on"]],
    expect: { terms: true, news: false },
    zod: z.object({ terms: z.stringbool().default(false), news: z.stringbool().default(false) }),
    // (Valibot validates a default against the field's schema: the transform after the optional)
    valibot: v.object({ terms: v.pipe(v.optional(v.literal("on")), v.transform((x) => x === "on")), news: v.pipe(v.optional(v.literal("on")), v.transform((x) => x === "on")) }),
    // (ArkType takes no default of another type than its input's: unchecked stays absent, not false)
    arktype: type({ "terms?": type("'on'").pipe(() => true), "news?": type("'on'").pipe(() => true) }),
  },
  {
    name: "an optional field left empty",
    form: [["nickname", ""], ["name", "Ada"]],
    expect: { name: "Ada" },
    zod: z.object({ name: z.string(), nickname: z.string().optional() }),
    valibot: v.object({ name: v.string(), nickname: v.optional(v.string()) }),
    arktype: type({ name: "string", "nickname?": "string" }),
  },
  {
    name: "a required field left empty (its error)",
    form: [["name", ""]],
    expect: "an issue at name",
    zod: z.object({ name: z.string() }),
    valibot: v.object({ name: v.string() }),
    arktype: type({ name: "string" }),
  },
  {
    name: "a list with one item checked (name=\"tags[]\")",
    form: [["tags[]", "a"]],
    expect: { tags: ["a"] },
    zod: z.object({ tags: z.array(z.string()) }),
    valibot: v.object({ tags: v.array(v.string()) }),
    arktype: type({ tags: "string[]" }),
  },
  {
    name: "nested and indexed (address.street, items.0.name)",
    form: [["address.street", "Rua A"], ["items.0.name", "x"], ["items.1.name", "y"]],
    expect: { address: { street: "Rua A" }, items: [{ name: "x" }, { name: "y" }] },
    zod: z.object({ address: z.object({ street: z.string() }), items: z.array(z.object({ name: z.string() })) }),
    valibot: v.object({ address: v.object({ street: v.string() }), items: v.array(v.object({ name: v.string() })) }),
    arktype: type({ address: { street: "string" }, items: type({ name: "string" }).array() }),
  },
  {
    name: "a file, and an empty file input",
    form: [["avatar", file], ["cover", empty]],
    expect: { avatar: "a File" },
    zod: z.object({ avatar: z.file(), cover: z.file().optional() }),
    valibot: v.object({ avatar: v.file(), cover: v.optional(v.file()) }),
    arktype: type({ avatar: type.instanceOf(File), "cover?": type.instanceOf(File) }),
  },
];

let fails = 0;
for (const c of cases) {
  const form = new FormData();
  for (const [k, x] of c.form) form.append(k, x);
  const input = formObject(form);
  console.log(`\n${c.name}\n  form → ${JSON.stringify(input, (_, x) => (x instanceof File ? `File(${x.name})` : x))}  (expected ${JSON.stringify(c.expect)})`);
  for (const lib of ["zod", "valibot", "arktype"] as const) {
    const r = (await c[lib]["~standard"].validate(input)) as { value?: unknown; issues?: { message: string; path?: unknown[] }[] };
    const ok = typeof c.expect === "string" ? r.issues?.length === 1 : r.issues === undefined;
    if (!ok) fails++;
    const shown = r.issues
      ? r.issues.map((i) => `${(i.path ?? []).map((p: any) => (typeof p === "object" ? p.key : p)).join(".")}: ${i.message}`).join("; ")
      : JSON.stringify(r.value, (_, x) => (x instanceof File ? `File(${x.name})` : x));
    console.log(`  ${ok ? "ok  " : "FAIL"} ${lib.padEnd(8)} ${shown}`);
  }
}
console.log(`\n${fails === 0 ? "every case passes in every library" : `${fails} failing`}`);
