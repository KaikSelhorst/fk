// fk's DOM layer for the server: the same exports as ../dom.ts, rendering to
// HTML strings instead of nodes. The fk plugin with `ssr: true` loads this
// module in place of dom.ts and compiles templates to string builders (see
// the compiler's SSR mode), so an app's code runs as written.
//
// The markup is what hydration expects (see hydrate in ../dom.ts):
//   <!--[-->…<!---->  a hole of a template, or a live value (a region)
//   <!--$-->          a node the client keeps empty (the end of a list, an
//                     empty text, Suspense's bounds): an empty text node
//                     cannot be written in HTML
// Templates are written as compiled, with their own `<!>` at the end of each
// hole; text needs no separator (hydration splits text the parser merged).

import {
  access,
  createRoot,
  getOwner,
  isSignal,
  runWithContext,
  runWithOwner,
  signal,
  untrack,
  readContext,
  type Context,
  type ContextKey,
  type Owner,
  type ReadonlySignal,
  type Reactive,
} from "../reactive";
import { BESIDE, dynamicScript, LF_TAGS, isMarkup, NO_ATTRIBUTE, ownsValue, VOID, URL_ATTRS, baseUrl, cssKey, enumerated, markupWarning, named, scriptUrl, scriptUrlWarning } from "../elements";
import { plainChildren, prop, readThrough } from "../flow";
import { attrs as headAttrs, htmlOnly, keyOf, read, text } from "../head";
import { boundary, shared, SuspenseContext } from "../resource";
import { serverMode } from "../reactive";

serverMode();

export { text as $text } from "../head";

const RAW = Symbol.for("fk.raw");

export type Component<P = {}> = (props: P) => any;

/** Any component, whatever its props (as in dom.ts). */
export type AnyComponent = (props: never) => unknown;

export class FkElement {
  declare readonly type: string | AnyComponent;
  declare readonly props: Record<string, unknown>;
  constructor(type: string | AnyComponent, props: Record<string, unknown>) {
    this.type = type;
    this.props = props;
  }
}

type Values = (i: number) => unknown;

/** A compiled template: `clone` is its string builder (the compiler's SSR mode). */
export class FkTemplate {
  declare readonly clone: (values: Values | null) => string;
  declare readonly wire: null;
  declare readonly values: Values | null;
  constructor(clone: (values: Values | null) => string, _wire: null, values: Values | null) {
    this.clone = clone;
    this.wire = null;
    this.values = values;
  }
}

/** Markup already rendered (what resolve() returns on the server). */
export class Markup {
  declare readonly html: string;
  constructor(html: string) {
    this.html = html;
  }
}

export const Fragment = (props: { children?: any }) => props.children;

/** See byIndex in ../dom.ts: here For renders `by="index"` itself. */
export const byIndex = (type: unknown, _props: Record<string, unknown>): unknown => type;

export function h(type: string | AnyComponent, props?: Record<string, unknown> | null, ...children: unknown[]): FkElement {
  const p = props ? { ...props } : {};
  if (children.length) p.children = children.length === 1 ? children[0] : children;
  return new FkElement(type, p);
}

export function useElements(): void {}

let hotWrap: ((type: AnyComponent, props: Record<string, unknown>) => () => unknown) | null = null;
export function useHot(wrap: (type: AnyComponent, props: Record<string, unknown>) => () => unknown): void {
  hotWrap = wrap;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** an empty text node, which the client keeps (see the header) */
const EMPTY = "<!--$-->";

// (a carriage return too, before a line feed as well: the HTML parser reads a raw one as a line feed, or drops it)
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\r": "&#13;" };
const escText = (s: string) => (/[&<>\r]/.test(s) ? s.replace(/[&<>\r]/g, (c) => ESC[c]!) : s);
// (and `>`: an attribute's markup never holds one, so $ssel reads each <option>'s attributes whole)
export const escAttr = (s: string) => (/[&"<>\r]/.test(s) ? s.replace(/[&"<>\r]/g, (c) => ESC[c]!) : s);

const reactive = (v: unknown) => typeof v === "function" || isSignal(v);

/** The markup of any renderable value, as insert() would render it in the browser. */
export function markup(value: unknown): string {
  if (value == null || value === true || value === false) return "";
  if (value instanceof FkTemplate) return value.clone(value.values);
  if (value instanceof Markup) return value.html;
  if (value instanceof ServerElement) return element(value.tag, value.props, false);
  if (value instanceof FkElement) {
    const t = value.type;
    // in development, a hot component is a region, as in the browser (see useHot in ../dom.ts)
    if (hotWrap !== null && typeof t !== "string" && (t as AnyComponent & { $hot?: string }).$hot !== undefined) return markup(hotWrap(t, value.props));
    return typeof t === "string" ? element(t, value.props, false) : markup(untrack(() => t(value.props as never)));
  }
  // a live value: a region on the client
  if (reactive(value)) return "<!--[-->" + markup(valueOf(value)) + "<!---->";
  if (Array.isArray(value)) {
    let s = "";
    for (let i = 0; i < value.length; i++) s += markup(value[i]);
    return s;
  }
  const s = String(value);
  return s === "" ? EMPTY : escText(s);
}

/** An element's content, as an element's only child is rendered (no region of its own). */
const content = (v: unknown) => markup(reactive(v) ? valueOf(v) : v);

/**
 * What is being rendered is in: an `<svg>` (1: a component's `<title>` is then its own, see $Title), a `<math>` (2), or
 * neither (0). The HTML parser reads a `<style>` or a `<script>` in the first two as any other element, see rawText.
 */
type Place = 0 | 1 | 2;
let place: Place = 0;
/** `fn` rendered there. */
function within<T>(to: Place, fn: () => T): T {
  const prev = place;
  place = placed(to);
  try {
    return fn();
  } finally {
    place = prev;
  }
}
/** `fn` rendered as a page of its own, in neither (one that a component in an `<svg>` renders: see pass in ../server.ts). */
export function atTop<T>(fn: () => T): T {
  const prev = place;
  place = 0;
  try {
    return fn();
  } finally {
    place = prev;
  }
}
/** (a `<foreignObject>` is HTML's again in an `<svg>`, and an element as any other in a `<math>`) */
const placed = (to: Place): Place => (to === 0 && place === 2 ? 2 : to);
/** Where an element's children are. (`<Dynamic component="SVG">` is the same tag to the parser.) */
const inside = (tag: string): Place => {
  tag = tag.toLowerCase();
  return tag === "svg" ? 1 : tag === "math" ? 2 : tag === "foreignobject" ? 0 : place;
};

/**
 * Whether a link goes to the page being rendered: installed by fk/router (its
 * Router knows the request's URL), so `aria-current="page"` is in the HTML.
 */
let currentHook: ((href: string) => boolean) | null = null;
export function useLinks(_fn: (a: Element) => void, current?: (href: string) => boolean): void {
  if (current !== undefined) currentHook = current;
}
export function $link() {}

/** ` aria-current="page"` on an `<a>` to the page being rendered (compiled: see useLinks). */
export function $scur(href: unknown): string {
  const r = readThrough(href);
  // (the href as written in the page: under the deploy base)
  const h = BASE !== "" && typeof r === "string" ? baseUrl(BASE, "href", r) : r;
  return currentHook !== null && typeof h === "string" && currentHook(h) ? ' aria-current="page"' : "";
}

/** A tag's name: a letter first, and nothing HTML would read as the tag's end or an attribute. */
const TAG = /^[a-zA-Z][^\s"'<>/=\x00-\x1f\x7f]*$/;

/** An element from a descriptor (the JSX runtime, h(), Dynamic) or a spread. */
function element(tag: string, props: Record<string, unknown>, compiledChildren: boolean): string {
  // a tag from data (Dynamic's component, h()): one name, as the browser's createElement takes, never markup of its own
  if (!TAG.test(tag)) throw new Error(`fk: fk expected a tag name (div, my-element) and found ${JSON.stringify(tag)}: a tag is a letter, then no space, quote, <, >, / or =`);
  // a <select>'s value: its selected option (see $ssel), not an attribute
  const select = tag === "select" && "value" in props;
  let html = "<" + tag + attrs(select ? { ...props, value: undefined } : props, tag) + (tag === "a" && "href" in props ? $scur(props.href) : "");
  html += ">";
  if (VOID.has(tag)) return html;
  if (!compiledChildren) {
    const inner = within(inside(tag), () => (select ? $ssel(props.value, childrenOf(tag, props)) : childrenOf(tag, props)));
    // a first line feed the parser drops (`<pre>\nfoo` is "foo"): one more before it
    html += LF_TAGS.has(tag) ? $slf(inner) : inner;
  }
  return html + "</" + tag + ">";
}

/** What fills an element from its props: `innerHTML`, `textContent`, `value` of a textarea, or `children`. */
function childrenOf(tag: string, props: Record<string, unknown>): string {
  // (the props' own: never one a prototype from data holds)
  const own = (k: string) => (Object.hasOwn(props, k) ? props[k] : undefined);
  const html = own("innerHTML");
  if (html != null) return $sraw(html);
  const t = own("textContent") ?? own("innerText");
  // a style's or a script's text: raw (see $srt)
  if (tag === "style" || tag === "script") return rawText(t != null ? String(readThrough(t)) : text(props.children), tag === "script");
  if (t != null) return escText(String(readThrough(t)));
  if (tag === "textarea" && (props.value ?? props.defaultValue) != null) return escText(String(readThrough(props.value ?? props.defaultValue)));
  return "children" in props ? content(props.children) : "";
}

const SKIP = new Set(["children", "ref", "key", "enter", "leave", "innerHTML", "textContent", "innerText", ...NO_ATTRIBUTE]);
/** The components' attributes (src/components/): their state's HTML, not themselves (see $sui). */
const UI = new Set(["modal", "opens", "closes", "toggle", "tab", "tabpanel", "combobox", "listbox", "option", "menu", "tooltip", "shows", "toast", "contextmenu"]);

/** The attributes of a props object (a spread, an element descriptor) of a `tag`. */
function attrs(props: Record<string, unknown> | null | undefined, tag: string): string {
  if (props == null) return "";
  let s = "";
  // a <button> with no type: `type="button"` from its component's attribute, once (see $sui)
  let typed = tag !== "button" || props.type != null;
  // (`open` is one on a <details> alone, given a signal; else HTML's attribute)
  const isUi = (k: string) => UI.has(k) || (k === "open" && tag === "details");
  // a component's value: what the element stands for in its signal, not its attribute (a combobox's alone
  // is the input's; a field's with a tip or a context menu only, the field's)
  const valued = Object.keys(props).some((k) => isUi(k) && k !== "combobox" && k !== "listbox" && (props[k] as { peek?: unknown } | null)?.peek !== undefined && !(BESIDE.has(k) && ownsValue(tag, props.name != null)));
  for (const k of Object.keys(props)) {
    if (SKIP.has(k) || ((k.charCodeAt(0) | 32) === 111 && (k.charCodeAt(1) | 32) === 110) /* on…, any case (HTML reads ONCLICK as onclick) */ || !named(k)) continue;
    // a default is the attribute HTML has for it (as the compiler writes it); the value itself wins
    const name = k === "defaultValue" ? "value" : k === "defaultChecked" ? "checked" : k;
    if (name !== k && props[name] != null) continue;
    // a component's attribute: its state's HTML given a signal; any other value is the component's own prop, not
    // written (in the browser, not enumerable: see the compiler's uiRef); `popover` a string is HTML's
    const signal = (props[k] as { peek?: unknown } | null)?.peek !== undefined;
    if (k === "value" && valued) continue;
    if (k === "class") s += $scls(props[k]);
    else if ((isUi(k) || k === "popover") && signal) {
      const ui = $sui(k, props[k], props.value, typed, props.id != null, props.tabindex != null || props.tabIndex != null, props["data-popover"] === "manual");
      typed ||= ui.startsWith(' type="button"');
      s += ui;
    } else if (!UI.has(k)) s += $sa(name, props[k]);
  }
  return s;
}

/** Text of a CSS property value (numbers as written: fk sets them as strings). */
function css(v: Record<string, unknown>): string {
  let s = "";
  for (const k of Object.keys(v)) {
    const x = readThrough(v[k]);
    if (x == null || x === false || x === "") continue;
    const name = cssName(k);
    const t = String(x);
    // one that says more than its own property (from data, perhaps): left out, as the browser's `style[k] = x` does
    if (name === "" || !(typeof x === "number" || CSS_PLAIN.test(t) || ownValue(t, k.length > 2 && k.startsWith("--")))) {
      if (process.env.NODE_ENV !== "production")
        console.warn(`fk: style's ${JSON.stringify(k)}: ${JSON.stringify(t)} is not one CSS property and its value: left out of the HTML. Write each property as its own key, with no ; or !important, and close the value's quotes and brackets`);
      continue;
    }
    s += (s === "" ? "" : ";") + name + ":" + t;
  }
  return s;
}

/** Most values: nothing in them that could end the property (`red`, `1px solid`, `var(--x)`), so no more to look at. */
const CSS_PLAIN = /^[^;!"'()[\]{}\\*]*(?:\([^;!"'()[\]{}\\*]*\)[^;!"'()[\]{}\\*]*)*$/;
/**
 * The others' tokens, as CSS reads them: a string, a comment, a whole `url(…)`
 * (its text is no CSS: `url(data:…;utf8,…)`), a name with the `(` it calls, or
 * one character (so is the start of a string or a comment not closed).
 */
const CSS_TOKEN = (() => {
  const string = String.raw`"(?:[^"\\\n\r\f]|\\(?:\r\n|[^]))*"|'(?:[^'\\\n\r\f]|\\(?:\r\n|[^]))*'`;
  const space = String.raw`[ \t\n\r\f]`;
  const url = String.raw`url\(${space}*(?:(?:${string}|(?:[^"'()\\\0-\x20\x7f]|\\[^\n\r\f])+)${space}*)?\)`;
  const name = String.raw`[#@]?(?:[-\w\0\x80-\uffff]|\\(?:[\da-f]{1,6}(?:\r\n|${space})?|[^\n\r\f]))+\(?`;
  return new RegExp(String.raw`${string}|/\*[^]*?\*/|${url}|${name}|[^]`, "gi");
})();

/**
 * Whether a value stays its property's own, written in a style attribute: a
 * `;` or a `!` only in a string, a url() or brackets, and each of those
 * closed. `{…}` is for a custom property: after another's, CSS starts a new one.
 */
function ownValue(value: string, custom: boolean): boolean {
  /** what closes each open bracket */
  const open: string[] = [];
  let last = "";
  for (const [t] of value.matchAll(CSS_TOKEN)) {
    // a comment not closed
    if (t === "*" && last === "/") return false;
    last = t;
    if (t.length > 1) {
      if (!t.endsWith("(")) continue;
      // a url() that is none or not closed, or a name browsers may read as url (`\75rl(`)
      if (/^url\($|[\\\0\x80-\uffff]/i.test(t)) return false;
      open.push(")");
    } else if (t === "(") open.push(")");
    else if (t === "[") open.push("]");
    else if (t === "{") {
      if (!custom && open.length === 0) return false;
      open.push("}");
    } else if (t === ")" || t === "]" || t === "}") {
      if (open.pop() !== t) return false;
    } else if (t === '"' || t === "'" || t === "\\" || ((t === ";" || t === "!") && open.length === 0)) return false;
  }
  return open.length === 0;
}

/**
 * A property's CSS name: a camelCase key as the browser's `style[key]` reads
 * it (`fontSize` is font-size, `WebkitLineClamp` and `webkitLineClamp` -webkit-line-clamp,
 * `msFlex` -ms-flex, `cssFloat` float); one with a `-` (`--x`, `font-size`) as written.
 * "" for a key that is no name (from data: `color:red;position`), or no property (see cssKey).
 */
function cssName(k: string): string {
  let name = cssNames.get(k);
  if (name === undefined) {
    name = !cssKey(k) || !/^[-\w\x80-\uffff]+$/.test(k)
      ? ""
      : k.includes("-")
        ? k
        : k === "cssFloat"
          ? "float"
          : // (a vendor's in lowercase too, as style takes it: webkitLineClamp, mozAppearance)
            (/^(webkit|moz|ms)[A-Z]/.test(k) ? "-" : "") + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    // (an app's keys are few; keys from data do not fill the memory)
    if (cssNames.size < 1000) cssNames.set(k, name);
  }
  return name;
}
/** The names already read, by key: the same few for every element. */
const cssNames = new Map<string, string>();

// ---------------------------------------------------------------------------
// Compiled templates (the compiler's SSR mode)
// ---------------------------------------------------------------------------

export function $tpl(clone: (values: Values | null) => string, _wire: null, values: Values | null) {
  return new FkTemplate(clone, null, values);
}

/** A compiled `{a ? <X /> : <Y />}` (see $if in ../dom.ts): rendered once, so just the branch. */
export function $if(test: () => unknown, yes: () => unknown, no?: () => unknown): () => unknown {
  return () => {
    const v = test();
    return v ? yes() : no === undefined ? v : no();
  };
}

export function $c(type: AnyComponent, props: Record<string, unknown>): FkElement {
  return new FkElement(type, props);
}

/**
 * readThrough for an attribute, or content (no name): a server function is a form's action, its URL written;
 * anywhere else, an error (it is never called for its value: #490).
 */
function valueOf(v: unknown, name?: string): unknown {
  for (;;) {
    if (typeof v === "function") {
      const { url } = v as { url?: string };
      if (url === undefined) v = v();
      else if (name !== undefined && /^(?:form)?action$/i.test(name)) return url;
      else throw new Error(`a server function (${decodeURIComponent(url.slice(url.lastIndexOf("/") + 1))}) ${name === undefined ? "as an element's content" : `in the attribute ${name}`}: fk expected a value, and does not call it for one. A form's action takes it (action={fn}); its URL is fn.url; what it gives comes from calling it, in an event or a load`);
    } else if (isSignal(v)) v = v.value;
    else return v;
  }
}

/** An attribute: ` name="value"`, ` name` for true, nothing for null, undefined or false. */
export function $sa(name: string, value: unknown): string {
  let v = valueOf(value, name);
  if (name === "style" && v !== null && typeof v === "object") v = css(v as Record<string, unknown>);
  if (typeof v === "boolean") v = enumerated(name, v) ?? v;
  if (v == null || v === false) return "";
  if (v === true) return " " + name + '=""';
  // the text written checked, whatever the value (an array, a URL object: what it says)
  const t = String(v);
  if (scriptUrl(name, t)) {
    if (process.env.NODE_ENV !== "production") console.warn(scriptUrlWarning(name, t));
    return "";
  }
  return " " + name + '="' + escAttr(BASE !== "" && URL_ATTRS.has(name) ? baseUrl(BASE, name, t) : t) + '"';
}

/**
 * A `<select value>`'s options, the one with that value marked `selected`
 * (HTML has no value on a select: what it shows is its selected option). An
 * option's value is its value attribute, else its text, as browsers read it.
 * With none given it is the option of "" ("Choose a plan": a disabled one, the
 * browser would pass over), unless the app wrote another `selected`; `has`: a
 * spread with no `value` in it says nothing of it.
 */
export function $ssel(value: unknown, options: string, has = true): string {
  let v = readThrough(value);
  if (v == null) {
    if (!has || /<option(?:\s[^\s=>]+(?:="[^"]*")?)*?\sselected(?=[\s=>])/.test(options)) return options;
    v = "";
  }
  const attr = escAttr(String(v));
  const text = String(v).replace(/\s+/g, " ").trim();
  let found = false;
  return options.replace(/<option\b([^>]*)>([^<]*(?:<!--[^>]*-->[^<]*)*)/g, (_, a: string, inner: string) => {
    const m = /\svalue="([^"]*)"/.exec(a);
    const own = !found && (m !== null ? m[1] === attr : unescText(inner.replace(/<!--[^>]*-->/g, "")).replace(/\s+/g, " ").trim() === text);
    if (own) found = true;
    // (another option written `selected` is not: the value wins, as in the browser)
    const rest = a.replace(/\sselected(="")?(?=\s|$)/, "");
    return `<option${rest}${own ? ' selected=""' : ""}>${inner}`;
  });
}

const unescText = (s: string) => (s.includes("&") ? s.replace(/&(amp|lt|gt|#13);/g, (_, e: string) => (e === "amp" ? "&" : e === "lt" ? "<" : e === "gt" ? ">" : "\r")) : s);

/** The deploy base (fk build --base: "/repo"), as the browser reads it; "" without one. */
const BASE: string = process.env.FK_BASE ?? "";

/** `class`: a string, or an object whose keys with a truthy value are the classes (`{ active: on.value }`). */
export function $scls(cls: unknown): string {
  const c = readThrough(cls);
  let s = "";
  if (c !== null && typeof c === "object") {
    for (const k of Object.keys(c)) if (readThrough((c as Record<string, unknown>)[k])) s += (s === "" ? "" : " ") + k;
  } else if (c != null && c !== false) s = String(c);
  return s === "" ? "" : ' class="' + escAttr(s) + '"';
}

/** A hole among static siblings: its content between markers (a live value is the region itself). */
export function $sh(value: unknown, to?: Place): string {
  return "<!--[-->" + $sc(value, to) + "<!---->";
}

/** An element's only child (`to`: where it is, when the template says it). */
export const $sc = (value: unknown, to?: Place): string => (to === undefined ? content(value) : within(to, () => content(value)));

/** A text-only tag's content (`<title>`, `<style>`, `<textarea>`). */
export function $st(value: unknown): string {
  const v = readThrough(value);
  return v == null || v === false ? "" : escText(String(v));
}

/**
 * A `<style>`'s (or a `<script>`'s) text: raw text, which the browser does
 * not decode (an `&gt;` stays `&gt;`, a CSS selector `a>b` broken), so
 * written as it is; only its closing tag cannot be in it (`</style` is
 * `<\/style`, no end of the element: the rest of the page stays the page),
 * nor, in a script, `<!--` or `<script` (`\u003c!--`). In an `<svg>` or a
 * `<math>` it is not raw: tags and entities are read there, so it is escaped.
 */
export function $srt(value: unknown, to?: Place): string {
  const v = readThrough(value);
  return v == null || v === false ? "" : rawText(String(v), false, to);
}
/**
 * What cannot be in a style's or a script's text: its own closing tag, nor that of an element the browser reads as text
 * with all that is in it (a `<noscript>`, scripts on): there the `<style>` is no element, and `</noscript>` in its CSS
 * would end the `<noscript>`, with the page's markup after it (#632).
 */
const RAW_ENDS = /<\/(style|script|noscript|noembed|noframes|iframe|xmp|textarea)/gi;
// (and in a script, no `<!--` or `<script`: they put the parser in the script's escaped state, where its own
// `</script>` no longer ends it; `\u003c` is a `<` in a JSON or a JS string all the same)
const rawText = (s: string, script = false, to: Place = place) => {
  if (placed(to) !== 0) return escText(s);
  if (!s.includes("<")) return s;
  s = s.replace(RAW_ENDS, "<\\/$1");
  return script ? s.replace(/<(?=!--|script)/gi, "\\u003c") : s;
};

/** A raw property that fills the element (`innerHTML`). */
export function $sraw(value: unknown): string {
  const v = readThrough(value);
  if (v == null) return "";
  // (fk dev looks at how the page's elements are nested: what is in here is the app's to write, see src/dev/nesting.ts)
  if (process.env.NODE_ENV !== "production") (globalThis as { [k: symbol]: ((html: string) => void) | undefined })[Symbol.for("fk.devRaw")]?.(String(v));
  return String(v);
}

/** A spread on a compiled element: its attributes (a select's value is not one: see $ssel). */
export function $ss(props: Record<string, unknown> | null | undefined, tag: string): string {
  props = withoutMarkup(props);
  return attrs(tag === "select" && props != null && props.value !== undefined ? { ...props, value: undefined } : props, tag);
}

/** A spread's children, when the JSX gives the element none. */
export function $ssc(tag: string, props: Record<string, unknown> | null | undefined, to?: Place): string {
  const own = withoutMarkup(props, true);
  return own == null ? "" : to === undefined ? childrenOf(tag, own) : within(to, () => childrenOf(tag, own));
}

/** A pre's or a textarea's content: one more line feed before a first one, which the HTML parser drops. */
export const $slf = (html: string): string => (html.charCodeAt(0) === 10 ? "\n" + html : html);

/**
 * A spread's props without those that write markup as it is (innerHTML,
 * srcdoc): written in the JSX, never from data. (Each spread is read twice,
 * for its attributes and its children: `quiet`, the second, warns of none.)
 */
function withoutMarkup(props: Record<string, unknown> | null | undefined, quiet?: true): Record<string, unknown> | null | undefined {
  if (props == null || !Object.keys(props).some((k) => isMarkup(k) && props[k] != null)) return props;
  // (a key of data's own, defined: a "__proto__" one from JSON.parse is a property, never out's prototype)
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(props))
    if (!isMarkup(k)) Object.defineProperty(out, k, { value: props[k], enumerable: true, writable: true, configurable: true });
    else if (process.env.NODE_ENV !== "production" && quiet === undefined) console.warn(markupWarning(k));
  return out;
}

// The client's helpers, for code compiled for the browser: not on the server.
const clientOnly = (name: string) => () => {
  throw new Error(`fk: ${name} runs in the browser; build the server with the fk plugin's ssr option`);
};
export const $template = clientOnly("$template");
export const $prop = clientOnly("$prop");
export const $insert = clientOnly("$insert");
export const $class = clientOnly("$class");
export const $classes = clientOnly("$classes");

/** An element made by code that makes its own (fk/virtual's rows, see $el): its props, written by markup(). */
class ServerElement {
  declare readonly tag: string;
  declare readonly props: Record<string, unknown>;
  constructor(tag: string) {
    this.tag = tag;
    this.props = {};
  }
  addEventListener() {}
}

export function $el(tag: string): ServerElement {
  return new ServerElement(tag);
}

export function $attr(el: ServerElement, name: string, value: unknown) {
  el.props[name] = value;
}

export function $child(el: ServerElement, c: unknown) {
  el.props.children = c;
}

export function textAt(): never {
  throw new Error("fk: textAt runs in the browser; build the server with the fk plugin's ssr option");
}
export const $property = clientOnly("$property");
export const $spread = clientOnly("$spread");
export function $on() {}
export function $listen() {}
export function $ref() {}
export function $delegate() {}
export function $m(n: unknown) {
  return n;
}
export function sinkToRegion() {}

export function $merge(...sources: unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const s of sources) if (s != null) copyProps(out, s as Record<PropertyKey, unknown>, null);
  return out;
}

export function $rest(props: Record<string, unknown>, used: string[]): Record<string, unknown> {
  return copyProps({}, props, used);
}

// (the browser's the same, in dom.ts: kept apart, see there)
function copyProps(out: Record<string, unknown>, s: Record<PropertyKey, unknown>, skip: string[] | null) {
  const store = s[RAW] !== undefined;
  for (const k of Object.keys(s)) {
    if (skip !== null && skip.includes(k)) continue;
    const d = Object.getOwnPropertyDescriptor(s, k)!;
    Object.defineProperty(
      out,
      k,
      store || d.get !== undefined
        ? { get: () => s[k], enumerable: true, configurable: true }
        : { value: d.value, writable: true, enumerable: true, configurable: true },
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// High-level API
// ---------------------------------------------------------------------------

/** Renders into markup right away (Providers, boundaries): what `resolve()` gives in the browser. */
export function resolve(value: unknown): Markup {
  return new Markup(markup(value));
}

/** A component's children for resolve(), as the browser's (src/dom.ts) reads them: live ones a region, its marks written. */
const kidsOf = (props: { children?: unknown }): unknown =>
  Object.getOwnPropertyDescriptor(props, "children")?.get === undefined ? props.children : () => props.children;

/** On the server, nothing is mounted: `onMount` never runs. */
export function onMount(_fn: () => void): void {}

export function insert(): never {
  throw new Error("fk: insert() runs in the browser; on the server, use renderToString from fk/server");
}

/**
 * A value passed down without props: `const Theme = context("light")`;
 * `<Theme value="dark">…</Theme>` gives it to what is inside, and
 * `Theme.value` reads the nearest one around (else the default).
 */
export function context<T>(defaultValue: T): Context<T> {
  const c = ((props: { value: T; children?: any }) => runWithContext(c, props.value, () => resolve(kidsOf(props)))) as Context<T>;
  (c as { id: symbol }).id = Symbol("fk.context");
  (c as { defaultValue: T }).defaultValue = defaultValue;
  Object.defineProperty(c, "value", { get: () => readContext(c) });
  return c;
}

// ---------------------------------------------------------------------------
// Control flow: the markup the browser's components make, read once
// ---------------------------------------------------------------------------

// Switch, Dynamic and ErrorBoundary are regions in the browser: they return
// a function, which markup() writes between region markers.

export function Match<T>(_props: { when: Reactive<T>; children?: any }): null {
  return null;
}

function collectCases(c: unknown, out: Record<string, unknown>[]) {
  if (Array.isArray(c)) for (let i = 0; i < c.length; i++) collectCases(c[i], out);
  else if (c instanceof FkElement) {
    if (c.type === Match) out.push(c.props);
    else if (c.type === Fragment) collectCases(c.props.children, out);
  }
}

export function Switch(props: { fallback?: any; children?: any }) {
  const cases: Record<string, unknown>[] = [];
  collectCases(prop(props, "children"), cases);
  return () => {
    for (const c of cases) {
      const v = access(prop(c, "when"));
      if (!v) continue;
      const k = plainChildren(c);
      return typeof k === "function" && k.length > 0 ? untrack(() => (k as (v: unknown) => unknown)(v)) : prop(c, "children");
    }
    return prop(props, "fallback") ?? null;
  };
}

export function Dynamic<P extends Record<string, unknown>>(props: P & { component: AnyComponent | string | ReadonlySignal<AnyComponent | string | null | undefined> | null | undefined }) {
  const rest = $rest(props, ["component"]);
  return () => {
    const c = props.component;
    const t = isSignal(c) ? c.value : c;
    if (t == null) return null;
    if (typeof t !== "string") return new FkElement(t, rest);
    const script = dynamicScript(t);
    if (script !== null) throw script;
    // its props are a spread's (from data, maybe): no markup as it is, as in the browser's (see $spread)
    return new Markup(element(t, withoutMarkup(rest)!, false));
  };
}

/** A Portal renders in the browser only (its target is not part of the page's markup). */
export function Portal(_props: { mount?: unknown; children?: any }): null {
  return null;
}

/** How many resources and Suspenses have been made where this renders, as hydration counts them (see shared in ../resource.ts). */
type Places = [n: number, kids: number];
function places(): Places {
  const b = readContext(SuspenseContext);
  return b !== null ? [b.n, b.kids] : [shared.i, shared.k];
}
function goTo([n, kids]: Places) {
  const b = readContext(SuspenseContext);
  if (b !== null) [b.n, b.kids] = [n, kids];
  else [shared.i, shared.k] = [n, kids];
}
/** Places no pass gave: what failed may have left values at those that follow it (loaded before it failed). */
const past = ([n, kids]: Places, by: number): Places => [n + by, kids + by];
const APART = 1e6;

export function ErrorBoundary(props: { fallback: any; children?: any }) {
  // `own`: the places of what its fallback makes, `next`: of what comes after the boundary (null: as they come)
  const show = (e: unknown, own: Places, next: Places | null) => {
    const f = props.fallback;
    const fallback = () => (typeof f === "function" && f.length > 0 ? untrack(() => f(e, () => {})) : f);
    const failed = shared.failed;
    const loads = failed?.["!"] as Map<unknown, unknown> | undefined;
    if (loads === undefined || !loads.has(e)) return fallback();
    // a route's load failed (any other error may be the server's alone: the browser runs the content): the browser
    // takes the fallback over as it is, and runs none of the content (see caughtThere in ../dom.ts)
    const first = loads.get(e);
    if (next === null) {
      next = past(own, 2 * APART);
      goTo((own = past(own, APART)));
    }
    try {
      const html = new Markup(`<!--!,${own},${next}-->${markup(fallback())}`);
      goTo(next);
      // shown: for the log (what goes on to the error page, or fails the page, is logged there)
      ((failed!["!!"] ??= new Set()) as Set<unknown>).add(first);
      return html;
    } catch (x) {
      // its fallback failed too: the same for the ErrorBoundary around this one
      loads.set(x, first);
      throw x;
    }
  };
  return () => {
    let owner: Owner | null = null;
    // streamed: the boundaries inside it sent later fail into it (see Catcher)
    const later = streaming.later;
    const outer = getOwner();
    const c: Catcher | null =
      later !== null ? { id: String(++catchers), used: false, shown: false, up: readContext(CatchContext), fallback: (e) => markup(runWithOwner(outer, () => showLate(e))) } : null;
    const before = later?.length ?? 0;
    const restore = collectedNow();
    let left: Places = [0, 0];
    /** Its content is sent and fails: what follows the boundary has its places already (`left`). */
    const showLate = (e: unknown) => {
      // what the fallback loads is waited for with it, not with the Suspense around, written since
      const b = readContext(SuspenseContext);
      if (b !== null) b.wait = shared.wait;
      // (apart from those of a boundary inside it that ends where it does, whose fallback failed)
      let by = APART / 2;
      for (let u = c!.up; u !== null; u = u.up) by += 1e3;
      const own = past(left, by);
      goTo(own);
      return show(e, own, left);
    };
    try {
      const html = createRoot(() => {
        owner = getOwner();
        return runWithContext(CatchContext, c, () => resolve(kidsOf(props)));
      }, outer);
      left = places();
      // between comments that name it when a boundary inside it comes later: what fails then takes its place
      if (c === null || later!.length === before) return html;
      streaming.marked = true;
      return new Markup(`<!--fk-e${c.id}-->${html.html}<!--/fk-e${c.id}-->`);
    } catch (e) {
      void owner;
      if (c !== null) c.shown = true;
      // a Response thrown (a load's redirect) is the page's answer, not an error to show
      if (e instanceof Response) throw e;
      // before the fallback renders: its own tags and status stay
      const at = places();
      restore();
      return show(e, at, null);
    }
  };
}

/**
 * Streamed, an ErrorBoundary around Suspense boundaries sent later: what one
 * of them throws once its data is there shows the ErrorBoundary's fallback in
 * its place (as a page written at once has it), once.
 */
export interface Catcher {
  id: string;
  used: boolean;
  /** its fallback is in what was written at once: a boundary of its content, still loading, is not on the page */
  shown: boolean;
  /** the one around it, which shows what its fallback throws */
  up: Catcher | null;
  fallback: (e: unknown) => string;
}
const CatchContext: ContextKey<Catcher | null> = { id: /* @__PURE__ */ Symbol("fk.catch"), defaultValue: null };
let catchers = 0;

/**
 * The boundaries a streamed page sends later (see renderToStream), or null
 * when the page is written at once (renderToString waits for everything).
 */
export const streaming: { later: Later[] | null; marked: boolean } = { later: null, marked: false };

/** A Suspense whose content a streamed page sends when its loads end. */
export interface Later {
  id: string;
  /** what it waits for */
  wait: Promise<unknown>[];
  /** the ErrorBoundary around it, which shows what it throws then */
  catcher: Catcher | null;
  /** renders its content again (where it is in the page: its owner, its context), with the boundaries inside it still waiting */
  render: () => { html: string; wait: Promise<unknown>[]; inside: Later[]; head: HeadTags };
}

/**
 * Suspense: its content between its four bounds (the empty nodes the
 * browser keeps). Written at once, the page has waited for its resources
 * (renderToString); streamed, a boundary still waiting writes its fallback,
 * between comments that name it, and its content comes later in the stream
 * (renderToStream), put in the fallback's place before the page hydrates.
 */
export function Suspense(props: { fallback?: any; children?: any }) {
  const parent = readContext(SuspenseContext);
  const at = boundary(parent);
  const later = streaming.later;
  const render = () => {
    const b = { ...at, count: signal(0), n: 0, kids: 0, wait: later !== null ? ([] as Promise<unknown>[]) : (parent?.wait ?? shared.wait) };
    // the boundaries inside it that wait: its own (sent after it, or dropped
    // with its content if it is the one that waits)
    const inside: Later[] = [];
    const prev = streaming.later;
    streaming.later = later !== null ? inside : null;
    // its head tags too: the page's once its content is there
    const outer = collected.head;
    const head: HeadTags = (collected.head = new Map());
    try {
      const html = runWithContext(SuspenseContext, b, () => markup(kidsOf(props)));
      return { html, wait: later !== null ? b.wait! : [], inside, head };
    } catch (e) {
      // streamed, waiting for its data: content that failed for the lack of it
      // is rendered again when the data is there (the fallback meanwhile)
      if (later === null || b.wait!.length === 0) throw e;
      return { html: "", wait: b.wait!, inside, head };
    } finally {
      streaming.later = prev;
      collected.head = outer;
    }
  };
  const first = render();
  const page = collected.head;
  const keep = (h: HeadTags) => {
    if (page !== null) for (const [k, v] of h) page.set(k, v);
  };
  if (later === null) {
    keep(first.head);
    return new Markup(EMPTY + EMPTY + first.html + EMPTY + EMPTY);
  }
  if (first.wait.length === 0) {
    keep(first.head);
    later.push(...first.inside);
    return new Markup(EMPTY + EMPTY + first.html + EMPTY + EMPTY);
  }
  const owner = getOwner();
  later.push({ id: at.id, wait: first.wait, catcher: readContext(CatchContext), render: () => runWithOwner(owner, render) });
  return new Markup(EMPTY + EMPTY + "<!--fk-b" + at.id + "-->" + markup(props.fallback) + "<!--/fk-b" + at.id + "-->" + EMPTY + EMPTY);
}

/** Lists: the rows, then the list's end (an empty node on the client). */
function rows<T>(items: readonly T[] | null | undefined, fallback: unknown, each: (item: T, i: number) => unknown): Markup {
  let html = "";
  if (items == null || items.length === 0) {
    const f = fallback;
    if (f != null) html = EMPTY + markup(f);
  } else
    for (let i = 0; i < items.length; i++) {
      // a row that renders nothing holds its place with an empty node
      const s = markup(each(items[i]!, i));
      html += s === "" ? EMPTY : s;
    }
  return new Markup(html + EMPTY);
}

export function For<T>(props: { each: Reactive<readonly T[] | null | undefined>; fallback?: any; by?: ((item: T) => unknown) | "index"; children: (item: any, index: any) => any }): Markup {
  const by = prop(props, "by");
  if (by === "index") return Index(props);
  const row = prop(props, "children");
  const items = access(prop(props, "each"));
  return rows(items, prop(props, "fallback"), (item, i) => untrack(() => row(by !== undefined ? signal(item) : item, signal(i))));
}

export function Index<T>(props: { each: Reactive<readonly T[] | null | undefined>; fallback?: any; children: (item: ReadonlySignal<T>, index: number) => any }): Markup {
  return indexRows(props);
}
/** The index list (`<For by="index">`, compiled to it): `$Index`. */
export { Index as $Index };
function indexRows<T>(props: { each: Reactive<readonly T[] | null | undefined>; fallback?: any; children: (item: ReadonlySignal<T>, index: number) => any }): Markup {
  const row = prop(props, "children");
  const items = access(prop(props, "each"));
  return rows(items, prop(props, "fallback"), (item, i) => untrack(() => row(signal(item), i)));
}

// ---------------------------------------------------------------------------
// lazy: loaded before the page is written (renderToString waits for it)
// ---------------------------------------------------------------------------

export function lazy<T extends AnyComponent>(load: () => PromiseLike<T | { default: T }>): T & { preload(): Promise<T> } {
  let comp: T | undefined;
  let promise: Promise<T> | undefined;
  const preload = () =>
    (promise ??= Promise.resolve(load()).then((m) => {
      const c = typeof m === "function" ? m : m?.default;
      if (typeof c !== "function") throw new Error(`fk: lazy() expected a component as the module's default export, and found ${m === null || typeof m !== "object" ? typeof m : "default" in m ? `a default export that is ${typeof c}` : "no default export"}: add \`export default\` to the component, or pick it, \`lazy(() => import("./x").then((m) => m.Name))\``);
      return (comp = c as T);
    }));
  const Lazy = (props: Record<string, unknown>) => {
    // a region in the browser (it may hydrate before its module is there)
    // the page (or its boundary, streaming) waits for it
    if (comp === undefined) (readContext(SuspenseContext)?.wait ?? shared.wait)?.push(preload().catch(() => {}));
    return () => (comp === undefined ? null : new FkElement(comp, props));
  };
  (Lazy as typeof Lazy & { preload?: typeof preload }).preload = preload;
  return Lazy as unknown as T & { preload(): Promise<T> };
}

/** Mounting is the browser's: on the server, renderToString (fk/server) writes the page. */
export function render(_code: unknown, _container: unknown): never {
  throw new Error("fk: render() mounts in the browser; on the server, use renderToString from fk/server");
}

/** The browser hydrates; on the server there is nothing to hydrate. */
export function hydrate(_code: unknown, _container: unknown): never {
  throw new Error("fk: hydrate() runs in the browser: on the server, render the page with renderToResponse from fk/server, and call hydrate() in the client's script");
}

// ---------------------------------------------------------------------------
// The head's tags and the status (src/head.ts is the browser's side)
// ---------------------------------------------------------------------------

/** The head's tags by key, in the order written: one without a key has a symbol, its own in every Map (a Suspense's is put in the page's). */
export type HeadTags = Map<string | symbol, string>;

/** What a render collects: the head's tags by key, the `<html>` element's attributes, the status, and the components' ids (fk/server sets and reads it around each render). */
export const collected: { head: HeadTags | null; html: Map<string, string | null> | null; status: number; ids: UiIds | null } = {
  head: null,
  html: null,
  status: 200,
  ids: null,
};

/**
 * What is collected so far, given back by the function returned: an
 * ErrorBoundary's content that failed leaves no tag, attribute or status, and
 * those it replaced return. The same Maps, filled again: the page and the
 * Suspense around hold them. (The ids go on: a number is never given twice.)
 */
function collectedNow(): () => void {
  const { head, html, status } = collected;
  const tags = new Map(head);
  const attributes = new Map(html);
  return () => {
    head?.clear();
    for (const [k, v] of tags) head!.set(k, v);
    html?.clear();
    for (const [k, v] of attributes) html!.set(k, v);
    collected.status = status;
  };
}

/** A head tag, written for the page's head (the latest rendered for a key wins). */
function headTag(tag: string, props: Record<string, unknown>): null {
  const h = collected.head;
  if (h === null) return null;
  const key = keyOf(tag, props);
  let s: string;
  // (its key too: the browser tells it from the page's own)
  if (tag === "title") s = `<title data-fk="title">${escText(text(props.children))}</title>`;
  else {
    // its key, for a streamed boundary's script to find it in the head (none: empty, for the browser to know it as fk's)
    s = key !== null ? `<${tag} data-fk="${escAttr(key)}"` : `<${tag} data-fk`;
    for (const k of headAttrs(props)) {
      let v = read(props[k]);
      if (typeof v === "boolean") v = enumerated(k, v) ?? v;
      if (v == null || v === false || (v !== true && scriptUrl(k, String(v)))) continue;
      s += v === true ? ` ${k}` : ` ${k}="${escAttr(BASE !== "" && URL_ATTRS.has(k) ? baseUrl(BASE, k, String(v)) : String(v))}"`;
    }
    s += ">";
  }
  h.set(key ?? Symbol(), s);
  return null;
}

/** `<html lang="en" />`: the document's attributes, written on its `<html>` (null: one left off). */
export function $Html(props: Record<string, unknown>): null {
  htmlOnly(props);
  const h = collected.html;
  if (h === null) return null;
  for (const k of headAttrs(props)) {
    let v = read(props[k]);
    if (typeof v === "boolean") v = enumerated(k, v) ?? v;
    h.set(k, v == null || v === false ? null : v === true ? "" : String(v));
  }
  return null;
}

/** `<title>`: the document's, or inside an `<svg>` (a component's, `<Icon><title>…`) an SVG element's own, its tooltip. */
export const $Title = (p: Record<string, unknown>): Markup | null => (place === 1 ? new Markup(`<title>${escText(text(p.children))}</title>`) : headTag("title", p));
export const $Meta = (p: Record<string, unknown>) => headTag("meta", p);
export const $Link = (p: Record<string, unknown>) => headTag("link", p);

/** The response's status (renderToResponse answers with it). */
export function Status(props: { code: number }): null {
  collected.status = props.code;
  return null;
}

/** Per signal, and per value that is an object: a number for the ids the server gives (see uiId), counted per page. */
export type UiIds = { of: WeakMap<object, number>; n: number };
const outside: UiIds = { of: new WeakMap(), n: 0 };
const numberOf = (o: object) => {
  const ids = collected.ids ?? outside;
  return ids.of.get(o) ?? (ids.of.set(o, ++ids.n), ids.n);
};
/**
 * The id the server gives a tab (`t`) or its panel (`p`): `fk-s<signal>-<value>`, the same for both
 * sides wherever each is written, and never one the browser gives (`fk-<n>`, see src/components/shared.ts).
 * Half an emoji (a text cut with `slice`), which has no encoding, is written by its number (#618).
 */
export const uiId = (s: unknown, value: unknown, tab: boolean) =>
  `fk-s${typeof s === "object" && s !== null ? numberOf(s) : 0}-${typeof value === "object" && value !== null ? `o${numberOf(value)}` : escAttr(encodeURIComponent(String(value).replace(/[\p{Cs}\ufffd]/gu, (c) => `\ufffd${c.charCodeAt(0).toString(16)}`)))}-${tab ? "t" : "p"}`;

/**
 * A component's attribute (compiled; src/components/): the HTML of its state
 * as the browser will set it, so a page shows it before it hydrates (a tab
 * selected, the other panels hidden). `typed`: false for a <button> with no
 * type, which gets `type="button"` (it submits no form). `id`: whether the
 * element has its own.
 */
export function $sui(name: string, s: unknown, value: unknown, typed: boolean, id = false, tabbed = false, manual = false): string {
  const v = typeof s === "object" && s !== null ? (s as { value: unknown }).value : s;
  const on = value === undefined ? !!v : Array.isArray(v) ? v.includes(value) : v === value;
  const type = typed ? "" : ' type="button"';
  if (name === "popover") return typeof s === "object" && s !== null ? (manual ? ' popover="manual"' : ' popover=""') : $sa("popover", s);
  // a tab and its panel tied by ids made from the signal and the value, so each names the other before
  // either is written (one with its own id: the browser ties them again as it hydrates)
  if (name === "tab" || name === "tabpanel") {
    const tab = name === "tab";
    const own = id ? "" : ` id="${uiId(s, value, tab)}"`;
    const other = ` ${tab ? "aria-controls" : "aria-labelledby"}="${uiId(s, value, !tab)}"`;
    return tab ? `${type} role="tab" aria-selected="${on}" tabindex="${on ? 0 : -1}"${own}${other}` : ` role="tabpanel"${tabbed ? "" : ' tabindex="0"'}${on ? "" : " hidden"}${own}${other}`;
  }
  if (name === "toggle") return `${type} aria-pressed="${on}"`;
  if (name === "option") return ` role="option" aria-selected="${on}"`;
  if (name === "combobox") return ' role="combobox" aria-autocomplete="list"';
  if (name === "listbox") return ` role="listbox"${tabbed ? "" : ' tabindex="0"'}`;
  if (name === "menu") return ` role="menu" popover="${manual ? "manual" : ""}"`;
  if (name === "tooltip") return ' role="tooltip" popover="hint"';
  // (marked: the reader may close it before the script runs, see $open)
  if (name === "open") return on ? " open data-fk" : "";
  return name === "opens" || name === "closes" ? type : "";
}
