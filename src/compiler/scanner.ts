// The scanner: copies JavaScript/TypeScript through, finds the JSX in it and
// hands each JSX tree to the code generator. It is not a full parser: it
// tracks just enough (strings, comments, regexes, template literals, brackets)
// to find where JSX starts and ends, and reports tokens to the props rewriter.

import { Codegen } from "./codegen";
import { type Attr, type Child, type JSXNode, ParseError } from "./jsx";
import { decodeEntities } from "./html";
import { PropsRewriter } from "./props";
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
 * has anything that makes splitting it unsafe (`,`, `=`, `=>`, a `//`
 * comment). See branches.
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
}

const newSplit = (): Split => ({ ops: [], jsx: [], unsafe: false });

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

const isIdentStart = (c: string) => /[A-Za-z_$\u0080-\uffff]/.test(c);
const isIdentPart = (c: string) => /[\w$\u0080-\uffff]/.test(c);

export class Scanner {
  private i = 0;
  private codegen: Codegen;
  /** `await`/`yield` tokens seen so far (see expression) */
  private waits = 0;
  readonly props: PropsRewriter;

  constructor(
    private src: string,
    private module: string,
    skip: Set<number>,
    private ssr = false,
  ) {
    this.codegen = new Codegen(src, module, ssr);
    this.props = new PropsRewriter(src, skip);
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
    // per open `(`: whether it is a condition (`if (x) /re/`), after which an
    // expression starts
    const parens: boolean[] = [];
    // what may be a ternary or `&&` to keep, innermost last (browser builds only)
    const frames: Frame[] = split !== null ? [{ split, kind: "child", level: 0, start: 0, waits: this.waits }] : [];
    const tracking = (split !== null || inJSX) && !this.ssr;
    // the next `(` starts a body's parentheses: `(u) => (…)`, `{(…)}`
    let wraps = split !== null && this.nextIs("(");
    const level = () => depth + parens.length + squares;
    // the child's `….map(fn)`: the `(` after `.map` starts its argument
    const m: MapCall | null = split !== null ? (split.map = { dot: -1, open: -1, close: -1, commas: 0, punct: false, other: false }) : null;
    let mapNext = false;
    // ends the innermost frame, rewriting its code if it is a ternary or `&&` with JSX
    const close = () => {
      const f = frames.pop()!;
      const sp = f.split;
      const code = !this.ssr && !sp.unsafe && sp.jsx.length > 0 && this.waits === f.waits ? this.branches(out, sp, f.start, out.length) : null;
      if (code !== null) {
        out = out.slice(0, f.start) + code;
        this.codegen.uses();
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
      for (let f = frames[frames.length - 1]; f !== undefined && f.kind !== "child" && (f.level > l || (same && f.level === l && f.kind === "arrow")); f = frames[frames.length - 1]) close();
    };
    while (this.i < s.length) {
      const c = s[this.i]!;
      const next = s[this.i + 1];
      // anything at the top level after `.map(…)`: it is not the whole child
      if (m !== null && m.close >= 0 && level() === 0 && c !== " " && c !== "\t" && c !== "\n" && c !== "\r" && !(c === "}" && stopAtBrace)) m.other = true;
      if (c === " " || c === "\t" || c === "\n" || c === "\r") {
        out += c;
        this.i++;
      } else if (c === "/" && next === "/") {
        for (const f of frames) f.split.unsafe = true;
        const end = s.indexOf("\n", this.i);
        const stop = end < 0 ? s.length : end;
        out += s.slice(this.i, stop);
        this.i = stop;
      } else if (c === "/" && next === "*") {
        const end = s.indexOf("*/", this.i + 2);
        const stop = end < 0 ? s.length : end + 2;
        out += s.slice(this.i, stop);
        this.i = stop;
      } else if (c === '"' || c === "'" || c === "`" || (c === "/" && exprStart)) {
        wraps = false;
        out += c === "`" ? this.templateLiteral() : c === "/" ? this.regex() : this.string(c);
        exprStart = false;
        props.token("lit");
      } else if (c === "{" || c === "(" || c === "[") {
        if (c === "{") depth++;
        else if (c === "(") parens.push(this.afterConditionWord());
        else squares++;
        out += c;
        this.i++;
        exprStart = true;
        props.open(c, this.i);
        if (mapNext && c === "(") m!.open = out.length;
        mapNext = false;
        if (wraps && c === "(") frames.push({ split: newSplit(), kind: "paren", level: level(), start: out.length, waits: this.waits });
        wraps = false;
      } else if (c === "}" || c === ")" || c === "]") {
        wraps = false;
        closeTo(level() - 1, false);
        if (c === "}") {
          if (depth === 0 && stopAtBrace) return out;
          depth--;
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
        if (s[this.i - 1] !== ".") mapNext = false;
        const start = this.i;
        while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
        const word = s.slice(start, this.i);
        // `obj.default` is a property, not the keyword
        if (start > 0 && s[start - 1] === ".") {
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
        const header = HEADER_WORDS.has(word) ? props.header(start) : null;
        if (header !== null) {
          out += header.code;
          this.i = header.end;
          exprStart = false;
          continue;
        }
        out += props.word(word, this.i);
        exprStart = EXPR_KEYWORDS.has(word);
        if (word === "await" || word === "yield") this.waits++;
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
        out += c;
        this.i++;
        exprStart = true;
        props.punctuation(c);
        // an arrow function's body, unless a block: `(u) => …`
        if (c === ">" && s[this.i - 2] === "=" && tracking && !this.nextIs("{")) {
          frames.push({ split: newSplit(), kind: "arrow", level: l, start: out.length, waits: this.waits });
          wraps = this.nextIs("(");
        }
      }
    }
    if (stopAtBrace) throw new ParseError("unterminated expression");
    return out;
  }

  /**
   * A JSX child `{todos.value.map((t) => <Todo todo={t} />)}` as the `For` it
   * should be: its rows are kept and moved, not made again each time the
   * list changes. Only a `.map` over something live (it reads `.value`, or
   * the component's props) with one callback of one parameter; anything
   * else (a fixed array, an index parameter, more after it) stays as written.
   */
  private listOf(code: string, split: Split): string | null {
    const m = split.map;
    if (m === undefined || m.dot < 0 || m.open < 0 || m.close < 0 || m.other || m.punct || m.commas > 0 || split.unsafe) return null;
    if (split.ops.some((o) => o.at < m.dot)) return null;
    const list = code.slice(0, m.dot);
    if (!/\.value\b/.test(list) && !/^\s*(?:_\$p|props)\s*[.?]/.test(list)) return null;
    const fn = code.slice(m.open, m.close);
    // one parameter: `t =>`, `(t) =>`, `({ id, text }) =>`, `(t: Todo) =>`
    const head = /^\s*(?:async\s+)?(?:[A-Za-z_$][\w$]*|\((.*?)\))\s*(?::[^=]*)?=>/s.exec(fn);
    if (head === null || (head[1] !== undefined && (head[1].trim() === "" || topLevelComma(head[1])))) return null;
    this.codegen.uses();
    return `_$c(_For, { children: (${fn}), $$: { each: () => (${list}) } })`;
  }

  /** Whether the next character past whitespace is `c`. */
  private nextIs(c: string): boolean {
    let j = this.i;
    while (j < this.src.length && /\s/.test(this.src[j]!)) j++;
    return this.src[j] === c;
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
   * turns truthy or falsy (like Show), not each time what it reads changes.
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
    try {
      return this.codegen.emit(this.element());
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.i = start;
      this.codegen.reset(mark);
      this.props.restore(state);
      return null;
    }
  }

  private expect(text: string) {
    if (!this.src.startsWith(text, this.i)) throw new ParseError(`expected ${text}`);
    this.i += text.length;
  }

  private whitespace(): string {
    const start = this.i;
    while (this.i < this.src.length && /\s/.test(this.src[this.i]!)) this.i++;
    return this.src.slice(start, this.i);
  }

  private name(attr: boolean): string {
    const start = this.i;
    const re = attr ? /[\w$:-]/ : /[\w$.:-]/;
    while (this.i < this.src.length && re.test(this.src[this.i]!)) this.i++;
    if (this.i === start) throw new ParseError("expected a name");
    return this.src.slice(start, this.i);
  }

  private element(): JSXNode {
    const start = this.i;
    this.expect("<");
    if (this.src[this.i] === ">") {
      this.i++;
      const children = this.children("");
      return { kind: "fragment", children, start, end: this.i };
    }
    const name = this.name(false);
    const attrs: Attr[] = [];
    for (;;) {
      const ws = this.whitespace();
      if (this.src.startsWith("/>", this.i)) {
        this.i += 2;
        return { kind: "element", name, attrs, children: [], selfClosing: true, tail: ws, start, end: this.i };
      }
      if (this.src[this.i] === ">") {
        this.i++;
        const children = this.children(name);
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
          throw new Error(`fk: <${name} ${attr}>: use ${use} instead of ${attr} (line ${line})`);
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
        const code = this.expression(null, true);
        this.expect("}");
        if (code.trim() === "") throw new ParseError("empty attribute expression");
        attrs.push({ kind: "expr", name: attr, code, ws });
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
        // (on the server a page renders once: nothing to keep)
        else if (!this.ssr && !split.unsafe && split.jsx.length > 0 && !this.codegen.suspending.has(code)) {
          const c = this.branches(code, split, 0, code.length);
          if (c !== null) {
            code = c;
            this.codegen.uses();
          }
        }
        const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim();
        if (bare === "") children.push({ kind: "empty", raw: s.slice(start, this.i) });
        // `{...items}`: an array shows its items, so it is the same as `{items}`
        else if (bare.startsWith("...")) children.push({ kind: "expr", code: bare.slice(3) });
        else children.push({ kind: "expr", code });
      } else {
        const start = this.i;
        while (this.i < s.length && s[this.i] !== "<" && s[this.i] !== "{") this.i++;
        children.push({ kind: "text", raw: s.slice(start, this.i) });
      }
    }
  }
}
