// Minimal DOM, for tests only (avoids depending on happy-dom/jsdom).

/** The document of `<template>` contents (see MNode.inert). */
const INERT_DOC = { inert: true };
/** A node and its subtree moved into (or out of) a template's document. */
function adopt(n: MNode, inert: boolean) {
  n.inert = inert;
  for (const c of n.childNodes) adopt(c, inert);
}

class MNode {
  parentNode: MNode | null = null;
  childNodes: MNode[] = [];
  /**
   * In a `<template>`'s contents, or cloned from them, and not yet put under
   * the page's nodes: it belongs to the template's document, which has no URL
   * (an <a>'s pathname is ""), as in the browser.
   */
  inert = false;
  get ownerDocument(): unknown {
    return this.inert ? INERT_DOC : (globalThis as any).document;
  }
  /** in the page: under its body */
  get isConnected(): boolean {
    let n: MNode = this;
    while (n.parentNode !== null) n = n.parentNode;
    return n === (globalThis as any).document?.body;
  }
  /** the topmost node above it: a shadow root (it has a host), the document, or a detached node */
  getRootNode(): MNode {
    let n: MNode = this;
    while (n.parentNode !== null && (n as any).host === undefined) n = n.parentNode;
    return n;
  }
  constructor(
    public nodeType: number,
    public nodeName: string,
  ) {}
  get firstChild(): MNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get firstElementChild(): MNode | null {
    return this.childNodes.find((c) => c.nodeType === 1) ?? null;
  }
  get parentElement(): MNode | null {
    return this.parentNode?.nodeType === 1 ? this.parentNode : null;
  }
  contains(n: MNode | null): boolean {
    for (let c = n; c !== null; c = c.parentNode) if (c === this) return true;
    return false;
  }
  get nextSibling(): MNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes[p.childNodes.indexOf(this) + 1] ?? null) : null;
  }
  get nextElementSibling(): MNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes.slice(p.childNodes.indexOf(this) + 1).find((c) => c.nodeType === 1) ?? null) : null;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  replaceWith(n: MNode) {
    this.parentNode?.replaceChild(n, this);
  }
  get previousSibling(): MNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes[p.childNodes.indexOf(this) - 1] ?? null) : null;
  }
  insertBefore(n: MNode, ref: MNode | null) {
    if (n.nodeType === 11) {
      for (const k of [...n.childNodes]) this.insertBefore(k, ref);
      return n;
    }
    if (n.parentNode) n.parentNode.removeChild(n);
    if (n.inert !== this.inert) adopt(n, this.inert);
    if (ref == null) this.childNodes.push(n);
    else {
      const i = this.childNodes.indexOf(ref);
      if (i < 0) throw new Error("insertBefore: ref is not a child");
      this.childNodes.splice(i, 0, n);
    }
    n.parentNode = this;
    return n;
  }
  appendChild(n: MNode) {
    return this.insertBefore(n, null);
  }
  replaceChild(n: MNode, old: MNode) {
    this.insertBefore(n, old);
    return this.removeChild(old);
  }
  removeChild(n: MNode) {
    const i = this.childNodes.indexOf(n);
    if (i < 0) throw new Error("removeChild: not a child");
    this.childNodes.splice(i, 1);
    n.parentNode = null;
    return n;
  }
  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (v != null && v !== "") this.appendChild(new MText(String(v)));
  }
  cloneNode(deep = false): MNode {
    const copy = this.shallowClone();
    copy.inert = this.inert;
    if (deep) for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    return copy;
  }
  protected shallowClone(): MNode {
    return new MNode(this.nodeType, this.nodeName);
  }
}

class MComment extends MNode {
  constructor(public data: string) {
    super(8, "#comment");
  }
  override get textContent() {
    return "";
  }
  protected override shallowClone() {
    return new MComment(this.data);
  }
}

class MText extends MNode {
  constructor(public data: string) {
    super(3, "#text");
  }
  splitText(offset: number) {
    const rest = new MText(this.data.slice(offset));
    this.data = this.data.slice(0, offset);
    this.parentNode?.insertBefore(rest, this.nextSibling);
    return rest;
  }
  override get textContent() {
    return this.data;
  }
  override set textContent(v: string) {
    this.data = v;
  }
  protected override shallowClone() {
    return new MText(this.data);
  }
}

/** An element's shadow root (attachShadow): a fragment with a host, and listeners of its own. */
class MShadowRoot extends MNode {
  listeners: Record<string, Function[]> = {};
  constructor(
    readonly host: MElement,
    readonly mode = "open",
  ) {
    super(11, "#document-fragment");
  }
  addEventListener(type: string, fn: Function) {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type: string, fn: Function) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
}

class MElement extends MNode {
  shadowRoot: MShadowRoot | null = null;
  /** a closed one is not the element's shadowRoot, as in the browser */
  attachShadow(init: { mode: string }) {
    const root = new MShadowRoot(this, init.mode);
    if (init.mode !== "closed") this.shadowRoot = root;
    return root;
  }
  /** a click by code (el.click()), as the browser sends it: up to the window */
  click() {
    fire(this, "click", { button: 0, composed: true });
  }
  /** a <dialog>'s, enough for modal: open while shown, a close event once closed; no animations of its CSS */
  open = false;
  showModal() {
    this.open = true;
    this.setAttribute("open", "");
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.removeAttribute("open");
    fire(this, "close", { bubbles: false });
  }
  getAnimations() {
    return [];
  }
  attributes = new Map<string, string>();
  listeners: Record<string, Function[]> = {};
  style: any;
  value = "";
  checked = false;
  disabled = false;
  /** the tag as written for SVG, lowercase for HTML (as browsers give it) */
  localName: string;
  constructor(
    tag: string,
    public namespaceURI: string | null = null,
  ) {
    super(1, tag.toUpperCase());
    this.localName = namespaceURI === null ? tag.toLowerCase() : tag;
    if (this.nodeName === "SELECT" || this.nodeName === "OPTION") formValue(this);
    const props: Record<string, string> = {};
    this.style = new Proxy(props, {
      get: (t, k) =>
        k === "setProperty"
          ? (n: string, v: string) => (t[n] = v)
          : k === "removeProperty"
            ? (n: string) => delete t[n]
            : k === "cssText"
              ? Object.entries(t).map(([a, b]) => `${a}: ${b};`).join(" ")
              : t[k as string],
      set: (t, k, v) => {
        if (k === "cssText") {
          for (const key in t) delete t[key];
          for (const decl of String(v).split(";")) {
            const [a, b] = decl.split(":");
            if (a?.trim() && b) t[a.trim()] = b.trim();
          }
        } else if (v === "") delete t[k as string];
        else t[k as string] = v;
        return true;
      },
    });
  }
  get tagName() {
    return this.nodeName;
  }
  /** an HTML <a>'s href as the browser resolves it, against the page's URL (undefined elsewhere, as SVG's <a>) */
  get pathname() {
    return this.anchorURL()?.pathname;
  }
  get origin() {
    return this.anchorURL()?.origin;
  }
  private anchorURL() {
    if (this.localName !== "a" || this.namespaceURI !== null) return undefined;
    if (this.inert) return { pathname: "", origin: "null" };
    return new URL(this.attributes.get("href") ?? "", (globalThis as any).location?.href ?? "http://localhost/");
  }
  get className() {
    return this.attributes.get("class") ?? "";
  }
  set className(v: string) {
    this.attributes.set("class", v);
  }
  get classList() {
    const get = () => this.className.split(/\s+/).filter(Boolean);
    const set = (l: string[]) => (this.className = l.join(" "));
    return {
      add: (c: string) => !get().includes(c) && set([...get(), c]),
      remove: (c: string) => set(get().filter((x) => x !== c)),
      contains: (c: string) => get().includes(c),
      toggle: (c: string, force?: boolean) => {
        const on = force ?? !get().includes(c);
        set(on ? [...get().filter((x) => x !== c), c] : get().filter((x) => x !== c));
        return on;
      },
    };
  }
  setAttribute(k: string, v: string) {
    const changed = this.attributes.get(k) !== String(v);
    this.attributes.set(k, String(v));
    if (changed) observed(this, k);
  }
  getAttribute(k: string) {
    return this.attributes.get(k) ?? null;
  }
  hasAttribute(k: string) {
    return this.attributes.has(k);
  }
  getAttributeNames() {
    return [...this.attributes.keys()];
  }
  /** only `[name=value]` and `[name]` (what fk's components look for) */
  closest(sel: string): MElement | null {
    const [, k, v] = /^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/.exec(sel) ?? [];
    if (k === undefined) throw new Error(`dom-shim: closest(${sel}) is not supported`);
    for (let e: any = this; e?.nodeType === 1; e = e.parentNode) if (v === undefined ? e.hasAttribute(k) : e.getAttribute(k) === v) return e;
    return null;
  }
  scrollIntoView(options?: { behavior?: string }) {
    (globalThis as any).window.scrolledTo = this;
    (globalThis as any).window.scrollBehavior = options?.behavior;
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
  }
  addEventListener(type: string, fn: Function) {
    (this.listeners[type] ??= []).push(fn);
  }
  /** `<template>` contents (a fragment), like the real DOM */
  content: MNode | null = this.nodeName === "TEMPLATE" ? Object.assign(new MNode(11, "#document-fragment"), { inert: true }) : null;
  get innerHTML(): string {
    return this.childNodes.map(serialize).join("");
  }
  set innerHTML(html: string) {
    const target = this.content ?? this;
    for (const c of target.childNodes) c.parentNode = null;
    target.childNodes = [];
    parseHTML(html, target, this.namespaceURI === SVG_NS && this.nodeName !== "FOREIGNOBJECT");
  }
  protected override shallowClone() {
    const el = new MElement(this.nodeName.toLowerCase(), this.namespaceURI);
    if (this.namespaceURI === SVG_NS) el.nodeName = this.nodeName;
    for (const [k, v] of this.attributes) el.attributes.set(k, v);
    el.style.cssText = this.style.cssText;
    return el;
  }
  get outerHTML(): string {
    return serialize(this);
  }
}

function serialize(n: MNode): string {
  if (n instanceof MText) return n.data;
  if (n instanceof MComment) return `<!--${n.data}-->`;
  if (n instanceof MElement) {
    const tag = n.nodeName.toLowerCase();
    let attrs = [...n.attributes].map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${v}"`)).join("");
    const css = n.style.cssText;
    if (css) attrs += ` style="${css}"`;
    return `<${tag}${attrs}>${n.innerHTML}</${tag}>`;
  }
  return n.childNodes.map(serialize).join("");
}

const SVG_NS = "http://www.w3.org/2000/svg";
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const decode = (s: string) => s.replace(/&(#\d+|[a-z]+);/gi, (m, e) => (e[0] === "#" ? String.fromCharCode(+e.slice(1)) : (ENTITIES[e] ?? m)));

/** Small HTML parser: enough for the templates the fk compiler emits. */
function parseHTML(html: string, root: MNode, svg: boolean) {
  const stack: { node: MNode; svg: boolean }[] = [{ node: root, svg }];
  const re = /<!--([\s\S]*?)-->|<!>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s/>=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1]!;
    if (m[1] !== undefined || m[0] === "<!>") top.node.appendChild(new MComment(m[1] ?? ""));
    else if (m[2] !== undefined) {
      const tag = m[2].toLowerCase();
      for (let i = stack.length - 1; i > 0; i--)
        if (stack[i]!.node.nodeName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
    } else if (m[3] !== undefined) {
      const tag = m[3];
      const inSvg = top.svg || tag.toLowerCase() === "svg";
      const el = new MElement(inSvg ? tag : tag.toLowerCase(), inSvg ? SVG_NS : null);
      for (const a of (m[4] ?? "").matchAll(/([^\s/>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))
        el.setAttribute(a[1]!, decode(a[2] ?? a[3] ?? a[4] ?? ""));
      top.node.appendChild(el);
      const selfClosing = m[5] === "/" || (!inSvg && VOID.has(tag.toLowerCase()));
      if (!selfClosing) stack.push({ node: el, svg: inSvg && tag !== "foreignObject" });
    } else if (m[6] !== undefined) top.node.appendChild(new MText(decode(m[6])));
  }
}

class MDocument extends MNode {
  listeners: Record<string, Function[]> = {};
  /** the <html> element: its inline style is what the router reads and sets (scroll-behavior) */
  documentElement = new MElement("html");
  head = new MElement("head");
  body = new MElement("body");
  title = "";
  constructor() {
    super(9, "#document");
  }
  createElement(tag: string) {
    return new MElement(tag);
  }
  /** a node taken out of where it is (a template's contents) into this document */
  adoptNode<T extends MNode>(n: T): T {
    n.parentNode?.removeChild(n);
    adopt(n, false);
    return n;
  }
  createElementNS(ns: string, tag: string) {
    return new MElement(tag, ns);
  }
  createTextNode(v: string) {
    return new MText(v);
  }
  getElementById(id: string): MNode | null {
    const find = (n: MNode): MNode | null => {
      if (n instanceof MElement && n.getAttribute("id") === id) return n;
      for (const c of n.childNodes) {
        const f = find(c);
        if (f !== null) return f;
      }
      return null;
    };
    return find(this.body);
  }
  createComment(v: string) {
    return new MComment(v);
  }
  createRange() {
    // `start`: the node before the range (null: it starts at the parent's first child)
    let start: MNode | null = null;
    // the node after the range (null: it ends at the parent's last child)
    let end!: MNode | null;
    let first: MNode | null = null;
    return {
      setStartAfter(n: MNode) {
        start = n;
      },
      setStartBefore(n: MNode) {
        start = n.previousSibling;
        if (start === null) first = n.parentNode!;
      },
      setEndBefore(n: MNode) {
        end = n;
      },
      setEndAfter(n: MNode) {
        end = n.nextSibling;
      },
      deleteContents() {
        const p = start !== null ? start.parentNode! : first!;
        const next = () => (start !== null ? start.nextSibling : p.firstChild);
        while (next() !== end) p.removeChild(next()!);
      },
    };
  }
  createDocumentFragment() {
    return new MNode(11, "#document-fragment");
  }
  addEventListener(type: string, fn: Function) {
    (this.listeners[type] ??= []).push(fn);
  }
}

/**
 * MutationObserver for attributes (what fk/router uses: a link's href):
 * records are delivered in a microtask, as browsers do.
 */
type Watch = { cb: (records: { target: unknown; attributeName: string }[]) => void; filter?: string[]; pending: { target: unknown; attributeName: string }[] };
const watched = new Map<object, Watch[]>();
function observed(el: object, name: string) {
  for (const w of watched.get(el) ?? []) {
    if (w.filter !== undefined && !w.filter.includes(name)) continue;
    if (w.pending.push({ target: el, attributeName: name }) === 1)
      queueMicrotask(() => {
        const r = w.pending;
        w.pending = [];
        w.cb(r);
      });
  }
}
class MMutationObserver {
  private w: Watch;
  constructor(cb: Watch["cb"]) {
    this.w = { cb, pending: [] };
  }
  observe(el: object, options: { attributeFilter?: string[] }) {
    this.w.filter = options.attributeFilter;
    const list = watched.get(el) ?? [];
    if (!list.includes(this.w)) list.push(this.w);
    watched.set(el, list);
  }
  disconnect() {
    for (const [el, list] of watched) watched.set(el, list.filter((x) => x !== this.w));
  }
}
(globalThis as any).MutationObserver = MMutationObserver;

export const document = new MDocument();
(globalThis as any).document = document;

/**
 * A window with the History API, as the router uses it: `location` (path,
 * search, hash, origin), `history` (push, replace, back, forward: popstate
 * fires on back/forward), `scrollTo`.
 */
const ORIGIN = "http://localhost";
const entries: { url: URL; state: unknown }[] = [{ url: new URL("/", ORIGIN), state: null }];
let at = 0;
const winListeners: Record<string, Function[]> = {};
export const window: any = {
  scrolledTo: null as unknown,
  addEventListener(type: string, fn: Function) {
    (winListeners[type] ??= []).push(fn);
  },
  scrollBehavior: undefined as string | undefined,
  scrollTo(x: number | { top?: number; left?: number; behavior?: string }, y?: number) {
    window.scrolledTo = typeof x === "object" ? [x.left ?? 0, x.top ?? 0] : [x, y];
    window.scrollBehavior = typeof x === "object" ? x.behavior : undefined;
  },
  location: {
    get href() {
      return entries[at]!.url.href;
    },
    get origin() {
      return ORIGIN;
    },
    get pathname() {
      return entries[at]!.url.pathname;
    },
    get search() {
      return entries[at]!.url.search;
    },
    get hash() {
      return entries[at]!.url.hash;
    },
    assign(href: string) {
      window.assigned = href;
    },
    reload() {
      window.reloaded = (window.reloaded ?? 0) + 1;
    },
  },
};
const go = (d: number) => {
  at = Math.max(0, Math.min(entries.length - 1, at + d));
  for (const fn of winListeners.popstate ?? []) fn({ type: "popstate", state: entries[at]!.state });
};
export const history: any = {
  get state() {
    return entries[at]!.state;
  },
  get length() {
    return entries.length;
  },
  pushState(state: unknown, _: string, url: string) {
    entries.length = at + 1;
    entries.push({ url: new URL(url, entries[at]!.url), state });
    at++;
  },
  replaceState(state: unknown, _: string, url: string) {
    entries[at] = { url: new URL(url, entries[at]!.url), state };
  },
  back: () => go(-1),
  forward: () => go(1),
};
(globalThis as any).window = window;
(globalThis as any).history = history;

/** Fires an event that bubbles up to document. */
export function fire(target: any, type: string, init: Record<string, any> = {}) {
  const e: any = {
    type,
    target,
    bubbles: true,
    cancelBubble: false,
    defaultPrevented: false,
    stopPropagation() {
      this.cancelBubble = true;
    },
    preventDefault() {
      this.defaultPrevented = true;
    },
    // seen from outside a closed shadow root, its nodes are not in the path (as in the browser)
    composedPath() {
      const path: any[] = [];
      for (let n = target; n; n = n.parentNode ?? n.host) path.push(n);
      path.push(document, window);
      const at = path.indexOf(dispatching);
      let cut = 0;
      path.forEach((n, i) => n.host !== undefined && n.mode === "closed" && i < at && (cut = i + 1));
      return path.slice(cut);
    },
    ...init,
  };
  let dispatching: any = null;
  // through a shadow root: its listeners see the target inside; past it, the event goes on from
  // its host (as its target) when it is composed (a click), and stops there when not (a change)
  for (let n = target; n && !e.cancelBubble; n = n.parentNode) {
    dispatching = n;
    for (const fn of n.listeners?.[type] ?? []) fn.call(n, e);
    if (n.host !== undefined) {
      if (!e.composed) return e;
      e.target = n = dispatching = n.host;
      for (const fn of n.listeners?.[type] ?? []) if (!e.cancelBubble) fn.call(n, e);
    }
  }
  dispatching = document;
  if (!e.cancelBubble) for (const fn of document.listeners[type] ?? []) fn.call(document, e);
  if (!e.cancelBubble) for (const fn of winListeners[type] ?? []) fn.call(window, e);
  return e;
}

export const container = () => document.createElement("div") as unknown as HTMLElement;

/**
 * `value` of <select> and <option>, as browsers behave (measured in Edge): an
 * option's value is its value attribute, else its text; a select shows its
 * chosen option, or its first one while none was chosen; setting a value no
 * option has leaves it with none (""), until options are added to it.
 */
function formValue(el: MElement) {
  if (el.nodeName === "OPTION") {
    Object.defineProperty(el, "value", {
      get: () => el.getAttribute("value") ?? el.textContent,
      set: (v: string) => el.setAttribute("value", String(v)),
    });
    return;
  }
  // undefined: none chosen yet (the first option shows); null: chosen none
  let chosen: MElement | null | undefined;
  const options = (): MElement[] => {
    const out: MElement[] = [];
    const walk = (n: MNode) => {
      for (const c of n.childNodes) if (c instanceof MElement) c.nodeName === "OPTION" ? out.push(c) : walk(c);
    };
    walk(el);
    return out;
  };
  Object.defineProperty(el, "value", {
    get: () => {
      const all = options();
      if (chosen && !all.includes(chosen)) chosen = undefined;
      const o = chosen === undefined ? all[0] : chosen;
      return o ? (o as any).value : "";
    },
    set: (v: unknown) => {
      chosen = options().find((o) => (o as any).value === String(v)) ?? null;
    },
  });
  const insert = MNode.prototype.insertBefore;
  el.insertBefore = function (n: MNode, ref: MNode | null) {
    const r = insert.call(el, n, ref);
    if (chosen === null && n instanceof MElement) chosen = undefined; // options added: the first shows
    return r;
  };
}

