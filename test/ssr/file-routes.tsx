// fk/routes for test/ssr.test.tsx: pages whose load fails, rendered on the server.
import { ErrorBoundary } from "fk";
import { Navigate } from "fk/router";
import { error, FileRouter, redirect, serverLoad, layoutData, type RouteEntry, type RouteModule } from "fk/internal/routes";

export const calls = { now: 0, later: 0, team: 0 };
const page = (load: RouteModule["load"]): RouteModule => ({ default: (p: { data: unknown }) => <h1>data {String(p.data)}</h1>, load });

export const routes: RouteEntry[] = [
  { id: "now", kind: "page", dir: [], seg: "now", load: true, mod: page(() => { calls.now++; throw new Error("not signed in"); }) },
  { id: "later", kind: "page", dir: [], seg: "later", load: true, mod: page(async () => { calls.later++; await Bun.sleep(1); throw new Error("no database"); }) },
  { id: "fine", kind: "page", dir: [], seg: "fine", load: true, mod: page(async () => "ok") },
  // a page that reads its data at once, as most do: no `data ?` guard
  {
    id: "direct",
    kind: "page",
    dir: [],
    seg: "direct",
    load: true,
    mod: { default: (p: { data: { title: string } }) => <h1>{p.data.title}</h1>, load: async () => (await Bun.sleep(1), { title: "Signals" }) },
  },
  // an error that is no lack of data: no load to wait for
  { id: "throws", kind: "page", dir: [], seg: "throws", load: false, mod: { default: () => { throw new Error("a bug"); } } },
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
  // a page that never reads its data: its load's 404 is the answer all the same (it was a 200)
  { id: "unread-now", kind: "page", dir: ["unread"], seg: "now", load: true, mod: { default: () => <h1>no data read</h1>, load: () => { throw error({ missing: true }, 404); } } },
  { id: "unread-later", kind: "page", dir: ["unread"], seg: "later", load: true, mod: { default: () => <h1>no data read</h1>, load: async () => { await Bun.sleep(1); throw error({ missing: true }, 404); } } },
  { id: "unread-error", kind: "page", dir: ["unread"], seg: "error", load: true, mod: { default: () => <h1>no data read</h1>, load: async () => { await Bun.sleep(1); throw new Error("db down, unread"); } } },
  // a <Navigate> rendered: the FileRouter ends the page with its redirect (pageResponse then answers a 500 naming the load's redirect())
  {
    id: "navigates",
    kind: "page",
    dir: ["guarded"],
    seg: "navigates",
    load: false,
    mod: { default: () => <>{() => (false ? <>never</> : <Navigate href="/posts/[slug]" params={{ slug: "a b" }} />)}</> },
  },
  { id: "broken", kind: "page", dir: ["guarded"], seg: "broken", load: true, mod: page(() => { throw new Error("db down"); }) },
  // a layout's data read below it, through a layout with no load, by its key
  {
    id: "team",
    kind: "layout",
    dir: ["team"],
    seg: "",
    load: true,
    mod: { default: (p: { data: { name: string }; children?: any }) => <section data-team={p.data.name}>{p.children}</section>, load: async () => (calls.team++, await Bun.sleep(1), { name: "fk team" }) },
  },
  { id: "inner", kind: "layout", dir: ["team", "inner"], seg: "", load: false, mod: { default: (p: { children?: any }) => <div class="inner">{p.children}</div> } },
  {
    id: "member",
    kind: "page",
    dir: ["team", "inner"],
    seg: "member",
    load: false,
    mod: {
      default: () => {
        const team = layoutData("/team/layout") as { value: { name: string } };
        return <h1>member of {team.value.name}</h1>;
      },
    },
  },
  // a page's load using its layout's (parent): the layout's load runs once
  {
    id: "stats",
    kind: "page",
    dir: ["team"],
    seg: "stats",
    load: true,
    mod: page(async ({ parent }) => `${((await parent("/team/layout")) as { name: string }).name} stats`),
  },
  { id: "lost", kind: "page", dir: ["team"], seg: "lost", load: true, mod: page(async ({ parent }) => parent("/guarded/layout")) },
  // a layout that redirects: a page waiting for it goes there too
  { id: "gate", kind: "layout", dir: ["gate"], seg: "", load: true, mod: { default: (p: { children?: any }) => p.children, load: () => redirect("/login") } },
  { id: "inside", kind: "page", dir: ["gate"], seg: "inside", load: true, mod: page(async ({ parent }) => (await parent("/gate/layout"), "never")) },
  {
    id: "stray",
    kind: "page",
    dir: ["team"],
    seg: "stray",
    load: false,
    mod: { default: () => <h1>{String(layoutData("/elsewhere/layout").value)}</h1> },
  },
];

export const App = (request: Request) => FileRouter({ routes, request, load: serverLoad });
