// An app's messages (messages/<locale>.ts), read for its build, and fk messages.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { appFile } from "../build/routes-scan";
import { fail, stop } from "./report";

/**
 * routes/i18n.ts's locales and each one's messages file (messages/<locale>.ts),
 * every locale's checked against the default's: a key, or a message's
 * parameters, missing or added. In a build an error; in development a
 * warning (a translation under way).
 */
export function readLocales(root: string, config: string, strict: boolean): { def: string; locales: string[]; files: Record<string, string>; names: string[]; source: (l: string, name: string) => string } {
  const read = localesOf(root, config);
  const c = read.config as { default?: string; others?: string[]; fallback?: Record<string, string> } | undefined;
  if (c === undefined || typeof c.default !== "string" || !Array.isArray(c.others))
    stop(`routes/i18n.ts: fk expected its default export to be locales({ default: "en", others: ["pt"] }), and found ${c === undefined ? "none" : "another value"}`);
  const files: Record<string, string> = {};
  const problems: string[] = [];
  for (const l of [c.default, ...c.others]) {
    const f = appFile(join(root, "messages"), l);
    if (f === null) problems.push(`messages/${l}.ts: fk expected the ${l === c.default ? "default locale's" : `"${l}"`} messages (routes/i18n.ts names it) and found no such file`);
    else files[l] = f;
  }
  // each message an export of its own (the browser's bundle keeps a page's only)
  const exportsOf = (l: string) => {
    const m = read.messages[l] ?? { default: false, keys: {} };
    if (m.default)
      stop(
        `${relative(root, files[l]!)}: fk expected each message as an export of its own (\`export const hello = (name: string) => …\`) and found a default export: a page's bundle keeps only the messages it reads, and a bundler cannot take some of an object's properties`,
      );
    return m.keys;
  };
  const all = [c.default, ...c.others];
  for (const [from, to] of Object.entries(c.fallback ?? {}))
    if (!all.includes(from) || !all.includes(to)) stop(`routes/i18n.ts: fallback { "${from}": "${to}" }: fk expected locales it names (${all.join(", ")})`);
  /** a locale's chain: itself, then its fallback's, as far as it goes */
  const chain = (l: string) => {
    const out = [l];
    for (let f = c.fallback?.[l]; f !== undefined && !out.includes(f); f = c.fallback?.[f]) out.push(f);
    return out;
  };
  const loaded = new Map<string, Record<string, number>>();
  const exp = (l: string) => {
    if (!loaded.has(l)) loaded.set(l, files[l] === undefined ? {} : exportsOf(l));
    return loaded.get(l)!;
  };
  const def = files[c.default] === undefined ? undefined : exp(c.default);
  if (def !== undefined)
    for (const l of c.others) {
      if (files[l] === undefined) continue;
      const m = exp(l);
      const name = relative(root, files[l]!);
      for (const k of Object.keys(def)) {
        // a variant's: from its fallback, when the chain has it
        if (!(k in m) && chain(l).slice(1).some((f) => k in exp(f))) continue;
        if (!(k in m)) problems.push(`${name}: fk expected \`${k}\` (in ${relative(root, files[c.default]!)}) and found none: add it, or a page in "${l}" shows nothing there${c.fallback?.[l] === undefined ? ` (or name a fallback for "${l}" in routes/i18n.ts)` : ""}`);
        else if (def[k]! >= 0 && m[k] !== def[k])
          problems.push(`${name}: \`${k}\` takes ${m[k]! >= 0 ? m[k] : "no"} parameter(s) where ${relative(root, files[c.default]!)}'s takes ${def[k]}`);
      }
      for (const k of Object.keys(m)) if (!(k in def)) problems.push(`${name}: \`${k}\` is not in ${relative(root, files[c.default]!)}: the default locale's messages name every key (a typo?)`);
    }
  if (problems.length > 0) {
    if (strict) stop(problems.join("\n"));
    for (const p of problems) console.warn(`\x1b[33mfk\x1b[0m ${p}`);
  }
  // the file a locale's message comes from: its own, or the chain's first that has it
  const source = (l: string, n: string) => files[chain(l).find((x) => n in exp(x)) ?? l]!;
  return { def: c.default, locales: all, files, names: def === undefined ? [] : Object.keys(def), source };
}

/** What a child process read of routes/i18n.ts and messages/: the locales, and each locale's messages (a message's parameter count; -1, not a function). */
interface LocalesRead {
  config: unknown;
  messages: Record<string, { default: boolean; keys: Record<string, number> }>;
}

/** The last read, by routes/i18n.ts's path: with its files' times, read again once one changes (a function: `fk messages` runs before this file's constants are set). */
function localesRead(): Map<string, { stamp: string; read: LocalesRead }> {
  return ((globalThis as { [k: symbol]: any })[Symbol.for("fk.localesRead")] ??= new Map());
}

/**
 * routes/i18n.ts's locales and their messages' exports, loaded in a child
 * process: loaded in this one, they would load fk's runtime with them, before
 * fk dev's plugin compiles it for the server (every page then renders as
 * [object Object]), and with it a save's `require` of them fails (#140).
 */
function localesOf(root: string, config: string): LocalesRead {
  const dir = join(root, "messages");
  const files = [config, ...(existsSync(dir) ? readdirSync(dir).map((f) => join(dir, f)) : [])];
  const stamp = files.map((f) => {
    try {
      return f + " " + statSync(f).mtimeMs;
    } catch {
      return f;
    }
  }).join("\n");
  const was = localesRead().get(config);
  if (was?.stamp === stamp) return was.read;
  const script = `
    const { appFile } = await import(${JSON.stringify(join(import.meta.dir, "../build/routes-scan.ts"))});
    const c = (await import(${JSON.stringify(config)})).default?.config;
    const out = { config: c ?? null, messages: {} };
    if (c && typeof c.default === "string" && Array.isArray(c.others))
      for (const l of [c.default, ...c.others]) {
        const f = appFile(${JSON.stringify(dir)}, l);
        if (f === null) continue;
        const m = await import(f);
        const keys = {};
        for (const k of Object.keys(m)) if (k !== "default") keys[k] = typeof m[k] === "function" ? m[k].length : -1;
        out.messages[l] = { default: "default" in m, keys };
      }
    process.stdout.write(JSON.stringify(out));`;
  const r = Bun.spawnSync([process.execPath, "-e", script], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`routes/i18n.ts and messages/: fk could not load them:\n${r.stderr.toString().trim()}`);
  const read = JSON.parse(r.stdout.toString()) as LocalesRead;
  if (read.config === null) read.config = undefined;
  localesRead().set(config, { stamp, read });
  return read;
}

/** A message written as text: its parameters as declared, their names, and its text with `{name}` for each ("Olá, {name}"); undefined with logic (a plural, JSX, a condition). */
interface Declared {
  params: string;
  names: string[];
  text: string | undefined;
  /** A text message's declaration as written, whole (its literal may span lines): what an import replaces. */
  written?: string;
}

/** Every message a locale's file exports, read from its source: those that are text, and those with logic. */
function declaredMessages(file: string): Map<string, Declared> {
  // a JavaScript string's escape (after its backslash), and one or a template's `${`
  // (here: the messages command runs before the module's constants are set)
  const ESCAPE = /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g;
  const ESCAPE_OR_HOLE = /\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])|\$\{/g;
  const out = new Map<string, Declared>();
  const code = readFileSync(file, "utf8");
  for (const m of code.matchAll(/^export const ([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*=\s*(.*)$/gm)) out.set(m[1]!, { params: "", names: [], text: undefined });
  const simple = /^export const ([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*=\s*\(([^)]*)\)\s*(?::\s*string\s*)?=>\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*;?\s*$/gm;
  for (const m of code.matchAll(simple)) {
    const params = m[2]!.trim();
    const names = params === "" ? [] : params.split(",").map((p) => p.split(":")[0]!.trim());
    let lit = m[3]!;
    let text: string | undefined;
    if (lit.startsWith("`")) {
      lit = lit.slice(1, -1);
      // only its parameters put in: any other expression is logic
      const rest = lit.replace(/\$\{\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*\}/g, (all, n: string) => (names.includes(n) ? `{${n}}` : all));
      let logic = false;
      // escapes read back in one pass: an escaped `\${` is text, one not escaped is logic
      const read = rest.replace(ESCAPE_OR_HOLE, (all, e: string | undefined) => (e === undefined ? ((logic = true), all) : unescaped(e)));
      text = logic ? undefined : read;
    } else text = lit.slice(1, -1).replace(ESCAPE, (_, e: string) => unescaped(e));
    out.set(m[1]!, { params, names, text, written: m[0] });
  }
  return out;
}

/** An escape's character, as JavaScript reads it: \n, \t, \x41, \u0041, \u{1F600}, a line continued (nothing), any other the character itself. */
function unescaped(e: string): string {
  if (e[0] === "u" || e[0] === "x") return e.length > 1 ? String.fromCodePoint(parseInt(e[1] === "{" ? e.slice(2, -1) : e.slice(1), 16)) : e;
  const simple: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0", "\n": "", "\r\n": "", "\r": "", "\u2028": "", "\u2029": "" };
  return simple[e] ?? e;
}

/**
 * A message's text as TypeScript: `{name}` its parameter, the rest written
 * as it is, on one line: a line break in a translator's text is `\n`, so
 * nothing of it is ever a line of code of its own.
 */
function asTemplate(text: string, names: string[]): string {
  const escaped = text.replace(/[\\`\n\r\u2028\u2029]|\$\{/g, (c) => (c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\u2028" ? "\\u2028" : c === "\u2029" ? "\\u2029" : "\\" + c));
  return "`" + escaped.replace(/\{([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\}/g, (all, n: string) => (names.includes(n) ? "${" + n + "}" : all)) + "`";
}

/**
 * fk messages export: translations/<locale>.json, each locale's messages as
 * text ("Olá, {name}"), the default's in the order of its file, "" for one a
 * locale has not translated; a message with logic (a plural, JSX) listed, to
 * edit in its file. fk messages import <file>: a translator's texts written
 * back into messages/<locale>.ts (the locale its file's name), each with the
 * default's parameters; the locales then checked as fk build does.
 */
export function messagesCommand(a: string[]) {
  const root = process.cwd();
  const config = appFile(join(root, "routes"), "i18n");
  if (config === null) stop("fk messages: fk expected routes/i18n.ts in this folder (the app's locales: run it in the app's folder) and found none");
  const loc = readLocales(root, config, false);
  const def = declaredMessages(loc.files[loc.def]!);
  const [what, file] = a;
  if (what === "export" && file === undefined) {
    mkdirSync(join(root, "translations"), { recursive: true });
    const logic = [...def].filter(([, d]) => d.text === undefined).map(([k]) => k);
    for (const [l, f] of Object.entries(loc.files)) {
      const own = declaredMessages(f);
      const out: Record<string, string> = {};
      for (const [k, d] of def) if (d.text !== undefined) out[k] = own.get(k)?.text ?? "";
      writeFileSync(join(root, "translations", `${l}.json`), JSON.stringify(out, null, 2) + "\n");
      const missing = Object.values(out).filter((t) => t === "").length;
      console.log(`  translations/${l}.json  ${Object.keys(out).length} messages${missing > 0 ? `, ${missing} to translate` : ""}`);
    }
    if (logic.length > 0) console.log(`  with logic, edited in messages/<locale>.ts: ${logic.join(", ")}`);
    return;
  }
  if (what === "import" && file !== undefined) {
    const l = basename(file).replace(/\.json$/, "");
    // a locale of routes/i18n.ts (its file made if it has none), not the default one: its messages are the source the texts come from
    if (!loc.locales.includes(l)) stop(`fk messages import: "${l}" (its file's name) is not a locale of routes/i18n.ts: fk expected one of ${loc.locales.filter((x) => x !== loc.def).join(", ")}`);
    if (l === loc.def) stop(`fk messages import: "${l}" is the default locale, whose messages (${relative(root, loc.files[l]!)}) are the source every translation is made from: fk expected another locale (${loc.locales.filter((x) => x !== loc.def).join(", ")}); edit ${relative(root, loc.files[l]!)} itself`);
    const target = loc.files[l] ?? join(root, "messages", `${l}.ts`);
    const texts = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
    let code = existsSync(target) ? readFileSync(target, "utf8") : "";
    const own = existsSync(target) ? declaredMessages(target) : new Map<string, Declared>();
    let written = 0;
    for (const [k, text] of Object.entries(texts)) {
      if (text === "") continue;
      if (typeof text !== "string") {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` is ${JSON.stringify(text)}, where fk expected its text (a string): left out`);
        continue;
      }
      const d = def.get(k);
      if (d === undefined) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` is not in ${relative(root, loc.files[loc.def]!)}: left out`);
        continue;
      }
      if (d.text === undefined || (own.has(k) && own.get(k)!.text === undefined)) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` has logic (a plural, JSX): edit it in ${relative(root, target)}`);
        continue;
      }
      const unknown = [...text.matchAll(/\{([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\}/g)].map((m) => m[1]!).filter((n) => !d.names.includes(n));
      if (unknown.length > 0) {
        console.warn(`\x1b[33mfk\x1b[0m ${file}: \`${k}\` names {${unknown.join("}, {")}}, which \`${k}\` does not take (${d.names.join(", ") || "none"}): left as text`);
      }
      const line = `export const ${k} = (${d.params}) => ${asTemplate(text, d.names)};`;
      // the declaration whole, as read (a literal written over lines too)
      const was = own.get(k)?.written;
      code = was !== undefined && code.includes(was) ? code.replace(was, () => line) : code + (code === "" || code.endsWith("\n") ? "" : "\n") + line + "\n";
      written++;
    }
    writeFileSync(target, code);
    console.log(`  ${relative(root, target)}: ${written} messages written`);
    readLocales(root, config, false);
    return;
  }
  fail("fk messages: fk expected `export`, or `import <file.json>` (translations/pt.json: the locale is its name)");
}

/**
 * The messages a route reads: each name found in the route file or in a file
 * of the app it imports (following its imports); every one when one of them
 * reads the messages dynamically (\`t[key]\`, \`...t\`). More than it reads,
 * never fewer.
 */
export function routeMessages(file: string, names: string[], root: string, skip: string): string[] {
  const seen = new Set<string>();
  const found = new Set<string>();
  const todo = [file];
  while (todo.length > 0) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    let code: string;
    try {
      code = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    // what messages() gives, read by a computed key or spread: every message
    const vars = [...code.matchAll(/(?:const|let|var)\s+([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*=\s*messages\(\)/g)].map((m) => m[1]!);
    if (/messages\(\)\s*\[/.test(code) || vars.some((v) => new RegExp(`(?:\\b${v}\\s*\\[|\\.\\.\\.${v}\\b)`).test(code))) return names;
    for (const n of names) if (!found.has(n) && new RegExp(`\\b${n.replace(/\$/g, "\\$")}\\b`).test(code)) found.add(n);
    const loader = f.endsWith(".tsx") ? "tsx" : f.endsWith(".jsx") ? "jsx" : f.endsWith(".js") ? "js" : "ts";
    for (const i of new Bun.Transpiler({ loader }).scanImports(code)) {
      try {
        const r = Bun.resolveSync(i.path, dirname(f));
        // (code only: a stylesheet, an image or JSON it imports is no module to read)
        if (/\.[cm]?[jt]sx?$/.test(r) && r.startsWith(root + sep) && !r.includes(`${sep}node_modules${sep}`) && !r.startsWith(skip)) todo.push(r);
      } catch {}
    }
  }
  return [...found];
}
