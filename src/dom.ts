// fk renderer: turns JSX descriptors into real DOM (no Virtual DOM).
// Each reactive expression becomes an effect that updates exactly the affected node.

import {
  directRun,
  access,
  batch,
  bind,
  isSignal,
  probe,
  probeDrop,
  probeLive,
  promote,
  sink,
  storeText,
  textOf,
  isText,
  Computation,
  Source,
  type Binding,
  type BindingSource,
  createRoot,
  disposeOwner,
  renderEffect,
  getOwner,
  memo,
  onCleanup,
  runWithContext,
  catchErrors,
  fail,
  runWithOwner,
  runWithOwnerArgs,
  signal,
  untrack,
  untrackWith,
  tracking,
  batchCall,
  readContext,
  type ContextKey,
  type Context,
  type Owner,
  type ReadonlySignal,
  type Reactive,
  type Signal,
} from "./reactive";
import { dynamicScript, isMarkup, PROPERTIES, UI, URL_ATTRS, baseUrl, cssKey, enumerated, markupWarning, named, scriptUrl, scriptUrlWarning } from "./elements";
import { DELEGATED } from "./events";
import { plainChildren, prop, readThrough, turned, urlOrValue } from "./flow";
import { boundary, shared, SuspenseContext, type Boundary } from "./resource";
import { $Title as headTitle, svgTitle, type Tag } from "./head";

// the head's tags (<title>, <meta>, <link> anywhere) and Status: the browser's side
export { $Html, $Link, $Meta, Status } from "./head";

/** `<title>`: the document's, or inside an `<svg>` (a component's, `<Icon><title>…`) an SVG element's own, its tooltip. */
export const $Title = (p: Record<string, unknown>): Node | null => (inSVG ? svgTitle(hy?.el("title") ?? document.createElementNS(SVG_NS, "title"), p) : headTitle(p));

/** A store's plain object or array, behind its proxy (see store.ts). */
const RAW = Symbol.for("fk.raw");
/** A store array's item at an index, read raw and given as the store gives it (see store.ts). */
const READ = Symbol.for("fk.read");

// ---------------------------------------------------------------------------
// Descriptors
// ---------------------------------------------------------------------------

export type Component<P = {}> = (props: P) => any;

/** Any component, whatever its props: what fk stores and calls without knowing them (a call passes its props `as never`). */
export type AnyComponent = (props: never) => unknown;

/** An object read or written by a computed key (an element's listeners, a style, a store's raw object): its properties unknown. */
export type Bag = Record<PropertyKey, unknown>;

/** A component fk dev's hot module replacement registered (see hot.ts). */
export type HotComponent = AnyComponent & { $hot?: string };

/** A hole's end marker while hydrating, with the start it belongs to (see holeEnd). */
type HoleEnd = Node & { $s?: Node };

/** A node on an event's path: its handlers by event (`$$click`, `$$onscroll`), and what bubbling reads. */
type Listening = Bag & { disabled?: boolean; parentNode: Node | null; host?: Node };

/** A fragment fk filled (resolve, Suspense, For): its first node and its last, which a region inserting it takes. */
type Filled = DocumentFragment & { $h?: First | null; $t?: First };

/**
 * Descriptor created by JSX. It is materialized top-down (parents before
 * children), which makes Context and ownership work correctly.
 */
export class FkElement {
  declare readonly type: string | AnyComponent;
  declare readonly props: Record<string, unknown>;
  constructor(type: string | AnyComponent, props: Record<string, unknown>) {
    this.type = type;
    this.props = props;
  }
}

/**
 * A JSX tree compiled by the fk compiler: cloned from a template parsed once,
 * then wired with its dynamic parts. Its values are evaluated eagerly (where
 * the JSX is written) and the DOM is created lazily, exactly like FkElement.
 */
type Values = (i: number) => unknown;

export class FkTemplate {
  declare readonly clone: () => Node;
  declare readonly wire: ((root: Node, values: Values) => void) | null;
  /** the instance's values: `values(i)` evaluates its expression number i */
  declare readonly values: Values | null;
  constructor(clone: () => Node, wire: ((root: Node, values: Values) => void) | null, values: Values | null) {
    this.clone = clone;
    this.wire = wire;
    this.values = values;
  }
}

export const Fragment = (props: { children?: any }) => props.children;

export function h(type: string | AnyComponent, props?: Record<string, unknown> | null, ...children: unknown[]): FkElement {
  useElements();
  const p = props ? { ...props } : {};
  if (children.length) p.children = children.length === 1 ? children[0] : children;
  return new FkElement(byIndex(type, p) as string | AnyComponent, p);
}

/**
 * Builds the DOM of an element descriptor (`<div>` through the JSX runtime, or
 * `h("div")`). Compiled JSX never produces one: only the JSX runtime and h()
 * do, and they install createElement here (useElements), so a compiled app
 * that never goes through them does not include the runtime element path.
 */
let buildElement = (tag: string, _props: Record<string, unknown>, _el?: Element): Element => {
  throw new Error(process.env.NODE_ENV !== "production" ? `fk: <${tag}> was made by a JSX runtime this copy of fk did not load: the app has two copies of fk (bun pm ls fk); install one version` : `fk: <${tag}> needs fk's JSX runtime`);
};

/** Installs the runtime element path (called by the JSX runtime and h()). */
export function useElements(): void {
  buildElement = createElement;
}

/**
 * `<For by="index">` is the index list: the compiler writes it so, and the
 * JSX runtime and h() call this, so For itself carries nothing of it.
 */
export function byIndex(type: unknown, props: Record<string, unknown>): unknown {
  return type === For && props.by === "index" ? Index : type;
}

/**
 * Marks a link to the current page (`aria-current="page"`): installed by
 * fk/router, so an app without the router carries only this call.
 */
let linkHook: ((a: Element, live?: 1) => void) | null = null;
export function useLinks(fn: (a: Element, live?: 1) => void, _onServer?: (href: string) => boolean): void {
  linkHook = fn;
}

/** An `<a href>` (compiled: the compiler calls it on each one, `live` when its href may change; see useLinks). */
export function $link(a: Element, live?: 1) {
  if (linkHook !== null) linkHook(a, live);
}

/**
 * In development, hot components (src/dev/hot.ts): a registered component is
 * mounted through a region that renders it again when its module is
 * updated. Null otherwise; a production build drops its checks.
 */
let hotWrap: ((type: AnyComponent, props: unknown) => () => unknown) | null = null;
export function useHot(wrap: (type: AnyComponent, props: unknown) => () => unknown): void {
  hotWrap = wrap;
}

// ---------------------------------------------------------------------------
// Insertion
// ---------------------------------------------------------------------------

const SVG_NS = "http://www.w3.org/2000/svg";
let inSVG = false;

const text = (v: string) => document.createTextNode(v);

/**
 * Where some content begins or ends: a node, or a Head (a region or a list,
 * whose first and last nodes change on their own) that knows it.
 */
type First = Node | Head;

/**
 * A region or a list, as where it begins and ends: its first and last
 * nodes, or the Heads of the regions or lists it begins or ends with. A
 * region keeps its state here too (see region).
 */
class Head {
  declare first: First;
  declare last: First;
  /** whether a region is in an SVG subtree */
  declare svg: boolean;
  /**
   * the text node a region shows (its text, or "" for nothing: a node holds
   * its place); null for other content; undefined before its first run, when
   * `first` is the node to insert before and `last` the parent
   */
  declare text: Text | null | undefined;
  /** the value to show, passed to updateRegion */
  declare v: unknown;
  constructor(first: First, last: First, svg: boolean, text: Text | null | undefined) {
    this.first = first;
    this.last = last;
    this.svg = svg;
    this.text = text;
    this.v = undefined;
  }
}

/** The node content begins with now. */
function nodeOf(f: First): Node {
  while (f instanceof Head) f = f.first;
  return f;
}

/** The node content ends with now. */
function lastOf(f: First): Node {
  while (f instanceof Head) f = f.last;
  return f;
}

/** Where the content the last insert() inserted ends (set when it returns non-null). */
let tail: First = null!;

// ---------------------------------------------------------------------------
// Hydration: taking over the server's markup (fk/server) instead of creating
// ---------------------------------------------------------------------------
//
// While hydrating, what would create nodes takes over the ones in place, in
// the order the server wrote them (the order they are created in): `hc` is
// the next node to take, in `hp`. The markup's markers (src/server/dom.ts):
// `<!--[-->…<!---->` around a hole or a region, `<!--$-->` for a node kept
// empty (an empty text node has no HTML).

/**
 * Hydration's side of each place that creates nodes, set only while
 * hydrating (null otherwise). Made by hydrate() alone: an app that does not
 * hydrate carries none of it, only the checks.
 */
interface Hydration {
  insert(parent: Node, value: unknown, before: Node | null): First | null;
  adopt(value: unknown): First | null;
  text(parent: Node, s: string, before: Node | null): Text;
  mark(node: Node): Node;
  el(tag: string): Element | null;
  m(n: Node): Node;
  within<T>(parent: Node, at: Node | null, fn: () => T): T;
  fresh<T>(fn: () => T): T;
  region(r: Head, fn: BindingSource): void;
  row(row: Row, content: unknown): void;
  /** an ErrorBoundary's `content`, or what `caught` gives when it throws */
  attempt(content: () => unknown, caught: (e: unknown) => unknown): unknown;
  /** an element whose only child is the text `s`: the server's, checked */
  only(el: Element, s: string): void;
  /** whether a field's `key` stays as it is: the reader changed it before the script ran (see early) */
  stays(el: Element, key: string, value: unknown): boolean;
}
let hy: Hydration | null = null;
/** what a lazy component that has not arrived shows while hydrating: the server's nodes, kept */
const KEEP = {};
/** The regions whose lazy component had not arrived when the page hydrated: their `<!--[-->` and `<!---->` (see adoptLater). */
let kept: Map<Head, [Node, Node, boolean]> | null = null;
/** Set once a region kept the server's nodes (only hydration sets it: an app that does not hydrate carries a null check). */
let later: ((r: Head, fn: BindingSource) => boolean) | null = null;
/** The hydration hy was (adoptLater takes over with it again). */
let made: Hydration | null = null;
/** the parent and the next node to take over while hydrating */
let hp: Node = null!;
let hc: Node | null = null;
/** In development, the mismatches of an ErrorBoundary's content, held until it is known not to fail (see attempt). */
let held: string[] | null = null;
/** In a fallback the server rendered with an error the browser does not have (see caughtThere): its texts stay as sent. */
let asSent = false;
/** That error's message in the browser: never shown in place of the server's. */
const FAILED_THERE = "fk: a load failed on the server, whose log has its error";
/** The last text kept as sent whole: the HTML parser may have merged the next ones into it. */
let whole: Text | null = null;

const isComment = (n: Node | null, data: string): n is Comment => n !== null && n.nodeType === 8 && (n as Comment).data === data;

/** The end of the hole or region that begins at `start` (`<!--[-->`): its `<!---->`, which keeps `start` as `$s`. */
function holeEnd(start: Node): Node {
  let depth = 0;
  for (let n = start.nextSibling; n !== null; n = n.nextSibling) {
    if (n.nodeType !== 8) continue;
    const d = (n as Comment).data;
    if (d === "[") depth++;
    else if (d === "" && depth-- === 0) {
      (n as HoleEnd).$s = start;
      return n;
    }
  }
  throw new Error(process.env.NODE_ENV !== "production" ? "fk: hydration expected the end of a region (<!---->) after <!--[-->, and found none: the HTML is not what fk/server rendered (render it with renderToResponse, and leave it as sent: no proxy or script rewriting it), or it has an element where HTML does not keep it, through a component (a <div> in a <p>, a link in a link: fk dev's terminal names it)" : "fk: hydration found a region with no end");
}

/**
 * Compiled walks reach a hole's marker through this: while hydrating, the
 * hole's content comes first (between `<!--[-->` and the marker), skipped.
 */
export function $m(n: Node): Node {
  return hy !== null ? hy.m(n) : n;
}

declare const process: { env: { NODE_ENV?: string; FK_BASE?: string } };

/** A node, for a message. */
function describe(n: Node | null): string {
  if (n === null) return "nothing more";
  if (n.nodeType === 3) return `the text "${(n as Text).data.slice(0, 40)}"`;
  if (n.nodeType === 8) return `<!--${(n as Comment).data}-->`;
  return `<${(n as Element).localName}>`;
}

/**
 * In development: hydration found something else than what the browser
 * renders where it looked (`what`), so the browser's is used (made, or the
 * text set). The server and the browser rendered different things: other
 * data (a date, a random value, what only the browser has), or markup that
 * is not the server's.
 */
function mismatch(what: string, found: Node | null, fixed = "created in the browser", where: Node = hp) {
  if (process.env.NODE_ENV !== "production")
    report(
      `fk: hydration mismatch: ${what} expected, ${describe(found)} found in ${describe(where)}: ${fixed}. ` +
        (moved(what, where) ?? "The server rendered something else (other data, or a value only the browser has?)."),
    );
}

/** In development: a mismatch said, or held (see attempt). */
function report(message: string) {
  if (held !== null) held.push(message);
  else console.warn(message);
}

/**
 * In development: whether `what` (`<tr>`) is an element HTML does not keep
 * in `where` (built by a component or a list, which the build does not
 * see: written in place, the build says so), and what to write.
 */
function moved(what: string, where: Node): string | null {
  const tag = /^<([a-z][\w-]*)>$/.exec(what)?.[1];
  const parent = where.nodeType === 1 ? (where as Element).localName : "";
  if (tag === undefined) return null;
  if (tag === "tr" && parent === "table") return "The browser's HTML parser put the server's rows in a <tbody>: write the <tbody> around the rows (a <For> of <tr>) yourself.";
  if ((tag === "td" || tag === "th") && parent !== "tr") return `The browser's HTML parser moved the server's <${tag}>: a cell goes in a <tr>.`;
  if (parent === "p" && /^(address|article|aside|blockquote|details|dialog|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|main|menu|nav|ol|p|pre|section|table|ul)$/.test(tag))
    return `The browser's HTML parser ends a <p> where a <${tag}> starts: make the <p> a <div>.`;
  if ((tag === "a" || tag === "button" || tag === "form" || tag === "li") && (where as Element).closest?.(tag) != null)
    return `The browser's HTML parser ends the outer <${tag}> where another starts: nest them as HTML does.`;
  return null;
}

/** Takes over the text node at the cursor (splitting text the HTML parser merged), or creates one. `live`: a signal's text, the browser's own. */
function takeText(s: string, live?: true): Text {
  if (sentText !== null) {
    const t = sentText(s, live);
    if (typeof t !== "string") return t;
    s = t;
  }
  const n = hc;
  if (s === "") {
    // an empty text is written as <!--$-->
    if (isComment(n, "$")) return placeMark(text("")) as Text;
    // null, true and false, as nothing: its hole, or the element it fills, is empty
    if (n === null || isComment(n, "")) return hp.insertBefore(text(""), n);
  } else if (n !== null && n.nodeType === 3) {
    const d = (n as Text).data;
    if (d !== s) {
      if (d.length > s.length && d.startsWith(s)) (n as Text).splitText(s.length);
      else {
        if (process.env.NODE_ENV !== "production") mismatch(`the text "${s.slice(0, 40)}"`, n, "set in the browser");
        (n as Text).data = s;
      }
    }
    hc = n.nextSibling;
    return n as Text;
  }
  // not what the server wrote: created
  if (process.env.NODE_ENV !== "production") mismatch(s === "" ? "an empty text (<!--$-->)" : `the text "${s.slice(0, 40)}"`, n);
  return hp.insertBefore(text(s), hc);
}

/** takeText's, once a fallback kept what the server sent (see caughtThere, which sets it: no other app carries it). */
let sentText: typeof takeSent | null = null;
/** The text at the cursor as the server sent it, or, where there is none to keep, the text to take over as any other. */
function takeSent(s: string, live?: true): Text | string {
  let n = hc;
  const sent = asSent && (live === undefined || s.includes(FAILED_THERE));
  // after a text kept whole: it may end with this one
  const w = whole;
  whole = null;
  if (w !== null && s !== "" && n?.nodeType !== 3 && w === (n === null ? hp.lastChild : n.previousSibling)) {
    const at = w.data.lastIndexOf(s);
    if (at >= 0) {
      n = w.splitText(at);
      if ((n as Text).data !== s) (n as Text).splitText(s.length);
      hc = n.nextSibling;
      return n as Text;
    }
  }
  if (!sent) return s;
  // the server's was empty
  if (n?.nodeType !== 3) return s.includes(FAILED_THERE) ? "" : s;
  const d = (n as Text).data;
  if (d !== s) {
    if (s !== "" && d.length > s.length && d.startsWith(s)) (n as Text).splitText(s.length);
    else whole = n as Text;
  }
  hc = n.nextSibling;
  return n as Text;
}

/** Puts `node` (an empty text the client keeps) where the server wrote `<!--$-->`. */
function placeMark(node: Node): Node {
  if (isComment(hc, "$")) hp.replaceChild(node, hc);
  else {
    if (process.env.NODE_ENV !== "production") mismatch("<!--$-->", hc);
    hp.insertBefore(node, hc);
  }
  hc = node.nextSibling;
  return node;
}

/** Takes over the element at the cursor (`tag`: its expected name), or null if it is not one. */
function takeElement(tag?: string): Element | null {
  const n = hc;
  if (n === null || n.nodeType !== 1 || (tag !== undefined && (n as Element).localName !== tag)) {
    if (process.env.NODE_ENV !== "production") mismatch(tag !== undefined ? `<${tag}>` : "an element", n);
    return null;
  }
  hc = n.nextSibling;
  return n as Element;
}

/** Runs `fn` creating nodes as usual (content the server did not write: a Portal, a mismatch). */
function fresh<T>(fn: () => T): T {
  const h = hy;
  hy = null;
  try {
    return fn();
  } finally {
    hy = h;
  }
}

/**
 * An ErrorBoundary's `content` while hydrating. If it throws, the server's
 * nodes there are the fallback's (it failed there too) or the content's (it
 * fails in the browser only): nothing tells which, and the content may have
 * taken some over, its listeners on them. So the boundary's region is emptied
 * and what `caught` gives created in it, in place already, as resolve() leaves
 * what it takes over.
 */
function attempt(content: () => unknown, caught: (e: unknown) => unknown): unknown {
  const parent = hp;
  // the region's <!--[--> (none: the boundary is all its element holds)
  const open = hc === null ? null : hc.previousSibling;
  const outer = held;
  if (process.env.NODE_ENV !== "production") held = [];
  try {
    const v = content();
    if (process.env.NODE_ENV !== "production") {
      const own = held!;
      held = outer;
      own.forEach(report);
    }
    return v;
  } catch (e) {
    // (content that failed on the server too is not what it wrote: no mismatch to say)
    if (process.env.NODE_ENV !== "production") held = outer;
    hp = parent;
    const end = open === null ? null : holeEnd(open);
    while ((hc = open === null ? parent.firstChild : open.nextSibling) !== end) parent.removeChild(hc!);
    const shown = fresh(() => {
      const v = caught(e);
      return untrack(() => resolve(v));
    });
    parent.insertBefore(shown, end);
    return shown;
  }
}

/** Runs `fn` with the cursor at the start of `parent`'s children (`at`: from that node instead), restoring it after. */
function within<T>(parent: Node, at: Node | null, fn: () => T): T {
  const p = hp;
  const c = hc;
  const t = asSent;
  hp = parent;
  hc = at;
  try {
    return fn();
  } finally {
    hp = p;
    hc = c;
    asSent = t;
  }
}

/**
 * insert() while hydrating: takes over the nodes of `value` at the cursor.
 * Returns where they begin and sets `tail`, as insert() does.
 */
function adopt(value: unknown): First | null {
  if (value == null || value === true || value === false) return null;
  if (value instanceof FkTemplate) {
    // in development, its tag is checked (found once per template, kept on
    // its clone function); in production the server's markup is trusted
    const c = value.clone as (() => Node) & { $t?: string };
    const el = takeElement(process.env.NODE_ENV === "production" ? undefined : (c.$t ??= (c() as Element).localName));
    if (el === null) return (tail = instead(fresh(() => materialize(value))));
    if (value.wire !== null) within(el, el.firstChild, () => value.wire!(el, value.values!));
    return (tail = el);
  }
  if (value instanceof FkElement) {
    const t = value.type;
    // development only (fk dev): gone from a production build
    if (process.env.NODE_ENV !== "production" && hotWrap !== null && typeof t !== "string" && (t as HotComponent).$hot !== undefined) return adopt(hotWrap(t, value.props));
    if (typeof t !== "string") return adopt(untrack(() => t(value.props as never)));
    const el = takeElement(t);
    if (el === null) return (tail = instead(fresh(() => buildElement(t, value.props))));
    within(el, el.firstChild, () => buildElement(t, value.props, el));
    return (tail = el);
  }
  if (reactive(value)) {
    if (!isComment(hc, "[")) {
      if (process.env.NODE_ENV !== "production") mismatch("a region (<!--[-->)", hc);
      return (tail = fresh(() => region(hp, value, hc)));
    }
    const end = holeEnd(hc!);
    hc = end.nextSibling;
    return (tail = region(hp, value, null, end));
  }
  if (Array.isArray(value)) {
    let f: First | null = null;
    for (let i = 0; i < value.length; i++) {
      const g = adopt(value[i]);
      f ??= g;
    }
    return f;
  }
  // past the checks above: a node, or a primitive (no nodeType) shown as text
  if ((value as Node).nodeType === undefined) return (tail = takeText(String(value)));
  if ((value as Node).nodeType === 11) {
    // what is still in a fragment fk made (a list's end) was written as <!--$-->
    for (let n = (value as Filled).firstChild; n !== null; n = (value as Filled).firstChild) placeMark(n);
    const f: First | null = (value as Filled).$h ?? null;
    if (f !== null) tail = (value as Filled).$t!;
    return f;
  }
  // a node already taken over (an element a component took, see $el: its
  // children were taken over inside it), or one the server could not write:
  // the cursor goes on after it
  if ((value as Node).parentNode !== null) {
    hp = (value as Node).parentNode!;
    hc = (value as Node).nextSibling;
    return (tail = value as Node);
  }
  return (tail = hp.insertBefore(value as Node, hc));
}

/**
 * Puts `node`, made because the server wrote something else at the cursor, in place of
 * that: its element or text (not a marker of fk's, a region's), so the page does not keep both.
 */
function instead(node: Node): Node {
  const n = hc;
  if (n !== null && (n.nodeType === 1 || n.nodeType === 3)) {
    hc = n.nextSibling;
    hp.replaceChild(node, n);
  } else hp.insertBefore(node, n);
  return node;
}

/** A compiled template's nodes, created. */
function materialize(t: FkTemplate): Node {
  const root = t.clone();
  if (t.wire !== null) t.wire(root, t.values!);
  return root;
}

/** The head's elements with fk's mark: the server's, those of the browser's components. */
const served = () => document.head.querySelectorAll<Tag>("[data-fk]");

/**
 * Mounts `code` over the markup fk/server wrote in `container` (default:
 * `#app`, where renderToResponse writes it): the nodes
 * there are taken over (none is created where the markup has it), and their
 * bindings and listeners attached. The resources' values the server sent (a
 * `<script type="fk/data">` at the end) are used instead of loading again.
 * Returns a function that unmounts the app.
 */
export function hydrate(code: unknown, container: Element = document.getElementById("app")!): () => void {
  $listenIn(container);
  const s = container.lastChild as HTMLScriptElement | null;
  let data: Record<string, unknown> = {};
  if (s !== null && s.nodeName === "SCRIPT" && s.getAttribute("type") === "fk/data") {
    data = JSON.parse(s.textContent!);
    container.removeChild(s);
  }
  shared.data = data;
  shared.i = shared.k = 0;
  // the server's head tags, known as its own until something takes them over (see head.ts)
  for (const e of served()) e.$s ??= true;
  hy = made = {
    insert: (parent, value, before) => (position(parent, before), adopt(value)),
    adopt,
    text: (parent, s, before) => (position(parent, before), takeText(s, true)),
    mark: placeMark,
    el: takeElement,
    m: (n) => {
      if (isComment(n, "[")) return holeEnd(n);
      if (process.env.NODE_ENV !== "production") mismatch("a hole (<!--[-->)", n);
      return n;
    },
    within,
    fresh,
    region: (r, fn) => {
      if (r.text === undefined) return within((r.last as Node).parentNode!, (r.first as Node).nextSibling, () => adoptRegion(r, fn));
      // in place of a text already taken over (its signal was written since, see sinkToRegion):
      // it writes what it reads, so it runs again with the rest of the updates, once hydrated
      const again = signal(0);
      again.value = again.value + 1;
    },
    row: adoptRow,
    attempt,
    // in development only (see its callers): reading every element's text back costs
    only: (el, s) => {
      if (asSent || el.textContent === s) return;
      if (process.env.NODE_ENV !== "production") mismatch(`the text "${s.slice(0, 40)}"`, el.firstChild, "set in the browser", el);
      el.textContent = s;
    },
    stays,
  };
  hp = container;
  hc = container.firstChild;
  const told = early(hc, null);
  try {
    // what a write in it changes waits until every node is taken over: created then, as in any update (#455)
    return batch(() => {
      try {
        return render(code, container);
      } finally {
        hy = null;
        hp = null!;
        hc = null;
        shared.data = null;
      }
    });
  } finally {
    // (after those updates: a tag they render may be the server's too)
    settled();
    told();
  }
}

/** Whether fk is taking over the server's nodes. */
export const hydrating = (): boolean => hy !== null;

/** The fields the reader changed before the script ran, while the page around them hydrates (see early). */
let changed = new Set<Element>();

/**
 * What the reader did before the script ran stays. The page is there before its script: a text is typed, a box
 * checked, an option chosen, and the signals still have what the server wrote. So a field that is no more as the
 * server wrote it is left as it is (see stays), and once the page is hydrated the app's handlers get the `input`
 * and the `change` they missed, by which the signals follow. `from`: the first node taken over, up to `to`.
 * Returns what sends them.
 */
function early(from: Node | null, to: Node | null): () => void {
  const before = changed;
  const found = (changed = new Set());
  for (let n = from; n !== null && n !== to; n = n.nextSibling)
    if (n.nodeType === 1) for (const f of [n as Element, ...(n as Element).querySelectorAll(FIELDS)]) if (f.matches(FIELDS) && edited(f as HTMLInputElement)) found.add(f);
  // a page come back to has its fields as the browser filled them, and one loaded again too (Firefox): the signals win,
  // as ever. Told of the change, a <select> that sends its form would leave the page, and the reader could not stay in it
  if (found.size > 0 && /^(back_forward|reload)$/.test((performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type ?? "")) found.clear();
  return () => {
    changed = before;
    if (found.size > 0) queueMicrotask(() => found.forEach(tell as (f: Element) => void));
  };
}

const FIELDS = "input,textarea,select";

/** Whether a field is no more as the server wrote it: its default, an attribute or a <textarea>'s text. */
function edited(f: HTMLInputElement | HTMLSelectElement): boolean {
  if (f.nodeName === "SELECT") {
    const { multiple, size, selectedIndex } = f as HTMLSelectElement;
    const options = [...(f as HTMLSelectElement).options];
    if (multiple) return options.some((o) => o.selected !== o.defaultSelected);
    // (none written: the browser shows the first one that can be chosen)
    return options[selectedIndex] !== (options.findLast((o) => o.defaultSelected) ?? (size > 1 ? undefined : options.find((o) => !o.matches(":disabled"))));
  }
  const { type, value, defaultValue } = f as HTMLInputElement;
  if (type === "checkbox" || type === "radio") return (f as HTMLInputElement).checked !== (f as HTMLInputElement).defaultChecked;
  if (type === "file") return value !== "";
  if (value === defaultValue) return false;
  // (what the browser makes of what is written: a range's 150 is 100, a number's "abc" is "")
  const same = f.cloneNode() as HTMLInputElement;
  same.value = defaultValue;
  return same.value !== value;
}

/** Whether a field the reader changed keeps it: `value` is what the server wrote. One the app has since given another value has that. */
function stays(el: Element, key: string, value: unknown): boolean {
  const f = key === "selected" ? el.closest("select") : el;
  if (f === null || !changed.has(f)) return false;
  let sent: boolean;
  if (key === "checked") sent = !!value === (el as HTMLInputElement).defaultChecked;
  else if (key === "selected") sent = !!value === (el as HTMLOptionElement).defaultSelected;
  else if (key !== "value") return false;
  else if (el.nodeName === "SELECT") {
    const options = [...(el as HTMLSelectElement).options];
    const given = options.find((o) => o.defaultSelected);
    // (null: no value given, so none is written; "", which no option may have: the server marks none)
    sent = value === null || (given === undefined && value === "") || options.find((o) => o.value === String(value)) === given;
  } else sent = String(value) === (el as HTMLInputElement).defaultValue;
  if (!sent) changed.delete(f);
  return sent;
}

/** The events a field's change had, before the script ran. */
function tell(f: HTMLInputElement) {
  // (of a group's radios, the one chosen)
  if (f.type === "radio" && !f.checked) return;
  f.dispatchEvent(new Event("input", { bubbles: true }));
  // still typed in: the browser's own comes as the reader leaves the field
  if (f !== document.activeElement || !/^(text|search|url|tel|email|password|number)/.test(f.type)) f.dispatchEvent(new Event("change", { bubbles: true }));
}

/** How many regions show the server's nodes until their lazy component arrives. */
let waiting = 0;
/** The page is hydrated, once none waits (see shared.h). */
function settled() {
  if (waiting === 0) shared.h?.();
}

/**
 * Where content inserted into `parent` before `before` begins while
 * hydrating: a hole's (between its `<!--[-->` and its marker), an element's
 * (its first child), or, in a fragment fk made, where the cursor is.
 */
function position(parent: Node, before: Node | null) {
  const s = before !== null ? (before as HoleEnd).$s : undefined;
  if (s !== undefined) {
    hp = parent;
    hc = s.nextSibling;
  } else if (parent.nodeType !== 11 && parent !== hp) {
    hp = parent;
    hc = parent.firstChild;
  }
}

/**
 * A region kept the server's nodes while its lazy component loaded (see
 * adoptRegion): now that it shows something else, that is taken over in
 * place, as hydration would have (its first value: the component). False
 * for any other region.
 */
function adoptLater(r: Head, fn: BindingSource): boolean {
  const marks = kept!.get(r);
  if (marks === undefined) return false;
  kept!.delete(r);
  const [open, end, sent] = marks;
  r.first = open;
  r.last = end;
  r.text = undefined;
  const h = hy;
  hy = made;
  const told = early(open.nextSibling, end);
  try {
    within(end.parentNode!, open.nextSibling, () => {
      asSent = sent;
      adoptRegion(r, fn);
    });
  } finally {
    hy = h;
    told();
  }
  return true;
}

/** A list row's content while hydrating (see placeRow). */
function adoptRow(row: Row, content: unknown) {
  const f = adopt(content);
  row.first = row.last = f ?? placeMark(text(""));
  if (f !== null) row.last = tail;
}

/** An element for code that makes its own (fk/virtual's rows): while hydrating, the one in place. */
export function $el(tag: string): Element {
  return (hy !== null && hy.el(tag)) || document.createElement(tag);
}

/**
 * Inserts any renderable value into `parent`, before `before`. Returns where
 * it begins (null: it inserted nothing), and sets `tail` to where it ends.
 */
export function insert(parent: Node, value: unknown, before: Node | null = null): First | null {
  if (hy !== null) return hy.insert(parent, value, before);
  if (value == null || value === true || value === false) return null;
  if (value instanceof FkTemplate) {
    const root = value.clone();
    if (value.wire !== null) value.wire(root, value.values!);
    return (tail = parent.insertBefore(root, before));
  }
  if (value instanceof FkElement) {
    const t = value.type;
    // development only (fk dev): gone from a production build
    if (process.env.NODE_ENV !== "production" && hotWrap !== null && typeof t !== "string" && (t as HotComponent).$hot !== undefined) return insert(parent, hotWrap(t, value.props), before);
    return typeof t === "string"
      ? (tail = parent.insertBefore(buildElement(t, value.props), before))
      : insert(parent, untrack(() => t(value.props as never)), before);
  }
  if (reactive(value)) return (tail = region(parent, value, before));
  if (Array.isArray(value)) {
    // an insert that inserts nothing leaves `tail` as it was: it is the last item's
    let f: First | null = null;
    for (let i = 0; i < value.length; i++) {
      const g = insert(parent, value[i], before);
      f ??= g;
    }
    return f;
  }
  // past the checks above: a node, or a primitive (no nodeType) shown as text
  if ((value as Node).nodeType === undefined) {
    // a lazy instance waiting (see lazy): its placeholder, known by its Head
    if (value instanceof Head) {
      parent.insertBefore(value.first as Node, before);
      return (tail = value);
    }
    return (tail = parent.insertBefore(text(String(value)), before));
  }
  if ((value as Node).nodeType !== 11) return (tail = parent.insertBefore(value as Node, before));
  // a fragment fk made (resolve, a list) knows where it begins and ends
  const f: First | null = (value as Filled).$h ?? (value as Filled).firstChild;
  if (f === null) return null;
  const l: First = (value as Filled).$t ?? (value as Filled).lastChild!;
  parent.insertBefore(value as Node, before);
  tail = l;
  return f;
}


/** Reads a binding source: a getter or a signal. */
function get(src: BindingSource): unknown {
  return typeof src === "function" ? src() : src.value;
}

/**
 * Reads the source of a text or class binding: its getter is called with the
 * binding's key, the index of a compiled expression in its template's values
 * getter (undefined otherwise, so a plain getter sees no argument).
 */
function getAt(b: Binding<unknown>): unknown {
  const s = b.src;
  return typeof s === "function" ? (s as (k: unknown) => unknown)(b.key) : s.value;
}

/** Whether a value is reactive (a getter or a signal). */
function reactive(v: unknown): v is BindingSource {
  return typeof v === "function" || isSignal(v);
}
/**
 * Dynamic region, with no marker: as a Head it says where its content
 * begins and ends, and a text node holds its place when it shows nothing.
 * Content that begins or ends with another region or a list (a branch in a
 * branch) changes the nodes at its ends by itself, so the region keeps
 * that one's Head, not a node. Its state is that one object (no closure per
 * region but its effect's). `node`: a node already in place to take over (a
 * compiled template's marker, a text node that showed the value).
 */
function region(parent: Node, fn: BindingSource, before: Node | null, node?: Node, svg = inSVG): Head {
  const r =
    node === undefined
      ? new Head(before as Node, parent, svg, undefined)
      : hy !== null && (node as HoleEnd).$s !== undefined
        ? // hydrating: its content is between the markers (see adoptRegion)
          new Head((node as HoleEnd).$s!, node, svg, undefined)
        : new Head(node, node, svg, node.nodeType === 3 ? (node as Text) : null);
  renderEffect(() => {
    // hydrating, its first value is computed where its content is (a
    // component may take nodes over as it runs: resolve(), Dynamic's element)
    if (hy !== null) hy.region(r, fn);
    // a lazy component that arrived after hydrating: its nodes, taken over (see later)
    else if (later === null || !later(r, fn)) {
      r.v = readThrough(fn);
      untrackWith(updateRegion, r);
    }
  });
  return r;
}

/**
 * A region's first run while hydrating: takes over its content, between
 * `r.first` (`<!--[-->`) and `r.last` (its `<!---->`). Showing nothing, the
 * end marker holds its place.
 */
function adoptRegion(r: Head, fn: BindingSource) {
  const end = r.last as Node;
  const open = r.first as Node;
  const start = open.nextSibling!;
  const v: unknown = readThrough(fn);
  r.text = null;
  untrack(() => {
    // a lazy component not loaded yet: the server's nodes stay, taken over when it arrives
    if (v === KEEP) {
      r.first = start === end ? end : start;
      r.last = start === end ? end : end.previousSibling!;
      (kept ??= new Map()).set(r, [open, end, asSent]);
      // (what the reader changed in it is told as it arrives, not now too: nothing there listens yet)
      if (changed.size > 0) for (let n: Node = start; n !== end; n = n.nextSibling!) for (const f of changed) if (n.contains(f)) changed.delete(f);
      later = adoptLater;
      return;
    }
    const s = textOf(v);
    if (s === "" && hc === end) {
      r.first = r.last = end;
      return;
    }
    if (s !== null) {
      r.first = r.last = r.text = takeText(s, true);
      return;
    }
    const f = adopt(v);
    if (f === null) r.first = r.last = end;
    else {
      r.first = f;
      r.last = tail;
    }
    // what the server wrote here and the browser does not render: removed
    if (hc !== end) {
      if (process.env.NODE_ENV !== "production") mismatch("the region's end", hc, "removed, the browser does not render it");
      while (hc !== end) {
        const n = hc!;
        hc = n.nextSibling;
        hp.removeChild(n);
      }
    }
  });
}

function updateRegion(r: Head) {
  const v: unknown = r.v;
  r.v = undefined;
  // text, or "" for nothing
  const s = textOf(v);
  const t = r.text;
  if (s !== null && t != null) {
    if (t.data !== s) t.data = s;
    return;
  }
  let p: Node;
  let at: Node | null;
  // an empty text the content goes after, and that stays its first node
  let keep: Text | null = null;
  if (t === undefined) {
    // the first run: nothing to replace
    p = r.last as Node;
    at = r.first as Node | null;
  } else if (s === null && t !== null && t.data === "") {
    // empty, and content arrives (a lazy component, a branch): removing the
    // empty text costs more than keeping it (it goes with the next change)
    p = t.parentNode!;
    at = t.nextSibling;
    keep = t;
  } else {
    const last = lastOf(r.last);
    p = last.parentNode!;
    at = last.nextSibling;
    clearRange(p, nodeOf(r.first), last, v);
  }
  r.text = null;
  let f: First | null = null;
  if (s === null) {
    // where it begins if it throws (with `keep`, there: no DOM read)
    const prev = keep !== null ? keep : at !== null ? at.previousSibling : p.lastChild;
    try {
      f = insertAs(r.svg, p, v, at);
    } catch (e) {
      // (for an ErrorBoundary) the region holds what was inserted before the error
      r.last = p.insertBefore(text(""), at);
      r.first = keep ?? (prev !== null ? prev.nextSibling! : p.firstChild!);
      throw e;
    }
  }
  if (f === null) f = r.text = keep ?? p.insertBefore(text(s ?? ""), at);
  r.first = keep ?? f;
  r.last = f === r.text ? f : tail;
  selectPending(p);
}

/** insert() with inSVG set to `svg` (an SVG subtree or not). */
function insertAs(svg: boolean, parent: Node, value: unknown, before: Node | null): First | null {
  const prevSVG = inSVG;
  inSVG = svg;
  try {
    return insert(parent, value, before);
  } finally {
    inSVG = prevSVG;
  }
}

/**
 * The element's children from any value: a signal or getter is a region that
 * is the element's only child (no markers, uses textContent: see updateChild).
 */
function children(el: Element, c: unknown, svg: boolean) {
  c = urlOrValue(c);
  if (reactive(c)) bind(updateChild, el, c, undefined, svg);
  else insertAs(svg, el, c, null);
}

// Shared update functions for bindings: `this` is the Binding (see reactive.ts).
// Returns the text it wrote, which run() keeps as the next `prev`: comparing
// with it avoids reading `.data` back from the DOM.
// The binding owns its element's children (nothing else writes them), so once
// it has found its text node, the node stays valid: text updates touch only its
// `data`, with no DOM reads to check what is there. The node is looked up on
// the first update, not on creation: creating rows (most of which may never
// change) stays as cheap as before.
function updateChild(this: Binding<Element>, prev: unknown) {
  // in a direct run the source is a signal already known to hold a primitive
  const v = directRun ? (this.src as { peek(): unknown }).peek() : readThrough(getAt(this));
  const el = this.el;
  if (isText(v)) {
    const s = String(v);
    const t = this.text;
    if (t !== null) {
      if (s !== prev) t.data = s;
    } else if (prev === undefined) {
      // first render, or after non-text content (its elements with `leave` stay until they have animated, the text
      // after them, #644); hydrating, the text is there
      if (hy === null) {
        const f = el.firstChild;
        if (f !== null && leaving?.(el, f, el.lastChild!, v)) this.text = el.appendChild(document.createTextNode(s));
        else el.textContent = s;
      }
      else if (process.env.NODE_ENV !== "production") hy.only(el, s);
    } else {
      const f = el.firstChild;
      if (f !== null && f === el.lastChild && f.nodeType === 3) {
        this.text = f as Text;
        if (s !== prev) (f as Text).data = s;
      } else el.textContent = s;
    }
    return s;
  }
  this.text = null;
  // borrow the (otherwise unused) value slot to pass `v` without a closure;
  // returning undefined resets it afterwards
  this.val = v;
  untrackWith(replaceChildren, this);
  selectPending(el);
  return undefined;
}

/**
 * A live expression among siblings that showed text (see $insert): writes its
 * text node. If it ever produces something else (an element, a list), a
 * region takes the node's place and follows the expression from then on.
 */
function updateInsert(this: Binding<Text | null>, prev: unknown) {
  const t = this.el;
  if (t === null) return undefined; // replaced by a region
  const s = textOf(directRun ? (this.src as { peek(): unknown }).peek() : readThrough(getAt(this)));
  if (s !== null) {
    if (s !== prev) t.data = s;
    return s;
  }
  this.el = null;
  runWithOwnerArgs(this.owner, toRegion, this, t);
  return undefined;
}

/** A text insert that now shows something else: a region takes its place (untracked, in its owner). */
function toRegion(b: Binding<Text | null>, t: Text) {
  const src = b.src;
  const k = b.key;
  region(t.parentNode!, typeof k === "number" ? () => (src as unknown as Values)(k) : src, null, t, b.svg);
}

/**
 * Shows a signal (not a memo) holding text as a text node it writes itself
 * (see sink); false if `v` is not one. Not in SVG: if the signal later holds an
 * element, the region that takes over creates it as HTML.
 */
function trySink(parent: Node, v: unknown, svg: boolean, before: Node | null): boolean {
  const s = !svg && v instanceof Source && !(v instanceof Computation) ? textOf(v.val) : null;
  if (s === null) return false;
  sink(v as Source, textAt(parent, s, before), sinkToRegion);
  return true;
}

/**
 * A text node for `s` before `before` (null: as an element's only child, made
 * with textContent, one DOM call; "" would make none). Hydrating, the node in
 * place.
 */
export function textAt(parent: Node, s: string, before: Node | null): Text {
  if (hy !== null) return hy.text(parent, s, before);
  if (before === null && s !== "") {
    parent.textContent = s;
    return parent.lastChild as Text;
  }
  return parent.insertBefore(text(s), before);
}

/** A text sink whose signal no longer holds text: a region takes the node's place. */
export function sinkToRegion(t: Text, src: Source) {
  region(t.parentNode!, src, null, t, false);
}

function replaceChildren(b: Binding<Element>) {
  const el = b.el;
  // (emptied in one call when it is all the element holds, see clearAll)
  if (hy === null && el.firstChild !== null) clearRange(el, el.firstChild, el.lastChild!, b.val);
  insertAs(b.svg, el, b.val, null);
}

function updateProp(this: Binding<Element>) {
  assign(this.el, this.key as string, get(this.src), this.svg);
}

function updateStyle(this: Binding<CSSStyleDeclaration>) {
  setStyle(this.el, this.key as string, get(this.src));
}

function updateToggle(this: Binding<DOMTokenList>) {
  this.el.toggle(this.key as string, !!get(this.src));
}

/** Collects the nodes from `n` to `end` (excluded) into `out`: false if one is not a text, or past 8 in all. */
function texts(n: Node | null, end: Node | null, out: Node[]): boolean {
  for (; n !== end; n = n!.nextSibling) if (n!.nodeType !== 3 || out.push(n!) > 8) return false;
  return true;
}

/**
 * Clears `parent` at once (one DOM operation instead of one per node) when
 * the range is all it holds but a few text nodes (other regions, often
 * empty, a list's end marker), which it puts back: not elements, an iframe
 * would reload.
 */
function clearAll(parent: Node, from: Node, last: Node): boolean {
  const keep: Node[] = [];
  if (!texts(parent.firstChild, from, keep) || !texts(last.nextSibling, null, keep)) return false;
  parent.textContent = "";
  for (let i = 0; i < keep.length; i++) parent.appendChild(keep[i]!);
  return true;
}

/** Removes the nodes from `from` to `last`, both included; `next`: what a region shows in their place. */
function clearRange(parent: Node, from: Node, last: Node, next?: unknown) {
  // an element written with `leave` among them: they stay until it has animated (see $leave)
  if (leaving?.(parent, from, last, next)) return;
  let k = from;
  for (let i = 0; i < 8 && k !== last; i++) k = k.nextSibling!;
  // a few nodes: clearing the parent is worth it only when they begin it
  if ((k !== last || from === parent.firstChild) && clearAll(parent, from, last)) return;
  // many nodes (a list): one Range call is faster than a removeChild each;
  // for a few, creating the Range costs more
  if (k !== last) {
    const r = document.createRange();
    r.setStartBefore(from);
    r.setEndAfter(last);
    r.deleteContents();
    return;
  }
  for (;;) {
    const next = from.nextSibling!;
    parent.removeChild(from);
    if (from === last) return;
    from = next;
  }
}

// ---------------------------------------------------------------------------
// Elements and properties
// ---------------------------------------------------------------------------

/** An element from a descriptor; `existing`: the one hydration took over, filled instead. */
function createElement(tag: string, props: Record<string, unknown>, existing?: Element): Element {
  const svg = inSVG || tag === "svg";
  const el = existing ?? (svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag));
  let ref: ((el: Element) => void) | undefined;
  for (const key in props) {
    if (key === "children" || key === "$tie") continue;
    if (key === "ref") {
      ref = props.ref as (el: Element) => void;
      continue;
    }
    setProp(el, key, props[key], svg);
  }
  const c = props.children;
  if (c != null) {
    if (isText(c)) {
      if (existing === undefined) el.textContent = String(c);
    } else children(el, c, svg && tag !== "foreignObject");
  }
  selectPending(el);
  if (tag === "a" && "href" in props) $link(el, 1);
  if (ref !== undefined) ref(el);
  (props.$tie as Tie | undefined)?.(el, props);
  return el;
}

/**
 * In development: a component's attribute that the compiler did not see. Nothing ties it, as an app that writes none
 * carries none of them; the server's HTML has its roles, so the page looks right (#701).
 */
function untied(el: Element, key: string, value: unknown) {
  if ((UI.has(key) || (key === "open" && el.localName === "details")) && isSignal(typeof value === "function" ? untrack(value as () => unknown) : value))
    console.warn(`fk: <${el.localName} ${key}> does nothing: ${key} came in an object spread on it, or through the JSX runtime. Write ${key}={…} on the element or its component, in a module built with fk's plugin (fk dev, fk build; in tests, its preload)`);
}

function setProp(el: Element, key: string, value: unknown, svg: boolean) {
  // enter and leave are the compiler's (see $enter, $leave), never attributes: noted, for the `$tie` of a component
  // that was given them to tie them to this element (see uiRef in codegen.ts, #643)
  if (key === "enter" || key === "leave") {
    (el as unknown as Bag)["$$" + key] = true;
    // (not tied: they came in an object, or in JSX the compiler did not see)
    if (process.env.NODE_ENV !== "production")
      queueMicrotask(() => (el as Entering & Leaving)[key === "enter" ? "$e" : "$l"] === undefined && console.warn(`fk: <${el.localName} ${key}> does not animate: ${key} came in an object spread on it, or through the JSX runtime. Write ${key} on the element or its component, in a module built with fk's plugin (fk dev, fk build; in tests, its preload)`));
    return;
  }
  // events: onClick, onInput, on:custom-event (any case: HTML reads
  // ONCLICK as onclick, so a spread's key in capitals is an event too)
  if ((key.charCodeAt(0) | 32) === 111 && (key.charCodeAt(1) | 32) === 110) {
    // only a function: a string would become an attribute the browser runs
    // as code (onclick="…"), from data spread on the element
    if (typeof value !== "function") {
      if (process.env.NODE_ENV !== "production" && value != null && value !== false)
        console.warn(`fk: ${key} takes a function, got ${typeof value}: ignored (a string is never set as an inline handler)`);
      return;
    }
    const custom = key.charCodeAt(2) === 58; /* : */
    const name = custom ? key.slice(3) : key.slice(2).toLowerCase();
    if (!custom && DELEGATED.has(name)) {
      (el as unknown as Bag)["$$" + name] = value;
      delegate(name);
    } else {
      (el as unknown as Bag)["$$on" + name] = value;
      el.addEventListener(name, direct);
    }
    return;
  }
  // (a signal: bound below, its value set as it changes)
  if (key === "style" && value !== null && typeof value === "object" && !isSignal(value)) {
    const style = (el as HTMLElement).style;
    for (const k in value) {
      const v = (value as Bag)[k];
      if (reactive(v)) bind(updateStyle, style, v, k, false);
      else setStyle(style, k, v);
    }
    return;
  }
  // an object of classes, each live on its own (`class={{ active: () => on.value }}`)
  if (key === "class" && value !== null && typeof value === "object" && !isSignal(value)) {
    const list = el.classList;
    for (const k in value) {
      const v = (value as Bag)[k];
      if (!reactive(v)) {
        if (v) toggle(list, k, true);
      } else if (oneClass(k)) bind(updateToggle, list, v, k, false);
      // (several classes: each bound, split once)
      else for (const c of k.split(/\s+/)) if (c !== "") bind(updateToggle, list, v, c, false);
    }
    return;
  }
  if (process.env.NODE_ENV !== "production") untied(el, key, value);
  // (a spread's key may be any text: setAttribute would throw, and stop the page)
  if (!named(key)) return;
  value = urlOrValue(value);
  if (reactive(value)) bind(updateProp, el, value, key, svg);
  else assign(el, key, value, svg);
  asDefault(el as unknown as Bag, key);
}

function setStyle(style: CSSStyleDeclaration, key: string, value: unknown) {
  if (key.includes("-")) {
    if (value == null || value === false) style.removeProperty(key);
    else style.setProperty(key, String(value));
  } else if (!cssKey(key)) {
    if (process.env.NODE_ENV !== "production") console.warn(`fk: style's ${JSON.stringify(key)} is not a CSS property: left out`);
  } else (style as unknown as Bag)[key] = value == null || value === false ? "" : value;
}

function assign(el: Element, key: string, value: unknown, svg: boolean) {
  if (key === "class") {
    // an object toggles its keys; any other value: the DOM makes it a string
    if (value !== null && typeof value === "object") toggleClasses(el, value as Bag);
    else if (!svg) setClassName(el as HTMLElement, value);
    // (an SVG element's className is no string: its attribute)
    else if (value == null || typeof value === "boolean") el.removeAttribute("class");
    else el.setAttribute("class", value as string);
    return;
  }
  if (key === "style") {
    const style = (el as HTMLElement).style;
    // what the last value set and this one does not: gone (an object after another, or after a string)
    const prev = (el as unknown as Bag).$$style;
    if (value == null) el.removeAttribute("style");
    else if (typeof value === "string") style.cssText = value;
    else {
      if (typeof prev === "string") style.cssText = "";
      else if (prev != null) for (const k in prev as Bag) if (!(k in (value as Bag))) setStyle(style, k, null);
      for (const k in value as Bag) setStyle(style, k, (value as Bag)[k]);
    }
    (el as unknown as Bag).$$style = value;
    return;
  }
  if (PROPERTIES.has(key)) {
    setProperty(el as unknown as Record<string, unknown>, key, value);
    return;
  }
  setAttribute(el, key, value);
}

// ---------------------------------------------------------------------------
// Event delegation: a single listener on document per event type, and on each
// shadow root and other document fk renders in (see $listenIn)
// ---------------------------------------------------------------------------

const installed = new Set<string>();
/**
 * The shadow roots fk renders in: document's listener gets their events retargeted to their host (`change`, `submit`:
 * not at all). And the other documents, a window's that the app opened or an iframe's: it gets none of theirs.
 */
const roots = new Set<Node>();
/** What is listened to on document and on each of them, in order: `key` names it (see Root). */
type Heard = [key: string, name: string, fn: EventListener];
const heard: Heard[] = [];

/**
 * What the copies of fk on a page share: two apps built apart, a widget in a page made with fk. A root has one
 * listener for each event, and one for the components' clicks (`$on`: their keys), whichever copy adds it, and it
 * calls the handlers of all (they are on the elements), in the batch of each (`$fk`).
 */
export type Root = Node & { $on?: Set<string> };
/**
 * An event that goes through a shadow root, on its way to the document: what the listeners have done so far of its
 * path, each with the root of the tree it is in; null once the components have acted on it.
 */
export type Crossing = Event & { $by?: Map<EventTarget, Node | null> };
/** On its way down, before any of them: nothing done (a script may send the same event again). */
const sent = (e: Crossing) => {
  if (e.$by !== undefined) e.$by = undefined;
};
type Page = Document & { $fk?: typeof batchCall };

function listen(root: Root, [key, name, fn]: Heard) {
  const on = (root.$on ??= new Set());
  if (on.has(key)) return;
  on.add(key);
  root.addEventListener(name, sent, true);
  root.addEventListener(name, fn);
}

/** `fn` on the document's events and the other roots' (a component's click, after the app's own handlers). */
export function $hear(key: string, name: string, fn: EventListener) {
  const h: Heard = [key, name, fn];
  heard.push(h);
  listen(document, h);
  for (const r of roots) listen(r, h);
}

function delegate(name: string) {
  if (installed.has(name)) return;
  if (installed.size === 0) {
    const others = (document as Page).$fk;
    (document as Page).$fk = others === undefined ? batchCall : (fn, self, arg) => others(() => batchCall(fn, self, arg), null, null);
  }
  installed.add(name);
  $hear(name, name, dispatch);
}

/** `n`'s root, a shadow root (a web component's content) or another document (a popup window's, an iframe's): its events delegated there too. */
export function $listenIn(n: Node) {
  const r = n.getRootNode?.() as (Node & { host?: Element }) | undefined;
  if (r === undefined || r === document || (r.host === undefined && r.nodeType !== 9) || roots.has(r)) return;
  // (a window closed, an iframe taken out: its document is not kept)
  for (const o of roots) if (o.nodeType === 9 && (o as Document).defaultView === null) roots.delete(o);
  roots.add(r);
  for (const h of heard) listen(r, h);
}

function dispatch(this: Node, e: Event) {
  (document as Page).$fk!(bubble, this, e);
}

/** An event's path below a listener's root, the innermost first. */
export function $below(root: Node, e: Event) {
  const path = e.composedPath();
  return path.slice(0, path.indexOf(root)) as Root[];
}

/**
 * Walks from the target up to the listener's node (a document, or a shadow root: its host's handlers are document's),
 * calling the delegated handlers. Through a shadow root it is the event's path: what is in a slot is the slot's to do
 * too, then what the slot is in, as in the browser, and the roots around it leave out what it did (#677).
 */
function bubble(this: Node, e: Crossing) {
  const key = "$$" + e.type;
  let path: Root[] | undefined;
  if (this.nodeType === 11 || e.$by !== undefined) {
    const by = (e.$by ??= new Map());
    path = $below(this, e).filter((n) => !by.has(n) && by.set(n, n.getRootNode()));
  }
  let i = 0;
  let node = (path === undefined ? e.target : path[0]) as unknown as Listening | null | undefined;
  Object.defineProperty(e, "currentTarget", { configurable: true, get: () => node ?? document });
  try {
    while (node != null && (node as unknown) !== this) {
      const handler = node[key] as ((e: Event) => void) | undefined;
      if (handler !== undefined && !node.disabled) {
        handler.call(node, e);
        if (e.cancelBubble) return;
      }
      node = (path === undefined ? (node.parentNode ?? node.host) : path[++i]) as unknown as Listening | null | undefined;
    }
  } finally {
    // the walk over: the event's own currentTarget again, for the listeners after (window's)
    delete (e as unknown as Bag).currentTarget;
  }
}

/** Shared listener for non-delegated events; the handler lives on the element. */
function direct(this: Listening, e: Event) {
  batchCall(this["$$on" + e.type] as (this: Listening, e: Event) => void, this, e);
}

// ---------------------------------------------------------------------------
// Compiled templates (code emitted by src/compiler.ts; not meant to be hand-written)
// ---------------------------------------------------------------------------

function countElements(n: Node): number {
  let count = n.nodeType === 1 ? 1 : 0;
  for (let c = n.firstChild; c !== null; c = c.nextSibling) count += countElements(c);
  return count;
}

/**
 * Parses `html` once (on first use) and returns a function that clones it.
 * `svg`: 0 = HTML, 1 = SVG fragment, 2 = namespace decided by where it is
 * rendered (tags like <a> exist in both).
 */
export function $template(html: string, svg: number, elements: number): () => Node {
  const protos: (Node | null)[] = [null, null];
  // an empty HTML element (`<td></td>`, a list cell) is created rather than
  // cloned: ~18% faster (OPTIMIZATIONS 17.1). Its tag, or "" for a clone.
  let tag = "";
  return () => {
    const asSvg = svg === 1 || (svg === 2 && inSVG) ? 1 : 0;
    let proto = protos[asSvg]!;
    if (proto === null) {
      const t = document.createElement("template");
      t.innerHTML = asSvg ? `<svg>${html}</svg>` : html;
      let node = t.content.firstChild!;
      if (asSvg) node = node.firstChild!;
      // the compiler already avoids invalid nesting; this catches anything it missed (in development: a template is the same in both)
      if (process.env.NODE_ENV !== "production" && countElements(node) !== elements)
        throw new Error(`fk: the browser's HTML parser restructured this template, which nests an element where HTML does not allow it (a <div> in a <p>, a <tr> outside a table): ${html}. Nest it as HTML allows`);
      // the page's, as the elements made with createElement: a clone then
      // resolves its URLs (an <a>'s pathname, an <img>'s src) and is upgraded
      // as a custom element before it is in the page (in the template's
      // document, it has no URL: its ref read "" for an <a>'s pathname)
      proto = protos[asSvg] = document.adoptNode(node);
      if (svg === 0 && node.firstChild === null && (node as Element).attributes.length === 0) tag = (node as Element).localName;
    }
    return tag !== "" ? document.createElement(tag) : proto.cloneNode(true);
  };
}

/** A compiled component call: live props are getters on `props`. */
export function $c(type: AnyComponent, props: Record<string, unknown>): FkElement {
  // (the server renders it: said here, where the code for a tag chosen at runtime is Dynamic's)
  if (process.env.NODE_ENV !== "production" && typeof type === "string")
    throw new Error(`fk: a component's name in JSX (<T>) holds the tag name "${type}" and no component: write <Dynamic component={T}>, from "fk", for a tag chosen at runtime`);
  return new FkElement(type, props);
}

export function $tpl(clone: () => Node, wire: ((root: Node, values: Values) => void) | null, values: Values | null) {
  return new FkTemplate(clone, wire, values);
}

/** while truthy, a condition's value is the same for its branch: only turning falsy (or another falsy value) is a change */
const sameBranch = (a: unknown, b: unknown) => a === b || (!!a && !!b);

/**
 * A compiled JSX child `{a ? <X /> : <Y />}` or `{a && <X />}`: its
 * branch is made again only when `a` turns truthy or falsy, not each time
 * what `a` reads changes. Falsy with no `no` (`&&`), it shows `a` itself, as
 * JavaScript gives it (`0`).
 */
export function $if(test: () => unknown, yes: () => unknown, no?: () => unknown): () => unknown {
  const c = memo(test, { equals: sameBranch });
  return () => {
    const v = c.value;
    return v ? yes() : no === undefined ? v : no();
  };
}

// ---------------------------------------------------------------------------
// Live expressions (compiled)
// ---------------------------------------------------------------------------
//
// The compiler passes a live expression as its template's values getter
// (`values`), its `index` there, and `deref` (1 for `x.value`, compiled as
// `x`). Each helper below:
//   1. probes it (probeValue): evaluates it once, recording what it reads;
//   2. if it read a signal and its value can be applied as is (isLiveValue),
//      creates its binding from the probe (bindLive) and applies the value:
//      the expression does not run twice;
//   3. otherwise takes the plain path with plainValue(): the value itself if
//      it read nothing (`{row.id}`, or a signal returned as is, then bound
//      directly), or a getter, which then runs again.

const at = (values: Values, index: number) => values(index);
/** `x.value`: a signal is returned as is (and bound directly); anything else is read */
const atValue = (values: Values, index: number) => {
  const x = values(index);
  return isSignal(x) ? x : (x as { value: unknown }).value;
};

/** 1. Evaluates expression `index`, recording what it reads (see probe). */
const probeValue = (values: Values, deref: number | undefined, index: number) => probe(deref === 1 ? atValue : at, values, index);

/** A getter for expression `index`, for a binding that keeps one. */
const getterAt = (values: Values, deref: number | undefined, index: number) =>
  deref === 1 ? () => atValue(values, index) : () => values(index);

/** 2. Whether the probed value read a signal and is plain (not a signal or a function to read further). */
const isLiveValue = (v: unknown) => probeLive() && typeof v !== "function" && !isSignal(v);

/**
 * 2. Creates the binding of a live probed expression, already subscribed to
 * what the probe read. Text and class bindings (no `key`) call the values
 * getter with the index as their key (see getAt), so they keep no closure.
 */
function bindLive<E>(
  update: (this: Binding<E>, prev: unknown) => unknown,
  el: E,
  values: Values,
  deref: number | undefined,
  index: number,
  key: string | undefined,
  svg: boolean,
): Binding<E> {
  const indexed = key === undefined && deref !== 1;
  const src = indexed ? (values as unknown as BindingSource) : getterAt(values, deref, index);
  return promote(update, el, src, indexed ? index : key, svg);
}

/** 3. The value for the plain path: the probed value if it read nothing, else a getter. */
function plainValue(v: unknown, values: Values, deref: number | undefined, index: number): unknown {
  if (!probeLive()) return v;
  probeDrop();
  return getterAt(values, deref, index);
}

/** Dynamic attribute/property/event, same rules as JSX props. */
export function $prop(el: Element, key: string, value: unknown, svg: boolean, deref?: number, index?: number) {
  if (index !== undefined) value = plainValue(probeValue(value as Values, deref, index), value as Values, deref, index);
  setProp(el, key, value, svg);
}

/** The element's only child, same rules as JSX children. */
export function $child(el: Element, c: unknown, svg: boolean, deref?: number, index?: number) {
  if (index !== undefined) {
    const v = probeValue(c as Values, deref, index);
    // live text, or nothing to show yet (`{user.value?.name}` while loading)
    const s = probeLive() ? textOf(v) : null;
    if (s !== null) {
      // a store property's text (`{row.label}`): the text node is its sink
      if (deref === 2 && storeText(v, s, el, null, c as Values, index)) return;
      // hydrating, the server's text (checked in development)
      if (hy !== null) {
        if (process.env.NODE_ENV !== "production") hy.only(el, s);
      } else if (s !== "") el.textContent = s;
      // the text its first run would have returned (see updateChild)
      bindLive(updateChild, el, c as Values, deref, index, undefined, svg).val = s;
      return;
    }
    c = plainValue(v, c as Values, deref, index);
  }
  if (c == null) return;
  if (isText(c)) {
    if (hy === null) el.textContent = String(c);
    else if (process.env.NODE_ENV !== "production") hy.only(el, String(c));
    return;
  }
  // a signal holding text (`<td>{cell}</td>`): a text node it writes itself
  if (!trySink(el, c, svg, null)) {
    children(el, c, svg);
    // options built apart (a list's fragment) are in place only now
    selectPending(el);
  }
}

/** A child among static siblings, inserted at a `<!>` marker. */
export function $insert(parent: Node, value: unknown, marker: Node, svg: boolean, deref?: number, index?: number) {
  if (index !== undefined) {
    const v = probeValue(value as Values, deref, index);
    // live text, or nothing yet (`Total: {n.value}`, `{user.value?.name}`): a
    // text node before the marker (faster than replacing it) and a
    // closure-free binding, from the probe: the expression runs once (17.2)
    const s = probeLive() ? textOf(v) : null;
    if (s !== null) {
      if (deref === 2 && storeText(v, s, parent, marker, value as Values, index)) return;
      bindLive(updateInsert, textAt(parent, s, marker), value as Values, deref, index, undefined, svg).val = s;
      return;
    }
    value = plainValue(v, value as Values, deref, index);
  }
  // a signal holding text (`{count.value}` compiles to the signal): a text
  // node it writes itself; a memo, the same binding as above, bound to it
  if (trySink(parent, value, svg, marker)) return;
  const s = isSignal(value) ? textOf(value.peek()) : null;
  if (s !== null) {
    bind(updateInsert, textAt(parent, s, marker), value as BindingSource, undefined, svg, s);
    return;
  }
  if (reactive(value)) region(parent, value, null, marker, svg);
  else {
    insertAs(svg, parent, value, marker);
    if (hy === null) parent.removeChild(marker);
  }
}

/** class on an HTML element (resolved by the compiler). */
export function $class(el: HTMLElement, value: unknown, deref?: number, index?: number) {
  setOrBind(updateClassName, setClass, el, undefined, value, deref, index);
}

/** `class={{ active: on.value }}`, an object written in place (the compiler sends only that here), on any element. */
export function $classes(el: Element, value: unknown, deref?: number, index?: number) {
  setOrBind(updateClasses, setClasses, el, undefined, value, deref, index);
}

/** Plain attribute (resolved by the compiler). */
export function $attr(el: Element, name: string, value: unknown, deref?: number, index?: number) {
  setOrBind(updateAttribute, setAttribute, el, name, value, deref, index);
}

/** DOM property such as `value` or `checked` (resolved by the compiler). */
export function $property(el: Element, name: string, value: unknown, deref?: number, index?: number) {
  setOrBind(updateProperty, setProperty, el as unknown as Record<string, unknown>, name, value, deref, index);
  asDefault(el as unknown as Bag, name);
}

/**
 * A <select> made here, all its options in place (compiled: one with a list before an option of the template's, or with an
 * option's `disabled` set after): the one the browser chooses in the server's HTML, the last written `selected`, else the
 * first not disabled; of a list, those written so. It had chosen among the template's, and an option that comes in before
 * the chosen one changes nothing (#789).
 */
export function $pick(el: HTMLSelectElement) {
  if (hy !== null) return;
  const options = [...el.options];
  if (listed(el)) for (const o of options) o.selected = o.defaultSelected;
  else el.selectedIndex = options.indexOf((options.findLast((o) => o.defaultSelected) ?? options.find((o) => !o.matches(":disabled")))!);
}

/**
 * What $class, $attr and $property share: a live probed value is set and
 * bound from the probe, a signal or getter is bound, anything else is set once.
 */
function setOrBind<E, K extends string | undefined>(
  update: (this: Binding<E>) => void,
  set: (el: E, key: K, value: unknown) => void,
  el: E,
  key: K,
  value: unknown,
  deref: number | undefined,
  index: number | undefined,
) {
  if (index !== undefined) {
    const v = probeValue(value as Values, deref, index);
    if (isLiveValue(v)) {
      bindLive(update, el, value as Values, deref, index, key, false);
      return set(el, key, v);
    }
    value = plainValue(v, value as Values, deref, index);
  }
  value = urlOrValue(value);
  if (reactive(value)) bind(update, el, value, key, false);
  else set(el, key, value);
}

/** Delegated event; `key` is "$$" + event name. Non-functions fall back to props. */
// An event handler that is not a function (`onClick={undefined}`, `{cond && f}`)
// registers nothing, as with createElement; the generic setProp is not needed
// (and stays out of compiled apps that do not use it).
export function $on(el: Element, key: string, value: unknown) {
  if (typeof value === "function") (el as unknown as Bag)[key] = value;
}

/** Non-delegated event, with a listener on the element. */
export function $listen(el: Element, name: string, value: unknown) {
  if (typeof value === "function") {
    (el as unknown as Bag)["$$on" + name] = value;
    el.addEventListener(name, direct);
  }
}

/** Installs the document listeners for delegated events (once per module). */
export function $delegate(...names: string[]) {
  if (typeof document !== "undefined") for (const name of names) delegate(name);
}

function updateClassName(this: Binding<HTMLElement>) {
  setClassName(this.el, getAt(this));
}

const setClass = (el: HTMLElement, _: undefined, value: unknown) => setClassName(el, value);

/** `class={{ active: on.value }}`: each key on or off (a live object, evaluated again as a whole). */
/** A class object's key on or off: each of its classes (`"btn primary"`, as the server writes it; the DOM takes one, no space). */
function toggle(list: DOMTokenList, key: string, on: boolean) {
  if (oneClass(key)) list.toggle(key, on);
  else for (const c of key.split(/\s+/)) if (c !== "") list.toggle(c, on);
}

/** No space in it, nor empty (a loop: a regex test is 2.5× its time, on every update of a class object). */
function oneClass(key: string): boolean {
  for (let i = 0; i < key.length; i++) if (key.charCodeAt(i) <= 32) return false;
  return key !== "";
}

function toggleClasses(el: Element, value: Bag) {
  // the last object's keys this one has not: removed (`{ [c.value]: true }` from a to b)
  const prev = (el as unknown as Bag).$$classes as Bag | undefined;
  if (prev !== undefined) for (const k in prev) if (!(k in value) && prev[k]) toggle(el.classList, k, false);
  for (const k in value) toggle(el.classList, k, !!value[k]);
  (el as unknown as Bag).$$classes = value;
}

function updateClasses(this: Binding<Element>) {
  toggleClasses(this.el, getAt(this) as Bag);
}

const setClasses = (el: Element, _: undefined, value: unknown) => toggleClasses(el, value as Bag);

/** Writing className invalidates styles even when unchanged: skip equal values. */
function setClassName(el: HTMLElement, value: unknown) {
  // an object is written in place, `class={{ … }}` (the compiler sees it); computed, a class is a string
  if (process.env.NODE_ENV !== "production" && value !== null && typeof value === "object")
    console.warn("fk: class got an object from an expression: write the object in place, class={{ active: on.value }}, or give a string");
  // false, true, null, undefined: no class, as the server writes none (`class={on.value && "x"}`)
  if (value == null || typeof value === "boolean") {
    if (el.hasAttribute("class")) el.removeAttribute("class");
    return;
  }
  const v = value as string;
  if (el.className !== v) el.className = v;
}

function updateAttribute(this: Binding<Element>) {
  setAttribute(this.el, this.key as string, get(this.src));
}

// DOM properties (value, checked…) are written by name: the target is the
// element seen as a property bag, the one place where the DOM types cannot help
function updateProperty(this: Binding<Record<string, unknown>>) {
  setProperty(this.el, this.key as string, get(this.src));
}

function setProperty(el: Record<string, unknown>, key: string, value: unknown) {
  const none = value == null;
  // null: the property as the element starts (a media element's volume and rates 1, its pitch kept; its time not sought)
  if (none) {
    if (key === "currentTime") return;
    // (the attribute, which "" is not the same as: a checkbox with none is "on", an <option> its text)
    if (key === "value" && valued(el)) return (el as unknown as Element).removeAttribute(key);
    value = key === "preservesPitch" ? true : key === "volume" || key.endsWith("aybackRate") ? 1 : "";
  }
  // a <select> made with no value given: what the server's HTML has (see unset)
  const own = none && key === "value" && el.nodeName === "SELECT" && !("$$value" in el);
  if (hy !== null && hy.stays(el as unknown as Element, key, own ? null : value)) value = el[key];
  else if (own) unset(el as unknown as HTMLSelectElement);
  else if (key !== "value" || el.nodeName !== "INPUT" || !typing(el as unknown as HTMLInputElement, value)) el[key] = value;
  // a <select>'s value: kept, and set again when its children change (its options come
  // after it, load later, or are made again: the selected one gone, the browser picks the first)
  if (key === "value" && el.nodeName === "SELECT") {
    // the reader's pick replaces it (a change of options keeps their choice)
    if (!("$$value" in el)) (el as unknown as Element).addEventListener("change", picked);
    // (null: none given yet)
    el.$$value = value !== "" ? value : own ? null : undefined;
    // back to no value, with no option of "": the first one
    const s = el as unknown as HTMLSelectElement;
    if (none && !own && s.selectedIndex < 0 && !listed(s)) s.selectedIndex = [...s.options].findIndex((o) => !o.matches(":disabled"));
  }
  else if (key === "value" && el.nodeName === "INPUT") hold(el, value);
}

/** Where `value` is the attribute, and none is not "": these elements, and an <input> of these types. */
const valued = (el: Bag) => /^(?:LI|METER|OPTION|PROGRESS|checkbox|radio|submit|reset)$/.test((el.nodeName === "INPUT" ? el.type : el.nodeName) as string);

/**
 * Whether `value` is what the reader is typing in `el`. While that is no number or date yet ("-", "1e", the month's 0)
 * the browser gives "", and what the app does with it comes back here: "" written again would empty the field.
 */
const typing = (el: HTMLInputElement, value: unknown) =>
  // (NaN: a signal that holds `valueAsNumber`; it has 0 for "-0", on the way to -0.5)
  (el.value === (Number.isNaN(value) ? "" : String(value)) || (value === 0 && el.value === "-0")) && (el.getRootNode() as Document).activeElement === el;

/**
 * A <select> given no value: its option of "" ("Choose a plan", which may be disabled) is the one chosen, unless the app
 * wrote another `selected`; with none, it is the browser's to choose. The server's HTML says the same (see its $ssel).
 */
function unset(el: HTMLSelectElement) {
  const options = [...el.options];
  const i = options.some((o) => o.defaultSelected) ? -1 : options.findIndex((o) => o.value === "");
  if (i >= 0) el.selectedIndex = i;
}

/** Whether a <select> shows its options as a list, with none chosen until the reader does. */
const listed = (el: HTMLSelectElement) => el.multiple || el.size > 1;

/** Keeps what an <input> was given, and what the browser made of it (see setAttribute). */
function hold(el: Bag, value: unknown) {
  el.$$value = value;
  el.$$held = el.value;
  // cut to 100, and the reader stops at 100: it is what they chose now (before the app's own handler, which may give another)
  if (el.type === "range" && el.$$held !== String(value)) (el as unknown as Element).addEventListener("input", chosen, true);
}

function chosen(this: Bag) {
  this.$$held = undefined;
}

/**
 * What a form's reset goes back to: a field made here has the value it comes with as its default, which the server's
 * HTML gives by an attribute (or a textarea's text). A default written with it stays, an empty one too. So does what
 * a field in the page has, when a live spread gives it a value: only a <select>'s options may come after it (`late`).
 */
function asDefault(el: Bag, key: string, late = false) {
  if (key.startsWith("default")) el["$$" + key.toLowerCase()] = true;
  if ((key !== "value" && key !== "checked" && key !== "selected") || (hy === null && !late && el.isConnected)) return;
  if (key === "value" && el.nodeName === "SELECT") {
    const s = el as unknown as HTMLSelectElement;
    const o = s.selectedOptions[0];
    // (none yet: its options come after, see selectPending)
    const given = el.$$value !== null;
    el.$$due = given ? o === undefined : s.options.length === 0;
    // (no value given: the browser's choice is no default, the server marks none either, but for the one of "")
    if (o !== undefined && hy === null && (given || o.value === "")) o.defaultSelected = true;
  } else if (hy !== null || el["$$default" + key]) return;
  else if (key === "checked") el.defaultChecked = el.checked;
  else if (key === "selected") el.defaultSelected = el.selected;
  // (an <output>'s default is its text; an <input>'s value as it was given, which a range may hold only later; a
  // checkbox's is the attribute already)
  else if (el.nodeName !== "OUTPUT" && !valued(el)) {
    const v = String(el.$$value ?? el.value);
    if (v !== el.defaultValue) el.defaultValue = v;
  }
}

function picked(this: Bag) {
  this.$$value = this.value;
}

/** Sets a <select>'s value again (see setProperty) once its options changed, if it is not the one selected. */
function selectPending(el: Node) {
  const v = (el as unknown as Bag).$$value;
  if (v === null && (el as unknown as Bag).$$due) unset(el as HTMLSelectElement);
  if (v != null && (el as unknown as Bag).value !== String(v)) (el as unknown as Bag).value = v;
  if ((el as unknown as Bag).$$due) asDefault(el as unknown as Bag, "value", true);
}

function setAttribute(el: Element, key: string, value: unknown) {
  // (what a getter gives: `action={on.value ? fn : undefined}`)
  value = urlOrValue(value);
  if (typeof value === "boolean") value = enumerated(key, value) ?? value;
  // a range is held to the limits it has as its value is set (150 is 100 until `max={200}` comes), and what was cut
  // does not come back with them: its value is set again, unless the reader has moved it since
  const held = (key === "max" || key === "min" || key === "step" || key === "type") && (el as unknown as Bag).$$held;
  const again = typeof held === "string" && (el as HTMLInputElement).value === held;
  // the text written, whatever the value (an array, a URL object: what it says is what is checked)
  const v = value === true ? "" : String(value);
  if (value == null || value === false) el.removeAttribute(key);
  // a javascript: URL from data: left out, never code a click runs (see scriptUrl)
  else if (scriptUrl(key, v)) {
    if (process.env.NODE_ENV !== "production") console.warn(scriptUrlWarning(key, v));
    el.removeAttribute(key);
  }
  // under a deploy base (fk build --base), an app's absolute URL gets it (a build without one: this check is gone)
  // (read where it is used: a build's define writes "" there, and the whole check is dropped)
  else el.setAttribute(key, (process.env.FK_BASE ?? "") !== "" && URL_ATTRS.has(key) && value !== true ? baseUrl(process.env.FK_BASE!, key, v) : v);
  if (again && (el as HTMLInputElement).type === "range") {
    (el as unknown as Bag).value = (el as unknown as Bag).$$value;
    hold(el as unknown as Bag, (el as unknown as Bag).$$value);
  }
  // a <select> being made whose options came before its `multiple` or `size`: the browser chose one by then, the first
  // or the last written `selected`. In a list, those written so, all of them, or none
  if ((key === "multiple" || key === "size") && el.nodeName === "SELECT" && !el.isConnected) {
    const s = el as HTMLSelectElement;
    if (listed(s) && (el as unknown as Bag).$$value == null) for (const o of s.options) o.selected = o.defaultSelected;
  }
}

/** What the compiler ties a component's element by (see uiRef in codegen.ts): called with the props the element was given. */
type Tie = (el: Element, props: object) => void;

export function $ref(el: Element, fn: unknown) {
  if (typeof fn === "function") fn(el);
}

// ---------------------------------------------------------------------------
// enter and leave (compiled): an element's animation as it comes and goes
// ---------------------------------------------------------------------------

/** An element's `enter` or `leave`: it animates the element; fk waits for what `leave` returns (a promise, a tween) and for the element's animations. */
type Animate = (el: Element, leaving: boolean) => unknown;
/**
 * An app's `enter` or `leave` called: what it returns. One that throws is one that animates nothing, its error reported
 * (the console, the window's error event): what it was to animate still opens, closes and goes (#786).
 */
export function $plays(fn: Animate, el: Element, leaving: boolean): unknown {
  try {
    return fn(el, leaving);
  } catch (e) {
    globalThis.reportError?.(e);
  }
}
/** An element written with `leave`: what animates it (true: its CSS), and, leaving, what it waits for. */
type Leaving = Node & { $l?: Animate | true; $w?: unknown[] };

/**
 * What removes nodes asks first (clearRange, through which every removal goes):
 * true when it removed them itself, keeping the elements written with
 * `leave` until they have animated. Undefined in an app without `leave`.
 */
let leaving: ((parent: Node, from: Node, last: Node, next: unknown) => boolean) | undefined;

/**
 * The elements whose exits started in this change: their animations read,
 * and each marked, once every exit has started (a list removes row by row:
 * reading or changing a style after each start computes the style again each
 * time, 1,000 rows 2.7 s instead of 0.1).
 */
let going: Leaving[] = [];

/** The nodes from `from` to `last` removed, but those written with `leave`, which go once animated. */
function leaveRange(parent: Node, from: Node, last: Node, next: unknown): boolean {
  // another page in the place of this one: it waits for no exit, or the two would show, one above the other
  if (next !== undefined && next === turned.to) return false;
  // none among them: fk removes them as it does
  for (let n = from as Leaving; n.$l === undefined; n = n.nextSibling!) if (n === last) return false;
  for (let n: Leaving | null = from; n !== null; ) {
    const next: Node | null = n === last ? null : n.nextSibling;
    const a = n.$l;
    if (a === undefined) parent.removeChild(n);
    // (one that is leaving already goes on: its branch changed again, #636)
    else if (n.$w === undefined) {
      // what to wait for: what its function returns (an Animation's end, a promise, a tween)
      const r = a === true ? a : $plays(a, n as Element, true);
      n.$w = [(r as Animation | null)?.finished ?? r];
      if (going.push(n) === 1) queueMicrotask(gone);
    }
    n = next;
  }
  return true;
}

/**
 * Whether an exit that just started waits for `a`: one that started with it (no frame of it drawn yet)
 * and comes to an end (not one that repeats for ever, is paused, follows the scroll, or has no timeline
 * to play on: pending for good in Chrome). One that played already is not the exit's: waited for, a
 * spinner kept its dialog open for good (#600). Pending, or at its 0: Chrome starts a transition that
 * takes the place of one still running (closed while it opens) at once, at 0 or 1e-12 off it.
 */
export const $exits = (a: Animation) =>
  (a.pending || Math.abs(a.currentTime as number) < 1) && a.timeline !== null && a.playState !== "paused" && Number.isFinite(a.effect?.getComputedTiming().endTime);

/** Each element that started its exit marked, and removed once what it waits for ends. */
function gone() {
  const list = going;
  going = [];
  let css = false;
  // every element leaving marked, for the CSS (its exit, `pointer-events: none`);
  // `inert` instead: 70 ms more for 1,000 rows
  for (const el of list) css = (el as Element).setAttribute("data-leaving", "") ?? (css || el.$w![0] === true);
  // `leave` alone: the CSS's transitions to data-leaving (computing the style
  // starts them), of the elements and of what is inside them, read once. Asked
  // of each element, the browser goes through the whole document's each time
  // (1,000 rows: 380 ms instead of 1)
  if (css)
    for (const a of document.getAnimations())
      for (let t = (a.effect as KeyframeEffect | null)?.target as Leaving | null | undefined; t != null; t = t.parentNode)
        if (t.$w) {
          if ($exits(a)) t.$w.push(a.finished);
          break;
        }
  for (const el of list) {
    // (its `$w` too: the same element may be shown again, and leave again)
    const rm = () => ((el.$w = undefined), (el as Element).remove());
    Promise.all(el.$w!).then(rm, rm);
  }
}

/** `leave` (compiled): `el` animates before it is removed, by `fn`, or by its CSS (`[data-leaving]`) when written alone. */
export function $leave(el: Element, fn: unknown) {
  leaving = leaveRange;
  if (typeof fn === "function" || fn === true) (el as Leaving).$l = fn as Animate | true;
}

/** The elements created in this change with `enter`: each animated once it is in the page. */
let entering: Entering[] = [];

/** An element written with `enter`: what animates it; a dialog's or a popover's (`$o`) plays as it opens, each time (see popup.ts). */
type Entering = Element & { $e?: Animate; $o?: true };

/**
 * `enter` (compiled): `fn` animates `el` once it is in the page; not hydrating (the server's element is already shown).
 * Given twice, the last one, once: a component given `enter` ties it to its element, and may write it there too (#643).
 */
export function $enter(el: Element, fn: unknown) {
  if (typeof fn !== "function") return;
  (el as Entering).$e = fn as Animate;
  // one microtask for the whole change (a list's 1,000 rows), not one each
  if (hy === null && entering.push(el) === 1) queueMicrotask(entered);
}

function entered() {
  const list = entering;
  entering = [];
  for (const el of new Set(list)) el.$o || $plays(el.$e!, el, false);
}

// ---------------------------------------------------------------------------
// Spread props (compiled): `<a {...props}>`, `<C {...a} b={1}>`, `({ x, ...rest })`
// ---------------------------------------------------------------------------

/**
 * What a live spread (see $live) goes through as its props are merged with
 * others, given on without some (`skip`) or set on an element: undefined for
 * props that hold none, and in an app without one, which carries none of it.
 */
let mergeLive: typeof overLive | undefined;
let spreadLive: typeof setLive | undefined;

/**
 * One props object from several, in order (a later one wins a key). A key
 * that is a getter in its source stays a getter: spreading never reads a live
 * prop early. The keys are those the sources have when merged, but a live
 * spread's, which come and go (see $live).
 */
export function $merge(...sources: unknown[]): Record<string, unknown> {
  let out = mergeLive?.(sources);
  if (out === undefined) {
    out = {};
    for (const s of sources) if (s != null) copyProps(out, s as Bag);
  }
  return out;
}

/** The props not destructured by name (`...rest`), getters kept. */
export function $rest(props: Record<string, unknown>, used: string[]): Record<string, unknown> {
  return mergeLive?.([props], used) ?? copyProps({}, props, used);
}

// (server/dom.ts has the same: one module for both moved it away from the code
// like it in this bundle, and cost the browser 48 bytes of brotli)
function copyProps(out: Record<string, unknown>, s: Bag, skip?: string[]) {
  // a store's keys are all live: its proxy tracks them on read
  const store = s[RAW] !== undefined;
  for (const k of Object.keys(s)) {
    if (skip?.includes(k)) continue;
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

/**
 * Spread props on a compiled element. A getter prop, or any key of a store,
 * is live (bound like `title={x.value}`); an event handler or a `ref` is read
 * once, as when written out. `children` fill the element only if the JSX
 * gives it none.
 */
export function $spread(el: Element, props: Record<string, unknown> | null | undefined, svg: boolean, hasChildren: boolean) {
  if (props == null || spreadLive?.(el, props, svg, hasChildren)) return;
  const store = (props as Bag)[RAW] !== undefined;
  for (const k of Object.keys(props)) {
    // markup as it is (innerHTML, srcdoc): only written in the JSX, never from data
    if (k === "key" || isMarkup(k)) {
      if (process.env.NODE_ENV !== "production" && k !== "key" && props[k] != null) console.warn(markupWarning(k));
      continue;
    }
    const getter = store || Object.getOwnPropertyDescriptor(props, k)!.get !== undefined;
    if (k === "ref") $ref(el, props.ref);
    else if (k === "children") {
      // the element's own children, as createElement's (the server writes them with no region markers)
      // (in the element's namespace: while wiring a template, inSVG is not its)
      if (!hasChildren) children(el, getter ? () => props.children : props.children, svg && el.localName !== "foreignObject");
      // (a <select>'s options, after its value: `<select {...props} />`)
      selectPending(el);
    } else if (k !== "$tie") setProp(el, k, getter && !((k.charCodeAt(0) | 32) === 111 && (k.charCodeAt(1) | 32) === 110) /* on, any case */ ? () => props[k] : props[k], svg);
  }
  // what a component was given, tied to its element once it has all the rest (its id, its data-popover); not a
  // `ref`, as the component may have one of its own there (see uiRef in codegen.ts, #698)
  (props.$tie as Tie | undefined)?.(el, props);
}

// ---------------------------------------------------------------------------
// Live spreads (compiled): `<a {...(on.value ? { title } : {})}>`, `<C {...p.attrs}>`
// ---------------------------------------------------------------------------
//
// The object is made again as what it reads changes, and its keys come and go.
// So its props are a proxy that looks a key up in its sources (the spreads and
// what is written between them) as it is read: the last one that has it wins,
// and one gone shows the source before. Each key read has a memo of what gives
// it: only a key whose value changed updates, not all of the object's.

/** One of the objects props are merged from: a memo of a live spread's, or `{ value }` of any other. */
type Props = { readonly value: unknown };
/** The sources of a live spread, and of props that hold one. */
const LIVE = /* @__PURE__ */ Symbol();
const sourcesOf = (props: unknown) => (props as { [LIVE]?: Props[] } | null | undefined)?.[LIVE];

/**
 * What gives a key: `[object]` to read it from (a getter's, a store's: what
 * reads the key follows it there, so children are not made again as another
 * source changes), `[null, value]`, or nothing, `[]`.
 */
type Given = [from?: Bag | null, value?: unknown];
const sameGiven = (a: Given, b: Given) => a.length === b.length && a[0] === b[0] && a[1] === b[1];

/** What a live spread's props are read from; the handler of their proxy, whose own object is `own`. */
class LiveProps implements ProxyHandler<Bag> {
  declare sources: Props[];
  /** how many of the sources, from the first, may change what they give: what comes after always wins, and is copied to `own` */
  declare n: number;
  declare skip: string[] | undefined;
  declare own: Bag;
  /** its memos' owner, whoever reads a key first */
  declare owner: Owner | null;
  declare memos: Record<string, ReadonlySignal<Given>>;
  constructor(sources: Props[], n: number, skip: string[] | undefined) {
    this.sources = sources;
    this.n = n;
    this.skip = skip;
    this.own = {};
    for (const s of sources.slice(n)) copyProps(this.own, Object(s.value), skip);
    this.owner = getOwner();
    this.memos = Object.create(null);
  }
  find(k: string): Given {
    if (!this.skip?.includes(k))
      for (let i = this.n; i-- > 0; ) {
        // (Object: `on.value && {…}` may be false)
        const o = Object(this.sources[i]!.value) as Bag;
        // (`in`: a store and live props track it, for a key that comes or goes)
        const d = k in o ? Object.getOwnPropertyDescriptor(o, k) : undefined;
        if (d?.enumerable) return d.get !== undefined || o[RAW] !== undefined ? [o] : [null, d.value];
      }
    return [];
  }
  given(k: string): Given {
    // (read once, as a handler when its event comes: no memo)
    return tracking() ? (this.memos[k] ??= runWithOwner(this.owner, () => memo(() => this.find(k), { equals: sameGiven }))).value : this.find(k);
  }
  keys(): Set<string> {
    const out = new Set<string>();
    for (const s of this.sources) for (const k of Object.keys(Object(s.value))) if (!this.skip?.includes(k)) out.add(k);
    return out;
  }
  get(own: Bag, k: string | symbol, props?: unknown): unknown {
    if (k === LIVE) return this.skip === undefined ? this.sources : [{ value: props }];
    if (typeof k === "symbol" || Object.hasOwn(own, k)) return own[k as string];
    const g = this.given(k);
    return g[0] ? g[0][k] : g.length > 0 ? g[1] : own[k];
  }
  has(own: Bag, k: string | symbol): boolean {
    return k in own || (typeof k === "string" && this.given(k).length > 0);
  }
  ownKeys(own: Bag): (string | symbol)[] {
    return [...new Set([...this.keys(), ...Reflect.ownKeys(own)])];
  }
  /** A getter, but for its own: whoever takes a value for a prop that does not change is right. */
  getOwnPropertyDescriptor(own: Bag, k: string | symbol): PropertyDescriptor | undefined {
    return (
      Object.getOwnPropertyDescriptor(own, k) ??
      (typeof k === "string" && this.find(k).length > 0 ? { get: () => this.get(own, k), enumerable: true, configurable: true } : undefined)
    );
  }
}

/** What props over `from`, in order, without `skip`, are read from: undefined if none of them holds a live spread. */
function liveOver(from: unknown[], skip?: string[]): LiveProps | undefined {
  // (props that hold one give their sources: a key is looked up once)
  const sources = from.flatMap((s) => sourcesOf(s) ?? [{ value: s }]);
  const n = sources.findLastIndex((s) => isSignal(s) || sourcesOf(s.value) !== undefined) + 1;
  return n > 0 ? new LiveProps(sources, n, skip) : undefined;
}

/** The same, as props (see $merge, $rest). */
function overLive(from: unknown[], skip?: string[]): Bag | undefined {
  const live = liveOver(from, skip);
  return live && new Proxy(live.own, live);
}

/**
 * Live props on an element: each key set once, as it first comes, and bound
 * from then on, outside the effect that finds it, so nothing is made again. A
 * handler is one listener that calls what the spread gives as the event
 * comes (nothing once it is gone); a `ref` is called once.
 */
function setLive(el: Element, from: Bag, svg: boolean, hasChildren: boolean): true | undefined {
  const live = liveOver([from]);
  if (live === undefined) return undefined;
  const { own, owner } = live;
  const seen = new Set<string>();
  renderEffect(() => {
    let added: Bag | undefined;
    for (const k of live.keys()) {
      if (seen.has(k)) continue;
      seen.add(k);
      const read = () => live.get(own, k);
      let d = Object.getOwnPropertyDescriptor(own, k);
      if (d === undefined || d.get !== undefined) {
        if (process.env.NODE_ENV !== "production") untied(el, k, read);
        d = { get: k === "ref" || k === "$tie" || k === "children" ? read : () => plain(k, read()), enumerable: true };
        if (/^on/i.test(k)) {
          // (a string, never set: said once, by setProp)
          if (process.env.NODE_ENV !== "production" && typeof untrack(read) !== "function") setProp(el, k, untrack(read), svg);
          d = {
            value(this: Element, e: Event) {
              const f = read();
              if (typeof f === "function") f.call(this, e);
            },
            enumerable: true,
          };
        }
      }
      Object.defineProperty((added ??= {}), k, d);
    }
    if (added !== undefined) runWithOwner(owner, () => $spread(el, added, svg, hasChildren));
  });
  return true;
}

/** A live prop's value, as its binding sets it whole: a signal or a function read, in a `class` or `style` object too. */
function plain(key: string, value: unknown): unknown {
  const v = readThrough(value);
  if ((key !== "class" && key !== "style") || typeof v !== "object" || v === null) return v;
  const out: Bag = {};
  for (const k in v) out[k] = readThrough((v as Bag)[k]);
  // (the classes as a string: with an object's toggled one by one, a string before it would stay)
  return key === "style" ? out : Object.keys(out).filter((k) => out[k]).join(" ");
}

/**
 * A spread's expression that may read a signal: live if it does (see above),
 * else its object as it is, with nothing made for it (`{...row.attrs}`). For
 * $merge or $spread only.
 */
export function $live(fn: () => unknown): unknown {
  const v = probe(fn, undefined, undefined);
  if (!probeLive()) return v;
  probeDrop();
  mergeLive = overLive;
  spreadLive = setLive;
  // (never equal: an object changed in place and written again is looked at again)
  return { [LIVE]: [memo(fn, { equals: false })] };
}

// ---------------------------------------------------------------------------
// High-level API
// ---------------------------------------------------------------------------

/** Mounts the app into `container`, after what it has. Returns a function that unmounts it: its own nodes, not the container's others. */
export function render(code: unknown, container: Element): () => void {
  $listenIn(container);
  // (hydrating, all the container has is the app's: the server's comments too)
  const whole = hy !== null;
  return createRoot((dispose) => {
    const f = insert(container, typeof code === "function" && !(code instanceof FkElement) ? untrack(code as () => unknown) : code);
    const l = tail;
    return () => {
      const own: Node[] = [];
      if (!whole && f !== null) for (let n: Node | null = nodeOf(f), end = lastOf(l); n !== null; n = n === end ? null : n.nextSibling) own.push(n);
      dispose();
      if (whole) container.textContent = "";
      else for (const n of own) if (n.parentNode === container) container.removeChild(n);
    };
  }, null);
}

/** Resolves `value` into DOM nodes right away (useful for refs and Providers). */
export function resolve(value: unknown): DocumentFragment {
  const frag = document.createDocumentFragment();
  // where it begins, for whatever inserts it (see insert); hydrating, the
  // nodes are taken over in place and the fragment stays empty
  const f = ((frag as Filled).$h = hy !== null ? hy.adopt(value) : insert(frag, value, null));
  if (f !== null) (frag as Filled).$t = tail;
  return frag;
}

/** A component's children for resolve(): read where they show if they are live (`{count.value} items`), so they go on updating (#396). */
const kidsOf = (props: { children?: unknown }): unknown =>
  Object.getOwnPropertyDescriptor(props, "children")?.get === undefined ? props.children : () => props.children;

/** Runs after the current component has been inserted into the DOM. */
export function onMount(fn: () => void): void {
  const owner = getOwner();
  queueMicrotask(() => {
    if (owner !== null && owner.disposed) return;
    // (an error: to the boundary around it, as an effect's)
    try {
      runWithOwner(owner, () => untrack(fn));
    } catch (e) {
      fail(owner, e);
    }
  });
}

/**
 * A value passed down without props: `const Theme = context("light")`;
 * `<Theme value="dark">…</Theme>` gives it to what is inside, and
 * `Theme.value` reads the nearest one around (else the default).
 */
export function context<T>(defaultValue: T): Context<T> {
  // the provider's props kept, not its value read once: `value={theme.value}` stays live, as any JSX expression
  const c = ((props: { value: T; children?: any }) => runWithContext(c as never, { [PROVIDED]: props }, () => resolve(kidsOf(props)))) as Context<T>;
  (c as { id: symbol }).id = Symbol("fk.context");
  (c as { defaultValue: T }).defaultValue = defaultValue;
  Object.defineProperty(c, "value", {
    get: () => {
      const v = readContext(c) as T | { [PROVIDED]: { value: T } };
      return typeof v === "object" && v !== null && PROVIDED in v ? v[PROVIDED].value : v;
    },
  });
  return c;
}
/** A provider's props, as a context holds them (see context). */
const PROVIDED = Symbol();

// ---------------------------------------------------------------------------
// Control flow
// ---------------------------------------------------------------------------

/**
 * One case of a `Switch`. It renders nothing by itself: the Switch reads its
 * props (`when`, `children`) without calling it.
 */
export function Match<T>(_props: {
  when: Reactive<T>;
  /** content, or a function of the (truthy) value: `{(user) => <p>{user.name}</p>}` */
  children?: ((value: NonNullable<T>) => unknown) | object | string | number | bigint | boolean | null;
}): null {
  return null;
}

/** The winning case of a Switch: its index (-1: none) and, for a keyed case, its value. */
interface Win {
  i: number;
  v: unknown;
}

/**
 * Renders the first `Match` whose `when` is truthy, or `fallback`. The
 * conditions are read in order up to the first truthy one: a change in a
 * later one runs nothing. While the same case wins, its content is kept (a
 * keyed case, `{(v) => …}`, is created again when its value changes).
 * `Match` cases are direct children (or inside a fragment).
 */
export function Switch(props: { fallback?: any; children?: any }) {
  const cases: Record<string, unknown>[] = [];
  collectCases(prop(props, "children"), cases);
  // per case: its keyed callback, if it has one (a plain function value
  // taking the value; compiled children may be a getter, read only when shown)
  const keyed: (((v: unknown) => unknown) | undefined)[] = [];
  for (let i = 0; i < cases.length; i++) {
    const c = plainChildren(cases[i]!);
    keyed.push(typeof c === "function" && c.length > 0 ? (c as (v: unknown) => unknown) : undefined);
  }
  const win = memo<Win>(
    () => {
      for (let i = 0; i < cases.length; i++) {
        const v = access(prop(cases[i]!, "when"));
        if (v) return { i, v };
      }
      return { i: -1, v: undefined };
    },
    { equals: (a, b) => a.i === b.i && (keyed[a.i] === undefined || a.v === b.v) },
  );
  return () => {
    const w = win.value;
    if (w.i < 0) return prop(props, "fallback") ?? null;
    const k = keyed[w.i];
    return k !== undefined ? untrack(() => k(w.v)) : prop(cases[w.i]!, "children");
  };
}

/** The props of every `Match` in `children` (arrays and fragments flattened). */
function collectCases(c: unknown, out: Record<string, unknown>[]) {
  if (Array.isArray(c)) for (let i = 0; i < c.length; i++) collectCases(c[i], out);
  else if (c instanceof FkElement) {
    if (c.type === Match) out.push(c.props);
    else if (c.type === Fragment) collectCases(c.props.children, out);
  }
}

/**
 * Shows `fallback` instead of `children` when they throw: while being
 * created, or later in an update (a binding, a memo, an effect inside them).
 * The children are disposed. `fallback` may be a function of the error and a
 * `reset` that creates the children again: `(err, reset) => …`. Errors in
 * event handlers and timers are not caught (they are not part of rendering),
 * nor errors of the fallback itself, which go to the boundary around this one.
 */
const ErrorContext: ContextKey<(e: unknown) => void> = { id: /* @__PURE__ */ Symbol("fk.error"), defaultValue: () => {} };

/** The nearest boundary around `node` takes its error (see catchErrors); each one, `shared`: the router shows its routes there. */
function toBoundary(node: Owner, e: unknown): boolean {
  for (let o: Owner | null = node; o !== null; o = o.owner) {
    const c = o.context;
    if (c != null && ErrorContext.id in c) {
      (c[ErrorContext.id] as (e: unknown) => void)(e);
      if (e !== shared) return true;
    }
  }
  return false;
}

/**
 * Hydrating, an ErrorBoundary whose content failed on the server for a
 * route's load, which wrote so before the fallback (`<!--!,n,kids,n,kids-->`,
 * see src/server/dom.ts): the fallback (`show`) is taken over at once, with an
 * error in place of the server's, whose message stays on the page and is not
 * sent apart. The content does not run, so nothing is loaded again until a
 * `reset`. The resources of the fallback, then those after the boundary, have
 * the places the server gave them (`n` and `kids`, see shared). Null: no such
 * fallback here.
 */
function caughtThere(show: (e: unknown) => unknown): [error: unknown, shown: Node] | null {
  if (hc === null || hc.nodeType !== 8) return null;
  const [mark, ...at] = (hc as Comment).data.split(",");
  if (mark !== "!") return null;
  const goTo = (i: number) => {
    const b = readContext(SuspenseContext);
    if (b !== null) {
      b.n = +at[i]!;
      b.kids = +at[i + 1]!;
    } else {
      shared.i = +at[i]!;
      shared.k = +at[i + 1]!;
    }
  };
  const parent = hp;
  const open = hc;
  const e = new Error(FAILED_THERE);
  const outer = asSent;
  let drop!: () => void;
  onCleanup(() => drop());
  goTo(0);
  hc = open.nextSibling;
  asSent = true;
  sentText = takeSent;
  let shown: Filled;
  try {
    shown = createRoot((dispose) => ((drop = dispose), resolve(show(e))));
  } catch (x) {
    // it needs what only the server's error has: the server's nodes stay, not live, and the rest of the page is
    drop();
    console.error(x);
    shown = document.createDocumentFragment();
    hp = parent;
    // (the region's end; none: the boundary is all its element holds)
    hc = open.previousSibling === null ? null : holeEnd(open.previousSibling);
    const last = hc === null ? parent.lastChild! : hc.previousSibling!;
    if (last !== open) {
      shown.$h = open.nextSibling!;
      shown.$t = last;
    }
  } finally {
    asSent = outer;
    whole = null;
  }
  goTo(2);
  return [e, shown];
}

export function ErrorBoundary(props: { fallback: any; children?: any }) {
  catchErrors(toBoundary);
  const version = signal(0);
  // [error] while the fallback shows
  let failed: [unknown] | null = null;
  // set once the router shows its routes in it (a layout's `children`)
  let outlet: unknown;
  const reset = () => {
    failed = null;
    version.value++;
  };
  // an error in a later update: show the fallback (the region disposes the children)
  const fail = (e: unknown) => {
    if (e === shared) return (outlet = e);
    failed = [e];
    version.value++;
  };
  // the page that failed is left: the next one shows, once the router has it ready
  const leave = () =>
    renderEffect((from) => {
      const page = shared.page?.();
      if (from && from !== page) reset();
      return page;
    });
  const show = (e: unknown) => {
    const f = props.fallback;
    return typeof f === "function" && f.length > 0 ? untrack(() => f(e, reset)) : f;
  };
  const fallback = (e: unknown) => {
    if (outlet) leave();
    return show(e);
  };
  return () => {
    version.value;
    if (hy !== null) {
      const f = caughtThere(show);
      if (f !== null) {
        // (a route's load failed there: the routes are in it)
        outlet = failed = [f[0]];
        leave();
        return f[1];
      }
    }
    if (failed !== null) return fallback(failed[0]);
    let owner: Owner | null = null;
    const content = () =>
      untrack(() =>
        runWithContext(ErrorContext, fail, () => {
          owner = getOwner();
          return resolve(kidsOf(props));
        }),
      );
    const caught = (e: unknown) => {
      // what was created before the error goes with it
      if (owner !== null) disposeOwner(owner);
      failed = [e];
      return fallback(e);
    };
    // hydrating, what was created is in the page: taken out too
    if (hy !== null) return hy.attempt(content, caught);
    try {
      return content();
    } catch (e) {
      return caught(e);
    }
  };
}

/**
 * Shows `fallback` while a resource read inside `children` waits for its
 * first value. The children are rendered once, right away (that is how their
 * resources start loading), and kept while the fallback shows. Later loads
 * (a new source, `refetch`) do not show the fallback again: the content stays,
 * with the resource's `loading` set.
 */
export function Suspense(props: { fallback?: any; children?: any }) {
  // placed as on the server (see boundary): resources are known by it while hydrating
  const b: Boundary = boundary(readContext(SuspenseContext));
  if (hy === null || !("!" + b.id in shared.data!)) return suspense(props, b);
  // hydrating, its content failed on the server once the page's start was sent, with nothing to show
  // it (see fk/server): made here, in place of what the server wrote (its four marks, a text)
  for (let i = 0; i < 5; i++) {
    const n = hc!;
    hc = n.nextSibling;
    hp.removeChild(n);
  }
  const out: Filled = fresh(() => suspense(props, b));
  const { firstChild, lastChild } = out;
  hp.insertBefore(out, hc);
  out.$h = firstChild!;
  out.$t = lastChild!;
  return out;
}

/** Whether a Suspense took out of the page something scrolled (see scrolls). */
let anyPlaced: true | undefined;

/**
 * Notes what is scrolled in the nodes `from` to `to`, as a Suspense takes them out of the page: there the browser puts
 * it at its top, for good and with no event (a virtual list drew its rows where it was, out of view). `back`: puts it
 * where it was, once they are in the page again (not yet, in a Suspense around that waits too: as that one is) (#752).
 */
function scrolls(from: Node, to: Node, back?: true) {
  if (!from.isConnected || (back && !anyPlaced)) return;
  const see = (e: any) => (back ? e.$at?.() : (e.scrollTop || e.scrollLeft) && placed(e));
  for (let n: Node | null = from; n !== null; n = n === to ? null : n.nextSibling)
    if (n.nodeType === 1) see(n), (n as Element).querySelectorAll("*").forEach(see);
}

/**
 * `e`, about to be out of the page: its place is kept, and is what the app reads and sets on it meanwhile. An effect of
 * the app's that puts it at its top as something changes runs after the Suspense, when that would do nothing.
 */
function placed(e: any) {
  const at: ScrollToOptions = { top: e.scrollTop, left: e.scrollLeft };
  // in the page (put back by the Suspense, or by a branch of the app's): the browser's own again
  const free = () => e.isConnected && ["scrollTop", "scrollLeft", "scrollTo", "scroll", "$at"].every((k) => delete e[k]);
  const own = (name: string, k: "top" | "left") =>
    Object.defineProperty(e, name, { configurable: true, get: () => (free() ? e[name] : at[k]), set: (v) => void (free() ? (e[name] = v) : (at[k] = v)) });
  own("scrollTop", "top");
  own("scrollLeft", "left");
  e.scrollTo = e.scroll = (x: any, y: number) => void (free() ? e.scrollTo(x, y) : Object.assign(at, typeof x === "object" ? x : { left: x, top: y }));
  e.$at = () => {
    if (!free()) return;
    e.scrollTo({ ...at, behavior: "instant" });
    // at its top now: no event tells it, the browser put it there before
    if (!e.scrollTop && !e.scrollLeft) e.dispatchEvent(new Event("scroll"));
  };
  anyPlaced = true;
}

function suspense(props: { fallback?: any; children?: any }, b: Boundary) {
  // a fixed first node: whatever contains the boundary (a region, a list row)
  // keeps a reference to its first node, which must not be the fallback or
  // the content, since they come and go
  const first = text("");
  const start = text("");
  const stop = text("");
  const end = text("");
  const out = document.createDocumentFragment();
  // hydrating: the content the server sent (its resources loaded), in place
  // between the four nodes, written as <!--$-->
  const h = hy;
  if (h !== null) (h.mark(first), h.mark(start));
  const content = runWithContext(SuspenseContext, b, () => resolve(kidsOf(props)));
  if (h !== null) {
    h.mark(stop);
    h.mark(end);
    (out as Filled).$h = first;
    (out as Filled).$t = end;
  } else {
    content.insertBefore(start, content.firstChild);
    content.appendChild(stop);
    out.appendChild(first);
    out.appendChild(end);
  }
  const fallback = listFallback(end, getOwner(), () => props.fallback);
  // whether the content is in place: null before the first run
  let shown: boolean | null = null;
  renderEffect(() => {
    const waiting = b.count.value > 0;
    if (shown === !waiting) return;
    // hydrating, waiting already (a resource the server did not have): the server's content stays
    // until it is ready, no fallback beside it (the cursor is past the boundary)
    if (shown === null && h !== null && waiting) {
      shown = true;
      return;
    }
    const p = end.parentNode!;
    if (waiting) {
      // keep the content (and its bindings) aside until the boundary is ready
      if (shown === true) {
        scrolls(start, stop);
        for (let n: Node = start; ; ) {
          const next = n.nextSibling!;
          content.appendChild(n);
          if (n === stop) break;
          n = next;
        }
      }
      untrack(() => fallback.show(p));
    } else {
      if (shown === false) fallback.hide(p);
      p.insertBefore(content, end);
      scrolls(start, stop, true);
    }
    shown = !waiting;
  });
  onCleanup(() => fallback.dispose());
  return out;
}

/**
 * Renders `component` with the other props: a component, or a tag name
 * (`"button"`, `"svg"`…). `component` may change (a live prop, or a signal):
 * the old content is disposed and the new one created; an update to the same
 * component creates nothing. A function is always the component itself, never
 * read as a getter; `null` renders nothing.
 */
export function Dynamic<P extends Record<string, unknown>>(
  props: P & { component: AnyComponent | string | ReadonlySignal<AnyComponent | string | null | undefined> | null | undefined },
) {
  // the namespace where it is rendered: a tag inside an <svg> is an SVG element
  const svg = inSVG;
  const rest = $rest(props, ["component"]);
  // a signal given as is (`component={view}`) already compares its values: no memo over it
  const d = Object.getOwnPropertyDescriptor(props, "component");
  const type =
    d !== undefined && d.get === undefined && isSignal(d.value)
      ? (d.value as ReadonlySignal<AnyComponent | string | null | undefined>)
      : memo(() => {
          const c = props.component;
          return isSignal(c) ? c.value : c;
        });
  return () => {
    const t = type.value;
    if (t == null) return null;
    if (typeof t !== "string") return new FkElement(t, rest);
    const script = dynamicScript(t);
    if (script !== null) throw script;
    return untrack(() => dynamicElement(t, rest, svg));
  };
}

/** An element of tag `tag`, with `props` set as a spread sets them (getters live). */
function dynamicElement(tag: string, props: Record<string, unknown>, inSvg: boolean): Element {
  const svg = inSvg || tag === "svg";
  let el: Element | null = null;
  if (hy !== null) {
    el = hy.el(tag);
    if (el === null) return hy.fresh(() => dynamicElement(tag, props, inSvg));
  }
  const taken = el !== null;
  el ??= svg ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  const prevSVG = inSVG;
  inSVG = svg && tag !== "foreignObject";
  try {
    if (taken) hy!.within(el, el.firstChild, () => $spread(el!, props, svg, false));
    else $spread(el, props, svg, false);
  } finally {
    inSVG = prevSVG;
  }
  selectPending(el);
  return el;
}

/**
 * Renders `children` into `mount` (default: `document.body`), at its end,
 * instead of where the Portal is written: for modals, tooltips, toasts. The
 * children keep their owner, so context, cleanup and error boundaries work as
 * in place; their nodes leave `mount` when the Portal is disposed. `mount` may
 * change (a live prop, or a signal): the nodes move, nothing is created again.
 * Inside a `Suspense` that is waiting, the nodes stay out of `mount` until it
 * shows its content.
 */
export function Portal(props: { mount?: Node | ReadonlySignal<Node | null | undefined> | null; children?: any }): null {
  // the server does not write a Portal's content: hydrating, it is created
  if (hy !== null) return hy.fresh(() => Portal(props));
  const d = Object.getOwnPropertyDescriptor(props, "mount");
  const m0 = props.mount;
  const first = (isSignal(m0) ? m0.peek() : m0) ?? document.body;
  const content = document.createDocumentFragment();
  const kids = props.children;
  insertAs((first as Element).namespaceURI === SVG_NS && first.nodeName !== "foreignObject", content, kids, null);
  let only = content.firstChild;
  let start: Node | null = null;
  let end: Node | null = null;
  // (an element written in it stays that element; a function's, a signal's, a component's may be replaced by another)
  const fixed = kids instanceof FkTemplate || (kids as Node | null)?.nodeType === 1 || (kids instanceof FkElement && typeof kids.type === "string");
  if (only === null || only !== content.lastChild || only.nodeType !== 1 || !fixed) {
    // anything but a single element may change its nodes (a region, a list): keep them between markers
    only = null;
    start = content.insertBefore(text(""), content.firstChild);
    end = content.appendChild(text(""));
  }
  // where the nodes are: a mount, or `content` while held
  let at: Node = content;
  const place = (target: Node) => {
    if (target === at) return;
    scrolls(only ?? start!, only ?? end!);
    at = target;
    $listenIn(target);
    if (only !== null) target.appendChild(only);
    else
      for (let n = start!; ; ) {
        const next = n.nextSibling;
        target.appendChild(n);
        if (n === end) break;
        n = next!;
      }
    scrolls(only ?? start!, only ?? end!, true);
  };
  const b = readContext(SuspenseContext);
  if (b === null && d?.get === undefined && !isSignal(m0)) place(first);
  else
    renderEffect(() => {
      const m = d?.get !== undefined ? props.mount : m0;
      const target = (isSignal(m) ? m.value : m) ?? document.body;
      const waiting = b !== null && b.count.value > 0;
      untrackWith(place, waiting ? content : target);
    });
  onCleanup(() => {
    if (only !== null) only.parentNode?.removeChild(only);
    else {
      clearRange(end!.parentNode!, start!, end!);
    }
  });
  return null;
}

/**
 * A component loaded on first use: `const Chart = lazy(() => import("./Chart"))`.
 * The loader resolves to a component or to a module whose `default` is one.
 * While it loads, the nearest `Suspense` shows its fallback (without one,
 * nothing renders in its place); a failed load throws to the nearest
 * `ErrorBoundary`. Once loaded, it renders as a plain call of the component.
 * `preload()` starts the load early (on hover, after the first paint…).
 */
export function lazy<T extends AnyComponent>(load: () => PromiseLike<T | { default: T }>): T & { preload(): Promise<T> } {
  let comp: T | undefined;
  let promise: Promise<T> | undefined;
  // the load the instances wait for: null when none is in flight
  let cur: Attempt | null = null;
  const preload = () =>
    (promise ??= new Promise<T | { default: T }>((resolve) => resolve(load())).then(
      (m) => {
        const c = typeof m === "function" ? m : m?.default;
        if (typeof c !== "function") throw new Error(process.env.NODE_ENV !== "production" ? `fk: lazy() expected a component as the module's default export, and found ${m === null || typeof m !== "object" ? typeof m : "default" in m ? `a default export that is ${typeof c}` : "no default export"}: add \`export default\` to the component, or pick it, \`lazy(() => import("./x").then((m) => m.Name))\`` : "fk: lazy() loaded no component");
        return (comp = c);
      },
      (e) => {
        // a failed load is not kept: the next use (an ErrorBoundary's reset) tries again
        promise = undefined;
        throw e;
      },
    ));
  const Lazy = (props: Record<string, unknown>) => {
    // hydrating, a region as on the server (it may arrive after the page)
    if (comp !== undefined) return hy !== null ? () => new FkElement(comp!, props) : comp(props as never);
    if (cur === null) {
      const a: Attempt = (cur = { ready: signal(false), waits: [], error: undefined, slots: [], comp: undefined });
      const settle = () => {
        cur = null;
        a.comp = comp;
        batchCall(arrive, a, undefined);
      };
      preload().then(settle, (e) => {
        a.error = [e];
        settle();
      });
    }
    const a = cur;
    const b = readContext(SuspenseContext);
    const owner = getOwner();
    // hydrating, its content is on the page until it arrives: nothing to wait for
    const keep = hy !== null;
    if (b !== null && owner !== null && !keep) {
      // the boundary waits once for all the instances in it (almost always one boundary)
      let w: Wait | undefined;
      for (let i = 0; i < a.waits.length; i++) if (a.waits[i]!.b === b) w = a.waits[i];
      if (w === undefined) a.waits.push((w = new Wait(b)));
      if (w.n++ === 0) b.count.value = b.count.peek() + 1;
      // disposed before the load: the instance stops waiting (a pair, no closure)
      if (owner.cleanups === null) owner.cleanups = [w, undefined];
      else owner.cleanups.push(w, undefined);
    }
    // hydrating: a region, as on the server (its nodes kept until it arrives)
    if (keep)
      return () => {
        const ready = a.ready.value;
        awaits(a, ready);
        if (!ready) return KEEP;
        if (a.error !== undefined) throw a.error[0];
        return new FkElement(comp!, props);
      };
    // an empty text holds its place, replaced by the content when it arrives
    // (see arrive): no effect per instance, and one node in the end, not two
    const h = new Head(text(""), null!, inSVG, null);
    h.last = h.first;
    a.slots.push(h, props, owner);
    return h;
  };
  (Lazy as typeof Lazy & { preload?: typeof preload }).preload = preload;
  return Lazy as unknown as T & { preload(): Promise<T> };
}

/** One of the regions that wait (see waiting) went, or its load failed: nothing will take over what is left of its head tags. */
let left = false;
/**
 * A run of such a region: the server's head tags nothing took over go with
 * it, once what replaces it has rendered and no other waits (they may be its).
 */
function awaits(a: Attempt, ready: boolean) {
  if (!ready) waiting++;
  onCleanup(() => {
    if (!ready) waiting--;
    // (arrived, it may go before it rendered them: its data still loading)
    left ||= ready || a.comp === undefined;
    queueMicrotask(() => {
      settled();
      if (waiting > 0 || !left) return;
      left = false;
      for (const e of served()) if (e.$s) e.remove();
    });
  });
}

/** One load of a lazy component, as its instances see it. */
interface Attempt {
  /** set when the load ends, either way: every instance renders (or throws) then */
  ready: Signal<boolean>;
  /** a wait per boundary that has instances in it */
  waits: Wait[];
  /** [error] if the load failed */
  error: [unknown] | undefined;
  /** the instances waiting for it, as [placeholder, props, owner] (see lazy) */
  slots: unknown[];
  /** the component, once it arrived */
  comp: AnyComponent | undefined;
}

/** How many instances of a loading lazy component wait in boundary `b`. */
class Wait {
  declare b: Boundary;
  declare n: number;
  /** false once the component arrived: the boundary no longer waits */
  declare live: boolean;
  constructor(b: Boundary) {
    this.b = b;
    this.n = 0;
    this.live = true;
  }
  /** an instance is disposed (from its owner's cleanups) */
  unsubscribe() {
    if (this.live && --this.n === 0) this.b.count.value = this.b.count.peek() - 1;
  }
}

/** A lazy component arrived (or failed): its instances render, their boundaries stop waiting. */
function arrive(this: Attempt) {
  const slots = this.slots;
  this.slots = [];
  // an error no ErrorBoundary took stops neither the other instances nor
  // their boundaries: thrown once all arrived, the first one (as a flush does)
  let error: [unknown] | undefined;
  for (let i = 0; i < slots.length; i += 3)
    try {
      fill(this, slots[i] as Head, slots[i + 1] as Record<string, unknown>, slots[i + 2] as Owner | null);
    } catch (e) {
      error ??= [e];
    }
  this.ready.value = true;
  const waits = this.waits;
  for (let i = 0; i < waits.length; i++) {
    const w = waits[i]!;
    if (w.live && w.n > 0) w.b.count.value = w.b.count.peek() - 1;
    w.live = false;
  }
  if (error !== undefined) throw error[0];
}

/**
 * A lazy instance's content, in place of its placeholder `h.first` (an
 * empty text): rendered in its owner, as the component would have been. A
 * failed load, or a component that throws, goes to the nearest ErrorBoundary.
 */
function fill(a: Attempt, h: Head, props: Record<string, unknown>, owner: Owner | null) {
  const ph = h.first as Node;
  const p = ph.parentNode;
  // disposed while it loaded, or no longer on any parent: nothing to show
  if (p === null || (owner !== null && owner.disposed)) return;
  const prevSVG = inSVG;
  inSVG = h.svg;
  try {
    runWithOwner(owner, () => {
      if (a.error !== undefined) throw a.error[0];
      const v = a.comp!(props as never);
      // a compiled template (most components): its one node swapped in
      if (v instanceof FkTemplate) {
        const root = v.clone();
        if (v.wire !== null) v.wire(root, v.values!);
        p.replaceChild((h.first = h.last = root), ph);
        return;
      }
      const f = insert(p, v, ph);
      // nothing to show: the placeholder stays
      if (f !== null) {
        h.first = f;
        h.last = tail;
        p.removeChild(ph);
      }
    });
  } catch (e) {
    fail(owner, e);
  } finally {
    inSVG = prevSVG;
  }
}

/** A rendered list row. It is also the owner of everything the row creates. */
interface Row extends Owner {
  item: unknown;
  /** what the row is matched by: the item itself, or `by(item)` */
  key: unknown;
  /** the item as a signal, for lists that pass `item` as a getter (For with `by`, Index) */
  value: Signal<unknown> | undefined;
  /** where it begins and ends: a node, or the Head of a region or list it begins or ends with */
  first: First;
  last: First;
  index: Signal<number> | undefined;
  oldIndex: number;
  next: Row | undefined;
  used: boolean;
}

type ListSource<T> = Reactive<readonly T[] | null | undefined>;

/** Fallback content shown before a list's end marker while the list is empty. */
function listFallback(end: Node, owner: Owner | null, content: () => unknown) {
  // `start`: a marker before the fallback (a pointer to its first node would
  // miss a region at its start adding nodes before it: see region)
  let current: { start: Node; dispose: () => void } | null = null;
  return {
    show(parent: Node) {
      if (current !== null || content() == null) return;
      createRoot((dispose) => {
        current = { start: hy !== null ? hy.mark(text("")) : parent.insertBefore(text(""), end), dispose };
        insert(parent, content(), end);
      }, owner);
    },
    hide(parent: Node) {
      if (current === null) return;
      clearRange(parent, current.start, end.previousSibling!);
      current.dispose();
      current = null;
    },
    dispose() {
      if (current !== null) current.dispose();
    },
    /** its start marker while it shows, else null */
    first: () => (current !== null ? current.start : null),
  };
}

/** Places a row's nodes in `target`: from where its content begins to its last node. */
function placeRow(row: Row, target: Node, content: unknown) {
  if (hy !== null) {
    hy.row(row, content);
    return;
  }
  if (content instanceof FkTemplate) {
    // a compiled template is always a single element: no need to look
    const root = content.clone();
    if (content.wire !== null) content.wire(root, content.values!);
    target.appendChild(root);
    row.first = row.last = root;
    return;
  }
  // nothing (a Portal, null): a node holds its place
  const f = insert(target, content, null);
  row.first = row.last = f ?? target.appendChild(text(""));
  if (f !== null) row.last = tail;
}

/** A new row, filled into `target` in its own scope. */
function newRow(
  owner: Owner | null,
  item: unknown,
  key: unknown,
  value: Signal<unknown> | undefined,
  index: Signal<number> | undefined,
  oldIndex: number,
  fill: (row: Row, target: Node) => void,
  target: Node,
): Row {
  const row: Row = {
    owner, owned: null, cleanups: null, disposed: false,
    item, key, value,
    first: null!, last: null!, index, oldIndex, next: undefined, used: false,
  };
  runWithOwnerArgs(row, fill, row, target);
  // arrays that grew while the row was built have spare capacity: trim them
  if (Array.isArray(row.owned)) row.owned = row.owned.slice();
  if (row.cleanups !== null && row.cleanups.length > 1) row.cleanups = row.cleanups.slice();
  return row;
}

/** Removes rows `from`…`to` (contiguous) and disposes them. */
function dropRows(parent: Node, rows: Row[], from: number, to: number) {
  clearRange(parent, nodeOf(rows[from]!.first), lastOf(rows[to]!.last));
  for (let i = from; i <= to; i++) disposeOwner(rows[i]!);
}

/**
 * What For and Index share: the end marker, the fallback while the list is
 * empty, the effect that follows `each`, and the rows' disposal. `update`
 * reconciles a non-empty list with the current rows and returns the new ones.
 */
function list<T>(
  end: Node,
  props: { each: ListSource<T>; fallback?: unknown },
  update: (parent: Node, list: readonly T[], rows: Row[]) => Row[],
): Node {
  const root = document.createDocumentFragment();
  root.appendChild(end);
  let rows: Row[] = [];
  const fallback = listFallback(end, getOwner(), () => prop(props, "fallback"));
  // where it begins: its first row, the fallback, or its end marker
  const h = new Head(end, end, false, null);
  (root as Filled).$h = h;
  (root as Filled).$t = end;
  const reconcile = (parent: Node, list: readonly T[], n: number) => {
    if (n > 0) {
      fallback.hide(parent);
      // (a list in a row made meanwhile leaves it to this one: it asks for a layout, with rows still to come)
      const under = settle;
      try {
        rows = update(parent, list, rows);
      } finally {
        if (under === undefined) settle?.();
      }
      return;
    }
    if (rows.length > 0) {
      dropRows(parent, rows, 0, rows.length - 1);
      rows = [];
    }
    fallback.show(parent);
  };
  renderEffect(() => {
    const list = access(prop(props, "each")) ?? [];
    // read here, tracked: a store array subscribes to its contents through it
    const n = list.length;
    const parent = end.parentNode!;
    untrack(() => reconcile(parent, list, n));
    h.first = rows.length > 0 ? rows[0]!.first : (fallback.first() ?? end);
    selectPending(parent);
  });
  onCleanup(() => {
    for (let i = 0; i < rows.length; i++) disposeOwner(rows[i]!);
    fallback.dispose();
  });
  return root;
}

/**
 * Keyed list. Rows are matched by item identity, or by `by(item)` when given
 * (then `item` is a signal, updated when a row is reused with a new object of
 * the same key). The prop is not called `key`: JSX reserves that name. Reuses existing nodes and uses the longest increasing
 * subsequence (LIS) to make the minimum number of DOM moves.
 */
export function For<T>(props: {
  each: ListSource<T>;
  fallback?: any;
  by?: undefined;
  children: (item: T, index: ReadonlySignal<number>) => any;
}): Node;
export function For<T, K>(props: {
  each: ListSource<T>;
  fallback?: any;
  by: (item: T) => K;
  children: (item: ReadonlySignal<T>, index: ReadonlySignal<number>) => any;
}): Node;
/** `by="index"`: rows matched by position; a row's item changes (a signal), its position does not (a number). */
export function For<T>(props: {
  each: ListSource<T>;
  fallback?: any;
  by: "index";
  children: (item: ReadonlySignal<T>, index: number) => any;
}): Node;
export function For<T>(props: {
  each: ListSource<T>;
  fallback?: unknown;
  by?: ((item: T) => unknown) | "index";
  // the item, or its signal with `by`: what each overload's children take
  children: (item: never, index: never) => unknown;
}): Node {
  const end = text("");
  const owner = getOwner();
  const render = prop(props, "children");
  const withIndex = render.length > 1;
  // (`by="index"` never gets here: the compiler, the JSX runtime and h() make it the index list, see byIndex)
  const keyOf = prop(props, "by") as ((item: T) => unknown) | undefined;

  const fill = (row: Row, target: Node) => {
    placeRow(row, target, render((row.value ?? row.item) as never, row.index! as never));
  };
  const createRow = (item: T, key: unknown, i: number, target: Node): Row =>
    newRow(owner, item, key, keyOf !== undefined ? signal(item) : undefined, withIndex ? signal(i) : undefined, 0, fill, target);

  // a store array's items, read with no proxy trap per index
  let at: ((i: number) => T) | undefined;

  // `keys` is the list itself when rows are matched by identity
  const createRows = (list: readonly T[], keys: readonly unknown[], from: number, to: number, out: Row[]) => {
    const frag = document.createDocumentFragment();
    for (let i = from; i <= to; i++) out[i] = createRow(at ? at(i) : list[i]!, keys[i], i, frag);
    return frag;
  };

  return list(end, props, (parent, list, old) => {
    const n = list.length;
    // a store array is diffed raw (no proxy per read); its items still reach
    // the rows through the store (see store.ts)
    at = (list as unknown as Bag)[READ] as ((i: number) => T) | undefined;
    const keys: readonly unknown[] = keyOf !== undefined ? list.map(keyOf) : (((list as unknown as Bag)[RAW] as readonly unknown[] | undefined) ?? list);

    // sized up front, filled from both ends; not Array.from({ length: n }),
    // which fills it first (remove row +28%, swap +17%, measured)
    const next: Row[] = new Array(n);
    if (old.length === 0) {
      parent.insertBefore(createRows(list, keys, 0, n - 1, next), end);
      return next;
    }

    // trim identical ends, and resolve rows that swapped ends (the common
    // "swap two rows" case) without building a map
    let os = 0;
    let ns = 0;
    let oe = old.length - 1;
    let ne = n - 1;
    // rows outside [lo, hi] keep their position, so their index is unchanged
    let lo = -1;
    let hi = -1;
    for (;;) {
      while (os <= oe && ns <= ne && old[os]!.key === keys[ns]) next[ns++] = old[os++]!;
      while (os <= oe && ns <= ne && old[oe]!.key === keys[ne]) next[ne--] = old[oe--]!;
      if (lo < 0) {
        lo = ns;
        hi = n === old.length ? ne : n - 1;
      }
      if (os < oe && ns < ne && old[os]!.key === keys[ne] && old[oe]!.key === keys[ns]) {
        const a = old[os++]!;
        const b = old[oe--]!;
        const anchor = ne + 1 < n ? nodeOf(next[ne + 1]!.first) : end;
        moveRow(parent, b, nodeOf(a.first));
        moveRow(parent, a, anchor);
        next[ns++] = b;
        next[ne--] = a;
        continue;
      }
      break;
    }

    if (os > oe) {
      if (ns <= ne) {
        const before = ne + 1 < n ? nodeOf(next[ne + 1]!.first) : end;
        parent.insertBefore(createRows(list, keys, ns, ne, next), before);
      }
    } else if (ns > ne) {
      for (let i = os; i <= oe; i++) removeRow(parent, old[i]!);
    } else {
      const map = new Map<unknown, Row>();
      for (let i = oe; i >= os; i--) {
        const r = old[i]!;
        r.oldIndex = i;
        r.used = false;
        r.next = map.get(r.key);
        map.set(r.key, r);
      }
      const len = ne - ns + 1;
      const sources = new Int32Array(len).fill(-1);
      let reused = 0;
      for (let j = ns; j <= ne; j++) {
        const key = keys[j];
        const r = map.get(key);
        if (r !== undefined) {
          if (r.next !== undefined) map.set(key, r.next);
          else map.delete(key);
          r.next = undefined;
          r.used = true;
          next[j] = r;
          sources[j - ns] = r.oldIndex;
          reused++;
        }
      }

      if (reused === 0) {
        // nothing survives: drop the old rows in bulk and insert the new ones at once
        const anchor = ne + 1 < n ? nodeOf(next[ne + 1]!.first) : end;
        dropRows(parent, old, os, oe);
        parent.insertBefore(createRows(list, keys, ns, ne, next), anchor);
      } else {
        for (let i = os; i <= oe; i++) if (!old[i]!.used) removeRow(parent, old[i]!);
        const stable = lis(sources);
        let k = stable.length - 1;
        let anchor: Node = ne + 1 < n ? nodeOf(next[ne + 1]!.first) : end;
        for (let j = ne; j >= ns; j--) {
          let r = next[j];
          if (r === undefined) {
            const frag = document.createDocumentFragment();
            r = next[j] = createRow(at ? at(j) : list[j]!, keys[j], j, frag);
            parent.insertBefore(frag, anchor);
          } else if (k >= 0 && stable[k] === j - ns) {
            k--;
          } else moveRow(parent, r, anchor);
          anchor = nodeOf(r.first);
        }
      }
    }

    if (withIndex) for (let i = lo; i <= hi; i++) next[i]!.index!.value = i;
    // with `by`, a reused row may now stand for a new object of the same key
    if (keyOf !== undefined)
      for (let i = 0; i < n; i++) {
        const r = next[i]!;
        if (r.item !== list[i]) {
          r.item = list[i];
          r.value!.value = list[i];
        }
      }
    return next;
  });
}

/**
 * List by position: row `i` always shows `each[i]`. Rows are never moved; when
 * the item at a position changes, only that row's `item` signal is updated.
 * Best for lists whose items are replaced in place (primitives, refetched data).
 */
export function Index<T>(props: {
  each: ListSource<T>;
  fallback?: any;
  children: (item: ReadonlySignal<T>, index: number) => any;
}): Node {
  const end = text("");
  const owner = getOwner();
  const render = prop(props, "children");

  const fill = (row: Row, target: Node) => {
    placeRow(row, target, render(row.value as ReadonlySignal<T>, row.oldIndex));
  };

  return list(end, props, (parent, list, rows) => {
    const n = list.length;
    const old = rows.length;
    const common = n < old ? n : old;
    // a store array is compared raw (no proxy trap per index, as in For); a
    // row's `item` is the raw item, its signal holds it as the store gives it
    const raw: readonly T[] = ((list as unknown as Bag)[RAW] as readonly T[] | undefined) ?? list;
    const at = (list as unknown as Bag)[READ] as ((i: number) => T) | undefined;
    for (let i = 0; i < common; i++) {
      const r = rows[i]!;
      const x = raw[i];
      if (r.item !== x) {
        r.item = x;
        r.value!.value = at ? at(i) : x;
      }
    }
    if (n > old) {
      const frag = document.createDocumentFragment();
      for (let i = old; i < n; i++) rows.push(newRow(owner, raw[i], undefined, signal(at ? at(i) : raw[i]), undefined, i, fill, frag));
      parent.insertBefore(frag, end);
    } else if (n < old) {
      dropRows(parent, rows, n, old - 1);
      rows.length = n;
    }
    return rows;
  });
}

/**
 * Moved in the page, not taken out and put back, where the browser can (`moveBefore`): a dialog or a
 * popover open in it stays so (out of the page, it leaves the top layer, #602), and the focus stays in it.
 * One that something else took out of the list (its `remove()`, the browser's translation) is put back:
 * `moveBefore` throws for a node that comes from out of the page.
 */
function moveNode(parent: Node & { moveBefore?: (node: Node, before: Node) => void }, node: Node, before: Node) {
  if (parent.moveBefore === undefined || node.parentNode !== parent) return void parent.insertBefore(node, before);
  // (one row has it: the others, once that one is moved, are not asked)
  let a = settle ? null : ((parent.getRootNode() as Document).activeElement as HTMLElement | null | undefined);
  // (Firefox, with no scrollIntoViewIfNeeded(), leaves the page where it is, and its scroll anchoring would follow the scale below)
  if (a == null || !node.contains(a) || !("scrollIntoViewIfNeeded" in a)) return void parent.moveBefore(node, before);
  // (in a web component of the row: what has it there)
  for (let x: Element | null | undefined = a; x != null; x = x.shadowRoot?.activeElement) a = x as HTMLElement;
  // Chrome scrolls what has the focus into view once it moved, as it next lays the page out: the page would
  // leave what the reader is at. It does not for what fills the view already, as this one does until the
  // list's change is done (by its scroll-margin; a field, where Chrome looks at the caret, by its scale)
  const { style } = a;
  const own = style.cssText;
  const still = own + ";transition:none!important";
  style.cssText = still + ";scroll-margin:1e7px!important;scale:1e6!important";
  settle = () => {
    settle = undefined;
    a.getBoundingClientRect();
    // its own style in two steps: a transition of its own would bring it down from there
    style.cssText = still;
    getComputedStyle(a).scale;
    style.cssText = own;
    // (none before: read first, Chrome gives back one that was written by its cssText alone)
    if (a!.getAttribute("style") === "") a!.removeAttribute("style");
  };
  parent.moveBefore(node, before);
}

/** What has the focus, moved by the list's change under way, as it was: called once that is done (see moveNode). */
let settle: (() => void) | undefined;

function moveRow(parent: Node, r: Row, before: Node) {
  let node = nodeOf(r.first);
  const last = lastOf(r.last);
  if (node === last) {
    if (node.nextSibling !== before) moveNode(parent, node, before);
    return;
  }
  for (;;) {
    const next = node.nextSibling!;
    moveNode(parent, node, before);
    if (node === last) break;
    node = next;
  }
}

function removeRow(parent: Node, r: Row) {
  clearRange(parent, nodeOf(r.first), lastOf(r.last));
  disposeOwner(r);
}

/** Indices (into `arr`) of the longest increasing subsequence, ignoring -1. */
function lis(arr: Int32Array): number[] {
  const prev = new Int32Array(arr.length);
  const result: number[] = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i]!;
    if (v < 0) continue;
    const last = result.length - 1;
    if (last < 0 || arr[result[last]!]! < v) {
      prev[i] = last >= 0 ? result[last]! : -1;
      result.push(i);
      continue;
    }
    let lo = 0;
    let hi = last;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[result[mid]!]! < v) lo = mid + 1;
      else hi = mid;
    }
    if (v < arr[result[lo]!]!) {
      prev[i] = lo > 0 ? result[lo - 1]! : -1;
      result[lo] = i;
    }
  }
  let u = result.length;
  let v = result[u - 1]!;
  while (u-- > 0) {
    result[u] = v;
    v = prev[v]!;
  }
  return result;
}
