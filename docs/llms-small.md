# fk: compact reference

> fk is a reactive web framework for Bun. Components run once; a signal's `.value` read in JSX updates that text or attribute alone, with no virtual DOM. An app is a `routes/` folder (pages rendered on the server and hydrated, layouts, loads, server functions, endpoints, middleware, sessions, WebSockets), built with one CLI (`fk dev`, `fk build`) for a Bun server, a Cloudflare Worker or a static site.

This file is the whole API in short, for an assistant to keep in context. Each guide in full: https://fk.selhorst.dev/llms.txt (index) and https://fk.selhorst.dev/llms-full.txt (all of them).

## Rules: what assistants get wrong

- **A component runs once.** No re-render, no hooks, no dependency arrays. Read `.value` where it is shown (in JSX, a function, a memo): that read updates alone. A value read once in the component's body, outside JSX and functions, stays as it was (the compiler warns).
- **State is a signal:** `const count = signal(0)`, read and written as `count.value`. Not `useState`, not `count()`, not `setCount`.
- **HTML's own names:** `class` and `for` (`className`, `htmlFor` are errors), `onClick`/`onInput` for events, `<a href>` for links (the router takes them over: no `Link` component), `.map()` for a list, `<title>`/`<meta>` written anywhere for the head (no `Head` component).
- **No directives:** no `"use client"`, `"use server"`, `"use cache"`. Server code is `server(fn)` from `fk/routes`; a page's data is its `load`.
- **No implicit cache:** nothing is cached or made static unless asked (`prerender()`, a `cache-control` header set in middleware).
- **One way each:** a conditional is `?:` or `&&` (no `Show`), a list is `.map()` or `<For>` (no `Index`), a link is `<a href>`.
- **Bun, not Node:** `bun add`, `bun test`, `bunx fk`; not `npm`/`npx`. The server may use Bun's APIs (`Bun.file`, `Bun.write`, `bun:sqlite`), except in a Cloudflare build.
- **Imports:** core from `"fk"`; files routing from `"fk/routes"`; navigation from `"fk/router"`; `"fk/api"`, `"fk/i18n"`, `"fk/animate"`, `"fk/sound"`, `"fk/virtual"`, `"fk/server"`. Never `fk/internal`.

## Setup

```sh
bun add git+ssh://git@github.com/KaikSelhorst/fk.git#v0.57.4
```

tsconfig.json: `"jsx": "react-jsx"`, `"jsxImportSource": "fk"`, `"module": "Preserve"`, `"moduleResolution": "bundler"`, `"types": ["bun"]`, `"lib": ["ESNext", "DOM", "DOM.Iterable"]`.

package.json scripts: `"dev": "fk dev"`, `"build": "fk build"`, `"start": "bun dist/server.js"`.

Tests (`bun test`): bunfig.toml `[test] preload = ["fk/ssr-plugin"]`, then `renderToString` from `fk/server`:

```tsx
import { expect, test } from "bun:test";
import { renderToString } from "fk/server";

test("Price", async () => {
  expect(await renderToString(() => <Price cents={1999} />)).toContain("19.99");
});
```

## Reactivity

```tsx
import { batch, effect, memo, onCleanup, selector, signal, untrack } from "fk";

const first = signal("Ada");
const full = memo(() => `${first.value} Lovelace`); // lazy, cached, recomputed when read after a change
const stop = effect((previous?: string) => {         // runs now and after each change (never on the server)
  onCleanup(() => {});                               // before the next run, and when stopped
  return full.value;                                 // the next run's `previous`
});
first.value = "Augusta";                             // the effect runs
batch(() => { first.value = "A"; first.value = "B"; }); // one update
untrack(() => first.value);                          // read without subscribing; also first.peek()
stop();

signal(user, { equals: (a, b) => a.id === b.id });   // custom equality; { equals: false } always notifies
const isSelected = selector(selectedId);              // isSelected(row.id): only two rows update on a change
```

`root((dispose) => …)` owns what it creates; `owner()` and `withOwner(o, fn)` keep the owner across an `await` (so `onCleanup` and context still work).

Stores: nested data changed in place, reactive per property.

```tsx
import { store, unwrap } from "fk";

const state = store({ todos: [{ text: "Write docs", done: false }], filter: "all" });
state.todos.push({ text: "Ship", done: false }); // the list adds one row (a .map() in the store's own file; elsewhere, <For each={state.todos}>)
state.todos[0].done = true;                       // one checkbox updates
worker.postMessage(unwrap(state.todos));          // the plain object, for structuredClone/postMessage
```

A `Date`, `Map` or `Set` in a store is kept as is: assign a new one to update.

## Components and JSX

```tsx
import { context, onCleanup, onMount, signal, type Children } from "fk";

const Card = (p: { title: string; children?: Children }) => (
  <section>
    <h2>{p.title}</h2>                     {/* live: p.title updates if the parent's value changes */}
    {p.children}
  </section>
);

const Field = ({ label, ...rest }: { label: string; name: string }) => <label>{label}<input {...rest} /></label>; // destructuring is fine

const Search = () => {
  let input!: HTMLInputElement;
  const query = signal("");
  onMount(() => input.focus());            // in the browser, once in the page
  onCleanup(() => {});                     // when the component goes away
  return (
    <input
      ref={(el) => (input = el)}
      value={query.value}
      onInput={(e) => (query.value = e.currentTarget.value)}
      class={{ search: true, empty: query.value === "" }}  // class: a string or an object
      style={{ color: "red", "--size": 2 }}               // style: a string or an object, CSS variables too
    />
  );
};

const Theme = context("light");            // read as Theme.value; provide with <Theme value={x}>…</Theme>
```

- `innerHTML={html}` sets raw HTML (escape it yourself). Text and attributes are escaped; `javascript:` URLs are dropped.
- Custom events: `on:cart-add={(e) => …}`, typed by `declare module "fk" { interface CustomEvents { "cart-add": CustomEvent<{ id: string }> } }`.
- Outside JSX: `insert(el, () => <b>{x.value}</b>)` (live), `resolve(<Comp />)` (the nodes, now). Mount: `render(() => <App />, el)`; over server HTML: `hydrate(() => <App />)`.

## Control flow

```tsx
import { Dynamic, ErrorBoundary, For, lazy, Match, Portal, Suspense, Switch } from "fk";

const Chart = lazy(() => import("./Chart"));   // its own chunk; Chart.preload() on hover

const Page = () => (
  <>
    {user.value ? <p>Hi {user.value.name}</p> : <SignIn />}
    {cart.value.length > 0 && <Checkout />}

    <Switch fallback={<p>Signed out</p>}>
      <Match when={session.value?.admin}>{(admin) => <AdminBar since={admin.since} />}</Match>
      <Match when={session.value?.user}>{(user) => <p>Hello, {user.name}</p>}</Match>
    </Switch>

    <ul>{todos.value.map((t) => <Todo todo={t} />)}</ul>  {/* keyed rows already */}
    <For each={todos.value} fallback={<p>Nothing</p>}>{(todo, i) => <li>{i.value + 1}. {todo.text}</li>}</For>
    {/* refetched objects: match by id, row is a signal */}
    <For each={rows.value} by={(r) => r.id}>{(row) => <Row row={row.value} />}</For>
    {/* by position: i is a number, an input keeps its focus */}
    <For each={names.value} by="index">{(name, i) => <input value={name.value} />}</For>

    <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Retry: {error.message}</button>}><Chart /></ErrorBoundary>
    <Dynamic component={editing.value ? Editor : Viewer} post={post.value} />
    <Portal mount={document.getElementById("toasts")!}><Toast /></Portal>  {/* the body by default */}
    <Suspense fallback={<p>Loading…</p>}><Chart /></Suspense>
  </>
);
```

Long lists: `import { VirtualList } from "fk/virtual"`, `<VirtualList each={users} rowHeight={40} height={600}>{(user, index) => <div>{user.value.name}</div>}</VirtualList>`.

## Head and status

`<title>`, `<meta>`, `<link>` written in any component go to `<head>`; the deepest one per key wins and is removed when its component goes. `<html lang="en" />` sets the document's language. `<Status code={404} />` (from `fk`) sets the status in a server of your own; with `routes/`, a status comes from the load (`return error(…, 404)`).

## Styles, fonts, animations, sound

- CSS modules: `import s from "./card.module.css"` then `class={s.card}` (`composes`, `:global()` work). Global CSS: `import "./global.css"` in a layout. Tailwind: `bun add -d tailwindcss bun-plugin-tailwind`, bunfig `[serve.static] plugins = ["bun-plugin-tailwind"]`, `@import "tailwindcss";`.
- Fonts: a plain `@font-face` with a local `url("./fonts/x.woff2")`, or `import "@fontsource-variable/inter"`; `fk build` preloads it and adds a size-matched fallback.
- Animations: `enter`/`leave` on any element that comes and goes (a branch, a list row).

```tsx
import { fade, fly, scale, slide } from "fk/animate";

<div class="toast" enter={fly({ y: 8 })} leave={fade}>…</div>;
<div leave={(el) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200)}>…</div>; // any function returning an Animation or a Promise
<div class="toast" leave>…</div>; // CSS only: @starting-style for the entry, [data-leaving] for the exit
```

- Sound: `const ui = sounds({ like: { notes: "scale", length: 0.09 }, sent: file("/sent.mp3") })` from `fk/sound`, then `ui.like()`; off until `soundSetting.value = "on"`.
- Page transitions: CSS only, `@view-transition { navigation: auto; }` and `view-transition-name`.

## Unstyled components: attributes bound to a signal

Give the attribute the signal itself (not `.value`); fk adds roles, `aria-*`, keys and focus. Style by HTML/ARIA state (`[open]`, `:popover-open`, `[aria-selected="true"]`, `[data-closing]`).

| attribute | on | the signal holds |
| --- | --- | --- |
| `modal` | `<dialog>` | whether it is open |
| `popover` | any element | whether it is open |
| `opens`, `closes` | `<button>` | what it opens or closes (with `value` for one of many) |
| `tab` + `tabpanel` | `<button>`, panel | the selected tab's `value` |
| `toggle` | `<button>` | a boolean (`aria-pressed`) |
| `menu`, `contextmenu` | any element | whether the menu is open |
| `listbox`/`combobox` + `option` | list / `<input>`, items | the chosen/active `value` |
| `tooltip` + `shows` | tip, trigger | the shown tip's `value` |
| `toast` | each message | the list of messages (`data-duration` ms) |
| `open` | `<details>` | which are open (one value: an accordion) |

```tsx
const editing = signal(false);
const tab = signal("account");

const Profile = () => (
  <>
    <button opens={editing}>Edit</button>
    <dialog modal={editing}><h3>Edit profile</h3><button closes={editing}>Cancel</button></dialog>

    <button tab={tab} value="account">Account</button>
    <button tab={tab} value="billing">Billing</button>
    <div tabpanel={tab} value="account">…</div>
    <div tabpanel={tab} value="billing">…</div>
  </>
);
```

`role="toolbar"` and `role="menubar"` get their keyboard behaviour as written. A checkbox, switch, radio, slider or select is the platform's element.

## routes/: files

| file | what it is |
| --- | --- |
| `routes/index.tsx` | page at `/` (default export: the component) |
| `routes/posts/[slug].tsx` | `/posts/:slug` |
| `routes/docs/[...path].tsx` | the rest of the path as one string |
| `routes/posts/[slug].json.ts` | `/posts/x.json` (`slug` is `"x"`) |
| `routes/layout.tsx` | wraps its folder's pages (`p.children`); may have a `load` |
| `routes/error.tsx` | the error page of its folder (`ErrorProps`: `status`, `body`) |
| `routes/middleware.ts` | runs before every request under its folder; returns locals |
| `routes/api/likes.ts` | endpoint: exports `GET`, `POST`… (no default export) |
| `routes/api/[...rest].ts` | a mounted router: `export const fetch = app.fetch` (Hono…) |
| `routes/chat/[room]/socket.ts` | a WebSocket at its path (`/chat/:room/socket`): any route file that exports `socket` |
| `routes/session.ts` | what a session holds: `export default sessions<{ userId: string }>()` (in `routes/` itself) |
| `routes/i18n.ts` | the locales: `export default locales({ … })` (in `routes/` itself) |
| `routes/_x.ts`, `routes/.x` | not routes (helpers, server functions) |

Route keys type everything: `"/posts/[slug]"`, `"/posts/layout"`, `"/admin/middleware"`. Renaming a file makes every stale key a type error.

## Pages: load, layouts, errors, static

```tsx
// routes/posts/[slug].tsx
import { error, redirect, type LoadArgs, type PageProps } from "fk/routes";

export const load = async ({ params, parent, locals, url, request }: LoadArgs<"/posts/[slug]">) => {
  const post = await db.post(params.slug);            // server only: the browser's build drops load and its imports
  if (!post) return error({ message: "No such post" }, 404); // the nearest error.tsx shows, status 404
  if (post.movedTo) return redirect(`/posts/${post.movedTo}`);
  const categories = await parent("/posts/layout");    // the layout's data (its load runs once per request)
  return { post, categories };
};

export default (p: PageProps<typeof load>) => (
  <article>
    <title>{p.data.post.title}</title>
    <h1>{p.data.post.title}</h1>
  </article>
);
```

- `data` reaches the browser as JSON (a `Date` becomes a string).
- In a helper a load calls, `throw redirect(…)` / `throw error(…)`; in the load itself, `return` them (typed).
- A layout's load runs again only when its folder's part of the path changes. Any component under it: `layoutData("/posts/layout").value`.
- A layout's load does **not** guard the pages below: guard a folder with `middleware.ts`.
- Static: `export const paths = prerender()` (no parameters) or `prerender<"/posts/[slug]">(async () => [{ slug: "a" }], { only: true })`. `fk build --static` writes a site with no server.
- Sitemap: `routes/sitemap.xml.ts`: `export const GET = async () => sitemap("https://acme.com", [...(await pages()), ...more])`.

```tsx
// routes/error.tsx
import type { ErrorProps } from "fk/routes";
export default ({ status, body }: ErrorProps<{ message: string }>) => <h1>{status === 404 ? body?.message ?? "Not found" : "Something went wrong"}</h1>;
```

## Navigation (fk/router)

```tsx
import { href, match, Navigate, navigate, navigating, params, search, setSearch, url } from "fk/router";

const p = params<"/posts/[slug]">();                 // p.value.slug
<a href="/posts">Posts</a>;                          // client-side; aria-current="page" when current
<a href={href("/posts/[slug]", { params: { slug } })}>read</a>;
navigate("/posts/[slug]", { params: { slug }, replace: true, state: { saved: true } });
navigate("?tab=2", { scroll: false });
const q = search<"q" | "page">();                     // q.value.q; setSearch({ q: "x", page: null }, { replace: true })
const posts = match("/posts", false);                 // non-null under /posts; match("/posts/[slug]") gives params
const loading = navigating();                         // true while the next page loads
url().value.pathname;
cart.value.length === 0 && <Navigate href="/shop" />; // in the browser; on the server, redirect() from the load
```

Hovering a link loads its code, resting on it loads its data.

## Data: resource and server functions

`load` is what the page needs to show; `server()` is what the UI calls after (clicks, typing); an endpoint is HTTP for other clients.

```tsx
import { resource } from "fk";

const user = resource(() => id.value, (id, { signal }) => fetch(`/api/users/${id}`, { signal }).then((r) => r.json()));
user.value; user.loading; user.error;      // a source of null/undefined/false: nothing loads; a new source aborts the old fetch
user.mutate(next); user.refetch();
resource(() => getTodos());                // no source: loads once
resource(() => page.value, fetchPage, { initial: [] });
```

```ts
// lib/posts.ts (or routes/_actions.ts): a top-level const
import { after, cookies, error, locals, server } from "fk/routes";
import { z } from "zod";

export const like = server(async (slug: string) => {
  const { user } = locals();                // what the middleware returned
  if (!user) return error({ code: "AUTH" }, 401);
  after(() => audit(slug));                 // after the response is sent
  return { likes: await db.like(slug, user.id) };
});

export const signUp = server(z.object({ email: z.email(), age: z.coerce.number() }), async (input) => db.signUp(input)); // any Standard Schema
export const upload = server(async (video: File) => { await Bun.write(`v/${crypto.randomUUID()}.mp4`, video); }, { maxSize: 100 * 1024 * 1024 });
```

```tsx
const { data, error } = await like(slug);   // an error() it returns comes back as `error`, typed ({ code: "AUTH" }); a bug (500) or the network rejects
if (error) problem.value = error.code; else likes.value = data.likes;
const likes = resource(() => slug, countLikes);   // a server function as a fetcher
```

- A server function is a public endpoint: check the input (schema) and the caller (`locals()`) inside it.
- In a load it can be called too: `(await getCart()).data`.
- Cookies (any load, endpoint, middleware, server function): `cookies().get("x")`, `cookies().set("x", v, { maxAge })` (HttpOnly, Lax, Secure, Path=/ by default), `cookies().delete("x")`.
- A Content-Security-Policy: `nonce()` in the middleware's `onResponse` gives the request's nonce (`script-src 'self' 'nonce-…'`), which fk writes on a streamed page's scripts.

Forms, with or without JavaScript:

```tsx
import { formResult, pending, progress } from "fk/routes";

export default function SignUp() {
  const r = formResult(signUp);             // the result of the last submit (works without JS)
  const busy = pending(signUp);
  return (
    <form method="post" action={signUp.url}>
      <input name="email" />
      <input name="address.city" />          {/* nested fields; name="tags[]" for a list */}
      {r.value?.error?.issues?.map((i) => <small>{i.message}</small>)}
      <button disabled={busy.value}>Sign up</button>
    </form>
  );
}
// file uploads: enctype="multipart/form-data"; progress(upload).value → { loaded, total }
```

## Server: middleware, sessions, endpoints, sockets, env

```ts
// routes/admin/middleware.ts: before every page, data request and endpoint under /admin
import { error, redirect, session, type MiddlewareArgs } from "fk/routes";

export default async ({ params, locals, url, request, onResponse }: MiddlewareArgs<"/admin/middleware">) => {
  const s = session().value;
  if (!s) return redirect(`/login?next=${encodeURIComponent(url.pathname)}`);
  onResponse((response, error) => { response.headers.set("x-frame-options", "DENY"); });
  return { user: await db.user(s.userId) };  // locals below: LoadArgs.locals, locals<"/admin">() in server functions
};
```

Sessions (signed cookie; `store: sqliteStore("s.sqlite")`, `objectStore()`, `d1Store`, `kvStore` or your own `{ get, set, delete, replace? }`):

```ts
session().set({ userId }, { maxAge: 60 * 60 * 24 * 30 });
session().value?.userId;   // typed by routes/session.ts
session().update({ theme: "dark" });
session().clear();
```

Endpoints: return data (sent as JSON, typed for `fk/api`), a `Response`, `error(body, status)`, or nothing (204). Other methods get 405. `export const origins = ["https://partner.example"]` allows cross-site POSTs.

```ts
// routes/api/notes/[id].ts
export const GET = async ({ params }: HandlerArgs<"/api/notes/[id]">) => (await db.note(params.id)) ?? error({ message: "No such note" }, 404);
```

```ts
import { api } from "fk/api";
const res = await api.post("/api/likes", { json: { slug } }); // res.status and res.json() typed by the endpoint
```

WebSockets:

```ts
// routes/chat/[room]/socket.ts (its folder's middleware runs on connect: ws.data.locals)
import type { Socket } from "fk/routes";
export const socket: Socket<"/chat/[room]/socket"> = {
  open(ws) { ws.subscribe("chat"); },
  message(ws, text) { ws.publish("chat", String(text)); ws.send("ok"); },
  close(ws) {},
};
// maxSize (a message) and maxQueue (what waits for a slow reader), in bytes, 1 MB each: past one, the connection is closed
// anywhere on the server: publish("/chat/[room]/socket", { params: { room } }, "chat", "hello") (a key without parameters: publish("/live/socket", topic, message))
// browser: new WebSocket("/chat/lobby/socket"), opened in onMount, closed in onCleanup
```

Environment: `process.env.X` on the server; only `PUBLIC_` variables in browser code (the build stops on any other, with the fix).

## Internationalization (fk/i18n)

```ts
// routes/i18n.ts
import { locales } from "fk/i18n";
export default locales({ default: "en", others: ["pt"], timeZone: "America/Sao_Paulo", origin: "https://acme.com" });
```

```tsx
// messages/en.tsx (messages/pt.tsx the same functions): typed functions, JSX allowed
import { plural } from "fk/i18n";
export const hello = (name: string) => `Hello, ${name}`;
export const items = (n: number) => plural(n, { zero: "No items", one: "1 item", other: `${n} items` });
```

```tsx
import { alternate, format, locale, messages } from "fk/i18n";
const t = messages();                       // the page's locale
<p>{t.hello(name)} · {format.number(total, { style: "currency", currency: "BRL" })}</p>;
<a href={alternate("pt")} hreflang="pt">Português</a>;  // /pt/… ; links and navigate() keep the locale
locale();                                    // "pt" under /pt, in loads too
```

`fk messages export` / `fk messages import translations/pt.json` for translators.

## Without routes/

- Client-only app: `fk dev index.html`, `fk build index.html`; routes in code with `<Router>` and `<Route path="/users/[id]" component={User} />` (nested routes, `base="/app"`).
- Your own server: `export default (request: Request) => renderToResponse(() => <App url={request.url} />, { request })` from `fk/server`; the client calls `hydrate(() => <App />)`; `fk dev server.tsx`. `renderToString` renders inside any server.

## CLI and deploy

```sh
fk dev [--port 3000] [--host]               # in the folder with routes/: server rendering, hot components
fk build                                    # dist/server.js + dist/client/; run: bun dist/server.js (PORT, HOST)
fk build --static [--base /repo/]           # dist/ for any static host
fk build --target cloudflare                # a Worker; then: bunx wrangler deploy -c dist/wrangler.json
fk check [--json]                           # what is wrong, each at its file and line with the fix; exit 1 on an error
```

After an edit, run `bunx fk check`: the build's errors and warnings (compiler, routes, server functions, imports) and other frameworks' habits (`useState`, `"use client"`, `<Show>`, an import from React), without running the app.

Docker: build with `bunx fk build` in `oven/bun:1.4`, run `bun dist/server.js`. Hot components: a module-level `signal` keeps its value across saves.

fk dev's terminal shows each request (`· GET /posts/x 200 3.2 ms`), a server error with its file, line and code, and what the browser logs, warns and throws, mapped to the app's file and line: read it there, not in the browser. To ask the running app: `curl localhost:3000/__fk/dev/errors` (also `logs`, `routes`, `page`: the open tab's URL, routes with params and loads' data, signals by name and value, text; and `check`: fk check's answer), or MCP at `/__fk/mcp` (`claude mcp add --transport http fk http://localhost:3000/__fk/mcp`).
