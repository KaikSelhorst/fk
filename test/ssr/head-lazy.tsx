// Head tags of lazy components the server rendered, for test/ssr.test.tsx.
import { ErrorBoundary, lazy, resource, signal, Suspense } from "fk";

export const shown = signal(true);
export const dialog = signal(false);

/** the browser's loads wait for `release()`, or `fail()` (the server's do not wait) */
export const hold = { on: false };
let waits: [() => void, (e: Error) => void][] = [];
export const release = () => waits.splice(0).forEach(([go]) => go());
export const fail = () => waits.splice(0).forEach(([, stop]) => stop(new Error("offline")));
const load = <T,>(component: T) =>
  lazy(async () => {
    if (hold.on) await new Promise<void>((go, stop) => waits.push([go, stop]));
    return { default: component as any };
  });

const Tags = (p: { of: string }) => (
  <>
    <title>{p.of}</title>
    <link rel="canonical" href={`/${p.of}`} />
    <meta name="robots" content={p.of} />
  </>
);
const product = () => (
  <article>
    <Tags of="chair" />
    <h1>Chair</h1>
  </article>
);

// (each its own lazy(): one loaded stays loaded)
const page = (Product: any, layout = false) => () => (
  <main>
    {layout ? <Tags of="shop" /> : null}
    <ErrorBoundary fallback={<p>failed</p>}>{() => (shown.value ? <Product /> : <i>other</i>)}</ErrorBoundary>
    {() => (dialog.value ? <Tags of="dialog" /> : null)}
  </main>
);
export const Page = page(load(product));
export const Layout = page(load(product), true);
export const Left = page(load(product));
export const Fails = page(load(product));
export const Dialog = page(load(product));

const Inner = load(product);
export const Nested = page(load(() => <section><Inner /></section>));

const data = () => {
  const v = resource(() => new Promise<string>((r) => setTimeout(() => r("chair"), 5)));
  return <div>{() => (v.value !== undefined ? <Tags of={v.value} /> : null)}</div>;
};
const streamed = (Product: any) => () => (
  <Suspense fallback="…">
    <Product />
  </Suspense>
);
export const Streamed = page(streamed(load(data)));
export const Waits = page(streamed(load(data)));

// one that leaves while another waits
const Gone = load(() => <meta name="gone" content="gone" />);
const Stays = load(() => <Tags of="stays" />);
export const Two = () => (
  <main>
    {() => (shown.value ? <Gone /> : null)}
    <Stays />
  </main>
);
