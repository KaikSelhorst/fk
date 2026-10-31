// Async data scenario shared by every implementation: N cards, each loading
// its own item through the framework's async primitive, inside one Suspense
// boundary (or the framework's equivalent). The "API" is controlled by the
// harness: requests stay pending until it calls `respond()`, so mounting,
// waiting and showing the data can be told apart, and network time is zero.
export const CARDS = 1000;

export interface Item {
  id: number;
  name: string;
  score: number;
}

let pending: [number, number, (item: Item) => void][] = [];

/** Fetches item `id` at data version `version`: resolves when the harness responds. */
export function api(id: number, version: number): Promise<Item> {
  return new Promise((resolve) => pending.push([id, version, resolve]));
}

/** Resolves every request made so far; returns how many there were. */
export function respond(): number {
  const list = pending;
  pending = [];
  for (const [id, version, resolve] of list) resolve({ id, name: `item ${id} v${version}`, score: (id * 7 + version) % 100 });
  return list.length;
}

export const ids = Array.from({ length: CARDS }, (_, i) => i);

/** What every implementation exposes on window.app. */
export interface AsyncApp {
  /** mounts the cards (they start loading) */
  mount(): void;
  /** moves every card to the next data version (they reload, keeping their content) */
  refetch(): void;
  unmount(): void;
}
