// test/dom-shim.ts itself: what it does where a test can see it is what the browser does (Edge).
import { document, fire, key, tab, tabOrder, tap } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";

const tick = () => new Promise((r) => setTimeout(r));
let host: any;
const page = (html: string) => {
  host = document.body.appendChild(document.createElement("div") as any);
  host.innerHTML = html;
  return host;
};
const $ = (id: string): any => document.getElementById(id);
afterEach(() => {
  (document.activeElement as any).blur();
  for (const p of host?.querySelectorAll("[popover]") ?? []) p.hidePopover();
  for (const d of host?.querySelectorAll("dialog[open]") ?? []) d.close();
  host?.remove();
});

describe("dom-shim", () => {
  test("selectors: tags, ids, classes, attributes, combinators, lists, :not and the states", async () => {
    page(`<ul id="l" class="a b"><li id="x" role="option" data-v="one two">X</li><li id="y" role="menuitemcheckbox" lang="en-US"><button id="z" disabled>Z</button></li></ul><input id="t" type="text">`);
    const ids = (sel: string) => host.querySelectorAll(sel).map((e: any) => e.id);
    expect(ids("li")).toEqual(["x", "y"]);
    expect(ids("ul.a.b > li[role=option]")).toEqual(["x"]);
    expect(ids("[role^=menuitem], #t")).toEqual(["y", "t"]);
    expect(ids('[data-v~="two"], [lang|=en]')).toEqual(["x", "y"]);
    expect(ids("ul button")).toEqual(["z"]);
    expect(ids("li + li")).toEqual(["y"]);
    expect(ids("li:not([role=option]), input:not([type=button],[type=checkbox])")).toEqual(["y", "t"]);
    expect(ids(":disabled")).toEqual(["z"]);
    expect(ids("li:first-child")).toEqual(["x"]);
    expect($("z").closest("[role=toolbar],ul")).toBe($("l"));
    expect($("z").matches(":enabled")).toBe(false);
    expect(document.querySelector("#y > button")).toBe($("z"));
    expect(() => host.querySelector("li::before")).toThrow(/pseudo-element is not supported/);
    expect(() => host.querySelector("li:hover")).toThrow(/:hover is not supported/);
  });

  test("events: capture from the window down, the target, then up while it bubbles; once, stopImmediatePropagation", async () => {
    page(`<div id="out"><button id="in">B</button></div>`);
    const seen: string[] = [];
    const log = (name: string) => (e: any) => seen.push(`${name}:${e.eventPhase}`);
    document.addEventListener("x", log("doc-capture"), true);
    $("out").addEventListener("x", log("out-capture"), { capture: true });
    $("out").addEventListener("x", log("out"));
    $("in").addEventListener("x", log("in"), { once: true });
    $("in").addEventListener("x", log("in-capture"), true);
    document.addEventListener("x", log("doc"));
    fire($("in"), "x");
    expect(seen).toEqual(["doc-capture:1", "out-capture:1", "in-capture:2", "in:2", "out:3", "doc:3"]);
    seen.length = 0;
    fire($("in"), "x", { bubbles: false });
    expect(seen).toEqual(["doc-capture:1", "out-capture:1", "in-capture:2"]);
    seen.length = 0;
    $("out").addEventListener("y", (e: any) => (seen.push("first"), e.stopImmediatePropagation()));
    $("out").addEventListener("y", () => seen.push("second"));
    fire($("in"), "y");
    expect(seen).toEqual(["first"]);
  });

  test("focus: what can be focused, focus/blur and focusin/focusout in order, the active element", async () => {
    page(`<button id="a">A</button><div id="d">text</div><span id="s" tabindex="-1">s</span><button id="off" disabled>Off</button><p hidden><button id="h">H</button></p>`);
    const seen: string[] = [];
    for (const t of ["focus", "blur", "focusin", "focusout"]) host.addEventListener(t, (e: any) => seen.push(`${t}:${e.target.id}`), true);
    $("a").focus();
    $("s").focus();
    expect(seen).toEqual(["focus:a", "focusin:a", "blur:a", "focusout:a", "focus:s", "focusin:s"]);
    for (const id of ["d", "off", "h"]) $(id).focus();
    expect(document.activeElement).toBe($("s"));
    expect([$("a").tabIndex, $("d").tabIndex, $("s").tabIndex]).toEqual([0, -1, -1]);
    $("s").remove();
    expect(document.activeElement).toBe(document.body);
  });

  test("Tab: a tabindex above 0 first, then the page's order; from an element out of it, the next one after it", async () => {
    page(`<button id="a">A</button><span id="s" tabindex="-1">s</span><a id="l" href="/x">L</a><a>no href</a><input id="i" tabindex="2"><input type="hidden"><textarea id="t"></textarea>`);
    expect(tabOrder().map((e) => e.id)).toEqual(["i", "a", "l", "t"]);
    expect((await tab())?.id).toBe("i");
    expect((await tab())?.id).toBe("a");
    expect((await tab(true))?.id).toBe("i");
    $("s").focus();
    expect((await tab())?.id).toBe("l");
    $("t").focus();
    expect(await tab()).toBe(null);
    expect(document.activeElement).toBe(document.body);
  });

  test("keys: keydown then keyup on the element focused; Enter and Space click a button, unless cancelled", async () => {
    page(`<button id="b">B</button>`);
    const seen: string[] = [];
    for (const t of ["keydown", "keyup", "click"]) $("b").addEventListener(t, (e: any) => seen.push(`${t}:${e.key ?? ""}`));
    $("b").focus();
    await key("Enter");
    await key(" ");
    expect(seen).toEqual(["keydown:Enter", "click:", "keyup:Enter", "keydown: ", "keyup: ", "click:"]);
    seen.length = 0;
    $("b").addEventListener("keydown", (e: any) => e.preventDefault());
    await key("Enter");
    expect(seen).toEqual(["keydown:Enter", "keyup:Enter"]);
  });

  test("popover: its button shows and hides it; beforetoggle can keep it closed; toggle later, once", async () => {
    page(`<button id="b">B</button><div id="p" popover><button id="in">in</button></div>`);
    const p = $("p");
    $("b").popoverTargetElement = p;
    const seen: string[] = [];
    p.addEventListener("beforetoggle", (e: any) => seen.push(`before:${e.newState}`));
    p.addEventListener("toggle", (e: any) => seen.push(`toggle:${e.oldState}>${e.newState}`));
    expect(p.matches(":popover-open")).toBe(false);
    $("in").focus();
    expect(document.activeElement).toBe(document.body);
    $("b").click();
    expect(p.matches(":popover-open")).toBe(true);
    await tick();
    $("b").click();
    $("b").click();
    await tick();
    expect(seen).toEqual(["before:open", "toggle:closed>open", "before:closed", "before:open", "toggle:open>open"]);
    const keep = (e: any) => e.preventDefault();
    p.hidePopover();
    p.addEventListener("beforetoggle", keep);
    p.showPopover();
    expect(p.matches(":popover-open")).toBe(false);
  });

  test("popover: light dismiss on a tap outside, not in it nor on its button; Esc; another auto popover not in it closes it", async () => {
    page(`<button id="b">B</button><div id="p" popover><button id="b2">B2</button><div id="p2" popover>p2</div></div><div id="q" popover>q</div><p id="out">out</p>`);
    $("b").popoverTargetElement = $("p");
    $("b2").popoverTargetElement = $("p2");
    const open = () => ["p", "p2", "q"].filter((id) => $(id).matches(":popover-open"));
    await tap($("b"));
    await tap($("b2"));
    expect(open()).toEqual(["p", "p2"]);
    await tap($("p"));
    expect(open()).toEqual(["p"]);
    await tap($("b2"));
    await key("Escape");
    expect(open()).toEqual(["p"]);
    $("q").showPopover();
    expect(open()).toEqual(["q"]);
    await tap($("b"));
    await tap($("out"));
    expect(open()).toEqual([]);
  });

  test("popover: hidden, the focus goes back where it was if it is in it; taken out of the page, hidden", async () => {
    page(`<button id="b">B</button><div id="p" popover><button id="in">in</button></div>`);
    $("b").popoverTargetElement = $("p");
    await tap($("b"));
    $("in").focus();
    await key("Escape");
    expect(document.activeElement).toBe($("b"));
    $("p").showPopover();
    $("p").remove();
    expect($("p")).toBe(null);
  });

  test("popover: one opened while another auto popover is open (a submenu) gives no focus back: it is lost, on <body>, as in Edge (#124)", async () => {
    page(`<button id="m">m</button><div id="menu" popover><button id="share">share</button><div id="sub" popover><button id="email">email</button></div></div>`);
    $("m").popoverTargetElement = $("menu");
    $("share").popoverTargetElement = $("sub");
    await tap($("m"));
    await tap($("share"));
    $("email").focus();
    await key("Escape");
    expect([$("menu").matches(":popover-open"), $("sub").matches(":popover-open"), document.activeElement]).toEqual([true, false, document.body]);
    // the top-level one still gives it back
    $("share").focus();
    await key("Escape");
    expect(document.activeElement).toBe($("m"));
  });

  test("dialog: modal, the focus in it and the page behind inert; Esc sends cancel; closed, the focus back, close later", async () => {
    page(`<button id="o">Open</button><dialog id="d"><p>text</p><button id="x">X</button></dialog>`);
    const d = $("d");
    const seen: string[] = [];
    d.addEventListener("cancel", () => seen.push("cancel"));
    d.addEventListener("close", () => seen.push("close"));
    $("o").focus();
    d.showModal();
    expect([d.open, d.matches(":modal"), document.activeElement]).toEqual([true, true, $("x")]);
    $("o").focus();
    expect(document.activeElement).toBe($("x"));
    expect(tabOrder()).toEqual([$("x")]);
    await key("Escape");
    expect([d.open, document.activeElement, seen]).toEqual([false, $("o"), ["cancel"]]);
    await tick();
    expect(seen).toEqual(["cancel", "close"]);
    expect(() => document.createElement("dialog").showModal()).toThrow(/not in the page/);
  });

  test("MutationObserver: children and attributes, under the node with subtree, its filter and old value", async () => {
    page(`<div id="r"><p id="c"></p></div>`);
    const seen: string[] = [];
    const o = new MutationObserver((rs: any[]) => rs.forEach((r) => seen.push(`${r.type}:${r.target.id}:${r.attributeName ?? r.addedNodes.length + "/" + r.removedNodes.length}:${r.oldValue}`)));
    o.observe($("r"), { childList: true, subtree: true, attributeFilter: ["disabled"], attributeOldValue: true });
    $("c").appendChild(document.createElement("b"));
    $("c").setAttribute("disabled", "");
    $("c").setAttribute("title", "t");
    $("c").removeAttribute("disabled");
    $("c").remove();
    expect(seen).toEqual([]);
    await Promise.resolve();
    expect(seen).toEqual(["childList:c:1/0:null", "attributes:c:disabled:null", "attributes:c:disabled:", "childList:r:0/1:null"]);
    o.disconnect();
  });

  test("a hint popover shown leaves the auto popover open, closing only another hint; a tap outside closes both (#106)", async () => {
    page(`<div id="menu" popover>menu</div><span id="t1" popover="hint">1</span><span id="t2" popover="hint">2</span><p id="out">out</p>`);
    const open = () => ["menu", "t1", "t2"].filter((id) => $(id).matches(":popover-open"));
    $("menu").showPopover();
    $("t1").showPopover();
    expect(open()).toEqual(["menu", "t1"]);
    $("t2").showPopover();
    expect(open()).toEqual(["menu", "t2"]);
    await tap($("out"));
    expect(open()).toEqual([]);
  });

  test("className and classList change the class attribute: a MutationObserver records each (#107)", async () => {
    page(`<p id="p"></p>`);
    const seen: string[] = [];
    new MutationObserver((rs: any[]) => rs.forEach((r) => seen.push(`${r.attributeName}:${r.oldValue}`))).observe($("p"), { attributeFilter: ["class"], attributeOldValue: true });
    $("p").className = "a";
    $("p").classList.add("b");
    $("p").classList.toggle("a");
    await Promise.resolve();
    expect(seen).toEqual(["class:null", "class:a", "class:a b"]);
    expect($("p").className).toBe("b");
  });

  test("a shadow root's innerHTML, read and written (#108)", async () => {
    const root = page(`<div id="h"></div>`) && $("h").attachShadow({ mode: "open" });
    root.innerHTML = `<button id="in">In</button><!--x-->`;
    expect([root.childNodes.length, root.firstChild.localName, root.innerHTML]).toEqual([2, "button", `<button id="in">In</button><!--x-->`]);
    root.innerHTML = "";
    expect(root.childNodes.length).toBe(0);
  });

  test("Tab goes through a shadow root's controls in its host's place, a closed one's too (#109)", async () => {
    page(`<button id="a">A</button><div id="o"></div><div id="c"></div><button id="z">Z</button>`);
    $("o").attachShadow({ mode: "open" }).innerHTML = `<button id="in-open">o</button>`;
    const closed = $("c").attachShadow({ mode: "closed" });
    closed.innerHTML = `<button>c</button>`;
    expect(tabOrder().map((e) => e.id || e.textContent)).toEqual(["a", "in-open", "c", "z"]);
    expect($("c").shadowRoot).toBe(null);
  });

  test("getRootNode(): the shadow root a node is in; composed, the document past its hosts (#111)", async () => {
    page(`<div id="h"></div>`);
    const root = $("h").attachShadow({ mode: "closed" });
    root.innerHTML = `<p><b>x</b></p>`;
    const b = root.firstChild.firstChild;
    expect(b.getRootNode()).toBe(root);
    expect(b.getRootNode({ composed: true })).toBe($("h").getRootNode());
  });

  test("append, prepend, before, after and replaceChildren: nodes or strings (#118)", async () => {
    page(`<ul id="u"><li id="m">m</li></ul>`);
    const li = (t: string) => Object.assign(document.createElement("li") as any, { textContent: t });
    $("u").append(li("z"), "!");
    $("u").prepend(li("a"));
    $("m").before(li("l"));
    $("m").after("n");
    expect($("u").textContent).toBe("almnz!");
    $("u").replaceChildren(li("only"));
    expect($("u").innerHTML).toBe("<li>only</li>");
    document.body.append(li("in body"));
    expect(document.body.lastChild!.textContent).toBe("in body");
    document.body.lastChild!.remove();
  });

  test("the document holds <html>, which holds <head> and <body>; document.contains() an element in the page (#110, #116)", async () => {
    page(`<p id="p"><b>x</b></p>`);
    expect([document.childNodes, document.documentElement.childNodes] as any[]).toEqual([[document.documentElement], [document.head, document.body]]);
    expect([document.body.parentNode, $("p").closest("html"), $("p").getRootNode()]).toEqual([document.documentElement, document.documentElement, document]);
    expect(document.querySelector("html > body p > b")).toBe($("p").firstChild);
    expect((document as any).contains($("p"))).toBe(true);
    expect((document as any).contains(document.createElement("p"))).toBe(false);
    $("p").attachShadow({ mode: "open" }).innerHTML = "<i>in</i>";
    expect((document as any).contains($("p").shadowRoot.firstChild)).toBe(false);
  });

  test("insertBefore(node, node) leaves it where it is (#114)", async () => {
    page(`<p id="a">a</p><p id="b">b</p>`);
    host.insertBefore($("a"), $("a"));
    expect(host.innerHTML).toBe(`<p id="a">a</p><p id="b">b</p>`);
  });

  test("a comment's textContent is its data; an element's leaves comments out (#115)", async () => {
    page(`<p id="p">a<!--note-->b</p>`);
    expect([$("p").textContent, $("p").childNodes[1].textContent]).toEqual(["ab", "note"]);
    $("p").childNodes[1].textContent = "x";
    expect($("p").innerHTML).toBe("a<!--x-->b");
  });

  test("a click on a checkbox checks it before its listeners, then input and change; cancelled, put back; a radio unchecks the others of its name (#112)", async () => {
    page(`<input id="c" type="checkbox"><input id="r1" type="radio" name="g" checked><input id="r2" type="radio" name="g"><input id="off" type="checkbox" disabled>`);
    const seen: string[] = [];
    for (const t of ["click", "input", "change"]) host.addEventListener(t, (e: any) => seen.push(`${t}:${e.target.id}:${e.target.checked}`));
    $("c").click();
    expect(seen).toEqual(["click:c:true", "input:c:true", "change:c:true"]);
    seen.length = 0;
    const cancel = (e: any) => e.preventDefault();
    $("c").addEventListener("click", cancel);
    $("c").click();
    expect([$("c").checked, seen]).toEqual([true, ["click:c:false"]]);
    $("r2").click();
    expect([$("r1").checked, $("r2").checked]).toEqual([false, true]);
    $("r2").addEventListener("click", cancel);
    $("r1").click();
    $("r1").addEventListener("click", cancel);
    $("r2").click();
    expect([$("r1").checked, $("r2").checked]).toEqual([true, false]);
    $("off").click();
    expect($("off").checked).toBe(false);
  });

  test("a click on a label clicks and focuses its control (for=, or the one in it), not again when the click is on the control (#113)", async () => {
    page(`<label id="l1" for="c">One</label><input id="c" type="checkbox"><label id="l2">Two <input id="t" type="checkbox"></label>`);
    await tap($("l1"));
    expect([$("c").checked, document.activeElement]).toEqual([true, $("c")]);
    await tap($("l2"));
    expect($("t").checked).toBe(true);
    await tap($("t"));
    expect($("t").checked).toBe(false);
  });

  test("a MutationObserver holds what it watches weakly: a node gone and dropped is collected; disconnect() stops it (#117)", async () => {
    const o = new MutationObserver(() => {});
    let gone: WeakRef<object>;
    (() => {
      const el = document.createElement("div") as any;
      el.innerHTML = "<p>".repeat(50);
      o.observe(el, { attributes: true, subtree: true, childList: true });
      gone = new WeakRef(el);
    })();
    // Bun's collector scans the stack conservatively: a few collections, a turn apart, until it lets go
    for (let i = 0; i < 50 && gone!.deref() !== undefined; i++) await tick(), Bun.gc(true);
    expect(gone!.deref()).toBe(undefined);
    page(`<p id="p"></p>`);
    const seen: unknown[] = [];
    const o2 = new MutationObserver((rs) => seen.push(...rs));
    o2.observe($("p"), { attributes: true });
    o2.disconnect();
    $("p").setAttribute("title", "x");
    await Promise.resolve();
    expect(seen).toEqual([]);
    o.disconnect();
  });

  test("a user's click (tap, Enter) runs the microtasks its listeners queued before its default; a script's el.click() after (#121)", async () => {
    page(`<button id="b">B</button><div id="p" popover>p</div>`);
    $("b").popoverTargetElement = $("p");
    const seen: string[] = [];
    $("b").addEventListener("click", () => queueMicrotask(() => seen.push("microtask")));
    $("p").addEventListener("beforetoggle", (e: any) => seen.push(`default:${e.newState}`));
    await tap($("b"));
    expect(seen).toEqual(["microtask", "default:open"]);
    $("p").hidePopover();
    seen.length = 0;
    $("b").focus();
    await key("Enter");
    expect(seen).toEqual(["microtask", "default:open"]);
    $("p").hidePopover();
    seen.length = 0;
    $("b").click();
    await Promise.resolve();
    expect(seen).toEqual(["default:open", "microtask"]);
  });
});
