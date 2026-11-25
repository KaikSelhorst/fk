// Experiment: what each browser part of the study costs a page that calls a
// server function, gzip of the minified bundle against today's call:
//   result     the call resolving { data } / { error, status } for an error()
//              the function returned (the server marks it), rejecting otherwise
//   files      + a call's arguments holding a File or a Blob sent as multipart
//              (the JSON with each file's place, the files apart)
//   progress   + progress(fn): an XMLHttpRequest for that function's calls,
//              its upload's progress as a signal (only in a page that imports it)
// Prototypes written as fk's call is today (src/fn.ts), each a step on the last.
// Usage: bun bench/server-fns/size.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dir, "out/size");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const TELL = `const tell = (detail) => dispatchEvent(new CustomEvent("fk:fn", { detail }));`;
const REDIRECT = `
  const to = r.headers.get("x-fk-redirect");
  if (to !== null) {
    if (/^https?:$/.test(new URL(to, window.location.href).protocol)) {
      const a = document.body.appendChild(document.createElement("a"));
      a.setAttribute("href", to);
      a.click();
      a.remove();
    }
    return new Promise(() => {});
  }`;

// today's (src/fn.ts)
const today = `${TELL}
export async function callServer(url, args) {
  const form = args[0] instanceof FormData;
  const headers = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  if (!form) headers["content-type"] = "application/json";
  tell(url);
  const r = await fetch(url, { method: "POST", headers, body: form ? args[0] : JSON.stringify(args) }).catch((e) => { tell([url]); throw e; });
  ${REDIRECT}
  const data = r.ok && r.status !== 204 ? await r.json() : undefined;
  tell([url, r, data]);
  if (!r.ok) throw r;
  return data;
}`;

// + the result's shape: an error() the function returned (x-fk-error) resolves { error, status }
const result = `${TELL}
export async function callServer(url, args) {
  const form = args[0] instanceof FormData;
  const headers = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  if (!form) headers["content-type"] = "application/json";
  tell(url);
  const r = await fetch(url, { method: "POST", headers, body: form ? args[0] : JSON.stringify(args) }).catch((e) => { tell([url]); throw e; });
  ${REDIRECT}
  const expected = r.headers.has("x-fk-error");
  const body = r.status !== 204 && (r.ok || expected) ? await r.json() : undefined;
  tell([url, r, body]);
  if (expected) return { error: body, status: r.status };
  if (!r.ok) throw r;
  return { data: body };
}`;

// + files: a File or Blob anywhere in the arguments, the call sent as multipart
const files = result.replace(
  `  const form = args[0] instanceof FormData;
  const headers = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  if (!form) headers["content-type"] = "application/json";`,
  `  let form = args[0] instanceof FormData ? args[0] : undefined;
  const blobs = [];
  const json = form ? "" : JSON.stringify(args, (_, x) => (x instanceof Blob ? { $fkFile: blobs.push(x) - 1 } : x));
  if (blobs.length > 0) {
    form = new FormData();
    form.append("$fk", json);
    blobs.forEach((b, i) => form.append("$fk" + i, b));
  }
  const headers = { "x-fk-call": "1", "x-fk-page": window.location.pathname };
  if (!form) headers["content-type"] = "application/json";`,
).replace("body: form ? args[0] : JSON.stringify(args)", "body: form ?? json");

// + progress(fn): the call through a sender progress() sets (an XMLHttpRequest)
const send = files
  .replace("export async function callServer", `let sender;\nexport const setSender = (s) => (sender = s);\nexport async function callServer`)
  .replace("const r = await fetch(url, {", "const r = await (sender?.(url) ?? fetch)(url, {");
const progress = `import { setSender } from "./call";
import { signal } from "./signal";
const tracked = new Map();
/** The upload's progress of fn's current call, 0 to 1. */
export function progress(fn) {
  let s = tracked.get(fn.url);
  if (s === undefined) {
    tracked.set(fn.url, (s = signal(0)));
    setSender((url) => {
      const p = tracked.get(url);
      return p && ((u, init) => new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open("POST", u);
        for (const k in init.headers) x.setRequestHeader(k, init.headers[k]);
        x.upload.onprogress = (e) => e.lengthComputable && p.set(e.loaded / e.total);
        x.onload = () => { p.set(1); resolve(new Response(x.status === 204 ? null : x.response, { status: x.status, headers: new Headers(x.getAllResponseHeaders().trim().split(/\\r?\\n/).filter(Boolean).map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])) })); };
        x.onerror = () => reject(new TypeError("network"));
        x.send(init.body);
      }));
    });
  }
  return s;
}`;
const SIGNAL = `export const signal = (v) => { const s = { get value() { return v; }, set: (x) => { v = x; } }; return s; };`;

const variants: [string, Record<string, string>, string][] = [
  ["today", { "call.js": today }, `import { callServer } from "./call.js"; window.x = (...a) => callServer("/__fk/fn/a", a);`],
  ["result", { "call.js": result }, `import { callServer } from "./call.js"; window.x = (...a) => callServer("/__fk/fn/a", a);`],
  ["files", { "call.js": files }, `import { callServer } from "./call.js"; window.x = (...a) => callServer("/__fk/fn/a", a);`],
  ["files, a page without progress()", { "call.js": send }, `import { callServer } from "./call.js"; window.x = (...a) => callServer("/__fk/fn/a", a);`],
  ["files, a page with progress()", { "call.js": send, "progress.js": progress, "signal.js": SIGNAL }, `import { callServer } from "./call.js"; import { progress } from "./progress.js"; window.x = (...a) => callServer("/__fk/fn/a", a); window.p = progress({ url: "/__fk/fn/a" });`],
];

const gz: Record<string, number> = {};
// the page's own signal, as an fk page has one already: counted in each, so only progress()'s code shows
const base = async (dir: string, entry: string) => {
  const r = await Bun.build({ entrypoints: [join(dir, entry)], target: "browser", minify: true });
  if (!r.success) throw new AggregateError(r.logs);
  return Bun.gzipSync(new Uint8Array(await r.outputs[0]!.arrayBuffer()), { level: 9 }).length;
};
for (const [name, files, page] of variants) {
  const dir = join(OUT, name.replace(/\W+/g, "-"));
  mkdirSync(dir, { recursive: true });
  for (const [f, code] of Object.entries(files)) writeFileSync(join(dir, f), code);
  writeFileSync(join(dir, "signal.js"), files["signal.js"] ?? SIGNAL);
  writeFileSync(join(dir, "page.js"), page + (files["progress.js"] ? "" : ` import { signal } from "./signal.js"; window.s = signal(0);`));
  gz[name] = await base(dir, "page.js");
}
console.log("\nA page calling a server function: gzip of its bundle, against today's call\n");
for (const [name, n] of Object.entries(gz)) console.log(`  ${name.padEnd(36)} ${String(n).padStart(5)} B  ${name === "today" ? "" : `${n - gz.today! >= 0 ? "+" : ""}${n - gz.today!} B`}`);
writeFileSync(join(import.meta.dir, "size.json.out"), JSON.stringify(gz, null, 2));
