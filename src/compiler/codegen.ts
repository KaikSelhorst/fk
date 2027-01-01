// Code generation: compiled JSX nodes to JavaScript.
//
// - An intrinsic element (`<div>`) becomes a template: its HTML is parsed once
//   and cloned, then a `wire` function binds its dynamic parts. Its values come
//   from one getter, `v(i)`, evaluated when the template is materialized.
// - A component (`<Card>`) becomes `_$c(Card, props)`, its live props getters.
// - A fragment (`<>…</>`) becomes its children.
// - Anything else (spread props, markup a template cannot hold) stays JSX, for
//   Bun's JSX runtime, with its live expressions wrapped in getters.

import { DELEGATED } from "../events";
import { BESIDE, LF_TAGS, isMarkup, ownsValue, UI, URL_ATTRS, baseUrl, enumerated } from "../elements";
import { AMBIGUOUS_TAGS, an, canNest, misnested, cleanText, attrValue, decodeEntities, escapeAttr, escapeText, isIntrinsic, PROPERTIES, SVG_NS, SVG_TAGS, TEXT_TAGS, UNSAFE_TAGS, VOID } from "./html";

/** JSX text as JSX reads it: whitespace rules on the raw text, then character references decoded (as Bun does). */
const jsxText = (raw: string): string | null => {
  const t = cleanText(raw);
  return t === null ? null : decodeEntities(t);
};
import { type Attr, type Child, type ElementNode, type FragmentNode, type JSXNode } from "./jsx";

/** A position mark's ends (see place): private-use characters, never in the code it is placed in (a string's `/*@` is text). */
const MARK = "\uE000";
const MARK_END = "\uE001";
import { classify, type Expr } from "./live";
import { Still } from "./still";
import { matching, uncomment } from "./props";

/** A string literal, alone (`"/"`). */
const STRING = /^\s*(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')\s*$/;
/** A list's attribute (a combobox's input, a listbox): its element stands for no value, its `value` is its own. */
const LIST = new Set(["combobox", "listbox"]);
const isUi = (a: Attr): boolean => a.kind === "expr" && UI.has(a.name);
/** `enter` or `leave`: the element's animation, never its attribute. */
const isMotion = (a: Attr): boolean => a.kind !== "spread" && (a.name === "enter" || a.name === "leave");
/** What animates it, as written (`leave` alone: true, its CSS). */
const motionOf = (a: Attr) => (a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true");
/** On an element: its components' attributes, and `open={…}` on a <details> (a signal, or the attribute: see $open). */
const uiOn = (el: ElementNode) => (a: Attr): boolean => isUi(a) || (el.name === "details" && isOpen(a));
const isOpen = (a: Attr) => a.kind === "expr" && a.name === "open";
const hasAttr = (el: ElementNode, name: string) => el.attrs.some((a) => a.kind !== "spread" && a.name === name);
/** Whether the element's `value` is its component's (what it stands for in its signal): a combobox's is the input's own, and so is a field's with a tip or a context menu only. */
const valued = (el: ElementNode) => el.attrs.some((a) => uiOn(el)(a) && !LIST.has(nameOf(a)) && !(BESIDE.has(nameOf(a)) && ownsValue(el.name, hasAttr(el, "name"))));
/** Whether that is known only as it runs: a tip's or a context menu's alone, on what may be a field (a component, a <button> whose `name` a spread may have). */
const mayOwn = (attrs: Attr[]) => attrs.every((a) => a.kind === "spread" || !(isUi(a) || a.name === "open") || LIST.has(a.name) || BESIDE.has(a.name));
/** `role="toolbar"` or `role="menubar"` written as is: ARIA's attribute, given its keys (src/components/toolbar.ts, menubar.ts); its helper. */
const keyed = (a: Attr) => (a.kind === "string" && a.name === "role" && (a.value === "toolbar" || a.value === "menubar") ? `_$${a.value}` : null);
/** The list role of the items' attribute (see listRoles). */
const LIST_OF: Record<string, string> = { tab: "tablist", option: "listbox" };
/**
 * The roles the server writes for a template's tabs and options, as the
 * browser gives them (`listsOf` in src/components/shared.ts), so the page is
 * right before it hydrates: an item inside an element with the role written
 * is in that one; the others of a signal are in the element that holds them
 * all (past a role="group"), which gets the role; a <li>, <ul> or <ol> between
 * a list and its items gets role="none". An element with a spread is left as it
 * is (its props are known only as it renders), and so are items in other
 * templates, or alone in this one (a list's row, `<li><button tab>`, #601: the
 * others are not here to say which element holds them): the browser gives theirs.
 */
function listRoles(root: ElementNode): Map<ElementNode, string> {
  const out = new Map<ElementNode, string>();
  const groups = new Map<string, ElementNode[][]>();
  // `listbox={…}` writes its role (see $listbox)
  const roleOf = (el: ElementNode): Attr | undefined =>
    el.attrs.find((a) => a.kind !== "spread" && a.name === "role") ??
    (el.attrs.some((a) => a.kind === "expr" && a.name === "listbox") ? ({ kind: "string", name: "role", raw: '"listbox"', value: "listbox", ws: " " } as Attr) : undefined);
  const open = (el: ElementNode) => roleOf(el) === undefined && !el.attrs.some((a) => a.kind === "spread");
  const visit = (el: ElementNode, up: ElementNode[]) => {
    for (const a of el.attrs)
      if (a.kind === "expr" && LIST_OF[a.name] !== undefined && up.length > 0) {
        const key = `${LIST_OF[a.name]} ${a.code}`;
        groups.set(key, [...(groups.get(key) ?? []), up]);
      }
    for (const c of el.children) if (c.kind === "element" && isIntrinsic(c.name)) visit(c, [...up, el]);
  };
  visit(root, []);
  for (const [key, paths] of groups) {
    const role = key.slice(0, key.indexOf(" "));
    const between = (up: ElementNode[], list: ElementNode) => {
      for (const p of up.slice(up.indexOf(list) + 1)) if (open(p) && (p.name === "li" || p.name === "ul" || p.name === "ol")) out.set(p, "none");
    };
    const rest: ElementNode[][] = [];
    for (const up of paths) {
      const written = up.findLast((p) => { const r = roleOf(p); return r?.kind === "string" && r.value === role; });
      if (written === undefined) rest.push(up);
      else between(up, written);
    }
    if (rest.length < 2) continue;
    let n = 0;
    while (n < rest[0]!.length && rest.every((up) => up[n] === rest[0]![n])) n++;
    const group = (el: ElementNode) => { const r = roleOf(el); return r?.kind === "string" && r.value === "group"; };
    const all = n;
    while (n > 0 && group(rest[0]![n - 1]!)) n--;
    const list = rest[0]![n - 1];
    if (list === undefined || (n < all && list.name === "form")) continue;
    if (open(list)) out.set(list, role);
    for (const up of rest) between(up, list);
  }
  return out;
}
/** An option, or a group of them, whose `disabled` is no part of the template. */
const lateDisabled = (el: ElementNode) => el.attrs.some((a) => a.kind === "spread" || (a.kind === "expr" && a.name === "disabled"));
const codeOf = (a: Attr) => (a as Extract<Attr, { kind: "expr" }>).code;
const nameOf = (a: Attr) => (a as Extract<Attr, { kind: "expr" }>).name;
const HELPERS = ["$c", "$tpl", "$if", "For", "$Index", "$classes", "$link", "$template", "$prop", "$child", "$insert", "$ref", "$enter", "$leave", "$modal", "$popover", "$opens", "$closes", "$toggle", "$tab", "$tabpanel", "$combobox", "$listbox", "$option", "$menu", "$menubar", "$contextmenu", "$toolbar", "$tooltip", "$shows", "$toast", "$open", "$value", "$val", "$class", "$attr", "$property", "$pick", "$on", "$listen", "$delegate", "$spread", "$live", "$merge", "$rest", "$m", "$text", "$Title", "$Html", "$Meta", "$Link", "$details"];
/** The server's helpers (src/server/dom.ts), imported from `<module>/internal/server-dom`. */
const SSR_HELPERS = ["$c", "$tpl", "$if", "For", "$Index", "$scur", "$merge", "$rest", "$sa", "$scls", "$sh", "$sc", "$st", "$srt", "$sraw", "$slf", "$ss", "$ssc", "$ssel", "$sui", "$text", "$Title", "$Html", "$Meta", "$Link"];

/** Tags that go to the document's head from anywhere (see src/head.ts), unless inside `<head>` or an `<svg>`. */
const HEAD_TAGS = new Set(["title", "meta", "link", "html"]);
/** A child in a template: a static text, an element it builds itself, or a dynamic slot. */
type Slot = { kind: "text"; text: string } | { kind: "el"; node: ElementNode } | { kind: "dyn"; x: Expr };

const hoisted = (name: string, ancestors: string[]) => HEAD_TAGS.has(name) && !ancestors.includes("head") && !ancestors.includes("svg");

const countNewlines = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
};

const propKey = (name: string) => (/^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*$/.test(name) ? name : JSON.stringify(name));

/**
 * Props as objects in order: each spread is its own source (in the browser, one
 * that may read a signal through $live, which finds out), the props
 * between spreads one object literal (live ones as getters). `extra` (the
 * children) goes in the last literal, after every spread, as JSX children win.
 */
function propSources(attrs: Attr[], extra: string | null, thunks: string[] | null, ssr: boolean, pos: (code: string) => string = () => ""): { code: string; spread: boolean }[] {
  const out: { code: string; spread: boolean }[] = [];
  let group: string[] = [];
  const flush = () => {
    if (group.length > 0) out.push({ code: `{ ${group.join(", ")} }`, spread: false });
    group = [];
  };
  for (const a of attrs) {
    if (a.kind === "spread") {
      flush();
      out.push({ code: !ssr && classify(a.code).live ? `_$live(() => (${a.code}))` : `(${a.code})`, spread: true });
      continue;
    }
    if (a.name === "key") continue;
    if (a.kind === "bool") group.push(`${propKey(a.name)}: true`);
    else if (a.kind === "string") group.push(`${propKey(a.name)}: ${JSON.stringify(a.value)}`);
    else if (!classify(a.code).live) group.push(`${propKey(a.name)}: (${pos(a.code)}${a.code})`);
    else if (thunks !== null) thunks.push(`${propKey(a.name)}: () => (${pos(a.code)}${a.code})`);
    else group.push(`get ${propKey(a.name)}() { return (${pos(a.code)}${a.code}); }`);
  }
  if (extra !== null) group.push(extra);
  if (thunks !== null && thunks.length > 0) group.push(`$$: { ${thunks.join(", ")} }`);
  flush();
  if (out.length === 0) out.push({ code: "{  }", spread: false });
  return out;
}

/**
 * fk's control flow components that read their live props as thunks (see
 * `live` in dom.ts): `{ $$: { when: () => (x) } }` instead of a getter, which
 * V8 creates about 14× slower (an accessor in an object literal).
 */
const THUNK_PROPS = new Set(["Match", "Switch", "For"]);

/** A component's child as a value (see childValues). */
interface ChildValue {
  code: string;
  live: boolean;
  made?: boolean;
  spread?: boolean;
}

/** An expression's code that makes elements: JSX compiled in it, or a list or a condition of them. */
const MAKES = /(?<![\w$\u0080-\uffff])_\$(?:tpl|c|if)\(/;

/** Local names of the THUNK_PROPS components, and of Dynamic, imported from `module` (`import { For as Each } from "fk"`), each with its own name. */
function fkComponents(src: string, module: string): Map<string, string> {
  const out = new Map<string, string>();
  const from = module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`import\\s*(?:type\\s+)?(?:[\\w$\\u0080-\\uffff]+\\s*,\\s*)?\\{([^}]*)\\}\\s*from\\s*["']${from}["']`, "g");
  for (let m; (m = re.exec(src)) !== null; )
    for (const spec of m[1]!.split(",")) {
      const [name, local] = spec.trim().replace(/^type\s+/, "").split(/\s+as\s+/);
      if (name !== undefined && (THUNK_PROPS.has(name) || name === "Dynamic") && !/^type\s/.test(spec.trim())) out.set((local ?? name).trim(), name);
    }
  return out;
}

/** Each name a module imports, with the module it is from. One found by mistake (in a comment, or a parameter's too) only goes without the shorter way a store's text has. */
function importedFrom(src: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of src.matchAll(/^[ \t]*import\s+([\w$\u0080-\uffff\s{},*]+?)\s+from\s*["']([^"'\n]*)["']/gm))
    for (const n of x[1]!.matchAll(/([\w$\u0080-\uffff]+)\s*(?=[,}]|$)/g)) out.set(n[1]!, x[2]!);
  return out;
}

export class Codegen {
  /** module-level code: templates, wire functions, delegated events */
  private hoisted: string[] = [];
  /** the templates (`_tmpl$<n> = _$template(…)`), declared on the module's first line: see finish */
  private templates: string[] = [];
  /**
   * The code of expressions that contain `await` or `yield` (as tokens: not in
   * strings nor as `.yield`): they cannot move into a template's getter.
   */
  readonly suspending = new Set<string>();
  /** the functions made for them so far (names their parameters, see nodeCode) */
  private waitId = 0;
  /** templates emitted so far (names them) */
  private id = 0;
  /** the module's imports, read when a text's path asks (see isData) */
  private imported: Map<string, string> | undefined;
  /** whether a component call or a fragment was compiled (the file changed) */
  private compiled = false;
  /** delegated event types used in this module */
  private delegated = new Set<string>();

  /** the props' names of the components around the JSX being compiled (the scanner's) */
  propsNames: readonly string[] = [];
  /** the module's stores, by name (the scanner's) */
  stores: readonly string[] = [];
  private still: Still | undefined;
  /** Whether an element's `value`, at `at`, may change while it is there: see Still. */
  private changes(code: string, at: number): boolean {
    return !(this.still ??= new Still(this.src, this.stores, (n) => /^_\$p\d*$/.test(n) || n === "props" || this.propsNames.includes(n))).of(code, at);
  }

  /**
   * Whether a member path is a prop (`p.label`, `_$p.label`): an expression of the parent's, maybe
   * computed (`Math.min(state.n, 100)`), so never taken for the store property it reads (#392).
   */
  private isProp(path: string): boolean {
    const [root, ...keys] = path.trim().split(".");
    return keys.length === 1 && (/^_\$p\d*$/.test(root!) || root === "props" || this.propsNames.includes(root!));
  }

  /**
   * Whether `name` is, at `at`, the item of a list: the first parameter of a `.map()`'s callback, or of a `<For>`'s
   * with no `by` (with one the item is a signal, as the index always is). The innermost that gives the name says.
   */
  private isItem(name: string, at: number): boolean {
    const s = (this.uncommented ??= uncomment(this.src));
    const named = `${name.replace(/\$/g, "\\$")}(?![\\w$\\u0080-\\uffff])`;
    const first = new RegExp(`\\s*(?:async\\s+)?(?:function\\b[^(]*)?\\(?\\s*${named}`, "y");
    const before = s.slice(0, at);
    let [last, item] = [-1, false];
    /** a function of `name` at `fn`, in the bracket at `open`: it gives the name if the bracket holds `at` */
    const gives = (open: number, is: boolean, fn = open + 1) => {
      if (open > last && ((first.lastIndex = fn), first.test(s)) && (matching(s, open) ?? s.length) > at) [last, item] = [open, is];
    };
    for (const x of before.matchAll(/(\.\s*(?:flatMap|map)\s*(?:<[^()]*>\s*)?)?\(/g)) gives(x.index + x[0].length - 1, x[1] !== undefined);
    for (const x of before.matchAll(/(?<![\w$\u0080-\uffff.])Array\s*\.\s*from\s*(?:<[^()]*>\s*)?\(/g)) {
      const open = x.index + x[0].length - 1;
      let k = open + 1;
      for (; k < at && s[k] !== ","; k++) if ("([{".includes(s[k]!)) k = (matching(s, k) ?? at) - 1;
      gives(open, true, k + 1);
    }
    for (const x of before.matchAll(/<([A-Z\u0080-\uffff][\w$\u0080-\uffff.]*)(?:<(?:[^<>]|<[^<>]*>)*>)?(?=[\s/>])/g)) {
      // its attributes, to the end of its tag
      let k = x.index + x[0].length;
      let attrs = "";
      for (; k < at && s[k] !== ">"; k++) (attrs += s[k]), s[k] === "{" && (k = (matching(s, k) ?? at) - 1);
      const child = /^>\s*(?=\{)/.exec(s.slice(k, at));
      if (child !== null) gives(k + child[0].length, this.named.get(x[1]!) === "For" && !/\sby\s*=/.test(attrs));
    }
    // (`const c = signal(…)` in a block that is not closed yet)
    for (const x of before.matchAll(new RegExp(`(?<![\\w$\\u0080-\\uffff.])(?:const|let|var)\\s+${named}`, "g"))) {
      let k = x.index;
      for (; k < at && !")]}".includes(s[k]!); k++) {
        const end = "([{".includes(s[k]!) ? (matching(s, k) ?? at) : at;
        if (end < at) k = end - 1;
      }
      if (x.index > last && k === at) [last, item] = [x.index, false];
    }
    return item;
  }
  private uncommented: string | undefined;

  /** Whether the code of an element's `value` reads a signal: a `.value` that is no key of the props' (`p.value`) or of a list's item (`c.value`, see isItem). */
  private readsSignal(code: string, at: number): boolean {
    return /\.value\b/.test(code.replace(/(?<![\w$\u0080-\uffff.?!)\]])([A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)\s*[?!]?\.value(?![\w$\u0080-\uffff])/g, (all, name: string) => (this.isProp(`${name}.value`) || this.isItem(name, at) ? name : all)));
  }

  /** see thunkComponents */
  private named: Map<string, string>;
  /** the elements around the JSX being compiled, within a template (a head tag inside <head> or <svg> stays) */
  private ancestors: string[] = [];
  /**
   * Where each JSX expression is in the source, in the order read: its code
   * placed back at its line and column as the outermost JSX is written (see
   * place), so a stack names the expression's own line. Bun takes no source
   * map from a plugin: lines and columns are kept instead.
   */
  private positions: { code: string; at: number; used: boolean }[] = [];
  /** the same, by code: its next unused position first (rebuilt after a reset) */
  private byCode = new Map<string, { code: string; at: number; used: boolean }[]>();
  /** how deep nodeCode is: positions are placed, and lines padded, at the outermost */
  private depth = 0;
  /** where lineCol last stopped: positions are asked for mostly in order, so it goes on from there */
  private cursor = { offset: 0, line: 1, lineStart: 0 };

  constructor(
    private src: string,
    module: string,
    /** compiling for the server (see ssrTemplate) */
    private ssr = false,
    /** marking links for fk/router (see CompileOptions.links) */
    private links = true,
    /** the deploy base, for the URL attributes written in a template (see CompileOptions.base) */
    private base = "",
    /** which imports with no extension are of data files (see CompileOptions.data) */
    private data?: (spec: string) => boolean,
  ) {
    this.named = fkComponents(src, module);
    // (a source with the mark's character in it: a longer run of them, which it does not have)
    while (src.includes(this.mark_)) this.mark_ += MARK;
  }

  /** Whether a name is imported from a data file: never a store's, so a text's path passes no object (see instance). */
  private isData(name: string): boolean {
    const spec = (this.imported ??= importedFrom(this.src)).get(name);
    return spec !== undefined && (/\.(?:jsonc?|json5|toml|ya?ml)$/.test(spec) || this.data?.(spec) === true);
  }

  /**
   * Checks that `child` stays where it is written in `parent` once the page
   * is HTML (see misnested): a build error naming what to write. True, to
   * go on classifying it.
   */
  private nests(parent: string, child: ElementNode, ancestors: string[], svg: boolean): true {
    const fix = misnested(parent, child.name, ancestors, svg);
    if (fix !== null) throw new Error(`fk: ${an(child.name)} in ${an(parent)} (line ${this.src.slice(0, child.start).split("\n").length}): ${fix}`);
    return true;
  }

  /** A written attribute's value: a URL attribute's absolute path under the deploy base. */
  private url(name: string, value: string): string {
    return this.base !== "" && URL_ATTRS.has(name) ? baseUrl(this.base, name, value) : value;
  }

  /** Compiles with `ancestors` around (see hoisted). */
  private within<T>(ancestors: string[], fn: () => T): T {
    const prev = this.ancestors;
    this.ancestors = ancestors;
    try {
      return fn();
    } finally {
      this.ancestors = prev;
    }
  }

  /** A point to roll back to (see reset), when the JSX being compiled turns out not to be compilable. */
  mark(): { hoisted: number; templates: number; id: number; positions: number } {
    return { hoisted: this.hoisted.length, templates: this.templates.length, id: this.id, positions: this.positions.length };
  }

  reset(m: { hoisted: number; templates: number; id: number; positions: number }) {
    this.hoisted.length = m.hoisted;
    this.templates.length = m.templates;
    this.id = m.id;
    if (this.positions.length !== m.positions) {
      this.positions.length = m.positions;
      this.byCode.clear();
      for (const p of this.positions) if (!p.used) this.queue(p);
    }
    this.depth = 0;
  }

  /** An expression read at `offset` (the scanner, as it parses JSX). */
  at(code: string, offset: number) {
    const p = { code, at: offset, used: false };
    this.positions.push(p);
    this.queue(p);
  }

  private queue(p: { code: string; at: number; used: boolean }) {
    const q = this.byCode.get(p.code);
    if (q === undefined) this.byCode.set(p.code, [p]);
    else q.push(p);
  }

  /** A position mark for `code`, written before it: its line and column in the source (once each; none if unknown). */
  private pos = (code: string): string => {
    const p = this.byCode.get(code)?.shift();
    if (p === undefined) return "";
    p.used = true;
    const [line, col] = this.lineCol(p.at);
    return `${this.mark_}${line}:${col}${MARK_END}`;
  };

  /** What starts a position mark in this module's code. */
  private mark_ = MARK;

  private lineCol(offset: number): [number, number] {
    let c = this.cursor;
    if (offset < c.offset) c = this.cursor = { offset: 0, line: 1, lineStart: 0 };
    for (let k = this.src.indexOf("\n", c.offset); k !== -1 && k < offset; k = this.src.indexOf("\n", k + 1)) {
      c.line++;
      c.lineStart = k + 1;
    }
    c.offset = offset;
    return [c.line, offset - c.lineStart];
  }

  /**
   * The marks in the outermost JSX's code replaced: each expression moved to
   * its line (new lines before it) and column (spaces), where the code
   * written so far allows (it never goes back); then the JSX's remaining
   * lines after it, so the code after keeps its numbers.
   */
  private place(code: string, node: { start: number; end: number }): string {
    const lines = countNewlines(this.src.slice(node.start, node.end));
    let out = code;
    // (no expression in it: nothing to place)
    const mark = this.mark_;
    if (code.includes(mark)) {
      let [line, col] = this.lineCol(node.start);
      out = "";
      let last = 0;
      for (let k = code.indexOf(mark); k !== -1; k = code.indexOf(mark, k + 1)) {
        // (the code's own text, a string with this character: kept as it is)
        const at = /^(\d+):(\d+)\uE001/.exec(code.slice(k + mark.length, k + mark.length + 23));
        if (at === null) continue;
        const text = code.slice(last, k);
        out += text;
        const nl = text.lastIndexOf("\n");
        if (nl === -1) col += text.length;
        else {
          line += countNewlines(text);
          col = text.length - nl - 1;
        }
        const L = Number(at[1]);
        const C = Number(at[2]);
        if (L > line) {
          out += "\n".repeat(L - line) + " ".repeat(C);
          line = L;
          col = C;
        } else if (L === line && col < C) {
          out += " ".repeat(C - col);
          col = C;
        }
        last = k + mark.length + at[0].length;
      }
      out += code.slice(last);
    }
    const missing = lines - countNewlines(out);
    return missing > 0 ? out + "\n".repeat(missing) : out;
  }

  /**
   * The compiled module: the scanned code, then the helpers' import and the
   * hoisted code, appended at the end so line numbers stay intact (imports
   * and function declarations are hoisted). Null if nothing was compiled.
   */
  finish(code: string, module: string): string | null {
    if (this.id === 0 && !this.compiled) return null;
    if (this.ssr) return `${code}\n;import { ${SSR_HELPERS.map((h) => `${h} as _${h}`).join(", ")} } from ${JSON.stringify(module + "/internal/server-dom")};\n${this.hoisted.join("\n")}\n`;
    const imports = HELPERS.map((h) => `${h} as _${h}`).join(", ");
    // before the module's own code, on its first line (line numbers stay):
    // the templates, ready for code that renders as the module runs; then
    // delegation, as an event fired while it runs (`render(…); el.focus()`)
    // must reach the handlers
    let before = this.templates.length > 0 ? `var ${this.templates.join(", ")}; ` : "";
    if (this.delegated.size > 0) before += `_$delegate(${[...this.delegated].map((e) => JSON.stringify(e)).join(", ")}); `;
    if (before !== "") {
      const at = codeStart(code);
      code = `${code.slice(0, at)}${before}${code.slice(at)}`;
    }
    return `${code}\n;import { ${imports} } from ${JSON.stringify(module + "/internal")};\n${this.hoisted.join("\n")}\n`;
  }

  /** A helper is called from code the scanner wrote (see Scanner.branches): the module imports them. */
  uses() {
    this.compiled = true;
  }

  /** Code for a JSX node in expression position. */
  emit(node: JSXNode): string {
    return this.nodeCode(node).code;
  }

  /** Compiled code for a node, and whether it is still JSX (left to Bun's JSX runtime). */
  private nodeCode(node: JSXNode): { code: string; jsx: boolean } {
    // what waits (`await`, `yield`) cannot move into a getter: evaluated first, as the arguments of a function
    // that makes the outermost JSX (once, as any expression that waits is), each a parameter in its place
    const args: string[] = [];
    let id = 0;
    if (this.depth === 0 && this.suspending.size > 0) {
      const waits = this.lifted(node, args, `_$a${this.waitId + 1}_`);
      if (args.length > 0) (node = waits), (id = ++this.waitId);
    }
    this.depth++;
    let r: { code: string; jsx: boolean };
    try {
      r = this.nodeCodeIn(node);
    } finally {
      this.depth--;
    }
    if (args.length > 0) r = { code: `((${args.map((_, k) => `_$a${id}_${k}`).join(", ")}) => ${r.code})(${args.join(", ")})`, jsx: false };
    // the outermost JSX: its expressions at their lines and columns, its line count kept
    // (left as JSX too: what is compiled inside it has its marks)
    return this.depth === 0 ? { code: this.place(r.code, node), jsx: r.jsx } : r;
  }

  /** `node` with each expression that waits taken into `args`, a parameter named `name` + its index in its place (see nodeCode). */
  private lifted<T extends JSXNode>(node: T, args: string[], name: string): T {
    // (one that ends in a `//` comment: its own line, so the comma after it stays)
    const lift = (code: string) => (this.suspending.has(code) ? name + (args.push(this.pos(code) + (code.includes("//") ? code + "\n" : code)) - 1) : code);
    const out = { ...node };
    if (out.kind === "element") out.attrs = out.attrs.map((a) => ("code" in a ? { ...a, code: lift(a.code) } : a));
    out.children = out.children.map((c) => (c.kind === "expr" ? { ...c, code: lift(c.code) } : c.kind === "element" || c.kind === "fragment" ? this.lifted(c, args, name) : c));
    return out;
  }

  private nodeCodeIn(node: JSXNode): { code: string; jsx: boolean } {
    let code: string;
    if (node.kind === "fragment") code = this.fragment(node);
    // a <title>, <meta> or <link> outside <head> and <svg>: the head's; <html>: the document's attributes (written where it is, rendered there)
    else if (hoisted(node.name, this.ancestors)) code = this.component(node, `_$${node.name[0]!.toUpperCase()}${node.name.slice(1)}`);
    else if (isIntrinsic(node.name)) {
      if (!this.compilableRoot(node)) return { code: this.emitJSX(node), jsx: true };
      code = this.template(node);
    } else if (this.named.get(node.name) === "For" && node.attrs.some((a) => a.kind === "string" && a.name === "by" && a.value === "index")) {
      // rows matched by position: the list by index, its own (smaller, faster) code
      code = this.component({ ...node, attrs: node.attrs.filter((a) => a.kind === "spread" || a.name !== "by") }, "_$Index");
    } else code = this.component(node);
    // (its line count kept by nodeCode, at the outermost JSX)
    return { code, jsx: false };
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
        const live = intrinsic && !a.name.startsWith("on") && a.name !== "ref" && classify(a.code).live;
        return `${a.ws}${a.name}={${live ? `() => (${a.code})` : a.code}}`;
      })
      .join("");
    if (node.selfClosing) return `<${node.name}${attrs}${node.tail}/>`;
    return `<${node.name}${attrs}${node.tail}>${children}</${node.name}>`;
  }

  private emitChildJSX(child: Child): string {
    if (child.kind === "text" || child.kind === "empty") return child.raw;
    if (child.kind === "expr") return classify(child.code).live ? `{() => (${child.code})}` : `{${child.code}}`;
    const { code, jsx } = this.nodeCode(child);
    return jsx ? code : `{${code}}`;
  }

  /** Children as values: text as strings, expressions as written (`live` tells which may read a signal, `made` which makes elements, `spread` a `{...list}`). */
  private childValues(children: Child[]): ChildValue[] {
    const out: ChildValue[] = [];
    for (const c of children) {
      if (c.kind === "empty") continue;
      if (c.kind === "text") {
        const t = jsxText(c.raw);
        if (t !== null) out.push({ code: JSON.stringify(t), live: false });
      } else if (c.kind === "expr") out.push({ code: this.pos(c.code) + c.code, live: classify(c.code).live, made: MAKES.test(c.code), spread: uncomment(c.code).trimStart().startsWith("...") });
      else out.push({ code: this.emit(c), live: false, made: true });
    }
    return out;
  }

  /**
   * A component call. Live props become getters, so the component reads them
   * when (and where) it uses them: `{props.name}` stays live, and a prop that
   * is never shown is never evaluated. Its children work the same way.
   */
  /**
   * A component given a component's attribute (`<Button tab={view} value="a">`), in the browser:
   * a `$tie` that ties it to the element the component spreads its props on, when its value is a signal
   * (not a `ref`: the component's own there would win, #698); the prop itself kept for the component to
   * read, not enumerable, so a spread does not write it as an attribute (`<OptionCard option={o}>` is the
   * component's own).
   * Its `enter` and `leave` (`<Card leave={fade}>`) stay props as any other, as they may be the component's
   * own (a class, an hour): tied only to an element that was given them, which setProp notes on it (#643).
   * $spread knows nothing of them but to call it, last; the server's reads them as written.
   */
  private uiRef(attrs: Attr[], at: number, isUi: (a: Attr) => boolean): { attrs: Attr[]; hidden: string; tie: string } {
    const v = attrs.find((a): a is Exclude<Attr, { kind: "spread" }> => a.kind !== "spread" && a.name === "value");
    const vc = v === undefined ? "" : `, ${v.kind === "expr" ? `(${v.code})` : v.kind === "string" ? JSON.stringify(v.value) : "true"}`;
    // (one that may change: followed, see $val)
    const live = (code: string) => (v?.kind === "expr" && this.changes(v.code, at) ? `, _$val(() => ${code.slice(2)})` : code);
    // with a spread, which may bring what this component was given itself: that first, read from the props once
    // merged (see component)
    const spread = attrs.some((a) => a.kind === "spread");
    const ui = attrs.filter(isUi);
    // (a tip's alone, on what may be a field: see $value)
    const may = vc !== "" && mayOwn(attrs);
    const given = live(may ? `, _$value(_el, () => ${vc.slice(2)}, _q)` : vc);
    const calls = ui.map((a) => nameOf(a) === "open" ? `_$open(_el, () => (${codeOf(a)})${live(vc)});` : `{ const _s = (${codeOf(a)}); if (_s?.peek) _$${nameOf(a)}(_el, _s${LIST.has(nameOf(a)) ? "" : given}); }`);
    // `role="toolbar"`, `role="menubar"`: kept for the element, and its keys given to it
    for (const a of attrs) if (keyed(a)) calls.push(`${keyed(a)}(_el);`);
    for (const a of attrs) if (isMotion(a)) calls.push(`if (_el.$$${nameOf(a)}) _$${nameOf(a)}(_el, (${motionOf(a)}));`);
    // (`_q`: what the element was given, see $value)
    const tie = `(_el, _q) => { ${spread ? "_p.$tie?.(_el, _q); " : ""}${calls.join(" ")} }`;
    // its value is the attribute's (a combobox's alone, the input's own): read by the component, not spread on its element;
    // a prop as any other where it may be a field's: what the component does with it is what the field has
    const hide = v !== undefined && !may && ui.some((a) => !LIST.has(nameOf(a))) ? v : undefined;
    return {
      attrs: [...attrs.filter((a) => !isUi(a) && a !== hide), ...(spread ? [] : [{ kind: "expr", name: "$tie", code: tie, ws: " " } as Attr])],
      tie: spread ? tie : "",
      hidden: [...ui.map((a) => `${JSON.stringify(nameOf(a))}: { get: () => (${codeOf(a)}) }`), ...(hide === undefined ? [] : [`"value": { get: () => ${vc.slice(2)} }`])].join(", "),
    };
  }

  private component(node: ElementNode, type = node.name): string {
    this.compiled = true;
    // a component given a component's attribute, or `enter` or `leave`: see uiRef
    let hidden = "";
    let tie = "";
    // (`<Dynamic component="details" open={faq}>`: as on a <details>)
    const details = this.named.get(node.name) === "Dynamic" && node.attrs.some((a) => a.kind === "string" && a.name === "component" && a.value === "details");
    const ui = (a: Attr) => isUi(a) || (details && isOpen(a));
    if (!this.ssr && node.attrs.some((a) => ui(a) || isMotion(a) || keyed(a) !== null)) {
      const r = this.uiRef(node.attrs, node.start, ui);
      node = { ...node, attrs: r.attrs };
      hidden = r.hidden;
      tie = r.tie;
    }
    let kids = this.childValues(node.children);
    // an element beside a live expression: the expression a function of its own, so its change
    // makes no element again (one array read again would, #397); text alone stays one array of
    // values, for a component that reads it (`<Title>{n.value} items</Title>`); a spread is no expression
    if (kids.length > 1 && kids.some((k) => k.live) && kids.some((k) => k.made) && !kids.some((k) => k.spread))
      kids = kids.map((k) => (k.live ? { code: `() => (${k.code})`, live: false } : k));
    let children: string | null = null;
    if (kids.length > 0) {
      const value = kids.length === 1 ? kids[0]!.code : `[${kids.map((k) => k.code).join(", ")}]`;
      children = kids.some((k) => k.live) ? `get children() { return (${value}); }` : `children: (${value})`;
    }
    // without spreads only: a spread's own `when` must win over the thunk
    const thunks = THUNK_PROPS.has(this.named.get(node.name) ?? "") && !node.attrs.some((a) => a.kind === "spread") ? ([] as string[]) : null;
    if (thunks !== null && children !== null && children.startsWith("get ")) {
      thunks.push(`children: () => (${kids.length === 1 ? kids[0]!.code : `[${kids.map((k) => k.code).join(", ")}]`})`);
      children = null;
    }
    const sources = propSources(node.attrs, children, thunks, this.ssr, this.pos);
    // with spreads, one object that keeps every source's getters (see $merge)
    let props = sources.length === 1 && !sources[0]!.spread ? sources[0]!.code : `_$merge(${sources.map((x) => x.code).join(", ")})`;
    // (merged again, not set on the props: a live spread's are read from what they were merged from)
    if (tie !== "") props = `((_p) => _$merge(_p, { $tie: ${tie} }))(${props})`;
    if (hidden !== "") props = `Object.defineProperties(${props}, { ${hidden} })`;
    return `_$c(${type}, ${props})`;
  }

  /** A fragment is its children: an array (or the single child), live ones as getters. */
  private fragment(node: FragmentNode): string {
    this.compiled = true;
    const kids = this.childValues(node.children).map((k) => (k.live ? `() => (${k.code})` : k.code));
    if (kids.length === 0) return "null";
    return kids.length === 1 ? `(${kids[0]})` : `[${kids.join(", ")}]`;
  }

  private compilableRoot(node: ElementNode): boolean {
    if (!isIntrinsic(node.name)) return false;
    if (UNSAFE_TAGS.has(node.name)) {
      const content = node.children.some((c) => c.kind !== "empty" && (c.kind !== "text" || cleanText(c.raw) !== null));
      if (TEXT_TAGS.has(node.name) ? node.children.some((c) => c.kind === "element" || c.kind === "fragment") : node.name !== "iframe" || content)
        return false;
    }
    return this.compilableElement(node);
  }

  /** Element-level restrictions (its relation to the parent is checked by canNest). */
  private compilableElement(node: ElementNode): boolean {
    let raw = false;
    for (const a of node.attrs) {
      if (a.kind === "spread") continue;
      if (a.name === "children") return false;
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
   * event helpers ignore values that are not functions (`onClick={undefined}`).
   */
  private binding(el: string, name: string, v: string, svg: boolean, dynamicNs: boolean, d: string, literal = false): string {
    const key = JSON.stringify(name);
    // an object of classes, written in place: toggled per key, on HTML and SVG alike
    if (name === "class" && literal) return `_$classes(${el}, ${v}${d});`;
    // only `class` depends on the namespace (className vs the class attribute)
    const isClass = name === "class";
    if ((dynamicNs && isClass) || name === "style")
      return `_$prop(${el}, ${key}, ${v}, ${dynamicNs ? "_s" : svg}${d});`;
    if (name.startsWith("on:")) return `_$listen(${el}, ${JSON.stringify(name.slice(3))}, ${v});`;
    if (name.startsWith("on") && name.length > 2) {
      const event = name.slice(2).toLowerCase();
      if (DELEGATED.has(event)) {
        this.delegated.add(event);
        return `_$on(${el}, ${JSON.stringify("$$" + event)}, ${v});`;
      }
      return `_$listen(${el}, ${JSON.stringify(event)}, ${v});`;
    }
    if (PROPERTIES.has(name)) return `_$property(${el}, ${key}, ${v}${d});`;
    if (isClass && !svg) return `_$class(${el}, ${v}${d});`;
    return `_$attr(${el}, ${key}, ${v}${d});`;
  }

  private template(root: ElementNode): string {
    if (this.ssr) return this.ssrTemplate(root);
    const n = ++this.id;
    const values: string[] = [];
    const decls: string[] = [];
    const ops: string[] = [];
    const vars = new Map<string, string>();
    // the paths of holes' markers: reached through _$m (hydration skips the
    // server's content of the hole, see $m in dom.ts)
    const markers = new Set<string>();
    let elements = 0;
    // the <select> being walked: whether options come in it that are not in the template, and whether the browser's
    // choice among the template's, as it is cloned, may not be the one it makes of them all (see $pick)
    let select = { hole: false, late: false };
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
      const step = last === 0 ? `${ref(path.slice(0, -1))}.firstChild` : `${ref([...path.slice(0, -1), last - 1])}.nextSibling`;
      const name = `n${vars.size + 1}`;
      vars.set(key, name);
      decls.push(`${name} = ${markers.has(key) ? `_$m(${step})` : step}`);
      return name;
    };
    // every value of an instance comes from one getter, `v(i)`: no array, and
    // no closure per live expression (the runtime makes one only for those
    // that turn out to read a signal)
    const value = (code: string) => `v(${values.push(code) - 1})`;
    // the objects the texts' member paths read from, by their value's index (see instance)
    const objects = new Map<number, string>();
    /** a plain value is passed as `v(i)`; a live one as `v` plus `, deref, i` (deref: 1 for `x.value`, 2 for a text's member path) */
    const arg = (x: Expr, text?: true) => {
      if (!x.live) return { v: value(x.code), extra: "" };
      const i = values.push(x.code) - 1;
      // (process.env.NAME is written in by the build, by its whole name)
      const path = text && x.path && !this.isProp(x.code) && !/^\s*process\./.test(x.code) && !this.isData(/^\s*([\w$\u0080-\uffff]*)/.exec(x.code)![1]!);
      if (path) objects.set(i, x.code.trim().replace(/\.[^.]*$/, ""));
      return { v: "v", extra: `, ${x.deref ? 1 : path ? 2 : 0}, ${i}` };
    };

    const walk = (el: ElementNode, path: number[], parentSvg: boolean, ancestors: string[]): string => {
      elements++;
      const svg = parentSvg || el.name === "svg";
      let html = `<${el.name}`;
      let refCode: string | null = null;
      // enter and leave: the element's animations, wherever they are written (a spread too)
      // and the components' (`modal={open}`, `tab={view} value="code"`): the signal, and the element's
      // `value`, what it stands for in the signal: never its attribute or property (an <li>'s would number it)
      const motion: string[] = [];
      const valueAttr = el.attrs.find((a): a is Exclude<Attr, { kind: "spread" }> => a.kind !== "spread" && a.name === "value");
      const ui = uiOn(el);
      // a component's value is what its element stands for (it keys the signal's elements): one read from a signal is refused
      const valueOwn = valued(el);
      if (valueAttr?.kind === "expr" && valueOwn && this.readsSignal(valueAttr.code, el.start))
        throw new Error(
          // (a destructured prop, as it was written)
          `fk: value={${valueAttr.code.replace(/_\$p\d*\./g, "")}} on <${el.name}> (line ${this.src.slice(0, el.start).split("\n").length}) reads a signal, and ${nameOf(el.attrs.find((a) => ui(a) && !LIST.has(nameOf(a)))!)} takes what the element stands for: ` +
            "the item or its id (value={item}), not its position in a list. In a component given the item as a prop, value={p.item.id} follows it",
        );
      let valueCode = "";
      if (valueAttr !== undefined && valueOwn) {
        const code = valueAttr.kind === "expr" ? valueAttr.code : valueAttr.kind === "string" ? JSON.stringify(valueAttr.value) : "true";
        const may = el.name === "button" && el.attrs.some((a) => a.kind === "spread") && mayOwn(el.attrs);
        // (one that may change, `p.user.id`: followed, see $val)
        const live = valueAttr.kind === "expr" && this.changes(code, el.start);
        valueCode = may ? `_$value(${ref(path)}, ${value(`() => (${code})`)})` : live ? `v, ${values.push(code) - 1}` : value(code);
        valueCode = `, ${live ? `_$val(${may ? `() => ${valueCode}` : valueCode})` : valueCode}`;
      }
      for (const a of el.attrs)
        if (isMotion(a)) motion.push(`_$${nameOf(a)}(${ref(path)}, ${value(motionOf(a))});`);
        // `open` read through a function: a signal, or a value whose reads it follows
        else if (ui(a)) motion.push(`_$${nameOf(a)}(${ref(path)}, ${value(nameOf(a) === "open" ? `() => (${codeOf(a)})` : codeOf(a))}${valueCode});`);
        else if (keyed(a)) motion.push(`${keyed(a)}(${ref(path)});`);
      // a component's `value` is the signal's (an item, a name): not the element's
      const attrs = motion.length > 0 ? el.attrs.filter((a) => a.kind === "spread" || (!isMotion(a) && !ui(a) && (a !== valueAttr || !valueOwn))) : el.attrs;
      // with a spread, every prop is applied at runtime, in order (a later one
      // wins); the template holds the tag and the children
      const spread = attrs.some((a) => a.kind === "spread");
      // where this element's own ops start (a <select>'s move after its children's, see below)
      const own = ops.length;
      if (spread) {
        // markup written in the JSX (innerHTML, srcdoc): set on its own, after
        // the spread, which leaves a spread's out (see $spread)
        const markup = attrs.filter((a): a is Exclude<Attr, { kind: "spread" }> => a.kind !== "spread" && isMarkup(a.name));
        const sources = propSources(markup.length > 0 ? attrs.filter((a) => !(markup as Attr[]).includes(a)) : attrs, null, null, false);
        const props = sources.length === 1 ? sources[0]!.code : `_$merge(${sources.map((x) => x.code).join(", ")})`;
        const hasChildren = el.children.some((c) => c.kind !== "empty" && (c.kind !== "text" || cleanText(c.raw) !== null));
        // (a <details>': its `open` may be a component's, see $details)
        const given = el.name === "details" ? `_$details(${ref(path)}, ${value(props)})` : value(props);
        ops.push(`_$spread(${ref(path)}, ${given}, ${svgArg(svg)}, ${hasChildren});`);
        for (const a of markup) {
          const code = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          const { v, extra } = arg(a.kind === "expr" ? classify(code) : { code, live: false, deref: false });
          ops.push(this.binding(ref(path), a.name, v, svg, svgMode === 2, extra));
        }
      }
      for (const a of attrs) {
        if (spread || a.kind === "spread") break;
        const name = a.name;
        if (name === "key") continue;
        if (name === "ref") {
          refCode = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          continue;
        }
        if (a.kind === "expr" || PROPERTIES.has(name)) {
          const code = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          const x = a.kind === "expr" && !name.startsWith("on") ? classify(code) : { code, live: false, deref: false };
          const { v, extra } = arg(x);
          ops.push(this.binding(ref(path), name, v, svg, svgMode === 2, extra, a.kind === "expr" && /^\s*\{/.test(a.code)));
          continue;
        }
        html += a.kind === "bool" && enumerated(name, true) !== null ? ` ${name}=${enumerated(name, true)}` : a.kind === "bool" || a.value === "" ? ` ${name}` : ` ${name}=${attrValue(this.url(name, a.value))}`;
      }
      // a link: the router marks the one to the current page (aria-current)
      // (`, 1`: its href may change while it is on the page, so it is watched)
      if (this.links && el.name === "a") {
        const href = el.attrs.find((a) => a.kind !== "spread" && a.name === "href");
        // set once: written in the tag or as a string; any other expression may read something live
        const once = href === undefined || href.kind !== "expr" || STRING.test(href.code);
        const live = el.attrs.some((a) => a.kind === "spread") || !once;
        if (href !== undefined || live) ops.push(`_$link(${ref(path)}${live ? ", 1" : ""});`);
      }
      html += ">";
      const done = () => {
        if (refCode !== null) ops.push(`_$ref(${ref(path)}, ${value(refCode)});`);
        ops.push(...motion);
      };
      if (VOID.has(el.name) && !svg) {
        done();
        return html;
      }
      const mid = ops.length;
      const around = select;
      if (el.name === "select") select = { hole: false, late: false };
      // (an option after a hole; one, or its group, whose `disabled` is set once it was chosen)
      else if (el.name === "option" ? select.hole || lateDisabled(el) : el.name === "optgroup" && lateDisabled(el)) select.late = true;

      const childSvg = svg && el.name !== "foreignObject";
      const inner = [...ancestors, el.name];
      // static structure of the children: text, elements and dynamic slots
      const slots = this.childSlots(el, inner, childSvg, true);

      if (slots.length === 1 && slots[0]!.kind === "dyn") {
        if (el.name !== "option") select.hole = true;
        const { v, extra } = arg((slots[0] as { x: Expr }).x, true);
        ops.push(`_$child(${ref(path)}, ${v}, ${svgArg(childSvg)}${extra});`);
      } else {
        // a first line feed the parser would drop (`<pre>&#10;x</pre>`): one more before it
        const first = slots[0];
        if (LF_TAGS.has(el.name) && !svg && first?.kind === "text" && first.text.startsWith("\n")) html += "\n";
        slots.forEach((slot, k) => {
          const childPath = [...path, k];
          if (slot.kind === "text") html += escapeText(slot.text);
          else if (slot.kind === "el") html += walk(slot.node, childPath, childSvg, inner);
          else {
            html += "<!>";
            if (el.name !== "option") select.hole = true;
            markers.add(childPath.join(","));
            const { v, extra } = arg(slot.x, true);
            ops.push(`_$insert(${ref(path)}, ${v}, ${ref(childPath)}, ${svgArg(childSvg)}${extra});`);
          }
        });
      }
      // a <select>'s value is set once its options have theirs (written
      // before, it matches none of them yet and selects nothing)
      if (el.name === "select") {
        const mine = ops.splice(own, mid - own);
        if (select.late) ops.push(`_$pick(${ref(path)});`);
        ops.push(...mine);
        select = around;
      }
      done();
      return `${html}</${el.name}>`;
    };

    // (the elements around it, when it is a template of its own inside another: an <svg>, an <a>)
    let html = walk(root, [], rootSvg, [...this.ancestors]);
    // the parser closes what is open at the end of the template (not in SVG,
    // whose content is parsed inside an <svg> wrapper: see $template)
    if (!rootSvg && svgMode === 0 && !html.includes("<svg")) html = html.replace(/(<\/[\w-]+>)+$/, "");
    this.templates.push(`_tmpl$${n} = /* @__PURE__ */ _$template(${JSON.stringify(html)}, ${svgMode}, ${elements})`);
    let wire = "null";
    if (ops.length > 0) {
      // all node references are taken before any op mutates the tree
      const pre = [svgMode === 2 ? `const _s = r.namespaceURI === ${JSON.stringify(SVG_NS)};` : "", decls.length ? `const ${decls.join(", ")};` : ""];
      this.hoisted.push(`function _wire$${n}(r, v) { ${pre.join(" ")} ${ops.join(" ")} }`);
      wire = `_wire$${n}`;
    }
    return this.instance(n, wire, values, objects);
  }

  /**
   * An element's children as its template holds them (the browser's and the
   * server's alike): texts (adjacent ones, around a comment, one node when
   * parsed), the elements the template builds itself, and dynamic slots. A
   * text-only tag (`<title>App - {page}</title>`): one text, static in the
   * template or one expression; `live`: whether that expression is noted as
   * live when it joins several (the browser's, which updates it).
   */
  private childSlots(el: ElementNode, inner: string[], childSvg: boolean, live: boolean): Slot[] {
    const slots: Slot[] = [];
    if (TEXT_TAGS.has(el.name)) {
      const parts: string[] = [];
      let anyLive = false;
      let text = "";
      let dynamic = false;
      for (const c of el.children) {
        if (c.kind === "text") {
          const t = jsxText(c.raw);
          if (t !== null) (parts.push(JSON.stringify(t)), (text += t));
        } else if (c.kind === "expr") {
          parts.push(`(${c.code})`);
          // (a name may hold a signal, a function reads one: only a string cannot)
          if (live) anyLive ||= !/^\s*(?:"[^"\\]*"|'[^'\\]*')\s*$/.test(c.code);
          dynamic = true;
        }
      }
      // (several parts: each as a child is, false, true, null and undefined nothing, an array its items, a function or a signal read)
      if (parts.length === 1 && dynamic) slots.push({ kind: "dyn", x: classify(parts[0]!.slice(1, -1)) });
      else if (dynamic || /[<&]/.test(text)) slots.push({ kind: "dyn", x: { code: `_$text([${parts.join(", ")}])`, live: anyLive, deref: false } });
      else if (text !== "") slots.push({ kind: "text", text });
      return slots;
    }
    for (const c of el.children) {
      if (c.kind === "empty") continue;
      if (c.kind === "text") {
        const t = jsxText(c.raw);
        if (t === null) continue;
        const prev = slots[slots.length - 1];
        if (prev !== undefined && prev.kind === "text") prev.text += t;
        else slots.push({ kind: "text", text: t });
      } else if (c.kind === "expr") slots.push({ kind: "dyn", x: classify(c.code) });
      else if (c.kind === "element" && this.nests(el.name, c, inner, childSvg) && isIntrinsic(c.name) && !hoisted(c.name, inner) && canNest(el.name, c.name, inner, childSvg) && this.compilableElement(c))
        slots.push({ kind: "el", node: c });
      else slots.push({ kind: "dyn", x: { code: this.within(inner, () => this.emit(c)), live: false, deref: false } });
    }
    return slots;
  }

  /**
   * The code that makes an instance of template `n`: `_$tpl(…)` with its values getter. `objects`: what a
   * text's member path reads from (`row` of `row.label`), given at `~i`, asked for by a store only (see storeText).
   */
  private instance(n: number, wire: string, values: string[], objects?: Map<number, string>): string {
    // each once, for all its paths; the last with no test
    const at = new Map<string, string[]>();
    for (const [i, o] of objects ?? []) at.set(o, [...(at.get(o) ?? []), `_$i === ${~i}`]);
    const from = [...at].map(([o, is], k) => (k < at.size - 1 ? `${is.join(" || ")} ? (${o}) : ` : `(${o})`)).join("");
    // the parameter must not shadow anything the expressions use
    const last = from !== "" ? values.length : values.length - 1;
    const getter = `(_$i) => ${values.map((c, k) => (k < last ? `_$i === ${k} ? (${this.pos(c)}${c}) : ` : `(${this.pos(c)}${c})`)).join("")}${from}`;
    // (its line count kept by nodeCode, at the outermost JSX)
    return `_$tpl(_tmpl$${n}, ${wire}, ${values.length ? getter : "null"})`;
  }

  /**
   * A template for the server: a function of the instance's values that
   * returns its markup, with the same structure the browser's template has
   * (the same children become slots), so hydration finds every node where
   * its wire looks: a hole is `<!--[-->` + its content + the template's own
   * `<!---->`.
   */
  private ssrTemplate(root: ElementNode): string {
    const n = ++this.id;
    const values: string[] = [];
    const decls: string[] = [];
    // the markup as JS: static strings and helper calls, concatenated
    const parts: string[] = [];
    let stat = "";
    const flush = () => {
      if (stat !== "") parts.push(JSON.stringify(stat));
      stat = "";
    };
    const dyn = (code: string) => {
      flush();
      parts.push(code);
    };
    const value = (code: string) => `v(${values.push(code) - 1})`;
    // the value as the page shows it (`x.value` read, the server keeps no binding)
    const val = (x: Expr) => value(x.deref ? `(${x.code}).value` : x.code);
    const lists = listRoles(root);
    const hasContent = (el: ElementNode) => el.children.some((c) => c.kind !== "empty" && (c.kind !== "text" || cleanText(c.raw) !== null));

    // `at`: where the element is, as the server's `within` has it (1 an <svg>, 2 a <math>, 0 HTML again in a
    // <foreignObject>; none: where the component is rendered)
    const walk = (el: ElementNode, parentSvg: boolean, ancestors: string[], at?: 0 | 1 | 2) => {
      const svg = parentSvg || el.name === "svg";
      const to = el.name === "svg" ? 1 : el.name === "math" ? 2 : el.name === "foreignObject" ? 0 : at;
      const there = to === undefined ? "" : `, ${to}`;
      stat += `<${el.name}`;
      // what fills the element instead of its children (`innerHTML`, a textarea's value)
      let fill: string | null = null;
      const spread = el.attrs.some((a) => a.kind === "spread");
      // a <select>'s value: which of its options is selected (see $ssel)
      let selected: string | null = null;
      // (a spread may have none)
      let has = "";
      if (spread) {
        // markup written in the JSX (innerHTML, srcdoc): its own, as a spread's is left out (see $ss)
        const markup = el.attrs.filter((a): a is Exclude<Attr, { kind: "spread" }> => a.kind !== "spread" && isMarkup(a.name));
        const sources = propSources(markup.length > 0 ? el.attrs.filter((a) => !(markup as Attr[]).includes(a)) : el.attrs, null, null, true);
        const props = sources.length === 1 ? sources[0]!.code : `_$merge(${sources.map((x) => x.code).join(", ")})`;
        const p = `_p${decls.push(`_p${decls.length} = ${value(props)}`) - 1}`;
        dyn(`_$ss(${p}, ${JSON.stringify(el.name)})`);
        if (el.name === "select") (selected = `${p}?.value`), (has = `, ${p} != null && "value" in ${p}`);
        if (!hasContent(el)) fill = `_$ssc(${JSON.stringify(el.name)}, ${p}${there})`;
        // (its options come in the spread too: `<select {...props} />`)
        if (fill !== null && selected !== null) fill = `_$ssel(${selected}, ${fill}${has})`;
        for (const a of markup) {
          const code = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          const v = val(a.kind === "expr" ? classify(code) : { code, live: false, deref: false });
          if (a.name === "innerHTML") fill = `_$sraw(${v})`;
          else dyn(`_$sa(${JSON.stringify(a.name)}, ${v})`);
        }
      }
      let cls: string | null = null;
      let typedOnce = false;
      for (const a of el.attrs) {
        if (spread || a.kind === "spread") break;
        const name = a.name;
        if (name === "key" || name === "ref" || name === "enter" || name === "leave") continue;
        if (name === "value" && valued(el)) continue;
        // (the first of two attributes of one name is the one HTML reads: the value itself, not its default)
        const own = name === "defaultValue" ? "value" : name === "defaultChecked" ? "checked" : null;
        if (own !== null && el.attrs.some((x) => x.kind !== "spread" && x.name === own)) continue;
        // a component's: the HTML of its state (roles, aria-selected, a panel hidden), as the browser will set it
        if (uiOn(el)(a)) {
          const v = el.attrs.find((x): x is Exclude<Attr, { kind: "spread" }> => x.kind !== "spread" && x.name === "value");
          const vc = v === undefined ? "undefined" : v.kind === "expr" ? v.code : v.kind === "string" ? JSON.stringify(v.value) : "true";
          const typed = typedOnce || el.name !== "button" || el.attrs.some((x) => x.kind !== "spread" && x.name === "type");
          // `type="button"` once, on a <button> with none (a popover's is HTML's attribute, no type)
          if (name !== "popover") typedOnce = true;
          const id = el.attrs.some((x) => x.kind !== "spread" && x.name === "id");
          // its own tabindex written: fk's (a panel's, a listbox's) left out
          const tabbed = el.attrs.some((x) => x.kind !== "spread" && x.name === "tabindex");
          // a popover (a menu) that stays open on a click outside: popover="manual"
          const manual = el.attrs.some((x) => x.kind === "string" && x.name === "data-popover" && x.value === "manual");
          const flags = [id, tabbed, manual];
          while (flags.length > 0 && !flags.at(-1)) flags.pop();
          dyn(`_$sui(${JSON.stringify(name)}, ${val({ code: codeOf(a), live: false, deref: false })}, ${val({ code: vc, live: false, deref: false })}, ${typed}${flags.map((f) => `, ${f}`).join("")})`);
          continue;
        }
        if (a.kind === "expr" || PROPERTIES.has(name)) {
          if (a.kind === "expr" && name.startsWith("on")) continue;
          const code = a.kind === "expr" ? a.code : a.kind === "string" ? JSON.stringify(a.value) : "true";
          const v = val(a.kind === "expr" ? classify(code) : { code, live: false, deref: false });
          if (name === "class") cls = v;
          else if (name === "innerHTML") fill = `_$sraw(${v})`;
          else if (name === "textContent" || name === "innerText" || ((name === "value" || name === "defaultValue") && el.name === "textarea")) fill = `_$st(${v})`;
          else if (name === "value" && el.name === "select") selected = v;
          else if (name === "value" || name === "defaultValue") dyn(`_$sa("value", ${v})`);
          else if (name === "checked" || name === "defaultChecked") dyn(`_$sa("checked", ${v})`);
          else if (name === "selected" || name === "muted") dyn(`_$sa(${JSON.stringify(name)}, ${v})`);
          else if (!PROPERTIES.has(name)) dyn(`_$sa(${JSON.stringify(name)}, ${v})`);
          continue;
        }
        // (`>` too, as the server's escAttr: see $ssel)
        stat += a.kind === "bool" ? ` ${name}="${enumerated(name, true) ?? ""}"` : ` ${name}="${escapeAttr(this.url(name, a.value)).replace(/>/g, "&gt;")}"`;
      }
      if (cls !== null) dyn(`_$scls(${cls})`);
      // the list of the tabs or options written in it, or an element between them and it (see listRoles)
      const role = lists.get(el);
      if (role !== undefined) stat += ` role="${role}"`;
      // a link to the page being rendered: aria-current, in the HTML (see $link)
      const link = this.links && el.name === "a" && !spread ? el.attrs.find((a) => a.kind !== "spread" && a.name === "href") : undefined;
      if (link !== undefined && link.kind !== "spread")
        dyn(`_$scur(${link.kind === "expr" ? val(classify(link.code)) : JSON.stringify(link.kind === "string" ? this.url("href", link.value) : "")})`);
      stat += ">";
      if (VOID.has(el.name) && !svg) return;
      // a pre's or a textarea's first line feed is dropped by the parser: one
      // more before content that starts with one (see $slf)
      const lf = LF_TAGS.has(el.name) && !svg;
      if (fill !== null) {
        dyn(lf ? `_$slf(${fill})` : fill);
        stat += `</${el.name}>`;
        return;
      }
      const childSvg = svg && el.name !== "foreignObject";
      const inner = [...ancestors, el.name];
      // the same slots as the browser's template (see template)
      const textTag = TEXT_TAGS.has(el.name);
      const slots = this.childSlots(el, inner, childSvg, false);
      if (selected !== null) flush();
      const start = parts.length;
      // (a style's text is raw, but in an <svg> or a <math>: the browser does not decode it, see $srt)
      if (lf && slots[0]?.kind === "text" && slots[0].text.startsWith("\n")) stat += "\n";
      if (slots.length === 1 && slots[0]!.kind === "dyn") {
        // (in an SVG element: its components' <title> is its own, see $Title)
        const v = val((slots[0] as { x: Expr }).x);
        const code = textTag ? el.name === "style" ? `_$srt(_$text(${v})${there})` : `_$st(_$text(${v}))` : `_$sc(${v}${there})`;
        dyn(lf ? `_$slf(${code})` : code);
      }
      else
        for (const slot of slots) {
          if (slot.kind === "text") stat += escapeText(slot.text);
          else if (slot.kind === "el") walk(slot.node, childSvg, inner, to);
          else dyn(`_$sh(${val(slot.x)}${there})`);
        }
      if (selected !== null) {
        flush();
        const options = parts.splice(start);
        parts.push(`_$ssel(${selected}, ${options.length > 0 ? options.join(" + ") : '""'}${has})`);
      }
      stat += `</${el.name}>`;
    };
    walk(root, root.name === "svg" || SVG_TAGS.has(root.name), [...this.ancestors], SVG_TAGS.has(root.name) ? 1 : undefined);
    if (stat !== "") parts.push(JSON.stringify(stat));
    const pre = decls.length > 0 ? `const ${decls.join(", ")}; ` : "";
    this.hoisted.push(`function _tmpl$${n}(v) { ${pre}return ${parts.join(" + ")}; }`);
    return this.instance(n, "null", values);
  }
}

/**
 * Where a module's statements start: after a hashbang, leading comments and
 * the directive prologue (`"use client";`), which must stay first. A call put
 * there runs before the module's own code, on the same line (no line moves).
 */
function codeStart(code: string): number {
  let i = 0;
  if (code.startsWith("#!")) {
    const nl = code.indexOf("\n");
    i = nl < 0 ? code.length : nl + 1;
  }
  let start = i;
  for (;;) {
    // whitespace and comments
    for (;;) {
      const c = code[i];
      if (c === " " || c === "\t" || c === "\n" || c === "\r") i++;
      else if (code.startsWith("//", i)) {
        const nl = code.indexOf("\n", i);
        i = nl < 0 ? code.length : nl;
      } else if (code.startsWith("/*", i)) {
        const end = code.indexOf("*/", i + 2);
        i = end < 0 ? code.length : end + 2;
      } else break;
    }
    start = i;
    // a directive: a string literal statement, ended by `;` or a line end
    const q = code[i];
    if (q !== '"' && q !== "'") return start;
    let j = i + 1;
    while (j < code.length && code[j] !== q && code[j] !== "\n") j += code[j] === "\\" ? 2 : 1;
    if (code[j] !== q) return start;
    j++;
    // spaces and comments before its end (`"use strict" // note`)
    for (;;) {
      if (code[j] === " " || code[j] === "\t") j++;
      else if (code.startsWith("/*", j)) {
        const end = code.indexOf("*/", j + 2);
        j = end < 0 ? code.length : end + 2;
      } else if (code.startsWith("//", j)) {
        const nl = code.indexOf("\n", j);
        j = nl < 0 ? code.length : nl;
      } else break;
    }
    if (code[j] === ";") i = j + 1;
    else if (code[j] === "\n" || code[j] === "\r" || j >= code.length) i = j;
    else return start; // `"a".length`: an expression, not a directive
  }
}

