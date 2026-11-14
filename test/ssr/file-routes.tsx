// fk/routes for test/ssr.test.tsx: pages whose load fails, rendered on the server.
import { FileRouter, type RouteEntry, type RouteModule } from "fk/routes";

export const calls = { now: 0, later: 0 };
const page = (load: RouteModule["load"]): RouteModule => ({ default: (p: { data: unknown }) => <h1>data {String(p.data)}</h1>, load });

export const routes: RouteEntry[] = [
  { id: "now", kind: "page", dir: [], seg: "now", load: true, mod: page(() => { calls.now++; throw new Error("not signed in"); }) },
  { id: "later", kind: "page", dir: [], seg: "later", load: true, mod: page(async () => { calls.later++; await Bun.sleep(1); throw new Error("no database"); }) },
  { id: "fine", kind: "page", dir: [], seg: "fine", load: true, mod: page(async () => "ok") },
];

export const App = (request: Request) => FileRouter({ routes, request });
