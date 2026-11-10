// A page with two slow Suspense boundaries (one inside the other), for check.ts.
import { resource, signal, Suspense } from "fk";

const wait = (ms: number, v: string) => () => new Promise<string>((r) => setTimeout(() => r(v), ms));
export const clicks = signal(0);

const Slow = (p: { ms: number; name: string; children?: any }) => {
  const v = resource(wait(p.ms, `${p.name} data`));
  return (
    <section>
      <title>{() => v.value}</title>
      <b>{() => v.value}</b>
      {p.children}
    </section>
  );
};

export const App = () => (
  <main>
    <title>page</title>
    <button onClick={() => clicks.value++}>clicked {() => clicks.value}</button>
    <Suspense fallback={<p>loading outer</p>}>
      <Slow ms={150} name="outer">
        <Suspense fallback={<p>loading inner</p>}>
          <Slow ms={300} name="inner" />
        </Suspense>
      </Slow>
    </Suspense>
  </main>
);
