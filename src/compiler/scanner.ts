// The scanner: copies JavaScript/TypeScript through, finds the JSX in it and
// hands each JSX tree to the code generator. It is not a full parser: it
// tracks just enough (strings, comments, regexes, template literals, brackets)
// to find where JSX starts and ends, and reports tokens to the props rewriter.

import { Codegen } from "./codegen";
import { type Attr, type Child, type JSXNode, ParseError } from "./jsx";
import { decodeEntities } from "./html";
import { Bail, componentHead, matching, pastSpace, pastType, PropsRewriter, uncomment } from "./props";
import { CAMEL } from "../events";

/** A DOM event's camel-case name by its name (`keydown` → `KeyDown`): `on:keydown` is a build error naming `onKeyDown`. */
const CAMEL_OF = new Map<string, string>(CAMEL.map((n) => [n.toLowerCase(), n]));

/** Words after which a `<` or `/` starts an expression (JSX / regex) instead of an operator. */
const EXPR_KEYWORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do",
  "else", "yield", "await", "default", "extends",
]);
/** Words whose `( … )` is followed by a statement: an expression may start after the `)`. */
const CONDITION_WORDS = new Set(["if", "while", "for", "with"]);
/** Words that may start a component header (see PropsRewriter.header). */
const HEADER_WORDS = new Set(["function", "const", "let", "var", "export"]);

/**
 * What a JSX child `{…}` has outside any bracket: its `?`, `:`, `&&` and
 * `||`/`??` (offsets in the scanned code), where JSX starts, and whether it
 * has anything that makes splitting it unsafe (`,`, `=`, `=>`). See
 * branches.
 */
interface Split {
  ops: { at: number; op: "?" | ":" | "&&" | "or" }[];
  jsx: number[];
  unsafe: boolean;
  /** a JSX child's `….map(fn)` at its top level (see listOf), when it has one */
  map?: MapCall;
}

/**
 * Where a JSX child's top-level `.map(` is (`dot`, then its argument from
 * `open` to `close`), its argument's commas, and whether anything else is at
 * the top level: an operator before it (`punct`), code after it (`other`).
 */
interface MapCall {
  dot: number;
  open: number;
  close: number;
  commas: number;
  punct: boolean;
  other: boolean;
}

/**
 * Code inside a JSX expression that may be a ternary or `&&` to keep (see
 * branches): the child itself, an arrow function's body (`(u) => a ? <X /> :
 * <Y />`, in `items.map(…)` or a row callback) or the parentheses that make
 * a body (`(u) => (…)`). It starts at `start` of the scanned code; `level` is
 * how many brackets are open around it; `waits` counts `await`/`yield`
 * before it (one inside stays as written: it cannot move into a function).
 */
interface Frame {
  split: Split;
  kind: "child" | "arrow" | "paren";
  level: number;
  start: number;
  waits: number;
  /** the props' warnings before it: those said inside it dropped once it is live (see close) */
  said: { warnings: number; once: number };
  /** a component's concise body: its props' name, in scope until the frame ends (see propsNames) */
  props?: string | null;
}

/** What starts a statement on a new line, after an expression (see startsStatement). */
const STATEMENT = /(?!in(?:stanceof)?(?![\w$\u0080-\uffff]))[\w$\u0080-\uffff]|["'~@#]|!(?!=)|\+\+|--/y;

/** A destructured component's props, as the code written names them (see PropsRewriter.param). */
const PARAM = /^_\$p\d*$/;

const newSplit = (): Split => ({ ops: [], jsx: [], unsafe: false });

/**
 * The names of the stores a module makes (`const state = store(…)`, with
 * fk's `store`). Read from the text: a name in a comment, or another
 * function's, only makes a fixed list a `For`, which shows the same.
 */
function storesOf(src: string): string[] {
  const names: string[] = [];
  for (const [, list] of src.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*["']fk["']/g)) {
    const as = /(?:^|,)\s*store(?:\s+as\s+([\w$\u0080-\uffff]+))?\s*(?:,|$)/.exec(list!);
    if (as === null) continue;
    const made = new RegExp(`\\b(?:const|let|var)\\s+([A-Za-z_$\\u0080-\\uffff][\\w$\\u0080-\\uffff]*)\\s*(?::[^=;\\n]*)?=\\s*${(as[1] ?? "store").replace(/\$/g, "\\$")}\\s*[<(]`, "g");
    for (const m of src.matchAll(made)) names.push(m[1]!);
  }
  return names;
}

/** Whether a parameter list has a comma outside brackets (`t, i`: two parameters). */
function topLevelComma(params: string): boolean {
  let depth = 0;
  for (const c of params) {
    if (c === "(" || c === "[" || c === "{" || c === "<") depth++;
    else if (c === ")" || c === "]" || c === "}" || c === ">") depth--;
    else if (c === "," && depth === 0) return true;
  }
  return false;
}

/** Props of other frameworks fk spells as HTML does: a build error says which name to use. */
const RENAMED: Record<string, string> = {
  className: "class",
  classList: "class (it takes an object: class={{ active: on.value }})",
  htmlFor: "for",
};

/**
 * A component's setting (GUIDELINES.md, "Components") with a value fk does not read, or on an element where
 * it does nothing: what to write instead, for a build error. Only what one element shows; a setting above
 * the list it is for (a wrapper around it) warns in development.
 */
function setting(attrs: Attr[]): string | null {
  const get = (n: string) => attrs.find((a): a is Exclude<Attr, { kind: "spread" }> => a.kind !== "spread" && a.name === n);
  // a spread may bring the component's own attribute: where a setting is, unknown; its value, still checked
  const spread = attrs.some((a) => a.kind === "spread");
  const signal = (n: string) => spread || get(n)?.kind === "expr";
  const text = (n: string) => {
    const a = get(n);
    return a?.kind === "string" ? a.value : a?.kind === "bool" ? "" : null;
  };
  const manual = (n: string, what: string) => {
    const v = text(n);
    return v !== null && v !== "manual" ? `${n} takes "manual" (${what}), and got ${JSON.stringify(v)}` : null;
  };
  if (get("data-popover")) {
    if (get("data-popover")!.kind === "expr") return `data-popover is read once, as the popover is made (the server writes popover="manual"): write it as a string, data-popover="manual"`;
    if (get("popover")?.kind === "string") return `write popover="manual" alone: data-popover is for a popover holding a signal (popover={open} data-popover="manual")`;
    if (!signal("popover") && !signal("menu")) return `data-popover goes on the popover or the menu (popover={…} or menu={…}) it keeps open`;
    const bad = manual("data-popover", `HTML's popover="manual": a click outside and Esc leave it open`);
    if (bad) return bad;
  }
  if (get("data-delay")) {
    if (!signal("tooltip"))
      return signal("shows") ? "data-delay goes on the tip (tooltip={…}), not on what it describes (shows={…})" : "data-delay goes on a tip (tooltip={…}): its wait on hover";
    const v = text("data-delay");
    // under 2³¹ ms: a timer past it, Infinity's too, fires at once
    if (v !== null && !(v.trim() !== "" && +v >= 0 && +v < 2 ** 31)) return `data-delay is the tip's wait on hover in ms (a number, 0 or more, under 2³¹: about 24 days; data-delay="200"), and got ${JSON.stringify(v)}`;
  }
  if (get("data-activation")) {
    const on = spread ? null : signal("tab") ? "a tab" : signal("tabpanel") ? "a panel" : null;
    if (on) return `data-activation goes on the list that holds the tabs (the element around the tab={…} buttons), not on ${on}`;
    const bad = manual("data-activation", "the arrows move the focus, Enter or Space selects");
    if (bad) return bad;
  }
  if (get("aria-orientation")) {
    const on = spread ? null : signal("option") ? "an option" : signal("tab") ? "a tab" : null;
    if (on) return `aria-orientation goes on the list (listbox={…}, or the element around the tab={…} buttons), not on ${on}`;
  }
  return null;
}

const isIdentStart = (c: string) => /[A-Za-z_$\u0080-\uffff]/.test(c);
const isIdentPart = (c: string) => /[\w$\u0080-\uffff]/.test(c);

export class Scanner {
  private i = 0;
  private codegen: Codegen;
  /** `await`/`yield` tokens seen so far (see expression) */
  private waits = 0;
  readonly props: PropsRewriter;
  /** the props' names of the components being scanned, innermost last (`p` in `(p: P) =>`; `_$p` once destructured) */
  private propsNames: string[] = [];
  /** the module's own stores, by name (`const state = store(…)`): see listOf */
  private stores: string[] = [];

  constructor(
    private src: string,
    private module: string,
    skip: Set<number>,
    ssr = false,
    links = true,
    base = "",
    data?: (spec: string) => boolean,
  ) {
    this.codegen = new Codegen(src, module, ssr, links, base, data);
    this.codegen.propsNames = this.propsNames;
    this.codegen.stores = this.stores = storesOf(src);
    this.props = new PropsRewriter(src, skip, (from, to) => {
      // (scanned where it is written, the source ending with it)
      const { i } = this;
      this.src = src.slice(0, to);
      this.i = from;
      this.props.enterExpression();
      try {
        return this.js(false, null, true);
      } finally {
        this.props.exitExpression();
        this.src = src;
        this.i = i;
      }
    }, this.codegen);
  }

  /** The compiled module, or the source itself when it has nothing to compile. */
  run(): string {
    return this.codegen.finish(this.js(false), this.module) ?? this.src;
  }

  // ------------------------------------------------------------------ JS

  /** Copies JS/TS until the end (or an unmatched `}`), compiling the JSX it finds. */
  private js(stopAtBrace: boolean, split: Split | null = null, inJSX = false): string {
    const s = this.src;
    const props = this.props;
    let out = "";
    let depth = 0;
    let squares = 0;
    let exprStart = true; // can an expression start here? (decides `<` and `/`)
    // since the last token: where its spaces and comments start, whether they hold a line break (see
    // startsStatement)
    let gap = -1;
    let newLine = false;
    // per open `(`: whether it is a condition (`if (x) /re/`), after which an
    // expression starts
    const parens: boolean[] = [];
    // what may be a ternary or `&&` to keep, innermost last (browser builds only)
    const frames: Frame[] = split !== null ? [{ split, kind: "child", level: 0, start: 0, waits: this.waits, said: props.said() }] : [];
    // (on the server too: the same values, so hydration finds the same regions)
    const tracking = split !== null || inJSX;
    // the next `(` starts a body's parentheses: `(u) => (…)`, `{(…)}`, `return ((…))`
    let wraps = split !== null && this.nextIs("(");
    const level = () => depth + parens.length + squares;
    // the child's `….map(fn)`: the `(` after `.map` starts its argument
    const m: MapCall | null = split !== null ? (split.map = { dot: -1, open: -1, close: -1, commas: 0, punct: false, other: false }) : null;
    let mapNext = false;
    // the function bodies whose own `return`s are scanned like a JSX child (a
    // component's; an arrow's inside JSX): their level, and the props' name
    // (`who`: what runs once, for the warning about an early return: a component, a row's function; null for a
    // `() => {…}` child, which is live)
    const bodies: { level: number; props: string | null; who: string | null; warned?: boolean }[] = [];
    // a component's header was seen: its body (after `=>`, or the next `{`) is next
    let pending: { level: number; props: string | null; arrow: boolean; who: string | null } | null = null;
    // the next `{` is the body of the arrow just seen
    let bodyNext: { props: string | null; who: string | null } | null = null;
    // ends the innermost frame, rewriting its code if it is a ternary or `&&` with JSX
    const close = () => {
      const f = frames.pop()!;
      if (f.props) this.propsNames.pop();
      const sp = f.split;
      // (parentheses whose value something reads, `(a && <X />) || <Y />`, stay as written: a `$if` is never falsy)
      const pairs = f.kind === "paren" ? frames.length - 1 - frames.findLastIndex((o) => o.kind !== "paren") : 0;
      const code = !sp.unsafe && sp.jsx.length > 0 && this.waits === f.waits && (f.kind !== "paren" || this.isWhole(pairs)) ? this.branches(out, sp, f.start, out.length) : null;
      if (code !== null) {
        // after a word (`return`), a space keeps them apart
        out = out.slice(0, f.start) + (/[\w$\u0080-\uffff]$/.test(out.slice(0, f.start)) ? " " : "") + code;
        this.codegen.uses();
        // (its test and its branches run again as they change: no prop in it is read once)
        props.unsay(f.said);
      }
      // for the frames around, its JSX now starts where it does
      if (sp.jsx.length > 0)
        for (const o of frames) {
          o.split.jsx = o.split.jsx.filter((j) => j < f.start);
          o.split.jsx.push(f.start);
        }
    };
    // ends the frames deeper than `l` (a bracket closed), or at `l` too (a `,` or `;` ends an arrow's body)
    const closeTo = (l: number, same: boolean) => {
      for (;;) {
        const f = frames[frames.length - 1];
        const a = arrows[arrows.length - 1];
        // (an arrow's own frame, and those inside it, before the arrow itself)
        if (f !== undefined && f.kind !== "child" && frames.length > (a?.frames ?? 0) && (f.level > l || (same && f.level === l && f.kind === "arrow"))) close();
        else if (a !== undefined && (a.level > l || (same && a.level === l))) this.waits = arrows.pop()!.waits;
        else break;
      }
    };
    // an `await` in a function is that function's: what is around it waits for nothing (a handler's, #350).
    // `waits` as it was before each arrow's expression body, and each `{` of a block (in an expression, only a
    // function has one; null: an object's), given back as it ends
    const arrows: { level: number; frames: number; waits: number }[] = [];
    const braces: (number | null)[] = [];
    while (this.i < s.length) {
      const c = s[this.i]!;
      const next = s[this.i + 1];
      // anything at the top level after `.map(…)`: it is not the whole child
      if (m !== null && m.close >= 0 && level() === 0 && c !== " " && c !== "\t" && c !== "\n" && c !== "\r" && !(c === "}" && stopAtBrace)) m.other = true;
      const space = c === " " || c === "\t" || c === "\n" || c === "\r";
      if (space || (c === "/" && (next === "/" || next === "*"))) {
        if (gap === -1) gap = out.length;
      } else if (gap !== -1) {
        // without semicolons, a statement on a new line ends the arrow's expression before it, as a `;` would
        if (newLine && !exprStart && this.startsStatement()) {
          const between = out.slice(gap);
          out = out.slice(0, gap);
          closeTo(level(), true);
          out += between;
          props.endExpression();
        }
        gap = -1;
        newLine = false;
      }
      if (space) {
        if (c === "\n") newLine = true;
        out += c;
        this.i++;
      } else if (c === "/" && next === "/") {
        const end = s.indexOf("\n", this.i);
        const stop = end < 0 ? s.length : end;
        out += s.slice(this.i, stop);
        this.i = stop;
      } else if (c === "/" && next === "*") {
        const end = s.indexOf("*/", this.i + 2);
        const stop = end < 0 ? s.length : end + 2;
        if (!newLine) newLine = s.slice(this.i, stop).includes("\n");
        out += s.slice(this.i, stop);
        this.i = stop;
      } else if (c === '"' || c === "'" || c === "`" || (c === "/" && exprStart)) {
        wraps = false;
        out += c === "`" ? this.templateLiteral() : c === "/" ? this.regex() : this.string(c);
        exprStart = false;
        props.token("lit");
      } else if (c === "{" || c === "(" || c === "[") {
        if (c === "{") {
          depth++;
          // a block: after a value (`foo()`, a type's name), a `)` or a `>` (`=>`, `Promise<void>`)
          braces.push(!exprStart || /[)>]/.test(s[this.tokenBefore(this.i)] ?? "") ? this.waits : null);
        } else if (c === "(") parens.push(this.afterConditionWord());
        else squares++;
        out += c;
        this.i++;
        exprStart = true;
        props.open(c, this.i);
        if (mapNext && c === "(") m!.open = out.length;
        mapNext = false;
        if (c === "{") {
          // a component's (or a JSX arrow's) block body: its own returns are scanned
          const b = bodyNext ?? (pending !== null && !pending.arrow && pending.level === level() - 1 ? pending : null);
          if (b !== null) {
            bodies.push({ level: level(), props: b.props, who: b.who });
            if (b.props) this.propsNames.push(b.props);
          }
          if (b === pending) pending = null;
          bodyNext = null;
        }
        if (wraps && c === "(") frames.push({ split: newSplit(), kind: "paren", level: level(), start: out.length, waits: this.waits, said: props.said() });
        wraps = wraps && c === "(" && this.nextIs("(");
      } else if (c === "}" || c === ")" || c === "]") {
        wraps = false;
        closeTo(level() - 1, false);
        if (c === "}") {
          if (depth === 0 && stopAtBrace) return out;
          const b = bodies[bodies.length - 1];
          if (b !== undefined && b.level === level()) {
            bodies.pop();
            if (b.props) this.propsNames.pop();
          }
          depth--;
          this.waits = braces.pop() ?? this.waits;
        } else if (c === "]") squares--;
        if (m !== null && m.open >= 0 && m.close < 0 && c === ")" && level() === 1) m.close = out.length;
        out += c;
        this.i++;
        exprStart = c === ")" && parens.pop() === true;
        props.close(this.i);
      } else if (c === "<" && exprStart && next !== undefined && (next === ">" || isIdentStart(next))) {
        wraps = false;
        const at = out.length;
        const compiled = this.tryJSX();
        if (compiled !== null) {
          for (const f of frames) f.split.jsx.push(at);
          out += compiled;
          exprStart = false;
          props.token("lit");
        } else {
          out += c;
          this.i++;
          props.token(c);
        }
      } else if (isIdentStart(c)) {
        wraps = false;
        // the token before it, past spaces and comments (`obj. title`, `obj /* c */ .title`)
        const before = this.tokenBefore(this.i);
        if (s[before] !== ".") mapNext = false;
        const start = this.i;
        while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
        const word = s.slice(start, this.i);
        // `obj.default` is a property, not the keyword (`...name`, a spread, is a read)
        if (before >= 0 && s[before] === "." && !s.startsWith("...", before - 2)) {
          mapNext = false;
          // the child's `.map(`: a later one in a chain (`a.map(f).map(g)`) is the one
          if (m !== null && word === "map" && level() === 0 && this.nextIs("(")) {
            m.dot = out.length - 1;
            m.open = m.close = -1;
            m.commas = 0;
            m.other = false;
            mapNext = true;
          }
          out += word;
          exprStart = false;
          props.token(word);
          continue;
        }
        if (HEADER_WORDS.has(word)) {
          const h = this.componentHeader(start);
          if (h !== null) pending = { level: level(), ...h };
        }
        const header = HEADER_WORDS.has(word) ? props.header(start) : null;
        if (header !== null) {
          if (pending !== null && pending.props === "_$p") pending.props = props.param;
          out += header.code;
          this.i = header.end;
          exprStart = false;
          continue;
        }
        out += props.word(word, this.i);
        exprStart = EXPR_KEYWORDS.has(word);
        if (word === "await" || word === "yield") this.waits++;
        // a return of a body being scanned: what it returns, up to its `;`
        const b = bodies[bodies.length - 1];
        if (word === "return" && b !== undefined && b.who !== null && !b.warned) this.earlyReturn(b, start, level());
        // (one alone on its line returns nothing: what is on the next is another statement)
        if (word === "return" && b !== undefined && b.level === level() && !s.slice(this.i, pastSpace(s, this.i)).includes("\n")) {
          frames.push({ split: newSplit(), kind: "arrow", level: level(), start: out.length, waits: this.waits, said: props.said() });
          wraps = this.nextIs("(");
        }
      } else if (c >= "0" && c <= "9") {
        wraps = false;
        const start = this.i;
        while (this.i < s.length && /[\w.]/.test(s[this.i]!)) this.i++;
        out += s.slice(start, this.i);
        exprStart = false;
        props.token("lit");
      } else {
        wraps = false;
        mapNext = false;
        const l = level();
        if (m !== null) {
          if (c === "," && l === 1 && m.open >= 0 && m.close < 0) m.commas++;
          // before `.map`, only a chain: `a.b`, `a?.b`, `a!.b`
          else if (l === 0 && m.open < 0 && c !== "." && c !== "?" && c !== "!") m.punct = true;
        }
        if (c === "," || c === ";") closeTo(l, true);
        const f = frames[frames.length - 1];
        if (f !== undefined && f.level === l) this.operator(f.split, out.length);
        // after an operand, a `!` (non-null assertion) and a `++`/`--` (postfix)
        // end a value: `x! / y`, `i++ / 2` divide
        const postfix: boolean = !exprStart && (c === "!" || ((c === "+" || c === "-") && (next === c || s[this.i - 1] === c)));
        out += c;
        this.i++;
        exprStart = !postfix;
        props.punctuation(c);
        // an arrow function's body: a component's, or one inside JSX
        if (c === ">" && s[this.i - 2] === "=") {
          const comp = pending !== null && pending.arrow && pending.level === l ? pending : null;
          if (comp !== null) pending = null;
          if (!this.nextIs("{")) arrows.push({ level: l, frames: frames.length, waits: this.waits });
          if (comp !== null || tracking) {
            const p = comp?.props ?? null;
            // (a row's function: an arrow with parameters in a child, `{(t) => …}`, `{list.map((t) => …)}`; one given to a prop
            // is the component's to call, maybe each time, as an event handler is)
            if (this.nextIs("{")) bodyNext = { props: p, who: comp !== null ? comp.who : split !== null && this.hasParams(this.i - 2) ? "a row's function" : null };
            else {
              frames.push({ split: newSplit(), kind: "arrow", level: l, start: out.length, waits: this.waits, said: props.said(), props: p });
              if (p) this.propsNames.push(p);
              wraps = this.nextIs("(");
            }
          }
        }
      }
    }
    if (stopAtBrace) throw new ParseError("unterminated expression");
    // the end of the module ends what is still open (`export default () => a ? <X /> : <Y />`)
    const between = gap === -1 ? "" : out.slice(gap);
    if (gap !== -1) out = out.slice(0, gap);
    closeTo(-1, false);
    return out + between;
  }

  /**
   * A JSX child `{todos.value.map((t) => <Todo todo={t} />)}` as the `For` it
   * should be: its rows are kept and moved, not made again each time the
   * list changes. Only a `.map` over something live (it reads `.value`, the
   * component's props, or a store made in this module) with one callback of one parameter; anything
   * else (a fixed array, an index parameter, more after it) stays as written.
   */
  private listOf(code: string, split: Split): string | null {
    const m = split.map;
    if (m === undefined || m.dot < 0 || m.open < 0 || m.close < 0 || m.other || m.punct || m.commas > 0 || split.unsafe) return null;
    if (split.ops.some((o) => o.at < m.dot)) return null;
    const list = code.slice(0, m.dot);
    const fn = code.slice(m.open, m.close);
    // (read without their comments, as long as they were)
    const from = uncomment(list);
    const made = uncomment(fn);
    // something live: a signal read, or the props (`props`, `_$p`, or the component's own name for them, `p`)
    const root = /^\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*[.?]/.exec(from)?.[1];
    // (a store may be the list itself: `const rows = store([…])`)
    const held = this.stores.includes(/^\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?:[.?[]|$)/.exec(from)?.[1] ?? "");
    if (!held && !/\.value\b/.test(from) && !(root !== undefined && (PARAM.test(root) || root === "props" || this.propsNames.includes(root)))) return null;
    // one parameter: `t =>`, `(t) =>`, `({ id, text }) =>`, `(t: Todo) =>`
    const head = /^\s*(?:async\s+)?(?:[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*|\((.*?)\))\s*(?::[^=]*)?=>/s.exec(made);
    if (head === null || (head[1] !== undefined && (head[1].trim() === "" || topLevelComma(head[1])))) return null;
    // a row runs once per item: a signal or a prop it reads outside its JSX (a template, a component,
    // a branch, whose expressions stay live), as `x + suffix.value` does, would never update it: kept a .map
    let row = made.slice(head[0].length);
    for (let k = row.search(/_\$(?:tpl|c|if)\(/); k !== -1; k = row.search(/_\$(?:tpl|c|if)\(/)) {
      const end = matching(row, row.indexOf("(", k));
      if (end === null) return null;
      row = row.slice(0, k) + row.slice(end);
    }
    const named = (n: string) => n.replace(/\$/g, "\\$");
    const reads = [...[...this.propsNames, ...this.stores, "props"].map(named), "_\\$p\\d*"].join("|");
    if (/\.value\b/.test(row) || new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)(?:${reads})\\s*[.?[]`).test(row)) return null;
    // a store's item is live itself: read outside the row's JSX, or taken apart in its parameter, it would be read once
    if (held) {
      const item = /^\s*(?:async\s+)?\(?\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)/.exec(made)?.[1];
      if (item === undefined || new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${named(item)}(?![\\w$\\u0080-\\uffff])`).test(row)) return null;
    }
    this.codegen.uses();
    // `items?.map(…)`: the `?` of its `?.` left out, no list rendering nothing
    const optional = /\?\s*$/.exec(from);
    if (optional !== null) return `_$c(_For, { children: (${fn}), $$: { each: () => (${list.slice(0, optional.index)}) ?? [] } })`;
    return `_$c(_For, { children: (${fn}), $$: { each: () => (${list}) } })`;
  }

  /** Warnings of the scan (see earlyReturn), reported if it compiles. */
  readonly warnings: string[] = [];

  /**
   * A `return` at `at` under an `if` right before it, in a body that runs once
   * (a component's, a row's function): when the condition reads a signal (or
   * the component's props), the `if` is decided once and never again. Warned
   * once per body, with the fix: the branch as an expression, which is live.
   */
  private earlyReturn(b: { level: number; props: string | null; who: string | null; warned?: boolean }, at: number, l: number) {
    const s = this.src;
    let j = at - 1;
    while (j >= 0 && /\s/.test(s[j]!)) j--;
    // `if (…) return` at the body's level, or `if (…) { return` one level down
    if (s[j] === "{") {
      if (l !== b.level + 1) return;
      j--;
      while (j >= 0 && /\s/.test(s[j]!)) j--;
    } else if (l !== b.level) return;
    if (s[j] !== ")") return;
    let depth = 0;
    let open = j;
    for (; open >= 0; open--) {
      if (s[open] === ")") depth++;
      else if (s[open] === "(" && --depth === 0) break;
    }
    let k = open - 1;
    while (k >= 0 && /\s/.test(s[k]!)) k--;
    if (s.slice(k - 1, k + 1) !== "if" || /[\w$\u0080-\uffff]/.test(s[k - 2] ?? "")) return;
    const test = s.slice(open + 1, j);
    const props = b.props !== null && !PARAM.test(b.props) && b.who !== "a row's function" ? new RegExp(`(?<![\\w$\\u0080-\\uffff]|(?<!\\.\\.)\\.)${b.props.replace(/\$/g, "\\$")}\\s*(?:\\.|\\?\\.|\\[)`) : null;
    if (!/\.value\b/.test(test) && !props?.test(test)) return;
    b.warned = true;
    const line = s.slice(0, at).split("\n").length;
    this.warnings.push(
      `fk: ${b.who} returns early on \`if (${test.trim()})\` (line ${line}): it runs once, so this \`if\` is decided once and the branch never changes. ` +
        `Write the branch as one expression, which stays live: \`return ${test.trim()} ? <A /> : <B />\` (or \`{() => …}\` around it)`,
    );
  }

  /** Whether the arrow whose `=>` ends before `end` takes parameters (`(x) =>`, `x =>`): a row's function, not a `() => …` child. */
  private hasParams(end: number): boolean {
    let j = end - 1;
    while (j >= 0 && /\s/.test(this.src[j]!)) j--;
    if (this.src[j] !== ")") return /[\w$\u0080-\uffff]/.test(this.src[j] ?? "");
    let k = j - 1;
    while (k >= 0 && /\s/.test(this.src[k]!)) k--;
    return this.src[k] !== "(";
  }

  /** A component's header at `start` (see componentHead): whether it is an arrow, and its props' name. */
  private componentHeader(start: number): { arrow: boolean; props: string | null; who: string } | null {
    const h = componentHead(this.src, start);
    if (h === null) return null;
    const { open, arrow } = h;
    // the parameter list, to its `)`: a single name (`p`, `p: P`), or a pattern (destructured: `_$p`)
    const close = (matching(this.src, open) ?? this.src.length + 1) - 1;
    // an arrow's `=>` after its parameters (a return type before it): `const MAX = (1 + 2)` is no component
    if (arrow && !/^\s*(?::[^=]*)?=>/.test(this.src.slice(close + 1, close + 200))) return null;
    const params = uncomment(this.src.slice(open + 1, close)).trim();
    const props = /^[{[]/.test(params) ? "_$p" : (/^([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?:[:=]|$)/.exec(params)?.[1] ?? null);
    return { arrow, props, who: h.name ?? "The default export" };
  }

  /** The index of the last character before `at` that is no space nor in a comment, or -1. */
  private tokenBefore(at: number): number {
    const s = this.src;
    let j = at - 1;
    for (;;) {
      while (j >= 0 && /\s/.test(s[j]!)) j--;
      if (j > 0 && s[j] === "/" && s[j - 1] === "*") {
        const open = s.lastIndexOf("/*", j - 2);
        if (open === -1) return j;
        j = open - 1;
      } else return j;
    }
  }

  /**
   * Whether the token at `at`, the first of its line after an expression, starts a statement
   * (JavaScript's automatic semicolon): a word but `in` and `instanceof`, a number, a string, a prefix
   * operator. An operator, a bracket, a template goes on with the expression.
   */
  private startsStatement(at = this.i): boolean {
    STATEMENT.lastIndex = at;
    return STATEMENT.test(this.src);
  }

  /** Whether the next character past whitespace and comments is `c`. */
  private nextIs(c: string): boolean {
    return this.src[pastSpace(this.src, this.i)] === c;
  }

  /**
   * Whether the parentheses that close at `i`, in `pairs` others, are all of a body, past comments and
   * TypeScript's `!`, `as T` and `satisfies T`: anything else after any of them (`||`, `===`, `.x`, a call)
   * reads their value.
   */
  private isWhole(pairs: number): boolean {
    const s = this.src;
    for (let end = this.i + 1; ; ) {
      const k = pastSpace(s, end);
      if (s[k] === ")" && pairs-- > 0) {
        end = k + 1;
        continue;
      }
      if (k >= s.length || ";,:)]}".includes(s[k]!)) return true;
      if (s.slice(end, k).includes("\n") && this.startsStatement(k)) return true;
      const cast = /^(?:as|satisfies)(?![\w$\u0080-\uffff])/.exec(s.slice(k, k + 10));
      if (cast !== null) end = pastType(s, k + cast[0].length);
      else if (s[k] === "!" && s[k + 1] !== "=") end = k + 1;
      else return false;
    }
  }

  /** Records the operator at `i` (a JSX child's, outside brackets) in `split`, at offset `at` of the scanned code. */
  private operator(split: Split, at: number) {
    const s = this.src;
    const i = this.i;
    const c = s[i]!;
    const prev = s[i - 1];
    const next = s[i + 1];
    if (c === "?") {
      if (prev === "?") return;
      if (next === "?") split.ops.push({ at, op: "or" });
      // `a?.b`, not `a ? .5 : 1`
      else if (next !== "." || /\d/.test(s[i + 2] ?? "")) split.ops.push({ at, op: "?" });
    } else if (c === ":") split.ops.push({ at, op: ":" });
    else if ((c === "&" || c === "|") && next === c && prev !== c) {
      if (s[i + 2] === "=") split.unsafe = true;
      else split.ops.push({ at, op: c === "&" ? "&&" : "or" });
    } else if (c === ",") split.unsafe = true;
    else if (c === "=" && (next === ">" || (next !== "=" && prev !== "=" && prev !== "!" && prev !== "<" && prev !== ">"))) split.unsafe = true;
  }

  /**
   * A JSX child `{a ? <X /> : <Y />}` or `{a && <X />}` (a branch with JSX) as
   * `$if(test, yes, no)`, which makes its branch again only when the test
   * turns truthy or falsy, not each time what it reads changes.
   * Null for anything else: it stays as written.
   */
  private branches(code: string, split: Split, lo: number, hi: number): string | null {
    const ops = split.ops.filter((o) => o.at >= lo && o.at < hi);
    // a `:` not of this code's `?` (`c ? (u) => a : b` scans `a : b` as the body)
    if (ops.filter((o) => o.op === "?").length !== ops.filter((o) => o.op === ":").length) return null;
    const jsx = (a: number, b: number) => split.jsx.some((j) => j >= a && j < b);
    const branch = (a: number, b: number) => `() => (${this.branches(code, split, a, b) ?? code.slice(a, b)})`;
    const q = ops.findIndex((o) => o.op === "?");
    if (q >= 0) {
      // the `:` of this `?`: the first that closes as many as were opened
      let open = 0;
      let colon = -1;
      for (let k = q; k < ops.length && colon < 0; k++) {
        if (ops[k]!.op === "?") open++;
        else if (ops[k]!.op === ":" && --open === 0) colon = k;
      }
      if (colon < 0) return null;
      const t = ops[q]!.at;
      const e = ops[colon]!.at;
      if (!jsx(t + 1, e) && !jsx(e + 1, hi)) return null;
      return `_$if(() => (${code.slice(lo, t)}), ${branch(t + 1, e)}, ${branch(e + 1, hi)})`;
    }
    // `a && b && <X />` is `(a && b) && <X />`; with `||` or `??` it is not this
    if (ops.some((o) => o.op !== "&&")) return null;
    const last = ops[ops.length - 1];
    if (last === undefined || !jsx(last.at + 2, hi)) return null;
    return `_$if(() => (${code.slice(lo, last.at)}), ${branch(last.at + 2, hi)})`;
  }

  private string(quote: string): string {
    const s = this.src;
    const start = this.i++;
    while (this.i < s.length && s[this.i] !== quote) {
      if (s[this.i] === "\\") this.i++;
      else if (s[this.i] === "\n") break;
      this.i++;
    }
    this.i++;
    return s.slice(start, this.i);
  }

  private templateLiteral(): string {
    const s = this.src;
    let out = "`";
    this.i++;
    while (this.i < s.length && s[this.i] !== "`") {
      if (s[this.i] === "\\") {
        out += s.slice(this.i, this.i + 2);
        this.i += 2;
      } else if (s[this.i] === "$" && s[this.i + 1] === "{") {
        this.i += 2;
        out += "${" + this.expression() + "}";
        this.i++;
      } else out += s[this.i++];
    }
    this.i++;
    return out + "`";
  }

  /** Whether the word just before position i (spaces skipped) is if/while/for/with, not a property. */
  private afterConditionWord(): boolean {
    const s = this.src;
    let e = this.i;
    while (e > 0 && /\s/.test(s[e - 1]!)) e--;
    let b = e;
    while (b > 0 && isIdentPart(s[b - 1]!)) b--;
    return CONDITION_WORDS.has(s.slice(b, e)) && s[b - 1] !== ".";
  }

  private regex(): string {
    const s = this.src;
    const start = this.i++;
    let inClass = false;
    while (this.i < s.length) {
      const c = s[this.i]!;
      if (c === "\\") this.i++;
      else if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) break;
      else if (c === "\n") break;
      this.i++;
    }
    this.i++;
    while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
    return s.slice(start, this.i);
  }

  /** Scans an embedded expression (`${…}`, a JSX `{…}`) up to its closing `}`. */
  private expression(split: Split | null = null, inJSX = false): string {
    this.props.enterExpression();
    const waits = this.waits;
    try {
      const code = this.js(true, split, inJSX);
      if (this.waits !== waits) this.codegen.suspending.add(code);
      return code;
    } finally {
      this.props.exitExpression();
    }
  }

  // ------------------------------------------------------------------ JSX

  /** Parses the JSX at `i` and returns its compiled code, or null to leave it untouched. */
  private tryJSX(): string | null {
    const start = this.i;
    const mark = this.codegen.mark();
    const state = this.props.save();
    const { fault, waits } = this;
    const warnings = this.warnings.length;
    const names = this.propsNames.length;
    this.reading++;
    try {
      const node = this.element();
      if (this.fault === null)
        try {
          return this.codegen.emit(node);
        } catch (e) {
          if (e instanceof ParseError || e instanceof Bail) throw e;
          this.fault = e;
        }
      // the outermost JSX is JSX: what is wrong in it is a build error
      if (this.reading === 1) throw this.fault;
      return "null";
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.i = start;
      this.codegen.reset(mark);
      this.props.restore(state);
      this.fault = fault;
      this.waits = waits;
      this.warnings.length = warnings;
      this.propsNames.length = names;
      return null;
    } finally {
      this.reading--;
    }
  }

  /** How many JSX reads (see tryJSX) are going on, one inside another. */
  private reading = 0;
  /**
   * The first build error in the JSX being read, thrown once the outermost
   * is read to its end: until then it may be a generic's `<T>`, and what
   * follows it comments and strings read as its children.
   */
  private fault: unknown = null;

  private expect(text: string) {
    if (!this.src.startsWith(text, this.i)) throw new ParseError(`expected ${text}`);
    this.i += text.length;
  }

  private whitespace(): string {
    const start = this.i;
    while (this.i < this.src.length && /\s/.test(this.src[this.i]!)) this.i++;
    return this.src.slice(start, this.i);
  }

  /** The space between a tag's attributes: whitespace, and line or block comments, kept as written. */
  private tagSpace(): string {
    const start = this.i;
    for (;;) {
      this.whitespace();
      if (this.src.startsWith("//", this.i)) {
        const end = this.src.indexOf("\n", this.i);
        this.i = end === -1 ? this.src.length : end;
      } else if (this.src.startsWith("/*", this.i)) {
        const end = this.src.indexOf("*/", this.i + 2);
        if (end === -1) throw new ParseError("unterminated comment");
        this.i = end + 2;
      } else break;
    }
    return this.src.slice(start, this.i);
  }

  private name(attr: boolean): string {
    const start = this.i;
    // (letters past ASCII too: `<Ñandú />`, `data-ü`, as JSX names them)
    const re = attr ? /[\w$:\u0080-\uffff-]/ : /[\w$.:\u0080-\uffff-]/;
    while (this.i < this.src.length && re.test(this.src[this.i]!)) this.i++;
    if (this.i === start) throw new ParseError("expected a name");
    return this.src.slice(start, this.i);
  }

  /** Skips a balanced `<…>` (a tag's type arguments). */
  private typeArguments() {
    let depth = 0;
    for (; this.i < this.src.length; this.i++) {
      const c = this.src[this.i];
      if (c === "<") depth++;
      else if (c === ">" && this.src[this.i - 1] !== "=") depth--;
      if (depth === 0) {
        this.i++;
        return;
      }
    }
    throw new ParseError("unterminated type arguments");
  }

  private element(): JSXNode {
    const start = this.i;
    this.expect("<");
    if (this.src[this.i] === ">") {
      this.i++;
      const children = this.children("");
      return { kind: "fragment", children, start, end: this.i };
    }
    const written = this.name(false);
    // a component's type arguments (`<List<Item> items={xs}>`): types only, left out
    if (this.src[this.i] === "<" && !/^[a-z]/.test(written)) this.typeArguments();
    // a component that is a destructured prop (`({ icon: Icon }) => <Icon />`): the prop
    const name = /^[a-z]/.test(written) && !written.includes(".") ? written : this.props.tag(written);
    const attrs: Attr[] = [];
    for (;;) {
      const ws = this.tagSpace();
      if (this.src.startsWith("/>", this.i) || this.src[this.i] === ">") {
        const fix = /^[a-z]/.test(name) && !name.includes(".") ? setting(attrs) : null;
        if (fix !== null) this.fault ??= new Error(`fk: <${name}> (line ${this.src.slice(0, start).split("\n").length}): ${fix}`);
      }
      if (this.src.startsWith("/>", this.i)) {
        this.i += 2;
        return { kind: "element", name, attrs, children: [], selfClosing: true, tail: ws, start, end: this.i };
      }
      if (this.src[this.i] === ">") {
        this.i++;
        const children = this.children(written);
        return { kind: "element", name, attrs, children, selfClosing: false, tail: ws, start, end: this.i };
      }
      if (ws === "" && attrs.length > 0) throw new ParseError("attributes need whitespace");
      if (this.src[this.i] === "{") {
        this.i++;
        this.whitespace();
        this.expect("...");
        const code = this.expression(null, true);
        this.expect("}");
        attrs.push({ kind: "spread", code, ws });
        continue;
      }
      const at = this.i;
      const attr = this.name(true);
      // on an element (not a component's prop): HTML's name only
      if (/^[a-z]/.test(name) && !name.includes(".")) {
        // `on:` is for an app's own events; a DOM event is `onX` (fk delegates or attaches it itself)
        const event = attr.startsWith("on:") ? CAMEL_OF.get(attr.slice(3)) : undefined;
        const use = Object.hasOwn(RENAMED, attr) ? RENAMED[attr] : event !== undefined ? `on${event}` : null;
        if (use !== null) {
          const line = this.src.slice(0, at).split("\n").length;
          this.fault ??= new Error(`fk: <${name} ${attr}>: use ${use} instead of ${attr} (line ${line})`);
        }
      }
      const before = this.i;
      this.whitespace();
      if (this.src[this.i] !== "=") {
        this.i = before;
        attrs.push({ kind: "bool", name: attr, ws });
        continue;
      }
      this.i++;
      this.whitespace();
      const q = this.src[this.i];
      if (q === '"' || q === "'") {
        const end = this.src.indexOf(q, this.i + 1);
        if (end < 0) throw new ParseError("unterminated attribute");
        const raw = this.src.slice(this.i, end + 1);
        this.i = end + 1;
        // the value as JSX reads it: character references decoded
        attrs.push({ kind: "string", name: attr, raw, value: decodeEntities(raw.slice(1, -1)), ws });
      } else if (q === "{") {
        this.i++;
        const at = this.i;
        // a handler (onClick, on:name, ref) runs code, never renders what it returns: its
        // ternaries and `&&` stay as written (a `$if` thunk would never call them)
        const handler = attr === "ref" || /^on(?:[A-Z:]|$)/.test(attr);
        const code = this.expression(null, !handler);
        this.expect("}");
        if (code.trim() === "") throw new ParseError("empty attribute expression");
        attrs.push({ kind: "expr", name: attr, code, ws, at });
        this.codegen.at(code, at);
      } else if (q === "<") {
        // an element with no braces around it (`icon=<b>new</b>`): the same as in them
        const at = this.i;
        const code = this.tryJSX();
        if (code === null) throw new ParseError("unsupported attribute value");
        attrs.push({ kind: "expr", name: attr, code, ws, at });
        this.codegen.at(code, at);
      } else throw new ParseError("unsupported attribute value");
    }
  }

  private children(name: string): Child[] {
    const s = this.src;
    const children: Child[] = [];
    for (;;) {
      if (this.i >= s.length) throw new ParseError("unclosed element");
      const c = s[this.i];
      if (c === "<") {
        if (s[this.i + 1] === "/") {
          this.i += 2;
          this.whitespace();
          const closing = s[this.i] === ">" ? "" : this.name(false);
          this.whitespace();
          this.expect(">");
          if (closing !== name) throw new ParseError("mismatched closing tag");
          return children;
        }
        children.push(this.element());
      } else if (c === "{") {
        const start = this.i++;
        const split: Split = newSplit();
        let code = this.expression(split, true);
        this.expect("}");
        // a live list: the For it should be (on the server too, so hydration matches)
        const list = !this.codegen.suspending.has(code) ? this.listOf(code, split) : null;
        if (list !== null) code = list;
        else if (!split.unsafe && split.jsx.length > 0 && !this.codegen.suspending.has(code)) {
          const c = this.branches(code, split, 0, code.length);
          if (c !== null) {
            code = c;
            this.codegen.uses();
          }
        }
        const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim();
        if (bare === "") children.push({ kind: "empty", raw: s.slice(start, this.i) });
        // `{...items}`: an array shows its items, so it is the same as `{items}`
        else if (bare.startsWith("...")) children.push({ kind: "expr", code: code.replace(/^(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*\.\.\./, "") });
        else {
          children.push({ kind: "expr", code, at: start + 1 });
          this.codegen.at(code, start + 1);
        }
      } else {
        const start = this.i;
        while (this.i < s.length && s[this.i] !== "<" && s[this.i] !== "{") this.i++;
        children.push({ kind: "text", raw: s.slice(start, this.i) });
      }
    }
  }
}
