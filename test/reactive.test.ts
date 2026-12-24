import { describe, expect, test } from "bun:test";
import { batch, createRoot, effect, isSignal, memo, onCleanup, renderEffect, selector, signal, untrack } from "../src/reactive";

describe("a memo that changes what it reads", () => {
  test("and keeps its value: its readers still see the next change (#318)", () => {
    const [x, y] = [signal(0), signal(1)];
    const a = memo(() => x.value + y.value);
    const b = memo(() => a.value + y.value);
    let runs = 0;
    const c = memo(() => (runs++, y.value % 2 ? a.value : b.value));
    const seen: number[] = [];
    createRoot(() => effect(() => void seen.push(c.value)));
    batch(() => {
      x.value = -7;
      y.value = 4;
    }); // c reads b, which runs a, instead of a: still 1
    expect([seen, runs]).toEqual([[1], 2]);
    x.value = 7;
    expect([seen, runs]).toEqual([[1, 15], 3]);
    x.value = 8;
    expect(seen).toEqual([1, 15, 16]);
  });

  test("an effect that does runs once for the change, and one that writes what it read still runs again (#318)", () => {
    const [x, y] = [signal(0), signal(1)];
    const a = memo(() => x.value + y.value);
    const b = memo(() => a.value + y.value);
    const seen: number[] = [];
    createRoot(() => effect(() => void seen.push(y.value % 2 ? a.value : b.value)));
    batch(() => {
      x.value = 1;
      y.value = 4;
    });
    expect(seen).toEqual([1, 9]);
    const z = signal(0);
    const log: number[] = [];
    createRoot(() =>
      effect(() => {
        log.push(z.value);
        if (z.value % 3) z.value++;
      }),
    );
    z.value = 1;
    expect(log).toEqual([0, 1, 2, 3]);
  });
});

describe("a cleanup that throws", () => {
  test("a memo's: its readers run with its new value, the error thrown after; they stay live (#291)", () => {
    const a = signal(0);
    const other = signal(0);
    const log: number[] = [];
    let inner = 0;
    createRoot(() => {
      const m = memo(() => {
        const v = a.value;
        onCleanup(() => {
          if (v === 0) throw new Error("cleanup");
        });
        return v;
      });
      const twice = memo(() => m.value * 2);
      // (a child of its own, of an effect that only checks the memo)
      effect(() => {
        void (twice.value > 100);
        effect(() => void (other.value, inner++));
      });
      effect(() => void log.push(twice.value));
    });
    expect(() => (a.value = 1)).toThrow("cleanup");
    expect(log).toEqual([0, 2]);
    a.value = 2;
    a.value = 3;
    expect(log).toEqual([0, 2, 4, 6]);
    const before = inner;
    other.value = 1;
    expect(inner).toBe(before + 1);
  });

  test("a memo's whose value stays: its reader's other sources still looked at (#291)", () => {
    const [a, b] = [signal(0), signal(0)];
    const log: number[] = [];
    let armed = true;
    createRoot(() => {
      const same = memo(() => {
        a.value;
        onCleanup(() => {
          if (armed) throw new Error("cleanup");
        });
        return 1;
      });
      const next = memo(() => b.value + 1);
      effect(() => void log.push(same.value + next.value));
    });
    expect(() => batch(() => ((a.value = 1), (b.value = 1)))).toThrow("cleanup");
    armed = false;
    expect(log).toEqual([2, 3]);
    b.value = 2;
    expect(log).toEqual([2, 3, 4]);
  });
});

describe("a write by a child while its parent runs", () => {
  test("a signal the parent read before, on its first run: it runs again, as on its later ones (#275)", () => {
    const s = signal(0);
    const log: number[] = [];
    createRoot(() => effect(() => (log.push(s.value), effect(() => void (s.value = 5)))));
    expect(log).toEqual([0, 5]);
    s.value = 7;
    expect(log).toEqual([0, 5, 7, 5]);
  });

  test("two levels down, under untrack() and a root; through a memo, brought up to date by the child or not (#275)", () => {
    const deep = signal(0);
    const log: unknown[] = [];
    createRoot(() => effect(() => (log.push(deep.value), untrack(() => createRoot(() => effect(() => effect(() => void (deep.value = 1))))))));
    expect(log).toEqual([0, 1]);
    for (const reads of [false, true]) {
      const s = signal(1);
      const seen: number[] = [];
      createRoot(() => {
        const twice = memo(() => s.value * 2);
        effect(() => {
          seen.push(twice.value);
          effect(() => {
            s.value = 5;
            if (reads) untrack(() => twice.value);
          });
        });
      });
      expect(seen).toEqual([2, 10]);
    }
  });

  test("one the parent reads after, or does not read, or written the same: it runs once (#275)", () => {
    const [after, other, same] = [signal(0), signal(0), signal(0)];
    let runs = 0;
    const log: number[] = [];
    createRoot(() =>
      effect(() => {
        runs++;
        same.value;
        effect(() => ((after.value = 1), (other.value = 1), void (same.value = 0)));
        log.push(after.value);
      }),
    );
    expect([runs, log]).toEqual([1, [1]]);
    // nor a later effect that read what an earlier run wrote
    createRoot(() => effect(() => (runs++, other.value, void effect(() => {}))));
    expect(runs).toBe(2);
  });
});

describe("reactive", () => {
  test("signal reads and writes", () => {
    const s = signal(1);
    expect(s.value).toBe(1);
    s.value = 2;
    expect(s.value).toBe(2);
    s.value = ((n) => n + 1)(s.value);
    expect(s.peek()).toBe(3);
  });

  test("signals and memos are objects with .value", () => {
    const a = signal(1);
    const double = createRoot(() => memo(() => a.value * 2));
    a.value = 3;
    a.value++;
    expect(a.value).toBe(4);
    expect(a.peek()).toBe(4);
    expect(double.value).toBe(8);
    expect(isSignal(a) && isSignal(double)).toBe(true);
    expect(isSignal(() => 1)).toBe(false);
    expect(() => ((double as { value: number }).value = 1)).toThrow(/read-only/);
  });

  test("a memo's peek() is up to date, without subscribing", () => {
    const a = signal(1);
    const double = createRoot(() => memo(() => a.value * 2));
    // never read: computed by peek()
    expect(double.peek()).toBe(2);
    a.value = 5;
    expect(double.peek()).toBe(10);
    const seen: number[] = [];
    createRoot(() => effect(() => seen.push(double.peek() + a.value)));
    a.value = 6;
    a.value = 7;
    expect(seen).toEqual([15, 18, 21]);
  });

  test("effect re-runs only on change", () => {
    const s = signal(0);
    const seen: number[] = [];
    createRoot(() => effect(() => seen.push(s.value)));
    s.value = 1;
    s.value = 1; // same value: does not trigger
    s.value = 2;
    expect(seen).toEqual([0, 1, 2]);
  });

  test("memo is lazy and cached", () => {
    const s = signal(2);
    let runs = 0;
    const sq = createRoot(() => memo(() => (runs++, s.value * s.value)));
    expect(runs).toBe(0);
    expect(sq.value).toBe(4);
    expect(sq.value).toBe(4);
    expect(runs).toBe(1);
    s.value = 3;
    expect(sq.value).toBe(9);
    expect(runs).toBe(2);
  });

  test("glitch-free diamond: effect runs once with consistent values", () => {
    const a = signal(1);
    const b = createRoot(() => memo(() => a.value * 2));
    const c = createRoot(() => memo(() => a.value * 3));
    const seen: string[] = [];
    createRoot(() => effect(() => seen.push(`${b.value}+${c.value}`)));
    a.value = 2;
    expect(seen).toEqual(["2+3", "4+6"]);
  });

  test("memo with equal value stops propagation", () => {
    const n = signal(1);
    const parity = createRoot(() => memo(() => n.value % 2));
    let runs = 0;
    createRoot(() => effect(() => (parity.value, runs++)));
    n.value = 3;
    n.value = 5;
    expect(runs).toBe(1);
    n.value = 6;
    expect(runs).toBe(2);
  });

  test("batch groups writes", () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    createRoot(() => effect(() => (a.value, b.value, runs++)));
    batch(() => {
      a.value = 1;
      b.value = 1;
    });
    expect(runs).toBe(2);
  });

  test("dynamic dependencies", () => {
    const cond = signal(true);
    const a = signal("a");
    const b = signal("b");
    const seen: string[] = [];
    createRoot(() => effect(() => seen.push(cond.value ? a.value : b.value)));
    cond.value = false;
    a.value = "A"; // no longer a dependency
    b.value = "B";
    expect(seen).toEqual(["a", "b", "B"]);
  });

  test("untrack does not create a dependency", () => {
    const a = signal(0);
    let runs = 0;
    createRoot(() => effect(() => (untrack(() => a.value), runs++)));
    a.value = 1;
    expect(runs).toBe(1);
  });

  test("onCleanup and child effects are disposed on re-run", () => {
    const outer = signal(0);
    const inner = signal(0);
    const log: string[] = [];
    createRoot(() =>
      effect(() => {
        const o = outer.value;
        onCleanup(() => log.push(`cleanup ${o}`));
        effect(() => log.push(`inner ${o}:${inner.value}`));
      }),
    );
    inner.value = 1;
    outer.value = 1;
    inner.value = 2;
    expect(log).toEqual(["inner 0:0", "inner 0:1", "cleanup 0", "inner 1:1", "inner 1:2"]);
  });

  test("no zombie children: parent runs before child", () => {
    const user = signal<{ name: string } | null>({ name: "kaik" });
    const seen: string[] = [];
    createRoot(() =>
      effect(() => {
        if (user.value === null) return;
        effect(() => seen.push(user.value!.name)); // would throw if it ran after null
      }),
    );
    expect(() => user.value = null).not.toThrow();
    expect(seen).toEqual(["kaik"]);
  });

  test("disposing the root stops everything", () => {
    const s = signal(0);
    let runs = 0;
    const dispose = createRoot((d) => {
      effect(() => (s.value, runs++));
      return d;
    });
    dispose();
    s.value = 1;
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
          const first = signals[k % 12]!.value;
          for (let j = 0; j < 1 + (first % 4); j++) sum += signals[(k + first + j * 5) % 12]!.value;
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
      signals[rand(12)]!.value = rand(20);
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
    for (const s of signals) s.value = s.peek() + 100;
    effects.forEach((e, k) => {
      if (e.disposed) expect(e.runs).toBe(runs[k]!);
    });
  });

  test("many observers: O(1) removal stays correct", () => {
    const sel = signal(0);
    const roots: (() => void)[] = [];
    const hits = new Array(1000).fill(0);
    for (let i = 0; i < 1000; i++)
      roots.push(createRoot((d) => (effect(() => sel.value === i && hits[i]++), d)));
    for (let i = 0; i < 1000; i += 2) roots[i]!();
    sel.value = 1;
    sel.value = 2; // disposed
    sel.value = 3;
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
    selected.value = 5;
    expect(states[1]).toBe(false);
    expect(states[5]).toBe(true);
    expect(runs.reduce((a, b) => a + b, 0)).toBe(102); // 100 initial runs + 2
    selected.value = 5;
    expect(runs.reduce((a, b) => a + b, 0)).toBe(102);
  });

  test("selector handles several readers of the same key", () => {
    const selected = signal(0);
    const seen: string[] = [];
    const isSelected = createRoot(() => selector(selected));
    const disposeA = createRoot((d) => (effect(() => seen.push(`a:${isSelected(1)}`)), d));
    createRoot(() => effect(() => seen.push(`b:${isSelected(1)}`)));
    createRoot(() => effect(() => seen.push(`c:${isSelected(1)}`)));
    selected.value = 1;
    disposeA();
    selected.value = 2;
    expect(seen).toEqual(["a:false", "b:false", "c:false", "a:true", "b:true", "c:true", "b:false", "c:false"]);
  });

  test("selector unsubscribes disposed readers", () => {
    const selected = signal(0);
    let runs = 0;
    const isSelected = createRoot(() => selector(selected));
    const dispose = createRoot((d) => (effect(() => (runs++, isSelected(1))), d));
    dispose();
    selected.value = 1;
    expect(runs).toBe(1);
  });
});

describe("errors and writes inside an effect", () => {
  test("a memo that throws is caught by the effect that reads it, on its first run and on updates (#26)", () => {
    const a = signal(1);
    const got: unknown[] = [];
    createRoot(() => {
      const m = memo(() => {
        if (a.value === 1) throw new Error("m");
        return a.value;
      });
      effect(() => {
        try {
          got.push(m.value);
        } catch {
          got.push("caught");
        }
      });
    });
    a.value = 2;
    expect(() => (a.value = 1)).not.toThrow();
    a.value = 3;
    expect(got).toEqual(["caught", 2, "caught", 3]);
  });

  test("a memo that throws through another memo: the effect gets it, not the write", () => {
    const a = signal(0);
    const got: unknown[] = [];
    createRoot(() => {
      const m = memo(() => {
        if (a.value === 1) throw new Error("m");
        return a.value;
      });
      const double = memo(() => m.value * 2);
      effect(() => {
        try {
          got.push(double.value);
        } catch (e) {
          got.push((e as Error).message);
        }
      });
    });
    expect(() => (a.value = 1)).not.toThrow();
    a.value = 2;
    expect(got).toEqual([0, "m", 4]);
  });

  test("an effect not catching a memo's error still throws it to the write", () => {
    const a = signal(0);
    createRoot(() => {
      const m = memo(() => {
        if (a.value === 1) throw new Error("m");
        return a.value;
      });
      effect(() => void m.value);
    });
    expect(() => (a.value = 1)).toThrow("m");
  });

  test("an effect that writes a signal it read runs again, from its first run (#29)", () => {
    const a = signal(0);
    const runs: number[] = [];
    createRoot(() =>
      effect(() => {
        runs.push(a.value);
        if (a.value < 3) a.value = a.value + 1;
      }),
    );
    expect(a.value).toBe(3);
    expect(runs).toEqual([0, 1, 2, 3]);
    a.value = 1;
    expect(runs).toEqual([0, 1, 2, 3, 1, 2, 3]);
  });

  test("a signal written before it is read, or read untracked, runs nothing again", () => {
    const a = signal(0);
    const b = signal(0);
    let runs = 0;
    createRoot(() =>
      effect(() => {
        runs++;
        a.value = 5;
        void a.value;
        untrack(() => b.value);
        b.value = 1;
      }),
    );
    expect(runs).toBe(1);
  });
});

describe("dev warning", () => {
  // in a process of its own: the warning shows once per page, and other tests
  // may have shown it already
  test("many writes outside batch in one task warn once; batched ones do not", async () => {
    const script = `
      import { batch, createRoot, effect, signal } from ${JSON.stringify(import.meta.dir + "/../src/reactive")};
      const msgs = [];
      console.warn = (m) => msgs.push(m);
      const s = signal(0);
      createRoot(() => effect(() => void s.value));
      const step = () => new Promise((r) => setTimeout(r));
      batch(() => { for (let i = 1; i <= 200; i++) s.value = i; });
      await step();
      const batched = msgs.length;
      for (let i = 1; i <= 99; i++) s.value = -i;
      await step();
      const under = msgs.length;
      for (let i = 1; i <= 100; i++) s.value = i * 1000;
      const over = msgs.length;
      await step();
      for (let i = 1; i <= 100; i++) s.value = -i * 1000;
      console.log(JSON.stringify([batched, under, over, msgs.length, msgs[0] ?? ""]));
    `;
    const p = Bun.spawn(["bun", "-e", script], { stdout: "pipe" });
    const [batched, under, over, total, msg] = JSON.parse(await new Response(p.stdout).text());
    expect([batched, under, over, total]).toEqual([0, 0, 1, 1]);
    expect(msg).toContain("batch(");
  });
});

describe("errors and recovery", () => {
  test("a memo that recovers to its value from before an error: its readers see it again (#169)", () => {
    const a = signal(0);
    const m = memo(() => {
      if (a.value === 1) throw new Error("err");
      return a.value;
    });
    const seen: unknown[] = [];
    createRoot(() =>
      effect(() => {
        try {
          seen.push(m.value);
        } catch {
          seen.push("err");
        }
      }),
    );
    a.value = 1;
    a.value = 0;
    expect(seen).toEqual([0, "err", 0]);
    // with an equals of its own too
    const b = signal(0);
    const e = memo(() => {
      if (b.value === 1) throw new Error("err");
      return { n: b.value };
    }, { equals: (x, y) => x.n === y.n });
    const got: unknown[] = [];
    createRoot(() =>
      effect(() => {
        try {
          got.push(e.value.n);
        } catch {
          got.push("err");
        }
      }),
    );
    b.value = 1;
    b.value = 0;
    expect(got).toEqual([0, "err", 0]);
  });

  test("a cleanup that throws: the other cleanups run, the children are disposed, the effect stays live (#170)", () => {
    const a = signal(0);
    const log: string[] = [];
    const errors: unknown[] = [];
    let child = 0;
    createRoot(() =>
      effect(() => {
        a.value;
        const id = ++child;
        effect(() => void log.push(`child ${id} ${a.value}`));
        onCleanup(() => log.push("first"));
        onCleanup(() => {
          throw new Error("cleanup");
        });
        onCleanup(() => log.push("third"));
      }),
    );
    for (const v of [1, 2, 3])
      try {
        a.value = v;
      } catch (e) {
        errors.push((e as Error).message);
      }
    // each write: the cleanups but the throwing one, one child (the new), the effect run again
    expect(log.filter((l) => l === "first").length).toBe(3);
    expect(log.filter((l) => l === "third").length).toBe(3);
    expect(log.filter((l) => l.startsWith("child")).sort()).toEqual(["child 1 0", "child 2 1", "child 3 2", "child 4 3"]);
    expect(errors).toEqual(["cleanup", "cleanup", "cleanup"]);
  });

  test("a memo's cleanup that reads a signal: no dependency of the effect that made the memo re-run (#174)", () => {
    const a = signal(0);
    const other = signal(0);
    const m = memo(() => {
      onCleanup(() => void other.value);
      return a.value;
    });
    const x = signal(0);
    let runs = 0;
    createRoot(() => effect(() => void (runs++, x.value, m.value)));
    // the effect dirty by x: it runs first, and its read re-runs the memo (and its cleanup)
    batch(() => {
      a.value = 1;
      x.value = 1;
    });
    expect(runs).toBe(2);
    other.value = 1;
    expect(runs).toBe(2);
  });

  test("an effect's write after its own read runs it again on its first run, even when a memo read the same signal, or inside untrack (#175)", () => {
    const s = signal(0);
    const m = memo(() => s.value);
    let runs = 0;
    let last = -1;
    createRoot(() =>
      effect(() => {
        runs++;
        last = s.value;
        m.value;
        if (s.peek() < 3) s.value = s.peek() + 1;
      }),
    );
    expect([last, runs]).toEqual([3, 4]);
    const t = signal(0);
    let runs2 = 0;
    createRoot(() =>
      effect(() => {
        runs2++;
        if (t.value < 2) untrack(() => (t.value = t.peek() + 1));
      }),
    );
    expect([t.peek(), runs2]).toEqual([2, 3]);
  });

  test("batch(fn): fn's error is the one thrown, an effect's error in the flush after it reported on its own (#176)", () => {
    const a = signal(0);
    createRoot(() =>
      effect(() => {
        if (a.value === 1) throw new Error("effect");
      }),
    );
    const reported: unknown[] = [];
    const original = globalThis.reportError;
    globalThis.reportError = (e: unknown) => void reported.push((e as Error).message);
    try {
      expect(() =>
        batch(() => {
          a.value = 1;
          throw new Error("fn");
        }),
      ).toThrow("fn");
      expect(reported).toEqual(["effect"]);
    } finally {
      globalThis.reportError = original;
    }
  });

  test("an effect that disposes its root, then reads a new source: subscribed to nothing (#179)", () => {
    const a = signal(0);
    const b = signal(0);
    createRoot((dispose) =>
      effect(() => {
        a.value;
        dispose();
        b.value;
      }),
    );
    expect([(a as any).observers?.length ?? 0, (b as any).observers?.length ?? 0]).toEqual([0, 0]);
  });

  test("selector: the reader whose read brings it up to date runs once in the batch (#180)", () => {
    const src = signal(0);
    const other = signal(0);
    let runs = 0;
    createRoot(() => {
      const isSel = selector(src);
      // queued before the selector: it runs first, and its read updates the selector
      renderEffect(() => {
        other.value;
        runs++;
        isSel(1);
      });
    });
    runs = 0;
    batch(() => {
      other.value = 1;
      src.value = 1;
    });
    expect(runs).toBe(1);
  });

  test("a throwing memo behind another memo runs once for one write; read again later, it runs again (#181)", () => {
    const s = signal(0);
    let runs = 0;
    const m1 = memo(() => {
      runs++;
      if (s.value > 0) throw new Error("x");
      return s.value;
    });
    const m2 = memo(() => m1.value);
    const seen: unknown[] = [];
    createRoot(() =>
      effect(() => {
        try {
          seen.push(m2.value);
        } catch (e) {
          seen.push((e as Error).message);
        }
      }),
    );
    runs = 0;
    s.value = 1;
    expect(runs).toBe(1);
    s.value = 2;
    expect(runs).toBe(2);
    expect(seen).toEqual([0, "x", "x"]);
    // a read from outside: it tries again
    expect(() => m1.value).toThrow("x");
    expect(runs).toBe(3);
  });

  test("an untracked read of a memo the effect tracked before runs it once; NaN over NaN is no change (#182)", () => {
    const s = signal(0);
    const x = signal(0);
    const m = memo(() => s.value);
    let runs = 0;
    createRoot(() =>
      effect(() => {
        runs++;
        x.value;
        if (runs === 1) m.value;
        else untrack(() => m.value);
      }),
    );
    batch(() => {
      x.value = 1;
      s.value = 1;
    });
    expect(runs).toBe(2);
    const n = signal(NaN);
    let nRuns = 0;
    createRoot(() => effect(() => void (nRuns++, n.value)));
    n.value = NaN;
    expect(nRuns).toBe(1);
  });
});

describe("a memo whose value is an error, run again by a later read (#327)", () => {
  const setup = () => {
    const [x, c] = [signal(1), signal(0)];
    let fails = true;
    const bad = memo(() => {
      if (fails) throw new Error("no");
      return 0;
    });
    const read = () => {
      try {
        return bad.value;
      } catch {
        return -1;
      }
    };
    return { x, c, read, safe: memo(() => (read(), x.value)), mend: () => (fails = false) };
  };

  test("an effect that read a memo catching it still follows that memo", () => {
    const { x, c, read, safe } = setup();
    const seen: number[] = [];
    createRoot(() =>
      effect(() => {
        c.value;
        const s = safe.value;
        read();
        seen.push(s);
      }),
    );
    c.value = 1;
    x.value = 2;
    expect(seen.at(-1)).toBe(2);
    x.value = 3;
    expect(seen.at(-1)).toBe(3);
  });

  test("so does one through a memo, and one made after the error", () => {
    const { x, c, read, safe } = setup();
    safe.value;
    c.value = 1;
    const through = memo(() => {
      const s = safe.value + c.value;
      read();
      return s;
    });
    const seen: number[] = [];
    createRoot(() => effect(() => void seen.push(through.value)));
    x.value = 2;
    expect(seen.at(-1)).toBe(3);
    c.value = 2;
    x.value = 3;
    expect(seen.at(-1)).toBe(5);
  });
});
