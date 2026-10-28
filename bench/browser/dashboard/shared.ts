// Dashboard scenario shared by every implementation: a grid of numbers where a
// fraction of the cells changes on every tick (like a live market or metrics
// board). Same seeded random sequence everywhere.
export const ROWS = 1000;
export const COLS = 10;
export const CHANGES_PER_TICK = 1000; // 10% of the cells

export function grid(): number[][] {
  let seed = 7;
  return Array.from({ length: ROWS }, () =>
    Array.from({ length: COLS }, () => (seed = (seed * 16807) % 2147483647) % 1000),
  );
}

function generate(t: number): Int32Array {
  let seed = 1 + t * 7919;
  const next = () => (seed = (seed * 16807) % 2147483647);
  const out = new Int32Array(CHANGES_PER_TICK * 3);
  for (let i = 0; i < CHANGES_PER_TICK; i++) {
    out[i * 3] = next() % ROWS;
    out[i * 3 + 1] = next() % COLS;
    out[i * 3 + 2] = next() % 1000;
  }
  return out;
}

// Generated ahead of time (prepare), so building the test data is not part of
// what the measured ticks allocate.
const prepared: Int32Array[] = [];

/** Generates the changes of ticks 0..n-1 in advance. */
export function prepare(n: number): void {
  for (let t = prepared.length; t < n; t++) prepared.push(generate(t));
}

/** The cells changed by tick number `t`: [row, col, value] triples, flattened. */
export function changes(t: number): Int32Array {
  return prepared[t] ?? generate(t);
}

/** What every implementation exposes on window.app. */
export interface DashboardApp {
  prepare(n: number): void;
  create(): void;
  tick(t: number): void;
  clear(): void;
}
