// The Lab's study of "Server functions: input, result, files": /lab/server-function-input (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "server-function-input",
  title: "Server functions: input, result, files",
  question: "How does a server function take its input (checked, typed, from a form or from code, files included) and give " +
    "its result (data, or an error the caller expects), the same with a native form, an onSubmit, or any form " +
    "library?",
  status: "built",
  chosen: "schema-result",
  criteria: [
    {
      key: "errors",
      label: "Expected errors",
      hint: "a business error (wrong password, captcha needed) handled typed, without try/catch",
    },
    {
      key: "libraries",
      label: "Any form library",
      hint: "works the same from a native form, an onSubmit, TanStack Form or any other: fk owns no form state",
    },
    { key: "nojs", label: "Without JavaScript", hint: "a form that posts before (or without) the page's code" },
    { key: "files", label: "Files", hint: "a file in a form or in a call from code: limited, its progress shown" },
  ],
  notes: [
    "Today: `server(fn)` takes JSON arguments, or one FormData as a form's body. Its parameter types are not " +
      "checked (a public endpoint: anything can arrive); an `error()` it returns makes the call reject with a " +
      "Response (`await e.json()`, `unknown` in a catch); a `File` inside an object becomes `{}` (JSON); a FormData " +
      "is parsed whole into memory, the only limit Bun's 128 MB for the whole server; a call tells nothing of its " +
      "upload's progress (a fetch). `formResult(fn)` and `pending(fn)` give a page `{ data } | { error, status }` " +
      "and whether a call is on its way.",
    "What a real app does (a shop, about 20 forms, React Hook Form and Zod on Next.js): the schema validates in " +
      "the browser only, the Server Action takes its DTO unchecked; the form's schema is not the function's (the " +
      "form has `phone: { ddd, ddi, number }`, the call sends one string); every action returns a hand-written union " +
      "(`ServerActionSuccess(data)` / `ServerActionFailure({ title, description, status, tag })`), because Next " +
      "hides a thrown error's message in production and TypeScript does not type what is thrown; the errors are " +
      "business ones (`HASHER_BUSY` with a 503 and a cooldown, `CAPTCHA_REQUIRED`), field errors come from the " +
      "form's schema in the browser; the form library owns the state (`isSubmitting`, `setFocus`, `setError`), the " +
      "framework's form helpers unused.",
    "So, whatever is chosen: fk owns no form state (a native form is one caller, a library another); the schema, " +
      "when there is one, is the function's (its input, a DTO), not the form's; the error an app returns is its own " +
      "shape (a `tag`, a message), not forced into fields; field errors only for what fk validates itself.",
    "Standard Schema (standardschema.dev): the interface Zod, Valibot and ArkType implement, " +
      "`schema[\"~standard\"].validate(value)` → `{ value }` or `{ issues: [{ message, path }] }`, its types in " +
      "`~standard.types`. fk declares the interface itself: any of them, no package (GUIDELINES: no dependency).",
    "Sub-decisions: (1) the input: a schema optional, `server(schema, fn)`, validated before `fn` runs, its type " +
      "the parameter's; (2) the result: the call resolves `{ data, error }` for an `error()` the function returns " +
      "(typed), or rejects as today; a bug (500) and the network still reject either way; (3) a form's FormData " +
      "turned into the schema's object (`address.street`, repeated names as arrays), so one function serves a form " +
      "without JavaScript and a call from code; (4) files in a call's object sent as multipart and rebuilt; (5) a " +
      "limit per function (`maxSize`, bytes; a default near 10 MB, an error naming the function), `progress(fn)`, a " +
      "warning in fk dev for a form with a file input and no `enctype`.",
    "Measured, the form's fields (`bench/server-fns/formdata.ts`): a FormData turned into an object by four rules, " +
      "a name with dots nested (`address.street`, `items.0.name` an index), a name sent twice or ending in `[]` an " +
      "array, an empty text and an empty file input absent, the rest as sent (strings, Files: coercion the " +
      "schema's). Seven cases (a number, a checkbox checked and not, an optional field empty, a required one empty, " +
      "a list of one, nested and indexed, a file and an empty file input) pass in Zod, Valibot and ArkType, each " +
      "written as its docs show (Zod `z.coerce.number()`, `z.stringbool()`; Valibot `v.toNumber()`; ArkType " +
      "`string.numeric.parse`). Without the empty rule an empty number field is `0` and passes (`z.coerce.number()` " +
      "of \"\"): a silent bug, so empty is absent. Without `[]` a group with one box checked fails (a string, not an " +
      "array). An unchecked box is `false` in Zod (`stringbool().default(false)`) and absent in Valibot and ArkType " +
      "(each refuses a default of another type than its input's).",
    "Measured, the types (`bench/server-fns/types.ts`, tsc over 500 functions with a call site each): the input " +
      "written by hand from the schema against inferred by `server(schema, fn)`: Zod 0.16 / 0.16 s (instantiations " +
      "322k / 392k), Valibot 0.24 / 0.24 s (500k / 498k), ArkType 0.36 / 0.42 s (1.51M / 1.74M). The inference costs " +
      "~0 in Zod and Valibot, +17% in ArkType: the schema library's own types are what costs. A wrong call, `data` " +
      "read before `error` is checked, and the error's type (the function's `tag`, or the validation's `issues`) " +
      "checked by `@ts-expect-error`.",
    "Measured, a 100 MB upload (`bench/server-fns/upload.ts`, a fresh server each, median of 5): " +
      "`request.formData()` (today) 222 MB of peak memory, 284 ms; a streaming multipart parser writing a file's " +
      "bytes to disk as they come (a prototype, Bun only, ~90 lines) 27 MB, 144 ms; the raw body to `Bun.write` 4 " +
      "MB, 41 ms. Streaming takes 8× less memory and half the time, so one way serves every size: a file over a " +
      "threshold written to a temporary file, the function getting a `File` either way (`Bun.file`). The prototype " +
      "checked byte for byte: sizes 0 to 3 MB, chunks of 1 byte to 64 kB, data holding a delimiter's start.",
    "Measured, the browser (`bench/server-fns/size.ts`, gzip of a page calling a server function, against today's " +
      "522 B): the `{ data, error }` result +36 B; files in a call's object as multipart +88 B more (+124 B); " +
      "`progress()` +8 B for every page (its hook), +324 B in a page that imports it. Validation, the form's rules " +
      "and the streaming parser run on the server only: 0 B in the browser.",
    "Built: schema-result, as recommended. `server(schema, fn, { maxSize })`, a call resolving `{ data }` or `{ " +
      "error, status }` (on the server too), the four form rules, files in a call, the form's body read as it comes, " +
      "`progress(fn)`, `error(body, status, { headers })`, and the build's warning for a posted form with a file " +
      "input and no `enctype`. Changed from the study on the way: a file's place in the call's JSON is a marker, `{ " +
      "\"fk:file\": n }`, not a path walked in the browser (the walker cost +84 B more: +230 B against +146 B; the " +
      "marker only read in a call that has files); an error with none typed is any JSON object (`{ [key: string]: " +
      "unknown }`), not `unknown` (which holds undefined and null: neither `error === undefined` nor `!error` could " +
      "tell the data), and with a schema it is left out when the function types its own; each error's body has the " +
      "others' keys as `?: undefined`, so `error?.tag === \"BUSY\"` compiles with a schema's `{ issues }` beside it " +
      "(found by writing the guide's examples in a probe: three ways people read an error did not compile); a name " +
      "reaching a prototype (`__proto__.x`) or an index past the form's size is a 400; Bun reads an empty file " +
      "input's `filename=\"\"` as no name, so the empty rule is no bytes and no name. Measured: 590 tests; the " +
      "parser byte for byte over files of 0 to 3 MB cut in chunks of 1 byte to 64 kB; the seven form cases through " +
      "fk's own rules in Zod, Valibot and ArkType; in Edge with Zod, a native form with and without JavaScript, a " +
      "call's 422 and a typed 503, a 3 MB file in a call's object (its bytes summed on the server) with its " +
      "progress, a native form with a file: 7 of 7, no browser error. A page that calls a server function: +146 B " +
      "gzip.",
  ],
  frameworks: [
    {
      name: "Next.js (Server Actions)",
      code: `"use server";
export async function save(prev: State, form: FormData) {
  const parsed = Schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
}
// the page: const [state, action] = useActionState(save, {});`,
      complaints: [
        "A thrown error's message hidden in production (a digest only): every app returns its errors as values, " +
          "its own union",
        "No validation of its own; the parameters' types unchecked",
        "1 MB body by default for every action (serverActions.bodySizeLimit); no upload progress (a fetch)",
      ],
    },
    {
      name: "SvelteKit (remote functions, since 2.27, experimental)",
      code: `export const save = form(v.object({ title: v.string() }), async ({ title }) => { … });
export const like = command(v.string(), async (id) => { … });
// <form {...save}> … {#each save.fields.title.issues() as issue}…`,
      complaints: [
        "Three kinds of function (query, command, form) to choose between",
        "Still experimental: its API changing between minor versions",
      ],
    },
    {
      name: "Astro (Actions)",
      code: `export const server = { save: defineAction({ accept: "form", input: z.object({ title: z.string() }), handler: async ({ title }) => { … } }) };
const { data, error } = await actions.save(formData);
if (isInputError(error)) error.fields.title;
await actions.save.orThrow(formData); // the other way`,
      complaints: [
        "Zod only for `input`",
        "Two ways to call (`{ data, error }` and `.orThrow()`)",
        "Actions in one file, `src/actions`",
      ],
    },
    {
      name: "TanStack Start",
      code: `const save = createServerFn({ method: "POST" })
  .inputValidator(Schema)
  .handler(async ({ data }) => { … });
try { await save({ data: values }); } catch (e) { … }`,
      complaints: ["Errors thrown: a catch, untyped", "A FormData validated by hand (`data instanceof FormData`)"],
    },
  ],
  options: [
    {
      id: "schema-result",
      name: "An optional schema, the call resolving { data, error }",
      summary: "`server(schema, fn)` (Standard Schema, optional: `server(fn)` stays) validates the input before `fn` runs; " +
        "a failure answers 422 with `{ issues }` (each path and message), the function not called. The call resolves " +
        "`{ data, error }`: `error` an `error()` the function returned (typed by them) or the validation's; a bug " +
        "(500) and the network reject. The same shape as `formResult`. A form's FormData becomes the schema's object " +
        "by four rules (dots nested, `[]` or repeated an array, empty absent, the rest as sent); files in a call's " +
        "object go as multipart; a form's body read as it comes, a large file written to disk (memory flat, one way " +
        "for every size). A limit per function in bytes (`maxSize`; a default near 10 MB, its error naming the " +
        "function and the option), `progress(fn)`, and in fk dev a warning for a form with a file input and no " +
        "`enctype`.",
      code: `export const signIn = server(SignInInput, async ({ credential, password }) => {
  const r = await api.signIn({ credential, password });
  if (r.busy) return error({ tag: "HASHER_BUSY" }, 503, { headers: { "retry-after": "5" } });
  return redirect("/");
});

// any form library's onSubmit, or a native form's (the same function without JavaScript)
const { data, error } = await signIn(values);
if (error?.tag === "HASHER_BUSY") busy.start();`,
      pros: [
        "A business error typed, no try/catch, no union to write by hand (what the real app built 20 times)",
        "The input checked and typed once, by the function's schema",
        "One function for a form without JavaScript, an onSubmit and any library",
        "The same shape as formResult: one way to read a result",
      ],
      cons: [
        "A read pays a destructure (`const { data } = await f()`): a page's reads go through `load`",
        "Changes today's call (it rejects): no users yet",
      ],
      cost: "Measured: +36 B gzip (the result) and +88 B (files in a call) for a page that calls a server function; " +
        "`progress()` +324 B only where imported (+8 B its hook); the rest on the server. tsc: ~0 with Zod and " +
        "Valibot, +17% with ArkType. A 100 MB upload: 27 MB of memory against 222 today",
      scores: { dx: 5, performance: 5, size: 5, effort: 3, familiar: 4, errors: 5, libraries: 5, nojs: 5, files: 4 },
      recommended: true,
    },
    {
      id: "schema-throw",
      name: "An optional schema, errors rejecting (TanStack Start's, tRPC's way)",
      summary: "The same schema and transport; the call resolves the data, an `error()` rejects with a typed error, read " +
        "with a guard (`isError(signIn, e)` → `e.data` typed).",
      code: `try {
  await signIn(values);
} catch (e) {
  if (isError(signIn, e) && e.data.tag === "HASHER_BUSY") busy.start();
}`,
      pros: ["A read gets its value directly", "Familiar to tRPC's users"],
      cons: [
        "A catch and a guard for every expected error",
        "An error not handled goes unnoticed until it happens",
        "Two shapes: formResult's and the call's",
      ],
      cost: "Estimate: as schema-result, and the guard",
      scores: { dx: 3, performance: 5, size: 5, effort: 3, familiar: 4, errors: 3, libraries: 4, nojs: 5, files: 4 },
    },
    {
      id: "both",
      name: "{ data, error } and .orThrow() (Astro's way)",
      summary: "schema-result, and `fn.orThrow(args)` resolving the data, rejecting on an error.",
      code: `const { data, error } = await signIn(values);
const posts = await getPosts.orThrow();`,
      pros: ["Each call site chooses"],
      cons: ["Two ways to call the same function (GUIDELINES: one way)", "Each team's style per file"],
      cost: "Estimate: schema-result + ~40 B",
      scores: { dx: 4, performance: 5, size: 5, effort: 3, familiar: 4, errors: 5, libraries: 5, nojs: 5, files: 4 },
    },
    {
      id: "guide",
      name: "As today, a guide",
      summary: "No schema in fk: the guide shows Zod inside the function, `Object.fromEntries(form)`, and `error()` caught " +
        "as a Response; files only as a whole FormData.",
      code: `const signIn = server(async (input: unknown) => {
  const parsed = SignInInput.safeParse(input);
  if (!parsed.success) return error({ fields: z.flattenError(parsed.error).fieldErrors }, 422);
});`,
      pros: ["Nothing to build"],
      cons: [
        "The type unchecked unless each app remembers",
        "try/catch and `await e.json()` for every expected error",
        "A File in an object lost",
      ],
      cost: "0",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, errors: 1, libraries: 3, nojs: 4, files: 2 },
    },
  ],
};
