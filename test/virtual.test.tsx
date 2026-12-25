import { container, fire } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { render, signal, store } from "fk";
import { VirtualList } from "fk/virtual";

let unmount: (() => void) | null = null;
const mount = (code: () => any) => {
  const root = container();
  unmount = render(code, root);
  return root;
};
afterEach(() => {
  unmount?.();
  unmount = null;
});

const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `row ${i + from}`);
/** The scroller, its pool's rows, and what each shows (text and offset), in pool order. */
const parts = (root: Element) => {
  const scroller = root.firstChild as any;
  const rows = [...scroller.firstChild.childNodes].filter((n: any) => n.nodeType === 1) as any[];
  return { scroller, rows };
};
const shown = (root: Element) =>
  parts(root)
    .rows.map((r) => [r.textContent, Number(/translateY\((\d+)px\)/.exec(r.getAttribute("style"))![1])] as const)
    .sort((a, b) => a[1] - b[1]);
const scrollTo = (root: Element, px: number) => {
  const { scroller } = parts(root);
  scroller.scrollTop = px;
  fire(scroller, "scroll");
};
const tick = () => new Promise((r) => queueMicrotask(() => r(null)));

describe("VirtualList", () => {
  test("renders the rows in view and the overscan, each at its offset", () => {
    const root = mount(() => (
      <VirtualList each={range(1000)} rowHeight={10} height={100} overscan={2}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    expect(scroller.getAttribute("style")).toBe("height:100px;overflow-y:auto;");
    expect(scroller.firstChild.getAttribute("style")).toBe("position:relative;height:10000px");
    // 10 in view, one more for a cut row, 2 on each side
    expect(shown(root)).toEqual(range(15).map((t, i) => [t, i * 10] as const));
  });

  test("its ref gets the scroller, and is no attribute (#373)", () => {
    const refs: unknown[] = [];
    const root = mount(() => (
      <VirtualList each={range(5)} rowHeight={10} height={100} ref={(el) => refs.push(el)} id="v">
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    expect(refs).toEqual([parts(root).scroller]);
    expect(parts(root).scroller.getAttributeNames().sort()).toEqual(["id", "style"]);
  });

  test("scrolling moves rows of the pool, it creates none", () => {
    const root = mount(() => (
      <VirtualList each={range(1000)} rowHeight={10} height={100} overscan={2}>
        {(item: any, index: any) => (
          <p>
            {index}:{item}
          </p>
        )}
      </VirtualList>
    ));
    const before = parts(root).rows;
    const texts = before.map((r) => r.textContent);
    // one row down: the window starts at 0 still (overscan), then at 1
    scrollTo(root, 30);
    expect(shown(root)[0]).toEqual(["1:row 1", 10]);
    expect(parts(root).rows).toEqual(before);
    // only the row that left the window changed
    expect(before.filter((r, k) => r.textContent !== texts[k]).length).toBe(1);
    scrollTo(root, 5000);
    expect(shown(root)).toEqual(range(15, 498).map((t, i) => [`${498 + i}:${t}`, (498 + i) * 10] as const));
    expect(parts(root).rows).toEqual(before);
  });

  test("the window stays inside the list at its end", () => {
    const root = mount(() => (
      <VirtualList each={range(100)} rowHeight={10} height={100} overscan={2}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    scrollTo(root, 900);
    expect(shown(root).map((r) => r[0])).toEqual(range(15, 85));
  });

  test("a list taller than a browser's tallest element: the content at MAX, the end reached, rows in order with no gap (#44)", () => {
    const n = 2_000_000;
    // (src/virtual.ts's MAX: under Firefox's limit, about 17.9M px)
    const MAX = 15_000_000;
    const items = Array.from({ length: n }, (_, i) => i);
    const root = mount(() => (
      <VirtualList each={items} rowHeight={32} height={320} overscan={2}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    expect(scroller.firstChild.getAttribute("style")).toBe(`position:relative;height:${MAX}px`);
    const at = () => {
      const rows = parts(root).rows.map((r) => [Number(r.textContent), Number(/translateY\((-?[\d.e+]+)px\)/.exec(r.getAttribute("style"))![1])] as const).sort((a, b) => a[0] - b[0]);
      // consecutive items, one row height apart
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i]![0]).toBe(rows[i - 1]![0] + 1);
        expect(rows[i]![1] - rows[i - 1]![1]).toBeCloseTo(32, 3);
      }
      return rows;
    };
    // the end: the last item at the viewport's bottom
    scrollTo(root, MAX - 320);
    let rows = at();
    expect(rows.at(-1)).toEqual([n - 1, MAX - 32]);
    // halfway: the middle of the list in view
    scrollTo(root, (MAX - 320) / 2);
    rows = at();
    const first = rows.find(([, y]) => y >= (MAX - 320) / 2 - 32)!;
    expect(Math.abs(first[0] - (n - 10) / 2)).toBeLessThan(2);
    // the top: as without scaling
    scrollTo(root, 0);
    expect(at().slice(0, 2)).toEqual([[0, 0], [1, 32]]);
  });

  test("a list shorter than the pool has one row per item; the pool follows the list", () => {
    const items = signal([{ name: "a" }, { name: "b" }]);
    const root = mount(() => (
      <VirtualList each={items} rowHeight={10} height={100}>
        {(item: any) => <p>{() => item.value.name}</p>}
      </VirtualList>
    ));
    expect(shown(root)).toEqual([["a", 0], ["b", 10]]);
    items.value = Array.from({ length: 50 }, (_, i) => ({ name: `n${i}` }));
    expect(parts(root).rows.length).toBe(17);
    expect(parts(root).scroller.firstChild.getAttribute("style")).toBe("position:relative;height:500px");
    scrollTo(root, 300);
    // the pool shrinks with rows past the end: none reads an item that is gone
    items.value = [{ name: "x" }];
    expect(shown(root)).toEqual([["x", 0]]);
    items.value = [];
    expect(parts(root).rows.length).toBe(0);
  });

  test("new items show in the rows that show their index", () => {
    const items = signal(range(100));
    const root = mount(() => (
      <VirtualList each={items} rowHeight={10} height={50} overscan={0}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const rows = parts(root).rows;
    items.value = items.value.map((t) => t.toUpperCase());
    expect(shown(root).map((r) => r[0])).toEqual(range(6).map((t) => t.toUpperCase()));
    expect(parts(root).rows).toEqual(rows);
  });

  test("a store array: a change to an item shows in its row", () => {
    const state = store({ rows: Array.from({ length: 100 }, (_, i) => ({ label: `r${i}` })) });
    const root = mount(() => (
      <VirtualList each={state.rows} rowHeight={10} height={50} overscan={0}>
        {(item: any) => <p>{() => item.value.label}</p>}
      </VirtualList>
    ));
    state.rows[2]!.label = "two";
    expect(shown(root)[2]).toEqual(["two", 20]);
    scrollTo(root, 500);
    state.rows[51]!.label = "fifty-one";
    expect(shown(root)[1]).toEqual(["fifty-one", 510]);
  });

  test("without height, the element's own is measured, and measured again when it changes", async () => {
    let observed: ((entries: unknown[]) => void) | null = null;
    let disconnected = false;
    const RO = (globalThis as any).ResizeObserver;
    (globalThis as any).ResizeObserver = class {
      constructor(fn: any) {
        observed = fn;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    };
    try {
      const root = mount(() => (
        <VirtualList each={range(1000)} rowHeight={10} overscan={1} class="list" style="height:100%">
          {(item: any) => <p>{item}</p>}
        </VirtualList>
      ));
      const { scroller } = parts(root);
      expect(scroller.getAttribute("class")).toBe("list");
      expect(scroller.getAttribute("style")).toBe("overflow-y:auto;height:100%");
      // before it is measured: the overscan, and one row
      expect(parts(root).rows.length).toBe(3);
      await tick();
      scroller.clientHeight = 50;
      observed!([]);
      expect(shown(root).map((r) => r[0])).toEqual(range(8));
      scroller.clientHeight = 20;
      observed!([]);
      expect(parts(root).rows.length).toBe(5);
      unmount!();
      unmount = null;
      expect(disconnected).toBe(true);
    } finally {
      (globalThis as any).ResizeObserver = RO;
    }
  });

  test("other props go to the scroller: attributes and handlers", () => {
    let scrolled = 0;
    const root = mount(() => (
      <VirtualList each={range(10)} rowHeight={10} height={50} id="list" aria-label="items" onScroll={() => scrolled++}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    expect(scroller.getAttribute("id")).toBe("list");
    expect(scroller.getAttribute("aria-label")).toBe("items");
    scrollTo(root, 10);
    expect(scrolled).toBe(1);
  });

  test("an on:name handler listens for the event of that name, its case kept (#196)", () => {
    const seen: string[] = [];
    const props = { "on:cart-add": (e: Event) => seen.push(e.type), "on:Picked": (e: Event) => seen.push(e.type) };
    const root = mount(() => (
      <VirtualList each={range(3)} rowHeight={10} height={50} {...props}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    fire(scroller, "cart-add");
    fire(scroller, "Picked");
    expect(seen).toEqual(["cart-add", "Picked"]);
  });

  test("a handler that is a prop of the component around it is attached (#422)", () => {
    let clicks = 0;
    const List = (p: { onClick: () => void }) => (
      <VirtualList each={range(3)} rowHeight={10} height={50} onClick={p.onClick}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    );
    const root = mount(() => <List onClick={() => clicks++} />);
    fire(parts(root).scroller, "click");
    expect(clicks).toBe(1);
  });

  test("an on… prop that is not a function, in any case, is never an inline handler", () => {
    const evil: Record<string, unknown> = { onclick: "alert(1)", ONERROR: "alert(2)" }; // as data would have them
    const root = mount(() => (
      <VirtualList each={range(3)} rowHeight={10} height={50} {...evil}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    expect(scroller.getAttribute("onclick")).toBeNull();
    expect(scroller.getAttribute("onerror")).toBeNull();
  });
});
