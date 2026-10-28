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

/** The cells changed by tick number `t`: [row, col, value] triples, flattened. */
export function changes(t: number): Int32Array {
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

/** What every implementation exposes on window.app. */
export interface DashboardApp {
  create(): void;
  tick(t: number): void;
  clear(): void;
}
