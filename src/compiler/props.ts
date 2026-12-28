// Destructured component props. A component written as
//
//   function User({ name, size = 2 }) { … }
//
// would read its props once, when it runs. To keep them live, the pattern is
// replaced by one parameter, `_$p`, and every read of `name` in the body
// becomes `_$p.name` (`size` becomes `(_$p.size === undefined ? (2) : _$p.size)`),
// so a prop that is a getter is read where it is used. A default that is not
// a constant (`opts = {}`, `id = uniqueId()`) is evaluated once, on the first
// read that needs it, and kept in a parameter of its own (`_$d0`), as
// JavaScript evaluates it once: the same object, one id.
//
// Without a syntax tree (fk uses Bun only), this works on the token stream of
// the scanner: the scanner reports brackets, words and punctuation, and the
// rewriter keeps just enough context to tell a read of a prop from a property
// name, an object key or a new declaration. Anything it cannot be sure about
// (a redeclared or reassigned name, rest or nested patterns) is not rewritten:
// the component is compiled as written and a warning says its props are read
// once.
//
// A prop read in the body itself, outside JSX and functions
// (`const upper = name.toUpperCase()`), runs once: the rewriter warns about it
// too, since the code looks live but is not.
import type { Codegen } from "./codegen";

/** Thrown when a component's props cannot be rewritten after all: compile() retries without it. */
export class Bail extends Error {
  constructor(
    /** source index of the component's header */
    readonly at: number,
    readonly component: string,
    readonly reason: string,
    readonly line: number,
  ) {
    super(reason);
  }
}

/** A component whose destructured props are being rewritten. */
interface Scope {
  /** local name → the expression that reads it from `_$p` */
  names: Map<string, string>;
  /** bracket depth of its header: the body is what comes after, at this depth or deeper */
  level: number;
  /** its body is a block (`{ … }`) and has started */
  block: boolean;
  /** an arrow function: its body may be an expression instead of a block */
  arrow: boolean;
  at: number;
  component: string;
  /** the pattern itself, a default of it being scanned: whether one read another of its names (see header) */
  own?: { read: boolean };
}

interface Bracket {
  /** `(`, `[`, `{`, or "x" for an embedded expression (`${…}`, a JSX `{…}`) */
  ch: string;
  /** a renamed prop was read inside (in a parameter list, it is a redeclaration) */
  used: boolean;
  /** the token before it (`if`, `function`…) */
  before: string;
  /** where it starts in the source: lookbehinds read the source, not the
   * code being emitted (reading that string back copies it: quadratic) */
  src: number;
  /** a function body, or a bracket right after `=>`: what is inside runs later */
  deferred: boolean;
  /** a class's or an enum's body: a name starting a member there is the member's */
  members: boolean;
}

/** What a scanner position looks like to the rewriter. */
export interface State {
  brackets: number;
  scopes: Scope[];
  prev: string;
  /** the warnings so far, and the props they named (see once) */
  warnings: number;
  once: number;
}

const DECLARATIONS = ["const", "let", "var", "function", "class", "catch"];
const STATEMENTS = ["const", "let", "var", "function", "class", "export", "import"];
/** Words an expression goes on after, on the next line too. */
const OPERATORS = ["typeof", "instanceof", "in", "of", "new", "delete", "void", "await", "yield", "return", "throw", "case", "as", "satisfies", "keyof", "extends"];
const CONTROL = ["if", "while", "for", "switch", "with"];
/** What may come right before an object's or a class's method name (`)` is what any closing bracket leaves: a member's `}`). */
const MEMBER_START = ["{", ",", ")", ";", "get", "set", "async", "static", "*"];
/** What may come right before a class's or an enum's member name (TypeScript's modifiers too). */
const MEMBER_PREFIX = [...MEMBER_START, "readonly", "public", "private", "protected", "declare", "override", "accessor", "abstract"];

export class PropsRewriter {
  /** warnings to report if the compilation succeeds */
  readonly warnings: string[] = [];
  private brackets: Bracket[] = [];
  private scopes: Scope[] = [];
  /** the previous significant token: a word, a punctuation character, or "lit" */
  private prev = "";
  /** bracket depth of a `const {…} =` / `let […] =` pattern being scanned, or -1 */
  private pattern = -1;
  /** the last `(` closed, and where it closed in the emitted code (to tell a function body) */
  private paren: Bracket | null = null;
  private parenEnd = -1;
  /** props already reported as read once (`Component.name`) */
  private once = new Set<string>();
  /** bracket depth of a `class` or `enum` whose body has not started, or -1 */
  private body = -1;

  constructor(
    private src: string,
    /** headers (source indices) not to rewrite: they bailed in an earlier attempt */
    private skip: Set<number>,
    /** the code of a prop's default, written from `from` to `to` in the source, compiled (its JSX, an outer component's props) */
    private compile: (from: number, to: number) => string,
    /** a point of the code compiled so far, and back to it */
    private made: Pick<Codegen, "mark" | "reset">,
  ) {}

  /** the props' name of the last header rewritten (`_$p`; in a component inside another, `_$p1`) */
  param = "_$p";

  // ---------------------------------------------------------------- scanner events

  /** A token that needs no handling: a literal, an operator, a property name. */
  token(t: string) {
    this.prev = t;
  }

  /** `(`, `[` or `{`; `at` is the source index right after it. */
  open(ch: string, at: number) {
    const tail = this.src.slice(Math.max(0, at - 40), at);
    const scope = this.top();
    // the body of a component starts with its first `{` at its own depth (for
    // an arrow, only right after `=>`: otherwise its body is an expression)
    if (ch === "{" && scope !== undefined && !scope.block && this.brackets.length === scope.level && (!scope.arrow || /=>\s*\{$/.test(tail)))
      scope.block = true;
    // a class's or an enum's body: the first `{` at its depth after its name, a `>` or a `)` (`extends Base<{ a: 1 }>`'s `{` is a type's)
    const members = ch === "{" && this.body === this.brackets.length && (this.prev === ">" || this.prev === ")" || /^[\w$\u0080-\uffff]+$/.test(this.prev));
    if (members) this.body = -1;
    this.brackets.push({ ch, used: false, before: this.prev, src: at, deferred: this.deferred(ch, tail, at), members });
    this.prev = ch;
  }

  /** Whether a bracket just opened (the last character of `tail`, the source before `at`) holds code that runs later. */
  private deferred(ch: string, tail: string, at: number): boolean {
    if (/=>\s*.$/.test(tail)) return true;
    // `function f() {`, a method `f() {`, with an optional return type
    const p = this.paren;
    return (
      ch === "{" &&
      p !== null &&
      !CONTROL.includes(p.before) &&
      p.before !== "catch" &&
      /^\s*(?::[^;=(){}]*)?\{$/.test(this.src.slice(this.parenEnd, at))
    );
  }

  /** `)`, `]` or `}`; `next` is the source index right after it. */
  close(next: number) {
    const b = this.brackets.pop();
    if (b !== undefined && b.ch === "(") {
      this.paren = b;
      this.parenEnd = next;
    }
    if (this.pattern >= 0 && this.brackets.length <= this.pattern) this.pattern = -1;
    const scope = this.top();
    if (scope !== undefined) {
      if (b !== undefined && b.ch === "(" && b.used) {
        // a prop name in a parameter list (`(name) =>`, `function f(name) {`,
        // `catch (name) {`) is a new binding, not a read
        const after = /^\s*(=>|\{)/.exec(this.src.slice(next, next + 40));
        if (after !== null && (after[1] === "=>" || !CONTROL.includes(b.before))) this.bail(scope, "redeclares as a parameter");
        // with a return type (`(name): string =>`, `function f(name): string {`): not a ternary's `a ? (name) : …`
        const before = this.src.slice(Math.max(0, b.src - 80), b.src - 1);
        if (/\bfunction\b\s*\*?\s*[\w$\u0080-\uffff]*\s*$/.test(before) || (/(?:[^=!<>]=|[(,]|\breturn|\basync)\s*$/.test(before) && /^\s*:[^?;]*?=>/.test(this.src.slice(next, next + 200))))
          this.bail(scope, "redeclares as a parameter");
      }
      // a pattern with a type, first in a parenthesis or after a comma (`({ name }: Q)`): a parameter's
      if (b !== undefined && b.used && (b.ch === "{" || b.ch === "[") && (b.before === "(" || b.before === ",") && this.brackets.at(-1)?.ch === "(" && /^\s*\??\s*:/.test(this.src.slice(next, next + 40)))
        this.bail(scope, "redeclares as a parameter");
      if (this.brackets.length < scope.level || (scope.block && this.brackets.length === scope.level)) this.scopes.pop();
    }
    this.prev = ")";
  }

  /** Enters an embedded expression (`${…}`, a JSX `{…}`). */
  enterExpression() {
    this.brackets.push({ ch: "x", used: false, before: this.prev, src: 0, deferred: true, members: false });
    this.prev = "(";
  }

  exitExpression() {
    this.brackets.pop();
    this.prev = "lit";
  }

  /** `;` or `,`: may end an arrow component whose body is an expression. */
  punctuation(c: string) {
    this.endExpressionBody(c);
    if (c === ";") this.body = -1;
    this.prev = c;
  }

  /**
   * A word (not a property name) ending at source index `end`: returns the
   * code to emit, `_$p.name` for a read of a renamed prop.
   */
  word(word: string, end: number): string {
    this.endExpressionBody(word);
    // (a keyword: not an object's key, `{ class: "x" }`)
    if ((word === "class" || word === "enum") && !/^\s*[:?]/.test(this.src.slice(end, end + 8))) this.body = this.brackets.length;
    const code = this.reference(word, end);
    if ((word === "const" || word === "let" || word === "var") && /^\s*[{[]/.test(this.src.slice(end, end + 20)))
      this.pattern = this.brackets.length;
    this.prev = word;
    return code;
  }

  /**
   * A JSX tag's name, `<Icon />` or `<Tag.Item />`: a destructured prop's
   * alias (`({ icon: Icon })`) read as the prop (`_$p.icon`), as any read.
   */
  tag(name: string): string {
    const dot = name.indexOf(".");
    const first = dot === -1 ? name : name.slice(0, dot);
    for (let k = this.scopes.length - 1; k >= 0; k--) {
      const { names, own } = this.scopes[k]!;
      const read = names.get(first);
      if (read !== undefined && own !== undefined) own.read = true;
      if (read !== undefined) return read + (dot === -1 ? "" : name.slice(dot));
    }
    return name;
  }

  /** The scanner's position, to roll back when a JSX parse fails. */
  save(): State {
    return { brackets: this.brackets.length, scopes: this.scopes.slice(), prev: this.prev, ...this.said() };
  }

  restore(s: State) {
    this.brackets.length = s.brackets;
    this.scopes = s.scopes;
    this.prev = s.prev;
    this.unsay(s);
  }

  /** How many warnings there are so far (see unsay). */
  said(): { warnings: number; once: number } {
    return { warnings: this.warnings.length, once: this.once.size };
  }

  /** Takes back the warnings said since `s`: the code they were about is not JSX, or is live. */
  unsay(s: { warnings: number; once: number }) {
    this.warnings.length = s.warnings;
    if (this.once.size > s.once) this.once = new Set([...this.once].slice(0, s.once));
  }

  // ---------------------------------------------------------------- headers

  /**
   * At `start` (a `function`, `const`, `let`, `var` or `export` word): a
   * component header with destructured props, `function Name({ a, b = 1 })` or
   * `const Name = ({ a }: P) =>`. Returns the rewritten header and the source
   * index after it, and starts rewriting the body; null if it is not one.
   */
  header(start: number): { code: string; end: number } | null {
    if (this.skip.has(start)) return null;
    const s = this.src;
    const h = componentHead(s, start);
    if (h === null) return null;
    const { arrow } = h;
    const open = pastSpace(s, h.open + 1);
    if (s[open] !== "{") return null;
    const close = matching(s, open);
    if (close === null) return null;
    // the rest of the parameter list: an optional type and default, then `)`
    let j = pastSpace(s, close);
    let type = "";
    // (or a default for a call with no props, `= {}`: kept, `_$p = {}`)
    if (s[j] === ":" || s[j] === "=") {
      const t = typeEnd(s, j);
      if (t === null) return null;
      type = s.slice(j, t);
      j = t;
    }
    if (s[j] !== ")") return null; // more than one parameter
    // an arrow's `=>` (a return type before it): `export default ({ x: 1 })` is an object
    if (arrow && !/^\s*(?::[^=]*)?=>/.test(s.slice(j + 1, j + 200))) return null;
    const component = h.name ?? "The default export";
    // (a component inside another: a name of its own, the outer one's props still read in it, #386)
    const depth = this.scopes.length || "";
    const param = `_$p${depth}`;
    const slot = `_$d${depth && depth + "_"}`;
    const made = this.made.mark();
    const said = this.said();
    const pattern = parsePattern(uncomment(s.slice(open + 1, close - 1)), param, slot, (from, to, names) => {
      const scopes = this.scopes.slice();
      const own = { read: false };
      this.scopes.push({ names, level: this.brackets.length, block: false, arrow: false, at: start, component, own });
      const code = this.compile(open + 1 + from, open + 1 + to);
      this.scopes = scopes;
      return own.read ? null : code;
    });
    if (pattern === null) {
      this.made.reset(made);
      this.unsay(said);
      this.warnings.push(
        `fk: ${component} destructures props with a pattern fk cannot rewrite (nested, computed, or a default that reads another prop); they are read once, not kept live (line ${lineOf(s, start)})`,
      );
      return null;
    }
    const { names, rest, keys, defaults } = pattern;
    this.param = param;
    this.scopes.push({ names, level: this.brackets.length, block: false, arrow, at: start, component });
    this.prev = ")";
    // `...rest` becomes a second parameter with a default: computed once, when
    // the component is called (with one argument, the props)
    const restParam = rest === null ? "" : `, ${rest} = _$rest(${param}, ${JSON.stringify(keys)})`;
    // the slots of non-constant defaults: undefined (one argument), set on first use
    let defaultParams = "";
    for (let k = 0; k < defaults; k++) defaultParams += `, ${slot}${k}`;
    return { code: `${s.slice(start, open)}${param}${type}${restParam}${defaultParams})`, end: j + 1 };
  }

  // ---------------------------------------------------------------- reads

  private top(): Scope | undefined {
    return this.scopes[this.scopes.length - 1];
  }

  private reference(word: string, end: number): string {
    let scope: Scope | undefined;
    for (let k = this.scopes.length - 1; k >= 0 && scope === undefined; k--) if (this.scopes[k]!.names.has(word)) scope = this.scopes[k];
    if (scope === undefined) return word;
    const after = this.src.slice(end, end + 8);
    const next = /^\s*(\S?)/.exec(after)![1]!;
    // a private name (`#name`), or a member of a class or an enum (`name = 5;`, `name() {}`): the member's own
    if (this.src[end - word.length - 1] === "#") return word;
    const inner = this.brackets[this.brackets.length - 1];
    if (inner !== undefined && inner.members && MEMBER_PREFIX.includes(this.prev)) return word;
    // a label: `break name`, `continue name`, or `name:` starting a statement (not an object's key, a ternary's)
    if (this.prev === "break" || this.prev === "continue") return word;
    if (next === ":" && (this.prev === ";" || this.prev === "}" || this.prev === "")) return word;
    // a method's or an accessor's name, in an object or a class: `name() {`, `get name() {`
    // (where a member starts: after `{`, `,`, a member's end, or get/set/async/static/*)
    if (next === "(" && MEMBER_START.includes(this.prev) && this.method(end)) return word;
    const top = this.brackets[this.brackets.length - 1];
    // right after `{` or `,` in an object literal: a key (`{ name: 1 }`) or a
    // shorthand property (`{ name }`, which must become `name: _$p.name`)
    const inObject = top !== undefined && top.ch === "{" && (this.prev === "{" || this.prev === ",");
    if (inObject && next === ":") return word;
    // a type's member (`{ name?: string; id!: number }`): a key too
    if (top !== undefined && top.ch === "{" && (this.prev === "{" || this.prev === "," || this.prev === ";") && /^\s*[?!]\s*:/.test(after)) return word;
    // one on a line of its own, no `;` or `,` before it (`a: number⏎ title: string`), or `readonly`: a key too
    if (top !== undefined && top.ch === "{" && /^\s*(?:[?!]\s*)?:/.test(after) && (this.prev === "readonly" || this.startsLine(end - word.length))) return word;
    // a parameter with a type (`(name: string)`, `(a, name?: string)`, `(...name: string[])`): no expression has a `:` there
    if (top !== undefined && top.ch === "(" && ["(", ",", "."].includes(this.prev) && /^\s*\??\s*:/.test(after)) this.bail(scope, "redeclares as a parameter");
    // a default that reads another of the pattern's names: the pattern stays as written
    if (scope.own !== undefined) return (scope.own.read = true), word;
    // a declaration or a write: the name would no longer be the prop
    if (DECLARATIONS.includes(this.prev) || this.pattern >= 0) this.bail(scope, "redeclares");
    if (/^\s*(?:=(?![=>])|\+\+|--|(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)=)/.test(after) || /(?:\+\+|--)\s*$/.test(this.src.slice(Math.max(0, end - word.length - 4), end - word.length)))
      this.bail(scope, "assigns to");
    if (/^\s*=>/.test(after)) this.bail(scope, "redeclares as a parameter");
    // inside parentheses this may be a parameter list: close() checks
    for (let k = this.brackets.length - 1; k >= 0 && k >= scope.level; k--) this.brackets[k]!.used = true;
    if (this.readOnce(scope, end - word.length)) {
      const key = `${scope.component}.${word}`;
      if (!this.once.has(key)) {
        this.once.add(key);
        this.warnings.push(
          `fk: ${scope.component} reads the prop \`${word}\` once, outside JSX and functions, so this read does not update (line ${lineOf(this.src, end)}). ` +
            `Read it where it is used, or in a function (\`() => ${word}\`, memo); to read it once on purpose, use untrack(() => ${word}).`,
        );
      }
    }
    const read = scope.names.get(word)!;
    return inObject && (next === "," || next === "}") ? `${word}: ${read}` : read;
  }

  /**
   * Whether the word at `at` is the first of its line, after what ends a type or an expression: no
   * operator still waits for it (`a ?⏎ name : b`). A `>` is a type's (`a: Array<string>`) in a member's line.
   */
  private startsLine(at: number): boolean {
    let j = at - 1;
    while (j >= 0 && /[^\S\n]/.test(this.src[j]!)) j--;
    if (this.src[j] !== "\n") return false;
    if (this.prev === ">") return /(?:^|[{;,])\s*(?:readonly\s+)?[\w$\u0080-\uffff]+\s*[?!]?\s*:[^?]*$/.test(this.src.slice(this.src.lastIndexOf("\n", j - 1) + 1, j));
    return this.prev === ")" || this.prev === "lit" || (/^[\w$\u0080-\uffff]/.test(this.prev) && !OPERATORS.includes(this.prev));
  }

  /** Whether the `(` after a word ending at `end` opens a method's parameters: `) {` (or `): T {`) after them. */
  private method(end: number): boolean {
    const open = this.src.indexOf("(", end);
    const close = matching(this.src, open);
    if (close === null) return false;
    let j = close;
    while (/\s/.test(this.src[j] ?? "")) j++;
    // a return type (`): Promise<T> {`): to its body's `{`, outside the type's brackets
    if (this.src[j] === ":")
      for (let depth = 0; j < this.src.length; j++) {
        const c = this.src[j]!;
        if (c === "(" || c === "[" || c === "<") depth++;
        else if (c === ")" || c === "]" || (c === ">" && this.src[j - 1] !== "=")) depth--;
        else if (depth === 0 && (c === "{" || c === ";" || c === "=" || c === ",")) break;
      }
    return this.src[j] === "{";
  }

  /**
   * Whether a read of a prop runs once, when the component runs: it is in the
   * body itself, not in JSX nor in a function. A heuristic that errs on the
   * side of silence (an expression-bodied arrow, a template literal…).
   */
  private readOnce(scope: Scope, at: number): boolean {
    if (!scope.block) return false;
    // (the body itself, at index `level`, is not counted: an arrow body is "after =>")
    for (let k = this.brackets.length - 1; k > scope.level; k--) if (this.brackets[k]!.deferred) return false;
    // an arrow or function without braces earlier in the statement:
    // `() => name`, `items.map((i) => i + name)`, `resource(s, (v) => api(name, v))`.
    // The statement starts after the last `;` or at the innermost block (`{`).
    let from = this.src.lastIndexOf(";", at) + 1;
    for (let k = this.brackets.length - 1; k >= scope.level; k--) {
      const b = this.brackets[k]!;
      if (b.ch === "{") {
        from = Math.max(from, b.src);
        break;
      }
    }
    return !/=>|\bfunction\b/.test(this.src.slice(from, at));
  }

  /** A statement starts on a new line: an arrow component's expression body before it ended (no semicolon). */
  endExpression() {
    this.endExpressionBody(";");
  }

  /** An arrow component with an expression body ends at `;`, `,` or the next statement. */
  private endExpressionBody(token: string) {
    const scope = this.top();
    if (scope === undefined || scope.block || !scope.arrow || this.brackets.length !== scope.level) return;
    if (token === ";" || token === "," || STATEMENTS.includes(token)) this.scopes.pop();
  }

  private bail(scope: Scope, reason: string): never {
    throw new Bail(scope.at, scope.component, reason, lineOf(this.src, scope.at));
  }
}

const lineOf = (s: string, at: number) => s.slice(0, at).split("\n").length;

/**
 * The last character of the string, the comment or the regex starting at `k`,
 * or `k` itself for anything else: what is in one is no bracket, comma nor
 * quote of the code around it.
 */
function skip(s: string, k: number): number {
  const c = s[k]!;
  if (c === '"' || c === "'" || c === "`") {
    k++;
    while (k < s.length && s[k] !== c) k += s[k] === "\\" ? 2 : 1;
    return k;
  }
  if (c !== "/") return k;
  // (first: the `//` in `/a\\//` is a regex's)
  if (s[k + 1] !== "/" && s[k + 1] !== "*") {
    const re = /[=(,:[!&|?{;]\s*$/.test(s.slice(Math.max(0, k - 40), k)) ? /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//y : null;
    if (re === null) return k;
    re.lastIndex = k;
    return re.test(s) ? re.lastIndex - 1 : k;
  }
  const line = s[k + 1] === "/";
  const end = s.indexOf(line ? "\n" : "*/", k + 2);
  return end === -1 ? s.length : line ? end : end + 1;
}

/** Index of the first character from `k` that is no space nor in a comment. */
export function pastSpace(s: string, k: number): number {
  for (; k < s.length; k++) {
    if (/\s/.test(s[k]!)) continue;
    if (s[k] !== "/" || (s[k + 1] !== "/" && s[k + 1] !== "*")) break;
    k = skip(s, k);
  }
  return k;
}

/** `s` with each comment as spaces, as long as it was. */
export function uncomment(s: string): string {
  let out = "";
  for (let k = 0; k < s.length; k++) {
    const end = skip(s, k);
    out += s[k] === "/" && (s[k + 1] === "/" || s[k + 1] === "*") ? " ".repeat(end + 1 - k) : s.slice(k, end + 1);
    k = end;
  }
  return out;
}

/** Index after the bracket matching the one at `at` (skipping strings, comments and regexes), or null. */
export function matching(s: string, at: number): number | null {
  let depth = 0;
  for (let k = at; k < s.length; k++) {
    const c = s[k]!;
    const end = skip(s, k);
    if (end !== k) k = end;
    else if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") {
      if (--depth === 0) return k + 1;
    }
  }
  return null;
}

/** A header up to its name: `export default (function name)`, `function Name`, `const Name`. */
const HEAD =
  /export\s+default\s+(?:async\s+)?(?<dfn>function\b\s*(?<d>[\w$\u0080-\uffff]*)\s*)?|(?:export\s+)?(?:async\s+)?function\s+(?<fn>\p{Lu}[\w$\u0080-\uffff]*)\s*|(?:export\s+)?(?:const|let|var)\s+(?<v>\p{Lu}[\w$\u0080-\uffff]*)\s*/yu;
const VALUE = /\s*(?:async\s+)?(function\b\s*[\w$\u0080-\uffff]*\s*)?/y;

/**
 * A component's header at `start` (`const Gate = (p) =>`, `function Gate(p) {`, `export default (p) =>`: a
 * capitalized name, or a default export): where its parameters' `(` is, or null if it is none. A type
 * (`const Gate: Component<{ on: () => void }> =`) and type parameters are read by their brackets.
 */
export function componentHead(s: string, start: number): { open: number; arrow: boolean; name: string | null } | null {
  HEAD.lastIndex = start;
  const m = HEAD.exec(s);
  if (m === null) return null;
  const { dfn, d, fn, v } = m.groups!;
  let k = HEAD.lastIndex;
  let arrow = dfn === undefined && fn === undefined;
  if (v !== undefined) {
    if (s[k] === ":") {
      const end = angles(s, k + 1, "=");
      if (end === null) return null;
      k = end;
    }
    if (s[k] !== "=") return null;
    VALUE.lastIndex = k + 1;
    arrow = VALUE.exec(s)![1] === undefined;
    k = VALUE.lastIndex;
  }
  if (s[k] === "<") {
    const end = angles(s, k + 1, ">");
    // (an arrow's: `<T,>` or `<T extends X>`, else JSX)
    if (end === null || (arrow && !/,|\bextends\b/.test(s.slice(k, end)))) return null;
    k = pastSpace(s, end + 1);
  }
  return s[k] === "(" ? { open: k, arrow, name: fn ?? v ?? (d || null) } : null;
}

/** Index of the `end` (`=` or `>`) that ends a type from `at`, outside its brackets, or null. */
function angles(s: string, at: number, end: "=" | ">"): number | null {
  let depth = 0;
  for (let k = at; k < s.length; k++) {
    const c = s[k]!;
    const to = skip(s, k);
    if (to !== k) k = to;
    else if (c === "=" && s[k + 1] === ">") k++; // `=>` in a function type
    else if (c === end && depth === 0) return k;
    else if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
    else if (c === "}" || c === ")" || c === "]" || c === ">") {
      if (--depth < 0) return null;
    } else if (c === ";" && depth === 0) return null;
  }
  return null;
}

/** A token before a type (`keyof T`, `| A`), one that is a type, and one after which it goes on (`A | B`, `() => T`, `A.B`). */
const TYPE_BEFORE = /(?:keyof|typeof|readonly|new|import)(?![\w$\u0080-\uffff])|[|&](?![|&=])/y;
const TYPE_NAME = /-?[\w$\u0080-\uffff]+|"[^"\n]*"|'[^'\n]*'|`[^`]*`/y;
const TYPE_ON = /=>|[|&](?![|&=])|\./y;

/** Index after the type starting at `at` (`as A | B`, up to a `||` or a `?`). */
export function pastType(s: string, at: number): number {
  const read = (re: RegExp, k: number) => ((re.lastIndex = k), re.test(s) ? re.lastIndex : null);
  let end = at;
  // (`more`: what comes next is still to be the type)
  for (let more = true; ; ) {
    const k = pastSpace(s, end);
    const on = read(more ? TYPE_BEFORE : TYPE_ON, k);
    let to = on;
    if (to === null) {
      if (s[k] === "<") to = (angles(s, k + 1, ">") ?? k - 1) + 1;
      else if (s[k] === "[" || (more && (s[k] === "(" || s[k] === "{"))) to = matching(s, k);
      else if (more) to = read(TYPE_NAME, k);
      if (to === null || to === k) return end;
    }
    // (type parameters before a function type's: `<T>(x: T) => T`)
    more = on !== null || (more && s[k] === "<");
    end = to;
  }
}

/** Index of the `)` that ends a type annotation starting at `at` (`: T`), or null. */
function typeEnd(s: string, at: number): number | null {
  let depth = 0;
  for (let k = at; k < s.length; k++) {
    const c = s[k]!;
    const end = skip(s, k);
    if (end !== k) k = end;
    else if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
    else if (c === "}" || c === "]" || c === ">") depth--;
    else if (c === ")") {
      if (depth === 0) return k;
      depth--;
    } else if (c === "=" && s[k + 1] === ">") k++; // `=>` in a function type
  }
  return null;
}

/** A default whose value is the same however often it is evaluated: kept inline. */
const CONSTANT = /^(?:[-+]?(?:\d[\d_]*\.?[\d_]*(?:[eE][-+]?\d+)?|\.\d[\d_]*(?:[eE][-+]?\d+)?|0[xXbBoO][\da-fA-F_]+)n?|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$\\]*`|true|false|null|undefined)$/;

/**
 * The names a destructuring pattern declares, each with the read of `_$p` that
 * replaces it, and its `...rest` name if any (with the keys it leaves out).
 */
function parsePattern(body: string, param: string, slots: string, compile: (from: number, to: number, names: Map<string, string>) => string | null): { names: Map<string, string>; rest: string | null; keys: string[]; defaults: number } | null {
  const parts: { raw: string; from: number }[] = [];
  let depth = 0;
  let from = 0;
  for (let k = 0; k < body.length; k++) {
    const c = body[k]!;
    const end = skip(body, k);
    if (end !== k) k = end;
    else if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      parts.push({ raw: body.slice(from, k), from });
      from = k + 1;
    }
  }
  parts.push({ raw: body.slice(from), from });
  const names = new Map<string, string>();
  const keys: string[] = [];
  let rest: string | null = null;
  let defaults = 0;
  // the names whose default is no constant, set once the whole pattern is known to be one fk rewrites
  const computed: (() => boolean)[] = [];
  for (const { raw, from } of parts) {
    const part = raw.trim();
    if (part === "") continue;
    // `...rest`, last: the other props, as an object that keeps their getters
    const r = /^\.\.\.\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)$/.exec(part);
    if (r !== null) {
      if (rest !== null) return null;
      rest = r[1]!;
      continue;
    }
    if (rest !== null) return null;
    const m = /^([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*(?::\s*([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*)?(?:=([\s\S]+))?$/.exec(part);
    if (m === null) return null;
    const key = m[1]!;
    keys.push(key);
    const local = m[2] ?? key;
    const read = `${param}.${key}`;
    const fallback = m[3]?.trim();
    // a constant inline; anything else once per instance, in its slot (an
    // array, so that a default of undefined or null is kept too)
    const set = (value: string | undefined) => names.set(local, value === undefined ? read : `(${read} === undefined ? (${value}) : ${read})`);
    set(fallback);
    if (fallback === undefined || CONSTANT.test(fallback)) continue;
    const slot = `${slots}${defaults++}`;
    const to = from + raw.trimEnd().length;
    computed.push(() => {
      const code = compile(to - fallback.length, to, names);
      if (code !== null) set(`(${slot} ??= [${code}])[0]`);
      return code !== null;
    });
  }
  if (rest !== null && names.has(rest)) return null;
  for (const done of computed) if (!done()) return null;
  return { names, rest, keys, defaults };
}
