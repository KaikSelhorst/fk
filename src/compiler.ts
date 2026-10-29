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
  return new Compiler(source, options.module ?? "fk").run();
}

class Compiler {
  private i = 0;
  private hoisted: string[] = [];
  private id = 0;
  /** delegated event types used in this module */
  private delegated = new Set<string>();

  constructor(
    private src: string,
    private module: string,
  ) {}

  run(): string {
    const out = this.js(false);
    if (this.id === 0) return this.src; // nothing compiled: keep the file byte-for-byte
    const helpers = ["$tpl", "$template", "$prop", "$child", "$insert", "$ref", "$class", "$attr", "$property", "$on", "$listen", "$delegate"]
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
      } else if (c === "`") {
        out += this.templateLiteral();
        exprStart = false;
      } else if (c === "/" && exprStart) {
        out += this.regex();
        exprStart = false;
      } else if (c === "{") {
        depth++;
        out += c;
        this.i++;
        exprStart = true;
      } else if (c === "}") {
        if (depth === 0 && stopAtBrace) return out;
        depth--;
        out += c;
        this.i++;
        exprStart = false;
      } else if (c === ")" || c === "]") {
        out += c;
        this.i++;
        exprStart = false;
      } else if (c === "<" && exprStart && next !== undefined && (next === ">" || isIdentStart(next))) {
        const compiled = this.tryJSX();
        if (compiled !== null) {
          out += compiled;
          exprStart = false;
        } else {
          out += c;
          this.i++;
        }
      } else if (isIdentStart(c)) {
        const start = this.i;
        while (this.i < s.length && isIdentPart(s[this.i]!)) this.i++;
        const word = s.slice(start, this.i);
        // `obj.default` is a property, not the keyword
        const isProperty = start > 0 && s[start - 1] === ".";
        out += word;
        exprStart = !isProperty && EXPR_KEYWORDS.has(word);
      } else if (c >= "0" && c <= "9") {
        const start = this.i;
        while (this.i < s.length && /[\w.]/.test(s[this.i]!)) this.i++;
        out += s.slice(start, this.i);
        exprStart = false;
      } else {
        out += c;
        this.i++;
        exprStart = true;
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
        out += "${" + this.js(true) + "}";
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

  // ------------------------------------------------------------------ JSX parser

  /** Parses the JSX at `i` and returns its compiled code, or null to leave it untouched. */
  private tryJSX(): string | null {
    const start = this.i;
    const hoisted = this.hoisted.length;
    const id = this.id;
    try {
      const node = this.element();
      return this.emitNode(node);
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      this.i = start;
      this.hoisted.length = hoisted;
      this.id = id;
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
        const code = this.js(true);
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
        const code = this.js(true);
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
        const code = this.js(true);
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
    if (node.kind === "element" && this.compilableRoot(node)) return this.template(node);
    return this.emitJSX(node);
  }

  /** Re-emits a node as JSX (for components and anything not compiled), compiling its children. */
  private emitJSX(node: JSXNode): string {
    const children = node.children.map((c) => this.emitChildJSX(c)).join("");
    if (node.kind === "fragment") return `<>${children}</>`;
    const attrs = node.attrs
      .map((a) => {
        if (a.kind === "spread") return `${a.ws}{...${a.code}}`;
        if (a.kind === "bool") return `${a.ws}${a.name}`;
        if (a.kind === "string") return `${a.ws}${a.name}=${a.raw}`;
        return `${a.ws}${a.name}={${a.code}}`;
      })
      .join("");
    if (node.selfClosing) return `<${node.name}${attrs}${node.tail}/>`;
    return `<${node.name}${attrs}${node.tail}>${children}</${node.name}>`;
  }

  private emitChildJSX(child: Child): string {
    if (child.kind === "text" || child.kind === "empty") return child.raw;
    if (child.kind === "expr") return `{${child.code}}`;
    if (child.kind === "element" && this.compilableRoot(child)) return `{${this.template(child)}}`;
    return this.emitJSX(child);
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
  private binding(el: string, name: string, v: string, svg: boolean, dynamicNs: boolean): string {
    const key = JSON.stringify(name);
    // only `class` depends on the namespace (className vs the class attribute)
    const isClass = name === "class" || name === "className";
    if ((dynamicNs && isClass) || name === "style" || name === "classList")
      return `_$prop(${el}, ${key}, ${v}, ${dynamicNs ? "_s" : svg});`;
    if (name.startsWith("on:")) return `_$listen(${el}, ${JSON.stringify(name.slice(3))}, ${v}, ${key});`;
    if (name.startsWith("on") && name.length > 2) {
      const event = name.slice(2).toLowerCase();
      if (DELEGATED.has(event)) {
        this.delegated.add(event);
        return `_$on(${el}, ${JSON.stringify("$$" + event)}, ${v}, ${key});`;
      }
      return `_$listen(${el}, ${JSON.stringify(event)}, ${v}, ${key});`;
    }
    if (PROPERTIES.has(name)) return `_$property(${el}, ${key}, ${v});`;
    if (isClass && !svg) return `_$class(${el}, ${v});`;
    const attr = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
    return `_$attr(${el}, ${JSON.stringify(attr)}, ${v});`;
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
    const value = (code: string) => {
      values.push(code);
      return `v[${values.length - 1}]`;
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
          ops.push(this.binding(ref(path), name, value(code), svg, svgMode === 2));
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
      type Slot = { kind: "text"; text: string } | { kind: "el"; node: ElementNode } | { kind: "dyn"; code: string };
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
        } else if (c.kind === "expr") slots.push({ kind: "dyn", code: c.code });
        else if (c.kind === "element" && isIntrinsic(c.name) && canNest(el.name, c.name, inner, childSvg) && this.compilableElement(c))
          slots.push({ kind: "el", node: c });
        else slots.push({ kind: "dyn", code: this.emitNode(c) });
      }

      if (slots.length === 1 && slots[0]!.kind === "dyn") {
        ops.push(`_$child(${ref(path)}, ${value(slots[0]!.code)}, ${svgArg(childSvg)});`);
      } else {
        slots.forEach((slot, k) => {
          const childPath = [...path, k];
          if (slot.kind === "text") html += slot.text.replace(/</g, "&lt;");
          else if (slot.kind === "el") html += walk(slot.node, childPath, childSvg, inner);
          else {
            html += "<!>";
            ops.push(`_$insert(${ref(path)}, ${value(slot.code)}, ${ref(childPath)}, ${svgArg(childSvg)});`);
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
    const code = `_$tpl(_tmpl$${n}, ${wire}, ${values.length ? `[${values.join(", ")}]` : "null"})`;
    // keep the line count of the original JSX so later lines keep their numbers
    const missing = countNewlines(this.src.slice(root.start, root.end)) - countNewlines(code);
    return missing > 0 ? code + "\n".repeat(missing) : code;
  }
}
