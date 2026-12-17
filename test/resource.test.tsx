import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { root, effect, render, resource, signal, Suspense } from "fk";

/** A promise resolved by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("resource", () => {
  test("loads once, with loading and value", async () => {
    const d = deferred<string>();
    const r = root(() => resource(() => d.promise));
    expect(r.loading).toBe(true);
    expect(r.value).toBeUndefined();
    d.resolve("ok");
    await tick();
    expect(r.loading).toBe(false);
    expect(r.value).toBe("ok");
  });

  test("a sync fetcher sets the value right away", () => {
    const r = root(() => resource(() => 42));
    expect(r.loading).toBe(false);
    expect(r.value).toBe(42);
  });

  test("reloads when the source changes; the latest load wins", async () => {
    const id = signal(1);
    const loads: Record<number, ReturnType<typeof deferred<string>>> = {};
    const aborted: number[] = [];
    const r = root(() =>
      resource(id, (i, { signal }) => {
        signal.addEventListener("abort", () => aborted.push(i));
        return (loads[i] = deferred<string>()).promise;
      }),
    );
    id.value = 2;
    expect(aborted).toEqual([1]);
    loads[2]!.resolve("two");
    loads[1]!.resolve("one"); // stale: ignored
    await tick();
    expect(r.value).toBe("two");
  });

  test("a null or false source loads nothing", () => {
    const id = signal<number | null>(null);
    let calls = 0;
    const r = root(() => resource(id, (i) => (calls++, i * 2)));
    expect(calls).toBe(0);
    expect(r.loading).toBe(false);
    id.value = 3;
    expect(r.value).toBe(6);
  });

  test("errors are kept until the next success", async () => {
    let fail = true;
    const r = root(() => resource(() => (fail ? Promise.reject(new Error("no")) : Promise.resolve("yes"))));
    await tick();
    expect((r.error as Error).message).toBe("no");
    expect(r.loading).toBe(false);
    fail = false;
    r.refetch();
    expect(r.loading).toBe(true);
    await tick();
    expect(r.error).toBeUndefined();
    expect(r.value).toBe("yes");
  });

  test("a new error replaces the previous one; any value can be a result", async () => {
    let n = 0;
    const r = root(() => resource(() => Promise.reject(new Error(`e${++n}`))));
    const seen: unknown[] = [];
    root(() => effect(() => void seen.push((r.error as Error | undefined)?.message)));
    await tick();
    r.refetch();
    await tick();
    expect(seen).toEqual([undefined, "e1", "e1", "e2"]); // kept while reloading
    for (const v of [0, 1, 2, null, false]) {
      const x = root(() => resource(() => Promise.resolve(v)));
      await tick();
      expect(x.value).toBe(v);
      expect(x.error).toBeUndefined();
    }
  });

  test("the AbortController is only created for fetchers that read signal", () => {
    const r = root(() => resource(signal(1), (v) => new Promise<number>(() => {})));
    expect((r as any).info.ctrl).toBeNull();
  });

  test("a throwing fetcher sets the error", () => {
    const r = root(() =>
      resource(() => {
        throw new Error("sync");
      }),
    );
    expect((r.error as Error).message).toBe("sync");
  });

  test("initial, mutate and the previous value in the fetcher", async () => {
    const seen: unknown[] = [];
    const r = root(() => resource(() => Promise.resolve(2), { initial: 1 }));
    expect(r.value).toBe(1);
    await tick();
    expect(r.value).toBe(2);
    r.mutate(5);
    expect(r.value).toBe(5);
    const s = root(() => resource(signal("a"), (_, { value }) => (seen.push(value), "b")));
    s.refetch();
    expect(seen).toEqual([undefined, "b"]);
  });

  test("is a signal: effects and JSX follow it", async () => {
    const d = deferred<string>();
    const el = container();
    const r = root(() => resource(() => d.promise));
    const seen: unknown[] = [];
    root(() => effect(() => void seen.push(r.value)));
    render(<p>{r}</p>, el);
    d.resolve("hi");
    await tick();
    expect(seen).toEqual([undefined, "hi"]);
    expect(el.innerHTML).toBe("<p>hi</p>");
  });

  test("disposing the owner aborts the load", () => {
    let signal!: AbortSignal;
    root((dispose) => {
      resource((_, info) => ((signal = info.signal), new Promise(() => {})));
      dispose();
    });
    expect(signal.aborted).toBe(true);
  });

  test("a load replaced or disposed before its fetcher reads signal (after an await) gets an aborted one; disposed, no longer loading (#171)", async () => {
    const id = signal(1);
    const signals: AbortSignal[] = [];
    let dispose!: () => void;
    const r = root((d) => {
      dispose = d;
      return resource(id, async (_i, info) => {
        await tick();
        signals.push(info.signal);
        return new Promise<string>(() => {});
      });
    });
    id.value = 2;
    await tick();
    await tick();
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    dispose();
    expect(signals[1]!.aborted).toBe(true);
    expect(r.loading).toBe(false);
  });
});

describe("Suspense", () => {
  test("shows the fallback until the resources read inside are ready", async () => {
    const root = container();
    const a = deferred<string>();
    const b = deferred<string>();
    const App = () => {
      const x = resource(() => a.promise);
      const y = resource(() => b.promise);
      return (
        <Suspense fallback={<i>wait</i>}>
          <p>{x}</p>
          <p>{y}</p>
        </Suspense>
      );
    };
    render(<App />, root);
    expect(root.innerHTML).toBe("<i>wait</i>");
    a.resolve("a");
    await tick();
    expect(root.innerHTML).toBe("<i>wait</i>");
    b.resolve("b");
    await tick();
    expect(root.innerHTML).toBe("<p>a</p><p>b</p>");
  });

  test("later loads keep the content", async () => {
    const root = container();
    const id = signal(1);
    let d = deferred<string>();
    const App = () => {
      const r = resource(id, () => d.promise);
      return (
        <Suspense fallback="wait">
          <p>{r}</p>
          <b>{() => (r.loading ? "…" : "")}</b>
        </Suspense>
      );
    };
    render(<App />, root);
    d.resolve("one");
    await tick();
    expect(root.innerHTML).toBe("<p>one</p><b></b>");
    d = deferred<string>();
    id.value = 2;
    expect(root.innerHTML).toBe("<p>one</p><b>…</b>");
    d.resolve("two");
    await tick();
    expect(root.innerHTML).toBe("<p>two</p><b></b>");
  });

  test("a resource that fails releases the boundary", async () => {
    const root = container();
    const App = () => {
      const r = resource(() => Promise.reject(new Error("x")));
      return <Suspense fallback="wait">{() => (r.error ? "failed" : r.value)}</Suspense>;
    };
    render(<App />, root);
    expect(root.innerHTML).toBe("wait");
    await tick();
    expect(root.innerHTML).toBe("failed");
  });

  test("a component mounted later suspends again", async () => {
    const root = container();
    const open = signal(false);
    let d = deferred<string>();
    const Child = () => {
      const r = resource(() => d.promise);
      return <span>{r}</span>;
    };
    render(
      <Suspense fallback="wait">
        <p>x</p>
        {() => (open.value ? <>
          <Child />
        </> : null)}
      </Suspense>,
      root,
    );
    expect(root.innerHTML).toBe("<p>x</p>");
    open.value = true;
    expect(root.innerHTML).toBe("wait");
    d.resolve("c");
    await tick();
    expect(root.innerHTML).toBe("<p>x</p><span>c</span>");
  });

  test("a resource unmounted while loading releases the boundary", () => {
    const root = container();
    const open = signal(true);
    const Child = () => {
      const r = resource(() => new Promise<string>(() => {}));
      return <span>{r}</span>;
    };
    render(
      <Suspense fallback="wait">
        <p>x</p>
        {() => (open.value ? <>
          <Child />
        </> : null)}
      </Suspense>,
      root,
    );
    expect(root.innerHTML).toBe("wait");
    open.value = false;
    expect(root.innerHTML).toBe("<p>x</p>");
  });

  test("a boundary inside a region can be removed after its fallback was replaced", async () => {
    const root = container();
    const on = signal(true);
    const d = deferred<string>();
    const App = () => {
      const r = resource(() => d.promise);
      return <Suspense fallback="wait">{r}</Suspense>;
    };
    render(<>{() => (on.value ? <App /> : null)}</>, root);
    d.resolve("x");
    await tick();
    expect(root.textContent).toBe("x");
    on.value = false;
    expect(root.textContent).toBe("");
  });

  test("a resource with initial does not suspend", () => {
    const root = container();
    const App = () => {
      const r = resource(() => new Promise<string>(() => {}), { initial: "first" });
      return <Suspense fallback="wait">{r}</Suspense>;
    };
    render(<App />, root);
    expect(root.innerHTML).toBe("first");
  });
});
