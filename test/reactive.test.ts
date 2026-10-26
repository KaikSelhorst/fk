import { describe, expect, test } from "bun:test";
import { batch, createRoot, effect, memo, onCleanup, selector, signal, untrack } from "../src/reactive";

describe("reactive", () => {
  test("signal reads and writes", () => {
    const s = signal(1);
    expect(s()).toBe(1);
    s.set(2);
    expect(s()).toBe(2);
    s.update((n) => n + 1);
    expect(s.peek()).toBe(3);
  });

  test("signal methods work detached and belong to each signal", () => {
    const a = signal(1);
    const b = signal(10);
    const { set, update, peek } = a;
    set(2);
    update((n) => n * 3);
    expect(peek()).toBe(6);
    expect(b()).toBe(10);
    expect(a.set).toBe(set); // created once, then reused
    expect(a.set).not.toBe(b.set);
  });

  test("effect re-runs only on change", () => {
    const s = signal(0);
    const seen: number[] = [];
    createRoot(() => effect(() => seen.push(s())));
    s.set(1);
    s.set(1); // same value: does not trigger
    s.set(2);
    expect(seen).toEqual([0, 1, 2]);
  });

  test("memo is lazy and cached", () => {
    const s = signal(2);
    let runs = 0;
    const sq = createRoot(() => memo(() => (runs++, s() * s())));
    expect(runs).toBe(0);
    expect(sq()).toBe(4);
    expect(sq()).toBe(4);
    expect(runs).toBe(1);
    s.set(3);
    expect(sq()).toBe(9);
    expect(runs).toBe(2);
  });

  test("glitch-free diamond: effect runs once with consistent values", () => {
    const a = signal(1);
    const b = createRoot(() => memo(() => a() * 2));
    const c = createRoot(() => memo(() => a() * 3));
    const seen: string[] = [];
    createRoot(() => effect(() => seen.push(`${b()}+${c()}`)));
    a.set(2);
    expect(seen).toEqual(["2+3", "4+6"]);
  });

  test("memo with equal value stops propagation", () => {
    const n = signal(1);
    const parity = createRoot(() => memo(() => n() % 2));
    let runs = 0;
    createRoot(() => effect(() => (parity(), runs++)));
    n.set(3);
    n.set(5);
    expect(runs).toBe(1);
    n.set(6);
    expect(runs).toBe(2);
  });

  test("batch groups writes", () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    createRoot(() => effect(() => (a(), b(), runs++)));
    batch(() => {
      a.set(1);
      b.set(1);
    });
    expect(runs).toBe(2);
  });

  test("dynamic dependencies", () => {
    const cond = signal(true);
    const a = signal("a");
    const b = signal("b");
    const seen: string[] = [];
    createRoot(() => effect(() => seen.push(cond() ? a() : b())));
    cond.set(false);
    a.set("A"); // no longer a dependency
    b.set("B");
    expect(seen).toEqual(["a", "b", "B"]);
  });

  test("untrack does not create a dependency", () => {
    const a = signal(0);
    let runs = 0;
    createRoot(() => effect(() => (untrack(a), runs++)));
    a.set(1);
    expect(runs).toBe(1);
  });

  test("onCleanup and child effects are disposed on re-run", () => {
    const outer = signal(0);
    const inner = signal(0);
    const log: string[] = [];
    createRoot(() =>
      effect(() => {
        const o = outer();
        onCleanup(() => log.push(`cleanup ${o}`));
        effect(() => log.push(`inner ${o}:${inner()}`));
      }),
    );
    inner.set(1);
    outer.set(1);
    inner.set(2);
    expect(log).toEqual(["inner 0:0", "inner 0:1", "cleanup 0", "inner 1:1", "inner 1:2"]);
  });

  test("no zombie children: parent runs before child", () => {
    const user = signal<{ name: string } | null>({ name: "kaik" });
    const seen: string[] = [];
    createRoot(() =>
      effect(() => {
        if (user() === null) return;
        effect(() => seen.push(user()!.name)); // would throw if it ran after null
      }),
    );
    expect(() => user.set(null)).not.toThrow();
    expect(seen).toEqual(["kaik"]);
  });

  test("disposing the root stops everything", () => {
    const s = signal(0);
    let runs = 0;
    const dispose = createRoot((d) => {
      effect(() => (s(), runs++));
      return d;
    });
    dispose();
    s.set(1);
    expect(runs).toBe(1);
  });

  test("randomized dynamic dependencies and disposals stay consistent", () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const signals = Array.from({ length: 12 }, (_, i) => signal(i));
    // each effect reads a pseudo-random subset that changes with the values
    const effects = Array.from({ length: 50 }, (_, k) => {
      const state = { sum: 0, runs: 0, disposed: false, dispose: () => {} };
      state.dispose = createRoot((d) => {
        effect(() => {
          state.runs++;
          let sum = 0;
          const first = signals[k % 12]!();
          for (let j = 0; j < 1 + (first % 4); j++) sum += signals[(k + first + j * 5) % 12]!();
          state.sum = sum;
        });
        return d;
      });
      return state;
    });
    const expected = (k: number) => {
      let sum = 0;
      const first = signals[k % 12]!.peek();
      for (let j = 0; j < 1 + (first % 4); j++) sum += signals[(k + first + j * 5) % 12]!.peek();
      return sum;
    };
    for (let step = 0; step < 400; step++) {
      signals[rand(12)]!.set(rand(20));
      if (step % 40 === 0) {
        const e = effects[rand(50)]!;
        e.dispose();
        e.disposed = true;
      }
      effects.forEach((e, k) => {
        if (!e.disposed) expect(e.sum).toBe(expected(k));
      });
    }
    const runs = effects.map((e) => e.runs);
    for (const s of signals) s.set(s.peek() + 100);
    effects.forEach((e, k) => {
      if (e.disposed) expect(e.runs).toBe(runs[k]);
    });
  });

  test("many observers: O(1) removal stays correct", () => {
    const sel = signal(0);
    const roots: (() => void)[] = [];
    const hits = new Array(1000).fill(0);
    for (let i = 0; i < 1000; i++)
      roots.push(createRoot((d) => (effect(() => sel() === i && hits[i]++), d)));
    for (let i = 0; i < 1000; i += 2) roots[i]!();
    sel.set(1);
    sel.set(2); // disposed
    sel.set(3);
    expect(hits[1]).toBe(1);
    expect(hits[2]).toBe(0);
    expect(hits[3]).toBe(1);
    expect(hits[0]).toBe(1); // ran only on creation
  });
  test("selector only re-runs the previous and the next key", () => {
    const selected = signal(1);
    const runs = new Array(100).fill(0);
    const states = new Array(100).fill(false);
    createRoot(() => {
      const isSelected = selector(selected);
      for (let i = 0; i < 100; i++) effect(() => (runs[i]++, (states[i] = isSelected(i))));
    });
    expect(states[1]).toBe(true);
    selected.set(5);
    expect(states[1]).toBe(false);
    expect(states[5]).toBe(true);
    expect(runs.reduce((a, b) => a + b, 0)).toBe(102); // 100 initial runs + 2
    selected.set(5);
    expect(runs.reduce((a, b) => a + b, 0)).toBe(102);
  });

  test("selector handles several readers of the same key", () => {
    const selected = signal(0);
    const seen: string[] = [];
    const isSelected = createRoot(() => selector(selected));
    const disposeA = createRoot((d) => (effect(() => seen.push(`a:${isSelected(1)}`)), d));
    createRoot(() => effect(() => seen.push(`b:${isSelected(1)}`)));
    createRoot(() => effect(() => seen.push(`c:${isSelected(1)}`)));
    selected.set(1);
    disposeA();
    selected.set(2);
    expect(seen).toEqual(["a:false", "b:false", "c:false", "a:true", "b:true", "c:true", "b:false", "c:false"]);
  });

  test("selector unsubscribes disposed readers", () => {
    const selected = signal(0);
    let runs = 0;
    const isSelected = createRoot(() => selector(selected));
    const dispose = createRoot((d) => (effect(() => (runs++, isSelected(1))), d));
    dispose();
    selected.set(1);
    expect(runs).toBe(1);
  });
});
