// Minimal DOM, for tests only (avoids depending on happy-dom/jsdom). What it has follows the browser
// (Edge, measured) where a test can see it: events with capture, bubbling and shadow roots; focus and
// the Tab order; popovers, their buttons and light dismiss; <dialog>; MutationObserver; selectors.
// One leniency: a detached tree's events still reach the document and the window (tests render
// into a detached <div>, and fk delegates its events from the document).

type Listener = { fn: Function | { handleEvent: Function }; capture: boolean; once: boolean; removed?: true };
type Listeners = Record<string, Listener[]>;
type ListenOptions = boolean | { capture?: boolean; once?: boolean; passive?: boolean; signal?: AbortSignal };
const captures = (o?: ListenOptions) => (typeof o === "boolean" ? o : !!o?.capture);
function listen(map: Listeners, type: string, fn: any, o?: ListenOptions) {
  if (fn == null) return;
  const capture = captures(o);
  const list = (map[type] ??= []);
  if (list.some((l) => l.fn === fn && l.capture === capture)) return;
  if (typeof o === "object" && o.signal?.aborted) return;
  list.push({ fn, capture, once: typeof o === "object" && !!o.once });
  if (typeof o === "object" && o.signal) o.signal.addEventListener("abort", () => unlisten(map, type, fn, capture));
}
function unlisten(map: Listeners, type: string, fn: any, o?: ListenOptions) {
  const capture = captures(o);
  const list = map[type] ?? [];
  const i = list.findIndex((l) => l.fn === fn && l.capture === capture);
  if (i >= 0) list.splice(i, 1)[0]!.removed = true;
}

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
  listeners: Listeners = {};
  addEventListener(type: string, fn: any, o?: ListenOptions) {
    listen(this.listeners, type, fn, o);
  }
  removeEventListener(type: string, fn: any, o?: ListenOptions) {
    unlisten(this.listeners, type, fn, o);
  }
  /** an Event made with `new Event()`/`new CustomEvent()`: dispatched as fire() does; false once cancelled */
  dispatchEvent(ev: Event): boolean {
    const e = fire(this, ev.type, { ...ev, bubbles: ev.bubbles, cancelable: ev.cancelable, composed: ev.composed, detail: (ev as CustomEvent).detail, original: ev });
    // what a listener wrote on it stays, for when it is sent again
    for (const k of Object.keys(e)) if (k.startsWith("$")) (ev as any)[k] = e[k];
    if (e.defaultPrevented) ev.preventDefault();
    return !e.defaultPrevented;
  }
  get ownerDocument(): unknown {
    return this.inert ? INERT_DOC : (globalThis as any).document;
  }
  /** in the page: under the document, a shadow root's nodes too once their host is */
  get isConnected(): boolean {
    let n: any = this;
    while (n.parentNode !== null || n.host !== undefined) n = n.parentNode ?? n.host;
    return n === (globalThis as any).document;
  }
  /** the topmost node above it: a shadow root (it has a host), the document, or a detached node; composed, past the hosts (#111) */
  getRootNode(o?: { composed?: boolean }): MNode {
    let n: any = this;
    for (;;) {
      while (n.parentNode !== null && n.host === undefined) n = n.parentNode;
      if (!o?.composed || n.host === undefined) return n;
      n = n.host;
    }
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
  contains(n: MNode | null | undefined): boolean {
    for (let c = n ?? null; c !== null; c = c.parentNode) if (c === this) return true;
    return false;
  }
  get children(): MElement[] {
    return this.childNodes.filter((c): c is MElement => c.nodeType === 1);
  }
  get childElementCount() {
    return this.children.length;
  }
  get lastElementChild(): MElement | null {
    return this.children.at(-1) ?? null;
  }
  get previousElementSibling(): MNode | null {
    const p = this.parentNode;
    return p ? (p.childNodes.slice(0, p.childNodes.indexOf(this)).findLast((c) => c.nodeType === 1) ?? null) : null;
  }
  /** the first element under it that matches (see compile() for the selectors) */
  querySelector(sel: string): MElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
  /** the elements under it that match, in document order (not in shadow roots or a template's contents) */
  querySelectorAll(sel: string): MElement[] {
    const test = compile(sel);
    const out: MElement[] = [];
    const walk = (n: MNode) => {
      for (const c of n.childNodes)
        if (c instanceof MElement) {
          if (test(c)) out.push(c);
          walk(c);
        }
    };
    walk(this);
    return out;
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
    // before itself: before its next sibling, where it already is (#114)
    if (ref === n) ref = n.nextSibling;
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
    if (watching) changed(this, [n], []);
    return n;
  }
  appendChild(n: MNode) {
    return this.insertBefore(n, null);
  }
  /** moved within its tree, never out of the page meanwhile: the top layer, a popover and the focus stay (#602) */
  moveBefore(n: MNode, ref: MNode | null) {
    if (n.getRootNode({ composed: true }) !== this.getRootNode({ composed: true })) throw new DOMException("moveBefore: from another tree", "HierarchyRequestError");
    if (ref === n) ref = n.nextSibling;
    if (ref !== null && ref.parentNode !== this) throw new DOMException("moveBefore: ref is not a child", "NotFoundError");
    const from = n.parentNode!;
    from.childNodes.splice(from.childNodes.indexOf(n), 1);
    this.childNodes.splice(ref === null ? this.childNodes.length : this.childNodes.indexOf(ref), 0, n);
    n.parentNode = this;
    // Chrome: what has the focus in it is scrolled into view at the next layout, one asked for or the next frame's
    if (focused && deepContains(n, focused)) (unseen = focused), setTimeout(layout);
    if (watching) changed(from, [], [n]), changed(this, [n], []);
  }
  /** nodes or strings (made text) at its end, at its start, before or after it, or in place of its children (#118) */
  append(...ns: (MNode | string)[]) {
    for (const n of ns) this.appendChild(typeof n === "string" ? new MText(n) : n);
  }
  prepend(...ns: (MNode | string)[]) {
    const first = this.firstChild;
    for (const n of ns) this.insertBefore(typeof n === "string" ? new MText(n) : n, first);
  }
  before(...ns: (MNode | string)[]) {
    const p = this.parentNode;
    for (const n of ns) p?.insertBefore(typeof n === "string" ? new MText(n) : n, this);
  }
  after(...ns: (MNode | string)[]) {
    const p = this.parentNode;
    const next = this.nextSibling;
    for (const n of ns) p?.insertBefore(typeof n === "string" ? new MText(n) : n, next);
  }
  replaceChildren(...ns: (MNode | string)[]) {
    for (const c of [...this.childNodes]) this.removeChild(c);
    this.append(...ns);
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
    if (watching) changed(this, [], [n]);
    // a popover shown, taken out of the page: hidden, without its events; a modal dialog leaves the top
    // layer (no longer modal, still open), as the browser does
    for (const p of [...showing]) if (!p.isConnected) p.hide(false, false);
    // what was scrolled in it is at its top, with no event (moveBefore() keeps it, #752)
    for (const e of n.nodeType === 1 ? [n as any, ...n.querySelectorAll("*")] : []) e.scrolledAt = [0, 0];
    // (nor is it focused once it is put back)
    if (focused !== null && !focused.isConnected) focused = null;
    for (const t of [...topLayer]) if (t.modal && !t.isConnected) topLayer.splice(topLayer.indexOf(t), 1), (t.modal = false);
    return n;
  }
  /** its text nodes', under it: comments left out (a comment's own is its data, #115) */
  get textContent(): string {
    return this.childNodes.map((c) => (c.nodeType === 8 ? "" : c.textContent)).join("");
  }
  set textContent(v: string) {
    const gone = this.childNodes;
    for (const c of gone) c.parentNode = null;
    this.childNodes = [];
    if (watching && gone.length) changed(this, [], gone);
    if (v != null && v !== "") this.appendChild(new MText(String(v)));
  }
  /** the same node, written apart: its name, its attributes in any order, its text and its children */
  isEqualNode(n: MNode | null): boolean {
    if (n === null || n.nodeType !== this.nodeType || n.nodeName !== this.nodeName || n.childNodes.length !== this.childNodes.length) return false;
    if ((this.nodeType === 3 || this.nodeType === 8) && n.textContent !== this.textContent) return false;
    if (this instanceof MElement) {
      const names = this.getAttributeNames();
      const other = n as MElement;
      if (names.length !== other.getAttributeNames().length || names.some((k) => other.getAttribute(k) !== this.getAttribute(k))) return false;
    }
    return this.childNodes.every((c, i) => c.isEqualNode(n.childNodes[i]!));
  }
  cloneNode(deep = false): MNode {
    const copy = this.shallowClone();
    copy.inert = this.inert;
    if (deep) for (const c of this.childNodes) copy.appendChild(c.cloneNode(true));
    // (a <select> of a template: the browser chooses among the options it has by now)
    if (deep && copy.nodeName === "SELECT") (copy as any).settle();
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
    return this.data;
  }
  override set textContent(v: string) {
    this.data = v;
  }
  protected override shallowClone() {
    return new MComment(this.data);
  }
}

class MText extends MNode {
  constructor(private text: string) {
    super(3, "#text");
  }
  get data() {
    return this.text;
  }
  set data(v: string) {
    this.text = v;
    if (watching) record(this, (o) => (o.characterData ? { type: "characterData", target: this, attributeName: null, oldValue: null, addedNodes: [], removedNodes: [], previousSibling: null, nextSibling: null } : null));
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
  constructor(
    readonly host: MElement,
    readonly mode = "open",
  ) {
    super(11, "#document-fragment");
  }
  /** its contents as HTML, read and written as an element's (#108) */
  get innerHTML(): string {
    return this.childNodes.map(serialize).join("");
  }
  set innerHTML(html: string) {
    const gone = this.childNodes;
    for (const c of gone) c.parentNode = null;
    this.childNodes = [];
    if (watching && gone.length) changed(this, [], gone);
    parseHTML(html, this, false);
  }
  /** the element focused in it */
  get activeElement(): MElement | null {
    for (let f: any = focused; f; f = f.getRootNode().host) if (f.getRootNode() === this) return f;
    return null;
  }
}

/** Natively focusable: what Tab reaches without a tabindex */
function natively(el: MElement): boolean {
  switch (el.localName) {
    case "a":
    case "area":
      return el.hasAttribute("href");
    case "button":
    case "select":
    case "textarea":
    case "iframe":
      return true;
    case "input":
      return el.getAttribute("type") !== "hidden";
    case "summary":
      return el.parentNode instanceof MElement && el.parentNode.localName === "details" && el.parentNode.children.find((c) => c.localName === "summary") === el;
  }
  return el.hasAttribute("contenteditable") && el.getAttribute("contenteditable") !== "false";
}
const FORM = new Set(["button", "input", "select", "textarea", "fieldset", "option", "optgroup"]);
/** disabled: a form control with the attribute, or in a disabled <fieldset> (not in its first <legend>) */
function disabledEl(el: MElement): boolean {
  if (!FORM.has(el.localName)) return false;
  if (el.hasAttribute("disabled")) return true;
  if (el.localName === "option") return el.parentNode instanceof MElement && el.parentNode.localName === "optgroup" && el.parentNode.hasAttribute("disabled");
  for (let c: MNode = el, p = el.parentNode; p instanceof MElement; c = p, p = p.parentNode)
    if (p.localName === "fieldset" && p.hasAttribute("disabled")) return !(c instanceof MElement && c.localName === "legend" && p.children.find((x) => x.localName === "legend") === c);
  return false;
}
/** shown: no hidden ancestor, no closed popover, dialog or details around it, no display: none */
function rendered(el: MElement): boolean {
  for (let c: any = el, p: any = el.parentNode; c; c = p, p = p?.parentNode ?? p?.host) {
    if (!(c instanceof MElement)) continue;
    if (c.hasAttribute("hidden") || c.style.display === "none") return false;
    if (c.hasAttribute("popover") && !c.popoverShowing) return false;
    if (c.localName === "dialog" && !c.hasAttribute("open")) return false;
    if (p instanceof MElement && p.localName === "details" && !p.hasAttribute("open") && p.children.find((x) => x.localName === "summary") !== c) return false;
  }
  return true;
}
/** out of reach: under an inert ancestor, or behind a modal dialog (not in it, nor in what is shown above it) */
function inert(el: MElement): boolean {
  for (let c: any = el; c; c = c.parentNode ?? c.host) if (c instanceof MElement && c.hasAttribute("inert")) return true;
  const m = topLayer.findLastIndex((t) => t.modal);
  if (m < 0) return false;
  return !topLayer.slice(m).some((t) => deepContains(t, el));
}
/** `a` holds `b`, through shadow roots too */
function deepContains(a: MNode, b: MNode): boolean {
  for (let c: any = b; c; c = c.parentNode ?? c.host) if (c === a) return true;
  return false;
}
function focusable(el: MElement): boolean {
  return el.isConnected && !disabledEl(el) && (el.hasAttribute("tabindex") || natively(el)) && rendered(el) && !inert(el);
}

/** The element focused, and whether it shows it (:focus-visible: reached from the keyboard, or a text field) */
let focused: MElement | null = null;
let visible = false;
/** the last input: the keyboard (true) or a pointer; a script's focus() shows like it */
let keyboard = true;
/** what `moveBefore` moved with the focus in it, until the next layout; and what the page was scrolled to then, unless it filled the view (its scale) */
let unseen: MElement | null = null;
export const scrolledTo: MElement[] = [];
const layout = () => {
  // (Firefox, with no scrollIntoViewIfNeeded(), the other way round: its scroll anchoring follows what is that large)
  if (unseen && parseFloat(unseen.style.scale) > 1e3 !== "scrollIntoViewIfNeeded" in unseen) scrolledTo.push(unseen);
  unseen = null;
};
/** where Tab goes from, with nothing focused: the last element tapped */
let start: MElement | null = null;
const TEXT = /^(text|search|email|url|tel|password|number|date|time|datetime-local|month|week)$/;
function setFocus(next: MElement | null) {
  const prev = focused && focused.isConnected ? focused : null;
  if (prev === next) return;
  focused = null;
  if (prev) {
    fire(prev, "blur", { bubbles: false, cancelable: false, composed: true, relatedTarget: next });
    fire(prev, "focusout", { cancelable: false, composed: true, relatedTarget: next });
  }
  if (next === null || !next.isConnected) return;
  focused = next;
  visible = keyboard || next.localName === "textarea" || (next.localName === "input" && TEXT.test(next.getAttribute("type") ?? "text")) || next.hasAttribute("contenteditable");
  fire(next, "focus", { bubbles: false, cancelable: false, composed: true, relatedTarget: prev });
  fire(next, "focusin", { cancelable: false, composed: true, relatedTarget: prev });
}

/** The elements in the top layer (modal dialogs, popovers shown), the last on top; and the popovers shown. */
const topLayer: MElement[] = [];
const showing = new Set<MElement>();
/** the shown auto (or hint) popover `n` is in, or whose button `n` is in: the one a click in `n` keeps */
function keptBy(n: MNode | null): MElement | null {
  let best: MElement | null = null;
  for (let c: any = n; c; c = c.parentNode ?? c.host)
    for (const p of [c.popoverShowing && c.popover !== "manual" ? c : null, c.popoverTargetElement?.popoverShowing ? c.popoverTargetElement : null])
      if (p && p.popover !== "manual" && (best === null || topLayer.indexOf(p) > topLayer.indexOf(best))) best = p;
  return best;
}
/** the auto and hint popovers shown above `keep` (all, with none), hidden from the top down; only the hints, for a hint shown */
function hideAbove(keep: MElement | null, focusBack: boolean, hints = false) {
  for (let i = topLayer.length - 1; i >= 0 && topLayer[i] !== keep; i--) {
    const t = topLayer[i]!;
    if (t.popoverShowing && (hints ? t.popover === "hint" : t.popover !== "manual")) t.hide(focusBack, true);
  }
}
/** Esc: the dialog or popover on top asked to close (a dialog first sends cancel, which can keep it) */
function closeRequest() {
  const t = topLayer.findLast((t) => t.modal || (t.popoverShowing && t.popover !== "manual"));
  if (t === undefined) return;
  if (t.modal) {
    if (!fire(t, "cancel", { bubbles: false }).defaultPrevented) t.close();
  } else t.hide(true, true);
}
/** a toggle event, sent later and once for several changes in a row (as the browser does) */
function toggled(el: MElement, oldState: string, newState: string) {
  const p = (el as any).$toggle;
  if (p) return void (p.newState = newState);
  const e = ((el as any).$toggle = { oldState, newState });
  setTimeout(() => {
    (el as any).$toggle = undefined;
    fire(el, "toggle", { bubbles: false, cancelable: false, oldState: e.oldState, newState: e.newState });
  });
}

class MElement extends MNode {
  shadowRoot: MShadowRoot | null = null;
  /** its shadow root, open or closed: the keyboard goes through a closed one too (#109) */
  root: MShadowRoot | null = null;
  /** a closed one is not the element's shadowRoot, as in the browser */
  attachShadow(init: { mode: string }) {
    const root = (this.root = new MShadowRoot(this, init.mode));
    if (init.mode !== "closed") this.shadowRoot = root;
    return root;
  }
  /** a click by code (el.click()), as the browser sends it: up to the window; none on a disabled control */
  click() {
    if (disabledEl(this)) return;
    fire(this, "click", { button: 0, composed: true, detail: 0 });
  }

  // focus
  // where it is scrolled to, on the prototype as in the browser
  scrolledAt = [0, 0];
  scrolledHow: string | undefined;
  get scrollTop() {
    return this.scrolledAt[1]!;
  }
  set scrollTop(y: number) {
    this.scrolledAt[1] = y;
  }
  get scrollLeft() {
    return this.scrolledAt[0]!;
  }
  set scrollLeft(x: number) {
    this.scrolledAt[0] = x;
  }
  scrollTo(o: { top: number; left: number; behavior?: string }) {
    if (this.isConnected) (this.scrolledAt = [o.left, o.top]), (this.scrolledHow = o.behavior);
  }
  focus(_?: { preventScroll?: boolean }) {
    if (focusable(this)) setFocus(this);
  }
  blur() {
    if (focused === this) setFocus(null);
  }
  /** the tabindex written, else 0 for what Tab reaches without one and -1 for the rest */
  get tabIndex(): number {
    const t = this.getAttribute("tabindex");
    return t !== null && /^\s*-?\d+\s*$/.test(t) ? parseInt(t) : natively(this) ? 0 : -1;
  }
  set tabIndex(v: number) {
    this.setAttribute("tabindex", String(Math.trunc(Number(v)) || 0));
  }

  // reflected attributes
  get id(): string {
    // a form's fields are its properties by name, before its own (all of them are, in the browser)
    if (this.localName === "form") for (const f of this.querySelectorAll("input")) if (f.getAttribute("name") === "id") return f as never;
    return this.getAttribute("id") ?? "";
  }
  set id(v: string) {
    this.setAttribute("id", v);
  }
  get hidden() {
    return this.hasAttribute("hidden");
  }
  /** an image's */
  get alt() {
    return this.localName === "img" ? (this.getAttribute("alt") ?? "") : undefined;
  }
  set alt(v: string | undefined) {
    this.setAttribute("alt", v ?? "");
  }
  set hidden(v: boolean) {
    v ? this.setAttribute("hidden", "") : this.removeAttribute("hidden");
  }
  /** drawn: in nothing `hidden` or `display: none` (written on it), nor in a closed popover or dialog, with a box of its own (not `display: contents`). Outside the page too, where tests mount theirs */
  checkVisibility(o?: { visibilityProperty?: boolean }): boolean {
    if (this.style?.display === "contents" || (o?.visibilityProperty && getComputedStyle(this as any).visibility === "hidden")) return false;
    for (let e: any = this; e instanceof MElement; e = e.parentNode)
      if (e.hidden || e.style?.display === "none" || (e.hasAttribute("popover") && !e.popoverShowing) || (e.localName === "dialog" && !e.hasAttribute("open"))) return false;
    return true;
  }
  private own?: boolean;
  /** a form control's: the one its `form` names, else the one around it */
  get form(): MElement | null | undefined {
    if (!FORM.has(this.localName)) return undefined;
    const id = this.getAttribute("form");
    return id === null ? this.closest("form") : ((this.getRootNode() as any).getElementById?.(id) ?? null);
  }
  /** a form control's reflects its attribute; any other element's is its own property */
  get disabled(): boolean {
    return FORM.has(this.localName) ? this.hasAttribute("disabled") : !!this.own;
  }
  set disabled(v: boolean) {
    if (!FORM.has(this.localName)) this.own = v;
    else v ? this.setAttribute("disabled", "") : this.removeAttribute("disabled");
  }
  /** a <dialog>'s and a <details>' reflect their attribute (a details sends toggle once it changes) */
  get open(): boolean {
    return this.hasAttribute("open");
  }
  set open(v: boolean) {
    v ? this.setAttribute("open", "") : this.removeAttribute("open");
  }
  get closedBy(): string {
    return this.getAttribute("closedby") ?? (this.modal ? "closerequest" : "none");
  }
  set closedBy(v: string) {
    this.setAttribute("closedby", v);
  }

  // <dialog>
  modal = false;
  returnValue = "";
  /** what was focused as it opened: focused again once it closes */
  private focusedBefore: MElement | null = null;
  /** modal: in the top layer, the rest of the page inert; the focus to its autofocus, else its first focusable, else to it */
  showModal() {
    if (this.open) {
      if (this.modal) return;
      throw new Error("InvalidStateError: showModal() on a dialog open as non-modal");
    }
    if (!this.isConnected) throw new Error("InvalidStateError: showModal() on a dialog not in the page");
    this.setAttribute("open", "");
    this.modal = true;
    topLayer.push(this);
    this.dialogFocus();
  }
  show() {
    if (this.open) return;
    this.setAttribute("open", "");
    this.dialogFocus();
  }
  private dialogFocus() {
    this.focusedBefore = focused;
    // the popovers hidden, but the one it is in
    hideAbove(keptBy(this.parentNode), false);
    const all = this.querySelectorAll("*").filter(focusable);
    const to = all.find((e) => e.hasAttribute("autofocus")) ?? all[0];
    if (to) setFocus(to);
    else if (this.isConnected) setFocus(this);
  }
  /** closed: the focus back where it was (a modal's always; a non-modal's while the focus is in it), then close, later */
  close(value?: string) {
    if (!this.open) return;
    if (value !== undefined) this.returnValue = value;
    const wasModal = this.modal;
    this.removeAttribute("open");
    this.modal = false;
    if (topLayer.includes(this)) topLayer.splice(topLayer.indexOf(this), 1);
    const back = this.focusedBefore;
    this.focusedBefore = null;
    if (back && (wasModal || deepContains(this, focused!))) back.focus();
    setTimeout(() => fire(this, "close", { bubbles: false, cancelable: false }));
  }
  requestClose(value?: string) {
    if (!this.open) return;
    if (!fire(this, "cancel", { bubbles: false }).defaultPrevented) this.close(value);
  }

  // popover
  popoverShowing = false;
  private target: MElement | null = null;
  /** null while it is out of the button's tree, as one made only while it is open (#683) */
  get popoverTargetElement(): MElement | null {
    for (let r: any = this.getRootNode(); this.target !== null && r; r = r.host?.getRootNode()) if (this.target.getRootNode() === r) return this.target;
    return null;
  }
  set popoverTargetElement(el: MElement | null) {
    this.target = el;
  }
  popoverTargetAction = "toggle";
  get popover(): string | null {
    const p = this.getAttribute("popover");
    return p === null ? null : p === "manual" || p === "hint" ? p : "auto";
  }
  set popover(v: string | null) {
    v === null ? this.removeAttribute("popover") : this.setAttribute("popover", v);
  }
  /** shown: beforetoggle (it can keep it closed), the other auto popovers that are not its own (it is in one, or its button is) hidden, toggle later */
  showPopover(o?: { source?: MElement }) {
    if (!this.hasAttribute("popover")) throw new Error("NotSupportedError: showPopover() on an element without popover");
    if (this.popoverShowing) return;
    if (!this.isConnected) throw new Error("InvalidStateError: showPopover() on a popover not in the page");
    if (fire(this, "beforetoggle", { bubbles: false, oldState: "closed", newState: "open" }).defaultPrevented || this.popoverShowing || !this.isConnected) return;
    // a hint closes only the other hints (a tooltip leaves its menu open, #106); an auto one, both
    if (this.popover !== "manual") hideAbove(keptBy(o?.source ?? this.parentNode), false, this.popover === "hint");
    // the focus goes back on hide only to one shown while no auto popover was open: a popover nested in an
    // open one (a submenu) gives none back, its focus is lost (#124)
    this.focusedBefore = [...showing].some((p) => p.popover === "auto") ? null : focused;
    this.popoverShowing = true;
    showing.add(this);
    topLayer.push(this);
    toggled(this, "closed", "open");
  }
  hidePopover() {
    this.hide(true, true);
  }
  togglePopover(force?: boolean | { force?: boolean; source?: MElement }) {
    const f = typeof force === "object" ? force.force : force;
    const show = f ?? !this.popoverShowing;
    show ? this.showPopover(typeof force === "object" ? force : undefined) : this.hidePopover();
    return this.popoverShowing;
  }
  /** hidden (the popovers shown above it first); the focus back where it was if it is in it */
  hide(focusBack: boolean, events: boolean) {
    if (!this.popoverShowing) return;
    if (this.popover !== "manual") hideAbove(this, focusBack);
    if (events) fire(this, "beforetoggle", { bubbles: false, cancelable: false, oldState: "open", newState: "closed" });
    if (!this.popoverShowing) return;
    this.popoverShowing = false;
    showing.delete(this);
    topLayer.splice(topLayer.indexOf(this), 1);
    const back = this.focusedBefore;
    this.focusedBefore = null;
    // the focus in it: back where it was; with nowhere to go, lost a moment later, as the browser's focus
    // fixup leaves an element no longer shown as the page is drawn (a popover around it hidden meanwhile,
    // its parent menu, still gives the focus back where it was before: its own, #124)
    const f = focused;
    if (f && deepContains(this, f)) {
      if (focusBack) back?.focus();
      // (what had it is in the popover too, shown again for its exit with the focus in it: nowhere to go either)
      if (focused === f) queueMicrotask(() => focused === f && !this.popoverShowing && f.blur());
    }
    if (events) toggled(this, "open", "closed");
  }

  getAnimations(_?: { subtree?: boolean }) {
    return [];
  }
  offsetWidth = 0;
  offsetHeight = 0;
  getBoundingClientRect() {
    layout();
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  attributes = new Map<string, string>();
  style: any;
  value = "";
  checked = false;
  /** the tag as written for SVG, lowercase for HTML (as browsers give it) */
  localName: string;
  constructor(
    tag: string,
    public namespaceURI: string | null = null,
  ) {
    super(1, tag.toUpperCase());
    this.localName = namespaceURI === null ? tag.toLowerCase() : tag;
    if (/^(SELECT|OPTION|BUTTON|LI)$/.test(this.nodeName)) formValue(this);
    if (this.nodeName === "INPUT") rangeValue(this);
    if (this.nodeName === "PROGRESS") Object.defineProperty(this, "value", { get: () => Number(this.getAttribute("value") ?? 0), set: (v: unknown) => this.setAttribute("value", String(Number(v))) });
    formDefault(this);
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
        // (as in the browser: they are the style's own, and only read)
        if (/^(\d+|length|parentRule)$/.test(k as string)) throw new TypeError(`Cannot set property ${k as string} of #<CSSStyleDeclaration> which has only a getter`);
        if (k === "setProperty" || k === "removeProperty") throw new TypeError(`${k} replaced: the browser's style would no longer have it`);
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
    // an href no URL can be: "" parts, as the browser's anchor gives
    return URL.parse(this.attributes.get("href") ?? "", (globalThis as any).location?.href ?? "http://localhost/") ?? { pathname: "", origin: "" };
  }
  get className() {
    return this.attributes.get("class") ?? "";
  }
  /** an attribute change, as classList's: a MutationObserver records it (#107) */
  set className(v: string) {
    this.setAttribute("class", v);
  }
  get classList() {
    const get = () => this.className.split(/\s+/).filter(Boolean);
    const set = (l: string[]) => (this.className = l.join(" "));
    // a token with a space, or empty, throws, as the browser's DOMTokenList does
    const token = (c: string) => {
      if (c === "") throw new DOMException("The token provided must not be empty.", "SyntaxError");
      if (/\s/.test(c)) throw new DOMException(`The token provided ('${c}') contains HTML space characters, which are not valid in tokens.`, "InvalidCharacterError");
      return c;
    };
    return {
      add: (c: string) => !get().includes(token(c)) && set([...get(), c]),
      remove: (c: string) => set(get().filter((x) => x !== token(c))),
      contains: (c: string) => get().includes(c),
      [Symbol.iterator]: () => get()[Symbol.iterator](),
      toggle: (c: string, force?: boolean) => {
        const on = force ?? !get().includes(token(c));
        token(c);
        set(on ? [...get().filter((x) => x !== c), c] : get().filter((x) => x !== c));
        return on;
      },
    };
  }
  setAttribute(k: string, v: string) {
    document.createAttribute(k);
    const old = this.attributes.get(k) ?? null;
    this.attributes.set(k, String(v));
    this.attributeChanged(k, old);
  }
  removeAttribute(k: string) {
    // (kept apart from the attributes here: see style)
    if (k === "style") this.style.cssText = "";
    if (!this.attributes.has(k)) return;
    const old = this.attributes.get(k)!;
    this.attributes.delete(k);
    this.attributeChanged(k, old);
  }
  toggleAttribute(k: string, force?: boolean) {
    const on = force ?? !this.hasAttribute(k);
    on ? this.hasAttribute(k) || this.setAttribute(k, "") : this.removeAttribute(k);
    return on;
  }
  private attributeChanged(k: string, old: string | null) {
    if (watching) attributeRecord(this, k, old);
    // a <details> opened or closed: toggle, later
    if (k === "open" && this.localName === "details" && (old === null) !== !this.hasAttribute("open"))
      toggled(this, old === null ? "closed" : "open", old === null ? "open" : "closed");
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
  matches(sel: string): boolean {
    return compile(sel)(this);
  }
  closest(sel: string): MElement | null {
    const test = compile(sel);
    for (let e: any = this; e?.nodeType === 1; e = e.parentNode) if (test(e)) return e;
    return null;
  }
  scrollIntoView(options?: { behavior?: string }) {
    (globalThis as any).window.scrolledTo = this;
    (globalThis as any).window.scrollBehavior = options?.behavior;
  }
  /** (Chrome and Edge have it, Firefox does not) */
  scrollIntoViewIfNeeded() {}
  /** `<template>` contents (a fragment), like the real DOM */
  content: MNode | null = this.nodeName === "TEMPLATE" ? Object.assign(new MNode(11, "#document-fragment"), { inert: true }) : null;
  get innerHTML(): string {
    return this.childNodes.map(serialize).join("");
  }
  set innerHTML(html: string) {
    const target = this.content ?? this;
    const gone = target.childNodes;
    for (const c of gone) c.parentNode = null;
    target.childNodes = [];
    if (watching && gone.length) changed(target, [], gone);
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
  // a raw carriage return is a line feed, with the one after it (#420)
  html = html.replace(/\r\n?/g, "\n");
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
  /** the <html> element: its inline style is what the router reads and sets (scroll-behavior) */
  documentElement = new MElement("html");
  head = new MElement("head");
  body = new MElement("body");
  title = "";
  /** the document holds <html>, which holds <head> and <body>, as in the browser (#116) */
  constructor() {
    super(9, "#document");
    this.documentElement.append(this.head, this.body);
    this.appendChild(this.documentElement);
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
  /** throws for a name setAttribute refuses, as in the browser */
  createAttribute(k: string) {
    if (k === "" || /[\s=/>\0]/.test(k)) throw new DOMException(`'${k}' is not a valid attribute name.`, "InvalidCharacterError");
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
    return find(this);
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
  /** the element focused (its host, for one in a shadow root), else <body> */
  get activeElement(): MElement {
    let f: any = focused;
    if (!f || !f.isConnected) return this.body;
    while (f.getRootNode().host !== undefined) f = f.getRootNode().host;
    return f;
  }
  hasFocus() {
    return true;
  }
  get defaultView(): any {
    return (this as unknown) === document ? window : null;
  }
}

/** Only the direction of the text (`dir`, the nearest one's), the element's own display, and its visibility: what fk's components read. */
(globalThis as any).getComputedStyle = (el: any) => ({
  direction: el.closest("[dir]")?.getAttribute("dir") === "rtl" ? "rtl" : "ltr",
  display: el.style?.display || (el.hidden || (el.hasAttribute("popover") && !el.popoverShowing) ? "none" : /^(?:a|b|br|button|code|em|i|img|input|label|small|span|strong)$/.test(el.localName) ? "inline" : "block"),
  get visibility() {
    for (let e = el; e instanceof MElement; e = (e as any).parentNode) if ((e as any).style?.visibility) return (e as any).style.visibility;
    return "visible";
  },
});

/**
 * MutationObserver: attributes (with their filter and old value) and children added or removed, on
 * the node or under it (subtree); records delivered in a microtask, as browsers do.
 */
type Options = { childList?: boolean; attributes?: boolean; attributeFilter?: string[]; attributeOldValue?: boolean; subtree?: boolean; characterData?: boolean };
type Record_ = { type: string; target: MNode; attributeName: string | null; oldValue: string | null; addedNodes: MNode[]; removedNodes: MNode[]; previousSibling: null; nextSibling: null };
/** per node watched: each observer and its options */
/** held weakly, as the browser does: a node gone from every test's reach is not kept by an observer never disconnected (#117) */
const observing = new WeakMap<MNode, Map<MMutationObserver, Options>>();
/** registrations made and not disconnected: none, and a change records nothing (the common case) */
let watching = 0;
function record(target: MNode, make: (o: Options, at: MNode) => Record_ | null) {
  const told = new Set<MMutationObserver>();
  for (let n: MNode | null = target; n; n = n.parentNode)
    for (const [obs, o] of observing.get(n) ?? []) {
      if (told.has(obs) || (n !== target && !o.subtree)) continue;
      const r = make(o, n);
      if (r) told.add(obs), obs.queue(r);
    }
}
function attributeRecord(el: MNode, name: string, old: string | null) {
  record(el, (o) =>
    o.attributes && (o.attributeFilter === undefined || o.attributeFilter.includes(name))
      ? { type: "attributes", target: el, attributeName: name, oldValue: o.attributeOldValue ? old : null, addedNodes: [], removedNodes: [], previousSibling: null, nextSibling: null }
      : null,
  );
}
function changed(parent: MNode, addedNodes: MNode[], removedNodes: MNode[]) {
  record(parent, (o) => (o.childList ? { type: "childList", target: parent, attributeName: null, oldValue: null, addedNodes, removedNodes, previousSibling: null, nextSibling: null } : null));
}
class MMutationObserver {
  private records: Record_[] = [];
  /** the nodes it watches, to stop watching them */
  private nodes = new Set<WeakRef<MNode>>();
  constructor(private cb: (records: Record_[], observer: MMutationObserver) => void) {}
  queue(r: Record_) {
    if (this.records.push(r) === 1)
      queueMicrotask(() => {
        const rs = this.takeRecords();
        if (rs.length) this.cb(rs, this);
      });
  }
  observe(node: MNode, options: Options) {
    const o = { ...options };
    if (o.attributeFilter !== undefined || o.attributeOldValue) o.attributes ??= true;
    if (!o.childList && !o.attributes && !o.characterData) throw new TypeError("observe(): childList, attributes or characterData must be true");
    const m = observing.get(node) ?? new Map();
    if (!m.has(this)) watching++, this.nodes.add(new WeakRef(node));
    m.set(this, o);
    observing.set(node, m);
  }
  disconnect() {
    for (const r of this.nodes) {
      const n = r.deref();
      if (n !== undefined && observing.get(n)?.delete(this)) watching--;
    }
    this.nodes.clear();
    this.records = [];
  }
  takeRecords() {
    const r = this.records;
    this.records = [];
    return r;
  }
}
(globalThis as any).MutationObserver = MMutationObserver;

/** Nothing has a size here: what is observed is told when a test says that it changed (see resized). */
const sized = new Map<unknown, () => void>();
(globalThis as any).ResizeObserver = class {
  constructor(private cb: () => void) {}
  observe(el: unknown) {
    sized.set(el, this.cb);
  }
  unobserve(el: unknown) {
    sized.delete(el);
  }
  disconnect() {
    for (const [el, cb] of sized) if (cb === this.cb) sized.delete(el);
  }
};
export const resized = (el: unknown) => sized.get(el)?.();

export const document = new MDocument();
(globalThis as any).document = document;

/**
 * A window with the History API, as the router uses it: `location` (path,
 * search, hash, origin), `history` (push, replace, back, forward: popstate
 * fires on back/forward), `scrollTo` (and `scrollY`), the Navigation API's
 * `navigation.currentEntry.key`, `null` at an entry of `lost` (as Firefox does at some), and its `navigate`
 * as an entry is left, by whatever leaves it (`location.hash = …` too, which the browser scrolls for).
 */
const ORIGIN = "http://localhost";
let keys = 0;
export const lost = new Set<string>();
const entries: { url: URL; state: unknown; key: string }[] = [{ url: new URL("/", ORIGIN), state: null, key: "0" }];
let at = 0;
export const window: any = {
  listeners: {} as Listeners,
  scrolledTo: null as unknown,
  addEventListener(type: string, fn: any, o?: ListenOptions) {
    listen(window.listeners, type, fn, o);
  },
  removeEventListener(type: string, fn: any, o?: ListenOptions) {
    unlisten(window.listeners, type, fn, o);
  },
  dispatchEvent(ev: Event) {
    return MNode.prototype.dispatchEvent.call(window, ev);
  },
  scrollBehavior: undefined as string | undefined,
  scrollTo(x: number | { top?: number; left?: number; behavior?: string }, y?: number) {
    window.scrolledTo = typeof x === "object" ? [x.left ?? 0, x.top ?? 0] : [x, y];
    (globalThis as any).scrollY = window.scrollY = window.scrolledTo[1];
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
    // (the one it is at again: its entry stays)
    set hash(h: string) {
      history[new URL(h, entries[at]!.url).href === entries[at]!.url.href ? "replaceState" : "pushState"](null, "", h);
      fire(window, "popstate", { bubbles: false, cancelable: false, state: null });
    },
    assign(href: string) {
      window.assigned = href;
    },
    reload() {
      window.reloaded = (window.reloaded ?? 0) + 1;
    },
  },
};
const navigates = new Set<(e: { navigationType: string }) => void>();
const leaves = (navigationType: string) => navigates.forEach((f) => f({ navigationType }));
const go = (d: number) => {
  leaves("traverse");
  at = Math.max(0, Math.min(entries.length - 1, at + d));
  fire(window, "popstate", { bubbles: false, cancelable: false, state: entries[at]!.state });
};
export const history: any = {
  get state() {
    return entries[at]!.state;
  },
  get length() {
    return entries.length;
  },
  pushState(state: unknown, _: string, url: string) {
    leaves("push");
    entries.length = at + 1;
    entries.push({ url: new URL(url, entries[at]!.url), state, key: String(++keys) });
    at++;
  },
  replaceState(state: unknown, _: string, url: string) {
    leaves("replace");
    entries[at] = { url: new URL(url, entries[at]!.url), state, key: entries[at]!.key };
  },
  back: () => go(-1),
  forward: () => go(1),
};
window.navigation = {
  get currentEntry() {
    return lost.has(entries[at]!.key) ? null : { key: entries[at]!.key };
  },
  addEventListener: (type: string, f: any) => void (type === "navigate" && navigates.add(f)),
};
(globalThis as any).window = window;
(globalThis as any).history = history;
(globalThis as any).scrollY = window.scrollY = 0;
// the viewport's size, a laptop's (a popup kept on the screen reads it), on the window and as globals
window.innerWidth = (globalThis as any).innerWidth = 1024;
window.innerHeight = (globalThis as any).innerHeight = 768;

/**
 * Dispatches an event at `target`, as the browser does: capture listeners from the window down, the
 * target's own, then up again while it bubbles (`bubbles: false` stops at the target). Past a shadow
 * root it goes on from its host (the target its listeners see) when composed, and stops there when
 * not. Cancelable unless said; a click then does what its element does (see activate()).
 */
export function fire(target: any, type: string, init: Record<string, any> = {}) {
  const rootOf = (n: any): any => (n === window ? n : n.getRootNode());
  /** whether `n` is in the tree of `root`, or in a shadow root in it */
  const within = (n: any, root: any): boolean => {
    for (let r = rootOf(n); ; r = rootOf(r.host)) if (r === root || r.host === undefined) return r === root;
  };
  /** the target, as `n` sees it: the host of a shadow root that `n` is not in */
  const seenBy = (n: any) => {
    let t = target;
    while (rootOf(t).host !== undefined && !within(n, rootOf(t))) t = rootOf(t).host;
    return t;
  };
  /** the slot that `n` shows in, its parent's shadow root having one for it */
  const slotOf = (n: any) => {
    if (n.nodeType !== 1 && n.nodeType !== 3) return null;
    const name = (n.nodeType === 1 && n.getAttribute("slot")) || "";
    return n.parentNode?.root?.querySelectorAll("slot").find((s: any) => (s.getAttribute("name") ?? "") === name) ?? null;
  };
  // each node on the way and the target it sees
  const path: [any, any][] = [];
  let stopped = false;
  const from = rootOf(target);
  for (let n = target; n; ) {
    path.push([n, seenBy(n)]);
    if (n.host !== undefined) {
      // not composed: it does not leave the shadow root it is sent in (one that it goes through by a slot, it does)
      if (!init.composed && n === from) {
        stopped = true;
        break;
      }
      n = n.host;
    } else n = slotOf(n) ?? n.parentNode;
  }
  const t = path.at(-1)![1];
  const top = path.at(-1)![0];
  // (another document, a popup window's: its events end there, in the browser at its own window)
  if (top.nodeType === 9 && top !== document) stopped = true;
  if (!stopped && top !== document && top !== window) path.push([document, t]);
  if (!stopped && top !== window) path.push([window, t]);
  let at = -1;
  let now = false;
  // accessors, as on the browser's events (fk redefines currentTarget on one it delegates)
  let seenTarget = target;
  let current: any = null;
  // (on its prototype, as Event's: an own currentTarget fk defines and deletes leaves this one)
  const accessors = {
    get target() {
      return seenTarget;
    },
    get currentTarget() {
      return current;
    },
  };
  const e: any = Object.assign(Object.create(accessors), {
    type,
    eventPhase: 0,
    bubbles: true,
    cancelable: true,
    composed: false,
    cancelBubble: false,
    defaultPrevented: false,
    isTrusted: false,
    timeStamp: performance.now(),
    stopPropagation() {
      this.cancelBubble = true;
    },
    stopImmediatePropagation() {
      this.cancelBubble = now = true;
    },
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    },
    // seen from outside a closed shadow root, its nodes are not in the path (as in the browser)
    composedPath() {
      if (at < 0) return [];
      const from = path[at]![0];
      return path.map(([n]) => n).filter((n) => {
        for (let r = rootOf(n); r.host !== undefined; r = rootOf(r.host)) if (r.mode === "closed" && !within(from, r)) return false;
        return true;
      });
    },
  });
  for (const k in init) if (k !== "original" && k !== "target" && k !== "later") e[k] = init[k];
  const run = (i: number, capture: boolean) => {
    const [n, seen] = path[i]!;
    const list: Listener[] | undefined = n.listeners?.[type];
    if (!list?.length) return;
    at = i;
    seenTarget = seen;
    current = n;
    e.eventPhase = n === seen ? 2 : capture ? 1 : 3;
    for (const l of [...list]) {
      if (l.removed || l.capture !== capture) continue;
      if (l.once) unlisten(n.listeners, type, l.fn, l.capture);
      typeof l.fn === "function" ? l.fn.call(n, e) : l.fn.handleEvent(e);
      if (now) break;
    }
  };
  const undo = type === "click" ? check(path.map(([n]) => n)) : null;
  for (let i = path.length - 1; i >= 0 && !e.cancelBubble; i--) run(i, true);
  for (let i = 0; i < path.length && !e.cancelBubble; i++) if (e.bubbles || path[i]![0] === path[i]![1]) run(i, false);
  at = -1;
  e.eventPhase = 0;
  current = null;
  if (undo && e.defaultPrevented) undo();
  else if (undo) fire(path[0]![0], "input", { cancelable: false, composed: true }), fire(path[0]![0], "change", { cancelable: false });
  // a user's click (tap, Enter, Space): its default once the microtasks its listeners queued have run (see user())
  if (type === "click" && init.later) e.activate = () => e.defaultPrevented || activate(path.map(([n]) => n));
  else if (type === "click" && !e.defaultPrevented) activate(path.map(([n]) => n));
  return e;
}

/**
 * The microtasks queued so far, and those they queue, run: a user's event runs them after each listener
 * (a script's dispatch does not, while it is on the stack), so they come before its default and the
 * next event (#121). The shim runs a dispatch's listeners back to back, then these.
 */
const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
/** an event of a user's (a tap's, a key's), then its microtasks */
async function user(target: any, type: string, init: Record<string, any>) {
  const e = fire(target, type, init);
  await settle();
  return e;
}
/** a click the user makes (a tap, Enter or Space on a button): its listeners, their microtasks, then its default */
async function userClick(el: any, init: Record<string, any>) {
  if (el instanceof MElement && disabledEl(el)) return;
  const e = await user(el, "click", { ...init, later: true });
  e.activate();
  await settle();
}

const checkable = (n: unknown): boolean => n instanceof MElement && n.localName === "input" && /^(checkbox|radio)$/.test(n.getAttribute("type") ?? "");
/**
 * A click on a checkbox or radio (the innermost element with a default): checked before the click's
 * listeners run, a radio's others of its name unchecked; what puts it back if one of them cancels the
 * click (then no input or change). Null: nothing changed (#112).
 */
function check(path: any[]): (() => void) | null {
  const n: MElement | undefined = path.find((x) => x instanceof MElement && (checkable(x) || /^(button|summary|a|label)$/.test(x.localName)));
  if (n === undefined || !checkable(n) || disabledEl(n)) return null;
  if (n.getAttribute("type") === "checkbox") {
    n.checked = !n.checked;
    return () => (n.checked = !n.checked);
  }
  if (n.checked) return null;
  const name = n.getAttribute("name");
  const group = name === null ? [] : (n.getRootNode() as MNode).querySelectorAll(`input[type=radio][name="${name}"]`).filter((r) => r.closest("form") === n.closest("form"));
  const was = group.find((r) => r.checked);
  for (const r of group) r.checked = false;
  n.checked = true;
  return () => ((n.checked = false), was && (was.checked = true));
}

/** A click's default, on the innermost element that has one: a popover's button shows or hides it, a <summary> opens its <details>. */
function activate(path: any[]) {
  for (const n of path) {
    if (!(n instanceof MElement)) continue;
    if (n.localName === "button" || (n.localName === "input" && /^(button|submit|reset|image)$/.test(n.getAttribute("type") ?? ""))) {
      const p = n.popoverTargetElement;
      if (disabledEl(n) || p === null) return;
      const a = n.popoverTargetAction;
      if (p.popoverShowing && a !== "show") p.hide(true, true);
      else if (!p.popoverShowing && a !== "hide" && p.isConnected) p.showPopover({ source: n });
      return;
    }
    if (n.localName === "summary" && natively(n)) {
      const d = n.parentNode as MElement;
      d.open = !d.open;
      return;
    }
    if (n.localName === "a" && n.hasAttribute("href")) return;
    if (checkable(n)) return;
    // a label: its control focused and clicked, unless the click was on it (#113)
    if (n.localName === "label") {
      const f = n.getAttribute("for");
      const c = f !== null ? (n.getRootNode() as MNode).querySelector(`[id="${f}"]`) : n.querySelector("button,input:not([type=hidden]),select,textarea,meter,output,progress");
      if (c && !path.includes(c)) c.focus(), c.click();
      return;
    }
  }
}

/**
 * A key pressed on the element focused (or `on`), as the keyboard does: keydown, then what the key
 * does unless it was cancelled: Tab (Shift+Tab) moves the focus, Esc closes the dialog or popover on
 * top, Enter clicks a button or a link and Space a button (on keyup); then keyup. Returns the keydown.
 */
export async function key(k: string, init: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}, on?: any) {
  keyboard = true;
  const t = () => on ?? (focused?.isConnected ? focused : document.body);
  const target = t();
  const ev = { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, composed: true, repeat: false, isComposing: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...init };
  const clicks = (el: unknown) => el instanceof MElement && (el.localName === "button" || (k === "Enter" && el.localName === "a" && el.hasAttribute("href")));
  const down = await user(target, "keydown", ev);
  if (!down.defaultPrevented) {
    if (k === "Tab") move(!!init.shiftKey);
    else if (k === "Escape") closeRequest();
    else if (k === "Enter" && clicks(target)) await userClick(target, { composed: true, button: 0, detail: 0 });
    await settle();
  }
  const up = await user(on ?? t(), "keyup", ev);
  if (k === " " && !down.defaultPrevented && !up.defaultPrevented && clicks(target)) await userClick(target, { composed: true, button: 0, detail: 0 });
  return down;
}
/** Tab (Shift+Tab): the element focused next */
export const tab = async (shift = false) => (await key("Tab", { shiftKey: shift }), document.activeElement === document.body ? null : focused);

/** The elements in the order Tab goes: a tabindex above 0 first (by it), then in document order; a shadow root's in its host's place, a <slot>'s light children in its */
export function tabOrder(): MElement[] {
  const all: MElement[] = [];
  const walk = (n: MNode, host: MElement | null) => {
    for (const c of n.childNodes) {
      if (!(c instanceof MElement)) continue;
      if (c.localName === "slot" && host) walk(host, null);
      else {
        all.push(c);
        c.root ? walk(c.root, c) : walk(c, host);
      }
    }
  };
  walk(document.body, null);
  const order = all.filter((e) => e.tabIndex >= 0 && focusable(e));
  return [...order.filter((e) => e.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex), ...order.filter((e) => e.tabIndex === 0)];
}
function move(back: boolean) {
  const order = tabOrder();
  const from = focused?.isConnected ? focused : start?.isConnected ? start : null;
  let i = from ? order.indexOf(from) : -1;
  let next: MElement | undefined;
  if (i >= 0) next = order[back ? i - 1 : i + 1];
  else if (from === null) next = back ? order.at(-1) : order[0];
  else {
    // from an element out of the order (tabindex="-1", a click on text): the next one after it in the
    // page, of those without a tabindex above 0 (those come before all the others)
    const doc = [...document.body.querySelectorAll("*")];
    const p = doc.indexOf(from);
    const zero = order.filter((e) => e.tabIndex === 0);
    next = back ? zero.findLast((e) => doc.indexOf(e) < p) : zero.find((e) => doc.indexOf(e) > p);
  }
  start = null;
  // past the last: out of the page (the browser's own controls)
  setFocus(next ?? null);
}

/**
 * A tap (a mouse's click) on `el`, as a user's: pointerdown and mousedown (the element tapped, or the
 * nearest one that can be, focused; none: the focus leaves), pointerup and mouseup (the auto popovers
 * not its own closed: light dismiss; behind a modal dialog, the tap is on its backdrop: one with
 * closedby="any" asked to close), then the click.
 */
export async function tap(el: any) {
  keyboard = false;
  const m = topLayer.findLast((t) => t.modal);
  if (m && el instanceof MElement && inert(el)) el = m;
  const init = { composed: true, button: 0, pointerType: "mouse", detail: 1 };
  const down = await user(el, "pointerdown", init);
  const mouse = await user(el, "mousedown", init);
  if (!down.defaultPrevented && !mouse.defaultPrevented) await pressed(el);
  await user(el, "pointerup", init);
  await user(el, "mouseup", init);
  hideAbove(keptBy(el), false);
  await settle();
  if (m && el === m && m.closedBy === "any") m.requestClose(), await settle();
  else await userClick(el, init);
}

/** A button of the mouse pressed on `el`: the focus on it, or on what it is in that takes it, else on nothing. */
async function pressed(el: any) {
  let f: any = el;
  while (f && !(f instanceof MElement && focusable(f))) f = f.parentNode ?? f.host;
  if (f) setFocus(f);
  else (setFocus(null), (start = el instanceof MElement ? el : null));
  await settle();
}

/**
 * A right click on `el` at `at` (clientX, clientY), as a user's: its `contextmenu` fired as the button is
 * pressed (`"down"`: Firefox, and every browser on macOS and Linux; a long press) or once it is released
 * (`"up"`: Chrome and Edge on Windows), the pointerup's light dismiss as `tap`'s. Returns the contextmenu.
 */
export async function rightClick(el: any, at: { clientX: number; clientY: number }, fires: "down" | "up") {
  keyboard = false;
  const init = { composed: true, button: 2, buttons: 2, pointerType: "mouse", detail: 1, cancelable: true, ...at };
  let menu: any;
  const open = async () => ((menu = await user(el, "contextmenu", init)), await settle());
  await user(el, "pointerdown", init);
  if (!(await user(el, "mousedown", init)).defaultPrevented) await pressed(el);
  if (fires === "down") await open();
  await user(el, "pointerup", { ...init, buttons: 0 });
  await user(el, "mouseup", { ...init, buttons: 0 });
  hideAbove(keptBy(el), false);
  await settle();
  if (fires === "up") await open();
  return menu;
}

/**
 * Selectors, as `querySelector`, `matches` and `closest` take them: tags, #id, .class, [attr] with
 * = ~= ^= $= *= |= (and i), descendant, >, + and ~, lists, :not() :is() :where(), and :popover-open,
 * :modal, :open, :disabled, :enabled, :checked, :focus, :focus-visible, :focus-within, :first-child,
 * :last-child, :empty. Anything else throws, naming it.
 */
type Test = (el: MElement) => boolean;
const compiled = new Map<string, Test>();
function compile(sel: string): Test {
  let t = compiled.get(sel);
  if (t === undefined) compiled.set(sel, (t = parseSelector(sel)));
  return t;
}
function parseSelector(sel: string): Test {
  let i = 0;
  const fail = (what: string): never => {
    throw new Error(`dom-shim: selector ${JSON.stringify(sel)}: ${what} is not supported (at ${i})`);
  };
  const ws = () => {
    const s = i;
    while (/\s/.test(sel[i] ?? "")) i++;
    return i > s;
  };
  const ident = () => {
    const m = /^(?:\\.|[\w-])+/.exec(sel.slice(i));
    if (!m) fail(`${JSON.stringify(sel[i] ?? "the end")} here`);
    i += m![0].length;
    return m![0].replace(/\\(.)/g, "$1");
  };
  const list = (): Test => {
    const all = [complex()];
    while (ws(), sel[i] === ",") i++, ws(), all.push(complex());
    return all.length === 1 ? all[0]! : (el) => all.some((t) => t(el));
  };
  const complex = (): Test => {
    const parts: { test: Test; comb: string }[] = [{ test: compound(), comb: "" }];
    for (;;) {
      const spaced = ws();
      const c = sel[i];
      if (c === ">" || c === "+" || c === "~") i++, ws(), parts.push({ test: compound(), comb: c });
      else if (spaced && c !== undefined && c !== "," && c !== ")") parts.push({ test: compound(), comb: " " });
      else break;
    }
    const from = (k: number, el: MElement): boolean => {
      if (!parts[k]!.test(el)) return false;
      if (k === 0) return true;
      const comb = parts[k]!.comb;
      const up = (e: MNode) => (e.parentNode instanceof MElement ? e.parentNode : null);
      if (comb === ">") {
        const p = up(el);
        return p !== null && from(k - 1, p);
      }
      if (comb === " ") {
        for (let p = up(el); p; p = up(p)) if (from(k - 1, p)) return true;
        return false;
      }
      const before = el.parentNode ? el.parentNode.children.slice(0, el.parentNode.children.indexOf(el)) : [];
      return comb === "+" ? before.length > 0 && from(k - 1, before.at(-1)!) : before.some((p) => from(k - 1, p));
    };
    return (el) => from(parts.length - 1, el);
  };
  const compound = (): Test => {
    const tests: Test[] = [];
    if (sel[i] === "*") i++;
    else if (/[\w-]/.test(sel[i] ?? "")) {
      const tag = ident().toLowerCase();
      tests.push((el) => el.localName.toLowerCase() === tag);
    }
    for (;;) {
      const c = sel[i];
      if (c === "#") {
        i++;
        const id = ident();
        tests.push((el) => el.getAttribute("id") === id);
      } else if (c === ".") {
        i++;
        const cls = ident();
        tests.push((el) => el.classList.contains(cls));
      } else if (c === "[") tests.push(attribute());
      else if (c === ":") tests.push(pseudo());
      else break;
    }
    if (tests.length === 0 && sel[i - 1] !== "*") fail(`${JSON.stringify(sel[i] ?? "the end")} here`);
    return (el) => tests.every((t) => t(el));
  };
  const attribute = (): Test => {
    i++, ws();
    const name = ident().toLowerCase();
    ws();
    const op = /^[~^$*|]?=/.exec(sel.slice(i))?.[0];
    if (op === undefined) {
      if (sel[i++] !== "]") fail("this attribute selector");
      return (el) => el.hasAttribute(name);
    }
    i += op.length;
    ws();
    let v: string;
    const q = sel[i];
    if (q === '"' || q === "'") {
      const end = sel.indexOf(q, i + 1);
      v = sel.slice(i + 1, end);
      i = end + 1;
    } else v = ident();
    ws();
    const fold = /^i\b/i.test(sel.slice(i)) ? (i++, ws(), true) : false;
    if (sel[i++] !== "]") fail("this attribute selector");
    const want = fold ? v.toLowerCase() : v;
    const ok: (a: string) => boolean =
      op === "="
        ? (a) => a === want
        : op === "~="
          ? (a) => a.split(/\s+/).includes(want)
          : op === "^="
            ? (a) => want !== "" && a.startsWith(want)
            : op === "$="
              ? (a) => want !== "" && a.endsWith(want)
              : op === "*="
                ? (a) => want !== "" && a.includes(want)
                : (a) => a === want || a.startsWith(want + "-");
    return (el) => {
      const a = el.getAttribute(name);
      return a !== null && ok(fold ? a.toLowerCase() : a);
    };
  };
  const pseudo = (): Test => {
    i++;
    if (sel[i] === ":") fail("a pseudo-element");
    const name = ident().toLowerCase();
    if (name === "not" || name === "is" || name === "where") {
      if (sel[i++] !== "(") fail(`:${name} without (`);
      ws();
      const inner = list();
      ws();
      if (sel[i++] !== ")") fail(`:${name}( not closed`);
      return name === "not" ? (el) => !inner(el) : inner;
    }
    const field = (el: MElement) => FORM.has(el.localName) && el.localName !== "fieldset";
    const simple: Record<string, Test> = {
      "popover-open": (el) => el.popoverShowing,
      modal: (el) => el.modal,
      open: (el) => (el.localName === "details" || el.localName === "dialog") && el.hasAttribute("open"),
      disabled: (el) => disabledEl(el),
      enabled: (el) => field(el) && !disabledEl(el),
      checked: (el) => (el.localName === "input" && el.checked) || (el.localName === "option" && (el.parentNode as any)?.value === (el as any).value),
      focus: (el) => focused === el,
      "focus-visible": (el) => focused === el && visible,
      "focus-within": (el) => focused !== null && deepContains(el, focused),
      "first-child": (el) => el.parentNode?.children[0] === el,
      "last-child": (el) => el.parentNode?.children.at(-1) === el,
      empty: (el) => el.childNodes.every((c) => c.nodeType === 8),
    };
    return simple[name] ?? fail(`:${name}`);
  };
  ws();
  const test = list();
  ws();
  if (i < sel.length) fail(`${JSON.stringify(sel[i])} here`);
  return test;
}

export const container = () => document.createElement("div") as unknown as HTMLElement;

/** A `contextmenu` made by code, with its place (Bun has no such class). */
(globalThis as any).MouseEvent ??= class extends Event {
  constructor(type: string, init: Record<string, any> = {}) {
    super(type, init);
    for (const k of ["clientX", "clientY", "button"]) (this as any)[k] = init[k] ?? 0;
  }
};

/** A <details>'s or a popover's `toggle`, made by code (Bun has no such class). */
(globalThis as any).ToggleEvent ??= class extends Event {
  oldState: string;
  newState: string;
  constructor(type: string, init: EventInit & { oldState?: string; newState?: string } = {}) {
    super(type, init);
    this.oldState = init.oldState ?? "";
    this.newState = init.newState ?? "";
  }
};

/** What a form's reset gives back: a field's attribute (`value`, `checked`, `selected`), a <textarea>'s text. */
function formDefault(el: MElement) {
  const flag = (name: string, attr: string) =>
    Object.defineProperty(el, name, { get: () => el.hasAttribute(attr), set: (v: unknown) => void (v ? el.setAttribute(attr, "") : el.removeAttribute(attr)) });
  if (el.nodeName === "INPUT") {
    Object.defineProperty(el, "defaultValue", { get: () => el.getAttribute("value") ?? "", set: (v: unknown) => el.setAttribute("value", String(v)) });
    flag("defaultChecked", "checked");
    let checked: boolean | undefined;
    Object.defineProperty(el, "checked", { get: () => checked ?? el.hasAttribute("checked"), set: (v: unknown) => (checked = !!v) });
  } else if (el.nodeName === "TEXTAREA") {
    Object.defineProperty(el, "defaultValue", { get: () => el.textContent, set: (v: string) => (el.textContent = String(v)) });
    let value: string | undefined;
    Object.defineProperty(el, "value", { get: () => value ?? el.textContent, set: (v: unknown) => (value = String(v)) });
    (el as any).type = "textarea";
  }
  else if (el.nodeName === "OPTION") flag("defaultSelected", "selected");
  else if (el.nodeName === "FORM")
    (el as any).reset = () => {
      const walk = (n: MNode) => {
        for (const c of n.childNodes as any[]) {
          if (c.nodeName === "INPUT") (c.value = c.defaultValue), (c.checked = c.defaultChecked);
          else if (c.nodeName === "TEXTAREA") c.value = c.defaultValue;
          else if (c.nodeName === "SELECT") c.selectedIndex = Math.max(0, c.options.findLastIndex((o: any) => o.defaultSelected));
          else walk(c);
        }
      };
      walk(el);
    };
}

/**
 * `value` of an <input type="range">, as browsers behave (measured in Chrome and Firefox): held to the min, max and
 * step it has as it is set, and again when one of them changes; what it was before is not kept. Of a number: "" while
 * what is typed (`shown`) is none yet, and any write replaces what is shown. A checkbox's, a radio's and a button's is
 * their attribute.
 */
function rangeValue(el: MElement) {
  // (undefined: none given yet, the attribute's shows)
  let value: string | undefined;
  const hold = (v: string) => {
    if (el.getAttribute("type") !== "range") return v;
    const of = (k: string, none: number) => (el.getAttribute(k) === null ? none : Number(el.getAttribute(k)));
    const min = of("min", 0), max = of("max", 100), step = of("step", 1);
    const n = v === "" ? (min + max) / 2 : Number(v);
    return String(Math.min(max, Math.max(min, min + Math.round((n - min) / step) * step)));
  };
  let shown: string | undefined;
  const attribute = () => /^(checkbox|radio|submit|reset|button|hidden)$/.test(el.getAttribute("type") ?? "");
  const number = (v: string) => (el.getAttribute("type") === "number" && !/^-?\d*\.?\d+(e-?\d+)?$/.test(v) ? "" : v);
  Object.defineProperty(el, "value", {
    get: () => (attribute() ? el.getAttribute("value") ?? (/^(checkbox|radio)$/.test(el.getAttribute("type")!) ? "on" : "") : value ?? hold(el.getAttribute("value") ?? "")),
    set: (v: unknown) => (attribute() ? el.setAttribute("value", String(v)) : (value = shown = number(hold(String(v))))),
  });
  // what the reader sees; set: typed
  Object.defineProperty(el, "shown", { get: () => shown ?? (el as any).value, set: (v: string) => ((shown = v), (value = number(v))) });
  Object.defineProperty(el, "type", { get: () => el.getAttribute("type") ?? "text", set: (v: unknown) => el.setAttribute("type", String(v)) });
  const changed = (el as any).attributeChanged;
  (el as any).attributeChanged = (k: string, old: string | null) => {
    changed.call(el, k, old);
    if (/^(type|min|max|step)$/.test(k) && value !== undefined) value = hold(value);
  };
}

/**
 * `value` of <select> and <option>, as browsers behave (measured in Edge): an
 * option's value is its value attribute, else its text; a select shows its
 * chosen option, or its first one while none was chosen; setting a value no
 * option has leaves it with none (""), until options are added to it.
 */
function formValue(el: MElement) {
  // (a <button>'s is its attribute, an <li>'s too, a whole number)
  if (el.nodeName === "BUTTON" || el.nodeName === "LI") {
    const n = (v: unknown) => (el.nodeName === "LI" ? Math.trunc(Number(v)) || 0 : String(v ?? ""));
    Object.defineProperty(el, "value", { configurable: true, get: () => n(el.getAttribute("value")), set: (v: unknown) => el.setAttribute("value", String(n(v))) });
    return;
  }
  if (el.nodeName === "OPTION") {
    Object.defineProperty(el, "value", {
      get: () => el.getAttribute("value") ?? el.textContent,
      set: (v: string) => el.setAttribute("value", String(v)),
    });
    // (`picked`: chosen before it is in its <select>, which takes it as it goes in)
    const select = () => {
      let p = el.parentNode as any;
      while (p !== null && p.nodeName !== "SELECT") p = p.parentNode;
      return p;
    };
    Object.defineProperty(el, "selected", {
      get: () => select()?.selectedOptions.includes(el) ?? (el as any).picked === true,
      set: (v: unknown) => {
        const s = select();
        if (s === null) (el as any).picked = v === true;
        else s.pick(el, v === true);
      },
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
  // (none chosen: the one written `selected`, or the first, of a list none)
  const list = () => el.hasAttribute("multiple") || Number(el.getAttribute("size")) > 1;
  const shown = () => {
    const all = options();
    if (chosen && !all.includes(chosen)) chosen = undefined;
    return chosen === undefined ? all.findLast((o) => o.hasAttribute("selected")) ?? (list() ? undefined : all.find((o) => !o.hasAttribute("disabled"))) : chosen ?? undefined;
  };
  Object.defineProperty(el, "multiple", { get: () => el.hasAttribute("multiple") });
  Object.defineProperty(el, "size", { get: () => Number(el.getAttribute("size") ?? 0) });
  // a list by a `multiple` or `size` that comes after its options: the first one, shown by then, stays chosen
  const set = el.setAttribute;
  el.setAttribute = function (k: string, v: string) {
    if (/^(multiple|size)$/.test(k) && !list() && !el.isConnected) chosen ??= shown() ?? undefined;
    return set.call(el, k, v);
  };
  Object.defineProperty(el, "value", {
    get: () => ((several() ? all()[0] : shown()) as any)?.value ?? "",
    set: (v: unknown) => {
      chosen = options().find((o) => (o as any).value === String(v)) ?? null;
    },
  });
  Object.defineProperty(el, "options", { get: options });
  // (with `multiple`: each one chosen; until one is, those written `selected`)
  let many: Set<MElement> | undefined;
  const all = () => (many === undefined ? options().filter((o) => (chosen === undefined ? o.hasAttribute("selected") : o === chosen)) : options().filter((o) => many!.has(o)));
  const several = () => el.hasAttribute("multiple");
  Object.defineProperty(el, "selectedIndex", { get: () => options().indexOf(several() ? all()[0]! : shown()!), set: (i: number) => ((chosen = options()[i] ?? null), (many = undefined)) });
  Object.defineProperty(el, "selectedOptions", { get: () => (several() ? all() : options().filter((o) => o === shown())) });
  (el as any).pick = (o: MElement, on: boolean) => {
    if (several()) (many = new Set(all())), many[on ? "add" : "delete"](o);
    else if (on) chosen = o;
    // (none chosen: one that is no list shows its first again)
    else if (shown() === o) chosen = list() ? null : undefined;
  };
  (el as any).settle = () => (chosen ??= list() ? undefined : shown());
  const insert = MNode.prototype.insertBefore;
  el.insertBefore = function (n: MNode, ref: MNode | null) {
    const before = options();
    const r = insert.call(el, n, ref);
    // one that comes in written `selected` is the one chosen
    if (chosen) for (const o of options()) if (!before.includes(o) && o.hasAttribute("selected")) (el as any).pick(o, true);
    if (chosen === null && n instanceof MElement) chosen = undefined; // options added: the first shows
    for (const o of options() as any[]) if (o.picked) (el as any).pick(o, true), (o.picked = false);
    (el as any).settle();
    return r;
  };
}

