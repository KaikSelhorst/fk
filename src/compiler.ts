// fk JSX compiler: turns static JSX trees into templates that are parsed once
// and cloned, instead of building every element with createElement.
//
// Guarantees:
// - Same semantics as the runtime JSX path: every expression is evaluated
//   where it is written; only DOM creation is deferred (and done by cloning).
// - When in doubt, it does not compile: anything it cannot handle (spread
//   props, nesting the HTML parser would restructure, parse errors...) is left
//   as plain JSX, which Bun compiles through fk's JSX runtime as before.

import { DELEGATED } from "./events";

export interface CompileOptions {
  /** Module the runtime helpers are imported from. */
  module?: string;
  /** Receives warnings (e.g. props a component destructures but cannot keep live). */
  warn?: (message: string) => void;
}

type Attr =
  | { kind: "string"; name: string; raw: string; value: string; ws: string }
  | { kind: "expr"; name: string; code: string; ws: string }
  | { kind: "bool"; name: string; ws: string }
  | { kind: "spread"; code: string; ws: string };

type Child =
  | { kind: "text"; raw: string }
  | { kind: "empty"; raw: string }
  | { kind: "expr"; code: string }
  | JSXNode;

interface ElementNode {
  kind: "element";
  name: string;
  attrs: Attr[];
  children: Child[];
  selfClosing: boolean;
  /** raw text between the last attribute and `>` / `/>` */
  tail: string;
  start: number;
  end: number;
}

interface FragmentNode {
  kind: "fragment";
  children: Child[];
  start: number;
  end: number;
}

type JSXNode = ElementNode | FragmentNode;

class ParseError extends Error {}

const SVG_NS = "http://www.w3.org/2000/svg";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** Tags whose content the HTML parser does not treat as markup, or that it handles specially. */
const UNSAFE_TAGS = new Set([
  "script", "style", "template", "textarea", "title", "xmp", "iframe", "noscript", "noembed",
  "noframes", "plaintext", "html", "head", "body", "frameset", "frame",
]);

const SVG_TAGS = new Set([
  "svg", "g", "defs", "symbol", "use", "image", "switch", "foreignObject", "circle", "ellipse", "line",
  "path", "polygon", "polyline", "rect", "text", "tspan", "textPath", "marker", "mask", "pattern",
  "clipPath", "linearGradient", "radialGradient", "stop", "filter", "desc", "metadata", "view",
  "animate", "animateMotion", "animateTransform", "set", "mpath", "feBlend", "feColorMatrix",
  "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap",
  "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR",
  "feGaussianBlur", "feImage", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight",
  "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
]);

/** Tags that exist in both HTML and SVG: their namespace depends on where they are rendered. */
const AMBIGUOUS_TAGS = new Set(["a"]);

/** Elements that close an open <p> when they start. */
const CLOSES_P = new Set([
  "address", "article", "aside", "blockquote", "details", "dialog", "div", "dl", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup",
  "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul", "li", "dd", "dt",
]);

const TABLE_PARTS = new Set(["caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "td", "th"]);

/** Props that the runtime always sets as DOM properties (never as attributes). */
const PROPERTIES = new Set([
  "value", "checked", "selected", "muted", "indeterminate", "defaultValue", "defaultChecked",
  "innerHTML", "textContent", "innerText", "srcObject",
]);

/** Words after which a `<` or `/` starts an expression (JSX / regex) instead of an operator. */
const EXPR_KEYWORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do",
  "else", "yield", "await", "default", "extends",
]);

const isIdentStart = (c: string) => /[A-Za-z_$\u0080-￿]/.test(c);
const isIdentPart = (c: string) => /[\w$\u0080-￿]/.test(c);
/**
 * Whether a JSX expression stays live: `{user.value.name}` must re-run when
 * the signal changes. Expressions that cannot read a signal (literals, plain
 * variables) and function expressions (already deferred) are plain values; the
 * runtime drops live expressions that turn out to read nothing.
 */
interface Expr {
  code: string;
  live: boolean;
  /** compiled from `x.value`: `code` is `x`, and the runtime reads `.value` (binding a signal directly) */
  deref: boolean;
}

function expr(code: string): Expr {
  const c = code.trim();
  const plain = { code, live: false, deref: false };
  if (/^(?:[\w$]+|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')$/.test(c)) return plain;
  if (/^(?:async\s+)?(?:function\b|(?:\([^()]*\)|[\w$]+)\s*=>)/.test(c)) return plain;
  const m = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.value$/.exec(c);
  if (m !== null) return { code: m[1]!, live: true, deref: true };
  return { code, live: true, deref: false };
}

const isIntrinsic = (name: string) => /^[a-z]/.test(name) && !name.includes(".");

/**
 * Whether `child` can be a static element of `parent` in a template, i.e. the
 * HTML parser will build exactly this structure. Otherwise it is inserted at
 * runtime (with DOM APIs, which accept any nesting).
 */
function canNest(parent: string, child: string, ancestors: string[], svg: boolean): boolean {
  if (UNSAFE_TAGS.has(child)) return false;
  if (svg) return SVG_TAGS.has(child) || child.includes("-");
  if (SVG_TAGS.has(child) && child !== "svg") return false;
  if (parent === "table") return ["caption", "colgroup", "thead", "tbody", "tfoot"].includes(child);
  if (parent === "thead" || parent === "tbody" || parent === "tfoot") return child === "tr";
  if (parent === "tr") return child === "td" || child === "th";
  if (parent === "colgroup") return child === "col";
  if (parent === "select") return child === "option" || child === "optgroup" || child === "hr";
  if (parent === "optgroup") return child === "option";
  if (parent === "option") return false;
  if (TABLE_PARTS.has(child)) return false;
  if (parent === "p" && CLOSES_P.has(child)) return false;
  if ((child === "li" && parent === "li") || ((child === "dd" || child === "dt") && (parent === "dd" || parent === "dt")))
    return false;
  if ((child === "a" || child === "button" || child === "form") && ancestors.includes(child)) return false;
  return true;
}

/** JSX text whitespace rules (same as Babel/TypeScript). Returns null when nothing remains. */
function cleanText(raw: string): string | null {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = -1;
  for (let i = 0; i < lines.length; i++) if (/[^ \t]/.test(lines[i]!)) lastNonEmpty = i;
  // whitespace on a single line (`{a} {b}`) is kept as it is
  if (lastNonEmpty === -1) return lines.length === 1 ? lines[0]!.replace(/\t/g, " ") : null;
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!.replace(/\t/g, " ");
    if (i !== 0) line = line.replace(/^ +/, "");
    if (i !== lines.length - 1) line = line.replace(/ +$/, "");
    if (line) {
      if (i !== lastNonEmpty) line += " ";
      out += line;
    }
  }
  return out === "" ? null : out;
}

const countNewlines = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
};

export function compile(source: string, options: CompileOptions = {}): string {
  // a component whose destructured props cannot be rewritten safely is
  // skipped: compile again without it (rare, and compiling is fast)
  const skip = new Set<number>();
  for (;;) {
    try {
      const compiler = new Compiler(source, options.module ?? "fk", skip);
      const out = compiler.run();
      for (const w of compiler.warnings) options.warn?.(w);
      return out;
    } catch (e) {
      if (!(e instanceof Bail) || skip.has(e.at)) throw e;
      skip.add(e.at);
      options.warn?.(`fk: ${e.component} destructures props it ${e.reason}; they are read once, not kept live (line ${e.line})`);
    }
  }
}

/** Thrown when a component's destructured props cannot be rewritten (see Compiler.header). */
class Bail extends Error {
  constructor(
    readonly at: number,
    readonly component: string,
    readonly reason: string,
    readonly line: number,
  ) {
    super(reason);
  }
}

/** A component whose destructured props are being rewritten as reads of `_$p`. */
interface PropScope {
  /** local name → the expression that reads it */
  names: Map<string, string>;
  /** bracket depth where its body starts */
  level: number;
  /** a block body (`{ … }`) has started */
  block: boolean;
  /** an arrow function: its body may be an expression */
  arrow: boolean;
  at: number;
  component: string;
}

interface Bracket {
  ch: string;
  /** a renamed prop was read inside (a parameter list then means a redeclaration) */
  used: boolean;
  /** the word before it (`if`, `function`…) */
  before: string;
}

class Compiler {
  private i = 0;
  private hoisted: string[] = [];
  private id = 0;
  /** whether a component call or a fragment was compiled (the file changed) */
  private compiled = false;
  /** delegated event types used in this module */
  private delegated = new Set<string>();

  /** open brackets of the code being scanned ("x" marks a JSX or template expression) */
  private brackets: Bracket[] = [];
  /** the previous significant token (a word or a punctuation character) */
  private prev = "";
  private scopes: PropScope[] = [];
  /** warnings of this run (compile() reports those of the run that succeeds) */
  warnings: string[] = [];
  /** depth of a `const {…} =` / `let […]` pattern being scanned (redeclarations) */
  private pattern = -1;

  constructor(
    private src: string,
    private module: string,
    private skip: Set<number> = new Set(),
  ) {}

  run(): string {
    const out = this.js(false);
    if (this.id === 0 && !this.compiled) return this.src; // nothing compiled: keep the file byte-for-byte
    const helpers = ["$c", "$tpl", "$template", "$prop", "$child", "$insert", "$ref", "$class", "$attr", "$property", "$on", "$listen", "$delegate"]
      .map((h) => `${h} as _${h}`)
      .join(", ");
    if (this.delegated.size > 0) this.hoisted.push(`_$delegate(${[...this.delegated].map((e) => JSON.stringify(e)).join(", ")});`);
    // appended at the end so line numbers above stay intact (imports and
    // function declarations are hoisted)
    return `${out}\n;import { ${helpers} } from ${JSON.stringify(this.module)};\n${this.hoisted.join("\n")}\n`;
  }

  // ------------------------------------------------------------------ JS scanner

  /** Copies JS/TS until the end (or an unmatched `}`), compiling the JSX it finds. */
  private js(stopAtBrace: boolean): string {
    const s = this.src;
    let out = "";
    let depth = 0;
    let exprStart = true; // can an expression start here? (decides `<` and `/`)
    while (this.i < s.length) {
      const c = s[this.i]!;
      const next = s[this.i + 1];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") {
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
        out += s.slice(this.i, stop);
        this.i = stop;
      } else if (c === '"' || c === "'") {
        out += this.string(c);
        exprStart = false;
        this.prev = "lit";
      } else if (c === "`") {
        out += this.templateLiteral();
        exprStart = false;
        this.prev = "lit";
      } else if (c === "/" && exprStart) {
        out += this.regex();
        exprStart = false;
        this.prev = "lit";
      } else if (c === "{") {
        depth++;
        out += c;
        this.i++;
        exprStart = true;
        this.open(c, out);
      } else if (c === "}") {
        if (depth === 0 && stopAtBrace) return out;
        depth--;
        out += c;
        this.i++;
        exprStart = false;
        this.close();
      } else if (c === "(" || c === "[") {
        out += c;
        this.i++;
        exprStart = true;
        this.open(c, out);
      } else if (c === ")" || c === "]") {
        out += c;
        this.i++;
        exprStart = false;
        this.close();
      } else if (c === "<" && exprStart && next !== undefined && (next === ">" || isIdentStart(next))) {
        const compiled = this.tryJSX();
        if (compiled !== null) {
          out += compiled;
          exprStart = false;
          this.prev = "lit";
        } else {
          out += c;
          this.i++;
          this.prev = c;
        }
      } else if (isIdentStart(c)) {
        const start = this.i;
        while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
        const word = s.slice(start, this.i);
        // `obj.default` is a property, not the keyword
        const isProperty = start > 0 && s[start - 1] === ".";
        if (!isProperty && (word === "function" || word === "const" || word === "let" || word === "var" || word === "export")) {
          const header = this.header(start);
          if (header !== null) {
            out += header;
            exprStart = false;
            continue;
          }
        }
        if (!isProperty) this.endExpressionScope(word);
        out += isProperty ? word : this.reference(word, start, out);
        exprStart = !isProperty && EXPR_KEYWORDS.has(word);
        if (!isProperty && (word === "const" || word === "let" || word === "var") && /^\s*[{[]/.test(s.slice(this.i, this.i + 20)))
          this.pattern = this.brackets.length;
        this.prev = word;
      } else if (c >= "0" && c <= "9") {
        const start = this.i;
        while (this.i < s.length && /[\w.]/.test(s[this.i]!)) this.i++;
        out += s.slice(start, this.i);
        exprStart = false;
        this.prev = "lit";
      } else {
        if ((c === ";" || c === ",") && this.scopes.length > 0) this.endExpressionScope(c);
        out += c;
        this.i++;
        exprStart = true;
        this.prev = c;
      }
    }
    if (stopAtBrace) throw new ParseError("unterminated expression");
    return out;
  }

  // ------------------------------------------------------------------ destructured props

  private open(ch: string, out: string) {
    const scope = this.scopes[this.scopes.length - 1];
    // the body of a component being rewritten starts with its first `{`
    // (for an arrow, only right after `=>`: otherwise the body is an expression)
    if (ch === "{" && scope !== undefined && !scope.block && this.brackets.length === scope.level && (!scope.arrow || /=>\s*$/.test(out.slice(-40))))
      scope.block = true;
    this.brackets.push({ ch, used: false, before: this.prev });
    this.prev = ch;
  }

  private close() {
    const b = this.brackets.pop();
    if (this.pattern >= 0 && this.brackets.length <= this.pattern) this.pattern = -1;
    const scope = this.scopes[this.scopes.length - 1];
    if (scope !== undefined) {
      if (b !== undefined && b.ch === "(" && b.used) {
        // a prop name inside a parameter list is a new binding, not a read
        const next = /^\s*(=>|\{|:)/.exec(this.src.slice(this.i, this.i + 40));
        const control = ["if", "while", "for", "switch", "with"].includes(b.before);
        if (next !== null && (next[1] === "=>" || (!control && next[1] === "{")))
          this.bail(scope, "redeclares as a parameter");
      }
      if (this.brackets.length < scope.level || (scope.block && this.brackets.length === scope.level)) this.scopes.pop();
    }
    this.prev = ")";
  }

  /** An arrow component with an expression body ends at `;`, `,` or the next statement. */
  private endExpressionScope(token: string) {
    const scope = this.scopes[this.scopes.length - 1];
    if (scope === undefined || scope.block || !scope.arrow || this.brackets.length !== scope.level) return;
    if (token === ";" || token === "," || ["const", "let", "var", "function", "class", "export", "import"].includes(token)) this.scopes.pop();
  }

  private bail(scope: PropScope, reason: string): never {
    throw new Bail(scope.at, scope.component, reason, this.src.slice(0, scope.at).split("\n").length);
  }

  /**
   * A component header with destructured props, `function Name({ a, b = 1 })`
   * or `const Name = ({ a }: P) =>`: rewrites the pattern as one parameter,
   * `_$p`, and opens a scope where reading `a` becomes `_$p.a`, so props stay
   * live (they may be getters). Returns the rewritten header, or null.
   */
  private header(start: number): string | null {
    if (this.skip.has(start)) return null;
    const s = this.src;
    const re = /(?:export\s+(?:default\s+)?)?(?:function\s+([A-Z][\w$]*)\s*\(|(?:const|let|var)\s+([A-Z][\w$]*)\s*(?::[^=;]*)?=\s*\()\s*\{/y;
    re.lastIndex = start;
    const m = re.exec(s);
    if (m === null) return null;
    const open = re.lastIndex - 1;
    const pattern = this.balanced(open);
    if (pattern === null) return null;
    // the rest of the parameter list: an optional type, then `)`
    let j = pattern.end;
    while (/\s/.test(s[j] ?? "")) j++;
    let type = "";
    if (s[j] === ":") {
      const t = this.typeUntilParen(j);
      if (t === null) return null;
      type = s.slice(j, t);
      j = t;
    }
    if (s[j] !== ")") return null; // more parameters
    const component = m[1] ?? m[2]!;
    const names = this.parsePattern(s.slice(open + 1, pattern.end - 1));
    if (names === null) {
      const line = s.slice(0, start).split("\n").length;
      this.warnings.push(`fk: ${component} destructures props with a pattern fk cannot rewrite (rest, nested or computed); they are read once, not kept live (line ${line})`);
      return null;
    }
    this.i = j + 1;
    this.scopes.push({ names, level: this.brackets.length, block: false, arrow: m[1] === undefined, at: start, component });
    this.prev = ")";
    return `${s.slice(start, open)}_$p${type})`;
  }

  /** Index after the bracket matching the one at `at` (skipping strings), or null. */
  private balanced(at: number): { end: number } | null {
    const s = this.src;
    let depth = 0;
    for (let k = at; k < s.length; k++) {
      const c = s[k]!;
      if (c === '"' || c === "'" || c === "`") {
        k++;
        while (k < s.length && s[k] !== c) k += s[k] === "\\" ? 2 : 1;
      } else if (c === "{" || c === "(" || c === "[") depth++;
      else if (c === "}" || c === ")" || c === "]") {
        if (--depth === 0) return { end: k + 1 };
      }
    }
    return null;
  }

  /** Index of the `)` closing a type annotation that starts at `at` (`: T`). */
  private typeUntilParen(at: number): number | null {
    const s = this.src;
    let depth = 0;
    for (let k = at; k < s.length; k++) {
      const c = s[k]!;
      if (c === "{" || c === "(" || c === "[" || c === "<") depth++;
      else if (c === "}" || c === "]" || c === ">") depth--;
      else if (c === ")") {
        if (depth === 0) return k;
        depth--;
      } else if (c === "=" && s[k + 1] === ">") k++; // `=>` in a function type
    }
    return null;
  }

  /**
   * The names a simple object pattern binds, each with the expression that
   * reads it from `_$p`: `a`, `a = 1`, `key: a`, `key: a = 1`. Null for
   * anything else (rest, nested patterns, computed keys).
   */
  private parsePattern(body: string): Map<string, string> | null {
    const parts: string[] = [];
    let depth = 0;
    let from = 0;
    for (let k = 0; k < body.length; k++) {
      const c = body[k]!;
      if (c === '"' || c === "'" || c === "`") {
        k++;
        while (k < body.length && body[k] !== c) k += body[k] === "\\" ? 2 : 1;
      } else if (c === "{" || c === "(" || c === "[") depth++;
      else if (c === "}" || c === ")" || c === "]") depth--;
      else if (c === "," && depth === 0) {
        parts.push(body.slice(from, k));
        from = k + 1;
      }
    }
    parts.push(body.slice(from));
    const names = new Map<string, string>();
    for (const raw of parts) {
      const part = raw.trim();
      if (part === "") continue;
      const m = /^([A-Za-z_$][\w$]*)\s*(?::\s*([A-Za-z_$][\w$]*)\s*)?(?:=([\s\S]+))?$/.exec(part);
      if (m === null) return null;
      const key = m[1]!;
      const local = m[2] ?? key;
      const read = `_$p.${key}`;
      const fallback = m[3]?.trim();
      // a default that reads another prop would need rewriting too: leave it
      if (fallback !== undefined && [...names.keys(), local].some((n) => new RegExp(`\\b${n}\\b`).test(fallback))) return null;
      names.set(local, fallback === undefined ? read : `(${read} === undefined ? (${fallback}) : ${read})`);
    }
    return names;
  }

  /** A word in code: a read of a renamed prop becomes its `_$p` expression. */
  private reference(word: string, start: number, out: string): string {
    let scope: PropScope | undefined;
    for (let k = this.scopes.length - 1; k >= 0; k--)
      if (this.scopes[k]!.names.has(word)) {
        scope = this.scopes[k];
        break;
      }
    if (scope === undefined) return word;
    const s = this.src;
    const after = s.slice(this.i, this.i + 8);
    const nx = /^\s*(\S?)/.exec(after)![1]!;
    const top = this.brackets[this.brackets.length - 1];
    const inObject = top !== undefined && top.ch === "{" && (this.prev === "{" || this.prev === ",");
    if (inObject && nx === ":") return word; // an object key
    // declarations and writes: the local would no longer be the prop
    if (["const", "let", "var", "function", "class", "catch"].includes(this.prev) || this.pattern >= 0)
      this.bail(scope, "redeclares");
    if (/^\s*(?:=(?![=>])|\+\+|--|(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)=)/.test(after) || /(?:\+\+|--)\s*$/.test(out.slice(-4)))
      this.bail(scope, "assigns to");
    if (/^\s*=>/.test(after)) this.bail(scope, "redeclares as a parameter");
    for (let k = this.brackets.length - 1; k >= 0 && k >= scope.level; k--) this.brackets[k]!.used = true;
    const read = scope.names.get(word)!;
    return inObject && (nx === "," || nx === "}") ? `${word}: ${read}` : read;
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
  private expression(): string {
    this.brackets.push({ ch: "x", used: false, before: this.prev });
    this.prev = "(";
    try {
      return this.js(true);
    } finally {
      this.brackets.pop();
      this.prev = "lit";
    }
  }

  // ------------------------------------------------------------------ JSX parser

  /** Parses the JSX at `i` and returns its compiled code, or null to leave it untouched. */
  private tryJSX(): string | null {
    const start = this.i;
    const hoisted = this.hoisted.length;
    const id = this.id;
    const brackets = this.brackets.length;
    const scopes = this.scopes.slice();
    const prev = this.prev;
    try {
      const node = this.element();
      return this.emitNode(node);
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.i = start;
      this.hoisted.length = hoisted;
      this.id = id;
      this.brackets.length = brackets;
      this.scopes = scopes;
      this.prev = prev;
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
        const code = this.expression();
        this.expect("}");
        attrs.push({ kind: "spread", code, ws });
        continue;
      }
      const attr = this.name(true);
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
        attrs.push({ kind: "string", name: attr, raw, value: raw.slice(1, -1), ws });
      } else if (q === "{") {
        this.i++;
        const code = this.expression();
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
        const code = this.expression();
        this.expect("}");
        const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim();
        if (bare === "") children.push({ kind: "empty", raw: s.slice(start, this.i) });
        else if (bare.startsWith("...")) throw new ParseError("spread children");
        else children.push({ kind: "expr", code });
      } else {
        const start = this.i;
        while (this.i < s.length && s[this.i] !== "<" && s[this.i] !== "{") this.i++;
        children.push({ kind: "text", raw: s.slice(start, this.i) });
      }
    }
  }

  // ------------------------------------------------------------------ code generation

  /** Code for a JSX node in expression position. */
  private emitNode(node: JSXNode): string {
    return this.nodeCode(node).code;
  }

  /** Compiled code for a node, and whether it is still JSX (left to Bun's JSX runtime). */
  private nodeCode(node: JSXNode): { code: string; jsx: boolean } {
    let code: string;
    if (node.kind === "fragment") code = this.fragment(node);
    else if (isIntrinsic(node.name)) {
      if (!this.compilableRoot(node)) return { code: this.emitJSX(node), jsx: true };
      code = this.template(node);
    } else if (node.attrs.some((a) => a.kind === "spread")) {
      // spread props would read every getter: left as JSX, evaluated in place
      return { code: this.emitJSX(node), jsx: true };
    } else code = this.component(node);
    // keep the line count of the original JSX so later lines keep their numbers
    const missing = countNewlines(this.src.slice(node.start, node.end)) - countNewlines(code);
    return { code: missing > 0 ? code + "\n".repeat(missing) : code, jsx: false };
  }

  /** Re-emits a node as JSX (anything not compiled), compiling its children. */
  private emitJSX(node: ElementNode): string {
    const children = node.children.map((c) => this.emitChildJSX(c)).join("");
    // on an element, live expressions become getters (the runtime keeps them
    // live); a component's props are passed as written
    const intrinsic = isIntrinsic(node.name);
    const attrs = node.attrs
      .map((a) => {
        if (a.kind === "spread") return `${a.ws}{...${a.code}}`;
        if (a.kind === "bool") return `${a.ws}${a.name}`;
        if (a.kind === "string") return `${a.ws}${a.name}=${a.raw}`;
        const live = intrinsic && !a.name.startsWith("on") && a.name !== "ref" && expr(a.code).live;
        return `${a.ws}${a.name}={${live ? `() => (${a.code})` : a.code}}`;
      })
      .join("");
    if (node.selfClosing) return `<${node.name}${attrs}${node.tail}/>`;
    return `<${node.name}${attrs}${node.tail}>${children}</${node.name}>`;
  }

  private emitChildJSX(child: Child): string {
    if (child.kind === "text" || child.kind === "empty") return child.raw;
    if (child.kind === "expr") return expr(child.code).live ? `{() => (${child.code})}` : `{${child.code}}`;
    const { code, jsx } = this.nodeCode(child);
    return jsx ? code : `{${code}}`;
  }

  /** Children as values: text as strings, expressions as written (`live` tells which may read a signal). */
  private childValues(children: Child[]): { code: string; live: boolean }[] {
    const out: { code: string; live: boolean }[] = [];
    for (const c of children) {
      if (c.kind === "empty") continue;
      if (c.kind === "text") {
        const t = cleanText(c.raw);
        if (t !== null) out.push({ code: JSON.stringify(t), live: false });
      } else if (c.kind === "expr") out.push({ code: c.code, live: expr(c.code).live });
      else out.push({ code: this.emitNode(c), live: false });
    }
    return out;
  }

  /**
   * A component call. Live props become getters, so the component reads them
   * when (and where) it uses them: `{props.name}` stays live, and a prop that
   * is never shown is never evaluated. Its children work the same way.
   */
  private component(node: ElementNode): string {
    this.compiled = true;
    const key = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name));
    const props: string[] = [];
    for (const a of node.attrs) {
      if (a.kind === "spread" || a.name === "key") continue;
      if (a.kind === "bool") props.push(`${key(a.name)}: true`);
      else if (a.kind === "string") props.push(`${key(a.name)}: ${JSON.stringify(a.value)}`);
      else if (expr(a.code).live) props.push(`get ${key(a.name)}() { return (${a.code}); }`);
      else props.push(`${key(a.name)}: (${a.code})`);
    }
    const kids = this.childValues(node.children);
    if (kids.length > 0) {
      const value = kids.length === 1 ? kids[0]!.code : `[${kids.map((k) => k.code).join(", ")}]`;
      if (kids.some((k) => k.live)) props.push(`get children() { return (${value}); }`);
      else props.push(`children: (${value})`);
    }
    return `_$c(${node.name}, { ${props.join(", ")} })`;
  }

  /** A fragment is its children: an array (or the single child), live ones as getters. */
  private fragment(node: FragmentNode): string {
    this.compiled = true;
    const kids = this.childValues(node.children).map((k) => (k.live ? `() => (${k.code})` : k.code));
    if (kids.length === 0) return "null";
    return kids.length === 1 ? `(${kids[0]})` : `[${kids.join(", ")}]`;
  }

  private compilableRoot(node: ElementNode): boolean {
    if (!isIntrinsic(node.name) || UNSAFE_TAGS.has(node.name)) return false;
    return this.compilableElement(node);
  }

  /** Element-level restrictions (its relation to the parent is checked by canNest). */
  private compilableElement(node: ElementNode): boolean {
    let raw = false;
    for (const a of node.attrs) {
      if (a.kind === "spread" || a.name === "children") return false;
      if (a.name === "innerHTML" || a.name === "textContent" || a.name === "innerText") raw = true;
    }
    const hasChildren = node.children.some((c) => c.kind !== "empty" && (c.kind !== "text" || cleanText(c.raw) !== null));
    if (VOID.has(node.name) && hasChildren) return false;
    if (raw && hasChildren) return false;
    return true;
  }

  /**
   * Code for a dynamic prop. The kind of prop (event, class, property,
   * attribute) is resolved here instead of on every element at runtime; the
   * helpers fall back to the generic path for values that are not functions
   * where the runtime would (e.g. `onClick={undefined}`).
   */
  private binding(el: string, name: string, v: string, svg: boolean, dynamicNs: boolean, d: string): string {
    const key = JSON.stringify(name);
    // only `class` depends on the namespace (className vs the class attribute)
    const isClass = name === "class" || name === "className";
    if ((dynamicNs && isClass) || name === "style" || name === "classList")
      return `_$prop(${el}, ${key}, ${v}, ${dynamicNs ? "_s" : svg}${d});`;
    if (name.startsWith("on:")) return `_$listen(${el}, ${JSON.stringify(name.slice(3))}, ${v}, ${key});`;
    if (name.startsWith("on") && name.length > 2) {
      const event = name.slice(2).toLowerCase();
      if (DELEGATED.has(event)) {
        this.delegated.add(event);
        return `_$on(${el}, ${JSON.stringify("$$" + event)}, ${v}, ${key});`;
      }
      return `_$listen(${el}, ${JSON.stringify(event)}, ${v}, ${key});`;
    }
    if (PROPERTIES.has(name)) return `_$property(${el}, ${key}, ${v}${d});`;
    if (isClass && !svg) return `_$class(${el}, ${v}${d});`;
    const attr = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
    return `_$attr(${el}, ${JSON.stringify(attr)}, ${v}${d});`;
  }

  private template(root: ElementNode): string {
    const n = ++this.id;
    const values: string[] = [];
    const decls: string[] = [];
    const ops: string[] = [];
    const vars = new Map<string, string>();
    let elements = 0;
    // namespace: svg-only roots are parsed inside an <svg>; ambiguous roots (<a>)
    // pick their namespace when materialized, like createElement does
    const svgMode = root.name === "svg" ? 0 : SVG_TAGS.has(root.name) ? 1 : AMBIGUOUS_TAGS.has(root.name) ? 2 : 0;
    const rootSvg = root.name === "svg" || svgMode === 1;
    const svgArg = (svg: boolean) => (svgMode === 2 ? "_s" : String(svg));

    const ref = (path: number[]): string => {
      if (path.length === 0) return "r";
      const key = path.join(",");
      const known = vars.get(key);
      if (known !== undefined) return known;
      const last = path[path.length - 1]!;
      const expr = last === 0 ? `${ref(path.slice(0, -1))}.firstChild` : `${ref([...path.slice(0, -1), last - 1])}.nextSibling`;
      const name = `n${vars.size + 1}`;
      vars.set(key, name);
      decls.push(`${name} = ${expr}`);
      return name;
    };
    // every value of an instance comes from one getter, `v(i)`: no array, and
    // no closure per live expression (the runtime makes one only for those
    // that turn out to read a signal)
    const value = (code: string) => `v(${values.push(code) - 1})`;
    /** a plain value is passed as `v(i)`; a live one as `v` plus `, deref, i` */
    const arg = (x: Expr) => {
      if (!x.live) return { v: value(x.code), extra: "" };
      const i = values.push(x.code) - 1;
      return { v: "v", extra: `, ${x.deref ? 1 : 0}, ${i}` };
    };

    const walk = (el: ElementNode, path: number[], parentSvg: boolean, ancestors: string[]): string => {
      elements++;
      const svg = parentSvg || el.name === "svg";
      let html = `<${el.name}`;
      let refCode: string | null = null;
      for (const a of el.attrs) {
        if (a.kind === "spread") continue; // excluded by compilableElement
        const name = a.name;
        if (name === "key") continue;
        if (name === "ref") {
          refCode = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          continue;
        }
        if (a.kind === "expr" || PROPERTIES.has(name)) {
          const code = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          const x = a.kind === "expr" && !name.startsWith("on") ? expr(code) : { code, live: false, deref: false };
          const { v, extra } = arg(x);
          ops.push(this.binding(ref(path), name, v, svg, svgMode === 2, extra));
          continue;
        }
        const attr = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
        html += a.kind === "bool" ? ` ${attr}=""` : ` ${attr}="${a.value.replace(/"/g, "&quot;")}"`;
      }
      html += ">";
      if (VOID.has(el.name) && !svg) return html;

      const childSvg = svg && el.name !== "foreignObject";
      const inner = [...ancestors, el.name];
      // static structure of the children: text, elements and dynamic slots
      type Slot = { kind: "text"; text: string } | { kind: "el"; node: ElementNode } | { kind: "dyn"; x: Expr };
      const slots: Slot[] = [];
      for (const c of el.children) {
        if (c.kind === "empty") continue;
        if (c.kind === "text") {
          const t = cleanText(c.raw);
          if (t === null) continue;
          const prev = slots[slots.length - 1];
          // adjacent texts (around a comment) become one node when parsed
          if (prev !== undefined && prev.kind === "text") prev.text += t;
          else slots.push({ kind: "text", text: t });
        } else if (c.kind === "expr") slots.push({ kind: "dyn", x: expr(c.code) });
        else if (c.kind === "element" && isIntrinsic(c.name) && canNest(el.name, c.name, inner, childSvg) && this.compilableElement(c))
          slots.push({ kind: "el", node: c });
        else slots.push({ kind: "dyn", x: { code: this.emitNode(c), live: false, deref: false } });
      }

      if (slots.length === 1 && slots[0]!.kind === "dyn") {
        const { v, extra } = arg((slots[0] as { x: Expr }).x);
        ops.push(`_$child(${ref(path)}, ${v}, ${svgArg(childSvg)}${extra});`);
      } else {
        slots.forEach((slot, k) => {
          const childPath = [...path, k];
          if (slot.kind === "text") html += slot.text.replace(/</g, "&lt;");
          else if (slot.kind === "el") html += walk(slot.node, childPath, childSvg, inner);
          else {
            html += "<!>";
            const { v, extra } = arg(slot.x);
            ops.push(`_$insert(${ref(path)}, ${v}, ${ref(childPath)}, ${svgArg(childSvg)}${extra});`);
          }
        });
      }
      if (refCode !== null) ops.push(`_$ref(${ref(path)}, ${value(refCode)});`);
      return `${html}</${el.name}>`;
    };

    const html = walk(root, [], rootSvg, []);
    this.hoisted.push(`var _c$${n}; function _tmpl$${n}() { return (_c$${n} || (_c$${n} = _$template(${JSON.stringify(html)}, ${svgMode}, ${elements})))(); }`);
    let wire = "null";
    if (ops.length > 0) {
      // all node references are taken before any op mutates the tree
      const pre = [svgMode === 2 ? `const _s = r.namespaceURI === ${JSON.stringify(SVG_NS)};` : "", decls.length ? `const ${decls.join(", ")};` : ""];
      this.hoisted.push(`function _wire$${n}(r, v) { ${pre.join(" ")} ${ops.join(" ")} }`);
      wire = `_wire$${n}`;
    }
    // `await`/`yield` cannot move into the getter: leave such JSX uncompiled
    if (values.some((c) => /\b(?:await|yield)\b/.test(c))) throw new ParseError("await or yield in an expression");
    // the parameter must not shadow anything the expressions use
    const last = values.length - 1;
    const getter = `(_$i) => ${values.map((c, k) => (k < last ? `_$i === ${k} ? (${c}) : ` : `(${c})`)).join("")}`;
    const code = `_$tpl(_tmpl$${n}, ${wire}, ${values.length ? getter : "null"})`;
    // keep the line count of the original JSX so later lines keep their numbers
    const missing = countNewlines(this.src.slice(root.start, root.end)) - countNewlines(code);
    return missing > 0 ? code + "\n".repeat(missing) : code;
  }
}
