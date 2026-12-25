// fk/routes for test/ssr.test.tsx: loads that fail under a layout's ErrorBoundary, in an app with no error page (#458).
import { ErrorBoundary, lazy, resource, signal, Suspense } from "fk";
import { FileRouter, serverLoad, type RouteEntry, type RouteModule } from "fk/internal/routes";

/** What the fallbacks' `reset` got as the error, the loads of After, and whether this is the server's module. */
export const seen = { errors: [] as unknown[], after: 0, server: false };

const Failed = (p: { error: Error; reset: () => void }) => {
  const n = signal(0);
  return (
    <section>
      <p>Failed: {p.error.message}</p>
      <button onClick={() => n.value++}>{() => n.value}</button>
      <button onClick={() => (seen.errors.push(p.error), p.reset())}>again</button>
    </section>
  );
};
const LazyFailed = lazy(async () => ({ default: Failed }));
const fallback = (e: Error, reset: () => void) => <Failed error={e} reset={reset} />;
// after the boundary: its data is found by its place among the page's resources
const After = () => {
  const r = resource(async () => (seen.after++, "after"));
  return <em>{() => r.value}</em>;
};
const layout = (id: string, C: (p: { children?: any }) => any): RouteEntry => ({ id, kind: "layout", dir: [id], seg: "", load: false, mod: { default: C } });
const layouts = [
  layout("plain", (p) => <main><ErrorBoundary fallback={fallback}><h2>Title</h2>{p.children}</ErrorBoundary><After /></main>),
  layout("inside", (p) => <main><ErrorBoundary fallback={fallback}><h2>Title</h2><Suspense fallback={<i>loading</i>}>{p.children}</Suspense></ErrorBoundary><After /></main>),
  layout("around", (p) => <main><Suspense fallback={<i>loading</i>}><ErrorBoundary fallback={fallback}>{p.children}</ErrorBoundary><After /></Suspense></main>),
  // a fallback whose code comes after the page hydrated
  layout("lazy", (p) => <main><ErrorBoundary fallback={(e: Error, reset: () => void) => <LazyFailed error={e} reset={reset} />}>{p.children}</ErrorBoundary><After /></main>),
  // the nearest boundary's fallback fails too: the one around it shows its own
  layout("nested", (p) => (
    <main>
      <ErrorBoundary fallback={fallback}>
        <ErrorBoundary fallback={(e: Error) => { throw new Error(`again, ${e.message}`); }}>{p.children}</ErrorBoundary>
      </ErrorBoundary>
      <After />
    </main>
  )),
];

const Title = (p: { data: { title: string } | undefined }) => <h1>{() => p.data?.title}</h1>;
const mods: Record<string, RouteModule> = {
  sync: { default: Title, load: () => { throw new Error("db down"); } },
  later: { default: Title, load: async () => { await Bun.sleep(1); throw new Error("db down"); } },
  unread: { default: () => <h1>no data read</h1>, load: async () => { throw new Error("db down"); } },
  // nothing for the page's data to say: the browser asks for it
  empty: { default: () => <h1>no data</h1>, load: () => undefined },
};
export const routes: RouteEntry[] = [
  { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => <p>home</p> } },
  ...layouts,
  ...layouts.flatMap((l) => Object.keys(mods).map((m): RouteEntry => ({ id: `${l.id}-${m}`, kind: "page", dir: l.dir, seg: m, load: true, mod: mods[m]! }))),
  // no load: its component's error is the server's alone
  { id: "server-only", kind: "page", dir: ["plain"], seg: "server-only", load: false, mod: { default: () => { if (seen.server) throw new Error("not here"); return <h1>in the browser</h1>; } } },
];

export const App = (request?: Request) => FileRouter({ routes, request, load: request && serverLoad });
