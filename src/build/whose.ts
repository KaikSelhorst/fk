// Whose a statement is that names what the server's code uses (#569).
//
// `const db = connect(key)` is the server's when only `load` names it, and `db.on("error", …)` goes with it. A
// text, a number or a function is no side's: `const EVERY = 30`, which `load` names, says nothing of
// `if (typeof window !== "undefined") setInterval(refresh, EVERY)`. That statement was taken out with it, and
// nothing said so. What a statement names, by itself and through the functions it calls, tells whose it is:
//
//   - what only the server has (a call's result, a `let`, a list that is written to, `process`, `load`), where it
//     runs on both sides: the server's, and it goes; in code for the browser only, the build stops;
//   - all of the server's code's inside `if (typeof window !== "undefined")`, or beside what only a browser has: the
//     page's, and it stays with all it names;
//   - else it runs on both sides, and stays, but for what fk cannot tell: an import that nothing of the page's names
//     (`track(API)` is as `createTable(API)`), `fetch`, which each visitor would call, or a list, an object or a
//     secret, which would be sent. The build stops.
//
// An arm for the server (`if (isServer) db.on(…); else start(API)`) is not the page's, and goes, in a function too:
// `isServer` is read as the `typeof window` it stands for (see side.ts, #585), which Bun answers before it reads the
// imports. One asked in a way that is read at the top of a file only (`if (!globalThis.window)`, in a function) stays
// there: the build stops for what it names, and for a function with a part for the page too (#582).
import { isBuiltin } from "node:module";
import { askWindow, BROWSER, holdsSecret, named, reached } from "./kept";
import type { sidesOf } from "./side";
import { mask } from "./server-fns";
import { assigned, codeOf, doing, neverRun, type Part, type Scan, statementOf } from "./split";

/** A code without the `=` of its functions' default values: `function setup(n = 1)` writes to nothing. */
function withoutDefaults(m: string): string {
  let r = m;
  for (const x of m.matchAll(/\)\s*(?:=>|\{)/g)) {
    let [at, depth] = [x.index, 0];
    do depth += m[at] === ")" ? 1 : m[at] === "(" ? -1 : 0;
    while (depth > 0 && --at >= 0);
    if (at < 0 || /(?<![\w$\u0080-\uffff.])(?:if|for|while|switch)\s*$/.test(m.slice(0, at))) continue;
    r = r.slice(0, at) + m.slice(at, x.index).replace(/(?<![=!<>])=(?![=>])/g, ",") + r.slice(x.index);
  }
  return r;
}

/** What the build writes the value of. */
export const WRITTEN = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)process\.env\.(?:NODE_ENV|PUBLIC_[\w$]*)(?![\w$\u0080-\uffff])/g;
/** What only a server has. */
export const SERVER = ["process", "Bun", "Buffer", "global", "setImmediate", "clearImmediate", "HTMLRewriter", "BuildMessage", "ResolveMessage", "__dirname", "__filename"];
/** Whether a module is one only a server has. */
export const ofServer = (spec: string) => /^bun(?::|$)/.test(spec) || isBuiltin(spec);
/** What gives a module, or sends what it is given: either side may call it, whatever else the page's code calls it for. */
const CALLS = ["require", "$fkimp", "fetch", "WebSocket", "EventSource", "Worker"];
const NAME = /^[\w$\u0080-\uffff]+$/;
/** Calls that give a value, and do nothing else. */
const GIVES = /(?<![\w$\u0080-\uffff.])(?:Number|String|Boolean|BigInt|parseInt|parseFloat|Math\s*\.\s*\w+)\s*(?=\()/g;
/** A call that may do something: not a member's (`TABLES.join()`), nor one that makes a value. */
export const DOES = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(?!(?:Number|String|Boolean|BigInt|parseInt|parseFloat|Array|Object|Set|Map|Date|RegExp|URL|function|async|if|for|while|switch|catch|return|typeof|await|void|as)(?![\w$\u0080-\uffff]))[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*\s*(?:\?\.\s*)?\(/;
/** What a text, a number or a yes or no is not made with: an object, a list, a function, a call, a member, a write. */
const MORE = /[[{]|=>|(?<![\w$\u0080-\uffff.])(?:new|function|class|await|yield|import|delete|this)(?![\w$\u0080-\uffff])|[\w$\u0080-\uffff)\]"'`]\s*(?:\?\.\s*)?\(|[\w$\u0080-\uffff)\]]\s*`|\.\s*[A-Za-z_$\u0080-\uffff#]|\+\+|--|(?<![=!<>])=(?!=)/;
const MEMBERS = "(?:\\s*(?:\\?\\.|\\.)\\s*[\\w$\\u0080-\\uffff]+|\\s*(?:\\?\\.\\s*)?\\[[^\\]]*\\])";
const WRITES = "push|unshift|splice|pop|shift|sort|reverse|fill|copyWithin|set|add|delete|clear|append";

/** A function or a class up to its end, by its own level: `function () { … }()` is what it gives. */
const ENDS = /^(?:function\s*\*?\s*[\w$\u0080-\uffff]*\s*(?:<[^()]*>\s*)?\(\)(?:\s*:[^(=`]*)?|class(?![\w$\u0080-\uffff])[^(){}]*)\s*\{\}\s*(?:(?:as|satisfies)\s[^(]*)?;?\s*$/;
/** What a page does as it runs: a call, a write. */
export const ACTS = /(?<![\w$\u0080-\uffff.])(?:new|delete|import|await|yield)(?![\w$\u0080-\uffff])|[\w$\u0080-\uffff)\]]\s*(?:\?\.\s*)?\(|[\w$\u0080-\uffff)\]]\s*`|\+\+|--|(?<![=!<>])=(?![=>])/;
/** What reads as one, and is not: an error, a new name's `=`, a method's or a function's own name, `if (`, a function called at once. */
const NO_ACT = /(?<![\w$\u0080-\uffff.])(?:throw(?![\w$\u0080-\uffff])[^;]*;?|(?:const|let|var)\s+[\w$\u0080-\uffff]+\s*=(?!=)|(?:(?:async\s+)?function\s*\*?\s*[\w$\u0080-\uffff]*|if|for|while|switch|catch|return|typeof|void|async)\s*(?=\()|[\w$\u0080-\uffff]+\s*(?=\([^()]*\)\s*\{))|(?<=\})\s*\)\s*(?=\()/g;
/** A call of a name, or of a member of it (or of what `new Name()` gives). */
const CALL = /(?<![\w$\u0080-\uffff]|(?<!\.\.)\.)(?:new\s+)?([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)(?:(?<=\bnew\s+[\w$\u0080-\uffff]+)\s*\([^()]*\)(?=\s*\.))?(?:\s*\.\s*[\w$\u0080-\uffff]+)?\s*(?=\()/g;
/** A masked code without what is inside its brackets. */
const flat = (t: string) => {
  let [r, depth] = ["", 0];
  for (const c of t) {
    if (")]}".includes(c)) depth--;
    if (depth === 0) r += c;
    if ("([{".includes(c)) depth++;
  }
  return r;
};

export interface Whose {
  /**
   * `page`: it stays, with what it names. `server`: it goes. `lost`: for the browser only, and it names what only the
   * server has. `either`: fk cannot tell.
   */
  is: "page" | "server" | "lost" | "either";
  /** what it names of the server's code, that tells it (`only`: a server has it, whoever names it: `process`, a `node:` import) */
  name: string;
  only?: boolean;
  /** the import nothing of the page's names (`either`), or what either side may call (`shared`) */
  by?: string;
  shared?: boolean;
  /** `by` (or `name` itself) is where a page never runs it, inside the page's own code: `if (!isServer) go()`, and `go` asks `isServer` */
  hidden?: boolean;
}

/** What one side uses, as far as it is known. */
export interface Known {
  /** an item only the server's code uses */
  server: (k: number) => boolean;
  /** not one that only an export nobody uses names */
  sure?: (k: number) => boolean;
  /** one the page's code uses */
  live: (k: number) => boolean;
  /** a route's `load` */
  load: (k: number) => boolean;
  /** the items a page has (asked once for each import) */
  used: () => Iterable<number>;
}

/** What an item names in a page (`page`), and what it names on both sides, whichever runs it (`both`). */
interface Names {
  page: string[];
  both: string[];
  /** what is of `page` only where a constant (`isServer`) says that a page never runs it: Bun reads the imports there all the same */
  hidden?: string[];
}

/** Tells whose the statements of a module (`code`, read by scan) are; `sides`: what its questions of the side answer (see side.ts). */
export function whoseOf(code: string, { m, items, declared, imports }: Pick<Scan, "m" | "items" | "declared" | "imports">, loader: "tsx" | "ts" | "js", sides: ReturnType<typeof sidesOf>) {
  const answer = sides.inPage;
  const from = new Map(imports.flatMap((d) => [...d.named.map(([, l]) => l), ...(d.ns === undefined ? [] : [d.ns])].map((l) => [l, d.spec] as const)));
  const spaces = new Set(imports.flatMap((d) => d.ns ?? []));
  const own = (n: string) => declared.has(n) || from.has(n);
  const globals = [...SERVER, ...BROWSER, ...CALLS].filter((n) => !own(n));
  // (each a name, told by the parser as any other)
  code = code.replace(WRITTEN, (x) => "$fk_env".padEnd(x.length)).replace(/(?<![\w$\u0080-\uffff.])import(?=\s*\()/g, (x, at: number) => (m[at] === "i" ? "$fkimp" : x));
  // (`globalThis.fetch(…)`, `(globalThis as any).process`; with a `?.` after it, it asks whether it is there)
  if (!own("globalThis"))
    code = code.replace(/(?<![\w$\u0080-\uffff.]|\bdelete\s+)(?:(?:globalThis|self)|\(\s*(?:globalThis|self)\s+as\s+\w+\s*\))\s*\.\s*([A-Za-z_]+)(?![\w$\u0080-\uffff]|\s*\?\.)/g, (x, name, at: number) =>
      (m[at] === x[0] && globals.includes(name) ? name.padStart(x.length) : x));
  /** (`typeof process === "undefined" ? … : …` is for both) */
  const asks = (text: string, n: string) => SERVER.includes(n) && new RegExp(`(?<![\\w$\\u0080-\\uffff.])typeof\\s*\\(?\\s*${n}(?![\\w$\\u0080-\\uffff]|\\s*[.(?[])`).test(text);
  const known = new Map<number, Names>();
  const namesOf = (k: number): Names => {
    let r = known.get(k);
    if (r !== undefined) return r;
    const it = items[k]!;
    const text = statementOf(code, it);
    const names = [...[...it.refs].filter((n) => !it.names.includes(n) && n !== "default" && NAME.test(n) && own(n)), ...globals.filter((n) => text.includes(n) && !asks(text, n))];
    if (names.length === 0) known.set(k, (r = { page: [], both: [] }));
    else {
      const part = doing(it);
      const arms = part.range[0] === part.range[1] ? [[], []] : [neverRun(m, part, answer), neverRun(m, part, (a, b) => (answer(a, b) === undefined ? undefined : !answer(a, b)))];
      const read = (cut: Part[], side: "page" | "server") => {
        const left = cut.length === 0 ? text : codeOf(code, part, cut);
        const asked = askWindow(left, loader, own)?.[side];
        return asked === undefined ? named(left, names, loader) : named(reached(asked), names, "js");
      };
      const page = read(arms[0]!, "page");
      const server = read(arms[1]!, "server");
      // (an arm for each side may name the same)
      const each = arms.flat().sort((a, b) => a.range[0] - b.range[0] || b.range[1] - a.range[1]);
      const common = each.length === 0 ? page : read(each.filter((x, i) => !each.slice(0, i).some((y) => y.range[1] >= x.range[1])), "page");
      known.set(k, (r = { page: [...page], both: [...page].filter((n) => server.has(n) && common.has(n)) }));
    }
    return r;
  };

  /** what an item names only where a page never runs it, though its code there is not taken out (asked for a few) */
  const hiddenIn = (k: number): string[] => {
    const r = namesOf(k);
    if (r.hidden !== undefined) return r.hidden;
    const names = r.page.filter((n) => from.has(n) || CALLS.includes(n));
    const run = names.length === 0 ? undefined : sides.run(statementOf(code, items[k]!), statementOf(m, items[k]!));
    if (run === undefined) return (r.hidden = []);
    const [page, all] = [named(run.page, names, "js"), named(run.all, names, "js")];
    const modules = (js: string): string[] => js.match(/\$fkimp\([^()]*\)/g) ?? [];
    return (r.hidden = names.filter((n) => all.has(n) && (!page.has(n) || (n === "$fkimp" && modules(run.all).some((x) => !modules(run.page).includes(x))))));
  };

  /** the code of an item's value, masked */
  const valueOf = (k: number) => {
    const { start, end, eq } = items[k]!;
    return m.slice(eq === undefined || eq < 0 ? start : eq + 1, end);
  };
  const isFunction = (k: number) => {
    // (a class: its fields are made with each of it)
    if (items[k]!.eq === undefined) return items[k]!.pure || /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class(?![\w$\u0080-\uffff])(?![^{]*[(@[])(?![^]*(?:\bstatic\b|[@[]))/.test(valueOf(k));
    const t = valueOf(k).replace(/^\s*(?:async(?![\w$\u0080-\uffff]))?\s*/, "");
    if (/^[\w$\u0080-\uffff]+\s*=>/.test(t)) return true;
    if (/^(?:function|class)(?![\w$\u0080-\uffff])/.test(t)) return ENDS.test(flat(t));
    let depth = 0;
    for (let i = t.indexOf("("); i !== -1 && i < t.length; i++) {
      if ("([{".includes(t[i]!)) depth++;
      else if (")]}".includes(t[i]!) && --depth === 0) return /^(?:\(|<[^()]*>\s*\()/.test(t) && /^\s*(?:=>|:)/.test(t.slice(i + 1));
    }
    return false;
  };
  /** a text, a number, a yes or no, by its own code */
  const isValue = (k: number) => {
    const t = valueOf(k).replace(WRITTEN, (x) => "0".padEnd(x.length)).replace(GIVES, (x) => " ".repeat(x.length)).replace(/\$\{/g, "  ").replace(/\bas\s+(?:const|string|number|boolean)\b/g, "");
    return (items[k]!.eq ?? -1) >= 0 && !MORE.test(t);
  };
  const ran = new Map<number, { names: string[]; does: string }>();
  /** what a page runs of an item, its constants' answers written in it: what it names, and its code, masked (asked for a few) */
  const runOf = (k: number) => {
    let r = ran.get(k);
    if (r === undefined) {
      const { page } = namesOf(k);
      // (one that names nothing of the module's may do something all the same: `console.log("page")`)
      const js = sides.run(statementOf(code, items[k]!), statementOf(m, items[k]!))?.page;
      const names = js === undefined ? new Set(page) : named(js, page, "js");
      ran.set(k, (r = { names: page.filter((n) => names.has(n)), does: js === undefined ? "f()" : withoutDefaults(mask(js)).replace(NO_ACT, " ") }));
    }
    return r;
  };
  const asking = new Map<number, boolean>();
  /** whether an item asks which side it is on (what does not is run whole) */
  const sided = (k: number) => {
    let r = asking.get(k);
    if (r === undefined) asking.set(k, (r = sides.asks(statementOf(m, items[k]!))));
    return r;
  };
  /** whether a page's code does something in these: a call, a write (one of a function that is one of them is told by its code) */
  const acts = (its: number[]) => {
    // (a function, or an object of them: not a list, nor what a call gives)
    const has = (n: string) => declared.get(n)?.every((j) => its.includes(j) && (isFunction(j) || /^\s*\{/.test(valueOf(j)))) === true;
    return its.some((k, i) => {
      const { names, does } = runOf(k);
      // (`const go = track`: who calls it does)
      if (i > 0 && !isFunction(k) && names.some((n) => !has(n))) return true;
      return ACTS.test(does.replace(CALL, (x, n) => (has(n) ? " " : x)));
    });
  };
  const writes = new Map<number, boolean>();
  /** something writes to it: `plans.push(…)`, `config.key = …` */
  const written = (k: number) => {
    let r = writes.get(k);
    if (r === undefined) {
      const name = `(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(?:${items[k]!.names.map((n) => n.replace(/\$/g, "\\$")).join("|")})(?![\\w$\\u0080-\\uffff])`;
      const at = `${name}(?:\\s*as\\s+any\\s*\\))?`;
      writes.set(k, (r = new RegExp(`${at}${MEMBERS}+\\s*(?:=(?![=>])|\\+\\+|--|(?:[-+*/%&|^]|\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?)=)|${at}${MEMBERS}*\\s*\\??\\.\\s*(?:${WRITES})\\s*\\(|(?:\\+\\+|--|(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)delete)\\s*\\(*${name}|(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(?:Object|Reflect)\\s*\\.\\s*(?:assign|definePropert(?:y|ies)|setPrototypeOf|set)\\s*\\(\\s*\\(*${name}`).test(m)));
    }
    return r;
  };
  /** a `let` that nothing writes to is as a `const` */
  const changes = (k: number) => {
    const { mutable, eq, start, names } = items[k]!;
    return mutable && (eq === undefined || eq < 0 || names.some((n) => assigned(`${m.slice(0, start)};${m.slice(eq + 1)}`, n)));
  };
  /** only the server has it, when only its code uses it */
  const alone = (k: number) => changes(k) || !(items[k]!.pure || isValue(k) || isFunction(k)) || written(k);

  /** whether a page does something in an item, by itself and in what it calls: `function setup() { if (isServer) db.on(…); }`, then `setup()`, does nothing there, and nor does one that only throws */
  const does = (k: number, live: (k: number) => boolean) => {
    const its = [k];
    for (const i of its) for (const n of runOf(i).names) for (const j of declared.get(n) ?? []) if (!live(j) && !its.includes(j)) its.push(j);
    return acts(its);
  };

  /** the imports the page's code is known to name: what it uses only grows */
  const theirs = new Set<string>();
  const is = (k: number, { server, sure = server, live, load, used }: Known): Whose => {
    /** what it names, by itself and through what the page's code does not use */
    const reach = (of: "page" | "both", run = false) => {
      const [its, others] = [new Set<number>(), new Set<string>()];
      const next = [k];
      for (let i = next.pop(); i !== undefined; i = next.pop())
        for (const n of run ? runOf(i).names : namesOf(i)[of]) {
          const js = declared.get(n);
          if (js === undefined) others.add(n);
          else for (const j of js) if (j !== k && !its.has(j)) its.add(j), live(j) || load(j) || next.push(j);
        }
      return { mine: [...its].filter(server), others: [...others], its: [k, ...[...its].filter((j) => !live(j) && !load(j))] };
    };
    const nameOf = (j: number) => items[j]!.names[0]!;
    const onlyServer = ({ mine, others }: ReturnType<typeof reach>, of = server): string | undefined => {
      const j = mine.find((j) => of(j) && (load(j) || alone(j)));
      return j !== undefined ? nameOf(j) : others.find((n) => (from.has(n) ? ofServer(from.get(n)!) : SERVER.includes(n)));
    };
    const [page, both] = [reach("page"), reach("both")];
    if (onlyServer(both) !== undefined || onlyServer(page) !== undefined) {
      // (`function setup() { if (isServer) db.on(…); else start(); }`, then `setup()`: the page's part would go with it)
      const run = page.its.some(sided) ? reach("page", true) : page;
      if (run !== page && acts(run.its)) {
        // (`process` there is nothing to take out)
        for (const x of [page, both]) x.others = x.others.filter((n) => own(n) || !SERVER.includes(n) || run.others.includes(n));
        for (const of of [sure, server]) {
          const [there, here] = [onlyServer(both, of), onlyServer(page, of)];
          const name = there ?? here;
          if (name !== undefined && onlyServer(run, of) === undefined) return { is: there === undefined ? "lost" : "either", name, by: name, hidden: true };
        }
      }
      const [there, here] = [onlyServer(both), onlyServer(page)];
      // (`cart` is only an unused export's, and says nothing; `withTax`, that it uses too, is a function `load` calls:
      // the statement may be the page's, `start(total())`)
      const common = there === undefined || onlyServer(both, sure) !== undefined ? [] : both.mine.filter(sure);
      if (common.length > 0) return { is: "either", name: nameOf(common.find((j) => !namesOf(j).both.some((n) => declared.get(n)?.some((x) => common.includes(x)))) ?? common[0]!), by: there, shared: false };
      if (there !== undefined) return { is: "server", name: there };
      if (here !== undefined) return { is: "lost", name: here, only: !declared.has(here) };
    }
    /** an import the page's code names (not where there is no window only) */
    const taken = (n: string) => {
      if (theirs.has(n)) return true;
      for (const j of used()) if (items[j]!.refs.has(n) && namesOf(j).page.includes(n)) return theirs.add(n), true;
      return false;
    };
    const byOf = (n: string) => ({ by: n === "$fkimp" ? "import()" : n, shared: !from.has(n) });
    // (an arm inside the page's own, or in a function it calls: it is not taken out)
    const never = page.mine.length === 0 ? undefined : page.others.find((n) => (!from.has(n) || !taken(n)) && page.its.some((i) => hiddenIn(i).includes(n)));
    if (never !== undefined) return { is: "either", name: nameOf(page.mine[0]!), ...byOf(never), hidden: true };
    if (both.mine.length === 0 || both.others.some((n) => BROWSER.includes(n) && !from.has(n))) return { is: "page", name: "" };
    // (of a namespace, the page may name another of its)
    const by = both.others.find((n) => !from.has(n) || ((!taken(n) || spaces.has(n)) && from.get(n) !== "fk"));
    if (by !== undefined) return { is: "either", name: nameOf(both.mine[0]!), ...byOf(by) };
    const sent = both.mine.find((j) => !(isFunction(j) || isValue(j)) || holdsSecret(statementOf(code, items[j]!), nameOf(j)));
    return sent !== undefined ? { is: "either", name: nameOf(sent) } : { is: "page", name: "" };
  };
  return { is, does, inPage: (k: number) => namesOf(k).page };
}
