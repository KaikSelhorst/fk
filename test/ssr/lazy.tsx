// lazy() for test/ssr.test.tsx.
import { lazy } from "fk";

export const loads = { n: 0 };
let arrive: (() => void) | null = null;
/** the browser's load waits for `release()` (the server's does not wait) */
export const hold = { on: false };
export const release = () => arrive?.();

const Chart = lazy(async () => {
  loads.n++;
  if (hold.on) await new Promise<void>((r) => (arrive = r));
  return { default: (p: { n: number }) => <figure>chart {p.n}</figure> };
});

export const Page = () => (
  <article>
    <h3>page</h3>
    <Chart n={7} />
  </article>
);

export const preload = () => (Chart as any).preload();
