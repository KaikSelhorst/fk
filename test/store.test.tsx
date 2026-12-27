// Runs in both modes: the JSX reads stores through functions, so it is live
// with or without the compiler.
import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { batch, root, effect, For, memo, render, store, unwrap } from "fk";

const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

describe("store", () => {
  test("an object with a getter that gives a store's item: kept a getter, live (#321)", () => {
    const items = store([{ a: 1 }]);
    const s = store({
      get first() {
        return items[0];
      },
      // (before the field it reads)
      get u(): { a: number }[] {
        return this.user;
      },
      user: items,
    });
    expect(s.first).toBe(items[0]);
    expect(s.u).toBe(items);
    expect(unwrap(s).user).toBe(unwrap(items));
    const seen: unknown[] = [];
    root(() => effect(() => void seen.push(s.first?.a)));
    items[0]!.a = 2;
    items.shift();
    expect(seen).toEqual([1, 2, undefined]);
    const list = store<object[]>([]);
    list.push({ get first() { return items; } });
    expect((list[0] as { first: unknown }).first).toBe(items);
    // a store in a plain field is still its object in the raw data
    expect(unwrap(store({ in: { items } })).in.items).toBe(unwrap(items));
  });

  test("reads are tracked per property", () => {
    const s = store({ a: 1, b: 2 });
    let runsA = 0;
    let runsB = 0;
    root(() => {
      effect(() => void (runsA++, s.a));
      effect(() => void (runsB++, s.b));
    });
    s.a = 10;
    s.a = 10; // unchanged: nothing runs
    expect(runsA).toBe(2);
    expect(runsB).toBe(1);
  });

  test("reads outside a computation create no nodes", () => {
    const raw = { a: 1, nested: { b: 2 } };
    const s = store(raw);
    void s.a, s.nested.b;
    expect(Object.getOwnPropertySymbols(raw).map(String)).toEqual(["Symbol(fk.store.proxy)"]);
  });

  test("nested objects are stores too, with stable identity", () => {
    const s = store({ user: { name: "a" }, rows: [{ label: "x" }] });
    expect(s.user).toBe(s.user);
    let seen = "";
    root(() => effect(() => void (seen = s.rows[0]!.label)));
    s.rows[0]!.label = "y";
    expect(seen).toBe("y");
    // assigning a store keeps the plain object inside
    s.user = store({ name: "b" });
    expect(unwrap(s).user).toEqual({ name: "b" });
    expect(unwrap(unwrap(s).user)).toBe(unwrap(s).user);
  });

  test("array mutators notify once", () => {
    const s = store({ list: [1, 2] });
    const lengths: number[] = [];
    root(() => effect(() => void lengths.push(s.list.length)));
    s.list.push(3, 4, 5);
    expect(lengths).toEqual([2, 5]);
  });

  test("derived values follow array changes", () => {
    const s = store({ list: [1, 2, 3] });
    const sum = root(() => memo(() => s.list.reduce((a, b) => a + b, 0)));
    expect(sum.value).toBe(6);
    s.list.push(4);
    expect(sum.value).toBe(10);
    s.list[0] = 100;
    expect(sum.value).toBe(109);
    s.list.splice(1, 2);
    expect(sum.value).toBe(104);
  });

  test("searches work with store items and track the array", () => {
    const a = { id: 1 };
    const b = { id: 2 };
    const s = store({ list: [a, b] });
    const item = s.list[1]!; // a store view
    expect(s.list.indexOf(item)).toBe(1);
    expect(s.list.includes(b)).toBe(true);
    let index = -1;
    root(() => effect(() => void (index = s.list.indexOf(item))));
    s.list.unshift({ id: 0 });
    expect(index).toBe(2);
  });

  test("keys added and removed notify key iteration", () => {
    const s = store<Record<string, number>>({ a: 1 });
    let keys: string[] = [];
    root(() => effect(() => void (keys = Object.keys(s))));
    s.b = 2;
    expect(keys).toEqual(["a", "b"]);
    delete s.a;
    expect(keys).toEqual(["b"]);
  });

  test("a new key notifies its readers ('in' and reads of a missing key)", () => {
    const s = store<Record<string, number>>({});
    let has = false;
    let value: number | undefined;
    root(() => {
      effect(() => void (has = "x" in s));
      effect(() => void (value = s.x));
    });
    s.x = 1;
    expect(has).toBe(true);
    expect(value).toBe(1);
  });

  test("class instances, dates and frozen objects are kept as they are", () => {
    class P {
      n = 1;
    }
    const d = new Date(0);
    const f = Object.freeze({ a: 1 });
    const s = store({ p: new P(), d, f });
    expect(s.p).toBeInstanceOf(P);
    expect(s.d).toBe(d);
    expect(s.f).toBe(f);
  });
});

describe("store with lists", () => {
  test("an array made from the store's own items (filter, a spread, an item moved in): its rows kept, its raw data with no proxy in it", () => {
    const state = store({ todos: [{ text: "a", done: false, tags: ["x"] }, { text: "b", done: true, tags: [] as string[] }, { text: "c", done: false, tags: [] as string[] }] });
    const root = container();
    // (a getter: without the compiler, a prop is read once)
    render(() => <ul><For each={() => state.todos}>{(t) => <li>{t.text}</li>}</For></ul>, root);
    const rows = () => [...root.firstChild!.childNodes].filter((n) => n.nodeType === 1);
    const [a, , c] = rows();
    state.todos = state.todos.filter((t) => !t.done);
    const [a1, c1] = rows();
    expect(a1 === a && c1 === c).toBe(true);
    // a copy of an item, its nested array the store's: plain all the way down
    state.todos.push({ ...state.todos[0]!, text: "a2" });
    const plain = unwrap(state);
    expect(structuredClone(plain).todos.map((t) => t.text)).toEqual(["a", "c", "a2"]);
    expect(plain.todos[2]!.tags).toBe(plain.todos[0]!.tags);
    // a cycle in what is written: walked once
    const node: any = { name: "n" };
    node.self = node;
    node.kids = [node, { up: node }];
    const tree = store({ node: null as any });
    tree.node = node;
    expect(unwrap(tree).node.self).toBe(node);
  });

  interface Row { id: number; label: string }
  const setup = () => {
    const state = store({ rows: [] as Row[] });
    const root = container();
    let created = 0;
    render(
      <ul>
        <For each={() => state.rows}>{(row: Row) => (created++, <li>{() => row.label}</li>)}</For>
      </ul>,
      root,
    );
    const lis = () => [...(root.firstChild as any).childNodes].filter((n: any) => n.nodeType === 1);
    return { state, root, lis, created: () => created };
  };

  test("push, splice and in-place swaps update the DOM and keep rows", () => {
    const { state, root, lis, created } = setup();
    state.rows = [1, 2, 3].map((id) => ({ id, label: `r${id}` }));
    const [a, , c] = lis();
    state.rows.push({ id: 4, label: "r4" });
    expect(html(root)).toBe("<ul><li>r1</li><li>r2</li><li>r3</li><li>r4</li></ul>");
    state.rows.splice(1, 1);
    expect(lis().slice(0, 2)).toEqual([a, c]);
    // multi-step mutations belong in a batch (event handlers already are one)
    batch(() => {
      const rows = state.rows;
      const t = rows[0]!;
      rows[0] = rows[2]!;
      rows[2] = t;
    });
    expect(html(root)).toBe("<ul><li>r4</li><li>r3</li><li>r1</li></ul>");
    expect(lis()[2]).toBe(a);
    expect(created()).toBe(4);
  });

  test("changing a field updates only that row's text", () => {
    const { state, root, lis, created } = setup();
    state.rows = [1, 2, 3].map((id) => ({ id, label: `r${id}` }));
    const before = lis();
    state.rows[1]!.label = "changed";
    expect(html(root)).toBe("<ul><li>r1</li><li>changed</li><li>r3</li></ul>");
    expect(lis()).toEqual(before);
    expect(created()).toBe(3);
  });

  test("Index over a store array", () => {
    const state = store({ names: ["a", "b"] });
    const root = container();
    render(
      <ul>
        <For by="index" each={() => state.names}>{(name) => <li>{name}</li>}</For>
      </ul>,
      root,
    );
    state.names.push("c");
    state.names[0] = "A";
    expect(html(root)).toBe("<ul><li>A</li><li>b</li><li>c</li></ul>");
    state.names.pop();
    expect(html(root)).toBe("<ul><li>A</li><li>b</li></ul>");
  });

  test("Index over a store array of objects: rows get the items as the store gives them", () => {
    const state = store({ rows: [{ n: "a" }, { n: "b" }] });
    const root = container();
    render(
      <ul>
        <For by="index" each={() => state.rows}>{(row) => <li>{() => row.value.n}</li>}</For>
      </ul>,
      root,
    );
    state.rows[1]!.n = "B"; // the row's item is the store's: a write reaches it
    expect(html(root)).toBe("<ul><li>a</li><li>B</li></ul>");
    state.rows[0] = { n: "c" };
    state.rows.push({ n: "d" });
    state.rows[2]!.n = "D";
    expect(html(root)).toBe("<ul><li>c</li><li>B</li><li>D</li></ul>");
  });
});

const compiled = process.env.FK_COMPILE !== "0";

describe.skipIf(!compiled)("store text (compiled)", () => {
  test("{row.label} is a sink of the property: same node, written directly", () => {
    const s = store({ row: { label: "a", n: 1 } });
    const root = container();
    render(
      <p>
        {s.row.label}
        <b>{s.row.n}</b>
      </p>,
      root,
    );
    const t = root.firstChild!.firstChild;
    s.row.label = "b";
    s.row.n = 2;
    expect(html(root)).toBe("<p>b<b>2</b></p>");
    expect(root.firstChild!.firstChild).toBe(t);
  });

  test("a prop computed from a property is not the property, though their values are the same at first (#392)", () => {
    const s = store({ n: 50, on: false, row: { label: "a" } });
    const Bar = ({ percent }: { percent: number }) => <b>{percent}</b>;
    const Card = (p: { children?: any }) => <p>{p.children}</p>;
    const Row = ({ row }: { row: { label: string } }) => <i>{row.label}</i>;
    const root = container();
    render(
      <div>
        <Bar percent={Math.min(s.n, 100)} />
        <Card>{s.on && "ready"}</Card>
        <Row row={s.row} />
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><b>50</b><p></p><i>a</i></div>");
    s.n = 150;
    s.on = true;
    s.row.label = "b";
    expect(html(root)).toBe("<div><b>100</b><p>ready</p><i>b</i></div>");
  });

  test("a getter of another object is not the property it reads, though their values are the same at first (#400)", () => {
    const s = store({ n: 50, sub: { n: 50, get same() { return this.n; } } });
    const view = { get percent() { return Math.min(s.n, 100); }, get n() { return Math.min(s.n, 100); } };
    // what inherits from the store: its getter reads the store's property through itself
    const child = Object.create(s, { percent: { get(this: { n: number }) { return Math.min(this.n, 100); } } });
    class Half {
      get n() { return Math.min(s.sub.n, 100); }
    }
    const half = new Half();
    const root = container();
    render(
      <p>
        <b>{view.percent}</b>
        {view.n} {child.percent} {half.n} {s.sub.same} {s.n}
      </p>,
      root,
    );
    expect(html(root)).toBe("<p><b>50</b>50 50 50 50 50</p>");
    s.n = 150;
    s.sub.n = 160;
    expect(html(root)).toBe("<p><b>100</b>100 100 100 160 150</p>");
    s.n = 7;
    expect(html(root)).toBe("<p><b>7</b>7 7 100 160 7</p>");
  });

  test("a path that is not the property's value as is stays a binding", () => {
    const s = store({ label: "a" });
    const root = container();
    render(<p>{s.label || "x"}</p>, root);
    s.label = "";
    expect(html(root)).toBe("<p>x</p>");
    s.label = "c";
    expect(html(root)).toBe("<p>c</p>");
  });

  test("a property that stops holding text: a region takes over", () => {
    const s = store<{ v: any }>({ v: "t" });
    const root = container();
    render(<p>{s.v}</p>, root);
    s.v = ["x", "y"];
    expect(html(root)).toBe("<p>xy</p>");
    s.v = "back";
    expect(html(root)).toBe("<p>back</p>");
  });

  test("rows of a store list: removed rows stop being written", () => {
    const s = store({ rows: [{ label: "a" }, { label: "b" }] });
    const root = container();
    render(
      <ul>
        <For each={s.rows}>{(r) => <li>{r.label}</li>}</For>
      </ul>,
      root,
    );
    const gone = s.rows[0]!;
    const goneText = root.firstChild!.firstChild!.firstChild!;
    s.rows.shift();
    expect(html(root)).toBe("<ul><li>b</li></ul>");
    gone.label = "zzz"; // its row is disposed: its text node is no longer written
    expect(goneText.textContent).toBe("a");
    s.rows[0]!.label = "B";
    expect(html(root)).toBe("<ul><li>B</li></ul>");
  });
  test("an array's length as text updates as items come and go, from 0 too (#168)", () => {
    const items = store<number[]>([]);
    const root = container();
    render(<p>{() => items.length}</p>, root);
    items.push(1);
    items.push(2);
    expect(html(root)).toBe("<p>2</p>");
    items.length = 0;
    expect(html(root)).toBe("<p>0</p>");
    if (process.env.FK_COMPILE === "0") return;
    // as the compiler binds a member path
    const root2 = container();
    render(<p>{items.length}</p>, root2);
    items.push(3);
    expect(html(root2)).toBe("<p>1</p>");
  });
  test("items splice() removes are the store's, as pop()'s and shift()'s: a write to one is seen (#172)", () => {
    const list = store([{ done: false }, { done: false }]);
    const [x] = list.splice(0, 1);
    list.push(x!);
    let seen: boolean | undefined;
    root(() => effect(() => void (seen = list[1]!.done)));
    x!.done = true;
    expect(seen).toBe(true);
    expect(unwrap(list)[1]).toBe(unwrap(x));
  });
  test("a function the store holds is a value as any: replacing it notifies (#173)", () => {
    const f = () => 1;
    const g = () => 2;
    const s = store<{ cb: unknown; list: (() => number)[] }>({ cb: f, list: [f] });
    let cb: unknown;
    let first: unknown;
    root(() => {
      effect(() => void (cb = s.cb));
      effect(() => void (first = s.list[0]));
    });
    s.cb = "str";
    expect(cb).toBe("str");
    s.list[0] = g;
    expect(first).toBe(g);
    // an array's methods: still the store's
    s.list.push(f);
    expect(unwrap(s.list).length).toBe(2);
  });
  test("a new key that is also the prototype's (constructor, toString) notifies Object.keys readers (#177)", () => {
    const s = store<Record<string, unknown>>({});
    let keys: string[] = [];
    root(() => effect(() => void (keys = Object.keys(s))));
    (s as Record<string, unknown> & { constructor: unknown }).constructor = 1;
    expect(keys).toEqual(["constructor"]);
    (s as Record<string, unknown> & { toString: unknown }).toString = 2;
    expect(keys).toEqual(["constructor", "toString"]);
  });
  test("a copy of a store object's descriptors is a new object, not the store's (#178)", () => {
    const s = store<{ a: { n: number }; b?: { n: number } }>({ a: { n: 1 } });
    s.b = Object.defineProperties({}, Object.getOwnPropertyDescriptors(s.a)) as { n: number };
    expect(s.b).not.toBe(s.a);
    s.b!.n = 2;
    expect(s.a.n).toBe(1);
    expect(Reflect.ownKeys(s.a)).toEqual(["n"]);
  });
  test("NaN written over NaN is no change (#182)", () => {
    const s = store({ n: NaN, list: [NaN] });
    let runs = 0;
    root(() => effect(() => void (runs++, s.n, s.list[0])));
    s.n = NaN;
    s.list[0] = NaN;
    expect(runs).toBe(1);
  });
});

test("an object or an array of a store can be frozen or sealed, and still read (#333)", () => {
  const state = store({ user: { name: "Ada", address: { city: "X" } }, list: [{ a: 1 }], open: { in: { n: 1 } } });
  const { user, list, open } = state;
  Object.freeze(user);
  Object.freeze(list);
  Object.seal(open);
  expect(Object.isFrozen(user)).toBe(true);
  expect(Object.keys(user)).toEqual(["name", "address"]);
  expect([user.address.city, list[0]!.a, open.in.n]).toEqual(["X", 1, 1]);
  expect(JSON.stringify(state)).toBe('{"user":{"name":"Ada","address":{"city":"X"}},"list":[{"a":1}],"open":{"in":{"n":1}}}');
  expect(() => (user.name = "B")).toThrow(TypeError);
  // sealed: its values still change, seen
  const seen: number[] = [];
  root(() => effect(() => void seen.push(open.in.n)));
  open.in.n = 2;
  open.in = { n: 3 };
  expect(seen).toEqual([1, 2, 3]);
});

test("a write to a property with only a getter is a TypeError, as on a plain object (#334)", () => {
  const state = store({
    a: 1,
    get double() {
      return this.a * 2;
    },
  }) as { a: number; double: number };
  expect(() => (state.double = 5)).toThrow("double has only a getter in this store");
  // (the value it already reads, too: #418)
  expect(() => (state.double = 2)).toThrow("double has only a getter in this store");
  state.a = 2;
  expect(state.double).toBe(4);
});

test("a setter runs on every write, also of the value its getter already gives (#418)", () => {
  const state = store({
    _n: 0,
    sets: 0,
    get n() {
      return Math.max(0, this._n);
    },
    set n(x: number) {
      this._n = x;
      this.sets++;
    },
  });
  const seen: number[] = [];
  effect(() => void seen.push(state._n));
  state.n = -5;
  expect([state._n, state.n]).toEqual([-5, 0]);
  state.n = 0;
  expect(state._n).toBe(0);
  state.n = 0;
  expect(state.sets).toBe(3);
  state.n = NaN;
  state.n = NaN;
  expect(state.sets).toBe(5);
  // what the setter writes is still no change when it is the same value
  expect(seen).toEqual([0, -5, 0, NaN]);
});

test("a write to a store's property does not run its getter (#418)", () => {
  let gets = 0;
  const state = store({
    _n: 0,
    get n() {
      gets++;
      return this._n;
    },
    set n(x: number) {
      this._n = x;
    },
  });
  gets = 0;
  state.n = 1;
  expect([state._n, gets]).toEqual([1, 0]);
});
