// resource() vs Solid's createResource: creation, reloads, reads, memory.
//   bun resource.ts [--runs 7]
// Memory is measured in a separate process per library (--mem <name>): in the
// same process, what the previous library left behind skews it.
import * as fk from "../../src/index";
import * as solid from "solid-js/dist/solid.js";

const N = 10_000;
const runs = Number(process.argv[process.argv.indexOf("--runs") + 1]) || 7;
const settle = () => new Promise((r) => setTimeout(r, 0));

interface Lib {
  name: string;
  /** N resources over N source signals; returns [setSource(i, v), read(i), dispose] */
  make(): { set(i: number, v: number): void; read(i: number): unknown; dispose(): void };
}

const fkLib: Lib = {
  name: "fk",
  make() {
    let dispose!: () => void;
    const src: fk.Signal<number>[] = [];
    const res: fk.Resource<number>[] = [];
    fk.createRoot((d) => {
      dispose = d;
      for (let i = 0; i < N; i++) {
        const s = fk.signal(i);
        src.push(s);
        res.push(fk.resource(s, (v) => Promise.resolve(v * 2)));
      }
    }, null);
    return { set: (i, v) => (src[i]!.value = v), read: (i) => res[i]!.value, dispose };
  },
};

const solidLib: Lib = {
  name: "solid",
  make() {
    let dispose!: () => void;
    const set: ((v: number) => void)[] = [];
    const res: (() => unknown)[] = [];
    solid.createRoot((d) => {
      dispose = d;
      for (let i = 0; i < N; i++) {
        const [s, setS] = solid.createSignal(i);
        set.push(setS);
        const [r] = solid.createResource(s, (v: number) => Promise.resolve(v * 2));
        res.push(r);
      }
    });
    return { set: (i, v) => set[i]!(v), read: (i) => res[i]!(), dispose };
  },
};

const libs = [fkLib, solidLib];

const memArg = process.argv.indexOf("--mem");
if (memArg > 0) {
  const lib = libs.find((l) => l.name === process.argv[memArg + 1])!;
  const h0 = heapNow();
  const x = lib.make();
  await settle();
  console.log(((heapNow() - h0) / N).toFixed(0));
  x.dispose();
  process.exit(0);
}
function heapNow() {
  for (let i = 0; i < 5; i++) Bun.gc(true);
  return process.memoryUsage().heapUsed;
}
const results: Record<string, Record<string, number[]>> = {};
const rec = (lib: string, k: string, v: number) => ((results[lib] ??= {})[k] ??= []).push(v);

for (let r = 0; r < runs; r++) {
  for (const lib of r % 2 ? [...libs].reverse() : libs) {
    let t = performance.now();
    const x = lib.make();
    await settle();
    rec(lib.name, `create ${N} + first load (ms)`, performance.now() - t);
    t = performance.now();
    for (let i = 0; i < N; i++) x.set(i, i + 1);
    await settle();
    rec(lib.name, `reload ${N} (ms)`, performance.now() - t);
    t = performance.now();
    let sum = 0;
    for (let k = 0; k < 100; k++) for (let i = 0; i < N; i++) sum += x.read(i) as number;
    rec(lib.name, `${N * 100} reads (ms)`, performance.now() - t);
    if (sum !== 100 * N * (N + 1)) throw new Error(`${lib.name}: wrong values ${sum}`);
    x.dispose();
  }
}
const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1]!;
console.log(`Bun ${Bun.version} · median of ${runs} runs, libraries interleaved\n`);
const keys = Object.keys(results.fk!);
console.log("".padEnd(36) + libs.map((l) => l.name.padStart(10)).join(""));
for (const l of libs) {
  const m: number[] = [];
  for (let k = 0; k < 3; k++) m.push(Number(await Bun.$`bun ${import.meta.path} --mem ${l.name}`.text()));
  (results[l.name]!["retained per resource (B)"] = m);
}
keys.push("retained per resource (B)");
for (const k of keys) console.log(k.padEnd(36) + libs.map((l) => med(results[l.name]![k]!).toFixed(1).padStart(10)).join(""));
