# fk architecture

How fk turns JSX into DOM that updates itself, and why the code looks the way
it does. Most of the unusual code exists for a measured reason; this document
names it and points to the measurement in `OPTIMIZATIONS.md` (as "§ 12.1").

```
your .tsx ──► compiler (Bun plugin) ──► JavaScript with templates and getters
                                              │
                                              ▼ at runtime
                 signals (reactive.ts) ◄──► bindings (dom.ts) ──► DOM nodes
```

## Files

| file | role |
|---|---|
| `src/reactive.ts` | signals, memos, effects, ownership, the scheduler, probing |
| `src/dom.ts` | the renderer: inserting values, regions, bindings, templates, `$if`, `Switch`, `Dynamic`, `Portal`, `lazy`, `Suspense`, `ErrorBoundary`, `For`, `Index`, hydration |
| `src/events.ts` | the delegated event types, shared by the renderer and the compiler |
| `src/elements.ts` | void elements and the props set as DOM properties, shared by the renderer, the server and the compiler |
| `src/flow.ts` | what the control flow components read from their props, in the browser and on the server |
| `src/head.ts` | `<title>`, `<meta>` and `<link>` going to the document's head, `<html lang>` to its `<html>` |
| `src/resource.ts` | `resource()`: async data as a signal (bundled only when used) |
| `src/store.ts` | `store()`: plain objects and arrays, reactive per property (bundled only when used) |
| `src/index.ts`, `src/public/router.ts`, `src/public/routes.ts` | the API of `fk`, `fk/router` and `fk/routes`: the documented names only |
| `src/internal.ts` | `fk/internal`: what compiled code imports (`$tpl`, `$if`…), apart from the API |
| `src/router.ts` | the router (`fk/router`'s code, with what fk/routes uses of it) |
| `src/server.ts` | `fk/server`: `renderToString`, `renderToStream`, `renderToResponse` |
| `src/server/dom.ts` | `dom.ts`'s exports on the server, writing strings (`fk/internal/server-dom` for compiled server code) |
| `src/virtual.ts` | `fk/virtual`: `VirtualList` (its own entry point) |
| `src/animate.ts`, `src/sound.ts` | `fk/animate`: presets for `enter` and `leave`; `fk/sound`: a UI's sounds (each its own entry point) |
| `src/components/` | the unstyled components' behavior (`popup.ts`: dialogs and popovers; `menu.ts`, `tabs.ts`…), each its own module; `shared.ts`: what they share |
| `src/routes.ts` | file-based routing at runtime (`fk/routes`' code; the server and the code fk writes from `routes/` import the rest from `fk/internal/routes`) |
| `src/routes/` | the code of `src/routes.ts` (which lists its exports), a file per subject: `types.ts`; `paths.ts` (which file a URL is); `browser.ts` (`FileRouter`, a navigation's data and CSS); on the server `request.ts` (what is kept for a request, its scope, cookies), `answers.ts` (middleware, `error`, `redirect`, `after`), `pages.ts`, `endpoints.ts`, `functions.ts` (server functions, forms) and `form-body.ts` (a call's body, read as it arrives), `sockets.ts` (and `socket-limits.ts`, which the servers read), `sessions.ts`, `locales.ts`, `static.ts` and `prerender.ts` (static pages), `sitemap.ts`. No import cycles: `request.ts` and `paths.ts` at the bottom, `prerender.ts` at the top |
| `src/api.ts`, `src/public/i18n.ts` | `fk/api`: typed calls to the app's endpoints; `fk/i18n`: the names of `src/routes/locales.ts` |
| `src/fn.ts` | a server function's call from the browser (`fk/internal/fn`) |
| `src/compiler/` | the JSX compiler (see its `index.ts` for the map of its files) |
| `src/build/` | what a build does to an app's code, never in a bundle: `plugin.ts` (`fk/plugin`: the compiler on `.tsx`/`.jsx` files in `Bun.build`, the dev server and tests; options `ssr`, `hot`, `routes`, `server`, `split`), `ssr-plugin.ts` and `dev-plugin.ts` (it registered for the server, and as `fk dev` runs it), `routes-scan.ts` (a `routes/` folder scanned), `server-fns.ts` (what `server(fn)` becomes), `server-only.ts` (what only `load` and the server functions use, out of the browser's module), `server-exports.ts` (which exports of the app's modules only the server uses, for that: the app's modules walked from the server's side and from the browser's, before the browser's production build), `kept.ts` (what a module still runs in the browser with a value that looks like a secret, for the build's warning), `split.ts` (a module split by export for production), `fonts.ts` (a font's fallback fitted to its metrics) |
| `src/dev/` | `fk dev` only: `hot.ts` (hot components, `fk/internal/hot`), `log.ts` (its terminal), `relay.ts` (the browser's logs sent to it), `overlay.ts` (the error overlay), `state.ts` (the tools for an assistant), `shared.ts` (on the server, a module's signal written for a request) |
| `src/jsx-runtime.ts`, `src/jsx-dev-runtime.ts` | the JSX runtime, for JSX the compiler leaves alone |
| `src/platform/bun.ts`, `src/platform/cloudflare.ts` | the server a build runs on each platform: Bun's (`dist/server.js`), a Cloudflare Worker (`--target cloudflare`); the only files of the runtime that use a platform's own API |
| `src/platform/fresh.ts` | whether the browser's copy is current (`If-None-Match`), for both platforms |
| `bin/fk.ts`, `src/cli/` | the `fk` command, a file per part: `args.ts` (the command line, checked), `dev.ts` (and `dev/`, for an app rendered on the server: `process.ts` runs its server in a child and starts it again, `server.ts` is that server, `modules.ts` the app's modules loaded again on a save, `errors.ts` what fails, `requests.ts` what `/__fk/…` answers, `page.ts` the scripts each page gets, `files.ts` which files are the app's), `build.ts`, `check.ts` and `problems.ts` (`fk check`: what is wrong in an app, found without running it), `messages.ts` (`fk messages`, and the messages a build reads); what they share: `report.ts` (what stops fk, its usage), `generate.ts` (the server and client written from `routes/`), `client.ts` (the browser's build), `folders.ts` (what a build may empty), `plugins.ts` (the app's own), `prerender.ts`, `cloudflare.ts` |

## 1. The reactive core (`src/reactive.ts`)

Three classes, one inheritance line:

- **`Source`**: a signal. Holds a value (`val`) and its observers. `.value`
  reads and subscribes the running computation; `.value = x` writes and
  schedules the observers; `peek()` reads without subscribing.
- **`Computation`** (extends `Source`): a memo or an effect. Has a function,
  the sources it read last time, and owns what it creates (child
  computations, cleanups).
- **`Binding`** (extends `Computation`): an effect that writes one thing into
  the DOM. It stores its target (`el`), what it reads (`src`), a `key`, and
  runs a *shared* update function with `this` = the binding, so a binding
  allocates no closure (§ 7.2).

**Propagation is push-pull** (CLEAN / CHECK / DIRTY): a write marks direct
observers DIRTY and their dependents CHECK; effects are queued and run after
the write (or the batch). A memo only recomputes when read and when a source
really changed, so updates stop where values stop changing.

**Dependencies are kept stable**: a run re-reads its sources in order; while
they match the previous run nothing is allocated, and only a changed tail is
re-subscribed (§ 9.1). Sources and observers are stored as interleaved arrays
`[node, slot, node, slot…]`, where `slot` is the position of the other side,
so unsubscribing is an O(1) swap-remove (§ 8.4).

**Ownership**: everything created while a computation runs belongs to it and
is disposed when it re-runs or is disposed. `runTop()` runs dirty owners first,
so a child never runs with state its parent is about to replace.

**The direct path** (§ 12.2, § 13.2): most DOM updates are a binding reading
one signal that holds a primitive (`<td>{cell.value}</td>`). `flush()` runs
those through `direct()`, which skips dependency bookkeeping and the owner
walk; `directRun` tells the update function to read the signal with `peek()`.

**Probing** (§ 14.4): `probe(fn)` evaluates an expression under a fixed
listener that only records what it reads, creating nothing. `promote()` then
turns that record into a binding's subscriptions. This is how compiled
expressions become bindings only when they read a signal (section 3).

`selector(source)` gives O(1) selection in lists: each key has its own
readers, so changing the selection re-runs only the old and the new row.
Its subscriptions are stored as `(selector, key)` pairs in the reader's
cleanups, with no closure per reader (§ 8.3).

## 2. The compiler (`src/compiler/`)

The compiler runs on source text. fk uses only Bun, which compiles JSX but
exposes no syntax tree, so the compiler scans the code itself:

1. **`scanner.ts`** copies JS/TS through, tracking strings, comments, regexes,
   template literals and brackets just well enough to find where JSX starts
   and ends, and parses each JSX tree (`jsx.ts`). Expressions inside JSX are
   scanned recursively, so JSX nested in expressions is compiled too.
2. **`codegen.ts`** turns each tree into JavaScript:
   - an HTML/SVG element becomes a **template**: its static HTML is parsed once
     (`$template`) and cloned for every instance; a generated `wire` function
     finds the dynamic nodes by walking `firstChild`/`nextSibling` and calls
     one helper per dynamic part (`$child`, `$class`, `$attr`…). The kind of
     each prop is resolved at compile time (§ 7.1).
   - its values come from **one getter per instance**,
     `(i) => i === 0 ? … : i === 1 ? … : …` (§ 14.3), evaluated when the
     template is materialized.
   - a component becomes `$c(Component, props)`, with its live props as
     getters; a fragment becomes its children.
   - an element with spread props keeps its tag and children in the
     template; its props, in order, go to `$spread` (with `$merge` when there
     are several sources), which binds the live ones (getters) like written
     props. A component's spreads become `$c(C, $merge(…))`: getters are
     forwarded, never read early.
   - a spread of an expression (`{...(on.value ? { title } : {})}`,
     `{...p.attrs}`; a plain name is passed as it is) goes through
     `$live(() => …)`, which probes it: one that reads no signal is its object,
     as above. A live one is a memo of the object, and the props that hold it a
     proxy (`LiveProps`) that looks each key up in the sources as it is read,
     the last that has it winning, with a memo per key read: a key comes, goes
     or falls back to an earlier source, and only what reads a key whose value
     changed runs. `$merge`, `$rest` and `$spread` (so `Dynamic` too) hand such
     props to it through a hook the first `$live` sets: an app without a live
     spread carries none of it. On an element, an effect finds the new keys
     and binds each once, outside itself; a handler is one listener that calls
     what the spread gives as the event comes. The server reads spreads once.
   - nesting the HTML parser would restructure (`<tr>` directly in
     `<table>`, a `<div>` in a `<p>`) is a build error naming what to write
     (`misnested`): the server's HTML would be another tree; other children
     a template cannot hold as written (a `<textarea>` in a `<div>`) become
     a template of their own, inserted at runtime; text-only tags
     (`textarea`, `title`, `style`) hold one text, static or one live
     expression. What a template cannot hold (`<script>`, `<html>`,
     `<template>`…) stays JSX for Bun's JSX runtime.
3. **`live.ts`** decides which expressions are live: anything but literals,
   plain names and functions. `x.value` is passed as `x` with a flag, so a
   signal is bound directly and keeps the direct path.
4. **`props.ts`** rewrites destructured component props
   (`function User({ name })`) as reads of the props object (`_$p.name`), so
   they stay live. It works on the scanner's tokens with heuristics, and is
   the most delicate part of the compiler. `...rest` becomes a second
   parameter with a default, `rest = $rest(_$p, ["name"])`, an object that
   keeps the other props' getters. Whenever it cannot be sure (a
   redeclared or reassigned name, nested patterns) it leaves the
   component as written and prints a warning. It also warns about a prop read
   once in the body (outside JSX and functions), erring on the side of
   silence.
5. **`html.ts`** knows what the HTML parser does with markup: which elements
   can be nested in a template as written, SVG namespaces, JSX whitespace.

When the compiler cannot handle something, it leaves it as JSX: the runtime
renders it correctly, only without templates.

## 3. The renderer (`src/dom.ts`)

**Descriptors.** JSX produces descriptors, not DOM: `FkTemplate` (compiled
HTML), and `FkElement` for components (`$c`) and for elements built through
the JSX runtime or `h()`. `insert(parent, value)` turns any value into DOM:
descriptors, text, arrays, nodes, and reactive values (signals and
functions), which get a *region*, an effect that replaces its content when
the value changes.

**Two ways to build an element.** Compiled JSX clones templates; JSX the
compiler leaves alone (markup a template cannot hold, such as `<script>`, or
no compiler at all) goes through `createElement`, which applies props one by
one (`setProp`). `insert()` does not reference `createElement`: the JSX
runtime and `h()` install it (`useElements`) the first time they build an
element, so a compiled app that never needs it does not include it (§ 15.1).

**Compiled live expressions.** For each live expression, the helpers in the
"Live expressions" block:

1. probe it (`probeValue`);
2. if it read a signal and its value is plain, create its binding from the
   probe (`bindLive`) and apply the value: it does not run twice;
3. otherwise take the plain path (`plainValue`): the value itself if it read
   nothing, as if written without a getter (`{row.id}` becomes plain text, and
   a signal returned as is is bound directly), or a getter.

So writing everything without `() =>` costs nothing at runtime (§ 14).
Text and class bindings keep no closure: they call the values getter with
their index, stored in `key` (§ 14.5).

**Bindings' update functions** (`updateChild`, `updateClassName`…) are shared
by every binding of their kind and use the binding's fields:

- `updateChild` keeps the text node it wrote (`text`, § 12.1) and returns the
  string it wrote, which the next run gets as `prev` to skip equal writes
  (§ 9.3). To insert non-text content it passes the value through the
  binding's `val` field, to avoid allocating a closure.
- `setClassName` skips writes of an unchanged class (§ 7.3).

**Events** that bubble are delegated: one listener per event type on
`document`; the handler is stored on the element (`el.$$click`) and found by
walking up from the target. The compiler picks this per name (`DELEGATED` in
events.ts); any other `onX` is a listener on the element itself. `on:name`
is only for a custom event `onX` cannot spell (uppercase letters, a dash):
the scanner makes `on:click` a build error naming `onClick`.

**Lists.** `For` matches rows by item (or by key with `by`) and reconciles
with the fewest DOM moves: fast paths for appending, removing and clearing,
for swaps and single moves (§ 4.1), then a longest increasing subsequence for
the rest. Each row is an owner, disposed when the row goes away.
`<For by="index">` is another list, `Index` in dom.ts (exported as the
helper `$Index`): it keeps rows by position and updates the item signal of
the positions that changed. The compiler writes `_$Index` for it, and the
JSX runtime and `h()` swap it in (`byIndex`), so `For` carries none of it. A row built from a template is placed without reading the DOM back
(§ 13.1).

**Regions.** A reactive value is a region: a `Head` (one object, with a
shared update function instead of a closure) and an end marker. `insert()`
returns where what it inserted begins (a node, or the `Head` of the region
or list it begins with), so a region or a row keeps that and asks for the
node only when it clears; rows need no markers of their own (§ 28.3). More
than 8 nodes are cleared with one `Range` (§ 27.3).

**Branches.** A JSX child `{a ? <X /> : <Y />}` or `{a && <X />}` keeps its
condition in a memo and only switches branches when the condition's
truthiness changes; a branch is read only when shown, so `{user.value ?
user.value.name : …}` never reads a missing user. The
scanner records the child's top-level `?`, `:`, `&&` (and what makes a
split unsafe: `,`, `=`, `=>`, `||`/`??` for `&&`), and if a
branch holds JSX writes it as `$if(() => a, () => X, () => Y)`, a memo
compared by truthiness. Inside a JSX expression, an arrow function's
concise body (and the parentheses around it) is scanned the same way, as a
frame that ends at its level's `,`/`;` or closing bracket and is rewritten
in place (a `:` with no `?` of its own, or an `await` in it, leaves it; so
do parentheses whose value something reads, one pair or more, `(a && <X
/>) || <Y />`: what `$if` gives is never falsy). So is what a component
returns: its concise body (`const Gate = () => a ? <X /> : <Y />`), or each
`return` at its body's own level (a capitalized function, or a default
export: a route's page), and each `return` of a block-bodied arrow inside
JSX. A function that is neither keeps returning what it returns. The slot's
probe reads nothing while `$if` is made, so the slot becomes a region over
the returned function, created once. The server build rewrites the same way
(its `$if` renders the branch once): both sides then give a function where
the other does, so hydration finds a region where it expects one (a row of
a `.map`, a component's return).

**A `.map` is a `For`** when it is a JSX child's whole expression over
something live: `{todos.value.map((t) => …)}` (it reads `.value`) or over
props (`_$p.items`, a destructured prop, or the component's own name for
them, `p.items`), with one callback of one
parameter. The scanner records the child's top-level `.map(`, its argument
and anything around it, and writes `_$c(_For, { children: fn, $$: { each:
() => list } })`, what a written `For` compiles to, in the browser and on
the server alike (hydration expects `For`'s markers). A fixed array, an
index parameter, or code after the call (`.join(", ")`) leaves it a map.

**Class objects** written in place (`class={{ active: on.value }}`) compile
to `$classes`, which toggles each key; every other `class` is a string
(`$class`), so apps without class objects carry none of it.

**`Switch`, `Dynamic`, `Portal`, `lazy`.** `Match` renders nothing: the
`Switch` reads its cases' props and one memo returns the winner (its index,
and its value for a keyed case), so only the conditions up to the winner are
tracked and the same winner keeps its content (§ 28.1). `Dynamic` is a region
over a memo of the component. A `Portal` inserts into its mount; a single
element goes in alone, without markers, and an effect exists only when the
mount changes or a waiting `Suspense` holds it (§ 27.5). A `lazy` component
waits once per boundary (a counter of its instances in it), with no closure
per instance (§ 27.4).

**The head** (`src/head.ts`). The compiler turns `<title>`, `<meta>` and
`<link>` outside an `<svg>` into `$Title`, `$Meta` and `$Link` components,
rendered where written: a hidden branch's do nothing, a disposed one's go.
One per key; the latest rendered wins and the one before comes back when it
is disposed. In the browser each takes over the head's element with its key
(`data-fk`, written by the server) (§ 31.3), and the server's own is not put
back when it goes: `hydrate()` marks them (`$s`), so one a `lazy` component
takes over later is known too; those of one that goes before are removed.
`<html>` becomes `$Html`: its
attributes are the document's `<html>`'s, collected apart from the head
(`collected.html`) and written over the document's start's (`withHtml` in
`src/server.ts`, so the start shared by every page of an app stays one
string while the language does not change); in the browser, set on
`document.documentElement` and given back when disposed. A `lang` with no
`dir` sets `dir="rtl"` for a language written right to left.

**`store`.** A store is a `Proxy` over the plain object. Its proxy lives on
the object under a hidden symbol, and its nodes (`StoreNode`, a `Source`) on
the proxy's own handler, created only when a computation reads a property:
a read outside one costs a property lookup. An array has a single node for
its contents (any index and the length); its mutating methods run on the raw
array and notify once. Two hooks connect it to the renderer without making
apps that use no store pay for it: `list()` reads `each.length` while
tracked, which subscribes a store array through its proxy, and diffs
`each[Symbol.for("fk.raw")]` when present; and the compiler marks member
paths (`{row.label}`, deref 2), so `$child`/`$insert` ask `storeText` (a
no-op until the first store exists) whether the probe read exactly one store
property and got its value as is, in which case the text node becomes that
node's sink, as a signal's would. The property has to be the path's own, not
one a getter of `row` computes from: the values getter gives the object a
text's path reads from at `~i` (`row` for `row.label`, each object once),
which only a store asks for, once the rest matches.

**`ErrorBoundary`.** It is a region (a getter, like a branch) that creates its
children inside an owner whose context holds its error handler. An error
while creating them is caught there, with a `try`, and what was created
before it is disposed. An error in a later update surfaces in `flush`, which
catches each node's error: the first boundary registers (`catchErrors`) a
function that walks up the failing node's owners to the nearest boundary's
handler, which bumps a signal so the region shows the fallback and disposes
the children. Unhandled errors are still thrown by `flush`, as before. Apps
without a boundary keep only the `null` check in `flush`.

A boundary around the router's routes (a layout's `children`) is reset when
another page shows there. Each place the router shows a route tells the
boundaries around it (`tell`, through the same hook). As one of them shows its
fallback, a render effect in the boundary's own region (the routes' owners are
disposed) follows `shared.page`, the router's match on screen, which changes
once the next page's code and data are in. The query is not part of a match, so
`want` compares it only while a fallback shows. A route whose data failed ahead
of the router (its parameters changed) says so (`failedAhead`): the fallback is
that page's already.

**`resource` and `Suspense`.** A resource is a `Source` subclass, so its
`.value` is a plain signal read and binds directly. While its first load is
pending, a read also registers it with the nearest `Suspense` (found through
context from the reading computation's owner), which counts what it waits
for. `Suspense` renders its children once, between two markers, and moves
those nodes into a detached fragment while the count is above zero: their
bindings keep running there, and the nodes come back unchanged.

## 4. The router (`src/router.ts`)

Its own entry point: an app that does not import it carries none of it.
`<Route>`s are read once from the Router's children (as `Switch` reads its
cases), flattened into branches (the chain of routes to a leaf and its
joined pattern) and sorted by specificity per segment: static, `[param]`, the
path's end, `[...rest]`. A parameter may have an extension after it
(`[slug].json`, `[...path].md`, `Segment.ext`): it matches a (last) segment
that ends with it, its value without it, and ranks before the same parameter
without one (a rest with one before a plain `[param]`, so `/docs/a.md` is
`[...path].md`'s beside `[slug]`). `scanRoutes` refuses any other name with
a `[` or `]` (`post-[slug]`, a folder `[...rest]/` or `[id].json/`), which
`parse` would read wrong. Patterns are written as route files are named, so
fk/routes passes its files' segments to the Router as they are. The match is a memo whose `equals` compares the branch
and the parameters; each depth shows its route through a memo of the route,
so a route stays mounted while its parameters change and a layout while its
child changes (§ 30.1).

The state (location, base, match) is per Router, through a context: in the
browser the page has one, made on first use with its listeners; `<Router
url>` on the server makes its own and touches no `window`. The state keeps
the current `URL`, so a navigation resolves against it instead of reading
`window.location` (§ 30.2). Links are one click listener on `window`, after
fk's delegated handlers on `document`, so an `onClick` calling
`preventDefault()` wins.

Lazy routes: the Router keeps two matches, the location's and the one on
screen; while a lazy component of the new branch loads, the old page stays.
`pointerover` and `focusin` preload a link's lazy route, only when the Router
has one (§ 30.3).

### The virtual list (`src/virtual.ts`)

`fk/virtual`, its own entry point, renders a fixed pool of rows: those that
fit, one more, and the overscan on each side. Row k shows the item i of the
window with i % P === k, so moving the window by one row changes one row's
index, item and `translateY`; scrolling creates and disposes nothing. The
pool is an `Index` over `[0 … P-1]` (it hydrates and follows the list's
length like any list), each row with a memo for its index and one for its
item. Its elements are made with `$el`, `$attr` and `$child`:
the same code renders on the server and takes the server's rows over (§ 24.2).

## 5. Server rendering and hydration (`src/server.ts`, `src/server/dom.ts`)

**On the server** the plugin's `ssr` option compiles each template to a
string builder (static HTML concatenated with helper calls, with the slots
the browser's template has) and loads `src/server/dom.ts` in place of
`dom.ts`: the same exports, writing strings. The app's code runs as written.
`renderToString` renders, waits for what the render started (resources,
`lazy`), and renders again; the resources' values go after the markup in a
`<script type="fk/data">`, keyed by their place (the Suspense's id and their
order in it), not their order in the page. Markers: `<!--[-->…<!---->`
around a hole or a region, `<!--$-->` for a node the client keeps empty
(§ 31.1).

**Streaming** (`renderToStream`): the page goes once what loads outside any
`Suspense` has loaded; a boundary still waiting writes its fallback between
`<!--fk-b<id>-->` comments and is rendered again in its owner when its loads
end, sent as a `<template>` and a script that puts it in place. When the
stream ends the page is what `renderToString` writes (§ 31.2). A boundary
that fails never ends the stream: the `ErrorBoundary` around it shows its
fallback (one that throws, the next one up); else a page of `routes/` gets its
error page (below), and any other the status in the boundary's place, its id
in the data (`"!.0"`) so the browser renders that boundary anew.
`renderToResponse` writes the document around it (head tags, `<Status>`,
the client's script) and renders whole for crawlers (§ 31.3).

**Hydration** (`hydrate()` in `dom.ts`): nodes are created in document
order, so a cursor takes over the node in place wherever one would be
created; compiled walks reach a hole's marker through `$m`. Regions take
over their range, lists their rows, `Suspense` its bounds; a lazy component
not loaded yet keeps the server's nodes and hydrates them when it arrives
(§ 31.4). An `ErrorBoundary` whose content throws empties its range and creates
its fallback there: the server's nodes may be the fallback's or the content's,
and the content may have taken some over. `hydrate()` is a batch: what a
component writes meanwhile updates what is already shown once every node is
taken over, before it returns, its nodes created as in any update. The
hydration code is an object only
`hydrate()` makes: other apps carry only the checks where nodes are created.
Mismatch reports run in development only; a production build trusts the
server's markup.

## 6. File-based routing (`src/routes/`, `src/build/routes-scan.ts`)

The CLI scans `routes/` (`src/build/routes-scan.ts`: files and folders are segments,
`layout.tsx`, `middleware.ts` and `error.tsx` are reserved, `_` and `.` files are helpers, a regex tells which
export `load`) and writes `.fk/server.ts` and `.fk/client.ts` from it (on
the client, each route a dynamic import). At runtime the files become
fk/router's `<Route>`s (folders nest, layouts wrap); the server finds a
request's page or endpoint with the router's own matcher (one parser, one
ranking: the server and the browser never choose differently). Each route's data
is a `resource`: on the server it waits and goes with the page; in the
browser its fetcher asks the server for that route's data (`x-fk-data`
header, answered by `dataResponse`). The router keeps the page being left
until the next route's module and data are there; one request per route and
visit. What a visit asked for goes with it: on each navigation, and when an
error page shows, `forget` drops the data (and the requests on their way) of
the routes neither on the page nor at the location, by each route's own key, so
two pages of a folder still share their layout's request. A layout may hide its
children and show them again (or be saved in fk dev): their data stays while
their route is the one matched (`hidden`), and a route rendered with no data
yet (a layout that starts closed) waits for it itself. The pointer over a link
loads its route's module only. fk/routes
listens for the mouse staying over a link (65 ms; a touch presses at once)
or a link pressed (the router tells which route it goes to) and sends the
data request ahead, which the click's navigation takes if it was sent less
than 3 s before (else it asks again); releasing the pointer drops any it did
not take, after the click's handler: data fetched ahead is never kept for a
later visit, and apps of fk/router alone carry none of it. The focus asks
for the code alone: a key moving through links would ask for each one's
data. On the click, the route starts loading (its data first,
then its module, each asked for once) before the history entry is written:
`pushState` and the location's update run while the requests travel.

A layout's data below it: in components, the layout puts its data's reader
in a context around what it wraps (`layoutData` finds it by key); in a
load, `parent(key)` runs the layout's load through `serverLoad`, which keeps
each request's loads by route (a WeakMap on the Request): the layout's own
data and every `parent()` share one run, across render passes and in a
navigation's data request. fk's generated server passes `serverLoad` to
`FileRouter`; the browser's bundle never imports it.

A data request runs one route's load, not the layouts above it: a layout's
load is no guard for the pages under it (Remix and SvelteKit behave the
same; running the layouts' loads on every page's request would cost one
more load per navigation). `dataResponse` answers only a file of the path's
chain (`chainOf`), 404 otherwise, so no route's load runs with another
path's parameters.

Middleware is the guard: `middleware.ts` is a route file of its own kind
(the scan's, server only: the client's manifest leaves it out). For a
request, the middleware files whose folders hold the answering file's run
in order (`localsOf`), each kept on the request as loads are, so the page,
its data request, a load and parent() share one run. fk's generated server
runs them before a page renders (`middlewareResponse`), `dataResponse` before
any load (for the page of the path, whichever file's data is asked), and
`endpointResponse` after the Origin check and before the handler or a
mounted router. A load reads the locals at once when they are there, and
waits for them otherwise (a server of one's own that never called
`middlewareResponse`), so no load runs ahead of its middleware. The empty
locals are one frozen object, shared. The routes' types list, for each
file, the middleware above it; `LocalsOf` merges what they return.

A page without a load has no data request to run its middleware in a
navigation. The scan knows which of them are under a middleware, and the
client's manifest marks those (`guarded`): the browser asks for their data all
the same, by the same path as a load's (prefetched, one request, dropped on
leaving, asked again for another key), and `dataResponse` runs the middleware
and answers `null`. Every data request runs all of its page's middleware, so
one a layout sends for the same path is the page's too: no second one. The page
the server rendered counts as asked. An app with no such page has no mark, and
its client no code for them (`FK_UNGUARDED`); a static site's neither: no server
would answer.

`onResponse(fn)` keeps `fn` on the request, with the loads. The generated
server ends with `respond(request, answer)`: with no callback kept it gives
the answer untouched (an error thrown as it was), so an app whose middleware
never calls it pays one map lookup. Otherwise the answer is copied (a
redirect's or a fetch's headers are immutable) and given to each callback,
the innermost first; an error becomes a 500 given with it, and is thrown
again unless one returns a Response. A streamed page is answered when its
shell is ready, so the callbacks run before its body is sent.

`load` never reaches the browser: after the fk plugin compiles a route file
for the client, Bun's transpiler drops the `load` export and the imports
only it used (§ 32.1).

Server functions are found at build time, not at runtime
(`src/build/server-fns.ts`): in a module that imports `server` from fk/routes, a
`const name = server(…)` at the top level, its id the file's path from the
app's folder and the name (`lib/posts.ts#like`). The scan works on a copy of
the module with what is not code blanked (strings, comments, regexes,
templates' text, JSX's markup: `mask`), so finding the call's end needs only
brackets, and an `import` or a `server(` inside a string is none. Anywhere
else `server(` is a build error with the file and the line: a function made
inside a component would close over its variables (what Qwik and Next.js
send to the server, or refuse at runtime) and would have no stable name. So is
`server` used any other way (a variable holding it, `import * as`): a call
made through it would not be found, and its code would ship. In a .ts
module `<T>x` is a cast, so the scan reads no markup there; in a .tsx one,
`<T,>(…) =>` is a generic arrow. Whatever the scan misses, the last check is
a parser's: after the imports are trimmed, a browser's module that still
imports `server` fails the build.
For the server the plugin inserts the id (`server("id", fn)`: an insertion,
lines kept), and `server()` registers the function by it. For the browser it
replaces the argument with the id and the callee with fk/internal/fn's `remote`
(blank lines in place of the code), and Bun's transpiler then drops the
imports only the removed code used, as for `load`. The page imports fk/internal/fn,
not fk/routes: importing fk/routes from a page would move the routes' code
out of the entry into a chunk shared with the page (the bundler's
splitting), which every page then loads; through fk/internal/fn an app without
server functions carries nothing (14,427 B gzip against 14,429), and a page
calling one 417 B (forms, the page the call comes from and `formResult`'s event included; the plugin writes the call's URL, encoded, so the browser does not). A redirect answered to a call is followed by clicking a
link (the router takes the click when there is one), so fk/internal/fn does not
import the router either.

`locals()` reads an `AsyncLocalStorage`, made once and at once
(`process.getBuiltinModule`, synchronous: the first calls of a server may
come together, and an asynchronous import let two of them make one each,
`locals()` then reading the other's). A server function's call runs in it,
and so do a load and an endpoint's handler, with their middleware's locals,
so a server function they call reads the request's; an app without server
functions does not enter it (no cost, measured the same). Called on the
server, a server function gives what the browser would: its result through
JSON (the type's `Json<R>`, true on both sides) and a Response it returns
thrown, the answer of the load or endpoint that called it. On a save in development, the server functions of the modules
evicted are dropped before they load again: one deleted or renamed answers
no more.

`cookies()` keeps a request's jar with its loads: the Cookie header parsed
when first asked, and the Set-Cookie lines its answer gets, one per name,
path and domain (the last set wins). The answer takes them once:
`fnResponse` on its own answers (a server of one's own has no `respond`),
`respond` on the rest, before the onResponse callbacks see it. A request
answered with none is kept in a WeakSet, so a set after its answer (a load
under Suspense, the page's shell gone) throws instead of losing the cookie;
a request that sets none pays that one entry. The middleware runs in the
request's scope too, so it reads them.

`nonce()` is kept with the request's loads too (`nonceOf`), made by whichever
asks first: the middleware for its policy, or `renderToStream`, whose inline
scripts (`scriptOf` in `src/server.ts`) all have it. An `onResponse` callback
runs in the request's scope, so it is asked there, after the page's start is
written. `fk dev` reads it back from the answer's header for its own scripts.

`formResult` brings a form's result back across its 303. `fnResponse`, for
a form the browser posted (no `x-fk-call`) with a page to go back to, puts
what the function gave (`{ i, p, d, t }`, or an error()'s `{ i, p, e, s, t }`:
its id, the page's path, its data or its body and status, when it ends) in
the `__Host-fk-form` cookie (`fk-form` where it is not Secure: fk dev on
localhost), base64url JSON, signed with the sessions' secret if there is
one, `Path=/` (what `__Host-` asks) and `Max-Age=60`; one over 4096 bytes
throws, since a browser drops it silently. On the next render
the generated server passes `formFlash` to `FileRouter` (`form`): it parses
the cookie when the Cookie header has one (else nothing is made), keeps it
for the request only if its path is the page's and it has not ended, deletes it on the answer
(the jar, before the shell's headers go), and renders the app in a context
that `formResult` reads. `formResult` is a resource, so the server's value
reaches hydration as any other; undefined is not sent. In the browser,
`callServer` dispatches `fk:fn` (`[url, response, data]`) as each call ends,
and each live `formResult` of that url takes it. The browser's bundle never
imports `formFlash`, so an app without forms carries none of the cookie's
code. The page a form goes back to is its Referer's path when the Referer's
host is the one the browser asked for (`x-forwarded-host`, else `Host`, as
the Origin check reads it: behind a proxy that ends TLS the request's own
URL has another host and scheme), kept with one leading slash. `respond`
makes a page rendered with a result `no-store` last, after the onResponse
callbacks. `withCookies` always answers with a copy: a Response the app
shares between requests must not keep one user's cookies.

`fnResponse` answers `POST /__fk/fn/<id>`: the Origin check (a form posted
from another site carries its Origin too), a JSON array of arguments or a
form's body (one FormData), the middleware of the folders above the
function's file (by its id: `routes/admin/…` gets /admin's and the root's, a
module outside routes/ the root's only; a folder with parameters gets them
from the page the call came from, which fk's call sends as `x-fk-page` and a
form's browser as its Referer, 400 from a page outside it), then the function in the
scope `locals()` reads (the browser's bundle never gets there). Only ids
registered answer. The build's server imports the modules the client's build
saw with server functions (re-exported from its entry: a package's
`sideEffects` would otherwise let the bundler drop a module whose exports no
one imports); in development the browser's bundler, in the same process,
records them, and a call imports its module first (cached, or evaluated
again after a save evicted it). The generated server tests the method before
calling `fnResponse`, so a GET pays nothing. fk's own call says so (`x-fk-call`) and gets
the result; a form the browser posted itself (before hydration, or with no
JavaScript) is shown a page: a 303 to its Referer (the site's), or to the
redirect the function gave. `server()` puts its `url` on the function, so a
form's `action={fn.url}` renders the same on both sides. With no routes,
`renderToResponse` answers the calls itself (`fnResponse([], request)`): a
server of one's own needs nothing added.

A file with no default export that exports HTTP methods or `fetch` is an
endpoint: the scan marks it, the client's manifest leaves it out (the
browser never imports it), and the server's leaves it out of the app.
`endpointResponse` answers a request first when an endpoint is the most
specific route for its path (pages and endpoints ranked together): a
method's handler, or the request unchanged to `fetch` (a router mounted).
Writes from another `Origin` are refused there, before the handler (§ 32.2).

A `Response` a handler throws or returns is the endpoint's answer. A
page's load fails its resource with it; a redirect goes through the
server's `ErrorBoundary` and `renderToResponse` sends it instead of the
page. A navigation's data request cannot follow a redirect itself
(fetch would, and not tell where), so `dataResponse` answers a redirect
with `x-fk-redirect` and the router goes there. On the server, a resource
whose load failed starts failed on the render's next pass (its error kept
per page beside the data, never sent), so a load runs once per request.

Error pages. A page's request goes through `pageResponse`: its middleware
(a refusal is a failure of its folder), its static file, then the render.
A failure (a load's `error()` or `Error`, noted with its route as the
route component throws it; a middleware's; a path no page takes) makes it
render again with the failure: the nearest `error.tsx` whose layouts ran
(none in the failed layout's folder, nor behind the middleware that
refused) shows it in place of its folder's routes, with the status, and
the failure goes with the page's data (`"!"`) so hydration starts with it.
Its boundary has the same shape on both sides (a region with the server's
`ErrorBoundary`, which rethrows, or the error page) so the nodes are taken
over. Rendering twice costs only the failed requests; the loads that ran
are kept per request. A failure once the page's start is streamed takes the
same way (`lateAnswer`): the page rendered with it goes on in the first one's
stream, its markup, head tags and `<html>` attributes put in place of those
sent (`inPlace` in `fk/server`), its data the only one, so it hydrates as any
error page; only the status, sent, stays. In the browser, the boundary (an `ErrorBoundary`
inside the folder's layout) catches what its routes throw: a navigation's
data failure (its body read before it shows), the 404 route each folder
with an error page adds; a later navigation renders the routes again once
the route there is ready. The generated client passes the boundary to
`FileRouter` only when the app has an error page: without one, a failure
loads the page from the server (a plain page with the status), and the
app carries none of it. The document is not loaded again for a request made
as it hydrates: its answer would be the same.

An `Error` of a route's load that a layout's own `ErrorBoundary` takes is
not a failure of the page: a 200 with the fallback, which the server marks
(`<!--!,n,kids,n,kids-->`: the places of the resources and Suspenses the
fallback makes, then of those after the boundary). The browser takes the
marked fallback over without running the content, so it asks for no data: its
texts stay as sent but a signal's, and its error is a generic one. The places
are ones no pass gave: what the content loaded before it failed is under those
that would have come next. A fallback that throws with the generic error (it
reads the server error's `code`) stays as sent, not live, and the rest of the
page hydrates. Any other error may be the server's alone: not marked, the
browser runs the content.

Typed routes are types only. The scan writes `.fk/routes.d.ts`, which
augments fk/router's `Register` with each file's key (its path in routes/),
kind and module; `fk-env.d.ts` references it, since tsconfig's default
include skips hidden folders. The parameters come from the key's brackets,
a call's reply from the handler's return type (`error()`'s status and body,
data as JSON). A lookup per call, measured against nested RPC types and URL
patterns (`bench/types/run.ts`: 2.5 s for 2,000 routes, against 7.3 and
18). At runtime, a key is filled by `href` (in fk/router; `navigate` uses
it too), and `fk/api` is a fetch with the key filled.

**Links.** A link is an `<a href>`. The compiler calls `$link(el)` on each
one (and the JSX runtime does, for an `<a>` with an `href`): a no-op until
fk/router installs its hook (`useLinks`). An app without the router does
not get the calls at all: `fk build` (the plugin's `links` option) looks
for a `routes/` folder or a module importing fk/router or fk/routes, so its
links carry nothing (development always marks them). In the browser the
router keeps the links in a set (each leaves it with its owner's cleanup)
and marks them in one pass per navigation: `aria-current="page"` on those
whose path is the location's, no effect per link; one MutationObserver on
their `href` marks a link again when it changes on the same page. On the server the compiler writes `$scur(href)` among
the attributes, and the Router around (its request's URL) says whether the
link is the page's: the HTML has it before any script runs.

Static pages (`prerender()`) are the same render, done once. The scan
notes the files that export `paths`; `fk build` then bundles a small entry
beside the generated server (`.fk/prerender.ts`: the manifest and the app's
`answer`, the server's chain without `respond`) and runs it in a process of
its own, so a database or a timer the app opens ends with it. For each path
of each list (checked against the key's brackets, filled by `href`), 16 at
a time (a load waiting on a database overlaps the others': 1,000 pages
whose load waits 5 ms, 10.7 → 0.55 s), it runs
the page's middleware first (one that answers, a guard, stops the build:
its file would be public), then `answer` as a request with no cookie, and
takes each load's data from that render (each ran once for the request: a
second run, as a data request, doubled the build), and writes them into
`dist/static/` with a manifest (a path → its HTML, `"<id> <key>"` → a
load's JSON; a layout's data once for its folder), then compresses them
(brotli 5 and gzip 6, one file after the other: on a page, brotli 10 was 30×
slower and no smaller, and thousands of jobs in the thread pool took twice
as long; none under 1 kB). Not in `dist/client/`:
those files are served before any route, and a page's middleware must run
before its file. The built server reads the manifest into a registry
(`Symbol.for("fk.static")`, with `send`: the copy the browser takes, a
page's weak ETag from its size and time, a 304 for it); the generated chain asks `staticResponse` after
`middlewareResponse`, which answers with the file found by its path in the
manifest (no URL parsed, no route found: 4.1 → 3.4 µs in process) (or, with `only`, a 404
outside the list), and `dataResponse` answers a static page's data from its
file after the middleware. `respond` then adds the cookies and runs
`onResponse` as for any page. A form's result (the flash cookie) renders the
page instead. In `fk dev` there is no registry: `staticResponse` runs the
list once per module (a save makes a new one) to give `only`'s 404 and warn
of a path outside it. The browser's build drops `paths` as it drops `load`,
so the browser's bundles do not change.

## 7. Development: the CLI and hot components (`src/cli/dev.ts`, `src/cli/dev/`, `src/dev/hot.ts`)

`fk dev` and `fk build` take a page (`index.html`: Bun's dev server and
`Bun.build`), a server entry, or a folder with `routes/`. `fk build`'s server
(`dist/server.js`) lists its static files (the client's, `public/`'s) once at
start: a request is a `Map` lookup, then the app's handler. The client's
files are all named by their content, the entry too (the server, built
after it, gets its name), so they go with `Cache-Control: immutable`: a new
build is new names. `public/`'s keep the names the app gave them: `no-cache`
with an `ETag` (size and time, read at start), answered 304 when the
browser's matches. Text files are compressed once, at build time, side by
side in the thread pool and while the server builds (brotli 10, gzip 9; not
source maps): a `.br` and a `.gz` beside each, kept when 10% smaller. The
server finds them beside their files when it starts and sends the one
`Accept-Encoding` allows (`Vary`, each its own ETag). Nothing is compressed
per request. With a server, the
dev server runs in a child process that loads the app's modules again in
place on a save, and only them: it watches the app's folder (and the folders
of modules it imports from outside it), takes the app's modules out of
`require.cache` (not node_modules, not fk's own) and imports the server
again. `bun --hot` did it before, and evaluated every module again, the
packages and fk included, after a hop through a file it watched (it does not
watch what a plugin loads): 67 → 56 ms from a save to the page served with
it, the browser's hot update 18 → 8 ms. A module that failed to load is
kept by Bun out of `require.cache`'s keys, and only its path takes it out:
the paths seen and the files saved are kept for that. The client is bundled
by Bun's dev server with the plugin from `src/build/dev-plugin.ts` (hot
components, routes' `load` dropped), and its script tags go into each page.
A small script in the page (an `EventSource` on `/__fk/live`) reloads a
`public/` stylesheet in place, loads the routes' data again after the
server's modules change, and reloads the page when the server restarts (a
route added or removed).

### Platforms (`src/platform/`)

`fk/routes` knows no platform: what it needs from the server it runs on is
the `Platform` it is given once it serves (`serving(platform)`, which
`.fk/server.ts` exports), and the handler gets as its second argument:

| `Platform` | Bun (`src/platform/bun.ts`) | Cloudflare (`src/platform/cloudflare.ts`) |
|---|---|---|
| `upgrade(request, room, data, socket, key)` | `server.upgrade`, the room in `ws.data`; topics `room + "\n" + topic` on Bun's pub/sub | the room's Durable Object (`FK_ROOMS.idFromName(room)`), the data in a header; the object accepts the socket for hibernation, the route's key as its tag, data and topics in its attachment (2 kB: `ws.data` is checked against 1.5 kB in fk dev) |
| `publish(room, topic, message)` | `server.publish` | RPC to the room's object, kept alive with `waitUntil` |
| `waitUntil(work)` | a set the SIGTERM handler waits for | `waitUntil` from `cloudflare:workers` |
| `disk()` | temporary files for uploads past 1 MB | none: in memory |
| `env`, `sessions` | none | the bindings (`d1Store`, `kvStore` read them by name); one Durable Object per session (`objectStore()`), deleted by an alarm when it expires |

The rest is each platform's way of sending files. Bun's server lists the
client's files once and sends their compressed copies (above), gzips a page
as it is rendered, and registers the static pages (`Symbol.for("fk.static")`,
read by `staticResponse`). The Worker leaves the files to Cloudflare
(`assets/`, `_headers` making `/_fk/*` immutable: the client build names its
files under `_fk/` for this target), and sends a static page from the assets
through the `ASSETS` binding after its middleware, with an ETag made at the
build (`/_fk/static/*` is `run_worker_first`, so its own URL reaches the app
and is a 404). `fk build --target cloudflare` bundles for workerd (`target:
"browser"`, conditions `workerd`, `node:*` and `cloudflare:*` external, `Bun`
renamed where code reads it so what is left of it is found), writes
`wrangler.json` (the app's `wrangler.jsonc` merged in, fk's keys refused,
both Durable Object classes always declared in one migration, since
Cloudflare's migrations only grow), and refuses `bun:*`, `Bun.*` and
`sqliteStore()` with the file. `test/platform.test.ts` keeps Bun's API out of
the rest of the runtime; `test/cloudflare.test.ts` runs the Worker in Bun
with the bindings faked, and in workerd (`FK_TEST_WRANGLER=1`, on Node).

**Hot components.** With the plugin's `hot` option, each module that defines
components ends with `$register(file, { Counter, … })` and, when every
export is a component, `import.meta.hot.accept()`. `$register` keeps the
latest code and a version signal per component; the renderer mounts a
registered component as a region that reads the version and calls the
latest code (`useHot`), so a new version renders every instance again in
place, and signals made outside it keep their values. A module that exports
anything else does not accept its update: Bun passes it to its importers, up
to a reload. The renderer's hook is behind `process.env.NODE_ENV !==
"production"`, removed from a production build.

## 8. Changing fk safely

- `bun run test` runs every test twice: compiled, and through the JSX runtime
  (`FK_COMPILE=0`, a switch for fk's own tests, not an app mode: apps are
  compiled). The runtime still shows what the compiler leaves as written
  (`<html>`, `<script>`, JSX in `node_modules`), so it must keep working.
  Tests of the live rule only run compiled (`test/live.test.tsx`).
- Compiler changes: `test/compiler.test.ts` checks generated code; for a pure
  refactor, compare the output of the old and the new compiler on every
  `.tsx` file of the repository: it must be identical.
- Performance: measure before keeping a change. `bench/browser/` has the table
  benchmark (`run.ts`), CPU profiles (`prof.ts`), memory (`memory.ts`),
  allocation and GC (`gc.ts`), a live dashboard (`dashboard.ts`), lists and
  startup; `bash bench/all.sh <name>` runs them all (and the meta-frameworks). Compare against the previous
  version in the same session (results between sessions vary), alternate
  which version runs first in each round (the second one tends to be slower,
  § 14.8), and record what was kept and what was dropped in `OPTIMIZATIONS.md`.
