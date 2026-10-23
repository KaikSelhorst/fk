// Minimal DOM, for tests only (avoids depending on happy-dom/jsdom).

class MNode {
  parentNode: MNode | null = null;
  childNodes: MNode[] = [];
  constructor(
    public nodeType: number,
    public nodeName: string,
  ) {}
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): MNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes[p.childNodes.indexOf(this) + 1] ?? null) : null;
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
}

class MText extends MNode {
  constructor(public data: string) {
    super(3, "#text");
  }
  override get textContent() {
    return this.data;
  }
  override set textContent(v: string) {
    this.data = v;
  }
}

class MElement extends MNode {
  attributes = new Map<string, string>();
  listeners: Record<string, Function[]> = {};
  style: any;
  value = "";
  checked = false;
  disabled = false;
  constructor(
    tag: string,
    public namespaceURI: string | null = null,
  ) {
    super(1, tag.toUpperCase());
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
    this.attributes.set(k, String(v));
  }
  getAttribute(k: string) {
    return this.attributes.get(k) ?? null;
  }
  removeAttribute(k: string) {
    this.attributes.delete(k);
  }
  addEventListener(type: string, fn: Function) {
    (this.listeners[type] ??= []).push(fn);
  }
  get innerHTML(): string {
    return this.childNodes.map(serialize).join("");
  }
  get outerHTML(): string {
    return serialize(this);
  }
}

function serialize(n: MNode): string {
  if (n instanceof MText) return n.data;
  if (n instanceof MElement) {
    const tag = n.nodeName.toLowerCase();
    let attrs = [...n.attributes].map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${v}"`)).join("");
    const css = n.style.cssText;
    if (css) attrs += ` style="${css}"`;
    return `<${tag}${attrs}>${n.innerHTML}</${tag}>`;
  }
  return n.childNodes.map(serialize).join("");
}

class MDocument extends MNode {
  listeners: Record<string, Function[]> = {};
  body = new MElement("body");
  constructor() {
    super(9, "#document");
  }
  createElement(tag: string) {
    return new MElement(tag);
  }
  createElementNS(ns: string, tag: string) {
    return new MElement(tag, ns);
  }
  createTextNode(v: string) {
    return new MText(v);
  }
  createDocumentFragment() {
    return new MNode(11, "#document-fragment");
  }
  addEventListener(type: string, fn: Function) {
    (this.listeners[type] ??= []).push(fn);
  }
}

export const document = new MDocument();
(globalThis as any).document = document;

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
    ...init,
  };
  for (let n = target; n && !e.cancelBubble; n = n.parentNode) {
    for (const fn of n.listeners?.[type] ?? []) fn.call(n, e);
  }
  if (!e.cancelBubble) for (const fn of document.listeners[type] ?? []) fn.call(document, e);
  return e;
}

export const container = () => document.createElement("div") as unknown as HTMLElement;
