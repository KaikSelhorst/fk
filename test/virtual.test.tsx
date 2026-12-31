import { container, document, fire } from "./dom-shim";
import { afterEach, describe, expect, test } from "bun:test";
import { batch, render, signal, store } from "fk";
import { VirtualList } from "fk/virtual";

let unmount: (() => void) | null = null;
const mount = (code: () => any) => {
  const root = container();
  unmount = render(code, root);
  return root;
};
/** In the page: only there can something have the focus. */
const mountInPage = (code: () => any) => {
  const root = mount(code);
  document.body.append(root as any);
  const stop = unmount!;
  unmount = () => (stop(), root.remove());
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
    /** the rows in the document now: those of `before`, in `order` when it is given */
    const same = (all: any[], order?: any[]) => {
      const now = parts(root).rows;
      return now.length === all.length && (order ? now.every((r, i) => r === order[i]) : now.every((r) => all.includes(r)));
    };
    // one row down: the window starts at 0 still (overscan), then at 1
    scrollTo(root, 30);
    expect(shown(root)[0]).toEqual(["1:row 1", 10]);
    // the same rows, the one that left at the top now last
    expect(same(before, [...before.slice(1), before[0]])).toBe(true);
    // only the row that left the window changed
    expect(before.filter((r, k) => r.textContent !== texts[k]).length).toBe(1);
    scrollTo(root, 5000);
    expect(shown(root)).toEqual(range(15, 498).map((t, i) => [`${498 + i}:${t}`, (498 + i) * 10] as const));
    expect(same(before)).toBe(true);
  });

  test("the rows are in the document in the list's order, scrolled anywhere: Tab, a screen reader and a copy follow it (#638)", () => {
    const root = mount(() => (
      <VirtualList each={range(1000)} rowHeight={10} height={100} overscan={2}>
        {(item: any) => <p>{item}</p>}
      </VirtualList>
    ));
    const { scroller } = parts(root);
    for (const px of [30, 40, 90, 60, 5000, 5050, 9900, 4990, 0]) {
      scrollTo(root, px);
      const first = Math.max(0, Math.min(px / 10 - 2, 985));
      expect([px, parts(root).rows.map((r) => r.textContent)]).toEqual([px, range(15, first)]);
      expect(scroller.scrollTop).toBe(px);
    }
  });

  test("the row with the focus keeps its item as the list scrolls, and what was typed in it; left, it goes (#639)", () => {
    const seen: string[] = [];
    const root = mountInPage(() => (
      <VirtualList each={range(1000)} rowHeight={10} height={100} overscan={2}>
        {(item: any) => (
          <p>
            <button onClick={() => seen.push(item.value)}>{item}</button>
            <input />
          </p>
        )}
      </VirtualList>
    ));
    const doc = document as any;
    const texts = () => parts(root).rows.map((r) => r.textContent);
    const field = parts(root).rows[3].querySelector("input");
    field.focus();
    field.value = "call";
    // out of the window, further, back past it, and at the end: one more row, in the list's order
    for (const [px, first] of [[250, 23], [5000, 498], [10, 0], [300, 28]] as const) {
      scrollTo(root, px);
      const window = range(15, first);
      expect([px, texts()]).toEqual([px, first > 3 ? ["row 3", ...window] : window]);
      const mine = parts(root).rows.find((r) => r.textContent === "row 3");
      expect([px, doc.activeElement === field, field.value, mine.contains(field)]).toEqual([px, true, "call", true]);
      expect(/translateY\(30px\)/.test(mine.getAttribute("style"))).toBe(true);
      fire(mine.querySelector("button"), "click");
    }
    expect(seen).toEqual(["row 3", "row 3", "row 3", "row 3"]);
    // the focus on another row: that one is kept from then on, and row 3 is the pool's again
    const last = parts(root).rows.at(-1).querySelector("button");
    last.focus();
    scrollTo(root, 0);
    expect(texts()).toEqual([...range(15), "row 42"]);
    expect(doc.activeElement === last).toBe(true);
    last.blur();
    scrollTo(root, 10);
    scrollTo(root, 40);
    expect(texts()).toEqual(range(15, 2));
  });

  for (const where of ["the page", "a shadow root"])
    test(`scrolled away and back in a browser with no moveBefore(), which takes the focus off a row it moves: the focus is given back, in ${where} (#639)`, async () => {
      const proto = Object.getPrototypeOf(Object.getPrototypeOf(document.createElement("p")));
      const { moveBefore } = proto;
      delete proto.moveBefore;
      try {
        const root = mountInPage(() => (
          <VirtualList each={range(1000)} rowHeight={10} height={100} overscan={2}>
            {(item: any) => <button>{item}</button>}
          </VirtualList>
        ));
        const host = document.createElement("div") as any;
        document.body.append(host);
        if (where !== "the page") host.attachShadow({ mode: "open" }).append(root);
        const active = () => (root as any).getRootNode().activeElement;
        const button = parts(root).rows[3].firstChild;
        button.focus();
        for (const px of [250, 0, 5000, 20, 9900, 60]) {
          scrollTo(root, px);
          await tick();
          expect([px, active() === button, button.textContent]).toEqual([px, true, "row 3"]);
        }
        // the reader's own move of the focus is left alone
        parts(root).rows.at(-1).firstChild.focus();
        scrollTo(root, 3000);
        await tick();
        expect(active().textContent).toBe("row 18");
        host.remove();
      } finally {
        proto.moveBefore = moveBefore;
      }
    });

  for (const how of ["moveBefore", "insertBefore, where a browser has no moveBefore"])
    test(`the focus the app gives elsewhere as the list changes stays there, with ${how} (#639)`, async () => {
      const proto = Object.getPrototypeOf(Object.getPrototypeOf(document.createElement("p")));
      const { moveBefore } = proto;
      if (how !== "moveBefore") delete proto.moveBefore;
      try {
        const items = signal(range(200));
        const field = signal(false);
        const focus = (el: any) => queueMicrotask(() => el.focus());
        const root = mountInPage(() => (
          <main>
            <VirtualList each={items} rowHeight={10} height={100} overscan={2}>
              {(item: any) => <button>{item}</button>}
            </VirtualList>
            <button id="undo">Undo</button>
            {() => field.value && <input id="field" ref={focus} />}
          </main>
        ));
        const outer = { firstChild: (root as any).firstChild.firstChild } as any;
        const active = () => (document as any).activeElement;
        const undo = root.querySelector("#undo") as any;
        const drop = () => (items.value = items.value.filter((x) => x !== active().textContent));
        const ways: [string, () => unknown, () => unknown][] = [
          ["focused after", () => (drop(), undo.focus()), () => undo],
          ["a field that takes it in a microtask", () => ((items.value = ["new", ...items.value]), (field.value = true)), () => root.querySelector("#field")],
          ["taken off", () => (drop(), active().blur()), () => document.body],
          // (nothing done with it: on the item that took its place)
          ["left", drop, () => parts(outer).rows[3].firstChild],
        ];
        for (const [name, change, want] of ways) {
          parts(outer).rows[3].firstChild.focus();
          change();
          await tick();
          expect([name, active() === want()]).toEqual([name, true]);
        }
      } finally {
        proto.moveBefore = moveBefore;
      }
    });

  test("the row with the focus, far below in a list past the tallest an element is made: the content no taller (#639)", () => {
    const items = signal(Array.from({ length: 600_000 }, (_, i) => i));
    const root = mountInPage(() => (
      <VirtualList each={items} rowHeight={40} height={200} overscan={2}>
        {(item: any) => <button>{item}</button>}
      </VirtualList>
    ));
    scrollTo(root, 14_000_000);
    const row = parts(root).rows.at(-1);
    row.firstChild.focus();
    scrollTo(root, 0);
    const y = Math.max(...parts(root).rows.map((r: any) => Number(/translateY\((-?[\d.]+)px\)/.exec(r.attributes.get("style"))![1])));
    expect([row.isConnected, y]).toEqual([true, 15_000_000 - 40]);
  });

  test("the row with the focus, its item gone from the list: gone too", () => {
    const items = signal(range(1000));
    const root = mountInPage(() => (
      <VirtualList each={items} rowHeight={10} height={100} overscan={2}>
        {(item: any) => <button>{item}</button>}
      </VirtualList>
    ));
    scrollTo(root, 5000);
    parts(root).rows[4].firstChild.focus();
    scrollTo(root, 0);
    expect(parts(root).rows.length).toBe(16);
    items.value = range(100);
    expect(parts(root).rows.map((r) => r.textContent)).toEqual(range(15));
    expect((document as any).activeElement === document.body).toBe(true);
  });

  // (the last two by the item's key: other objects each time, and the same ones given the others' values)
  for (const kind of ["an array", "a store", "an array fetched again, by id", "a store written over, by id"])
    test(`the row with the focus keeps its item as the list changes above it: added, removed, sorted, out of view too, in ${kind} (#733, #759)`, () => {
      type U = { id: number };
      const users: U[] = Array.from({ length: 200 }, (_, id) => ({ id }));
      const list = signal<readonly U[]>(users);
      const state = store({ users: users.map((u) => ({ ...u })) });
      const change = (f: (l: U[]) => void) => {
        if (kind === "a store") return f(state.users);
        const l = kind.startsWith("a store") ? state.users.map((u) => ({ id: u.id })) : [...list.value];
        f(l);
        if (kind.startsWith("a store"))
          batch(() => {
            l.forEach((u, i) => (i < state.users.length ? (state.users[i]!.id = u.id) : state.users.push(u)));
            state.users.length = l.length;
          });
        else list.value = kind === "an array" ? l : l.map((u) => ({ ...u }));
      };
      const seen: number[] = [];
      const root = mountInPage(() => (
        <VirtualList each={kind.startsWith("a store") ? state.users : list} by={kind.endsWith("by id") ? (u: U) => u.id : undefined} rowHeight={10} height={100} overscan={2}>
          {(item: any, index: any) => (
            <p>
              <button onClick={() => seen.push(item.value.id)}>{() => item.value.id}</button>
              <input />
              <i>{index}</i>
            </p>
          )}
        </VirtualList>
      ));
      const now = () => parts(root).rows.map((r) => `${r.textContent} ${Number(/translateY\((\d+)px\)/.exec(r.getAttribute("style"))![1]) / 10}`);
      /** the rows of a window from `first`: each item (`id` of an index), its index, its place */
      const rows = (first: number, id: (i: number) => number, more: number[] = []) => [...more.filter((i) => i < first), ...Array.from({ length: 15 }, (_, i) => first + i), ...more.filter((i) => i >= first)].map((i) => `${id(i)}${i} ${i}`);
      const field = parts(root).rows[3].querySelector("input");
      field.focus();
      field.value = "vip";
      const mine = field.closest("p");
      const kept = (id: number) => {
        expect([(document as any).activeElement === field, field.value]).toEqual([true, "vip"]);
        fire(mine.querySelector("button"), "click");
        expect(seen.pop()).toBe(id);
      };
      change((l) => l.unshift({ id: 1000 }));
      expect(now()).toEqual(rows(0, (i) => (i === 0 ? 1000 : i - 1)));
      kept(3);
      change((l) => l.splice(0, 2));
      expect(now()).toEqual(rows(0, (i) => i + 1));
      kept(3);
      // below it: nothing moves
      change((l) => l.splice(5, 0, { id: 2000 }));
      expect(now()).toEqual(rows(0, (i) => (i < 5 ? i + 1 : i === 5 ? 2000 : i)));
      kept(3);
      change((l) => l.splice(5, 1));
      // forty more above: it is past the window
      change((l) => l.unshift(...Array.from({ length: 40 }, (_, i) => ({ id: 1000 + i }))));
      const id = (i: number) => (i < 40 ? 1000 + i : i - 39);
      expect(now()).toEqual(rows(0, id, [42]));
      kept(3);
      scrollTo(root, 1000);
      expect(now()).toEqual(rows(98, id, [42]));
      kept(3);
      // sorted, it is far below
      change((l) => l.reverse());
      const last = 200 + 38;
      expect(now()).toEqual(rows(98, (i) => id(last - i), [last - 42]));
      kept(3);
      field.blur();
      scrollTo(root, 0);
      expect(now()).toEqual(rows(0, (i) => id(last - i)));
    });

  test("a row with something open in it (a popover, a dialog) keeps its item, scrolled and as the list changes, until it is closed (#733)", () => {
    for (const kind of ["popover", "dialog"]) {
      const list = signal(range(200));
      const root = mountInPage(() => (
        <VirtualList each={list} rowHeight={10} height={100} overscan={2}>
          {(item: any) => (
            <p>
              {item}
              {kind === "popover" ? <div popover>About</div> : <dialog>Edit</dialog>}
            </p>
          )}
        </VirtualList>
      ));
      const el = parts(root).rows[3].querySelector("p").children[0];
      const of = () => el.closest("p")?.firstChild.textContent;
      const items = () => parts(root).rows.map((r) => r.querySelector("p").firstChild.textContent);
      kind === "popover" ? el.showPopover() : el.show();
      (document as any).activeElement.blur();
      scrollTo(root, 1000);
      expect([kind, of(), items()]).toEqual([kind, "row 3", ["row 3", ...range(15, 98)]]);
      list.value = ["new", ...list.value];
      expect([kind, of(), items()]).toEqual([kind, "row 3", ["row 3", ...range(15, 97)]]);
      scrollTo(root, 0);
      expect([kind, of(), items()]).toEqual([kind, "row 3", ["new", ...range(14)]]);
      // closed, its row is the pool's again
      kind === "popover" ? el.hidePopover() : el.close();
      scrollTo(root, 1000);
      expect([kind, items()]).toEqual([kind, range(15, 97)]);
      unmount!();
      unmount = null;
    }
  });

  test("by: a dialog open in a row, what was typed in it, stay its item's in a list fetched again; no attribute; its item gone, the row stays (#759)", () => {
    type U = { id: number; name: string };
    const fetched = (ids: number[]): U[] => ids.map((id) => ({ id, name: `User ${id}` }));
    const ids = Array.from({ length: 200 }, (_, i) => i);
    const users = signal(fetched(ids));
    const root = mountInPage(() => (
      <VirtualList each={users} by={(u) => u.id} rowHeight={10} height={100} overscan={2}>
        {(user) => (
          <dialog>
            <b>{() => user.value.name}</b>
            <input />
          </dialog>
        )}
      </VirtualList>
    ));
    expect(parts(root).scroller.getAttribute("by")).toBe(null);
    const dialog = parts(root).rows[3].firstChild;
    dialog.show();
    const field = dialog.querySelector("input");
    field.value = "vip";
    const at = () => [parts(root).rows.findIndex((r) => r.contains(dialog)), dialog.querySelector("b").textContent, field.value];
    users.value = fetched([1000, ...ids]);
    expect(at()).toEqual([4, "User 3", "vip"]);
    users.value = fetched(ids.slice(2));
    expect(at()).toEqual([1, "User 3", "vip"]);
    // the same list, its user renamed
    users.value = users.value.map((u) => ({ ...u, name: u.name + "!" }));
    expect(at()).toEqual([1, "User 3!", "vip"]);
    users.value = fetched(ids.slice(4));
    expect(at()).toEqual([1, "User 5", "vip"]);
  });

  test("the row with the focus, its item gone from the list or another object: it stays in its place; of equal items, the nearest is its (#733)", () => {
    const list = signal<readonly unknown[]>(range(100));
    const root = mountInPage(() => (
      <VirtualList each={list} rowHeight={10} height={100} overscan={2}>
        {(item: any) => <button>{() => String(item.value.name ?? item.value)}</button>}
      </VirtualList>
    ));
    const mine = parts(root).rows[3].firstChild;
    const at = () => [parts(root).rows.findIndex((r) => r.contains(mine)), mine.textContent, (document as any).activeElement === mine];
    mine.focus();
    list.value = range(100).filter((r) => r !== "row 3");
    expect(at()).toEqual([3, "row 4", true]);
    // fetched again
    list.value = range(100).map((name) => ({ name }));
    expect(at()).toEqual([3, "row 3", true]);
    list.value = range(100).map((name) => ({ name: name + "!" }));
    expect(at()).toEqual([3, "row 3!", true]);
    // lines of a log, many the same
    list.value = Array.from({ length: 100 }, (_, i) => (i % 2 ? "same" : `line ${i}`));
    expect(at()).toEqual([3, "same", true]);
    list.value = ["new", ...list.value];
    expect(at()).toEqual([4, "same", true]);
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
