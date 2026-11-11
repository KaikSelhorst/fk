// Reactive core comparison: fk vs Solid, Preact signals, alien-signals (the
// leader of js-reactivity-benchmark) and Vue 3.5's reactivity, same
// scenarios through a small adapter per library. The kairo scenarios are
// those of js-reactivity-benchmark.
//   bun run.ts [--runs 7] [--only kairo] [--only "deep|fan-out"]
import * as fk from "../../src/reactive";
// solid-js resolves to its no-op server build under Bun: load the browser build
import * as solid from "solid-js/dist/solid.js";
import * as preact from "@preact/signals-core";
import * as alien from "alien-signals";
import * as vue from "@vue/reactivity";

interface Lib {
  name: string;
  signal<T>(v: T): [() => T, (v: T) => void];
  memo<T>(fn: () => T): () => T;
  effect(fn: () => void): void;
  batch(fn: () => void): void;
  /** runs `fn` in a scope and disposes everything created in it afterwards */
  root(fn: () => void): void;
}

const fkLib: Lib = {
  name: "fk",
  signal: (v) => {
    const s = fk.signal(v);
    return [() => s.value, (x) => (s.value = x)];
  },
  memo: (fn) => {
    const c = fk.memo(fn);
    return () => c.value;
  },
  effect: (fn) => void fk.effect(fn),
  batch: (fn) => fk.batch(fn),
  root: (fn) => fk.createRoot((dispose) => (fn(), dispose()), null),
};

const solidLib: Lib = {
  name: "solid",
  signal: (v) => solid.createSignal(v, { equals: (a, b) => a === b }) as any,
  memo: (fn) => solid.createMemo(fn),
  effect: (fn) => solid.createComputed(fn), // synchronous, like fk's effect
  batch: (fn) => solid.batch(fn),
  root: (fn) => solid.createRoot((dispose) => (fn(), dispose())),
};

let disposers: (() => void)[] = [];
const preactLib: Lib = {
  name: "preact",
  signal: (v) => {
    const s = preact.signal(v);
    return [() => s.value, (x) => (s.value = x)];
  },
  memo: (fn) => {
    const c = preact.computed(fn);
    return () => c.value;
  },
  effect: (fn) => void disposers.push(preact.effect(fn)),
  batch: (fn) => preact.batch(fn),
  root: (fn) => {
    disposers = [];
    fn();
    for (const d of disposers) d();
  },
};

let alienStops: (() => void)[] = [];
const alienLib: Lib = {
  name: "alien",
  signal: (v) => {
    const s = alien.signal(v);
    return [() => s(), (x) => s(x)];
  },
  memo: (fn) => alien.computed(fn),
  effect: (fn) => void alienStops.push(alien.effect(() => void fn())), // a returned value would be taken as a cleanup
  batch: (fn) => {
    alien.startBatch();
    try {
      fn();
    } finally {
      alien.endBatch();
    }
  },
  root: (fn) => {
    alienStops = [];
    fn();
    for (const d of alienStops) d();
  },
};

// @vue/reactivity has no public batch (in an app, the scheduler groups
// updates): effects are scheduled here, run right away outside a batch and
// once at its end inside one
let vueDepth = 0;
const vuePending = new Set<() => void>();
let vueScope: vue.EffectScope | null = null;
const vueLib: Lib = {
  name: "vue",
  signal: (v) => {
    const s = vue.shallowRef(v);
    return [() => s.value, (x) => (s.value = x)];
  },
  memo: (fn) => {
    const c = vue.computed(fn);
    return () => c.value;
  },
  effect: (fn) => {
    // runIfDirty, as Vue does without a scheduler: a computed that recomputed
    // to the same value does not re-run the effect
    const runner = vue.effect(fn, { scheduler: () => (vueDepth > 0 ? vuePending.add(run) : run()) });
    const run = () => runner.effect.runIfDirty();
  },
  batch: (fn) => {
    vueDepth++;
    try {
      fn();
    } finally {
      if (--vueDepth === 0) {
        for (const r of vuePending) r();
        vuePending.clear();
      }
    }
  },
  root: (fn) => {
    vueScope = vue.effectScope();
    vueScope.run(fn);
    vueScope.stop();
  },
};

const LIBS = [fkLib, solidLib, preactLib, alienLib, vueLib];

const scenarios: Record<string, (l: Lib) => void> = {
  "create 100k signals + effects": (l) =>
    l.root(() => {
      for (let i = 0; i < 100_000; i++) {
        const [get] = l.signal(i);
        l.effect(() => void get());
      }
    }),
  "200k writes, chain of 10 memos": (l) =>
    l.root(() => {
      const [get, set] = l.signal(0);
      let last: () => number = get;
      for (let i = 0; i < 10; i++) {
        const prev = last;
        last = l.memo(() => prev() + 1);
      }
      l.effect(() => void last());
      for (let i = 0; i < 200_000; i++) set(i);
    }),
  "fan-out: 1 → 10k effects, 100 writes": (l) =>
    l.root(() => {
      const [get, set] = l.signal(0);
      for (let i = 0; i < 10_000; i++) l.effect(() => void get());
      for (let i = 1; i <= 100; i++) set(i);
    }),
  "selection in 10k rows (memo per row)": (l) =>
    l.root(() => {
      const [selected, select] = l.signal(-1);
      for (let i = 0; i < 10_000; i++) {
        const isSel = l.memo(() => selected() === i);
        l.effect(() => void isSel());
      }
      for (let i = 0; i < 100; i++) select(i);
    }),
  "wide diamond: 1k memos → 1 effect": (l) =>
    l.root(() => {
      const [get, set] = l.signal(0);
      const ms = Array.from({ length: 1000 }, (_, i) => l.memo(() => get() + i));
      l.effect(() => void ms.reduce((a, m) => a + m(), 0));
      for (let i = 1; i <= 500; i++) l.batch(() => set(i));
    }),
  "deep: 1k-memo chain, 1k writes": (l) =>
    l.root(() => {
      const [get, set] = l.signal(0);
      let last: () => number = get;
      for (let i = 0; i < 1000; i++) {
        const prev = last;
        last = l.memo(() => prev() + 1);
      }
      l.effect(() => void last());
      for (let i = 1; i <= 1000; i++) set(i);
    }),
};

// kairo (js-reactivity-benchmark): shapes that stress specific parts of a
// reactive core. Each checks its own result, so a library cannot skip work.
const busy = () => {
  let a = 0;
  for (let i = 0; i < 100; i++) a++;
  return a;
};
const check = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`wrong result: ${what}`);
};
const kairo: Record<string, (l: Lib) => void> = {
  "kairo avoidable propagation": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      const c1 = l.memo(() => head());
      const c2 = l.memo(() => (c1(), 0));
      const c3 = l.memo(() => (busy(), c2() + 1)); // c2 never changes: c3 must not re-run
      const c4 = l.memo(() => c3() + 2);
      const c5 = l.memo(() => c4() + 3);
      let runs = 0;
      l.effect(() => (c5(), busy(), runs++));
      for (let i = 1; i <= 100_000; i++) set(i);
      check(runs === 1, "avoidable propagation re-ran");
    }),
  "kairo broad propagation": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      let runs = 0;
      for (let i = 0; i < 50; i++) {
        const a = l.memo(() => head() + i);
        const b = l.memo(() => a() + 1);
        l.effect(() => (b(), runs++));
      }
      for (let i = 1; i <= 2_000; i++) set(i);
      check(runs === 50 * 2_001, "broad propagation");
    }),
  "kairo deep propagation": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      let last: () => number = head;
      for (let i = 0; i < 50; i++) {
        const prev = last;
        last = l.memo(() => prev() + 1);
      }
      let runs = 0;
      l.effect(() => (last(), runs++));
      for (let i = 1; i <= 5_000; i++) set(i);
      check(runs === 5_001, "deep propagation");
    }),
  "kairo diamond": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      const parts: (() => number)[] = [];
      for (let i = 0; i < 5; i++) parts.push(l.memo(() => head() + 1));
      const sum = l.memo(() => parts.reduce((a, p) => a + p(), 0));
      let runs = 0;
      l.effect(() => (sum(), runs++));
      for (let i = 1; i <= 50_000; i++) set(i);
      check(runs === 50_001, "diamond");
    }),
  "kairo mux": (l) =>
    l.root(() => {
      const heads = Array.from({ length: 100 }, () => l.signal(0));
      const mux = l.memo(() => heads.map((h) => h[0]()));
      const splits = heads.map((_, i) => l.memo(() => mux()[i]!)).map((m) => l.memo(() => m() + 1));
      let sum = 0;
      for (const s of splits) l.effect(() => void (sum += s()));
      for (let i = 0; i < 1_000; i++) heads[i % 100]![1](i + 1);
      check(sum > 0, "mux");
    }),
  "kairo repeated observers": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      const c = l.memo(() => {
        let r = 0;
        for (let i = 0; i < 30; i++) r += head();
        return r;
      });
      let last = 0;
      l.effect(() => void (last = c()));
      for (let i = 1; i <= 20_000; i++) set(i);
      check(last === 30 * 20_000, "repeated observers");
    }),
  "kairo triangle": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      let current: () => number = head;
      const list: (() => number)[] = [];
      for (let i = 0; i < 10; i++) {
        const prev = current;
        list.push(prev);
        current = l.memo(() => prev() + 1);
      }
      const sum = l.memo(() => list.reduce((a, x) => a + x(), 0));
      let runs = 0;
      l.effect(() => (sum(), runs++));
      for (let i = 1; i <= 20_000; i++) set(i);
      check(runs === 20_001, "triangle");
    }),
  "kairo unstable": (l) =>
    l.root(() => {
      const [head, set] = l.signal(0);
      const double = l.memo(() => head() * 2);
      const inverse = l.memo(() => -head());
      const current = l.memo(() => {
        let r = 0;
        for (let i = 0; i < 20; i++) r += head() % 2 ? double() : inverse();
        return r;
      });
      let runs = 0;
      l.effect(() => (current(), runs++));
      for (let i = 1; i <= 20_000; i++) set(i);
      check(runs === 20_001, "unstable");
    }),
};
Object.assign(scenarios, kairo);

// sanity check: every library must compute the same results
for (const l of LIBS) {
  let seen = -1;
  l.root(() => {
    const [a, setA] = l.signal(1);
    const b = l.memo(() => a() * 2);
    const c = l.memo(() => a() * 3);
    l.effect(() => (seen = b() + c()));
    l.batch(() => setA(2));
  });
  if (seen !== 10) throw new Error(`${l.name}: wrong result (${seen})`);
}

// measure what ships: fk's development-only checks are off in production builds
process.env.NODE_ENV = "production";

const args = Bun.argv.slice(2);
const RUNS = args.includes("--runs") ? Number(args[args.indexOf("--runs") + 1]) : 7;
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1]! : "";
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

console.log(`Bun ${Bun.version} · median of ${RUNS} runs, libraries interleaved in a rotating order · ms (× the fastest)\n`);
console.log("".padEnd(38) + LIBS.map((l) => l.name.padStart(16)).join(""));
const ratios: number[][] = LIBS.map(() => []);
const out: Record<string, Record<string, number>> = {};
for (const [name, run] of Object.entries(scenarios)) {
  if (ONLY && !ONLY.split("|").some((o) => name.includes(o))) continue;
  for (const l of LIBS) run(l); // warmup
  const times: number[][] = LIBS.map(() => []);
  // the order rotates every run: whoever runs first after the GC is slower
  // (up to 16% in an A/A of fk against a copy of itself)
  for (let r = 0; r < RUNS; r++)
    for (let k = 0; k < LIBS.length; k++) {
      const i = (k + r) % LIBS.length;
      const l = LIBS[i]!;
      Bun.gc(true);
      const t = performance.now();
      run(l);
      times[i]!.push(performance.now() - t);
    }
  const meds = times.map(median);
  const best = Math.min(...meds);
  meds.forEach((m, i) => ratios[i]!.push(m / best));
  out[name] = Object.fromEntries(LIBS.map((l, i) => [l.name, meds[i]!]));
  console.log(name.padEnd(38) + meds.map((m) => `${m.toFixed(1)} (${(m / best).toFixed(2)})`.padStart(16)).join(""));
}
const geo = ratios.map((rs) => Math.exp(rs.reduce((a, r) => a + Math.log(r), 0) / rs.length));
console.log("geometric mean".padEnd(38) + geo.map((g) => g.toFixed(2).padStart(16)).join(""));
await Bun.write(
  new URL("core.json", import.meta.url).pathname,
  JSON.stringify({ bun: Bun.version, runs: RUNS, results: out, geomean: Object.fromEntries(LIBS.map((l, i) => [l.name, geo[i]!])) }, null, 2),
);
