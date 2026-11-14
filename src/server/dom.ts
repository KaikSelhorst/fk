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
  useContext,
  type Context,
  type Owner,
  type ReadonlySignal,
  type Reactive,
} from "../reactive";
import { attrs as headAttrs, keyOf, read, text } from "../head";
import { boundary, shared, SuspenseContext } from "../resource";
import { serverMode } from "../reactive";

serverMode();

const RAW = Symbol.for("fk.raw");

export type Component<P = {}> = (props: P) => any;

export class FkElement {
  declare readonly type: string | Component<any>;
  declare readonly props: Record<string, any>;
  constructor(type: string | Component<any>, props: Record<string, any>) {
    this.type = type;
    this.props = props;
  }
}

type Values = (i: number) => any;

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

export function h(type: string | Component<any>, props?: Record<string, any> | null, ...children: any[]): FkElement {
  const p = props ? { ...props } : {};
  if (children.length) p.children = children.length === 1 ? children[0] : children;
  return new FkElement(type, p);
}

export function useElements(): void {}

let hotWrap: ((type: Component<any>, props: any) => () => unknown) | null = null;
export function useHot(wrap: (type: Component<any>, props: any) => () => unknown): void {
  hotWrap = wrap;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** an empty text node, which the client keeps (see the header) */
const EMPTY = "<!--$-->";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escText = (s: string) => (/[&<>]/.test(s) ? s.replace(/[&<>]/g, (c) => ESC[c]!) : s);
const escAttr = (s: string) => (/[&"<]/.test(s) ? s.replace(/[&"<]/g, (c) => ESC[c]!) : s);

const reactive = (v: unknown) => typeof v === "function" || isSignal(v);

function unwrap(v: unknown): unknown {
  for (;;) {
    if (typeof v === "function") v = v();
    else if (isSignal(v)) v = v.value;
    else return v;
  }
}

/** The markup of any renderable value, as insert() would render it in the browser. */
export function markup(value: any): string {
  if (value == null || value === true || value === false) return "";
  if (value instanceof FkTemplate) return value.clone(value.values);
  if (value instanceof Markup) return value.html;
  if (value instanceof ServerElement) return element(value.tag, value.props, false);
  if (value instanceof FkElement) {
    const t = value.type;
    // in development, a hot component is a region, as in the browser (see useHot in ../dom.ts)
    if (hotWrap !== null && typeof t !== "string" && (t as any).$hot !== undefined) return markup(hotWrap(t, value.props));
    return typeof t === "string" ? element(t, value.props, false) : markup(untrack(() => t(value.props)));
  }
  // a live value: a region on the client
  if (reactive(value)) return "<!--[-->" + markup(unwrap(value)) + "<!---->";
  if (Array.isArray(value)) {
    let s = "";
    for (let i = 0; i < value.length; i++) s += markup(value[i]);
    return s;
  }
  const s = String(value);
  return s === "" ? EMPTY : escText(s);
}

/** An element's content, as an element's only child is rendered (no region of its own). */
const content = (v: unknown) => markup(reactive(v) ? unwrap(v) : v);

/** An element from a descriptor (the JSX runtime, h(), Dynamic) or a spread. */
function element(tag: string, props: Record<string, any>, compiledChildren: boolean): string {
  let html = "<" + tag + attrs(props);
  html += ">";
  if (VOID.has(tag)) return html;
  if (!compiledChildren) html += childrenOf(tag, props);
  return html + "</" + tag + ">";
}

/** What fills an element from its props: `innerHTML`, `textContent`, `value` of a textarea, or `children`. */
function childrenOf(tag: string, props: Record<string, any>): string {
  if (props.innerHTML != null) return String(unwrap(props.innerHTML));
  const t = props.textContent ?? props.innerText;
  if (t != null) return escText(String(unwrap(t)));
  if (tag === "textarea" && props.value != null) return escText(String(unwrap(props.value)));
  return "children" in props ? content(props.children) : "";
}

const SKIP = new Set(["children", "ref", "key", "innerHTML", "textContent", "innerText"]);

/** The attributes of a props object (a spread, an element descriptor). */
function attrs(props: Record<string, any> | null | undefined): string {
  if (props == null) return "";
  let s = "";
  // class and classList make one attribute, where the first of them is
  const list = "classList" in props;
  for (const k of Object.keys(props)) {
    if (SKIP.has(k) || (k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110) /* on… */) continue;
    if (k === "class" || k === "className") {
      if (!list) s += $sa("class", props[k]);
    } else if (k === "classList") s += $scls(props.class ?? props.className, props.classList);
    else s += $sa(k === "htmlFor" ? "for" : k, props[k]);
  }
  return s;
}

/** Text of a CSS property value (numbers as written: fk sets them as strings). */
function css(v: Record<string, unknown>): string {
  let s = "";
  for (const k of Object.keys(v)) {
    const x = unwrap(v[k]);
    if (x == null || x === false || x === "") continue;
    s += (s === "" ? "" : ";") + k + ":" + String(x);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Compiled templates (the compiler's SSR mode)
// ---------------------------------------------------------------------------

export function $tpl(clone: (values: Values | null) => string, _wire: null, values: Values | null) {
  return new FkTemplate(clone, null, values);
}

export function $c(type: Component<any>, props: Record<string, any>): FkElement {
  return new FkElement(type, props);
}

/** An attribute: ` name="value"`, ` name` for true, nothing for null, undefined or false. */
export function $sa(name: string, value: unknown): string {
  let v = unwrap(value);
  if (name === "style" && v !== null && typeof v === "object") v = css(v as Record<string, unknown>);
  if (v == null || v === false) return "";
  return v === true ? " " + name + '=""' : " " + name + '="' + escAttr(String(v)) + '"';
}

/** `class` with `classList` (both may be given): one attribute. */
export function $scls(cls: unknown, list: unknown): string {
  let s = String(unwrap(cls) ?? "");
  const l = unwrap(list) as Record<string, unknown> | null | undefined;
  if (l != null) for (const k of Object.keys(l)) if (unwrap(l[k])) s += (s === "" ? "" : " ") + k;
  return s === "" ? "" : ' class="' + escAttr(s) + '"';
}

/** A hole among static siblings: its content between markers (a live value is the region itself). */
export function $sh(value: unknown): string {
  return "<!--[-->" + content(value) + "<!---->";
}

/** An element's only child. */
export const $sc = content;

/** A text-only tag's content (`<title>`, `<style>`, `<textarea>`). */
export function $st(value: unknown): string {
  const v = unwrap(value);
  return v == null || v === false ? "" : escText(String(v));
}

/** A raw property that fills the element (`innerHTML`). */
export function $sraw(value: unknown): string {
  const v = unwrap(value);
  return v == null ? "" : String(v);
}

/** A spread on a compiled element: its attributes. */
export function $ss(props: Record<string, any> | null | undefined): string {
  return attrs(props);
}

/** A spread's children, when the JSX gives the element none. */
export function $ssc(tag: string, props: Record<string, any> | null | undefined): string {
  return props == null ? "" : childrenOf(tag, props);
}

// The client's helpers, for code compiled for the browser: not on the server.
const clientOnly = (name: string) => () => {
  throw new Error(`fk: ${name} runs in the browser; build the server with the fk plugin's ssr option`);
};
export const $template = clientOnly("$template");
export const $prop = clientOnly("$prop");
export const $insert = clientOnly("$insert");
export const $class = clientOnly("$class");

/** An element made by code that makes its own (fk/router's `<A>`, see $el): its props, written by markup(). */
class ServerElement {
  declare readonly tag: string;
  declare readonly props: Record<string, any>;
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
  throw new Error("fk: textAt runs in the browser");
}
export const $property = clientOnly("$property");
export const $spread = clientOnly("$spread");
export function $on() {}
export function $listen() {}
export function $ref() {}
export function $delegate() {}
export function $m(n: any) {
  return n;
}
export function sinkToRegion() {}

export function $merge(...sources: any[]): Record<string, any> {
  const out: Record<string, any> = {};
  for (const s of sources) if (s != null) copyProps(out, s, null);
  return out;
}

export function $rest(props: Record<string, any>, used: string[]): Record<string, any> {
  return copyProps({}, props, used);
}

function copyProps(out: Record<string, any>, s: any, skip: string[] | null) {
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
export function resolve(value: any): Markup {
  return new Markup(markup(value));
}

/** On the server, nothing is mounted: `onMount` never runs. */
export function onMount(_fn: () => void): void {}

export function insert(): never {
  throw new Error("fk: insert() runs in the browser; on the server, use renderToString from fk/server");
}

export function createContext<T>(defaultValue: T): Context<T> & { Provider: Component<{ value: T; children?: any }> } {
  const ctx: Context<T> = { id: Symbol("fk.context"), defaultValue };
  return {
    ...ctx,
    Provider: (props) => runWithContext(ctx, props.value, () => resolve(props.children)),
  };
}

// ---------------------------------------------------------------------------
// Control flow: the markup the browser's components make, read once
// ---------------------------------------------------------------------------

const prop = (props: any, key: string): any => {
  const t = props.$$?.[key];
  return t !== undefined ? t() : props[key];
};

function plainChildren(props: any): unknown {
  const l = props.$$;
  if (l !== undefined) return l.children === undefined ? props.children : undefined;
  const d = Object.getOwnPropertyDescriptor(props, "children");
  return d?.get === undefined ? d?.value : undefined;
}

// Show, Switch, Dynamic and ErrorBoundary are regions in the browser: they
// return a function, which markup() writes between region markers.

export function Show<T>(props: { when: Reactive<T>; fallback?: any; children?: any }) {
  return () => {
    const v = access(prop(props, "when"));
    if (!v) return prop(props, "fallback") ?? null;
    const c = plainChildren(props);
    return typeof c === "function" && c.length > 0 ? untrack(() => (c as (v: unknown) => unknown)(v)) : prop(props, "children");
  };
}

export function Match<T>(_props: { when: Reactive<T>; children?: any }): null {
  return null;
}

function collectCases(c: any, out: Record<string, any>[]) {
  if (Array.isArray(c)) for (let i = 0; i < c.length; i++) collectCases(c[i], out);
  else if (c instanceof FkElement) {
    if (c.type === Match) out.push(c.props);
    else if (c.type === Fragment) collectCases(c.props.children, out);
  }
}

export function Switch(props: { fallback?: any; children?: any }) {
  const cases: Record<string, any>[] = [];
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

export function Dynamic<P extends Record<string, any>>(props: P & { component: Component<any> | string | ReadonlySignal<Component<any> | string | null | undefined> | null | undefined }) {
  const rest = $rest(props, ["component"]);
  return () => {
    const c = props.component;
    const t = isSignal(c) ? c.value : c;
    if (t == null) return null;
    return typeof t === "string" ? new Markup(element(t, rest, false)) : new FkElement(t, rest);
  };
}

/** A Portal renders in the browser only (its target is not part of the page's markup). */
export function Portal(_props: { mount?: unknown; children?: any }): null {
  return null;
}

export function ErrorBoundary(props: { fallback: any; children?: any }) {
  return () => {
    let owner: Owner | null = null;
    try {
      return createRoot(() => {
        owner = getOwner();
        return resolve(props.children);
      }, getOwner());
    } catch (e) {
      void owner;
      // a Response thrown (a load's redirect) is the page's answer, not an error to show
      if (e instanceof Response) throw e;
      const f = props.fallback;
      return typeof f === "function" && f.length > 0 ? untrack(() => f(e, () => {})) : f;
    }
  };
}

/**
 * The boundaries a streamed page sends later (see renderToStream), or null
 * when the page is written at once (renderToString waits for everything).
 */
export const streaming: { later: Later[] | null } = { later: null };

/** A Suspense whose content a streamed page sends when its loads end. */
export interface Later {
  id: string;
  /** what it waits for */
  wait: Promise<unknown>[];
  /** renders its content again (where it is in the page: its owner, its context), with the boundaries inside it still waiting */
  render: () => { html: string; wait: Promise<unknown>[]; inside: Later[]; head: Map<string, string> };
}

/**
 * Suspense: its content between its four bounds (the empty nodes the
 * browser keeps). Written at once, the page has waited for its resources
 * (renderToString); streamed, a boundary still waiting writes its fallback,
 * between comments that name it, and its content comes later in the stream
 * (renderToStream), put in the fallback's place before the page hydrates.
 */
export function Suspense(props: { fallback?: any; children?: any }) {
  const parent = useContext(SuspenseContext);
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
    const head = (collected.head = new Map<string, string>());
    try {
      const html = runWithContext(SuspenseContext, b, () => markup(props.children));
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
  const keep = (h: Map<string, string>) => {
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
  later.push({ id: at.id, wait: first.wait, render: () => runWithOwner(owner, render) });
  return new Markup(EMPTY + EMPTY + "<!--fk-b" + at.id + "-->" + markup(props.fallback) + "<!--/fk-b" + at.id + "-->" + EMPTY + EMPTY);
}

/** Lists: the rows, then the list's end (an empty node on the client). */
function rows<T>(items: readonly T[] | null | undefined, fallback: any, each: (item: T, i: number) => any): Markup {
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

export function For<T>(props: { each: Reactive<readonly T[] | null | undefined>; fallback?: any; by?: (item: T) => unknown; children: (item: any, index: ReadonlySignal<number>) => any }): Markup {
  const row = prop(props, "children");
  const by = prop(props, "by");
  const items = access(prop(props, "each"));
  return rows(items, prop(props, "fallback"), (item, i) => untrack(() => row(by !== undefined ? signal(item) : item, signal(i))));
}

export function Index<T>(props: { each: Reactive<readonly T[] | null | undefined>; fallback?: any; children: (item: ReadonlySignal<T>, index: number) => any }): Markup {
  const row = prop(props, "children");
  const items = access(prop(props, "each"));
  return rows(items, prop(props, "fallback"), (item, i) => untrack(() => row(signal(item), i)));
}

// ---------------------------------------------------------------------------
// lazy: loaded before the page is written (renderToString waits for it)
// ---------------------------------------------------------------------------

export function lazy<T extends Component<any>>(load: () => PromiseLike<T | { default: T }>): T & { preload(): Promise<T> } {
  let comp: T | undefined;
  let promise: Promise<T> | undefined;
  const preload = () =>
    (promise ??= Promise.resolve(load()).then((m) => {
      const c = typeof m === "function" ? m : m?.default;
      if (typeof c !== "function") throw new Error("fk: lazy() loaded no component (does the module have a default export?)");
      return (comp = c as T);
    }));
  const Lazy = (props: any) => {
    // a region in the browser (it may hydrate before its module is there)
    // the page (or its boundary, streaming) waits for it
    if (comp === undefined) (useContext(SuspenseContext)?.wait ?? shared.wait)?.push(preload().catch(() => {}));
    return () => (comp === undefined ? null : new FkElement(comp, props));
  };
  (Lazy as any).preload = preload;
  return Lazy as unknown as T & { preload(): Promise<T> };
}

/** Mounting is the browser's: on the server, renderToString (fk/server) writes the page. */
export function render(_code: any, _container: unknown): never {
  throw new Error("fk: render() mounts in the browser; on the server, use renderToString from fk/server");
}

/** The browser hydrates; on the server there is nothing to hydrate. */
export function hydrate(_code: any, _container: unknown): never {
  throw new Error("fk: hydrate() runs in the browser");
}

// ---------------------------------------------------------------------------
// The head's tags and the status (src/head.ts is the browser's side)
// ---------------------------------------------------------------------------

/** What a render collects: the head's tags by key, and the status (fk/server sets and reads it around each render). */
export const collected: { head: Map<string, string> | null; status: number } = { head: null, status: 200 };

/** A head tag, written for the page's head (the latest rendered for a key wins). */
function headTag(tag: string, props: Record<string, any>): null {
  const h = collected.head;
  if (h === null) return null;
  const key = keyOf(tag, props);
  let s: string;
  if (tag === "title") s = `<title>${escText(text(props.children))}</title>`;
  else {
    // its key, for a streamed boundary's script to find it in the head
    s = key !== null ? `<${tag} data-fk="${escAttr(key)}"` : `<${tag}`;
    for (const k of headAttrs(props)) {
      const v = read(props[k]);
      if (v == null || v === false) continue;
      s += v === true ? ` ${k}` : ` ${k}="${escAttr(String(v))}"`;
    }
    s += ">";
  }
  h.set(key ?? tag + h.size, s);
  return null;
}

export const $Title = (p: Record<string, any>) => headTag("title", p);
export const $Meta = (p: Record<string, any>) => headTag("meta", p);
export const $Link = (p: Record<string, any>) => headTag("link", p);

/** The response's status (renderToResponse answers with it). */
export function Status(props: { code: number }): null {
  collected.status = props.code;
  return null;
}
