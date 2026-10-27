// Reactive core comparison: fk vs Solid signals vs Preact signals, same
// scenarios through a small adapter per library.
//   bun run.ts [--runs 7]
import * as fk from "../../src/reactive";
// solid-js resolves to its no-op server build under Bun: load the browser build
import * as solid from "solid-js/dist/solid.js";
import * as preact from "@preact/signals-core";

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

const LIBS = [fkLib, solidLib, preactLib];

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

const args = Bun.argv.slice(2);
const RUNS = args.includes("--runs") ? Number(args[args.indexOf("--runs") + 1]) : 7;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

console.log(`Bun ${Bun.version} · median of ${RUNS} runs, libraries interleaved · ms (× the fastest)\n`);
console.log("".padEnd(38) + LIBS.map((l) => l.name.padStart(16)).join(""));
const ratios: number[][] = LIBS.map(() => []);
for (const [name, run] of Object.entries(scenarios)) {
  for (const l of LIBS) run(l); // warmup
  const times: number[][] = LIBS.map(() => []);
  for (let r = 0; r < RUNS; r++)
    LIBS.forEach((l, i) => {
      Bun.gc(true);
      const t = performance.now();
      run(l);
      times[i]!.push(performance.now() - t);
    });
  const meds = times.map(median);
  const best = Math.min(...meds);
  meds.forEach((m, i) => ratios[i]!.push(m / best));
  console.log(name.padEnd(38) + meds.map((m) => `${m.toFixed(1)} (${(m / best).toFixed(2)})`.padStart(16)).join(""));
}
const geo = ratios.map((rs) => Math.exp(rs.reduce((a, r) => a + Math.log(r), 0) / rs.length));
console.log("geometric mean".padEnd(38) + geo.map((g) => g.toFixed(2).padStart(16)).join(""));
