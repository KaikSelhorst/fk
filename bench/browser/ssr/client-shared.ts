// What every framework's client (ssr/<fw>/client.*) shares: the page's
// props (the same seeded data the server rendered) and the timing hook the
// harness (../hydrate.ts) calls: window.go() hydrates and resolves with
// how long it took, up to the moment the framework is done.
import { buildLabels } from "../shared/data";

const rows = Number(new URLSearchParams(location.search).get("rows") ?? "1000");
export const props = { title: "rows", rows: buildLabels(rows), selected: 5 };

let t0 = 0;
let resolve: (ms: number) => void = () => {};
/** For hydration that ends asynchronously (React): called when it is done. */
export const finish = () => resolve(performance.now() - t0);

/** A synchronous hydration: done when it returns (and its microtasks ran). */
export function start(hydrate: () => unknown) {
  (window as any).go = async () => {
    t0 = performance.now();
    hydrate();
    await Promise.resolve();
    return performance.now() - t0;
  };
}

/** A hydration that finishes later (it calls finish()). */
export function startAsync(hydrate: () => unknown) {
  (window as any).go = () =>
    new Promise<number>((r) => {
      resolve = r;
      t0 = performance.now();
      hydrate();
    });
}
