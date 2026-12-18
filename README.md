# fk

A reactive, **Virtual DOM-free** web framework built for Bun. Zero dependencies:
Bun itself transpiles the JSX, serves it in development (with HMR) and produces
the production build.

```bash
bun run dev     # the docs site (docs/, made with fk) at http://localhost:3000
bun run build   # the docs site built in docs/dist/
bun run test    # tests, compiled and uncompiled
bun run bench   # reactive core against Solid, Preact, alien-signals and Vue
```

`fk dev [index.html] [--port 3000] [--host]` serves this machine only;
`--host` makes the app reachable from the network (its assistant tools stay
on this machine). `fk build [index.html]
[--outdir dist]` builds for production. Options may come before or after the
entry file. The entry can also be a folder with `routes/` (file-based
routing; none given in such a folder means it) or a server entry
(`server.tsx [--client client.tsx]`): see "Server rendering" and
"File-based routing" below. `fk check [--json]` says what is wrong without
running the app (the build's errors and warnings, other frameworks' habits),
each at its file and line with the fix; it exits 1 on an error.

Where it runs: `fk build` makes a Bun server (`bun dist/server.js`, in any
container: Fly, Railway, Render); `fk build --target cloudflare` the same app
as a Cloudflare Worker (`wrangler deploy -c dist/wrangler.json`: sockets and
sessions in Durable Objects); `fk build --static` a folder of files for any
static host (GitHub, GitLab or Codeberg Pages, Vercel, Netlify). Bun's
server is the one fk recommends: every feature, and the fastest.

## How it works

Unlike React, **a component runs only once**. It creates real DOM, and each
reactive value (signal) is bound directly to the node that uses it. When the
signal changes, only that node is updated. There is no re-render, no diffing
and no VDOM.

```tsx
import { signal, memo, render, For } from "fk";

function Counter() {
  const count = signal(0);
  const double = memo(() => count.value * 2);
  return (
    <div>
      <p>{count.value} × 2 = {double.value}</p>
      <button onClick={() => count.value++}>+1</button>
      {count.value > 5 && <b>over 5!</b>}
    </div>
  );
}

render(<Counter />, document.getElementById("app")!);
```

### The one rule: every expression is live

In JSX, every expression keeps up with the signals it reads. To read a value
once, on purpose, use `peek()`:

| You write | Result |
| --- | --- |
| `{count.value}` | live: this text updates when `count` changes |
| `{count.value * 2}`, `{format(user.value)}` | live: re-evaluated when what it reads changes |
| `class={on.value ? "a" : "b"}`, `style={{ color: c.value }}` | live attribute, live style |
| `{n.value > 5 ? <b>big</b> : <i>small</i>}`, `{n.value > 5 && <b>big</b>}` | live branch: made again only when the condition turns true or false |
| `<User name={user.value.name} />` | live prop: read where `User` uses it |
| `function User({ name })` | still live: destructured props are rewritten as `props.name` |
| `{row.id}`, `{"text"}` | static (it reads no signal): costs nothing |
| `{count.peek()}` | **read once**, on purpose |
| `onClick={() => …}`, `ref={…}` | functions called on the event, as usual |

A component still runs only once: when a value changes, only the binding that
reads it runs again. Expressions that turn out to read nothing are not kept as
bindings, so writing JSX this way costs nothing extra (measured against the
explicit `() =>` style of fk 0.11, `bench/browser/`).

`{count.value}` is the way to show a value: the same read as anywhere else.

**Destructured props.** In a component (a capitalized function whose first
parameter is an object pattern), `function User({ name, size = 2 })` reads
`name` and `size` from the props object wherever they are used, so they stay
live. `...rest` holds the other props, still live, and can be spread
(`<input {...rest} />`). Patterns it cannot keep live (nested patterns, a
name the component redeclares or assigns to) are left as written, and the
compiler prints a warning saying so.

**Spread props** stay live too: `<button {...props} class="x">` and
`<Button {...props} size="s">` apply the props in order (a later one wins)
without reading a live prop early, and JSX children win over a spread's
`children`. `{...items}` as a child shows the items, like `{items}`.

The rule covers JSX: code in the component's body runs once, as in any
function. `const upper = name.toUpperCase()` computes `upper` once, so the
compiler warns about a destructured prop read there (outside JSX and
functions). Read it where it is used (`{name.toUpperCase()}`), or in a function
or `memo`; `untrack(() => name)` reads it once on purpose.

## Compiler

`fk dev` and `fk build` run a small JSX compiler (a Bun plugin). It does two
things:

- **Keeps every expression live** (see "The one rule"): expressions become
  entries of one getter per template, component props become getters, and
  destructured props are rewritten as reads of the props object.
- **Turns the static parts of your JSX into templates**: the HTML is parsed
  once and cloned with `cloneNode`, and only the dynamic parts are wired
  afterwards.

```tsx
<tr class={isSelected(row.id) ? "danger" : ""}><td>{row.id}</td><td>{row.label.value}</td></tr>
// becomes (roughly) one cloned <tr> and one getter for its values:
_$tpl(_tmpl$1, _wire$1, (i) => i === 0 ? (isSelected(row.id) ? "danger" : "") : i === 1 ? (row.id) : (row.label))
```

When a row is created, each value is evaluated once while recording what it
reads: `row.id` reads nothing and is written as plain text; `row.label` is a
signal and is bound directly; the class reads the selector and gets a binding.

- **One rule for all JSX**: spread props, `...rest` and text-only tags
  (`<title>App - {page}</title>`, `<textarea>`, `<style>`) are compiled.
  Only what a template cannot hold (`<script>`, `<html>`, `<head>`,
  `<body>`, `<template>`) and parse errors are left as plain JSX for the
  runtime. Nesting HTML does not keep (`<tr>` right in a `<table>`, a
  `<div>` in a `<p>`) is a build error naming what to write: a page
  rendered on the server would be another tree.
- **Part of fk**: an fk app is compiled. `fk dev` and `fk build` load the
  compiler; a setup of your own loads the plugin below. JSX the compiler
  leaves as written (the tags above, JSX in `node_modules`) goes through
  fk's JSX runtime as plain JavaScript.

Using it in your own setup:

```ts
import { fk } from "fk/plugin";
await Bun.build({ entrypoints: ["index.html"], outdir: "dist", plugins: [fk()] });
```

```toml
# bunfig.toml (Bun's dev server and tests)
[serve.static]
plugins = ["fk/plugin"]
```

Another tool can call the compiler itself: `compile(source, { ssr?, warn? })`
from `fk/compiler` returns the module's code with its JSX compiled.

## API

**Reactivity** (`src/reactive.ts`)
- `signal(v)` returns a signal: `s.value` reads (and tracks), `s.value = x` writes,
  `s.peek()` reads without tracking. The signal is the reactive node itself (one object)
- `memo(fn)` creates a lazy, cached derived value, read with `m.value` (read-only)
- `effect(fn)` creates a side effect and returns its `dispose` function
- `batch(fn)` groups writes; event handlers already run inside a batch
- `selector(source)` returns `isSelected(key)`, which only re-runs the readers of the
  previous and the next key (O(1) selection in large lists)
- `untrack(fn)`, `onCleanup(fn)`, `root(fn)`
- `owner()` and `withOwner(owner, fn)`: keep the current owner and run
  code under it later (after an `await`, in a callback), so that what it
  creates is disposed with it and sees its context

**Stores** (`src/store.ts`, only bundled when used)
- `store(obj)` makes a plain object or array, and everything reachable from it,
  reactive per property: `state.todos[3].done = true` updates only what reads
  that `done`, with no copy. Reads outside JSX and computations are plain
  property reads (no node is created)
- an array has one node for its contents: `<For each={state.todos}>` follows
  `push`, `splice`, index writes and the rest, each method notifying once, and
  diffs the raw array. Do multi-step changes (a swap) inside `batch()`, as
  event handlers already are
- `{todo.title}` shows a store property as a text node the store writes
  itself, as a signal does: no binding
- class instances, dates, maps and frozen objects are kept as they are;
  `unwrap(state)` gives the plain object inside, for what cannot clone a
  Proxy (`structuredClone`, `postMessage`, IndexedDB)
- slower than a signal per field (a proxy per object, a node per property
  read), still faster than Solid's signals in the benchmark; signals stay the
  fastest way to write fk

```tsx
const state = store({ todos: [] as Todo[], filter: "all" });
state.todos.push({ id: 1, title: "write docs", done: false });

<For each={state.todos}>{(todo) => <li onClick={() => (todo.done = !todo.done)}>{todo.title}</li>}</For>
```

**Async data** (`src/resource.ts`, only bundled when used)
- `resource(fetcher)` loads once; `resource(source, fetcher)` loads whenever
  `source` (a signal, a getter or a value) changes, and loads nothing while it
  is `null`, `undefined` or `false`. The fetcher gets the source and
  `{ signal, value }`: an `AbortSignal`, aborted when a newer load starts or the
  owner is disposed, and the current value
- the result is a signal of the last value (`{user.value}` binds directly),
  with `loading`, `error` (kept until the next success), `refetch()` and
  `mutate(v)` (a local, optimistic update). Only the latest load is applied
- `{ initial }` gives a value before the first load
- caching, deduplication and retries are not built in: use a fetcher that has
  them, or a query library

```tsx
const user = resource(id, (id, { signal }) => fetch(`/users/${id}`, { signal }).then((r) => r.json()));

<Suspense fallback={<p>Loading…</p>}>
  <h1>{user.value?.name}</h1>
  <small>{user.loading ? "refreshing…" : ""}</small>
</Suspense>
```

**DOM** (`src/dom.ts`)
- `render(<App />, el)` mounts the app and returns a function that unmounts it
- `insert(parent, value, before?)` inserts anything JSX can show (nodes, text,
  signals, arrays, components) into `parent`, live; `resolve(value)` turns it
  into DOM nodes right away, as a `DocumentFragment` (refs, Providers)
- `{a ? <X /> : <Y />}` and `{a && <X />}` render conditionally: only the
  branch shown is created, kept while `a` stays truthy (or falsy), and
  disposed when it leaves
- `<Suspense fallback>` shows `fallback` while a resource read inside waits for
  its first value. Its children render right away (that is how their
  resources start) and are kept while the fallback shows; later loads keep
  the content, with `loading` set. Reading a value that is not there yet still
  needs a guard: `user.value?.name`, or `{user.value && <p>{user.value.name}</p>}`
- `<ErrorBoundary fallback>` shows `fallback` instead of its children when
  they throw, while being created or later in an update (a memo, a binding,
  an effect); the children are disposed. `fallback` may be a function:
  `(err, reset) => ...`, where `reset()` creates the children again. Errors
  in event handlers and timers are not caught (they are not rendering), and
  an error of the fallback goes to the boundary around it. Apps that do not
  use it carry 10 B of it
- `<Switch fallback>` with `<Match when>` cases renders the first case whose
  `when` is truthy, or `fallback`. Conditions are read in order up to the
  winner (a change in a later one runs nothing); while the same case wins,
  its content is kept. A case may take the value:
  `<Match when={user.value}>{(u) => …}</Match>`. Cases are direct children
  of the `Switch` (or inside a fragment)
- `<Dynamic component={view} {...props}>` renders `view` with the other
  props: a component or a tag name (`"button"`, `"circle"` inside an `<svg>`).
  When `component` changes (a live prop, or a signal), the old content is
  disposed and the new one created; the same component is not created again.
  A function is always the component itself
- `<Portal mount={el}>` renders its children at the end of `el` (default:
  `document.body`) instead of in place: modals, tooltips, toasts. Context,
  cleanup and error boundaries work as if they were in place; the nodes
  leave `el` when the Portal is disposed. `mount` may change (a live prop, or
  a signal): the same nodes move, keeping their state. Inside a `Suspense`
  that is still waiting, the content stays out of `el` until the `Suspense`
  shows its own. A single element (a modal's root) goes in alone; other
  content goes between two empty text nodes
- `lazy(() => import("./Chart"))` is a component loaded on first use (the
  module's `default`, or a component the loader resolves to). While it loads,
  the nearest `Suspense` shows its fallback (without one, nothing renders in
  its place); a failed load throws to the nearest `ErrorBoundary`, and the
  next use (the boundary's `reset()`) tries again. Once
  loaded, it costs what a plain component call costs. `Chart.preload()`
  starts the load early (on hover, after the first paint). `fk build` puts
  each `import()` in its own chunk
- `<For each fallback>{(item, index) => ...}</For>` is a keyed list (by item identity);
  `index` is a signal (`index.value`)
- `<For each by={(item) => item.id}>{(item, index) => ...}</For>` matches rows by key;
  `item` is then a signal (`item.value`), updated when a row gets a new object with the same key
- `<For each by="index">{(item, i) => ...}</For>` matches rows by position:
  `item` is a signal, `i` a number; a row keeps its elements while the value
  at its position changes (an input keeps its focus)
- `const Theme = context(defaultValue)`: `<Theme value>` gives it to what is
  inside, `Theme.value` reads the nearest one around
- `onMount(fn)` and `ref={(el) => ...}`
- Special props: `onClick`, `onFocus`… (fk delegates the events that bubble
  and attaches the others), `on:my-event` only for a custom event `onX`
  cannot spell, each handler's event typed by its name with the element as
  `currentTarget`
  (`onInput={(e) => e.currentTarget.value}`),
  `class="card"` or `class={{ active: on.value }}`, `style={{ color: c.value }}`
- A branch is read only when shown, so `{user.value.name}` inside
  `{user.value ? … : …}` never runs while `user` is empty

**Virtual list** (`fk/virtual`, its own entry point)
- `<VirtualList each={items} rowHeight={32} height={600}>{(item, index) => …}</VirtualList>`
  renders only the rows in view, plus `overscan` (3) on each side, from a fixed
  pool of rows: scrolling moves rows, it creates none. Rows have one height;
  without `height` the element's own (from CSS) is measured. `item` and `index`
  are signals (a row shows another item as the list scrolls); `class`, `style`
  and other props go to the scrolling element. Rendered on the server and
  hydrated like the rest

**Router** (`fk/router`, its own entry point: apps that do not import it carry none of it)
- `<Router base?>` renders the `<Route path component>` that matches the
  location. Paths take `[name]` parameters and a final `[...name]` for the
  rest of the path, as route files name them. The most specific route wins,
  whatever the order they are written in: per segment, a static name beats a
  `[param]`, which beats a `[...rest]`
- nested routes add to their parent's path, and the parent's component
  shows the matching child as its `children`: a layout stays mounted while
  its child changes. A route with nested routes matches only through one of
  them (`<Route path="/" …>` inside it is its index); without a component, it
  only groups them
- a route stays mounted while it matches: from `/users/1` to `/users/2`,
  only `params()` changes
- clicks on plain `<a href>` links to this app navigate without a page load
  (not with a modifier key or another button, a `target`, `download` or
  `rel="external"`, nor when a handler called `preventDefault()`)
- `navigate(to, { params, replace, state, scroll })` goes to a path of the app
  (`"/users/42"`, `"?tab=2"`, `"#top"`, relative paths), or to a page's key
  with its `params` (file routing, below), and scrolls to the
  top or to the `#hash` target; `<Navigate href params?>` does
  it when rendered (a redirect, replacing the entry; with file routing, in
  the browser only: on the server a page's redirect is its load's,
  `return redirect()`, and a `<Navigate>` rendered there is a 500 that says
  so). `redirect()` and `error()` are Responses, returned like any answer;
  a helper the load calls throws them instead (a `requireUser()`): fk
  answers with a thrown one the same, untyped
- `params()`, `url()` (`pathname`, `search`, `hash`, `state`) and
  `match(path, end?)` are signals: `{params.value.id}` stays live.
  `params<"/users/[id]">()` types the parameters from the pattern
  (`{ id: string }`; with file routing, the pattern is a file's key, checked
  against the files), and `match("/posts/[slug]")` infers them
- `search()` is the query string as a signal (`{ tab: "2" }`;
  `search<"tab" | "q">()` types the keys); `setSearch({ tab: 2, q: null })`
  changes some keys and keeps the others (`null`, `undefined` or `false`
  removes one) without scrolling, with the options of `navigate()`
- a link is an `<a href>`. A page's key with its parameters goes through
  `href("/posts/[slug]", { params: { slug } })` (checked against the routes,
  with the base added). The link to the page shown gets
  `aria-current="page"` from the router, in the HTML rendered on the server
  too: style `a[aria-current="page"]`. A section, active on every page under
  it, reads `match("/posts", false)` in its `class`
- `base` (`"/app"`) is the path the app is served under: routes and
  `navigate()` leave it out, `href()` adds it (once); a link outside the
  Router is its real URL, with the base written out
- route components can be `lazy()`. Going to one that has not loaded keeps
  the page it leaves on screen until it has (`navigating()` is true
  meanwhile: show a progress bar with it); the first page of the app shows
  the fallback of a `Suspense` around. A link to a lazy route starts loading
  its code when the pointer gets over it or it gets the focus, so it is often
  loaded before the click; a route file's data is asked for when the mouse
  stays over the link (65 ms) or it is pressed, taken by a click within 3 s
  (else asked again), dropped when the pointer is released
- in the browser, one router per page (the location is the page's).
  ~1.8 kB gzip (`bench/browser/experiments/router-size`)
- on the server, `<Router url={request.url}>` renders that URL with a state
  of its own (requests rendering at the same time do not mix) and without
  touching `window`; a `<Navigate>` rendered there calls the Router's
  `onRedirect(href)` instead of navigating. `navigate()` is for the browser
- `fk dev` serves `index.html` for every path, so a reload or a deep link
  (`/users/42`) works; in production, have the host do the same for paths
  that are not files

```tsx
import { Route, Router, params } from "fk/router";

const User = () => {
  const p = params();
  return <h1>User {p.value.id}</h1>;
};
const Users = (props: { children?: any }) => <section>{props.children}</section>;

render(
  <>
    <nav>
      <a href="/">Home</a> <a href="/users">Users</a>
    </nav>
    <Router>
      <Route path="/" component={Home} />
      <Route path="/users" component={Users}>
        <Route path="/" component={UserList} />
        <Route path="/[id]" component={User} />
      </Route>
      <Route path="/[...rest]" component={NotFound} />
    </Router>
  </>,
  document.getElementById("app")!,
);
```

**Server rendering** (`fk/server`, its own entry point; hydration's code is only bundled by apps that call `hydrate()`, the others carry +107 B gzip of checks)
- `renderToResponse(() => <App />, { request, client: "/client.js" })` is
  the page for `Bun.serve`: the whole document (a doctype, a head with the
  page's `<title>`, `<meta>` and `<link>`, the app in `<div id="app">`, the
  resources' values, the client's script), with the status a
  `<Status code={404} />` rendered. Streamed: the page as soon as what it
  loads outside any `Suspense` has loaded (a boundary still waiting shows its
  fallback), then each boundary's content when its own loads end, put in
  place by a small script (with its head tags). A search engine's crawler
  (`request`'s user agent) gets it whole, at once: its head and content are
  complete. `stream: false` for every request; `head` (stylesheets), `lang`,
  `headers`, or `prefix`/`suffix` for a document of your own
- in the browser, `hydrate(() => <App />)` (default container: `#app`) takes
  over that markup: the nodes the server wrote are kept (none is created
  again), and their bindings and listeners attached. Resources start with
  the server's values (no second load); a lazy component not loaded yet
  keeps the server's markup and takes it over when it arrives (nothing is
  created again: its focus, scroll and input stay). In development, what the
  browser renders differently from the server (other data, a value only the
  browser has) is reported in the console, and the browser's is used; a
  production build trusts the server's markup (no check, full speed)
- the server renders the same components: each template is compiled to a
  string builder (no DOM on the server). It waits for what the render starts
  loading (`resource()`, `lazy()`) and renders again with it.
  `renderToString` and `renderToStream` give the app's markup alone, to
  place yourself
- `fk dev server.tsx` runs it all, with nothing to configure: the server
  entry's default export is the request handler (`renderToResponse`), the
  client is `client.tsx` next to it (or `--client`), `public/` is served,
  CSS imported from code (CSS modules, global CSS) is linked in each page's
  head, and a save updates the page in place (hot components, below).
  `fk build server.tsx` makes `dist/server.js` (`bun dist/server.js`, `PORT`
  and `HOST` from the environment) and `dist/client/`. The built files are
  named by their content (`client-k0jt0544.js`) and sent as immutable (a
  browser keeps them: a second visit downloads no JavaScript); `public/`'s
  are revalidated (`no-cache` and an `ETag`: a 304 when unchanged); pages
  and data are never cached. Text files (scripts, styles, svg, json…) are
  compressed at build time, brotli and gzip, and sent as the browser takes
  them: the blog's home is 16.5 kB instead of 37.6 kB (gzip; brotli, over
  HTTPS, smaller still). Pages rendered per request are gzipped as they are
  sent (level 1, past a packet: 1,400 bytes; their shared start, the head
  and its CSS, compressed once per route; a streamed page part by part).
  With `routes/`,
  each page's head has its own CSS and its layouts'; a navigation fetches
  the next page's CSS file with its code and data. The head names the scripts the page runs
  (a `preload`: the client's, its layouts' and its own), fetched side
  by side. A complete app: the docs site, `docs/` (routes/, static pages,
  a 404)
- without the CLI, the server's modules are compiled with the plugin's `ssr`
  option: in Bun, `preload = ["fk/ssr-plugin"]` in `bunfig.toml`; in a
  build, `Bun.build({ plugins: [fk({ ssr: true })] })`. The browser's build
  is the usual one
- on the server, `effect()` and `onMount()` do not run (they are for the
  browser), a `<Portal>` writes nothing (it renders when hydrated), and the
  router renders `<Router url={request.url}>` (its links marked for that URL)

**File-based routing** (`fk/routes`: a `routes/` folder, nothing to configure)
- each file is a page (or an endpoint, below): `routes/index.tsx` is `/`,
  `routes/about.tsx` is `/about`, `routes/posts/[slug].tsx` is
  `/posts/[slug]`, `routes/docs/[...path].tsx` the rest of the path. `layout.tsx` is a
  reserved name: its folder's layout (it shows the page as `children`); a
  page at `/layout` is `layout/index.tsx`; `error.tsx` too, its error page
  (below). Files starting with `_` or `.`, tests and declarations are not
  routes
- `export const load = ({ params, url, request }) => …` runs on the server
  only: the browser's build drops it, and what only it imports (a database,
  a secret). Its result is the component's `data`
  (`PageProps<typeof load>`). The page waits for it and sends it with the
  page; in the browser a navigation fetches the next route's data and code,
  keeping the page it leaves until both are there (one request per route
  and visit; a layout's load runs again only when its folder's part of the
  path changes)
- where a page's data goes: what it needs to show itself, in its `load`
  (asked for when the mouse rests on a link, before the click; the page it
  leaves stays until it is there); what it fetches after it shows (a
  search, more items), a `resource` calling a server function (on a
  navigation, after the click, with its loading state). `fk dev` says once
  which server function a page called while rendering on the server, not
  from a load
- a layout's data below it: `layoutData("/posts/layout")`, by the
  layout file's key, in any component of a page under it: a signal of what
  its load returned (no second request); typed by that load, and a key that
  is no layout is a type error. In a page's (or a nested layout's) load:
  `const { user } = await parent("/posts/layout")`, the same data, typed,
  the layout's load run once for the request (a redirect it gives is the
  page's too)
- middleware: `middleware.ts` in a folder (a reserved name, server only)
  runs before every request under it: its pages, their navigation's data
  and its endpoints, the outermost folder's first, each once per request. A
  Response it returns is the answer (`return redirect("/login")`:
  a 302, or the router goes there); an object it returns is in the
  `locals` of every load, endpoint and middleware below, typed
  (`LoadArgs<key>["locals"]`); `onResponse(fn)` runs `fn` on the way out
  with the answer (a cookie or a header on it, the time it took, another
  Response for an error). Guard a section with it, not with a layout's
  load: a navigation asks for each route's data on its own (as in Remix and
  SvelteKit), so a page's data request does not run its layout's load. A
  data request names only a file that renders its path; any other gets 404
- `fk dev` and `fk build` in the folder that has `routes/` write the server
  and the client themselves (in `.fk/`, to leave out of git); `public/` is
  served
- API routes: a file with no default export that exports `GET`, `POST`,
  `PUT`, `PATCH` or `DELETE` answers its path. A handler gets what `load`
  gets but `parent` (`HandlerArgs<key>`: an endpoint has no layout) and
  returns a `Response`, or data sent as JSON (`undefined`: 204). A
  method it does not export gets 405 with `Allow`; `HEAD` comes from `GET`.
  A write whose `Origin` is another site gets 403, unless the file lists it
  (`export const origins = [...]`, or `"*"`). Never in the browser's bundle
- a router: a catch-all that exports `fetch` (`export const fetch =
  app.fetch`, Hono or any function from a `Request` to a `Response`) gets
  every request under its path, unchanged; the most specific file still
  answers its own path. The router's code needs nothing of fk, so it can
  move to a project of its own
- server functions: `export const like = server(async (slug: string) =>
  …)` (fk/routes), at a module's top level, any module, several per
  module, imported from anywhere: called as written, typed end to end (the
  result as JSON gives it back, a `Date` a string), run on the server. The
  browser's build keeps none of its code nor what only it imports, and
  calls it over the network: 417 B gzip for the page that calls one, 0 B
  for an app without (`bench/meta/fn.ts`: 25,343 calls/s, Nuxt's API route
  22,562, SvelteKit 7,388, SolidStart 5,622, Next.js 1,395). The
  middleware of its file's folder runs first (`locals()`, or
  `locals<"/admin">()` typed by it; a folder with parameters, from the page
  the call comes from); a call from another site gets 403; nothing is
  cached nor loaded again after it. A form's action:
  `<form method="post" action={subscribe.url}>` posts its FormData without
  JavaScript and shows the page again (or the redirect it gave). With a
  server of your own, `renderToResponse` answers the calls. Called by a
  load or an endpoint, it gives what the browser would, with the request's
  `locals()`. `cookies()` reads the request's cookies and sets them on the
  answer (a form's 303 too), HttpOnly, SameSite=Lax and Secure by default,
  in a middleware, a load, an endpoint or a server function.
  `formResult(fn)` is what the function gave the page, `{ data }` or
  `{ error, status }`: a form posted without JavaScript gets it back with
  its 303 (a cookie read once), a call from code as it ends.
  `pending(fn)` is true while a call is on its way (from code, or a form
  whose action is the function's, posted by the browser). No directive:
  one inside a function is a build error saying where
- static pages: `export const paths = prerender()` in a page's file (with
  the list of its parameters, `prerender<"/posts/[slug]">(() => …)`, typed
  and checked) and `fk build` writes its HTML and its loads' data, rendered
  once as a request would be; fk's server sends the file after the page's
  middleware (its guards and onResponse hold), twice the requests per
  second of rendering it. A path outside the list is rendered on each
  request (`{ only: true }`: a 404); a page behind a guard is a build
  error; nothing renews them before the next build
- a redirect a load throws or returns is the answer: `throw
  redirect("/login")` is a 302 (in a navigation, the router goes there),
  the one way a page redirects on the server.
  An endpoint's `Response` is its answer as it is: `return error({ code:
  "AUTH" }, 401)` is `Response.json` with a status
- error pages: `error.tsx` in a folder shows what fails below it, in the
  place of what failed, inside the layouts around it, with the status: a
  load's `return error({ message: "No such post" }, 404)`, an `Error` (a
  500, its message in the server's log), a path no page takes (a 404); on
  the first visit and in a navigation alike. Its props: `status`, and
  `body`, what `error()` was given (`ErrorProps<{ message: string }>`).
  The nearest shows it; one whose layouts failed, or are behind the
  middleware that refused the request, does not (the next one up does).
  No error page: a plain page with the status. A page's status comes from
  its load only (`<Status>` there is a 500 that says so). An app without
  `error.tsx` carries none of its code (with one, ~0.6 kB gzip)
- typed routes: each file's key is its path without the extension
  (`"/posts/[slug]"`). `fk dev` and `fk build` write the files' types into
  `.fk/routes.d.ts`, which `fk-env.d.ts` brings in (commit it; in CI,
  `fk build && tsc`). `LoadArgs<"/posts/[slug]">` types `params.slug`;
  `href()`, `navigate` and `api` (`fk/api`, 0.4 kB) are
  checked against the files: a file renamed, a parameter changed or what an
  endpoint returns changed is an error at every place that uses it.
  `api.get` gives the Response: what `GET` returns is the 200's body, each
  `error(body, status)` returned its status's
- environment variables: `process.env`, as in any Bun program (Bun loads
  the folder's `.env`; run from another folder, fk also reads the app's).
  On the server every one is read when it runs; in the
  browser only `process.env.PUBLIC_NAME`, written into the bundle by `fk
  build` and `fk dev` (and into the built server, so a page and its
  hydration agree; one not set is `undefined`). Any other read by code that
  reaches the browser is a build error with its file, its line and the fix
  (read it in the `load` or a `server()` function, or name it `PUBLIC_`), as
  is `process.env` read whole, `import.meta.env` and `Bun.env`. 0 B
- page transitions: with `@view-transition { navigation: auto; }` in the
  app's CSS (the platform's rule for a page load's view transitions), each
  navigation's new page shows in `document.startViewTransition`, once its
  code and data have loaded, the page scrolled with it; the rest is CSS
  (`view-transition-name`, `::view-transition-old(…)`). A query or hash
  change shows at once. The rule is looked for in the app's CSS, imported or
  in `public/`; only an app with it carries the code (~120 B gzip; router
  apps without it +35 B); `:active-view-transition-type(layout)` animates a
  change of layout apart. The docs site has it
- internationalization (`fk/i18n`): `routes/i18n.ts` names the locales; each other one's
  pages under its prefix (`/pt/…`), kept by links; `messages()` (typed by
  the default's `messages/<locale>.ts`, one export per message, a page
  sent the ones it reads; a translation missing a build
  error), `plural()`, `format.number`/`format.date`, `alternate()`, the
  locales typed; the reader sent to their language, hreflang, `<html
  lang>` and `dir="rtl"`; `fallback` for a variant (`pt-PT` → `pt-BR`);
  `fk messages export`/`import` for translators. Only the page's
  locale's messages in the browser (466 B against Paraglide's 4,284 and
  next-intl's 15,432)
- sessions: `session()` in a middleware, load, endpoint or server function
  (`.value`, `.set(data, { maxAge })`, `.update(fields)`, `.clear()`),
  nothing to commit, renewed while in use; by
  default an encrypted cookie (`SESSION_SECRET`), or, in
  `routes/session.ts`, a store (SQLite, or the app's), the lifetime, the
  cookie, the secrets; typed from that file. No dependency, 0 B in the browser
- element animations: `enter={fly}` and `leave={fade}` on an element
  (`fk/animate`'s presets, or any library's function: fk waits for what
  `leave` returns before removing it); `leave` alone for an animation in the
  CSS (`[data-leaving]`, the enter `@starting-style`). Only what an app
  writes is in its bundle (`leave` ~250 B gzip); without them +9 B
- WebSockets: a route file exports `socket` (`open`, `message`, `close`),
  after its folder's middleware (`ws.data` has the params and the locals).
  The path is the room: `ws.subscribe("chat")` in `/chat/lobby/socket` is
  that room's topic; `publish("/chat/lobby/socket", "chat", message)` from
  `fk/routes` reaches it from a load, an endpoint or a server function. The
  same file on every platform fk builds for. 0 B in the browser; the speed
  of `Bun.serve` alone
- `after(fn)`: work after the response (an e-mail, a log) that the platform
  keeps alive, and that the Bun server waits for on SIGTERM before it stops

```tsx
// routes/posts/[slug].tsx
import type { LoadArgs, PageProps } from "fk/routes";
import { db } from "../../lib/db";

export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);

export default (p: PageProps<typeof load>) => (
  <article>
    <title>{p.data.title}</title>
    <h1>{p.data.title}</h1>
  </article>
);
```

```ts
// routes/api/posts/[slug].ts: an endpoint
import type { HandlerArgs } from "fk/routes";

export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug);
export const POST = async ({ params }: HandlerArgs<"/api/posts/[slug]">) => Response.json(await db.like(params.slug), { status: 201 });

// routes/api/[...rest].ts: the rest of /api, to a Hono app
export const fetch = app.fetch;
```

```tsx
// anywhere: checked against routes/
import { api } from "fk/api";
import { href, navigate } from "fk/router";

const res = await api.get("/api/posts/[slug]", { params: { slug } });
if (res.status === 401) return navigate("/login");
const post = await res.json(); // what GET returns, as JSON
<a href={href("/posts/[slug]", { params: { slug } })}>{post.title}</a>;
```

**Hot components** (`fk dev`, every mode: nothing to write)
- a saved component updates in place on the page: each of its instances
  renders the new code, the rest of the page stays (the same nodes, scroll,
  focus, form input), and signals and stores made outside it keep their
  values. Its own signals start again, its cleanups run. No reload: 10 ms
  from the save to the page updated in the browser, against SvelteKit 21
  (`bench/dev/hmr.ts`; Nuxt 24, SolidStart 59 and Next.js 119 in v0.43.0's
  run)
- with a server (`server.tsx` or `routes/`) the app's modules load again in
  the same process, no restart: only them (its files, and those it imports
  from outside its folder), not its packages nor fk, so a save costs what
  the app's own code costs (the page answers with it in 60 ms, SvelteKit
  63, `bench/dev/run.ts`). A route's `load` changed shows at once: the
  page loads its routes' data again and keeps its state; a module with an
  error leaves the last good code serving until it is fixed.
  A route added or removed starts the server again and reloads the page
- a module that exports anything but components (a store, a helper) takes
  its update through the modules that import it, up to a reload if none
  can; keep stores in their own files and they keep their values
- nothing in production: the hook is a development-only branch, removed
  from a production build

```tsx
// store.ts: its value survives saves of Counter.tsx
export const count = signal(0);

// Counter.tsx: save it, every <Counter /> shows the new markup, count stays
export const Counter = () => <button onClick={() => count.value++}>clicked {count.value}</button>;
```

**The document's head** (no import: only the tags an app writes are bundled)
- `<title>`, `<meta>` and `<link>` written in any component go to the
  document's head, on the server and in the browser: one per key (a meta's
  `name`, `property`, `http-equiv` or `charset`; a link's `rel` and `href`,
  or `rel` alone for canonical and icon), the latest rendered winning, the
  one before back when it is disposed (a page's title over its layout's).
  Live: `<title>{post.value.title}</title>` follows the signal. A hidden
  branch's do nothing. Inside an `<svg>`, `<title>` is the svg's own
- `<Status code={404} />` sets the response's status on the server, in a
  server of your own (with `routes/`, the status comes from the load:
  `error.tsx` above); nothing in the browser

```tsx
// App.tsx
import { resource, Status, Suspense } from "fk";

const Post = (p: { id: string }) => {
  const post = resource(() => fetch(`/api/posts/${p.id}`).then((r) => r.json()));
  return (
    <article>
      <title>{post.value?.title ?? "Loading"} · Blog</title>
      <meta name="description" content={post.value?.summary} />
      <h1>{post.value?.title}</h1>
    </article>
  );
};

export const App = (p: { path: string }) =>
  p.path.startsWith("/posts/") ? (
    <Suspense fallback={<p>Loading…</p>}>
      <Post id={p.path.slice(7)} />
    </Suspense>
  ) : (
    <>
      <title>Not found</title>
      <Status code={404} />
    </>
  );

// server.tsx: fk dev server.tsx; fk build server.tsx && bun dist/server.js
import { renderToResponse } from "fk/server";

export default (request: Request) => renderToResponse(() => <App path={new URL(request.url).pathname} />, { request });

// client.tsx
import { hydrate } from "fk";

hydrate(() => <App path={location.pathname} />);
```

## Choosing a list

| | use it when | cost |
|---|---|---|
| `For` | you keep the same objects and change the list (add, remove, reorder) | fastest to create rows |
| `For by` | data arrives as new objects with stable ids (APIs, immutable updates) and rows have their own state | rows survive refetches; reordering moves them |
| `For by="index"` | lists of primitives, or where the position matters, not the identity | nothing ever moves; only changed positions update |
| `VirtualList` (`fk/virtual`) | thousands of rows of one height, in a scrolling box | only the rows in view exist; scrolling moves them |

Measured on 1,000 rows (CPU 4x, `bench/browser/lists.ts`): refetching the same
data as new objects takes 26 ms with `For`, which recreates every row, and
7.6 ms with `For by` or `For by="index"`; creating the rows costs more with them
(15–16 ms vs 11 ms), since each row gets a signal for its item.

Long lists (thousands of rows): `fk/virtual` renders the rows in view only.
100,000 rows (CPU 4x, `bench/browser/virtual.ts`): mounted in 13.1 ms and
scrolled at 290 µs per row step, against 23.7 ms and 1,064 µs for Solid with
TanStack Virtual; 6.2 kB of JavaScript for the page (17.7 kB).

```tsx
import { VirtualList } from "fk/virtual";

<VirtualList each={users} rowHeight={40} class="users" style="height:100%">
  {(user, index) => <div class="user">{index.value + 1}. {user.value.name}</div>}
</VirtualList>
```

## Performance tips

- **`{x.value}` binds the signal directly.** It compiles to the cheapest update
  path, the same as passing `{x}`; an expression such as `{x.value + 1}` goes
  through a getter, which costs a little more per update.
- **Write fixed columns out in JSX.** `<tr>{row.cells.map((c) => <td>{c}</td>)}</tr>`
  becomes one template per cell, because the compiler cannot know how many
  there are. With a fixed number of columns, `<tr><td>{row.cells[0]}</td>…</tr>`
  is a single template per row: creating a 1,000 × 10 grid is ~15% faster
  (`bench/browser/dashboard.ts`).
- **Pick the list that fits the data** (see "Choosing a list").

## Why it is fast

- **No VDOM**: an update costs the same as touching `textContent` or an
  attribute by hand.
- **Push-pull reactive core** (CLEAN/CHECK/DIRTY): glitch-free, lazy memos, and
  propagation stops when a value does not change.
- **Stable dependencies cost nothing**: on re-run, only the part that changed
  is re-subscribed. Removing observers is O(1).
- **Ancestors before children**: no "zombie child" ever reads invalid state.
- **Event delegation**: one listener per event type on `document`.
- **LIS-based `For`**: reuses nodes and makes the minimum number of DOM moves,
  with fast paths for inserting or removing at the ends and for clearing.
- **Small**: the whole example, framework included, is ~5 kB gzipped.

## Benchmarks

`bash bench/all.sh <name>` runs every benchmark against every framework
(about an hour) into `bench/results/<name>/`; `bun bench/collect.ts <name>`
writes them for the docs' Benchmarks page (`docs/benchmarks.json`). The
latest (`bench/results/v0.56.0/`; every app asks its server for a page's
data): fk comes first in 100 of 120 metrics, 14 tied, 6 behind. WebSockets
(`bench/meta/ws.ts`, against Nuxt's Nitro and Bun.serve alone; Next.js,
SvelteKit and SolidStart 2 have none built in): an echo at Bun's own speed
(~580,000 messages a second, Nuxt ~166,000), 8 KB per connection. Animations
(`bench/browser/animate.ts`, 1,000 rows fading out): fk's exit as fast as
by hand (Web Animations) with 489 B for animating; Svelte drops 4× the
frames, Motion for React is 51 kB.

The same blog in production (`bench/meta/run.ts`; its API route, `bench/meta/api.ts`; served by Bun, data at
once; the browser is Edge with the CPU 4× slower):

|                            | fk        | Next.js  | SvelteKit | Nuxt     | SolidStart |
| -------------------------- | --------- | -------- | --------- | -------- | ---------- |
| home, requests per second  | **8,921** | 574      | 4,950     | 1,551    | 3,726      |
| API route, GET per second  | **33,057**| 1,950    | 11,227    | 23,415   | 27,669     |
| home, latency p99          | **14 ms** | 160 ms   | 24 ms     | 53 ms    | 37 ms      |
| server memory              | **58 MB** | 211 MB   | 88 MB     | 128 MB   | 81 MB      |
| JavaScript for the home    | **15.1 kB**| 137 kB  | 35.4 kB   | 76.9 kB  | 34.8 kB    |
| script time while loading  | **0.8 ms**| 6.4 ms   | 1.6 ms    | 4.1 ms   | 2.5 ms     |
| first contentful paint     | **40 ms** | 56 ms    | 68 ms     | 56 ms    | 48 ms      |
| first paint, styled, slow 4G| **208 ms**| 376 ms  | 584 ms    | 240 ms   | 724 ms     |
| production build           | **121 ms**| 2.58 s   | 2.05 s    | 4.99 s   | 3.60 s     |
| save → page updated (dev)  | **10 ms** | 119 ms   | 21 ms     | 24 ms    | 59 ms      |
| save → server answers (dev)| **59 ms** | 144 ms   | 64 ms     | 110 ms   | 105 ms     |

Every page is rendered on each request. Next.js renders ~2 ms of CPU per
request (one request at a time: p50 2.9 ms on Bun, 2.6 on Node; under load
596/s on Bun, 471/s on Node); its default, a home rendered once at build
time and served as a file, gives 2,796/s, still under a third of fk
rendering each time.

Where fk is not first: the bundle of the table app (Solid 7.1 kB, fk 8.0),
the JavaScript a page loads
to call a server function (Nuxt 26 B and Next.js 214 B, fk 425: theirs is in
every page's bundle), and in the
styled blog (`bench/meta/css.ts`) the click on a post made with the mouse,
over the link first, until its title shows styled on slow 4G (SolidStart
7.8 ms, fk 16: SolidStart asks for the post as the pointer reaches the
link, fk once it has stayed 65 ms over it, so a pointer passing by asks
for nothing). And a few within 8%: creating
1,000 and 10,000 rows and appending 1,000 with the CPU 4× slower
(Solid, by 0.1 to 4 ms; the create, append and clear benchmarks trade
places from run to run), and four signal benchmarks against alien-signals,
each of them won by fk in another run (a deep chain 35.5 vs 32.6 ms, a
wide diamond 19.1 vs 17.7, the kairo diamond and broad cases by 0.3 ms).

See `bench/browser/` for the apps run in the page against vanilla JS, Solid,
React, Svelte and Vue, `GUIDELINES.md` for the rules every API is judged by,
`ARCHITECTURE.md` for how fk works inside (and why), and `OPTIMIZATIONS.md`
for every optimization measured, kept or dropped.

## Layout

```
src/reactive.ts      signals, memos, effects, ownership, context
src/dom.ts           renderer, $if, Switch, Dynamic, Portal, lazy, Suspense, ErrorBoundary, For, render, hydrate
src/events.ts        event delegation
src/head.ts          <title>, <meta> and <link> in the document's head
src/resource.ts      resource: async data as a signal
src/store.ts         store: plain objects and arrays, reactive per property
src/router.ts        fk/router: Router, Route, href, navigate, params, search...
src/routes.ts        fk/routes: file-based routing at runtime (FileRouter, load's data)
src/routes-scan.ts   reads a routes/ folder into routes and their types (used by the CLI)
src/api.ts           fk/api: calls to the app's endpoints, typed from their files
src/virtual.ts       fk/virtual: VirtualList, a list rendering only the rows in view
src/server.ts        fk/server: renderToString, renderToStream, renderToResponse
src/server/dom.ts    the DOM layer on the server: the same API, writing strings
src/hot.ts           hot components in development
src/jsx-runtime.ts   JSX runtime used by Bun (jsxImportSource: "fk")
src/compiler/        JSX compiler: live expressions, templates, props
src/plugin.ts        Bun plugin running the compiler (fk/plugin)
src/ssr-plugin.ts    the plugin for server modules (fk/ssr-plugin)
src/dev-plugin.ts    the plugin in fk dev, with hot components
bin/fk.ts            CLI: dev and build, for a page, a server entry or routes/
docs/                the documentation site, made with fk (routes/)
test/                tests with a custom minimal DOM (no jsdom); page-app/ and
                     ssr-app/: the apps the CLI's tests build and serve
bench/               benchmarks: reactive core, browser, servers, meta-frameworks
```

## Installation

fk runs on Bun (tested with 1.4.5) and has no other dependency. It is not on
npm (the name `fk` there is another package): add it from its Git
repository, at a release tag, and add it again with a newer tag to upgrade.

```bash
bun add git+ssh://git@github.com/KaikSelhorst/fk.git#v0.56.0
bunx fk dev index.html   # the fk command comes with it
```

With no entry, `fk dev` and `fk build` look for a `routes/` folder (each
file a page, rendered on the server) or an `index.html` in the current
folder.

In the project's `tsconfig.json`:

```json
{ "compilerOptions": { "lib": ["ESNext", "DOM", "DOM.Iterable"], "jsx": "react-jsx", "jsxImportSource": "fk", "module": "Preserve", "moduleResolution": "bundler", "types": ["bun"] } }
```

For `bun test`, load the compiler before the tests, as `fk dev` and `fk build`
do:

```toml
# bunfig.toml
[test]
preload = ["./fk-preload.ts"]
```

```ts
// fk-preload.ts
import { plugin } from "bun";
import { fk } from "fk/plugin";
plugin(fk());
```
