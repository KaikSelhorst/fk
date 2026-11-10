// The scanner: copies JavaScript/TypeScript through, finds the JSX in it and
// hands each JSX tree to the code generator. It is not a full parser: it
// tracks just enough (strings, comments, regexes, template literals, brackets)
// to find where JSX starts and ends, and reports tokens to the props rewriter.

import { Codegen } from "./codegen";
import { type Attr, type Child, type JSXNode, ParseError } from "./jsx";
import { decodeEntities } from "./html";
import { PropsRewriter } from "./props";

/** Words after which a `<` or `/` starts an expression (JSX / regex) instead of an operator. */
const EXPR_KEYWORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do",
  "else", "yield", "await", "default", "extends",
]);
/** Words whose `( … )` is followed by a statement: an expression may start after the `)`. */
const CONDITION_WORDS = new Set(["if", "while", "for", "with"]);
/** Words that may start a component header (see PropsRewriter.header). */
const HEADER_WORDS = new Set(["function", "const", "let", "var", "export"]);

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
    ssr = false,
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
  private js(stopAtBrace: boolean): string {
    const s = this.src;
    const props = this.props;
    let out = "";
    let depth = 0;
    let exprStart = true; // can an expression start here? (decides `<` and `/`)
    // per open `(`: whether it is a condition (`if (x) /re/`), after which an
    // expression starts
    const parens: boolean[] = [];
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
      } else if (c === '"' || c === "'" || c === "`" || (c === "/" && exprStart)) {
        out += c === "`" ? this.templateLiteral() : c === "/" ? this.regex() : this.string(c);
        exprStart = false;
        props.token("lit");
      } else if (c === "{" || c === "(" || c === "[") {
        if (c === "{") depth++;
        else if (c === "(") parens.push(this.afterConditionWord());
        out += c;
        this.i++;
        exprStart = true;
        props.open(c, this.i);
      } else if (c === "}" || c === ")" || c === "]") {
        if (c === "}") {
          if (depth === 0 && stopAtBrace) return out;
          depth--;
        }
        out += c;
        this.i++;
        exprStart = c === ")" && parens.pop() === true;
        props.close(this.i);
      } else if (c === "<" && exprStart && next !== undefined && (next === ">" || isIdentStart(next))) {
        const compiled = this.tryJSX();
        if (compiled !== null) {
          out += compiled;
          exprStart = false;
          props.token("lit");
        } else {
          out += c;
          this.i++;
          props.token(c);
        }
      } else if (isIdentStart(c)) {
        const start = this.i;
        while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
        const word = s.slice(start, this.i);
        // `obj.default` is a property, not the keyword
        if (start > 0 && s[start - 1] === ".") {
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
        const start = this.i;
        while (this.i < s.length && /[\w.]/.test(s[this.i]!)) this.i++;
        out += s.slice(start, this.i);
        exprStart = false;
        props.token("lit");
      } else {
        out += c;
        this.i++;
        exprStart = true;
        props.punctuation(c);
      }
    }
    if (stopAtBrace) throw new ParseError("unterminated expression");
    return out;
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
  private expression(): string {
    this.props.enterExpression();
    const waits = this.waits;
    try {
      const code = this.js(true);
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
        // the value as JSX reads it: character references decoded
        attrs.push({ kind: "string", name: attr, raw, value: decodeEntities(raw.slice(1, -1)), ws });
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
