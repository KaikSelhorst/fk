// Template runtime, exercised with code shaped like the compiler's output.
import { container, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { $child, $insert, $prop, $ref, $template, $tpl, For, h, onCleanup, render, signal } from "../src/index";

/** `$tpl` with the values as an array, as the wire functions below read them. */
const tpl = (t: () => Node, wire: ((r: any, v: any) => void) | null, values: unknown[] | null) => $tpl(t, wire, values as any);

describe("template runtime", () => {
  test("clones a static template", () => {
    const t = $template(`<div class="box"><b>hi</b></div>`, 0, 2);
    const root = container();
    render(tpl(t, null, null), root);
    render(tpl(t, null, null), root);
    expect(root.innerHTML).toBe('<div class="box"><b>hi</b></div><div class="box"><b>hi</b></div>');
  });

  test("wires attributes, events, an only child and refs", () => {
    const t = $template(`<p title="x"><a></a></p>`, 0, 2);
    const wire = (r: any, v: any) => {
      const a = r.firstChild;
      $prop(r, "class", v[0], false);
      $prop(a, "onClick", v[1], false);
      $child(a, v[2], false);
      $ref(r, v[3]);
    };
    const n = signal(1);
    let el: any = null;
    const root = container();
    render(tpl(t, wire, [() => `c${n.value}`, () => n.value = ((x) => x + 1)(n.value), n, (e: any) => (el = e)]), root);
    expect(root.innerHTML).toBe('<p title="x" class="c1"><a>1</a></p>');
    fire(root.firstChild!.firstChild, "click");
    expect(root.innerHTML).toBe('<p title="x" class="c2"><a>2</a></p>');
    expect(el).toBe(root.firstChild);
  });

  test("inserts children at markers, between static siblings", () => {
    const t = $template(`<ul><li>start</li><!><li>end</li></ul>`, 0, 3);
    const wire = (r: any, v: any) => {
      const m = r.firstChild.nextSibling;
      $insert(r, v[0], m, false);
    };
    const items = signal(["a", "b"]);
    const root = container();
    render(tpl(t, wire, [() => items.value.map((x) => h("li", null, x))]), root);
    // the marker stays as the region's end anchor (instead of an extra empty text node)
    expect(root.innerHTML).toBe("<ul><li>start</li><li>a</li><li>b</li><!----><li>end</li></ul>");
    items.value = ["c"];
    expect(root.innerHTML).toBe("<ul><li>start</li><li>c</li><!----><li>end</li></ul>");
  });

  test("a static value at a marker replaces the marker", () => {
    const t = $template(`<p>a<!>b</p>`, 0, 1);
    const wire = (r: any, v: any) => $insert(r, v[0], r.firstChild.nextSibling, false);
    const root = container();
    render(tpl(t, wire, [42]), root);
    expect(root.innerHTML).toBe("<p>a42b</p>");
    expect(root.firstChild!.childNodes.length).toBe(3);
  });

  test("templates work as For rows and dispose their effects", () => {
    const t = $template(`<li></li>`, 0, 1);
    const wire = (r: any, v: any) => {
      $child(r, v[0], false);
      onCleanup(v[1]);
    };
    const list = signal(["a", "b"]);
    const cleaned: string[] = [];
    const root = container();
    render(h(For, { each: list, children: (x: string) => tpl(t, wire, [() => x.toUpperCase(), () => cleaned.push(x)]) }), root);
    expect(root.innerHTML).toBe("<li>A</li><li>B</li>");
    list.value = ["b"];
    expect(root.innerHTML).toBe("<li>B</li>");
    expect(cleaned).toEqual(["a"]);
  });

  test("svg fragments are parsed in the svg namespace", () => {
    const t = $template(`<g><circle r="5"></circle></g>`, 1, 2);
    const root = container();
    render(tpl(t, null, null), root);
    expect((root.firstChild as any).namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect((root.firstChild!.firstChild as any).namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  test("fails loudly when the parser restructures a template", () => {
    const t = $template(`<p><div></div></p>`, 0, 2);
    expect(() => render(tpl(t, null, null), container())).not.toThrow(); // shim parses it as written
    const bad = $template(`<b></b>`, 0, 2);
    expect(() => render(tpl(bad, null, null), container())).toThrow(/restructured/);
  });
});
