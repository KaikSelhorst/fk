// The document's head from anywhere in the app: `<title>`, `<meta>` and
// `<link>` written in a component go to the head (the compiler makes each a
// component, $Title, $Meta or $Link; without the compiler, the JSX runtime does).
//
//   const Post = () => (
//     <article>
//       <title>{post.value.title} · Blog</title>
//       <meta name="description" content={post.value.summary} />
//       <h1>{post.value.title}</h1>
//     </article>
//   );
//
// `<html lang="en" />` (in a layout, say) sets the document's own attributes:
// its language, and `dir="rtl"` with it for one written right to left.
//
// One per key (a meta's name, property, http-equiv or charset; a link's rel
// and href, with its hreflang, or rel alone for canonical and icon): the latest rendered wins,
// and the one before is back when it is disposed. A title follows its text,
// attributes their signals, and the head's elements already there (the
// server's, the page's own) are taken over. This is the browser's side; the
// server's (src/server/dom.ts) collects them for fk/server to write.
import { isSignal, onCleanup, renderEffect, untrack } from "./reactive";
import { shared } from "./resource";
import { URL_ATTRS, baseUrl, named, scriptUrl } from "./elements";

type Props = Record<string, unknown>;

/** A value as read where it is used: getters and signals read (live inside an effect). */
export function read(v: unknown): unknown {
  while (typeof v === "function" || isSignal(v)) v = typeof v === "function" ? (v as () => unknown)() : v.value;
  return v;
}

/** A title's text, or that of an element with only text in it (`<textarea>`, `<style>`): its children, read. */
export const text = (c: unknown): string => {
  const v = read(c);
  return Array.isArray(v) ? v.map(text).join("") : v == null || typeof v === "boolean" ? "" : String(v);
};

/** What makes two head elements the same one (null: each is its own). Shared with the server's side. */
export function keyOf(tag: string, p: Props): string | null {
  if (tag === "title") return "title";
  // (a media query: one per screen, `theme-color` light and dark)
  const media = p.media != null ? ` ${read(p.media)}` : "";
  if (tag === "meta") {
    const k = p.name ?? p.property ?? p["http-equiv"] ?? (p.charset != null ? "charset" : null);
    return k == null ? null : "meta:" + read(k) + media;
  }
  const rel = read(p.rel);
  if (rel === "canonical") return "link:canonical";
  // an icon per size and type (an SVG one and a 32×32 PNG): a page's of the same kind replaces the layout's
  if (typeof rel === "string" && /(^|\s)icon(\s|$)/i.test(rel)) return `link:${rel} ${read(p.sizes) ?? ""} ${read(p.type) ?? ""}${media}`;
  // (one per language: a site's default one and its x-default are often one URL)
  return `link:${rel} ${read(p.href) ?? ""}${p.hreflang != null ? ` ${read(p.hreflang)}` : ""}`;
}

/** The attributes of a head element (children aside, and a key from data that is no name). Shared with the server's side. */
export const attrs = (p: Props) => Object.keys(p).filter((k) => k !== "children" && k !== "key" && k !== "ref" && !/^on/i.test(k) && named(k));

/**
 * The head elements of one key (a `<meta name="description">`, the
 * title): those rendered, latest last, each with what it shows. The head
 * shows the latest's; one that goes is taken out wherever it is (a layout
 * and its page, a dialog, go in any order), and with none left the head is
 * as it was before the first (the page's own, or nothing).
 */
interface Stack<T> {
  entries: { v: T }[];
  /** what the head had before the first of them: put back when the last goes */
  base: T | null;
}

/** The stacks of the head's elements, by key (see keyOf). */
const stacks = new Map<string, Stack<Record<string, string>> & { el: Element }>();
/** The title's stack (see $Title). */
const titles: Stack<string> = { entries: [], base: null };

/** An element's attributes but fk's key, as an object. */
function attrsOf(e: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of e.getAttributeNames()) if (k !== "data-fk") out[k] = e.getAttribute(k)!;
  return out;
}

/** Shows `v` on the stack's element: its attributes exactly those. */
function show(e: Element, v: Record<string, string>): void {
  for (const k of e.getAttributeNames()) if (k !== "data-fk" && !(k in v)) e.removeAttribute(k);
  for (const k in v) if (e.getAttribute(k) !== v[k]) e.setAttribute(k, v[k]!);
}

/**
 * A head element with `data-fk`. `$s`: whether the server wrote it and
 * nothing has taken it over (hydrate() says so of all there: a lazy
 * component's is taken over once its code arrives); false from then on.
 */
export type Tag = Element & { $s?: boolean };

/** Takes over `e`, if there: whether it was the server's (the app's own then, none to put back). */
function claim(e: Tag | null): boolean {
  const server = e?.$s === true;
  if (e !== null) e.$s = false;
  return server;
}

/**
 * A `<meta>` or `<link>` in the head: the one there for its key, else a new
 * one. Each has its key in `data-fk` (the server writes it too: hydrating,
 * its element is taken over; a page's own tag can have it as well). One
 * without a key (`<meta itemprop>`) has it empty in the server's HTML, until
 * its element is taken over.
 */
function tag(name: string, props: Props): null {
  // its key follows the attributes that make it (a stylesheet's live href: the element of the new one)
  renderEffect(() => {
    const key = keyOf(name, props);
    untrack(() => keyed(name, props, key));
  });
  return null;
}

/** The server's tags without a key that nothing has taken over. */
const unclaimed = () => [...document.head.querySelectorAll('meta[data-fk=""]')];

/** tag()'s element for one key: taken out when the key changes, or when it goes. */
function keyed(name: string, props: Props, key: string | null): void {
  // what it shows: its attributes as set (a value left out, false or a script URL: none)
  const entry = { v: {} as Record<string, string> };
  const compute = () => {
    const v: Record<string, string> = {};
    // (asked each time: a live spread's keys come and go)
    for (const k of attrs(props)) {
      const x = read(props[k]);
      if (x == null || x === false) continue;
      // (the text written checked, whatever the value: an array, a URL object)
      const t = x === true ? "" : String(x);
      if (scriptUrl(k, t)) continue;
      v[k] = x !== true && (process.env.FK_BASE ?? "") !== "" && URL_ATTRS.has(k) ? baseUrl(process.env.FK_BASE!, k, t) : t;
    }
    return v;
  };
  // one without a key is its own element: the server's written the same, taken over once, else a new one
  if (key === null) {
    let e: Element = document.createElement(name);
    e.setAttribute("data-fk", "");
    renderEffect(() => {
      show(e, compute());
      if (!e.hasAttribute("data-fk")) return;
      // its first run: in the head from here
      e = unclaimed().find((x) => x.isEqualNode(e)) ?? document.head.appendChild(e);
      e.removeAttribute("data-fk");
    });
    onCleanup(() => e.remove());
    return;
  }
  let st = stacks.get(key);
  if (st === undefined) {
    let found: Element | null = null;
    for (let n = document.head.firstElementChild; n !== null; n = n.nextElementSibling) if (n.getAttribute("data-fk") === key) found = n;
    const el = found ?? document.head.appendChild(document.createElement(name));
    el.setAttribute("data-fk", key);
    // the page's own (or one before the app) comes back when the last goes;
    // the server's, taken over, is the app's: none
    stacks.set(key, (st = { el, entries: [], base: !claim(el) && found !== null ? attrsOf(found) : null }));
  }
  const stack = st;
  stack.entries.push(entry);
  renderEffect(() => {
    entry.v = compute();
    if (stack.entries[stack.entries.length - 1] === entry) show(stack.el, entry.v);
  });
  onCleanup(() => {
    const at = stack.entries.indexOf(entry);
    if (at >= 0) stack.entries.splice(at, 1);
    const top = stack.entries[stack.entries.length - 1];
    if (top !== undefined) show(stack.el, top.v);
    else {
      stacks.delete(key);
      if (stack.base !== null) show(stack.el, stack.base);
      else stack.el.remove();
    }
  });
}

// The components the compiler (and the JSX runtime) make of `<title>`,
// `<meta>` and `<link>`: rendered where they are written, so a hidden
// branch's do nothing and a disposed one's go. Apart, so an app carries
// only those it uses.

/**
 * A `<title>` inside an `<svg>` (a component's, `<Icon><title>…`): the SVG element's own, its tooltip. `e`: the
 * element, new or the server's. Text and plain attributes only, as a title has: not createElement's props, which
 * every page with a `<title>` would carry.
 */
export function svgTitle(e: Element, props: Props): Element {
  renderEffect(() => {
    for (const k of attrs(props)) {
      const v = read(props[k]);
      if (v == null || v === false) e.removeAttribute(k);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
  });
  renderEffect(() => {
    const t = text(props.children);
    if (e.textContent !== t) e.textContent = t;
  });
  return e;
}

export function $Title(props: Props): null {
  // the server's title, taken over, is the app's: none to put back
  const server = claim(document.head.querySelector("title[data-fk]"));
  if (titles.entries.length === 0) titles.base = server ? "" : document.title;
  const entry = { v: "" };
  titles.entries.push(entry);
  renderEffect(() => {
    entry.v = text(props.children);
    if (titles.entries[titles.entries.length - 1] === entry) document.title = entry.v;
  });
  onCleanup(() => {
    const at = titles.entries.indexOf(entry);
    if (at >= 0) titles.entries.splice(at, 1);
    const top = titles.entries[titles.entries.length - 1];
    document.title = top !== undefined ? top.v : (titles.base ?? "");
  });
  return null;
}

/** `<html>` takes attributes only: fk writes the document around the app. Shared with the server's side. */
export function htmlOnly(p: Props): void {
  if (p.children != null)
    throw new Error(`fk: <html> takes attributes only (lang, dir…), and this one has children: fk writes the document around the app. Write <html lang="en" /> on its own, in a layout, and the page's markup beside it`);
}

/** Whether a language is written right to left (ar, he, fa, ur…). Shared with the server's side. */
export function rtl(lang: string): boolean {
  try {
    const l = new Intl.Locale(lang) as Intl.Locale & { textInfo?: { direction?: string }; getTextInfo?: () => { direction?: string } };
    return (l.textInfo ?? l.getTextInfo?.())?.direction === "rtl";
  } catch {
    return false;
  }
}

/**
 * `<html lang="en" />`: the document's attributes, live. With a `lang` and no
 * `dir`, `dir="rtl"` for a language written right to left. What was there
 * is back when it goes.
 */
export function $Html(props: Props): null {
  // (the server says so on every render; here, in development: not in a build's bundle)
  if (process.env.NODE_ENV !== "production") htmlOnly(props);
  const keys = attrs(props);
  const entry: HtmlAttrs = {};
  htmls.entries.push(entry);
  renderEffect(() => {
    for (const k of keys) {
      const v = read(props[k]);
      entry[k] = v == null || v === false ? null : v === true ? "" : String(v);
    }
    if ("lang" in entry && !keys.includes("dir")) entry.dir = entry.lang != null && rtl(entry.lang) ? "rtl" : null;
    showHtml(entry);
  });
  onCleanup(() => {
    htmls.entries.splice(htmls.entries.indexOf(entry), 1);
    showHtml(entry);
  });
  return null;
}

type HtmlAttrs = Record<string, string | null>;
/** The `<html>` rendered, latest last, and what the page had of each attribute they set (see Stack; each attribute its own, #355). */
const htmls: { entries: HtmlAttrs[]; base: HtmlAttrs } = { entries: [], base: {} };
/** The document's attributes that `of` names, as the latest `<html>` with each has it; with none, the page's own back. */
function showHtml(of: HtmlAttrs): void {
  const e = document.documentElement;
  for (const k in of) {
    if (!(k in htmls.base)) htmls.base[k] = e.getAttribute(k);
    const top = htmls.entries.findLast((x) => k in x);
    const v = (top ?? htmls.base)[k]!;
    if (top === undefined) delete htmls.base[k];
    if (v === null) e.removeAttribute(k);
    else e.setAttribute(k, v);
  }
}

export const $Meta = /* @__PURE__ */ (() => {
  // hydrated, the server's tags the browser rendered otherwise (another value, or none) go: its own are there
  shared.h = () => unclaimed().forEach((e) => e.remove());
  return (props: Props) => tag("meta", props);
})();
export const $Link = (props: Props) => tag("link", props);

/** The response's status, set on the server (`<Status code={404} />` in a not-found page); nothing in the browser. */
export const Status = (_props: { code: number }): null => null;
