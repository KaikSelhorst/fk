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
// and href, or rel alone for canonical and icon): the latest rendered wins,
// and the one before is back when it is disposed. A title follows its text,
// attributes their signals, and the head's elements already there (the
// server's, the page's own) are taken over. This is the browser's side; the
// server's (src/server/dom.ts) collects them for fk/server to write.
import { isSignal, onCleanup, renderEffect, untrack } from "./reactive";
import { shared } from "./resource";
import { URL_ATTRS, baseUrl, scriptUrl } from "./elements";

type Props = Record<string, unknown>;

/** A value as read where it is used: getters and signals read (live inside an effect). */
export function read(v: unknown): unknown {
  while (typeof v === "function" || isSignal(v)) v = typeof v === "function" ? (v as () => unknown)() : v.value;
  return v;
}

/** A title's text: its children, read. */
export const text = (c: unknown): string => {
  const v = read(c);
  return Array.isArray(v) ? v.map(text).join("") : v == null || typeof v === "boolean" ? "" : String(v);
};

/** What makes two head elements the same one (null: each is its own). Shared with the server's side. */
export function keyOf(tag: string, p: Props): string | null {
  if (tag === "title") return "title";
  if (tag === "meta") {
    const k = p.name ?? p.property ?? p["http-equiv"] ?? (p.charset != null ? "charset" : null);
    return k == null ? null : "meta:" + read(k);
  }
  const rel = read(p.rel);
  return "link:" + (rel === "canonical" || rel === "icon" ? rel : `${rel} ${read(p.href) ?? ""}`);
}

/** The attributes of a head element (children aside). Shared with the server's side. */
export const attrs = (p: Props) => Object.keys(p).filter((k) => k !== "children" && k !== "key" && k !== "ref" && !/^on/i.test(k));

/**
 * A `<meta>` or `<link>` in the head: the one there for its key, else a new
 * one. Each has its key in `data-fk` (the server writes it too: hydrating,
 * its element is taken over; a page's own tag can have it as well).
 */
function tag(name: string, props: Props): null {
  const key = untrack(() => keyOf(name, props));
  const keys = attrs(props);
  let found: Element | null = null;
  for (let n = document.head.firstElementChild; n !== null && key !== null; n = n.nextElementSibling)
    if (n.getAttribute("data-fk") === key) found = n;
  // one that was there is given back as it was when this goes; a new one leaves
  const before = found?.cloneNode();
  const e = found ?? document.head.appendChild(document.createElement(name));
  if (key !== null) e.setAttribute("data-fk", key);
  renderEffect(() => {
    for (const k of keys) {
      const v = read(props[k]);
      if (v == null || v === false || (typeof v === "string" && scriptUrl(k, v))) e.removeAttribute(k);
      else e.setAttribute(k, v === true ? "" : (process.env.FK_BASE ?? "") !== "" && URL_ATTRS.has(k) ? baseUrl(process.env.FK_BASE!, k, String(v)) : String(v));
    }
  });
  onCleanup(() => (before !== undefined ? e.replaceWith(before) : e.remove()));
  return null;
}

// The components the compiler (and the JSX runtime) make of `<title>`,
// `<meta>` and `<link>`: rendered where they are written, so a hidden
// branch's do nothing and a disposed one's go. Apart, so an app carries
// only those it uses.

/** The page's data of the hydration whose first title was rendered (see $Title). */
let titled: object | null = null;

export function $Title(props: Props): null {
  // the title it replaces is back when it goes (the latest rendered wins);
  // the first one hydrated (the page's data in shared) finds the server's,
  // its own: none is back
  const first = shared.data !== null && shared.data !== titled;
  if (first) titled = shared.data;
  const before = first ? "" : document.title;
  renderEffect(() => {
    document.title = text(props.children);
  });
  onCleanup(() => (document.title = before));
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
  const e = document.documentElement;
  const keys = attrs(props);
  const own = keys.includes("lang") && !keys.includes("dir") ? [...keys, "dir"] : keys;
  const before = own.map((k) => [k, e.getAttribute(k)] as const);
  renderEffect(() => {
    for (const k of keys) {
      const v = read(props[k]);
      if (v == null || v === false) e.removeAttribute(k);
      else e.setAttribute(k, v === true ? "" : String(v));
    }
    if (own !== keys) {
      const lang = e.getAttribute("lang");
      if (lang !== null && rtl(lang)) e.setAttribute("dir", "rtl");
      else e.removeAttribute("dir");
    }
  });
  onCleanup(() => {
    for (const [k, v] of before) v === null ? e.removeAttribute(k) : e.setAttribute(k, v);
  });
  return null;
}

export const $Meta = (props: Props) => tag("meta", props);
export const $Link = (props: Props) => tag("link", props);

/** The response's status, set on the server (`<Status code={404} />` in a not-found page); nothing in the browser. */
export const Status = (_props: { code: number }): null => null;
