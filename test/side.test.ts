// What a question answers in a page, when it is one of the side (src/build/side.ts, #566).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importedBy, sidesOf } from "../src/build/side";
import { scan } from "../src/build/split";

const T = 'typeof window !== "undefined"';

/** What `question` answers in a page, in a module that starts with `head`. */
const asked = (head: string, path = "/none.ts") => (question: string) => {
  const code = `${head}\n${question}`;
  const s = scan(code);
  if (typeof s === "string") throw new Error(s);
  return sidesOf(code, s, "ts", importedBy(path)).inPage(head.length + 1, code.length);
};

const HEAD = `import { existsSync } from "node:fs";
const isServer = typeof window === "undefined", isBrowser: boolean = !isServer;
const onServer = (): boolean => isServer;
const inBlock = () => { return !("window" in globalThis); };
export function onPage() {
  return !!globalThis.window;
}
const where = isServer ? "server" : "browser";
const env = { url: "postgres://a:b@c/d", server: isServer, on: { page: onPage() } } as const;
const verbose = false, dev = process.env.NODE_ENV !== "production";
const canUseDOM = !!(typeof window !== "undefined" && window.document && window.document.createElement), hasDOM = Boolean(typeof window !== "undefined" && window?.document);
const spread = { server: isServer, ...env }, itself: boolean = itself || isServer;
const reads = () => { log(); return isServer; }, given = (x: boolean) => isServer;
let later = isServer;
let written = isServer, inPattern = isServer;
const write = () => { written = true; [inPattern] = [true]; };
const { server: taken, url: address } = env;
const { ssr, ...others } = { ssr: isServer };
const { nested: { deep } } = { nested: { deep: isServer } };`;

test("a question of the side, asked in any way, has its answer in a page", () => {
  const is = asked(HEAD);
  for (const q of ["isServer", "(isServer)", "!isBrowser", "onServer()", "inBlock()", "!onPage()", "!canUseDOM", "!hasDOM", 'where === "server"', 'where !== "browser"', "env.server", "env?.server", 'typeof window === "undefined"', "typeof document == 'undefined'", 'typeof globalThis.window === "undefined"', '!("document" in globalThis)', "!globalThis.window", "globalThis.window === undefined", "globalThis.document == null", 'typeof Bun !== "undefined"'])
    expect([q, is(q), is(`!(${q})`)]).toEqual([q, false, true]);
  // with another beside it, only where it does not count: a setting's value changes nothing
  for (const q of ["isServer && verbose", "verbose && isServer", "isServer && dev", 'existsSync("x") && isServer', "isServer && existsSync(env.url)", "isServer && !verbose"]) expect([q, is(q)]).toEqual([q, false]);
  for (const q of ["isBrowser || verbose", "dev || onPage()"]) expect([q, is(q)]).toEqual([q, true]);
});

test("what a browser has is an object or a function there, not a text, through a constant too", () => {
  const is = asked(`${HEAD}
const doc = typeof window !== "undefined" ? window.document : undefined, none = isServer ? null : globalThis.document;
const make = isBrowser && document.createElement, root = isBrowser ? document.documentElement : null;`);
  for (const q of ['typeof document.createElement === "function"', 'typeof window.document?.createElement === "function"', 'typeof document.documentElement === "object"', 'typeof globalThis.window === "object"', 'typeof doc === "object"', "doc !== undefined", "doc != null", "none !== null", "!!none && !!root", 'typeof make === "function"', 'typeof root == "object" && root !== null'])
    expect([q, is(`${T} && (${q})`), is(`isServer || !(${q})`)]).toEqual([q, true, false]);
  for (const q of ['typeof document.createElement === "string"', 'typeof document.documentElement === "function"', 'typeof doc === "string"', "doc === null", "make == undefined"]) expect([q, is(`${T} && ${q}`)]).toEqual([q, undefined]);
  // (two of them, what one has, or a part of a question it cannot work out: not told)
  for (const q of ["window !== document", "doc === none", "make == doc", "doc.length > 3", 'doc == "x"', 'typeof document.body === "object"']) expect([q, is(`${T} && ${q}`)]).toEqual([q, undefined]);
});

test("one that is not of the side, or not certain, has none", () => {
  const is = asked(HEAD);
  for (const q of ["verbose", "!verbose", "dev", "true", "env.url", "env", 'existsSync("x")', "isServer || verbose", "isBrowser && dev", "onServer", "isServer()", "unknown", "env.server.x", "env.on.none", "env.on", "itself", "reads()", "given(true)", "written", "inPattern", "address", "ssr", "deep", "x.isServer", "Bun.env.X", "process.env.X && isBrowser"])
    expect([q, is(q)]).toEqual([q, undefined]);
  // (a `let` that nothing writes to, and a name taken from an object, are as a constant and its key)
  expect([is("later"), is("!taken")]).toEqual([false, true]);
  // (a key of an object in another, and one that a `...` brings)
  expect([is("env.on.page"), is("!spread.server"), is('env["on"]?.page && isBrowser')]).toEqual([true, true, true]);
  // (a name of the module's own is not the global)
  expect(asked("const window = undefined;")('typeof window === "undefined"')).toBeUndefined();
  expect(asked("const Bun = 1, globalThis = {};")('typeof Bun !== "undefined" || !("window" in globalThis)')).toBeUndefined();
});

test("one through the app's modules: a name, another's, a star's, a namespace's", () => {
  const dir = mkdtempSync(join(tmpdir(), "fk-side-"));
  try {
    mkdirSync(join(dir, "node_modules/pkg"), { recursive: true });
    const files: Record<string, string> = {
      "env.ts": 'export const isServer: boolean = typeof window === "undefined";\nexport function onPage(): boolean { return !isServer; }\nexport const env = { server: isServer, url: "x" };\nexport const verbose = true;\n',
      "names.tsx": 'import { onPage } from "./env";\nexport { isServer as srv, env } from "./env";\nexport const View = () => <p>{String(onPage())}</p>;\nexport const inPage = onPage();\nexport * as all from "./env";\n',
      "star.ts": 'export * from "./names";\n',
      "value.ts": 'import { isServer } from "./env";\nexport default isServer;\n',
      "fn.ts": 'export default function () {\n  return typeof window === "undefined";\n}\n',
      "named.ts": 'export default function onServer() { return typeof window === "undefined"; }\n',
      "arrow.ts": 'export default () => typeof window === "undefined";\n',
      "cls.ts": "export default class {}\n",
      "a.ts": 'export { x } from "./b";\n',
      "b.ts": 'export { x } from "./a";\n',
      "node_modules/pkg/package.json": '{ "name": "pkg", "main": "index.js" }',
      "node_modules/pkg/index.js": 'export const isServer = typeof window === "undefined";\n',
    };
    for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
    const is = asked('import { srv, env, inPage, all } from "./star";\nimport { onPage as on, verbose } from "./env";\nimport * as ns from "./env";\nimport { x } from "./a";\nimport { none } from "./none";\nimport { isServer } from "pkg";\nimport value from "./value";\nimport fn from "./fn";\nimport named from "./named";\nimport arrow from "./arrow";\nimport cls, { default as same } from "./cls";', join(dir, "db.ts"));
    for (const q of ["srv", "env.server", "!inPage", "!on()", "ns.isServer", "!ns.onPage()", "all.isServer", "all.env.server", "ns.env.server", "value", "fn()", "named()", "arrow()"]) expect([q, is(q)]).toEqual([q, false]);
    for (const q of ["verbose", "env.url", "ns", "ns.verbose", "x", "none", "isServer", "cls", "same", "fn"]) expect([q, is(q)]).toEqual([q, undefined]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
