// Resources for test/ssr.test.tsx: loaded on the server, sent to the browser.
import { resource, signal, Suspense } from "fk";

export const loads = { n: 0 };
export const id = signal(1);

const User = () => {
  const user = resource(id, async (id: number) => {
    loads.n++;
    await new Promise((r) => setTimeout(r, 5));
    return { name: `user ${id}`, tags: ["a", "<b>"] };
  });
  return (
    <section>
      <h2>{() => user.value?.name ?? "loading"}</h2>
      <p>{() => user.value?.tags.join(",")}</p>
    </section>
  );
};

export const Data = () => (
  <div>
    <Suspense fallback={<p>loading…</p>}>
      <User />
    </Suspense>
  </div>
);

// a resource the browser makes and the server did not (#193): the boundary waits on its first run while hydrating
export const browserOnly = { on: false, resolve: (_: string) => {} };
const Extra = () => {
  if (!browserOnly.on) return <b>server</b>;
  const r = resource(() => new Promise<string>((res) => (browserOnly.resolve = res)));
  return <b>{() => r.value ?? "server"}</b>;
};
export const Waits = () => (
  <div>
    <Suspense fallback={<i>loading…</i>}>
      <Extra />
    </Suspense>
  </div>
);

// values JSON does not keep as they are (#214): the server renders what the browser hydrates
const Kinds = () => {
  const v = resource(async () => ({ d: new Date(0), m: new Map([["a", 1]]) }));
  return <p>{() => (v.value === undefined ? "" : `${typeof v.value.d} ${v.value.m instanceof Map ? "map" : "object"}`)}</p>;
};
export const Typed = () => (
  <Suspense fallback={<i>…</i>}>
    <Kinds />
  </Suspense>
);
const Big = () => {
  const v = resource(async () => 1n);
  return <p>{() => (v.error as Error | undefined)?.message ?? String(v.value)}</p>;
};
export const BigValue = () => <Big />;
