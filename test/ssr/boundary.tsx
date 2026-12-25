// ErrorBoundaries whose content fails while hydrating (#427), for test/ssr.test.tsx.
import { ErrorBoundary, For, resource, signal, Suspense } from "fk";

/** where Fails throws: on the server, in the browser */
export const fails = { now: true };
export const clicks: string[] = [];
export const shown = signal(true);
export const rows = signal([1, 2, 3]);
export const loads = { n: 0 };

const Fails = () => {
  if (fails.now) throw new Error("no data");
  return <i>data</i>;
};
const Report = () => (
  <>
    <h2>Report</h2>
    <button onClick={() => clicks.push("content")}>Print</button>
    <Fails />
  </>
);
const Card = () => (
  <button onClick={() => clicks.push("content")}>
    Card <Fails />
  </button>
);
const Failed = (p: { reset: () => void }) => (
  <button onClick={() => { clicks.push("retry"); p.reset(); }}>Try again</button>
);
const retry = (_: unknown, reset: () => void) => <Failed reset={reset} />;

/** content that fails after some of its nodes, inside its one element, and at once */
export const pages: Record<string, () => any> = {
  several: () => <main><b>before</b><ErrorBoundary fallback={retry}><Report /></ErrorBoundary><b>after</b></main>,
  one: () => <main><b>before</b><ErrorBoundary fallback={retry}><Card /></ErrorBoundary><b>after</b></main>,
  first: () => <main><b>before</b><ErrorBoundary fallback={retry}><Fails /></ErrorBoundary><b>after</b></main>,
  only: () => <main><ErrorBoundary fallback={retry}><Report /></ErrorBoundary></main>,
  suspense: () => <main><b>before</b><ErrorBoundary fallback={retry}><Suspense fallback="wait"><Report /></Suspense></ErrorBoundary><b>after</b></main>,
};

const Broken = (): any => {
  throw new Error("fallback");
};
/** a fallback that fails too: the boundary around it shows its own */
export const Nested = () => (
  <main>
    <ErrorBoundary fallback={(e: unknown) => <p>outer: {(e as Error).message}</p>}>
      <h1>Page</h1>
      <ErrorBoundary fallback={() => <Broken />}><Report /></ErrorBoundary>
      <p>end</p>
    </ErrorBoundary>
    <b>after</b>
  </main>
);

export const Rows = () => (
  <ul>
    <For each={rows}>
      {(n: number) => <ErrorBoundary fallback={<li>row {n} failed</li>}><li>row {n}</li>{n === 2 && <Fails />}</ErrorBoundary>}
    </For>
  </ul>
);

export const Toggled = () => (
  <main>
    {shown.value ? <ErrorBoundary fallback={<><p>one</p><p>two</p></>}><Report /></ErrorBoundary> : <p>off</p>}
  </main>
);

const Data = () => {
  const r = resource(async () => (loads.n++, "loaded"));
  return <p>{r.value}</p>;
};
/** resources before and after what fails, known by their place */
export const Resources = () => (
  <main>
    <ErrorBoundary fallback={<Data />}><Data /><Report /></ErrorBoundary>
    <Data />
  </main>
);

/** what the server wrote differs, and nothing fails: said */
export const where = { client: false };
const Side = () => (where.client ? <em>client</em> : <p>server</p>);
export const Differs = () => <main><ErrorBoundary fallback="failed"><Side /></ErrorBoundary></main>;
