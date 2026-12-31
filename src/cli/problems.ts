// `fk check`: what is wrong in an app, found without running it, as a list an
// assistant (or CI) reads: the build's errors (the compiler's, the routes',
// the server functions', an import that is not there) and warnings, and the
// habits of other frameworks fk has no place for (useState, "use client",
// <Show>, an import from React), each at its file and line, with the fix.
import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { mask } from "../build/server-fns";

/** fk's own source folder (its modules, as a build's message names them). */
const FK_SRC = dirname(import.meta.dir);

/** One thing `fk check` found. */
export interface Problem {
  /** The file, from the app's folder (none: the app as a whole). */
  file?: string;
  line?: number;
  column?: number;
  level: "error" | "warning";
  message: string;
  /** What to write instead. */
  fix?: string;
  /** The guide that explains it. */
  docs?: string;
}

const DOCS = "https://fk.selhorst.dev/docs";
const MISTAKES = `${DOCS}/ai/mistakes`;

/** What another framework's name is in fk: the fix, and where it is explained. */
const NAMES: Record<string, { fix: string; docs: string }> = {};
const name = (names: string[], fix: string, docs: string) => {
  for (const n of names) NAMES[n] = { fix, docs };
};
name(["useState", "createSignal"], "const count = signal(0): read and write count.value (no setter, no getter call)", `${MISTAKES}#state`);
name(
  ["useEffect", "useLayoutEffect", "createEffect", "createRenderEffect", "watchEffect", "watch"],
  "effect(() => …) runs again when what it read changes, no dependency array; code that runs once in the browser is onMount(() => …), a cleanup onCleanup",
  `${MISTAKES}#effects`,
);
name(["useMemo", "createMemo", "computed"], "memo(() => …): a value computed from signals, kept up to date", `${MISTAKES}#runs-once`);
name(["useCallback"], "a plain function: a component runs once, its functions are made once", `${MISTAKES}#runs-once`);
name(["useRef", "ref"], "a variable: a component runs once (an element: let input; <input ref={(el) => (input = el)} />)", `${DOCS}/reactivity`);
name(["useReducer", "createStore", "reactive"], "store({ … }) for an object whose fields update alone, or a signal", `${DOCS}/reactivity`);
name(["useContext", "createContext"], "context() from fk", `${DOCS}/reactivity`);
name(["Link", "NavLink", "A"], '<a href="/about">: the router takes every link over (aria-current on the current page\'s)', `${MISTAKES}#html`);
name(["Head", "Helmet", "Title", "Meta"], "<title> and <meta> written anywhere in the page: fk moves them to the head", `${MISTAKES}#html`);
name(["Show"], "{user.value ? <Profile /> : <Login />}, or && for nothing in its place", `${MISTAKES}#control-flow`);
name(["Index"], "{todos.value.map((t) => <li>{t.text}</li>)}, or <For each={…}>", `${MISTAKES}#control-flow`);
name(["Image"], "<img> (sizes and lazy loading are HTML's own attributes)", `${MISTAKES}#html`);
name(
  ["useRouter", "useNavigate", "useParams", "useSearchParams", "usePathname", "useLocation"],
  'navigate(), params(), url(), search() from "fk/router"; a page\'s params are in its load ({ params })',
  `${DOCS}/router`,
);

/** The frameworks an import names: their modules' prefixes. */
const FRAMEWORKS: [RegExp, string][] = [
  [/^(?:react|react-dom)(?:\/|$)/, "React"],
  [/^preact(?:\/|$)/, "Preact"],
  [/^next(?:\/|$)/, "Next.js"],
  [/^react-router(?:-dom)?(?:\/|$)/, "React Router"],
  [/^(?:solid-js|@solidjs\/)/, "Solid"],
  [/^vue(?:\/|$)/, "Vue"],
  [/^svelte(?:\/|$)/, "Svelte"],
];

/** The hooks and components looked for when nothing in the file declares them: a habit, not a name of the app's. */
const HABITS = new Set(["useState", "useEffect", "useLayoutEffect", "useMemo", "useCallback", "useRef", "useReducer", "useContext", "createSignal", "createEffect", "createMemo", "createStore"]);
const TAGS = new Set(["Show", "Link", "Index", "Head"]);

const DIRECTIVES: Record<string, Omit<Problem, "file" | "line" | "column">> = {
  client: {
    level: "warning",
    message: '"use client" does nothing in fk: every component renders on the server and runs in the browser',
    fix: "delete it",
    docs: `${MISTAKES}#data`,
  },
  server: {
    level: "error",
    message: '"use server" does nothing in fk: this code runs in the browser too',
    fix: 'a function the UI calls on the server is server() from "fk/routes": export const save = server(async (…) => …); a page\'s data is its load',
    docs: `${DOCS}/server-functions`,
  },
  cache: {
    level: "warning",
    message: '"use cache" does nothing in fk: nothing is cached unless asked',
    fix: "prerender() for a page written once at the build; a cache-control header for a response",
    docs: `${MISTAKES}#cache`,
  },
};

/** The 1-based line and column of offset `at` in `code`. */
function position(code: string, at: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let k = code.indexOf("\n"); k !== -1 && k < at; k = code.indexOf("\n", k + 1)) {
    line++;
    start = k + 1;
  }
  return { line, column: at - start + 1 };
}

/** Whether the call whose `(` ends at `from` is a method's definition: `name(…) {` (or `name(…): T {`). */
function method(code: string, from: number): boolean {
  let depth = 1;
  let i = from;
  for (; i < code.length && depth > 0; i++) depth += code[i] === "(" ? 1 : code[i] === ")" ? -1 : 0;
  return /^\s*(?::[^;{}=]*)?\{/.test(code.slice(i, i + 200));
}

/** The habits of other frameworks in one module (`file`: its path from the app's folder), each at its line. */
export function habits(code: string, file: string): Problem[] {
  const jsx = /\.[jt]sx$/.test(file);
  const tags: { name: string; at: number }[] = [];
  let masked: string;
  try {
    masked = mask(code, jsx, tags);
  } catch {
    return [];
  }
  const out: Problem[] = [];
  const at = (offset: number, p: Omit<Problem, "file" | "line" | "column">) => out.push({ file, ...position(code, offset), ...p });
  // the names the module declares or imports from somewhere that is not another framework: its own
  const own = new Set<string>();
  // (what is imported from another framework: said once, at its import)
  const seen = new Set<string>();
  /** fk/routes' publish, by the names it has here */
  const publishes: string[] = [];
  for (const m of masked.matchAll(/\b(?:function\*?|class|const|let|var)\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)/g)) own.add(m[1]!);
  for (const m of masked.matchAll(/\b(?:const|let|var)\s*[[{]([^\]}=]*)[\]}]\s*=/g)) for (const n of m[1]!.matchAll(/[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/g)) own.add(n[0]);
  // a function's parameters (`function wrap(useState)`, `(useState) =>`, `useState =>`): its own names too
  for (const m of masked.matchAll(/\bfunction\b[^(]*\(([^)]*)\)|\(([^()]*)\)\s*(?::[^=]*?)?=>|([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*=>/g))
    for (const n of (m[1] ?? m[2] ?? m[3]!).matchAll(/(?<![\w$\u0080-\uffff.:])[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*/g)) own.add(n[0]);
  // imports and re-exports: `import … from "x"`, `export … from "x"`, `import "x"`, `import("x")`, `require("x")`
  // (the module's name is a string: kept in the code as its quotes, read from the source)
  const IMPORT = /\b(?:(?:import|export)\s+(type\s+)?([\w$\u0080-\uffff*\s{},]*?)\s*\bfrom\s*|import\s*|(?:import|require)\s*\(\s*)(["'])/g;
  for (const m of masked.matchAll(IMPORT)) {
    const q = m.index! + m[0].length - 1;
    const end = code.indexOf(m[3]!, q + 1);
    if (end === -1) continue;
    const from = code.slice(q + 1, end);
    // (`* as R`: the namespace, R; `type X` in the braces: erased, nothing of it runs)
    const all = [...(m[2] ?? "").replace(/\*\s*as\s+/, "").matchAll(/(type\s+)?(?:([\w$\u0080-\uffff]+)\s+as\s+)?([\w$\u0080-\uffff]+)/g)].filter((n) => n[0] !== "type");
    const names = all.filter((n) => n[1] === undefined).map((n) => ({ imported: n[2] ?? n[3]!, local: n[3]! }));
    const framework = FRAMEWORKS.find(([re]) => re.test(from))?.[1];
    if (framework !== undefined && m[1] === undefined && (names.length > 0 || all.length === 0)) {
      const known = names.find((n) => NAMES[n.imported] !== undefined);
      for (const n of names) seen.add(n.local);
      at(q, {
        level: "error",
        message: `an import from "${from}": ${framework} is not part of an fk app${names.length > 0 ? ` (${names.map((n) => n.imported).join(", ")})` : ""}`,
        fix: known !== undefined ? `${known.imported}: ${NAMES[known.imported]!.fix}` : "fk's own: the core from \"fk\", routing from \"fk/routes\", navigation from \"fk/router\"",
        docs: known !== undefined ? NAMES[known.imported]!.docs : `${MISTAKES}#imports`,
      });
      continue;
    }
    if (/^fk\/internal(?:\/|$)/.test(from)) {
      at(q, {
        level: "error",
        message: `an import from "${from}": what compiled code imports, changed without notice`,
        fix: 'fk\'s documented modules: the core from "fk", routing from "fk/routes", navigation from "fk/router"',
        docs: `${MISTAKES}#imports`,
      });
      continue;
    }
    if (from === "fk/routes" && m[1] === undefined) for (const n of names) if (n.imported === "publish") publishes.push(n.local);
    // one from fk itself of another framework's name: fk has none (the build says it too, less plainly)
    if ((from === "fk" || from.startsWith("fk/")) && m[1] === undefined) {
      const theirs = names.find((n) => HABITS.has(n.imported) || TAGS.has(n.imported));
      if (theirs !== undefined) {
        for (const n of names) seen.add(n.local);
        at(q, { level: "error", message: `fk has no ${theirs.imported} (imported from "${from}")`, fix: NAMES[theirs.imported]!.fix, docs: NAMES[theirs.imported]!.docs });
      }
      continue;
    }
    for (const n of names) own.add(n.local);
  }
  // publish() given a path with a value in it, not its socket's key: read again, a value is another room (#520)
  for (const n of publishes)
    for (const m of masked.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${n.replace(/\$/g, "\\$")}\\s*(?:<[^()]*>\\s*)?\\(\\s*(["'\`])`, "g"))) {
      const q = m.index! + m[0].length - 1;
      // (the masked code has a string's quotes and a template's `${…}`, not their text)
      const text = m[1] === "`" ? /^`[^`]*?\$\{/ : /^(["'])[^"']*\1\s*\+/;
      if (!text.test(masked.slice(q))) continue;
      at(m.index!, {
        level: "error",
        message: `${n}() with a path that has a value in it: a value from a request, read again as a path, is another room ("board/" is "board")`,
        fix: 'the socket file\'s key, and its parameters apart: publish("/chat/[room]/socket", { params: { room } }, topic, message)',
        docs: `${DOCS}/websockets`,
      });
    }
  // a directive: a string alone as a statement, at a module's or a function's start
  for (const m of code.matchAll(/(["'])use (client|server|cache)\1/g)) {
    const k = m.index!;
    if (masked[k] !== m[1]) continue;
    let p = k - 1;
    while (p >= 0 && /\s/.test(masked[p]!)) p--;
    const before = p < 0 ? "" : masked[p]!;
    if (before !== "" && before !== "{" && before !== ";" && before !== "}") continue;
    at(k, DIRECTIVES[m[2]!]!);
  }
  // a hook called that nothing declares (its type arguments too: `useState<number>(0)`); not a method
  // written with that name (`useState() {`, an object's or a class's)
  for (const m of masked.matchAll(/(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?:<[^()<>]*>\s*)?\(/g)) {
    const n = m[1]!;
    if (!HABITS.has(n) || own.has(n) || seen.has(n) || method(masked, m.index! + m[0].length)) continue;
    seen.add(n);
    at(m.index!, { level: "error", message: `${n}() is not fk's, and nothing in this file declares it`, fix: NAMES[n]!.fix, docs: NAMES[n]!.docs });
  }
  // a component of another framework's, written in JSX, that nothing declares
  for (const t of tags) {
    if (!TAGS.has(t.name) || own.has(t.name) || seen.has(t.name)) continue;
    seen.add(t.name);
    at(t.at, { level: "error", message: `<${t.name}> is not fk's, and nothing in this file declares it`, fix: NAMES[t.name]!.fix, docs: NAMES[t.name]!.docs });
  }
  return out;
}

/** A build's message (Bun's, or the text of an fk error) as a Problem: its file from `root`, its line; a column past its line's end (compiled code's) left out. */
export function fromBuild(log: { message: string; level?: string; position?: { file: string; line: number; column: number } | null }, root: string): Problem {
  let message = log.message;
  let file: string | undefined;
  let line: number | undefined;
  let column: number | undefined;
  const pos = log.position;
  if (pos?.file) file = pos.file;
  if (pos !== null && pos !== undefined && pos.line > 0) {
    line = pos.line;
    column = pos.column + 1;
  }
  // fk's own errors name the file and line in their text: "<path>: fk: … (line 4)", "routes/c.tsx:2: …"
  // (a path in the app's folder read whole, a space in it too: "/home/me/my app/routes/a.tsx: …")
  const inRoot = message.startsWith(root + "/") || message.startsWith(root + "\\") ? /^(.+?\.[cm]?[jt]sx?)(?::(\d+))?: /.exec(message) : null;
  const named = inRoot ?? /^(\S+?\.[cm]?[jt]sx?)(?::(\d+))?: /.exec(message);
  // (the file it names is the one at fault: Bun's position may be the module that imported it)
  if (named !== null) {
    file = named[1]!;
    line = named[2] !== undefined ? Number(named[2]) : undefined;
    column = undefined;
    message = message.slice(named[0].length);
  }
  const lined = /\s*\(line (\d+)\)/.exec(message);
  if (lined !== null) {
    if (named !== null || line === undefined) line = Number(lined[1]);
    message = message.slice(0, lined.index) + message.slice(lined.index + lined[0].length);
  }
  message = message.replace(/^fk: /, "");
  // fk's own modules as the app imports them ("../../src/index.ts" is fk, ".../src/router.ts" fk/router)
  // (Bun writes them from the folder fk runs in)
  message = message.replace(/"((?:[^"]*?[\\/])?src[\\/]((?:public[\\/]|build[\\/])?)([\w-]+)\.ts)"/g, (all, path: string, folder: string, name: string) =>
    resolve(path) === resolve(FK_SRC, folder, `${name}.ts`) ? `"${name === "index" ? "fk" : `fk/${name}`}"` : all,
  );
  const out: Problem = { level: log.level === "warning" ? "warning" : "error", message };
  if (file !== undefined) {
    const abs = file.startsWith("/") || /^[A-Za-z]:[\\/]/.test(file);
    // (with / on every platform: Windows' \ too)
    out.file = (abs ? relative(root, file) : file).replaceAll("\\", "/");
    if (line !== undefined) {
      out.line = line;
      try {
        const text = readFileSync(abs ? file : `${root}/${file}`, "utf8").split("\n")[line - 1];
        if (column !== undefined && text !== undefined && column <= text.length + 1) out.column = column;
      } catch {}
    }
  }
  return out;
}

/** The problems sorted by file and line, one for each place: an error there before a warning, the first said kept (a habit before the build's error it causes). */
export function sorted(problems: Problem[]): Problem[] {
  // per place, the first said; an error said after a warning there takes its place (it fails the check)
  const kept = new Map<string, Problem>();
  for (const p of problems) {
    const key = p.file !== undefined && p.line !== undefined ? `${p.file}:${p.line}` : `${p.file}|${p.message}`;
    const was = kept.get(key);
    if (was === undefined || (was.level !== "error" && p.level === "error")) kept.set(key, p);
  }
  const out = [...kept.values()];
  // (each's fields in one order: where, then what)
  return out
    .sort((a, b) => (a.file ?? "").localeCompare(b.file ?? "") || (a.line ?? 0) - (b.line ?? 0))
    .map(({ file, line, column, level, message, fix, docs }) => JSON.parse(JSON.stringify({ file, line, column, level, message, fix, docs })) as Problem);
}

/** The problems as the terminal shows them; `color`: with ANSI colors. */
export function formatProblems(problems: Problem[], color: boolean): string {
  const paint = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const lines: string[] = [];
  for (const p of problems) {
    const where = p.file === undefined ? "the app" : `${p.file}${p.line !== undefined ? `:${p.line}${p.column !== undefined ? `:${p.column}` : ""}` : ""}`;
    lines.push(`${paint("1", where)}  ${p.level === "error" ? paint("31", "error") : paint("33", "warning")}  ${p.message}`);
    if (p.fix !== undefined) lines.push(`  fix: ${p.fix}`);
    if (p.docs !== undefined) lines.push(`  see ${p.docs}`);
  }
  const errors = problems.filter((p) => p.level === "error").length;
  const warnings = problems.length - errors;
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  lines.push(problems.length === 0 ? paint("32", "fk check: no problem found") : `fk check: ${count(errors, "error")}, ${count(warnings, "warning")}`);
  return lines.join("\n");
}
