// Runs in both modes: the JSX reads stores through functions, so it is live
// with or without the compiler.
import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { batch, createRoot, effect, For, Index, memo, render, store, unwrap } from "fk";

const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

describe("store", () => {
  test("reads are tracked per property", () => {
    const s = store({ a: 1, b: 2 });
    let runsA = 0;
    let runsB = 0;
    createRoot(() => {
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
    createRoot(() => effect(() => void (seen = s.rows[0]!.label)));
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
    createRoot(() => effect(() => void lengths.push(s.list.length)));
    s.list.push(3, 4, 5);
    expect(lengths).toEqual([2, 5]);
  });

  test("derived values follow array changes", () => {
    const s = store({ list: [1, 2, 3] });
    const sum = createRoot(() => memo(() => s.list.reduce((a, b) => a + b, 0)));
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
    createRoot(() => effect(() => void (index = s.list.indexOf(item))));
    s.list.unshift({ id: 0 });
    expect(index).toBe(2);
  });

  test("keys added and removed notify key iteration", () => {
    const s = store<Record<string, number>>({ a: 1 });
    let keys: string[] = [];
    createRoot(() => effect(() => void (keys = Object.keys(s))));
    s.b = 2;
    expect(keys).toEqual(["a", "b"]);
    delete s.a;
    expect(keys).toEqual(["b"]);
  });

  test("a new key notifies its readers ('in' and reads of a missing key)", () => {
    const s = store<Record<string, number>>({});
    let has = false;
    let value: number | undefined;
    createRoot(() => {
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
        <Index each={() => state.names}>{(name) => <li>{name}</li>}</Index>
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
        <Index each={() => state.rows}>{(row) => <li>{() => row.value.n}</li>}</Index>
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
});
