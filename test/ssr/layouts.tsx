// fk/routes for test/ssr.test.tsx: pages inside layouts, rendered on the server and hydrated.
import { Suspense } from "fk";
import { error, errorPages, FileRouter, pageResponse, serverLoad, type ErrorProps, type RouteEntry, type RouteFailure } from "fk/internal/routes";

const Root = (p: { children?: any }) => (
  <div class="page">
    <header>
      <a href="/">blog</a>
    </header>
    <main>{p.children}</main>
  </div>
);
const Posts = (p: { children?: any }) => <section class="posts">{p.children}</section>;

export const routes: RouteEntry[] = [
  { id: "root", kind: "layout", dir: [], seg: "", load: false, mod: { default: Root } },
  // a page of several nodes (a fragment), its title going to the head
  { id: "home", kind: "page", dir: [], seg: "", load: false, mod: { default: () => (<><title>blog</title><h1>Posts</h1><ul><li>a</li><li>b</li></ul></>) } },
  // two layouts deep, with data
  { id: "posts", kind: "layout", dir: ["posts"], seg: "", load: false, mod: { default: Posts } },
  { id: "post", kind: "page", dir: ["posts"], seg: "[slug]", load: true, mod: { default: (p: { data: string }) => <article><h1>{p.data}</h1></article>, load: () => "Signals" } },
  // the posts' error page, inside their layout
  { id: "error", kind: "error", dir: ["posts"], seg: "", load: false, mod: { default: (p: ErrorProps<{ message: string }>) => <p class="error">{p.status} {p.body?.message}</p> } },
  // a layout with a Suspense around its pages: the shell is sent before their loads end (#437)
  { id: "late", kind: "layout", dir: ["late"], seg: "", load: false, mod: { default: (p: { children?: any }) => <section class="late"><title>Late</title><Suspense fallback={<i>Loading…</i>}>{p.children}</Suspense></section> } },
  { id: "late-post", kind: "page", dir: ["late"], seg: "[slug]", load: true, mod: { default: (p: { data: string }) => <h1>{p.data}</h1>, load: async ({ params }) => {
    loads.n++;
    if (params.slug === "now") return error({ message: "Not now" }, 404);
    await Bun.sleep(5);
    if (params.slug === "boom") throw new Error("the database is down");
    return params.slug === "nope" ? error({ message: "No such post" }, 404) : "Signals";
  } } },
];
export const loads = { n: 0 };
export const lateError: RouteEntry = { id: "late-error", kind: "error", dir: ["late"], seg: "", load: false, mod: { default: (p: ErrorProps<{ message: string }>) => <p class="error"><title>{"Error " + p.status}</title>{p.status} {p.body?.message}</p> } };

export const App = (request?: Request, failure?: RouteFailure, all = routes) => FileRouter({ routes: all, request, failure, load: request && serverLoad, errors: errorPages });

/** A request answered as fk's generated server does. */
export const answer = (request: Request, renderToResponse: (code: () => unknown, options: object) => Promise<Response>, all = routes) =>
  pageResponse(all, request, (failure) => renderToResponse(() => App(request, failure, all), { request, client: "/client.js" }));

