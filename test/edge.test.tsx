// Edge cases across the framework: what the feature tests do not reach.
// Runs in both modes: JSX reads go through functions, so they are live with
// or without the compiler.
import { container, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import {
  type Children,
  batch,
  context,
  root,
  Dynamic,
  effect,
  ErrorBoundary,
  For,
  memo,
  onCleanup,
  onMount,
  Portal,
  render,
  resource,
  selector,
  Match,
  signal,
  store,
  Suspense,
  Switch,
  unwrap,
  untrack,
  } from "fk";

const html = (root: Element) => root.innerHTML.replace(/<!---->/g, "");
const tick = () => new Promise<void>((r) => queueMicrotask(r));

describe("reactive edges", () => {
  test("an effect that writes what it reads settles", () => {
    const n = signal(15);
    let runs = 0;
    root(() =>
      effect(() => {
        runs++;
        if (n.value > 10) n.value = 10;
      }),
    );
    expect(n.value).toBe(10);
    n.value = 20;
    expect(n.value).toBe(10);
    expect(runs).toBeLessThan(6);
  });

  test("nested batches flush once, at the outermost end", () => {
    const a = signal(0);
    const seen: number[] = [];
    root(() => effect(() => void seen.push(a.value)));
    batch(() => {
      a.value = 1;
      batch(() => (a.value = 2));
      expect(seen).toEqual([0]);
      a.value = 3;
    });
    expect(seen).toEqual([0, 3]);
  });

  test("a batch returns its function's value", () => {
    expect(batch(() => 42)).toBe(42);
  });

  test("a memo that throws rethrows on read and recovers when its source changes", () => {
    const n = signal(0);
    const m = root(() =>
      memo(() => {
        if (n.value === 1) throw new Error("bad");
        return n.value * 2;
      }),
    );
    expect(m.value).toBe(0);
    n.value = 1;
    expect(() => m.value).toThrow("bad");
    n.value = 2;
    expect(m.value).toBe(4);
  });

  test("a memo with custom equality stops propagation", () => {
    const n = signal({ id: 1, v: "a" });
    const m = root(() => memo(() => n.value, { equals: (a, b) => a.id === b.id }));
    let runs = 0;
    root(() => effect(() => void (runs++, m.value)));
    n.value = { id: 1, v: "b" };
    expect(runs).toBe(1);
    n.value = { id: 2, v: "c" };
    expect(runs).toBe(2);
  });

  test("an effect receives its previous return value", () => {
    const n = signal(1);
    const prevs: (number | undefined)[] = [];
    root(() =>
      effect<number>((prev) => {
        prevs.push(prev);
        return n.value;
      }, 0),
    );
    n.value = 2;
    n.value = 3;
    expect(prevs).toEqual([0, 1, 2]);
  });

  test("a signal holding a function returns it, uncalled", () => {
    const fn = () => "x";
    const s = signal(fn);
    expect(s.value).toBe(fn);
  });

  test("disposing twice, and disposing an effect from inside its run, are safe", () => {
    const n = signal(0);
    let runs = 0;
    let dispose!: () => void;
    root((d) => {
      dispose = d;
      const stop = effect(() => {
        runs++;
        if (n.value === 1) stop();
      });
    });
    n.value = 1;
    n.value = 2;
    expect(runs).toBe(2);
    dispose();
    dispose();
  });

  test("cleanups run once on re-run and once on dispose, not after", () => {
    const n = signal(0);
    let cleanups = 0;
    let dispose!: () => void;
    root((d) => {
      dispose = d;
      effect(() => {
        n.value;
        onCleanup(() => cleanups++);
      });
    });
    n.value = 1;
    expect(cleanups).toBe(1);
    dispose();
    expect(cleanups).toBe(2);
    n.value = 2;
    expect(cleanups).toBe(2);
  });

  test("a conditional dependency is dropped when the branch switches", () => {
    const flag = signal(true);
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    root(() => effect(() => void (runs++, flag.value ? a.value : b.value)));
    flag.value = false;
    const before = runs;
    a.value = 1; // no longer read
    expect(runs).toBe(before);
    b.value = 1;
    expect(runs).toBe(before + 1);
  });

  test("untrack inside a memo creates no dependency", () => {
    const a = signal(1);
    const b = signal(10);
    const m = root(() => memo(() => a.value + untrack(() => b.value)));
    expect(m.value).toBe(11);
    b.value = 20;
    expect(m.value).toBe(11);
    a.value = 2;
    expect(m.value).toBe(22);
  });

  test("an effect sees the final value of writes made by an earlier effect", () => {
    const a = signal(0);
    const b = signal(0);
    const seen: number[] = [];
    root(() => {
      effect(() => void (b.value = a.value * 10));
      effect(() => void seen.push(b.value));
    });
    a.value = 1;
    expect(seen[seen.length - 1]).toBe(10);
    expect(b.value).toBe(10);
  });

  test("a selector does nothing when the key is set to the same value", () => {
    const sel = signal(1);
    const is = root(() => selector(sel));
    let runs = 0;
    root(() => effect(() => void (runs++, is(1))));
    sel.value = 1;
    expect(runs).toBe(1);
    sel.value = 2;
    expect(runs).toBe(2);
  });
});

describe("dom edges", () => {
  test("0, false, null, undefined and NaN as children", () => {
    const root = container();
    render(
      <p>
        {0}|{false}|{null}|{undefined}|{NaN}|{""}
      </p>,
      root,
    );
    expect(html(root)).toBe("<p>0||||NaN|</p>");
  });

  test("text is never parsed as markup", () => {
    const s = signal("<b>x</b>");
    const root = container();
    render(<p>{() => s.value}</p>, root);
    expect(root.firstChild!.firstChild!.nodeType).toBe(3);
    s.value = "<i>y</i>";
    expect(root.firstChild!.childNodes.length).toBe(1);
    expect(root.firstChild!.firstChild!.nodeType).toBe(3);
  });

  test("an attribute set to null, undefined or false is removed", () => {
    const v = signal<string | null | undefined | false>("a");
    const root = container();
    render(<div title={() => v.value} />, root);
    const el = root.firstChild as Element;
    expect(el.getAttribute("title")).toBe("a");
    for (const empty of [null, undefined, false] as const) {
      v.value = empty;
      expect(el.getAttribute("title")).toBeNull();
      v.value = "b";
      expect(el.getAttribute("title")).toBe("b");
    }
  });

  test("a child switching between text, an array, an element and nothing", () => {
    const v = signal<any>("t");
    const root = container();
    render(<div>a{() => v.value}b</div>, root);
    expect(html(root)).toBe("<div>atb</div>");
    v.value = ["x", 1, null, "y"];
    expect(html(root)).toBe("<div>ax1yb</div>");
    v.value = <i>e</i>;
    expect(html(root)).toBe("<div>a<i>e</i>b</div>");
    v.value = null;
    expect(html(root)).toBe("<div>ab</div>");
    v.value = "back";
    expect(html(root)).toBe("<div>abackb</div>");
  });

  test("render's dispose clears the container and stops updates", () => {
    const n = signal(1);
    let cleaned = 0;
    const root = container();
    const Comp = () => {
      onCleanup(() => cleaned++);
      return <p>{() => n.value}</p>;
    };
    const dispose = render(<Comp />, root);
    dispose();
    expect(html(root)).toBe("");
    expect(cleaned).toBe(1);
    n.value = 2;
    expect(html(root)).toBe("");
  });

  test("onMount runs after insertion, and not at all if disposed first", async () => {
    const root = container();
    let mountedIn: Node | null = null;
    let early = 0;
    const A = () => {
      const el = <p>a</p>;
      onMount(() => (mountedIn = root.firstChild));
      return el;
    };
    render(<A />, root);
    await tick();
    expect(mountedIn).not.toBeNull();

    const root2 = container();
    const B = () => {
      onMount(() => early++);
      return <p>b</p>;
    };
    render(<B />, root2)();
    await tick();
    expect(early).toBe(0);
  });

  test("context reaches rows of lists and branches", () => {
    const Ctx = context("default");
    const items = signal([1, 2]);
    const on = signal(false);
    const root = container();
    const Read = () => <i>{Ctx.value}</i>;
    render(
      <Ctx value="v">
        <For each={items}>{() => <Read />}</For>
        {() => (on.value ? <>
          <Read />
        </> : null)}
      </Ctx>,
      root,
    );
    items.value = [1, 2, 3];
    on.value = true;
    expect(html(root)).toBe("<i>v</i><i>v</i><i>v</i><i>v</i>");
  });

  test("a row's handler can remove its own row", () => {
    const rows = signal([1, 2, 3]);
    const root = container();
    render(
      <ul>
        <For each={rows}>
          {(n: number) => <li onClick={() => (rows.value = rows.value.filter((x) => x !== n))}>{n}</li>}
        </For>
      </ul>,
      root,
    );
    const li = [...root.firstChild!.childNodes].find((c: any) => c.nodeType === 1 && c.textContent === "2") as any;
    fire(li, "click");
    expect(html(root)).toBe("<ul><li>1</li><li>3</li></ul>");
  });

  test("a list emptied, filled and emptied again shows its fallback each time", () => {
    const items = signal<number[]>([]);
    const root = container();
    render(
      <ul>
        <For each={items} fallback={<li>none</li>}>
          {(n: number) => <li>{n}</li>}
        </For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><li>none</li></ul>");
    items.value = [1, 2];
    expect(html(root)).toBe("<ul><li>1</li><li>2</li></ul>");
    items.value = [];
    expect(html(root)).toBe("<ul><li>none</li></ul>");
    items.value = [3];
    expect(html(root)).toBe("<ul><li>3</li></ul>");
  });

  test("nested branches dispose their cleanups once", () => {
    const outer = signal(true);
    const inner = signal(true);
    let cleaned = 0;
    const Leaf = () => {
      onCleanup(() => cleaned++);
      return <b>x</b>;
    };
    const root = container();
    render(
      <div>
        {() => (outer.value ? <>
          {() => (inner.value ? <>
            <Leaf />
          </> : null)}
        </> : null)}
      </div>,
      root,
    );
    outer.value = false;
    expect(cleaned).toBe(1);
    inner.value = false;
    outer.value = true;
    expect(html(root)).toBe("<div></div>");
    expect(cleaned).toBe(1);
    inner.value = true;
    expect(html(root)).toBe("<div><b>x</b></div>");
  });

  test("an ErrorBoundary in a row catches only that row's error", () => {
    const items = signal([1, 2, 3]);
    const Row = (p: { n: number }) => {
      if (p.n === 2) throw new Error("row 2");
      return <li>{p.n}</li>;
    };
    const root = container();
    render(
      <ul>
        <For each={items}>
          {(n: number) => (
            <ErrorBoundary fallback={<li>err</li>}>
              <Row n={n} />
            </ErrorBoundary>
          )}
        </For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><li>1</li><li>err</li><li>3</li></ul>");
    items.value = [3, 1];
    expect(html(root)).toBe("<ul><li>3</li><li>1</li></ul>");
  });

  test("Index keeps positions when items are replaced with other types", () => {
    const items = signal<any[]>(["a", 1]);
    const root = container();
    render(
      <ul>
        <For by="index" each={items}>{(item) => <li>{() => String(item.value)}</li>}</For>
      </ul>,
      root,
    );
    const first = root.firstChild!.firstChild;
    items.value = [null, "b", true];
    expect(html(root)).toBe("<ul><li>null</li><li>b</li><li>true</li></ul>");
    expect(root.firstChild!.firstChild).toBe(first);
  });
});

describe("store edges", () => {
  interface Row { id: number; label: string }
  const list = (state: { rows: Row[] }) => {
    const root = container();
    let created = 0;
    render(
      <ul>
        <For each={() => state.rows}>{(row: Row) => (created++, <li>{() => row.label}</li>)}</For>
      </ul>,
      root,
    );
    const lis = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1);
    return { root, lis, created: () => created };
  };
  const rows = (...ids: number[]) => ids.map((id) => ({ id, label: `r${id}` }));

  test("sort and reverse reorder rows without recreating them", () => {
    const state = store({ rows: rows(3, 1, 2) });
    const { root, lis, created } = list(state);
    const [r3, r1, r2] = lis();
    state.rows.sort((a, b) => a.id - b.id);
    expect(html(root)).toBe("<ul><li>r1</li><li>r2</li><li>r3</li></ul>");
    expect(lis()).toEqual([r1, r2, r3]);
    state.rows.reverse();
    expect(lis()).toEqual([r3, r2, r1]);
    expect(created()).toBe(3);
  });

  test("an item replaced by a new object gets a new row, still live", () => {
    const state = store({ rows: rows(1, 2) });
    const { root, created } = list(state);
    state.rows[1] = { id: 9, label: "new" };
    expect(html(root)).toBe("<ul><li>r1</li><li>new</li></ul>");
    expect(created()).toBe(3);
    state.rows[1]!.label = "edited";
    expect(html(root)).toBe("<ul><li>r1</li><li>edited</li></ul>");
  });

  test("rows inserted in the middle of a reorder are live", () => {
    const state = store({ rows: rows(1, 2, 3, 4) });
    const { root } = list(state);
    const [a, b, c, d] = unwrap(state.rows);
    state.rows = [d!, { id: 5, label: "r5" }, b!, a!, c!];
    expect(html(root)).toBe("<ul><li>r4</li><li>r5</li><li>r2</li><li>r1</li><li>r3</li></ul>");
    state.rows[1]!.label = "five";
    state.rows[0]!.label = "four";
    expect(html(root)).toBe("<ul><li>four</li><li>five</li><li>r2</li><li>r1</li><li>r3</li></ul>");
  });

  test("setting length truncates the list", () => {
    const state = store({ rows: rows(1, 2, 3) });
    const { root } = list(state);
    state.rows.length = 1;
    expect(html(root)).toBe("<ul><li>r1</li></ul>");
  });

  test("the same object in two lists: one change shows in both", () => {
    const shared = { id: 1, label: "s" };
    const state = store({ a: [shared], b: [shared] });
    const root = container();
    render(
      <p>
        <For each={() => state.a}>{(r: Row) => <i>{() => r.label}</i>}</For>
        <For each={() => state.b}>{(r: Row) => <b>{() => r.label}</b>}</For>
      </p>,
      root,
    );
    state.a[0]!.label = "t";
    expect(html(root)).toBe("<p><i>t</i><b>t</b></p>");
    expect(state.a[0]).toBe(state.b[0]);
  });

  test("For with `by` over a store array", () => {
    const state = store({ rows: rows(1, 2) });
    const root = container();
    render(
      <ul>
        <For each={() => state.rows} by={(r: Row) => r.id}>
          {(row) => <li>{() => row.value.label}</li>}
        </For>
      </ul>,
      root,
    );
    state.rows = [{ id: 2, label: "two" }, { id: 1, label: "one" }];
    expect(html(root)).toBe("<ul><li>two</li><li>one</li></ul>");
    state.rows[0]!.label = "TWO";
    expect(html(root)).toBe("<ul><li>TWO</li><li>one</li></ul>");
  });

  test("a replaced array: changes to the old one no longer notify", () => {
    const state = store({ list: [1, 2] });
    const old = state.list;
    let runs = 0;
    root(() => effect(() => void (runs++, state.list.length)));
    state.list = [5];
    expect(runs).toBe(2);
    old.push(3);
    expect(runs).toBe(2);
    state.list.push(6);
    expect(runs).toBe(3);
  });

  test("plain-object views: JSON, keys and spread carry no store internals", () => {
    const state = store({ a: 1, nested: { b: [1, 2] } });
    root(() => effect(() => void (state.a, state.nested.b.length)));
    expect(JSON.stringify(state)).toBe('{"a":1,"nested":{"b":[1,2]}}');
    expect(Object.keys(state)).toEqual(["a", "nested"]);
    const copy = { ...state.nested };
    expect(Object.getOwnPropertySymbols(copy)).toEqual([]);
    expect(copy.b).toBe(state.nested.b);
  });

  test("cycles: an object that holds itself", () => {
    const state = store<{ self?: any; n: number }>({ n: 1 });
    state.self = state;
    expect(unwrap(state).self).toBe(unwrap(state));
    expect(state.self.self.n).toBe(1);
    let seen = 0;
    root(() => effect(() => void (seen = state.self.n)));
    state.n = 2;
    expect(seen).toBe(2);
  });

  test("a store passed to store() again is the same store", () => {
    const raw = { x: { y: 1 } };
    const a = store(raw);
    expect(store(a)).toBe(a);
    expect(store(raw)).toBe(a);
    expect(store({ inner: raw.x }).inner).toBe(a.x);
  });

  test("a memo over nested fields follows deep changes", () => {
    const state = store({ todos: [{ done: false }, { done: true }] });
    const left = root(() => memo(() => state.todos.filter((t) => !t.done).length));
    expect(left.value).toBe(1);
    state.todos[1]!.done = false;
    expect(left.value).toBe(2);
    state.todos.push({ done: false });
    expect(left.value).toBe(3);
    state.todos.splice(0, 1);
    expect(left.value).toBe(2);
  });

  test("writing a sparse index", () => {
    const state = store({ list: [1] as number[] });
    let len = 0;
    root(() => effect(() => void (len = state.list.length)));
    state.list[3] = 4;
    expect(len).toBe(4);
    expect(unwrap(state.list)).toEqual([1, undefined, undefined, 4] as number[]);
  });

  test("a branch over a store field", () => {
    const state = store({ user: null as { name: string } | null });
    const root = container();
    render(
      <div>
        {() => { const v = (state.user); return v ? ((u: { name: string }) => <b>{() => u.name}</b>)(v) : "none"; }}
      </div>,
      root,
    );
    expect(html(root)).toBe("<div>none</div>");
    state.user = { name: "a" };
    expect(html(root)).toBe("<div><b>a</b></div>");
    state.user!.name = "b";
    expect(html(root)).toBe("<div><b>b</b></div>");
    state.user = null;
    expect(html(root)).toBe("<div>none</div>");
  });
});

describe("randomized", () => {
  const rng = (seed: number) => (k: number) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * k);

  test("a store list under random mutations matches a plain model, rows kept and live", () => {
    interface Item { id: number; label: string }
    const state = store({ items: [] as Item[] });
    const root = container();
    const made = new Map<number, number>();
    render(
      <ul>
        <For each={() => state.items}>
          {(it: Item, i: { value: number }) => {
            made.set(it.id, (made.get(it.id) ?? 0) + 1);
            return <li>{() => `${i.value}:${it.id}:${it.label}`}</li>;
          }}
        </For>
      </ul>,
      root,
    );
    const texts = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1).map((n: any) => n.textContent);
    const rand = rng(11);
    let model: Item[] = [];
    let id = 0;
    for (let round = 0; round < 500; round++) {
      const items = state.items;
      const op = rand(8);
      batch(() => {
        if (op === 0) {
          const n = 1 + rand(4);
          const add = Array.from({ length: n }, () => ({ id: id++, label: "x" }));
          items.push(...add);
          model.push(...add.map((a) => ({ ...a })));
        } else if (op === 1 && model.length) {
          const at = rand(model.length);
          const del = 1 + rand(3);
          items.splice(at, del);
          model.splice(at, del);
        } else if (op === 2) {
          const at = rand(model.length + 1);
          const it = { id: id++, label: "y" };
          items.splice(at, 0, it);
          model.splice(at, 0, { ...it });
        } else if (op === 3 && model.length > 1) {
          const a = rand(model.length);
          const b = rand(model.length);
          const t = items[a]!;
          items[a] = items[b]!;
          items[b] = t;
          [model[a], model[b]] = [model[b]!, model[a]!];
        } else if (op === 4) {
          items.reverse();
          model.reverse();
        } else if (op === 5 && model.length) {
          const at = rand(model.length);
          const label = `l${round}`;
          items[at]!.label = label;
          model[at]!.label = label;
        } else if (op === 6) {
          // a reshuffled copy, assigned whole: the same objects in a new order
          const order = model.map((_, i) => i).sort(() => rand(3) - 1);
          const raw = unwrap(items);
          state.items = order.map((i) => raw[i]!);
          model = order.map((i) => model[i]!);
        } else {
          items.sort((x, y) => (x.label < y.label ? -1 : x.label > y.label ? 1 : x.id - y.id));
          model.sort((x, y) => (x.label < y.label ? -1 : x.label > y.label ? 1 : x.id - y.id));
        }
      });
      expect(texts()).toEqual(model.map((m, i) => `${i}:${m.id}:${m.label}`));
    }
    // every id made its row once: moves never recreated a row (ids are never re-added)
    for (const count of made.values()) expect(count).toBe(1);
  });

  test("random memo graphs agree with recomputing from scratch", () => {
    const rand = rng(5);
    for (let graph = 0; graph < 20; graph++) {
      const inputs = Array.from({ length: 4 }, (_, i) => signal(i));
      // each node: an op over 1-3 earlier nodes (inputs first), sometimes conditional
      type Node = { deps: number[]; cond: boolean };
      const spec: Node[] = [];
      const total = 4 + 12;
      for (let i = 4; i < total; i++) {
        const deps = Array.from({ length: 1 + rand(3) }, () => rand(i));
        spec.push({ deps, cond: rand(3) === 0 });
      }
      const evalNode = (get: (j: number) => number, n: Node) =>
        n.cond ? (get(n.deps[0]!) % 2 === 0 ? get(n.deps[1] ?? n.deps[0]!) : 7) : n.deps.reduce((a, d) => a + get(d), 1);
      const plain = (): number[] => {
        const v: number[] = inputs.map((s) => untrack(() => s.value));
        for (const n of spec) v.push(evalNode((j) => v[j]!, n));
        return v;
      };
      const nodes: { value: number }[] = [...inputs];
      root(() => {
        for (const n of spec) nodes.push(memo(() => evalNode((j) => nodes[j]!.value, n)));
      });
      const seen: number[] = [];
      root(() => effect(() => void (seen[0] = nodes[total - 1]!.value)));
      for (let step = 0; step < 40; step++) {
        if (rand(3) === 0)
          batch(() => {
            inputs[rand(4)]!.value = rand(10);
            inputs[rand(4)]!.value = rand(10);
          });
        else inputs[rand(4)]!.value = rand(10);
        const want = plain();
        expect(nodes.map((n) => n.value)).toEqual(want);
        expect(seen[0]).toBe(want[total - 1]!);
      }
    }
  });
});

describe("stores across features", () => {
  test("nested lists: rows of rows, both levels live", () => {
    const state = store({ groups: [{ name: "a", items: ["1"] }] });
    const root = container();
    render(
      <div>
        <For each={() => state.groups}>
          {(g: { name: string; items: string[] }) => (
            <section>
              <h2>{() => g.name}</h2>
              <For each={() => g.items}>{(it: string) => <i>{it}</i>}</For>
            </section>
          )}
        </For>
      </div>,
      root,
    );
    state.groups[0]!.items.push("2");
    state.groups.push({ name: "b", items: [] });
    state.groups[1]!.items.unshift("3");
    state.groups[0]!.name = "A";
    expect(html(root)).toBe("<div><section><h2>A</h2><i>1</i><i>2</i></section><section><h2>b</h2><i>3</i></section></div>");
  });

  test("a row's effects and cleanups end with its row", () => {
    const state = store({ rows: [{ v: 1 }, { v: 2 }] });
    const seen: number[] = [];
    let cleaned = 0;
    const root = container();
    render(
      <ul>
        <For each={() => state.rows}>
          {(r: { v: number }) => {
            effect(() => void seen.push(r.v));
            onCleanup(() => cleaned++);
            return <li />;
          }}
        </For>
      </ul>,
      root,
    );
    const gone = state.rows[0]!;
    state.rows.shift();
    expect(cleaned).toBe(1);
    const before = seen.length;
    gone.v = 100;
    expect(seen.length).toBe(before);
    state.rows[0]!.v = 3;
    expect(seen[seen.length - 1]).toBe(3);
  });

  test("a selector over a store field marks one row", () => {
    const state = store({ rows: [{ id: 1 }, { id: 2 }, { id: 3 }], selected: 0 });
    const is = root(() => selector(() => state.selected));
    const el = container();
    render(
      <ul>
        <For each={() => state.rows}>{(r: { id: number }) => <li class={() => (is(r.id) ? "on" : "")} />}</For>
      </ul>,
      el,
    );
    state.selected = 2;
    expect(html(el)).toBe('<ul><li></li><li class="on"></li><li></li></ul>');
    state.rows.splice(1, 1);
    state.selected = 3;
    expect(html(el)).toBe('<ul><li></li><li class="on"></li></ul>');
  });

  test("writes from an effect, batched, reach the DOM once settled", () => {
    const state = store({ a: 1, b: 0 });
    const el = container();
    root(() =>
      effect(() => {
        const a = state.a;
        batch(() => {
          state.b = a * 2;
        });
      }),
    );
    render(<p>{() => `${state.a}/${state.b}`}</p>, el);
    state.a = 5;
    expect(html(el)).toBe("<p>5/10</p>");
  });
});

const compiled = process.env.FK_COMPILE !== "0";

describe.skipIf(!compiled)("stores, compiled", () => {
  interface Row { id: number; label: string }

  test("a store item through props, and destructured, stays live", () => {
    const state = store({ rows: [{ id: 1, label: "a" }] as Row[] });
    const ByProps = (props: { row: Row }) => <b>{props.row.label}</b>;
    const Destructured = ({ row }: { row: Row }) => <i>{row.label}</i>;
    const root = container();
    render(
      <p>
        <For each={state.rows}>
          {(row) => (
            <>
              <ByProps row={row} />
              <Destructured row={row} />
            </>
          )}
        </For>
      </p>,
      root,
    );
    state.rows[0]!.label = "b";
    expect(html(root)).toBe("<p><b>b</b><i>b</i></p>");
  });

  test("a store field shown as text and read in a class", () => {
    const s = store({ n: 1, on: false });
    const root = container();
    render(<p class={s.on ? "on" : "off"}>{s.n}</p>, root);
    s.n = 2;
    s.on = true;
    expect(html(root)).toBe('<p class="on">2</p>');
    s.n = 0;
    expect(html(root)).toBe('<p class="on">0</p>');
  });

  test("a spread of a store object stays live", () => {
    const attrs = store({ title: "x", id: "a" });
    const root = container();
    render(<div {...attrs} />, root);
    attrs.title = "y";
    const el = root.firstChild as Element;
    expect(el.getAttribute("title")).toBe("y");
    expect(el.getAttribute("id")).toBe("a");
  });

  test("a store spread on a component, and through ...rest, stays live", () => {
    const attrs = store({ title: "x", label: "a" });
    const Inner = ({ label, ...rest }: { label: string; title: string }) => <b {...rest}>{label}</b>;
    const root = container();
    render(<Inner {...attrs} />, root);
    attrs.title = "y";
    attrs.label = "b";
    expect(html(root)).toBe('<b title="y">b</b>');
  });

  test("a store text inside a branch branch: dropped with the branch", () => {
    const s = store({ show: true, label: "a" });
    const root = container();
    render(
      <div>
        {() => (s.show ? <>
          <b>{s.label}</b>
        </> : null)}
      </div>,
      root,
    );
    const b = (root.firstChild as any).firstElementChild!;
    s.show = false;
    s.label = "zzz";
    expect(b.textContent).toBe("a");
    s.show = true;
    expect(html(root)).toBe("<div><b>zzz</b></div>");
  });

  test("a store field that holds a number, then undefined, then text", () => {
    const s = store<{ v: any }>({ v: 1 });
    const root = container();
    render(<p>{s.v}</p>, root);
    s.v = undefined;
    expect(html(root)).toBe("<p></p>");
    s.v = "t";
    expect(html(root)).toBe("<p>t</p>");
    s.v = 0;
    expect(html(root)).toBe("<p>0</p>");
  });

  test("an ErrorBoundary around rows of a store list", () => {
    const state = store({ rows: [{ ok: true, label: "a" }] });
    const Row = (p: { row: { ok: boolean; label: string } }) => {
      if (!p.row.ok) throw new Error("bad");
      return <li>{p.row.label}</li>;
    };
    const root = container();
    render(
      <ul>
        <ErrorBoundary fallback={<li>err</li>}>
          <For each={state.rows}>{(row) => <Row row={row} />}</For>
        </ErrorBoundary>
      </ul>,
      root,
    );
    state.rows.push({ ok: false, label: "b" });
    expect(html(root)).toBe("<ul><li>err</li></ul>");
  });
});

describe("review findings", () => {
  test("lastIndexOf with no start searches from the end", () => {
    const s = store({ a: [1, 2, 1] });
    expect(s.a.lastIndexOf(1)).toBe(2);
    expect(s.a.lastIndexOf(1, 1)).toBe(0);
    expect(s.a.indexOf(1, 1)).toBe(2);
    expect(s.a.includes(2)).toBe(true);
  });

  test("getters and setters of a store object go through the store", () => {
    const s = store({
      first: "a",
      get upper() {
        return this.first.toUpperCase();
      },
      set upper(v: string) {
        this.first = v.toLowerCase();
      },
    });
    let seen = "";
    root(() => effect(() => void (seen = s.upper)));
    s.first = "b";
    expect(seen).toBe("B");
    s.upper = "C";
    expect(s.first).toBe("c");
    expect(seen).toBe("C");
  });

  test("a setter defined after a write still goes through the store", () => {
    const s = store<{ first: string; upper?: string }>({ first: "a" });
    s.first = "b"; // a plain object so far: plain writes
    Object.defineProperty(s, "upper", {
      get(this: { first: string }) {
        return this.first.toUpperCase();
      },
      set(this: { first: string }, v: string) {
        this.first = v.toLowerCase();
      },
      configurable: true,
    });
    let seen = "";
    root(() => effect(() => void (seen = s.first)));
    s.upper = "C";
    expect(seen).toBe("c");
    expect(s.upper).toBe("C");
  });

  test("a selector read right after its source is written sees the new value", () => {
    const sel = signal(1);
    const is = root(() => selector(sel));
    batch(() => {
      sel.value = 2;
      expect(is(2)).toBe(true);
      expect(is(1)).toBe(false);
    });
    expect(is(2)).toBe(true);
  });

  test("'in' follows keys added and removed with the value undefined", () => {
    const s = store<Record<string, unknown>>({ gone: undefined });
    let has = false;
    let hasGone = true;
    root(() => {
      effect(() => void (has = "k" in s));
      effect(() => void (hasGone = "gone" in s));
    });
    s.k = undefined;
    expect(has).toBe(true);
    delete s.gone;
    expect(hasGone).toBe(false);
  });

  test("a memo that threw runs again on its next read", () => {
    let fail = true;
    let runs = 0;
    const m = root(() =>
      memo(() => {
        runs++;
        if (fail) throw new Error("no");
        return 1;
      }),
    );
    expect(() => m.value).toThrow("no");
    expect(() => m.value).toThrow("no");
    fail = false;
    expect(m.value).toBe(1);
    expect(runs).toBe(3);
  });

  test("an effect over a memo that threw runs again when the memo's source changes", () => {
    const n = signal(1);
    const m = root(() =>
      memo(() => {
        if (n.value === 2) throw new Error("two");
        return n.value;
      }),
    );
    const seen: number[] = [];
    root(() => effect(() => void seen.push(m.value)));
    expect(() => (n.value = 2)).toThrow("two");
    n.value = 3;
    expect(seen).toEqual([1, 3]);
  });

  test("through a chain of memos, an error does not leave the chain stuck", () => {
    const n = signal(1);
    const m1 = root(() =>
      memo(() => {
        if (n.value === 2) throw new Error("two");
        return n.value;
      }),
    );
    const m2 = root(() => memo(() => m1.value + 100));
    const seen: number[] = [];
    root(() => effect(() => void seen.push(m2.value)));
    expect(() => (n.value = 2)).toThrow("two");
    expect(() => m2.value).toThrow("two");
    n.value = 3;
    expect(seen).toEqual([101, 103]);
    expect(m2.value).toBe(103);
  });

  test("sealed and non-extensible objects are kept as they are", () => {
    const sealed = Object.seal({ b: 1 });
    const closed = Object.preventExtensions({ c: 2 });
    const s = store({ a: sealed, d: closed });
    expect(s.a.b).toBe(1);
    expect(s.d.c).toBe(2);
    expect(s.a).toBe(sealed);
  });

  test("refetch after the owner is disposed loads nothing", () => {
    let calls = 0;
    let r!: { refetch(): void; value: unknown };
    root((dispose) => {
      r = resource(() => (calls++, 1));
      dispose();
    });
    r.refetch();
    expect(calls).toBe(1);
  });
});

// The compiler writes JSX text and attribute strings into template HTML and
// JS strings; they must read as Bun's JSX reads them (both modes run these).
describe("JSX text and character references", () => {
  const T = (p: { title: string; children?: Children }) => <i title={p.title}>{p.children}</i>;
  const text = (jsx: unknown) => {
    const root = container();
    render(jsx, root);
    return root.textContent;
  };
  const title = (jsx: unknown) => {
    const root = container();
    render(jsx, root);
    return root.querySelector("[title]")?.getAttribute("title") ?? null;
  };

  test("named, decimal and hex references decode in text and attributes", () => {
    expect(text(<p>&rarr;&hellip;&#60;&#x3C;&nbsp;</p>)).toBe("→…<< ");
    expect(title(<p title="a &amp; b &rarr;">x</p>)).toBe("a & b →");
  });

  test("what JSX does not decode stays as written (HTML would decode it)", () => {
    expect(text(<p>&copy 2024</p>)).toBe("&copy 2024");
    expect(text(<p>?a=1&notify=1</p>)).toBe("?a=1&notify=1");
    expect(text(<p>a &lt b</p>)).toBe("a &lt b");
    expect(text(<p>&check;</p>)).toBe("&check;");
    expect(title(<p title="&copy 2024">x</p>)).toBe("&copy 2024");
  });

  test("references decode in component children and props, text tags, fragments and around expressions", () => {
    expect(text(<div><T title="t">a &amp; b</T></div>)).toBe("a & b");
    expect(title(<div><T title="a &amp; b">x</T></div>)).toBe("a & b");
    expect(text(<textarea>a &amp; b &lt;</textarea>)).toBe("a & b <");
    expect(text(<div><>a &amp; b</></div>)).toBe("a & b");
    expect(text(<p>a &amp; {1} &rarr; b</p>)).toBe("a & 1 → b");
  });

  test("whitespace rules apply to the raw text, then references decode", () => {
    expect(
      text(
        <p>
          x &#32;
          y
        </p>,
      ),
    ).toBe("x   y");
  });
});

describe("update loops", () => {
  test("an effect that writes what it reads stops with an error instead of hanging", () => {
    const s = signal(0);
    let runs = 0;
    // (from its first run: it runs again as on any other, #29)
    expect(() => root(() => effect(() => void (runs++, (s.value = s.value + 1))))).toThrow(/writes a signal it reads/);
    expect(runs).toBeLessThan(2_000_000);
  });

  test("two effects that update each other stop too", () => {
    const a = signal(0);
    const b = signal(0);
    root(() => {
      effect(() => void (b.value = a.value + 1));
      effect(() => void (a.value = b.value + 1));
    });
    expect(() => (a.value = -1)).toThrow(/writes a signal it reads/);
  });

  test("after a loop stops, the next change runs what was left again", () => {
    const s = signal(0);
    const other = signal("x");
    let seen = "";
    let looping = false;
    root(() => {
      effect(() => void (s.value, looping && (s.value = s.value + 1)));
      effect(() => void (seen = other.value));
    });
    looping = true;
    expect(() => (s.value = 50)).toThrow(/writes a signal it reads/);
    looping = false;
    s.value = 0;
    other.value = "y";
    expect(seen).toBe("y");
  });

  test("a large update in one flush is not a loop", () => {
    const s = signal(0);
    let runs = 0;
    root(() => {
      for (let i = 0; i < 200_000; i++) effect(() => void (s.value, runs++));
    });
    runs = 0;
    s.value = 1;
    expect(runs).toBe(200_000);
  });
});

describe("event delegation", () => {
  test("an event fired while a module runs, right after its render, reaches the handler", () => {
    // a fresh process: no other module has set up delegation yet
    const r = Bun.spawnSync([process.execPath, "--preload", "./test/preload.ts", "test/fixtures/sync-event.tsx"], {
      cwd: `${import.meta.dir}/..`,
      env: process.env,
    });
    expect(r.stdout.toString().trim()).toBe('["click"]');
  });
});

describe("destructured prop defaults", () => {
  test("a default is evaluated once, as in JavaScript: the same object, one call", () => {
    let made = 0;
    const fresh = () => (made++, { x: 0 });
    const Mutate = ({ opts = {} as { x?: number } }: { opts?: { x?: number } }) => {
      opts.x = 1;
      return <p>{String(opts.x)}</p>;
    };
    const Same = ({ o = fresh() }: { o?: { x: number } }) => {
      const first = o;
      return <p>{String(first === o)}{o.x}{o.x}</p>;
    };
    const a = container();
    render(<div><Mutate /></div>, a);
    expect(a.textContent).toBe("1");
    const b = container();
    render(<div><Same /></div>, b);
    expect(b.textContent).toBe("true00");
    expect(made).toBe(1);
  });

  test("a default applies to undefined only, and not when the prop is given", () => {
    let made = 0;
    const id = () => `id${++made}`;
    const Field = ({ n = 5, name = id() }: { n?: number | null; name?: string }) => <p>{String(n)}:{name}</p>;
    const root = container();
    render(<div><Field n={null} name="k" /><Field n={undefined} /></div>, root);
    expect(root.textContent).toBe("null:k5:id1");
    expect(made).toBe(1);
  });
});

describe("select value", () => {
  const value = (root: Element) => (root.firstChild as HTMLSelectElement).value;

  test("set before its options exist: static options, a list, options that load later", () => {
    const a = container();
    render(<select value="b"><option value="a">a</option><option value="b">b</option></select>, a);
    expect(value(a)).toBe("b");
    const b = container();
    render(<select value="b"><For each={["a", "b", "c"]}>{(o) => <option value={o}>{o}</option>}</For></select>, b);
    expect(value(b)).toBe("b");
    const late = signal<string[]>([]);
    const c = container();
    render(<select value="c"><For each={late}>{(o) => <option value={o}>{o}</option>}</For></select>, c);
    expect(value(c)).toBe("");
    late.value = ["a", "b", "c"];
    expect(value(c)).toBe("c");
  });

  test("static options whose text is not their value, the value live (#1)", () => {
    const v = signal("b");
    const root = container();
    render(<select value={v.value}><option value="a">A</option><option value="b">B</option></select>, root);
    expect(value(root)).toBe("b");
    if (!compiled) return; // without the compiler, `v.value` is read once
    v.value = "a";
    expect(value(root)).toBe("a");
  });

  test("a value that goes back to none: the option of \"\" when there is one, else the first (#769)", () => {
    const v = signal<string | undefined>("b");
    const root = container();
    render(<div><select value={v}><option value="a">A</option><option value="b">B</option></select><select value={v}><option value="b">B</option><option value="">None</option></select></div>, root);
    const values = () => [...root.querySelectorAll("select")].map((el) => el.value);
    expect(values()).toEqual(["b", "b"]);
    v.value = undefined;
    expect(values()).toEqual(["a", ""]);
  });

  test("a value set while its option exists is not set again when options change (the user's choice stays)", () => {
    const opts = signal(["a", "b"]);
    const root = container();
    render(<select value="a"><For each={opts}>{(o) => <option value={o}>{o}</option>}</For></select>, root);
    (root.firstChild as HTMLSelectElement).value = "b"; // the user picks b
    fire(root.firstChild, "change");
    opts.value = ["a", "b", "c"];
    expect(value(root)).toBe("b");
  });

  test("options made again (new objects, same values): the value is set again, not the first option (#190)", () => {
    const v = signal("c");
    const opts = signal([{ id: "a" }, { id: "b" }, { id: "c" }]);
    const root = container();
    render(<select value={v.value}><For each={opts}>{(o) => <option value={o.id}>{o.id}</option>}</For></select>, root);
    expect(value(root)).toBe("c");
    opts.value = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(value(root)).toBe("c");
  });
});


describe("nested regions", () => {
  test("a branch at the start of a branch: content it adds later goes with the outer one", () => {
    const outer = signal(true);
    const inner = signal(false);
    const root = container();
    render(
      <div>
        {() => (outer.value ? <>
          {() => (inner.value ? <>
            <i>a</i>
          </> : null)}
        </> : null)}
      </div>,
      root,
    );
    inner.value = true;
    expect(html(root)).toBe("<div><i>a</i></div>");
    outer.value = false;
    expect(html(root)).toBe("<div></div>");
  });

  test("a branch at the start of a branch: content it removes does not break the outer one", () => {
    const outer = signal(true);
    const inner = signal(true);
    const root = container();
    render(
      <div>
        <p />
        {() => (outer.value ? <>
          {() => (inner.value ? <>
            <i>a</i>
          </> : null)}
          <b />
        </> : null)}
        <p />
      </div>,
      root,
    );
    inner.value = false;
    outer.value = false;
    expect(html(root)).toBe("<div><p></p><p></p></div>");
    outer.value = true;
    inner.value = true;
    expect(html(root)).toBe("<div><p></p><i>a</i><b></b><p></p></div>");
  });

  test("a list at the start of a branch loses its first row, then the branch hides", () => {
    const show = signal(true);
    const items = signal([1, 2, 3]);
    const root = container();
    render(
      <div>
        {() => (show.value ? <>
          <For each={items}>{(n) => <i>{n}</i>}</For>
        </> : null)}
      </div>,
      root,
    );
    items.value = [2, 3];
    show.value = false;
    expect(html(root)).toBe("<div></div>");
  });

  test("a list's fallback that starts with a region", () => {
    const items = signal<number[]>([]);
    const note = signal(false);
    const root = container();
    render(
      <ul>
        <For each={items} fallback={() => (note.value ? <>empty</> : null)}>
          {(n) => <li>{n}</li>}
        </For>
      </ul>,
      root,
    );
    note.value = true;
    expect(html(root)).toBe("<ul>empty</ul>");
    items.value = [1];
    expect(html(root)).toBe("<ul><li>1</li></ul>");
  });
});

test("a branch around a long list clears every row (one Range call)", () => {
  const show = signal(true);
  const items = signal(Array.from({ length: 20 }, (_, i) => i));
  const root = container();
  render(
    <div>
      <p />
      {() => (show.value ? <>
        <For each={items}>{(n) => <i>{n}</i>}</For>
      </> : null)}
      <p />
    </div>,
    root,
  );
  show.value = false;
  expect(html(root)).toBe("<div><p></p><p></p></div>");
  show.value = true;
  expect((root.firstChild as any).childNodes.filter((n: any) => n.nodeType === 1).length).toBe(22);
});

describe("heads: content that begins with a region or a list", () => {
  test("rows that begin with a branch, toggled, then moved and removed", () => {
    const on = signal(false);
    const items = signal([1, 2, 3]);
    const root = container();
    render(
      <ul>
        <For each={items}>
          {(i: number) => [
            () => (on.value ? <>
              <i>{i}</i>
            </> : null),
            <b>{i}</b>,
          ]}
        </For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><b>1</b><b>2</b><b>3</b></ul>");
    on.value = true;
    items.value = [3, 1, 2];
    expect(html(root)).toBe("<ul><i>3</i><b>3</b><i>1</i><b>1</b><i>2</i><b>2</b></ul>");
    on.value = false;
    items.value = [2];
    expect(html(root)).toBe("<ul><b>2</b></ul>");
    on.value = true;
    items.value = [];
    expect(html(root)).toBe("<ul></ul>");
  });

  test("a list at the start of a branch gets a new first row, then the branch hides", () => {
    const show = signal(true);
    const items = signal([2, 3]);
    const root = container();
    render(
      <div>
        <p />
        {() => (show.value ? <>
          <For each={items}>{(n: number) => <i>{n}</i>}</For>
          <b />
        </> : null)}
        <p />
      </div>,
      root,
    );
    items.value = [1, 2, 3];
    items.value = [0, 3, 1];
    show.value = false;
    expect(html(root)).toBe("<div><p></p><p></p></div>");
    show.value = true;
    expect(html(root)).toBe("<div><p></p><i>0</i><i>3</i><i>1</i><b></b><p></p></div>");
  });

  test("a list at the start of a branch, its first row beginning with a branch that opens later", () => {
    const show = signal(true);
    const open = signal(false);
    const items = signal([1, 2]);
    const root = container();
    render(
      <div>
        {() => (show.value ? <>
          <For each={items}>
            {(n: number) => [
              () => (open.value ? <>
                <i>{n}</i>
              </> : null),
              <b>{n}</b>,
            ]}
          </For>
        </> : null)}
      </div>,
      root,
    );
    open.value = true;
    expect(html(root)).toBe("<div><i>1</i><b>1</b><i>2</i><b>2</b></div>");
    show.value = false;
    expect(html(root)).toBe("<div></div>");
  });

  test("nested lists: an inner list loses its first row, the outer rows move", () => {
    const a = signal([1, 2]);
    const b = signal([3, 4]);
    const outer = signal([a, b]);
    const root = container();
    render(
      <div>
        <For each={outer}>{(l: typeof a) => <For each={l}>{(n: number) => <i>{n}</i>}</For>}</For>
      </div>,
      root,
    );
    a.value = [2];
    b.value = [5, 3, 4];
    outer.value = [b, a];
    expect(html(root)).toBe("<div><i>5</i><i>3</i><i>4</i><i>2</i></div>");
    outer.value = [a];
    expect(html(root)).toBe("<div><i>2</i></div>");
    a.value = [];
    outer.value = [b, a];
    expect(html(root)).toBe("<div><i>5</i><i>3</i><i>4</i></div>");
  });

  test("rows that render nothing, or only a Portal, keep their place", () => {
    const target = container();
    const items = signal([1, 2, 3]);
    const root = container();
    render(
      <div>
        <For each={items}>
          {(n: number) =>
            n === 2 ? (
              <Portal mount={target}>
                <p>{n}</p>
              </Portal>
            ) : n === 3 ? null : (
              <i>{n}</i>
            )
          }
        </For>
      </div>,
      root,
    );
    items.value = [3, 2, 1];
    expect(html(root)).toBe("<div><i>1</i></div>");
    items.value = [1, 4];
    expect(html(root)).toBe("<div><i>1</i><i>4</i></div>");
    expect(html(target)).toBe("");
  });

  test("a list's fallback at the start of a branch", () => {
    const show = signal(true);
    const items = signal<number[]>([]);
    const root = container();
    render(
      <div>
        {() => (show.value ? <>
          <For each={items} fallback={<p>empty</p>}>
            {(n: number) => <i>{n}</i>}
          </For>
        </> : null)}
      </div>,
      root,
    );
    items.value = [1];
    items.value = [];
    show.value = false;
    expect(html(root)).toBe("<div></div>");
    show.value = true;
    expect(html(root)).toBe("<div><p>empty</p></div>");
  });

  test("an ErrorBoundary, a Provider and a Suspense at the start of a branch", () => {
    const show = signal(true);
    const inner = signal(false);
    const Ctx = context(0);
    const root = container();
    render(
      <div>
        {() => (show.value ? <>
          <ErrorBoundary fallback="x">
            {() => (inner.value ? <>
              <i>e</i>
            </> : null)}
          </ErrorBoundary>
          <Ctx value={1}>
            {() => (inner.value ? <>
              <b>p</b>
            </> : null)}
          </Ctx>
          <Suspense>
            {() => (inner.value ? <>
              <u>s</u>
            </> : null)}
          </Suspense>
        </> : null)}
      </div>,
      root,
    );
    inner.value = true;
    expect(html(root)).toBe("<div><i>e</i><b>p</b><u>s</u></div>");
    show.value = false;
    expect(html(root)).toBe("<div></div>");
  });

  test("a region switching between text, nothing and elements, at the start of another", () => {
    const outer = signal(true);
    const v = signal<any>("t");
    const root = container();
    render(
      <div>
        {() => (outer.value ? <>
          {() => v.value}
          <b />
        </> : null)}
      </div>,
      root,
    );
    v.value = null;
    v.value = <i>x</i>;
    v.value = "u";
    v.value = [<i>1</i>, <i>2</i>];
    outer.value = false;
    expect(html(root)).toBe("<div></div>");
  });
});

describe("tails: content that ends with a region or a list", () => {
  test("clearing many nodes between a few text regions keeps those regions, live", () => {
    const a = signal<string | null>(null);
    const show = signal(true);
    const z = signal("z");
    const root = container();
    render(
      <div>
        {() => a.value}
        {() => (show.value ? Array.from({ length: 20 }, (_, i) => <b>{i}</b>) : null)}
        {() => z.value}
      </div>,
      root,
    );
    const div = root.firstChild!;
    const [first, last] = [div.firstChild, div.lastChild];
    show.value = false;
    expect(html(root)).toBe("<div>z</div>");
    expect(div.firstChild).toBe(first);
    expect(div.lastChild).toBe(last);
    a.value = "a";
    z.value = "y";
    show.value = true;
    expect(html(root)).toBe(`<div>a${Array.from({ length: 20 }, (_, i) => `<b>${i}</b>`).join("")}y</div>`);
  });

  test("clearing many nodes next to an element leaves the element in place", () => {
    const show = signal(true);
    const root = container();
    render(
      <div>
        <span />
        {() => (show.value ? Array.from({ length: 20 }, (_, i) => <b>{i}</b>) : null)}
      </div>,
      root,
    );
    const span = root.firstChild!.firstChild;
    show.value = false;
    expect(html(root)).toBe("<div><span></span></div>");
    expect(root.firstChild!.firstChild).toBe(span);
  });

  test("an empty region that gets content keeps its empty text once, not one per change", () => {
    const on = signal(false);
    const items = signal([1, 2]);
    const root = container();
    render(<div>{() => items.value.map((i) => [<b>{i}</b>, () => (on.value ? <i>{i}</i> : null)])}</div>, root);
    const div = root.firstChild!;
    const n = div.childNodes.length;
    for (let k = 0; k < 5; k++) {
      on.value = true;
      expect(html(root)).toBe("<div><b>1</b><i>1</i><b>2</b><i>2</i></div>");
      on.value = false;
      expect(html(root)).toBe("<div><b>1</b><b>2</b></div>");
    }
    expect(div.childNodes.length).toBe(n);
  });

  test("an empty region whose content throws keeps its nodes inside the ErrorBoundary", () => {
    const on = signal(false);
    const Bad = () => {
      throw new Error("bad");
    };
    const root = container();
    render(
      <div>
        <ErrorBoundary fallback={(e: Error) => <p>{e.message}</p>}>
          {() => (on.value ? [<b>x</b>, <Bad />] : null)}
        </ErrorBoundary>
        <u>after</u>
      </div>,
      root,
    );
    on.value = true;
    expect(html(root)).toBe("<div><p>bad</p><u>after</u></div>");
    expect(root.firstChild!.childNodes.length).toBe(2);
  });

  test("rows that end with a branch of several nodes, toggled, then moved and removed", () => {
    const on = signal(false);
    const items = signal([1, 2, 3]);
    const root = container();
    render(
      <ul>
        <For each={items}>
          {(i: number) => [
            <b>{i}</b>,
            () => (on.value ? <>
              <i>{i}</i>
              <u>{i}</u>
            </> : null),
          ]}
        </For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><b>1</b><b>2</b><b>3</b></ul>");
    on.value = true;
    items.value = [3, 1, 2];
    expect(html(root)).toBe("<ul><b>3</b><i>3</i><u>3</u><b>1</b><i>1</i><u>1</u><b>2</b><i>2</i><u>2</u></ul>");
    items.value = [2, 1, 3];
    expect(html(root)).toBe("<ul><b>2</b><i>2</i><u>2</u><b>1</b><i>1</i><u>1</u><b>3</b><i>3</i><u>3</u></ul>");
    items.value = [1];
    expect(html(root)).toBe("<ul><b>1</b><i>1</i><u>1</u></ul>");
    on.value = false;
    items.value = [];
    expect(html(root)).toBe("<ul></ul>");
  });

  test("Index rows that end with a region, swapped", () => {
    const items = signal(["a", "bb", "c"]);
    const root = container();
    render(
      <div>
        <For by="index" each={items}>{(s) => [<b>{() => s.value}</b>, () => (s.value.length > 1 ? [<i>1</i>, <i>2</i>] : null)]}</For>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><b>a</b><b>bb</b><i>1</i><i>2</i><b>c</b></div>");
    items.value = ["cc", "bb", "a"];
    expect(html(root)).toBe("<div><b>cc</b><i>1</i><i>2</i><b>bb</b><i>1</i><i>2</i><b>a</b></div>");
    items.value = ["cc"];
    expect(html(root)).toBe("<div><b>cc</b><i>1</i><i>2</i></div>");
  });

  test("a branch that ends with a branch, among siblings: every combination", () => {
    const a = signal(true);
    const b = signal(false);
    const root = container();
    render(
      <div>
        <p />
        {() => (a.value ? <>
          <b />
          {() => (b.value ? <>
            <i />
            <i />
          </> : null)}
        </> : null)}
        <p />
      </div>,
      root,
    );
    const states: [boolean, boolean, string][] = [
      [true, true, "<p></p><b></b><i></i><i></i><p></p>"],
      [false, true, "<p></p><p></p>"],
      [true, true, "<p></p><b></b><i></i><i></i><p></p>"],
      [true, false, "<p></p><b></b><p></p>"],
      [false, false, "<p></p><p></p>"],
      [true, false, "<p></p><b></b><p></p>"],
    ];
    for (const [x, y, out] of states) {
      a.value = x;
      b.value = y;
      expect(html(root)).toBe(`<div>${out}</div>`);
    }
  });

  test("a branch whose content ends with a list that grows, then the branch hides", () => {
    const show = signal(true);
    const items = signal([1]);
    const root = container();
    render(
      <div>
        {() => (show.value ? <>
          <b />
          <For each={items}>{(n: number) => <i>{n}</i>}</For>
        </> : null)}
        <p />
      </div>,
      root,
    );
    items.value = [1, 2, 3];
    show.value = false;
    expect(html(root)).toBe("<div><p></p></div>");
    items.value = [4];
    show.value = true;
    expect(html(root)).toBe("<div><b></b><i>4</i><p></p></div>");
  });

  test("a region showing nothing, text, an element, then nothing again keeps one node in its place", () => {
    const v = signal<unknown>(null);
    const root = container();
    render(
      <div>
        <p />
        {() => v.value}
        <p />
      </div>,
      root,
    );
    const div = root.firstChild!;
    expect(div.childNodes.length).toBe(3);
    v.value = "x";
    expect(html(root)).toBe("<div><p></p>x<p></p></div>");
    expect(div.childNodes.length).toBe(3);
    v.value = <b />;
    expect(html(root)).toBe("<div><p></p><b></b><p></p></div>");
    v.value = [<i />, <i />];
    expect(div.childNodes.length).toBe(4);
    v.value = false;
    expect(html(root)).toBe("<div><p></p><p></p></div>");
    expect(div.childNodes.length).toBe(3);
  });

  test("rows of Dynamic and Switch are one node each", () => {
    const which = signal(0);
    const items = signal([1, 2, 3]);
    const A = (p: { n: number }) => <i>{p.n}</i>;
    const root = container();
    render(
      <div>
        <For each={items}>{(n: number) => <Dynamic component={A} n={n} />}</For>
        <For each={items}>
          {(n: number) => (
            <Switch fallback={<u>{n}</u>}>
              <Match when={() => which.value === 0}>
                <b>{n}</b>
              </Match>
            </Switch>
          )}
        </For>
      </div>,
      root,
    );
    // the rows, and one end marker per list
    expect(root.firstChild!.childNodes.length).toBe(8);
    which.value = 1;
    expect(html(root)).toBe("<div><i>1</i><i>2</i><i>3</i><u>1</u><u>2</u><u>3</u></div>");
    items.value = [3, 1];
    expect(html(root)).toBe("<div><i>3</i><i>1</i><u>3</u><u>1</u></div>");
    expect(root.firstChild!.childNodes.length).toBe(6);
  });

  test("an error halfway through a region's new content leaves none of it behind", () => {
    const on = signal(false);
    const Boom = (): null => {
      throw new Error("boom");
    };
    const root = container();
    render(
      <div>
        <p />
        <ErrorBoundary fallback="caught">
          {() => (on.value ? <>
            <b />
            <Boom />
          </> : <s />)}
        </ErrorBoundary>
        <p />
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><p></p><s></s><p></p></div>");
    on.value = true;
    expect(html(root)).toBe("<div><p></p>caught<p></p></div>");
  });
});
