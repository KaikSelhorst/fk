// Ceiling of a struct-of-arrays graph (OPTIMIZATIONS 20.5): the same minimal
// push-pull algorithm (linked dependency lists, mark then pull) over objects
// and over typed arrays indexed by node id. Only the representation differs,
// so the gap is the most a struct-of-arrays core could gain.
//   bun soa.ts [--runs 7]
const RUNS = Number(Bun.argv.includes("--runs") ? Bun.argv[Bun.argv.indexOf("--runs") + 1] : 7);
const CLEAN = 0, CHECK = 1, DIRTY = 2;

interface Graph {
  signal(v: number): number;
  memo(fn: () => number, deps: number[]): number;
  effect(fn: () => void, deps: number[]): number;
  get(n: number): number;
  set(n: number, v: number): void;
}

// ------------------------------------------------------------------ objects
class Link {
  constructor(public dep: Node, public sub: Node, public nextDep: Link | null, public nextSub: Link | null) {}
}
class Node {
  state = CLEAN;
  deps: Link | null = null;
  subs: Link | null = null;
  constructor(public val: number, public fn: (() => number) | null, public effect: boolean) {}
}
function objects(): Graph {
  const nodes: Node[] = [];
  const queue: Node[] = [];
  const link = (n: Node, deps: number[]) => {
    for (const d of deps) {
      const dep = nodes[d]!;
      const l = new Link(dep, n, n.deps, dep.subs);
      n.deps = l;
      dep.subs = l;
    }
  };
  const mark = (n: Node, s: number) => {
    if (n.state >= s) return;
    const was = n.state;
    n.state = s;
    if (was === CLEAN && n.effect) queue.push(n);
    for (let l = n.subs; l !== null; l = l.nextSub) mark(l.sub, CHECK);
  };
  const update = (n: Node) => {
    if (n.state === CHECK) {
      for (let l = n.deps; l !== null; l = l.nextDep) {
        const d = l.dep;
        if (d.fn !== null && d.state !== CLEAN) {
          const old = d.val;
          update(d);
          if (d.val !== old) { n.state = DIRTY; break; }
        }
      }
      // deps that are signals changed: their write marked us DIRTY directly
    }
    if (n.state === DIRTY) n.val = n.fn!();
    n.state = CLEAN;
  };
  return {
    signal: (v) => nodes.push(new Node(v, null, false)) - 1,
    memo: (fn, deps) => { const n = new Node(0, fn, false); link(n, deps); n.val = fn(); return nodes.push(n) - 1; },
    effect: (fn, deps) => { const n = new Node(0, () => (fn(), 0), true); link(n, deps); fn(); return nodes.push(n) - 1; },
    get: (i) => { const n = nodes[i]!; if (n.state !== CLEAN) update(n); return n.val; },
    set: (i, v) => {
      const n = nodes[i]!;
      if (n.val === v) return;
      n.val = v;
      for (let l = n.subs; l !== null; l = l.nextSub) mark(l.sub, DIRTY);
      for (let k = 0; k < queue.length; k++) update(queue[k]!);
      queue.length = 0;
    },
  };
}

// ------------------------------------------------------------ typed arrays
function arrays(): Graph {
  const MAX = 1 << 18, LINKS = 1 << 18;
  const val = new Float64Array(MAX), state = new Uint8Array(MAX), isEffect = new Uint8Array(MAX);
  const depsHead = new Int32Array(MAX).fill(-1), subsHead = new Int32Array(MAX).fill(-1);
  const fns: ((() => number) | null)[] = [];
  const lDep = new Int32Array(LINKS), lSub = new Int32Array(LINKS), lNextDep = new Int32Array(LINKS), lNextSub = new Int32Array(LINKS);
  let nodes = 0, links = 0;
  const queue = new Int32Array(MAX);
  let qn = 0;
  const node = (v: number, fn: (() => number) | null, e: boolean) => { val[nodes] = v; fns[nodes] = fn; isEffect[nodes] = e ? 1 : 0; return nodes++; };
  const link = (n: number, deps: number[]) => {
    for (const d of deps) {
      const l = links++;
      lDep[l] = d; lSub[l] = n; lNextDep[l] = depsHead[n]!; lNextSub[l] = subsHead[d]!;
      depsHead[n] = l; subsHead[d] = l;
    }
  };
  const mark = (n: number, s: number) => {
    if (state[n]! >= s) return;
    const was = state[n];
    state[n] = s;
    if (was === CLEAN && isEffect[n]) queue[qn++] = n;
    for (let l = subsHead[n]!; l !== -1; l = lNextSub[l]!) mark(lSub[l]!, CHECK);
  };
  const update = (n: number) => {
    if (state[n] === CHECK) {
      for (let l = depsHead[n]!; l !== -1; l = lNextDep[l]!) {
        const d = lDep[l]!;
        if (fns[d] !== null && state[d] !== CLEAN) {
          const old = val[d];
          update(d);
          if (val[d] !== old) { state[n] = DIRTY; break; }
        }
      }
    }
    if (state[n] === DIRTY) val[n] = fns[n]!();
    state[n] = CLEAN;
  };
  return {
    signal: (v) => node(v, null, false),
    memo: (fn, deps) => { const n = node(0, fn, false); link(n, deps); val[n] = fn(); return n; },
    effect: (fn, deps) => { const n = node(0, () => (fn(), 0), true); link(n, deps); fn(); return n; },
    get: (n) => { if (state[n] !== CLEAN) update(n); return val[n]!; },
    set: (n, v) => {
      if (val[n] === v) return;
      val[n] = v;
      for (let l = subsHead[n]!; l !== -1; l = lNextSub[l]!) mark(lSub[l]!, DIRTY);
      for (let k = 0; k < qn; k++) update(queue[k]!);
      qn = 0;
    },
  };
}

// ---------------------------------------------------------------- scenarios
let sink = 0;
const scenarios: [string, (g: Graph) => () => void][] = [
  ["create 50k signals + effects", (g) => () => { for (let i = 0; i < 50_000; i++) { const s = g.signal(i); g.effect(() => { sink += g.get(s); }, [s]); } }],
  ["deep: 1k-memo chain, 1k writes", (g) => {
    const s = g.signal(0);
    let prev = s;
    for (let i = 0; i < 1000; i++) { const p = prev; prev = g.memo(() => g.get(p) + 1, [p]); }
    const last = prev;
    g.effect(() => { sink += g.get(last); }, [last]);
    return () => { for (let i = 1; i <= 1000; i++) g.set(s, i); };
  }],
  ["fan-out: 1 → 10k effects, 100 writes", (g) => {
    const s = g.signal(0);
    for (let i = 0; i < 10_000; i++) g.effect(() => { sink += g.get(s); }, [s]);
    return () => { for (let i = 1; i <= 100; i++) g.set(s, i); };
  }],
  ["wide diamond: 1k memos → 1 effect, 1k writes", (g) => {
    const s = g.signal(0);
    const ms: number[] = [];
    for (let i = 0; i < 1000; i++) ms.push(g.memo(() => g.get(s) + i, [s]));
    g.effect(() => { let t = 0; for (const m of ms) t += g.get(m); sink += t; }, ms);
    return () => { for (let i = 1; i <= 1000; i++) g.set(s, i); };
  }],
];

const impls: [string, () => Graph][] = [["objects", objects], ["arrays", arrays]];
console.log(`Bun ${Bun.version} · median of ${RUNS} runs, interleaved · ms\n`);
console.log("".padEnd(48) + "objects".padStart(10) + "arrays".padStart(10) + "  arrays÷objects");
for (const [name, make] of scenarios) {
  const t: number[][] = [[], []];
  for (let r = 0; r < RUNS + 2; r++) {
    for (let k = 0; k < 2; k++) {
      const j = (r + k) % 2;
      const run = make(impls[j]![1]());
      const t0 = performance.now();
      run();
      const dt = performance.now() - t0;
      if (r >= 2) t[j]!.push(dt); // two warm-up rounds
    }
  }
  const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1]!;
  const [o, a] = [med(t[0]!), med(t[1]!)];
  console.log(name.padEnd(48) + o.toFixed(1).padStart(10) + a.toFixed(1).padStart(10) + `  ${((a / o - 1) * 100).toFixed(1).padStart(6)}%`);
}
