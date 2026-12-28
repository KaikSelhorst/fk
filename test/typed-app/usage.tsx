// What the routes' types check, wherever a route is used: each line marked
// as an expected error must be one (tsc fails if it is not), and nothing
// else may be. test/cli-commands.test.ts builds this app and runs tsc on it.
import { api } from "fk/api";
import type { JSX } from "fk";
import { resource } from "fk";
import { href, Navigate, navigate, params } from "fk/router";
import "./lib/global.css";
import card from "./lib/card.module.css";
import { error, formResult, locals, pages, prerender, server, sitemap, layoutData, type DataOf, type HandlerArgs, type LoadArgs, type LocalsOf, type MiddlewareArgs, type StandardSchema, publish } from "fk/routes";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const is = <T extends true>() => {};

// a layout's data in a page's load: parent(key), typed by the layout's load
export const postLoad = async ({ parent }: LoadArgs<"/posts/[slug]">) => {
  const posts = await parent("/posts/layout");
  is<Equal<typeof posts, { categories: string[]; since: Date }>>();
  // @ts-expect-error a layout that does not exist
  await parent("/blog/layout");
  // @ts-expect-error a page's key is no layout
  await parent("/posts/[slug]");
  return posts.categories;
};
// an endpoint has no layout: no parent
export const handler = (args: HandlerArgs<"/api/posts/[slug]">) => {
  // @ts-expect-error parent is a load's
  args.parent;
  return args.params.slug;
};

// locals: what the middleware of the folders above a file return, merged (a Response is not locals)
export const postLocals = ({ locals }: LoadArgs<"/posts/[slug]">) => {
  is<Equal<typeof locals, { requestId: number; reader: string; since: number }>>();
  return locals.reader;
};
export const endpointLocals = ({ locals }: HandlerArgs<"/api/posts/[slug]">) => {
  is<Equal<typeof locals, { requestId: number }>>();
  // @ts-expect-error the posts' middleware is not above /api
  return locals.reader;
};
export const innerMiddleware = ({ locals }: MiddlewareArgs<"/posts/middleware">) => {
  // the ones above it, not its own
  is<Equal<typeof locals, { requestId: number }>>();
};
// onResponse: the answer and the error; a Response replaces it, nothing else
export const after = ({ onResponse }: MiddlewareArgs<"/posts/middleware">) => {
  onResponse((response, error) => {
    is<Equal<typeof response, Response>>();
    is<Equal<typeof error, unknown>>();
    response.headers.set("x-reader", "1");
  });
  onResponse(async () => new Response("other"));
  // @ts-expect-error a value that is no Response replaces nothing
  onResponse(() => "other");
};
is<Equal<LocalsOf<"/login">, { requestId: number }>>();
is<Equal<LocalsOf<"/middleware">, {}>>();
// @ts-expect-error a page's key is no middleware
export type NotMiddleware = MiddlewareArgs<"/login">;

// a layout's data, read by its key below it: typed by its load
export function Categories() {
  const posts = layoutData("/posts/layout");
  // as the browser gets it: JSON, the Date a string (parent(), on the server, gives the Date)
  is<Equal<typeof posts.value, { categories: string[]; since: string }>>();
  is<Equal<DataOf<"/posts/layout">, { categories: string[]; since: string }>>();
  // a page's key gives its load's data too
  is<Equal<DataOf<"/posts/[slug]">["title"], string>>();
  const first: string | undefined = posts.value.categories[0];
  // @ts-expect-error a field its load does not return
  posts.value.tags;
  // @ts-expect-error a layout that does not exist
  layoutData("/blog/layout");
  // @ts-expect-error a page's key is no layout
  layoutData("/posts/[slug]");
  return <p>{first}</p>;
}

export async function usage(slug: string) {
  // links: a page's key and its parameters
  href("/posts/[slug]", { params: { slug } });
  href("/login");
  href(`/posts/${slug}`); // a path a page matches
  href("/posts/signals?tab=2");
  // @ts-expect-error a page that does not exist
  href("/post/[slug]", { params: { slug } });
  // @ts-expect-error a parameter missing
  href("/posts/[slug]");
  // @ts-expect-error a parameter of another name
  href("/posts/[slug]", { params: { id: slug } });
  // @ts-expect-error a path no page matches
  href(`/post/${slug}`);
  // @ts-expect-error an endpoint is no page
  href("/api/posts/[slug]", { params: { slug } });

  // a link is an <a>: href() checks a page's key, its parameters, a path
  <a href={href("/posts/[slug]", { params: { slug } })}>post</a>;
  <a href={href(`/posts/${slug}`)}>post</a>;
  <a href={href("/posts/signals")}>post</a>;
  <a href="https://github.com">elsewhere</a>;
  <a href="mailto:hi@example.com">mail</a>;
  <a href={String(Math.random())}>built at runtime: any string</a>;
  // @ts-expect-error a path no page matches
  href("/post/signals");
  // @ts-expect-error a parameter missing
  href("/posts/[slug]");
  // @ts-expect-error a page that does not exist
  href("/nope");
  // @ts-expect-error no scheme and no slash: a path relative to this page, not a site
  href("www.example.com");
  // the app's pages are offered for an <a href> (any string still goes)
  const offered: JSX.IntrinsicElements["a"]["href"] = "/dashboard";

  navigate("/posts/[slug]", { params: { slug } });
  navigate("/login", { replace: true });
  navigate("?tab=2");
  navigate(`/posts/${slug}`);
  // @ts-expect-error a path no page matches
  navigate(`/post/${slug}`);
  // @ts-expect-error a parameter missing
  navigate("/posts/[slug]");
  // @ts-expect-error a page that does not exist
  navigate("/settings");

  <Navigate href="/posts/[slug]" params={{ slug }} />;
  <Navigate href="/login" />;
  // @ts-expect-error a path no page matches
  <Navigate href="/anything" />;
  // @ts-expect-error a parameter missing
  <Navigate href="/posts/[slug]" />;
  // @ts-expect-error a page that does not exist
  <Navigate href="/settings" />;

  // a component's parameters, by its route file's key
  const p = params<"/posts/[slug]">();
  is<Equal<typeof p.value, { slug: string }>>();
  // @ts-expect-error a key no file has
  params<"/posts/[id]">().value.id;

  // calls: the return of the endpoint's method, as JSON
  const res = await api.get("/api/posts/[slug]", { params: { slug } });
  const post = await res.json();
  is<Equal<typeof post, { slug: string; title: string; likes: number; at: string }>>();
  const liked = await (await api.post("/api/posts/[slug]", { params: { slug } })).json();
  is<Equal<typeof liked, { slug: string; likes: number }>>();
  // @ts-expect-error the file exports no DELETE
  api.delete("/api/posts/[slug]", { params: { slug } });
  // @ts-expect-error a parameter missing
  api.get("/api/posts/[slug]");
  // @ts-expect-error a page is no endpoint
  api.get("/posts/[slug]", { params: { slug } });

  // each status's body, from the endpoint's error() calls
  const me = await api.get("/api/me/[slug]", { params: { slug } });
  // @ts-expect-error a status the endpoint never answers
  if (me.status === 409) return;
  if (me.status === 401) is<Equal<Awaited<ReturnType<typeof me.json>>, { code: "AUTH"; message: "sign in" }>>();
  else if (me.status === 403) is<Equal<Awaited<ReturnType<typeof me.json>>, { code: "FORBIDDEN" }>>();
  else is<Equal<Awaited<ReturnType<typeof me.json>>, { slug: string; title: string; likes: number; at: string }>>();
}

// a load's parameters, by its file's key
export const load = ({ params }: LoadArgs<"/posts/[slug]">) => params.slug.toUpperCase();
// @ts-expect-error a key that is no file
export const wrong = ({ params }: LoadArgs<"/posts/[id]">) => params;

// server functions: called as written, their result as JSON gives it back
const like = server(async (slug: string, times: number) => ({ slug, times, at: new Date(0) }));
const forget = server(async (_slug: string) => {});
const maybe = server(async (slug: string) => (slug === "" ? undefined : { slug }));
const refuse = server(async (slug: string) => {
  if (slug === "") throw error({ code: "EMPTY" }, 400);
  return slug.length > 9 ? error({ code: "LONG" }, 400) : { slug };
});
const at = server(async (when: Date) => when);
const subscribe = server(async (form: FormData) => String(form.get("email")));
const withMore = server(async (form: FormData, more: string) => String(form.get("a")) + more);
const nested = server(async (o: { form: FormData }) => String(o.form.get("a")));
/** A call's data: what it resolves, its error checked first. */
type CallData<F extends (...a: never) => Promise<unknown>> = Extract<Awaited<ReturnType<F>>, { error?: undefined }>["data"];
export async function calls() {
  is<Equal<CallData<typeof like>, { slug: string; times: number; at: string }>>();
  is<Equal<CallData<typeof forget>, undefined>>();
  is<Equal<CallData<typeof maybe>, { slug: string } | undefined>>();
  // an error() it returns is the call's `error`, typed; its data the rest
  is<Equal<CallData<typeof refuse>, { slug: string }>>();
  const r = await refuse("x");
  if (r.error !== undefined) is<Equal<typeof r.error, { code: "LONG" }>>();
  else is<Equal<typeof r.data, { slug: string }>>();
  await like("signals", 2);
  // @ts-expect-error an argument of another type
  await like("signals", "2");
  // @ts-expect-error an argument missing
  await like("signals");
  // @ts-expect-error a Date does not cross as itself (JSON makes it a string)
  await at(new Date());
  // a form: its FormData; its url, the form's action
  is<Equal<CallData<typeof subscribe>, string>>();
  await subscribe(new FormData());
  is<Equal<typeof subscribe.url, string>>();
  // @ts-expect-error a FormData goes alone, as a form's body
  await withMore(new FormData(), "x");
  // @ts-expect-error nor inside an object (JSON would make it {})
  await nested({ form: new FormData() });
}
// formResult: what the function gave, `{ data }` or the error()s it returns, typed
export const results = () => {
  const r = formResult(refuse).value;
  is<Equal<typeof r, { data: { slug: string }; error?: undefined; status?: undefined } | { error: { code: "LONG" }; status: 400; data?: undefined } | undefined>>();
  if (r?.error) is<Equal<typeof r.error.code, "LONG">>();
  // none typed (only thrown): any JSON object, its fields unknown (an object: `!error` tells the data)
  is<Equal<NonNullable<ReturnType<typeof formResult<typeof subscribe>>["value"]>["error"], { readonly [key: string]: unknown } | undefined>>();
  // its data JSON's, as a call's
  is<Equal<NonNullable<ReturnType<typeof formResult<typeof like>>["value"]>["data"], { slug: string; times: number; at: string } | undefined>>();
  // @ts-expect-error a function that is no server function
  formResult(async () => 1);
};
// locals: the root's by default; a folder's, typed by its middleware and those above it
export const fnLocals = () => {
  is<Equal<ReturnType<typeof locals>, { requestId: number }>>();
  is<Equal<ReturnType<typeof locals<"/posts">>, { requestId: number; reader: string; since: number }>>();
  // @ts-expect-error a folder with no middleware of its own
  locals<"/api">();
};

// prerender(): its list typed by the page's or the endpoint's key (an endpoint written once)
export const staticPosts = prerender<"/posts/[slug]">(() => [{ slug: "hello" }]);
// @ts-expect-error a parameter the page does not have
export const wrongParam = prerender<"/posts/[slug]">(() => [{ id: "1" }]);
export const endpointPaths = prerender<"/api/posts/[slug]">(() => [{ slug: "hello" }]);
// @ts-expect-error a parameter the endpoint does not have
export const endpointWrong = prerender<"/api/posts/[slug]">(() => [{ id: "1" }]);
// @ts-expect-error a layout's key is neither
export const notRoute = prerender<"/posts/layout">(() => []);
export const listedAsync = prerender<"/posts/[slug]">(async () => [{ slug: "a" }], { only: true });
export const noParams = prerender();

// sitemap(): each path checked against the pages; one built at runtime goes
export const sitemaps = async (slug: string, fromDb: string) => [
  await sitemap("https://acme.com", ["/", "/dashboard", "/posts/hello", `/posts/${slug}`, "/login?next=1", fromDb]),
  await sitemap("https://acme.com", [...(await pages()), { path: "/posts/a", lastmod: "2026-12-01" }, { path: fromDb, lastmod: new Date() }]),
  // @ts-expect-error a path no page matches
  await sitemap("https://acme.com", ["/abuot"]),
  // @ts-expect-error a key is no path
  await sitemap("https://acme.com", [{ path: "/posts/[slug]" }]),
  // @ts-expect-error in an entry too, among others
  await sitemap("https://acme.com", [...(await pages()), { path: "/dashbaord", lastmod: "2026-12-01" }]),
];

// CSS imported from code (fk-env.d.ts): a CSS module's classes as strings, read-only
export const cardClass: string | undefined = card.card;
// @ts-expect-error its names are the file's, not to be set
card.card = "x";
// @ts-expect-error a class is a string
export const notNumber: number | undefined = card.card;

// a call's error, read the ways people write it: by its tag, by its status, by `!error`; with a schema's issues among them
type Issue = { message: string; path: (string | number)[] };
declare const SignIn: StandardSchema<{ email: string }, { email: string }>;
const signIn = server(SignIn, async ({ email }) => (email === "" ? error({ tag: "BUSY" }, 503) : email === "x" ? error({ tag: "TAKEN", email }, 409) : { ok: true }));
const checked = server(SignIn, async () => ({ ok: true }));
const bare = server(async (n: number) => ({ n }));
export async function errorsRead() {
  const { data, error: e, status } = await signIn({ email: "a" });
  if (e?.tag === "BUSY") is<Equal<typeof e.tag, "BUSY">>();
  if (e?.tag === "TAKEN") is<Equal<typeof e.email, "x">>();
  if (status === 422) is<Equal<typeof e.issues, Issue[]>>();
  if (e === undefined) is<Equal<typeof data, { ok: boolean }>>();
  if (!e) is<Equal<typeof data, { ok: boolean }>>();
  // @ts-expect-error a tag it never gives
  if (e?.tag === "NOPE") e;
  // @ts-expect-error its data before its error is checked
  data.ok;
  // a schema, no error() of its own: its issues by the status, its data by !error
  const q = await checked({ email: "a" });
  if (q.status === 422) is<Equal<typeof q.error.issues, Issue[]>>();
  if (!q.error) is<Equal<typeof q.data, { ok: boolean }>>();
  // neither: any JSON object (a middleware's error()), its data by !error
  const p = await bare(1);
  if (!p.error) is<Equal<typeof p.data, { n: number }>>();
  if (p.error) is<Equal<typeof p.error.code, unknown>>();
  // formResult: each field read across the errors, no narrowing needed
  const r = formResult(signIn);
  is<Equal<NonNullable<NonNullable<typeof r.value>["error"]>["issues"], Issue[] | undefined>>();
}

// a resource fetching a server function holds its data, in every way the fetcher is written
export function resources() {
  const a = resource(() => "x", (slug) => refuse(slug));
  is<Equal<typeof a.value, { slug: string } | undefined>>();
  const b = resource(() => "x", async (slug) => refuse(slug));
  is<Equal<typeof b.value, { slug: string } | undefined>>();
  const c = resource(() => like("x", 1));
  is<Equal<typeof c.value, { slug: string; times: number; at: string } | undefined>>();
  // what the fetcher makes of it is its own
  const d = resource(() => "x", async (slug) => (await refuse(slug)).data?.slug.length);
  is<Equal<typeof d.value, number | undefined>>();
  // anything else as before
  const e = resource(() => Promise.resolve({ n: 1 }));
  is<Equal<typeof e.value, { n: number } | undefined>>();
}

// publish(): a socket file's key, and its parameters apart
export function sockets(room: string) {
  publish("/api/rooms/[room]/socket", { params: { room } }, "chat", "hi");
  publish("/api/live/socket", "all", "hi");
  // @ts-expect-error its parameters
  publish("/api/rooms/[room]/socket", "chat", "hi");
  // @ts-expect-error another file's parameter
  publish("/api/rooms/[room]/socket", { params: { slug: room } }, "chat", "hi");
  // @ts-expect-error a path written with the parameter in it: read again, it could be another room
  publish(`/api/rooms/${room}/socket`, "chat", "hi");
  // @ts-expect-error a file with no socket
  publish("/api/posts/[slug]", { params: { slug: room } }, "chat", "hi");
}
