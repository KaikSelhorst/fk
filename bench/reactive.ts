import { batch, createRoot, effect, memo, signal } from "../src/reactive";

function bench(name: string, fn: () => void, runs = 5) {
  fn(); // warmup
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`${name.padEnd(46)} ${times[runs >> 1]!.toFixed(2).padStart(8)} ms`);
}

bench("create 100k signals + effects", () => {
  createRoot((dispose) => {
    for (let i = 0; i < 100_000; i++) {
      const s = signal(i);
      effect(() => s.value);
    }
    dispose();
  });
});

bench("1M writes, chain of 10 memos", () => {
  createRoot((dispose) => {
    const s = signal(0);
    let last: { readonly value: number } = s;
    for (let i = 0; i < 10; i++) {
      const prev = last;
      last = memo(() => prev.value + 1);
    }
    effect(() => last.value);
    for (let i = 0; i < 1_000_000; i++) s.value = i;
    dispose();
  });
});

bench("fan-out: 1 signal → 10k effects, 100 writes", () => {
  createRoot((dispose) => {
    const s = signal(0);
    for (let i = 0; i < 10_000; i++) effect(() => s.value);
    for (let i = 0; i < 100; i++) s.value = i;
    dispose();
  });
});

bench("selection in 10k rows ('selected' pattern)", () => {
  createRoot((dispose) => {
    const selected = signal(-1);
    for (let i = 0; i < 10_000; i++) {
      const isSel = memo(() => selected.value === i);
      effect(() => isSel.value);
    }
    for (let i = 0; i < 100; i++) selected.value = i;
    dispose();
  });
});

bench("wide diamond: 1k memos → 1 effect, batched", () => {
  createRoot((dispose) => {
    const s = signal(0);
    const ms = Array.from({ length: 1000 }, (_, i) => memo(() => s.value + i));
    effect(() => ms.reduce((a, m) => a + m.value, 0));
    for (let i = 0; i < 1000; i++) batch(() => (s.value = i));
    dispose();
  });
});
