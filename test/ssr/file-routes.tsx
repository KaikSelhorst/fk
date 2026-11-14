// fk/routes for test/ssr.test.tsx: pages whose load fails, rendered on the server.
import { ErrorBoundary } from "fk";
import { error, FileRouter, redirect, type RouteEntry, type RouteModule } from "fk/routes";

export const calls = { now: 0, later: 0 };
const page = (load: RouteModule["load"]): RouteModule => ({ default: (p: { data: unknown }) => <h1>data {String(p.data)}</h1>, load });

export const routes: RouteEntry[] = [
  { id: "now", kind: "page", dir: [], seg: "now", load: true, mod: page(() => { calls.now++; throw new Error("not signed in"); }) },
  { id: "later", kind: "page", dir: [], seg: "later", load: true, mod: page(async () => { calls.later++; await Bun.sleep(1); throw new Error("no database"); }) },
  { id: "fine", kind: "page", dir: [], seg: "fine", load: true, mod: page(async () => "ok") },
  // under a layout that catches errors: a Response thrown still answers the request
  {
    id: "guard",
    kind: "layout",
    dir: ["guarded"],
    seg: "",
    load: false,
    mod: { default: (p: { children?: any }) => <ErrorBoundary fallback={<p>caught</p>}>{p.children}</ErrorBoundary> },
  },
  { id: "throws", kind: "page", dir: ["guarded"], seg: "throws", load: true, mod: page(async () => { await Bun.sleep(1); throw redirect("/login"); }) },
  { id: "returns", kind: "page", dir: ["guarded"], seg: "returns", load: true, mod: page(() => redirect("/login")) },
  { id: "denied", kind: "page", dir: ["guarded"], seg: "denied", load: true, mod: page(() => { throw error({ code: "FORBIDDEN" }, 403); }) },
  { id: "broken", kind: "page", dir: ["guarded"], seg: "broken", load: true, mod: page(() => { throw new Error("db down"); }) },
];

export const App = (request: Request) => FileRouter({ routes, request });
