// Which side a question is about: `if (isServer) db.on(…); else start()` (#566).
//
// Only a question whose answer in a page is certain, and another where there is no window, tells the server's code
// from the page's. It may be asked through a constant, a function that returns it, an object's key or an import of
// the app's: each is read for what it is worth on the two sides, and Bun works out the rest. `config.verbose` or
// `existsSync(…)` says nothing of whose the arms are, and the page is not to be given what it names.
//
// Bun answers `typeof window` before it reads the imports, and a constant after: `if (isServer) db.on(…)` left `db`'s
// module, and its key, in the page (#585). So the question a name stands for is written in its place, wherever it is
// used (see asWindow), by both of a build's readings of a module.
import { type Changed, changedIn, fileOf, type Files, mayChange, newFiles, originOf } from "./files";
import { reached } from "./kept";
import { armsOf, doing, type Item, neverRun, type Scan, scan, statementOf } from "./split";
import { ACTS, ofServer, SERVER } from "./whose";

type Loader = "tsx" | "ts" | "js";

/** What a name is worth, or what calling it gives, in a page and where there is no window, when it is not the same: written out (undefined: fk cannot tell). */
interface Worth {
  call: boolean;
  page: string | undefined;
  server: string | undefined;
  /** a key of an object that the app's code may change (see files.ts), or made with one: not to be asked in its place */
  changes?: boolean;
}
/** An export of a module's (`member`: a key of it). */
export interface Imported {
  (spec: string, name: string, member?: string): Worth | undefined;
  /** whether the app's code may change a key of an object the module declares */
  changes?(name: string, member: string): boolean;
}

const NAME = "[A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*";
/** (`...isServer`: a name; `x.isServer`: a key) */
const USES = new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(${NAME})(?:\\s*(?:\\?\\.|\\.)\\s*(${NAME}))?`, "g");
/** What writes to what is before it, or after it. */
const WRITTEN_TO = /^\s*(?:=(?![=>])|\+\+|--|(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)=)/;
const WRITES = /(?:\+\+|--|(?<![\w$\u0080-\uffff.])delete)\s*$/;
/** What takes a `!x` before it as another thing than `x`: `x.key`, `x[0]`, `x()`, `x ** 2`. */
const TAKES = /^\s*!?\s*(?:\??\.|[[(`]|\*\*)/;
/** A value written out as a text, a number, a yes or no. */
const PLAIN = /^(?:!0|!1|true|false|void 0|-?[\d.]+|"(?:[^"\\]|\\.)*")$/;
/** The question itself, and nothing else. */
const ASKS = /^\s*\(?\s*(?:typeof\s*\(?\s*(?:window|document)\s*\)?\s*[!=]==?\s*["'`]\s*["'`]|["'`]\s*["'`]\s*[!=]==?\s*typeof\s*\(?\s*(?:window|document)\s*\)?)\s*\)?\s*$/;
/** A function that takes nothing, up to what it returns. */
const RETURNS = new RegExp(`^\\s*(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>(?!\\s*\\{)|(?:\\(\\s*\\)(?:\\s*:\\s*\\w+)?\\s*=>|(?:export\\s+(?:default\\s+)?)?function(?:\\s+${NAME})?\\s*\\(\\s*\\)(?:\\s*:\\s*\\w+)?)\\s*(\\{)\\s*return(?![\\w$\\u0080-\\uffff]))`);
const LITERAL = /^\$fk_is\((!0|!1|true|false|void 0|\{\}|\(\) => \{\}|-?[\d.]+|"(?:[^"\\]|\\.)*")\);?$/;

const writers = new Map<string, Bun.Transpiler>();
/** What writes a code as it is, but for the names of `define` (an app asks with the same few, in most modules). */
function writes(loader: Loader, define: Record<string, string>): Bun.Transpiler {
  const key = loader + JSON.stringify(define);
  let t = writers.get(key);
  if (t === undefined) {
    if (writers.size > 200) writers.clear();
    writers.set(key, (t = new Bun.Transpiler({ loader, define: { ...define, "process.env.NODE_ENV": "process.env.NODE_ENV" }, deadCodeElimination: false })));
  }
  return t;
}

/**
 * `js` with what is known in it worked out. `window` and the others are a `{}` there, a function `() => {}`: Bun
 * does not say what they are compared to nothing, nor what `{}` is, and a text in their place would be a wrong
 * answer (`typeof document.createElement`). Two of them compared are not told.
 */
function folded(js: string): string {
  for (;;) {
    const out = reached(js).trim();
    js = out
      .replace(/typeof \{\}(?![.[(?])/g, '"object"')
      .replace(/(?:\{\}|\(\(\) => \{\}\)) ([!=])==? (?:void 0|null)(?![\w$.[(?])/g, (_, is) => String(is === "!"))
      .replace(/(?<=\(|&& |\|\| |\? |: )(?:\{\}|\(\(\) => \{\}\)) && /g, "");
    if (js === out) return out;
  }
}

/** Where a key's value is in the object `m` has from `from` to `to`, masked; undefined when it has a `...` or no such key. */
function keyOf(m: string, from: number, to: number, key: string): [number, number] | undefined {
  from += /^\s*/.exec(m.slice(from, to))![0].length;
  if (m[from] !== "{") return undefined;
  let found: [number, number] | undefined;
  for (let i = from, depth = 0, start = from + 1; i < to; i++) {
    if ("([{".includes(m[i]!)) depth++;
    else if (")]}".includes(m[i]!)) depth--;
    if (depth === 0 || (depth === 1 && m[i] === ",")) {
      const [all, name] = /^\s*(\.\.\.|[\w$\u0080-\uffff]+(?=\s*:))\s*:?/.exec(m.slice(start, i)) ?? [];
      if (name === "...") return undefined;
      if (name === key) found = [start + all!.length, i];
      if (depth === 0) return /^\s*(?:as\s+const\s*)?$/.test(m.slice(i + 1, to)) ? found : undefined;
      start = i + 1;
    }
  }
  return undefined;
}

interface Edit {
  from: number;
  to: number;
  by: string;
}
/** A code with some of it written another way. */
function edited(code: string, edits: Edit[]): string {
  let [r, at] = ["", 0];
  for (const { from, to, by } of [...edits].sort((a, b) => a.from - b.from)) {
    // (a line break in it stays one)
    (r += code.slice(at, from) + by + "\n".repeat(Math.max(0, code.slice(from, to).split("\n").length - by.split("\n").length))), (at = to);
  }
  return r + code.slice(at);
}

/** What the questions of a module (`code`, read by scan) answer. */
export function sidesOf(code: string, { m, items, declared, imports }: Pick<Scan, "m" | "items" | "declared" | "imports">, loader: Loader, imported: Imported) {
  const known = new Map<string, Worth | undefined>();
  const taken = new Set(imports.flatMap((d) => [...d.named.map(([, l]) => l), ...(d.ns === undefined ? [] : [d.ns])]));
  const own = (n: string) => declared.has(n) || taken.has(n);

  /** `text` as Bun writes it, with what it names written out, for each side; `masked`: it, masked */
  const written = (text: string, masked: string, as: (e: string) => string) => {
    const define: Record<string, string> = {};
    const worth: Worth[] = [];
    const names: string[] = [];
    for (const [, name, member] of masked.matchAll(USES)) {
      if (!own(name!)) continue;
      for (const key of member === undefined ? [undefined] : [member, undefined]) {
        const w = of(name!, key);
        if (w === undefined) continue;
        define[(names[worth.length] = key === undefined ? name! : `${name}.${key}`)] = `$fk_v${worth.push(w) - 1}_`;
        break;
      }
    }
    for (const n of ["window", "document"]) {
      if (!own(n)) define[n] = `$fk_${n}`;
      if (!own("globalThis")) define[`globalThis.${n}`] = `$fk_${n}`;
    }
    const js = writes(loader, define).transformSync(as(`${text}\n`));
    return (side?: "page" | "server") => {
      if (side === undefined) return js;
      const there = side === "page";
      return js
        .replace(/(?<![\w$\u0080-\uffff.])Boolean\(/g, (all) => (own("Boolean") ? all : "!!("))
        .replace(/\$fk_window\??\.document(?![\w$\u0080-\uffff])/g, "$fk_document")
        .replace(/\$fk_document\??\.(createElement|documentElement)(?![\w$\u0080-\uffff.[(?])/g, (all, key) => (!there ? all : key === "createElement" ? "(() => {})" : "({})"))
        .replace(/typeof Bun(?![\w$\u0080-\uffff.[(?])/g, (all) => (own("Bun") ? all : there ? '"undefined"' : '"object"'))
        .replace(/(["'])(?:window|document)\1 in globalThis(?![\w$\u0080-\uffff.[(?])/g, (all) => (own("globalThis") ? all : String(there)))
        .replace(/\$fk_(?:window|document)(?![\w$\u0080-\uffff.[(])/g, there ? "({})" : "(void 0)")
        .replace(/\$fk_v(\d+)_(\(\))?/g, (_, i, call) => {
          const w = worth[i]!;
          // (one that cannot be told there is its name again: a page may run it)
          return w[side] === undefined || w.call !== (call !== undefined) ? `${names[i]}${call ?? ""}` : `(${w[side]})`;
        });
    };
  };
  const worthOf = (text: string, masked: string): { page?: string; server?: string } => {
    const of = written(text, masked, (e) => `$fk_is((${e}));`);
    const value = (side: "page" | "server") => LITERAL.exec(folded(of(side)))?.[1];
    return { page: value("page"), server: value("server") };
  };

  /** What a name of the module's is worth, or a key of it. */
  const of = (name: string, member?: string): Worth | undefined => {
    const key = `${name}.${member ?? ""}`;
    if (known.has(key)) return known.get(key);
    // (one that names itself is not told)
    known.set(key, undefined);
    let w: Worth | undefined;
    const d = imports.find((d) => d.ns === name || d.named.some(([, l]) => l === name));
    if (d !== undefined) w = d.ns !== name ? imported(d.spec, d.named.find(([, l]) => l === name)![0], member) : member === undefined ? undefined : imported(d.spec, member);
    else {
      const it = declared.get(name)?.length === 1 ? items[declared.get(name)![0]!]! : undefined;
      if (it === undefined || it.mutable || it.names.length !== 1 || (it.eq ?? 0) < 0) return undefined;
      let from = it.eq === undefined ? it.start : it.eq + 1;
      const value = it.eq === undefined && /^\s*export\s+default\s+(?!(?:async|function|class)(?![\w$\u0080-\uffff]))/.exec(m.slice(from, it.end));
      if (value) from += value[0].length;
      let end = from + m.slice(from, it.end).replace(/[\s;]+$/, "").length;
      const fn = RETURNS.exec(m.slice(from, end));
      if (fn !== null) {
        if (member !== undefined) return undefined;
        from += fn[0].length;
        if (fn[1] !== undefined) end = from + (/^([^;{}]*);?\s*\}$/.exec(m.slice(from, end))?.[1]?.length ?? -1);
      } else if (it.eq === undefined && !value) return undefined;
      else if (member !== undefined) {
        // (`export default config`)
        const as = m.slice(from, end).trim();
        if (as !== name && declared.has(as)) {
          w = of(as, member);
          if (w !== undefined && !w.changes) w = { ...w, changes: changes(name, member) };
          known.set(key, w);
          return w;
        }
        const at = keyOf(m, from, end, member);
        // (`config.server = true`: it is not what it was)
        if (at === undefined || [...m.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff.])${name.replace(/\$/g, "\\$")}\\s*\\.\\s*${member.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`, "g"))].some((x) => WRITTEN_TO.test(m.slice(x.index + x[0].length)) || WRITES.test(m.slice(0, x.index)))) return undefined;
        [from, end] = at;
      }
      // (most say nothing of the side, and are not parsed)
      if (end <= from || !asks(m.slice(from, end))) return undefined;
      try {
        const { page, server } = worthOf(code.slice(from, end), m.slice(from, end));
        // (the same on both: a setting. What a question answers must not change with it: `if (isServer && verbose)`)
        w = page === server ? undefined : { call: fn !== null, page, server, changes: (member !== undefined && changes(name, member)) || changing(m.slice(from, end)) };
      } catch {
        // (not told)
      }
    }
    known.set(key, w);
    return w;
  };

  let its: Changed | undefined;
  const changes = (name: string, member: string): boolean => {
    if (imported.changes !== undefined) return imported.changes(name, member);
    its ??= changedIn(code, { m, items });
    return its.keys.has(member) || its.given.has(name);
  };
  /** Whether a code of the module's (masked) names a key that may be changed. */
  const changing = (masked: string): boolean =>
    [...masked.matchAll(USES)].some(([, name, member]) => own(name!) && ((member === undefined ? undefined : of(name!, member)) ?? of(name!))?.changes === true);

  /** Whether a code of the module's (masked) names something that is not the same on the two sides. */
  const asks = (masked: string): boolean =>
    /(?<![\w$\u0080-\uffff.])(?:window|document|globalThis|Bun)(?![\w$\u0080-\uffff])/.test(masked) || [...masked.matchAll(USES)].some(([, name, member]) => own(name!) && ((member !== undefined && of(name!, member) !== undefined) || of(name!) !== undefined));

  const answer = (from: number, to: number): boolean | undefined => {
    if (!asks(m.slice(from, to))) return undefined;
    try {
      const [yes, no] = ["", "!"].map((not) => written(code.slice(from, to), m.slice(from, to), (e) => `if (${not}(${e})) $fk_arm();`));
      const says = (side: "page" | "server") => (!folded(yes!(side)).includes("$fk_arm") ? false : !folded(no!(side)).includes("$fk_arm") ? true : undefined);
      const page = says("page");
      return page === undefined || page === says("server") ? undefined : page;
    } catch {
      return undefined;
    }
  };
  /** (a statement's is asked more than once) */
  const answers = new Map<string, boolean | undefined>();

  const inPage = (from: number, to: number): boolean | undefined => {
    const at = `${from} ${to}`;
    if (!answers.has(at)) answers.set(at, answer(from, to));
    return answers.get(at);
  };

  /** Where an item's statement (`text`, see statementOf) starts in the code. */
  const leadOf = (it: Item, text: string) => it.start - (text.length - (it.decl === undefined ? 0 : 1) - (it.end - it.start));
  /** The question, by what it answers in a page. With no `(` at its start: below a line that has no `;`, it would call what that ends with. */
  const asked = (says: boolean) => `!(typeof window ${says ? "===" : "!=="} "undefined")`;
  /** Whether a `(` there may go on with the line above it. */
  const goesOn = (at: number): boolean => {
    const above = m.slice(0, at).trimEnd();
    // (a regexp is blank in the masked code, as a comment is)
    const between = code.slice(above.length, at);
    return between.includes("\n") && (!/(?:[;{,([=+\-*%&|^~?:!<]|=>)$/.test(above) || between.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, "").trim() !== "");
  };
  /** Whether a page that asks a test does something besides, which is not to go with it: `say() && isServer`, and not `isServer && say()`, nor `existsSync(…) && isServer`. */
  const does = (from: number, to: number): boolean =>
    acts(from, to) && ![...m.slice(from, to).matchAll(USES)].some(([, n]) => (own(n!) ? imports.some((d) => ofServer(d.spec) && (d.ns === n || d.named.some(([, l]) => l === n))) : SERVER.includes(n!)));
  const acts = (from: number, to: number): boolean => {
    const x = armsOf(m, from, to);
    if (x !== null) {
      const says = inPage(...x.test);
      return acts(...x.test) || x.arms.some((arm, i) => (says === undefined || x.when[i] === says) && acts(...arm));
    }
    const masked = m.slice(from, to);
    const not = /^\s*!(?!=)/.exec(masked);
    if (not !== null) return acts(from + not[0].length, to);
    return ACTS.test(masked.replace(new RegExp(`(?<![\\w$\\u0080-\\uffff.])(${NAME})(\\s*\\(\\s*\\))?`, "g"), (all, name: string, call?: string) => (/^(?:typeof|in|void|instanceof)$/.test(name) || (name === "Boolean" && !own(name)) ? "!" : call !== undefined && own(name) && of(name)?.call === true ? "x" : all)));
  };

  /** Where an item's code uses a name that stands for a question, as itself: not a local of that name, a key or a type. */
  const uses = (it: Item): Edit[] => {
    const [text, masked] = [statementOf(code, it), statementOf(m, it)];
    const found: { at: number; to: number; end: number; key: string; name: string; worth: Worth }[] = [];
    for (const x of masked.matchAll(USES)) {
      const [, name, member] = x;
      if (!own(name!) || it.names.includes(name!)) continue;
      const by = member === undefined ? undefined : of(name!, member);
      const worth = by ?? of(name!);
      if (worth === undefined || worth.changes || !PLAIN.test(worth.page ?? "") || !PLAIN.test(worth.server ?? "")) continue;
      const to = by === undefined ? x.index + name!.length : x.index + x[0].length;
      const call = /^\s*\(\s*\)/.exec(masked.slice(to));
      if (worth.call === (call !== null)) found.push({ at: x.index, to, end: to + (call?.[0].length ?? 0), key: by === undefined ? name! : `${name}.${member}`, name: name!, worth });
    }
    if (found.length === 0) return [];
    const define = Object.fromEntries(found.map((u) => [u.key, "$fk_free"]));
    /** how many of them the parser finds (a local's are its own) */
    const count = (text: string) => writes(loader, define).transformSync(`${text}\n`).split("$fk_free").length - 1;
    /** `{ isServer }`: an object's, which has no place for a value (a template's `${isServer}` and JSX's `{isServer}` do) */
    const isShort = ({ at, end }: (typeof found)[number]) => {
      if (!/[{,]\s*$/.test(masked.slice(0, at)) || !/^\s*[,}]/.test(masked.slice(end))) return false;
      try {
        return count(`${text.slice(0, at)}(0)${text.slice(end)}`) < 0;
      } catch {
        return true;
      }
    };
    try {
      const all = count(text);
      const without = [...found].sort((a, b) => b.at - a.at).reduce((t, u) => `${t.slice(0, u.at)}$fk_one${t.slice(u.to)}`, text);
      const free = all === found.length && count(without) === 0 ? found : found.filter((u) => count(`${text.slice(0, u.at)}$fk_one${text.slice(u.to)}`) === all - 1);
      const lead = leadOf(it, text);
      return free.flatMap((u) => {
        const { at, end, name, worth: { page, server } } = u;
        const [no, yes] = [/^(?:!1|false)$/, /^(?:!0|true)$/];
        const says = no.test(page!) && yes.test(server!) ? false : yes.test(page!) && no.test(server!) ? true : undefined;
        const by = says === undefined ? `(typeof window === "undefined" ? ${server} : ${page})` : TAKES.test(masked.slice(end)) ? `(${asked(says)})` : asked(says);
        if (isShort(u)) return { from: lead + at, to: lead + end, by: `${name}: ${by}` };
        return by.startsWith("(") && goesOn(lead + at) ? [] : { from: lead + at, to: lead + end, by };
      });
    } catch {
      // (its own error comes with the build)
      return [];
    }
  };

  /** Those of an item's edits whose `window` is the page's: not a parameter's, or a local's. */
  const itsWindow = (it: Item, edits: Edit[]): Edit[] => {
    const text = statementOf(code, it);
    if (edits.length === 0 || !/(?<![\w$\u0080-\uffff.])window(?![\w$\u0080-\uffff])/.test(statementOf(m, it).replace(/(?<![\w$\u0080-\uffff.])typeof\s+window(?![\w$\u0080-\uffff])/g, ""))) return edits;
    const lead = leadOf(it, text);
    const count = (some: Edit[], as: string) =>
      writes(loader, { window: "$fk_free" }).transformSync(`${edited(text, some.map(({ from, to, by }) => ({ from: from - lead, to: to - lead, by: by.replace("typeof window", `typeof ${as}`) })))}\n`).split("$fk_free").length;
    const all = (some: Edit[]) => count(some, "window") - count(some, "$fk_one") === some.length;
    try {
      return all(edits) ? edits : edits.filter((e) => all([e]));
    } catch {
      // (its own error comes with the build)
      return [];
    }
  };

  return {
    of,
    /**
     * The module's code with the question asked where a name stands for it, or where a statement asks it another way
     * (`!globalThis.window`): `if (typeof window === "undefined") db.on(…)`. Its lines are kept. The same code when
     * there is none, or `window` is another there (a parameter of that name…).
     */
    asWindow(): string {
      if (own("window") || /(?<![\w$\u0080-\uffff.])var\s+window(?![\w$\u0080-\uffff])/.test(m)) return code;
      const edits = items.flatMap((it) => {
        const parts = neverRun(m, doing(it), inPage, true);
        // (`const w = globalThis.window || db.x`: `w` is the window, and `db.x` is asked for)
        const spare = parts.filter((part) => part.spare).map(({ range: [from, end] }) => {
          const to = from + m.slice(from, end).trimEnd().length;
          return { from, to, by: ` (typeof window === "undefined" ? (${code.slice(from, to).trim()}) : undefined)` };
        });
        const tests = parts
          .filter(({ by, range }) => by !== undefined && !ASKS.test(m.slice(...range)) && !does(...range) && !changing(m.slice(...range)))
          // (an `if`'s has its parentheses in it)
          .map(({ range: [from, to], by }) => ({ from, to, by: by!.startsWith("(") ? `(typeof window ${by!.includes("true") ? "!==" : "==="} "undefined")` : asked(by!.includes("true")) }));
        const its = [...tests, ...spare];
        return itsWindow(it, [...its, ...uses(it).filter((u) => !its.some((t) => t.from <= u.from && u.to <= t.to))]);
      });
      return edited(code, edits);
    },
    asks,
    does,
    /** What a page runs of a statement (`text`, and it masked), its constants' answers written in it wherever it asks, and `all` of it (undefined: it cannot be read). */
    run(text: string, masked: string): { page: string; all: string } | undefined {
      try {
        const js = written(text, masked, (e) => e);
        return { page: folded(js("page")), all: reached(js()) };
      } catch {
        return undefined;
      }
    },
    /** What a question of the module's (`code` from `from` to `to`) answers in a page: undefined when it is not certain, or does not depend on the side. */
    inPage,
  };
}

/** A module's code (see asWindow), and it read by scan; as it came when it is not read. */
export function askingWindow(code: string, loader: Loader, worth: Imported, read: Scan | string = scan(code, undefined, loader === "tsx")): { code: string; read: Scan | string } {
  if (typeof read === "string") return { code, read };
  const asked = sidesOf(code, read, loader, worth).asWindow();
  return asked === code ? { code, read } : { code: asked, read: scan(asked, undefined, loader === "tsx") };
}

/** What the exports of the app's modules that `path` imports are worth, read from their files (a build's: each once). */
export function importedBy(path: string, files: Files = newFiles([path])): Imported {
  const imported: Imported = (spec, name, member) => {
    const o = originOf(path, spec, name, member, files);
    const file = o === undefined ? null : fileOf(o.path, files);
    if (o === undefined || file === null || typeof file.read === "string") return undefined;
    return (file.sides ??= sidesOf(file.code, file.read, "js", importedBy(o.path, files))).of(o.local, o.member);
  };
  imported.changes = (name, member) => mayChange(path, name, member, files);
  return imported;
}
