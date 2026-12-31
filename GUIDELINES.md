# fk guidelines

fk's ideas come from many places: signals from Solid, `.value` from Vue and
Preact, `load` from SvelteKit and Remix, file routes from Next and Nuxt.
Taking a good idea is fine. Taking it along with the API it came in is how a
framework turns into a patchwork: two ways to do one thing, names in three
styles, and rules that hold in one corner and not in the next.

This file is how fk decides instead. Every API, new or existing, is judged
by these rules, not by what another framework does. If no framework does it
fk's way, that is not a reason to do it theirs.

## The three goals

1. **Good DX.** Code reads like the platform: JavaScript, HTML, HTTP. There
   is one way to do each thing, and mistakes are caught early, with messages
   that say how to fix them.
2. **Strong performance.** Faster than every other framework, measured on
   the same app, then faster than fk's previous version.
3. **Small bundles.** An app pays only for what it uses, and what it uses is
   the smallest design that was measured.

### When they conflict

1. **No surprises, ever.** Behavior that is wrong, hidden or different from
   what the code says is never the price of speed or bytes.
2. **Look for the design where the conflict goes away.** It almost always
   exists: the compiler does the work at build time (zero runtime cost), or
   the feature tree-shakes (zero bytes for apps without it). Examples: a
   ternary keeps its branch through `$if`, 0 B for apps without one; a
   `server()` function's body never reaches the browser.
3. **If a conflict remains, two limits are hard:** the common case must not
   get slower, and apps that do not use a feature must not get bigger
   (measured, about 0 B). Among the designs within those limits, the best DX
   wins. A cost that only the apps using a feature pay is acceptable when it
   is the smallest measured design (`For`'s keyed diff: 1.68 kB gzip, paid
   by apps with a changing list).

## The rules

### 1. One way to do each thing

Each task has exactly one way to write it. When two exist, either one goes,
or the compiler makes them the same code so that choosing does not matter.

*Test:* can a reader ask "which one should I use here"? If so, the rule is
broken.

*Not a duality:* two tools for two different jobs. Endpoints (an HTTP API
other clients call) and `server()` (your own UI calling the server) are both
kept, and the docs say which job each one does.

### 2. The platform first

When JavaScript, HTML, HTTP or a Web API already has a way, fk uses it,
with its name:

- control flow is JavaScript: `a ? <X /> : <Y />`, `a && <X />`,
  `list.map(…)`;
- attributes have HTML's names: `class`, `for`;
- data is `Request`, `Response`, `FormData`, `URL`, cookies;
- errors and redirects are `Response`s (`error()`, `redirect()`), not an fk
  format;
- forms are `<form method="post">` and work without JavaScript.

fk adds a component or an API only where the platform has nothing
(`Suspense`, `ErrorBoundary`, `Portal`), and it is designed so it could not be
mistaken for a platform feature.

### 3. The obvious code is the fast code

The way a newcomer writes something is the way that runs fastest. The
compiler carries the work. The docs never say "use X instead, it is
faster". If they would have to, that is a bug to fix in fk.

- A ternary in JSX keeps its branch like a `Show` would (done).
- `{todos.value.map((t) => <Todo todo={t} />)}` gets `For`'s keyed rows
  (done).

### 4. Pay for what you use

- Every feature tree-shakes. Its cost for apps that do not use it is
  measured and is about 0 B.
- Compile-time beats runtime: what the compiler can decide is not shipped.
- Code for development only (checks, hints, mismatch reports) is left out of
  production builds.
- Each feature's cost for the apps that use it is measured and written down
  (OPTIMIZATIONS.md, the CHANGELOG).

### 5. Explicit, never magic

What happens can be seen in the code: an import, a function call, a file in
`routes/`.

- No string directives (`"use client"`, `"use server"`, `"use cache"`) and
  no meaning hidden in names (`$` suffixes). A feature is a function you
  import.
- No implicit cache. Every page and endpoint runs on each request. Caching
  is a header the app sets, or an opt-in API.
- No auto-detection of other frameworks' layouts (`pages/`, …). The CLI
  says what it looked for and what it found.
- No hidden network: nothing is fetched unless the code asks for it, or a
  documented action does (a link's prefetch on hover).

### 6. One naming scheme

- **Components** are PascalCase: `For`, `Suspense`, `VirtualList`.
- **Everything else** is a plain camelCase noun or verb that says what it
  gives or does: `signal`, `memo`, `effect`, `render`, `navigate`.
- **No `create` or `use` prefixes.** They only say "this is a function",
  which every function is. React's `use` also means hook rules that fk does
  not have.
- **What comes from the current request, route or component** is a function
  named for what it returns: `cookies()`, `locals()`, so also `params()`,
  `url()`, `search()`. A name never hides a global the platform has
  (`location`).
- **No `$`** in public names. Compiler helpers (`$tpl`, `$if`, …) are
  internal and never documented as API.

### 7. Mistakes caught early, explained

- **Prefer types over runtime checks**, and build errors over runtime
  errors: typed routes, typed links, typed events, a `server()` the build
  cannot trim is a build error.
- **Every error says three things:** what fk expected, what it found, and
  how to fix it. A raw stack trace or "Cannot find module" from fk is a bug.
- **Development warnings name the code,** not fk's internals.

### 8. The same code everywhere

A component is written once and runs on the server, during hydration and in
the browser. It behaves differently only where the platform forces it (no
DOM on the server), and then the difference is documented next to the API.

*The one exception:* where rule 1 makes the load the one way on the server
(a status, a redirect), a component that does the same job in the browser
(`<Status>`, `<Navigate>`) is an error on the server of a `routes/` app,
whose message names the load's code to write. Rule 1 wins: two ways to
redirect a request would be worse than one component that cannot run in
one place, and the error says so before the app ships.

### 9. Measured against everyone

- No claim without a benchmark. Each feature is measured against every
  framework that has an equivalent (Solid, Svelte, Vue, React, Preact, Next,
  Nuxt, SvelteKit, SolidStart), on the same app, before it is compared with
  fk's previous version.
- A/B on the same machine and the same day: this machine's absolute numbers
  move between days.
- Results go to the benchmarks page and OPTIMIZATIONS.md.

### 10. No compatibility before launch

fk has no users yet. An API that breaks these rules is changed to the one
form, with no alias and no deprecation period. The CHANGELOG still records
every breaking change.

## Deciding an API

Any API, new or one being reviewed, goes through these steps:

1. **The job.** One sentence on what it lets the developer do. If it does
   the same job as an existing API, they are reviewed together (rule 1).
2. **The platform.** Does JavaScript, HTML, HTTP or a Web API already do
   it? If so, that is the API, and fk's work is making it fast and live
   (rules 2 and 3).
3. **The options.** At least two designs, each scored on DX, performance
   and size, with measurements, not guesses. What other frameworks do is
   input here, not the answer. A design no one has built is welcome.
4. **The cost.** Bytes for apps without it (about 0), bytes for apps with
   it, hot-path cost (allocations, work per read and update), and complexity
   in big-O terms.
5. **The decision.** Recorded as a Lab study (`docs/lab/`): the options,
   their numbers, the one chosen and why. Once built, the study leaves the
   Lab (git keeps it); what it decided lives here and in the code.
6. **Done means:** tests in both compiler modes, the docs, the CHANGELOG,
   and the benchmark updated.

## Components

fk's unstyled components (a dialog, tabs, a listbox: behavior and
accessibility, no look) follow one pattern, decided once. A component that
fits it needs no study of its own; one that does not is a study about why,
not a new pattern.

1. **The state is the app's signal.** Written on the element as an
   attribute: `modal={open}`, `tab={view}`. The app reads it and sets it as
   any signal; whatever changes it (a click, Esc, a click outside, the
   arrow keys) sets the same signal. No state hidden inside, no `onChange`.
2. **The platform's elements.** A `<dialog>`, a `popover`, a `<button>`, an
   `<input>`, written in the JSX as HTML. fk adds what HTML lacks and
   nothing it has: the top layer, focus and Esc stay the browser's.
3. **An attribute, not a component.** The compiler sees it, as `enter` and
   `leave`: nothing to import or wrap, and an app without it carries none of
   its code (each its own module in `src/components/`). Given to a
   component, the component's spread on its element ties it the same.
4. **`value` says what the element stands for.** Several elements of one
   signal each name their value: the tab and its panel, the dialogs that
   take turns, the options. Without one, the signal is a boolean (or any
   value: open while truthy). Off is `false` for a boolean, `null` for any
   other value. A signal holding a list: on while the list has the value
   (formats pressed together, toasts, sections open together), off out of
   it. The value is what the element stands for (the item, its id), never a
   position. It follows its component's props: an element given another item
   stands for that one from then on, and the signal stays as it was. One read
   from a signal in the element itself is a build error. An element has one,
   for all of its components. A field's own (an `<input>`'s, a
   `<button name>`'s) stays the field's with what only goes beside it,
   `shows` and `contextmenu`, as with a `combobox`.
5. **Styled by the state HTML and ARIA already have.** `[open]`,
   `:popover-open`, `[aria-selected="true"]`, `[aria-pressed="true"]`,
   `[aria-checked="true"]`, `[hidden]`; `data-closing` while an exit plays (its animations waited
   for). No class names of fk's, no look.
6. **The accessibility is fk's.** Roles, `aria-*`, the ids that tie a tab to
   its panel or an input to its active option, the keys (arrows, Home, End,
   Enter), one stop in the Tab order. The server writes the same state into
   the HTML, so a page is right before it hydrates (the other panels
   hidden, the selected tab marked).

| Attribute | On | The signal says | fk gives |
|---|---|---|---|
| `modal` | `<dialog>` | which dialog is open | `showModal()`, Esc and a click outside turning it off, the exit before `close()` (its CSS, or `leave`: any library's call, waited for; `enter` as it opens), its heading naming it |
| `popover` | any element | which popover is open | `showPopover()`, its opening button as the platform's invoker, the exit however it closes (its buttons, the app, Esc, a click outside: shown again before the page is drawn for its exit; its CSS, or `leave`; `enter` as it opens), at once only when another popover opening closes it |
| `opens`, `closes` | `<button>` | what it opens or closes | the click (after the button's `onClick`, which sees the signal as it was; `preventDefault()` keeps it), `aria-haspopup`, `type="button"` |
| `tab`, `tabpanel` | `<button>`, any element | which tab is selected | roles, `aria-selected`, `aria-controls`, the arrows, Home and End, the other panels `hidden` |
| `toggle` | `<button>` | which one is pressed (a boolean flipped, without `value`) | `aria-pressed`, the click |
| `combobox`, `option` | `<input>`, any element | which option is active | roles, `aria-selected`, `aria-activedescendant`, ↑ ↓ and Enter, the active one scrolled into view |
| `menu` | any element (`opens` on its button) | which menu is open | a popover with `role="menu"`, its items' roles (a `toggle` in it a checkbox), ↑ ↓ Home End and a letter, focus on its first item, closed once one is chosen or on Tab; written in a menu and opened by one of its items, a submenu (→ opens it, ← and Esc close it, the pointer resting on its item opens it, an item chosen in it closes every menu) |
| `contextmenu` | any element | the menu it opens | a right click, a long press, the ContextMenu key or Shift+F10 in it opening the `menu` of the same signal where the pointer is, kept on the screen (`position: fixed` and its `inset` while it is open) |
| `tooltip`, `shows` | any element | which tip is shown | a hint popover, `role="tooltip"`, `aria-describedby`, shown on hover after a wait (none from one tip to the next) and on keyboard focus, Esc, a tip the pointer can reach |
| `toast` | any element | which messages are shown (a list) | off after `data-duration` ms (5000; 0 stays), the time held while the pointer or the focus is on the stack and while the page is hidden, read out by a screen reader |
| `open` | `<details>` | which sections are open (one value: an accordion; a list: any) | the summary's click sets it; any other value is HTML's attribute |
| `listbox`, `option` | any element | which option is chosen | roles, one Tab stop, `aria-selected`, `aria-activedescendant`, ↑ ↓ Home End and letters typed, Enter, Space or a click choosing (the disabled skipped); in a popover (a select): the focus as it opens, closed once one is chosen, its button's `aria-haspopup` |
| `role="toolbar"` | any element (ARIA's attribute, written as is) | none: a toolbar has no state of its own | its controls one Tab stop (the last focused), ← → (↑ ↓ vertical) Home End between them; a text field or a select is a stop of its own, its arrows left to it |
| `role="menubar"` | any element (ARIA's attribute, written as is) | none: its menus have theirs | its buttons `menuitem`s and one Tab stop, ← → Home End between them, ↓ opening one's menu; with a menu open, ← → in it and the pointer going to the next one's |

What the platform has is no component of fk's: a checkbox, a switch
(`<input type="checkbox" role="switch">`), radios, a slider, a select (a
`listbox` in a popover is for one that looks the same in every browser),
`<progress>`, `<meter>`, a form's fields and its checks. An alert dialog is
`modal` with `role="alertdialog"`; a drawer is `modal` with its CSS.

## Where fk stands

Today's API judged by these rules. **Done**: already follows them.
**Proposed**: a change these rules call for, not built yet. **To decide**:
needs a decision before it can be built.

### Rendering

| Today | Rule | Verdict |
|---|---|---|
| `{x.value}`, `{x}` and `{() => x.value}` all show a live value | 1 | **Done:** `{x.value}` is the one way taught, the same read as everywhere else. `{x}` keeps working because a signal is a value. `{() => …}` remains only for the no-compiler mode (see below). |
| `class`, `className` and `classList`; `for` and `htmlFor` | 1, 2 | **Done:** `class` takes a string or an object written in place (`class={{ active: on.value }}`), and `for` only. `className`, `classList` and `htmlFor` on an element are build errors and type errors naming the HTML name. 0 B for apps without class objects. |
| `onClick` (delegated) and `on:click` (on the element) | 1, 3 | **Done:** DOM events are `onX` only; fk delegates the ones that bubble and attaches the others. `on:name` is for an app's own events, typed by `CustomEvents`; `on:click` is a build error naming `onClick`. A listener that must run before the document's goes through `ref` and `addEventListener`. |
| `Show` and a ternary or `&&` | 1, 2, 3 | **Done:** the ternary and `&&` keep their branch like `Show` (also inside arrow functions: `map`, `For` rows, fallbacks), 205 B smaller and 20–26% faster. `Show` is removed: apps are compiled, so the ternary is the one way. |
| `Switch` / `Match` | 2 | Keep: JSX has no plain JavaScript form for several cases. |
| `.map()` and `For` | 1, 3 | **Done:** the compiler turns a `.map` over something live (a `.value`, or props) into `For` (appending one row: 0.48 → 0.03 ms on 1,000 rows, rows keep their state). A `.map` over a fixed array stays as written and costs nothing. `For` stays for a fallback, `by`, or the row's index. |
| `For`, `For by`, `Index`, `VirtualList`: four ways to show a list | 1, 3 | **Done:** `.map()` for a list; `For` when it needs a fallback, the row's index as a signal, or `by`: how rows match items (a key function, or `"index"`: by position). `Index` left the public API: `<For by="index">` compiles to its code (same output, same bundle; in the browser at CPU 4×, 5 alternating rounds: load 7.9 → 7.7 ms, reversed refetch 8.5 → 9.5 within this machine's ±15%). `VirtualList` is a different job (rows that are not in the DOM). |
| `Dynamic`, `Portal`, `Suspense`, `ErrorBoundary`, `lazy` | 2 | Keep: the platform has nothing for these. |
| `<title>`, `<meta>`, `<link>` written anywhere go to the head | 2 | Done: plain tags, no `Head` component; `<html lang>` the same way, on the document's `<html>` (an app with one language had none). |
| Without the compiler (`FK_COMPILE=0`), the same JSX means something else (`{x.value}` is read once) | 1, 8 | **Done:** an fk app is compiled; the docs describe compiled JSX only. The JSX runtime stays as the fallback for what the compiler leaves as written (`<html>`, `<script>`, JSX in `node_modules`), and `FK_COMPILE=0` is a switch for fk's own tests, not an app mode. The compiler everywhere, outside Bun too, is "fk outside Bun". |

### Reactivity

| Today | Rule | Verdict |
|---|---|---|
| `signal`, `memo`, `effect`, `batch`, `untrack`, `selector`, `store` | 6 | Done: plain names. |
| `createRoot`, `createContext`, `useContext` | 6 | **Done:** `root()`, and a context is one object: `const Theme = context("light")`, `<Theme value="dark">`, `Theme.value`. |
| `getOwner`, `runWithOwner` | 6 | **Done:** `owner()`, `withOwner(owner, fn)`. Advanced API, documented apart. |
| `unwrap` | 1, 6 | **Done:** kept. It has a job no other API does: a store is a Proxy, which `structuredClone`, `postMessage` and IndexedDB cannot clone, and `unwrap(state)` gives the object inside. Its name says what it does (it takes the wrapper off). fk's internal function of the same name (reading through getters and signals) is now `readThrough`, so one name has one meaning. |
| `access`, `isSignal` | 1 | **Done:** internal. With the compiler every prop is live, so an app never has a "value, signal or getter" to read or tell apart. `Reactive<T>` stays exported, for fk's components' prop types. |

### Routes and data

| Today | Rule | Verdict |
|---|---|---|
| `useParams`, `useLocation`, `useSearch`, `useNavigating`, `useMatch`, `useLayoutData` (browser side) next to `cookies()`, `locals()` (server side) | 6 | **Done:** one scheme for both sides: `params()`, `url()` (not `location()`, which would shadow the browser's global), `search()`, `navigating()`, `match()`, `layoutData()`. |
| `<a href>` (intercepted by the router) and `<A href>` (typed, active class) | 1, 2 | **Done:** a link is an `<a href>`. A page's key goes through `href()` (typed against the routes, the base added once); `<a href>` offers the app's pages as completions and takes any URL. The router gives the link to the current page `aria-current="page"` (one pass per navigation; on the server, in the HTML); a section reads `match("/posts", false)`. `A` is removed: router apps 262 B smaller (with the MutationObserver that marks a link again when its `href` changes); an app without the router gets no link code at all (`fk build` sees it has none: 0 B). |
| A page redirecting on the server: `redirect()` in its load, or a `<Navigate>` rendered (a 302 too) | 1, 8 | **Done:** the load's `redirect()` is the one way, as a status is the load's `error()`. Both are Responses: returned in the load, a middleware, an endpoint or a server function, as any answer (typed); thrown only from a helper they call (`requireUser()`), where a return would go back to its caller: one rule, so "return or throw?" has an answer. A `<Navigate>` rendered on the server of a `routes/` app is a 500 naming the `return redirect(…)` to write; in the browser it stays, for a redirect after a change on the page. A server of one's own still gets it through `onRedirect`. Rule 8's one exception, written there. |
| `load` (page data), `server()` (calls from the UI), endpoints + `api()` (HTTP for any client), `resource()` (async data in a component) | 1 | Keep, one job each. The docs open the Data section with a table: which one, when. |
| `error()`, `redirect()` as `Response`s | 2 | Done. |
| Middleware per folder, `onResponse` | 5 | Done: a file and a function, nothing implicit. |
| `prerender()` with no time-based revalidation | 5 | Done: static only when asked for, no implicit cache. |
| `formResult()`, `pending()` | 2 | Done: on top of `<form method="post">`, which works without JavaScript. |
| `fk/router` (routes in code) and `fk/routes` (a `routes/` folder) | 1 | Keep: two jobs, an app with its own server and an app fk serves. The docs already split them. |
| Internationalization: none (`routes/[locale]/` by hand: every link with its locale, no detection, no hreflang, every message loaded) | 2, 4, 5, 7 | **Done:** `routes/i18n.ts`, the locale in the URL handled where the router is (links, `navigate()`, redirects, hreflang, `<html lang>`); messages as typed functions (no message format to parse; JSX in a sentence), the default's file typing all, the build naming a translation missing; the platform for the rest (`Intl`: plurals, numbers, dates, cached, in one time zone). The locales typed, a variant falling back to another, `dir="rtl"` for a right-to-left language, a translator's JSON exported and imported by `fk messages`. The same path in every locale, by choice. Only the messages the page reads, in its locale, reach the browser (466 B against Paraglide's 4,284 and next-intl's 15,432); +15 B for apps without. |
| Sessions: none (each app signed its own cookie, or did not: the docs' examples called a `session(request)` the app wrote) | 2, 5, 7 | **Done:** `session()` beside `cookies()`, read and written with the request, nothing to commit, `update()` for some fields. Opinionated where it protects (encrypted, HttpOnly, SameSite, a new seal at sign-in, an error naming `SESSION_SECRET` as the built server starts) and where users expect it (a session in use lasts: renewed past half its lifetime), not where apps differ: `routes/session.ts`, optional, sets the store (the cookie; an object: `sqliteStore(file)` on Bun, `objectStore()`, `d1Store()`, `kvStore()` on Workers, or the app's own), the lifetime (and `set`'s, \"remember me\"), the cookie, the secrets (rotation). Its type from that file, as `locals` from a middleware. Node's crypto in Bun (AES-GCM, ~1 µs; Web Crypto's ~80) and bun:sqlite: no dependency, 0 B in the browser. |
| Environment variables: `process.env` on the server; in the browser, nothing (a read threw: `process` is not defined) | 2, 5, 7 | **Done:** `process.env`, the platform's, on both sides; the name decides what reaches the browser: `PUBLIC_…`, written into the bundle at the build (Bun's `env: "PUBLIC_*"`; the built server the same value). Any other read in the browser's code is a build error with the file, the line and the fix; `process.env` read whole, `import.meta.env` and `Bun.env` too (one way). No `env` import to learn. 0 B. |
| WebSockets: none (an app of fk's had no way to take one; a router file's `fetch` got no server) | 2, 4, 5 | **Done:** a route file exports `socket` (fk's types, Bun's shape: `open`, `message`, `close`; `ws.send`, `subscribe`, `publish`), behind its folder's middleware like any request. The path is the room: topics are the room's, so on Cloudflare one Durable Object holds a room (`fk build --target cloudflare` writes it, hibernating); `publish(path, topic, message)` for code with no socket. `ws.data` plain data under 1.5 kB (checked in fk dev), messages `string \| ArrayBuffer`: the same file on every platform. A router's own WebSockets (Hono's `websocket`) are no longer taken: a socket file is the one way. 0 B in the browser; an echo as fast as `Bun.serve` alone. The typed topic (a signal in the browser) was left for later. |
| Deploy: a Bun server (`bun dist/server.js`, a container) or a static site; no platform that does not run Bun | 2, 5, 7 | **Done (Cloudflare; Vercel next):** `fk build --target cloudflare`, output only in dist/: nothing to write first (the Worker named after package.json), the app's wrangler.jsonc merged in, fk's keys refused there with the reason. fk/routes knows no platform (`src/platform/`: Bun's and Cloudflare's), so every feature works but Bun's own APIs, which the build refuses with the file. Cloudflare serves the files (its compression, hashed files immutable); a static page sent after its middleware; sockets and `objectStore()` sessions in Durable Objects fk declares. No package: wrangler is the platform's tool. The Bun server unchanged (93.37 kB). Bun's server also as one executable, `fk build --compile` (Bun 1.5 compiling ahead of time, the client's files in it): an image with no Bun, started in 11 ms instead of 30. |
| Element animations: none (an element removed was gone at once; an enter in JavaScript had no hook: `onMount` is per component) | 2, 3, 4 | **Done:** `enter` and `leave` on an element, one contract: a function that animates it (fk/animate's presets, any library's call), fk waiting for what `leave` returns and the element's animations. The CSS's way stays the platform's: `@starting-style` for the enter, `leave` alone for the exit (`[data-leaving]`). Where the animation is written decides the form: no "which one". The compiler sees them: `leave` ~250 B, `enter` ~40 B, each preset imported ~80 B; apps without +9 B, every removal through one function (`clearRange`), the lists' speed unchanged (A/B, table, CPU 4×). Against Svelte, Vue, Solid and React (`bench/browser/animate.ts`, 1,000 rows): the exit as fast as by hand, the fewest frames dropped and bytes; Vue's CSS classes start faster than Web Animations. |
| A UI's sounds: none (Web Audio by hand: these docs wrote 155 lines; Effect's site, Tone.js, 63.6 kB gzip) | 2, 3, 4 | **Done:** `fk/sound`, cues named once as data (`sounds({ … })`), a function each; notes of one scale, chords of cues within 100 ms, `file(url)`, a function of the Web Audio context for any other. `soundSetting` off as it starts, `"system"` following the reader's motion setting; nothing before their first click nor on the server, the audio suspended after 30 s of silence. timbres written as harmonics; 1.26 kB gzip, 0 B without it; as fast as Web Audio by hand, Tone.js 2.6× slower to its first sound (bench/sound). A player is the platform's `<audio>`, its `volume`, `playbackRate`, `currentTime` set as properties. |
| Page transitions | 2, 4 | **Done:** the platform's rule, `@view-transition { navigation: auto; }`, followed by the router's navigations too: the new page in `document.startViewTransition`, the rest CSS. No prop, no hook. Found in the app's CSS at the build: ~120 B gzip with it, +35 B for router apps without (the hand-off's call and the scroll's). A change of layout has the type `layout`, the platform's `:active-view-transition-type()`: its comparison (~65 B) only for an app whose CSS reads it. |
| Tailwind and Bun plugins: none (fk's plugin list fixed; Tailwind's import gave its base and none of the classes, the page unstyled, nothing said) | 2, 7 | **Done:** the plugins in the app's `bunfig.toml` (`[serve.static] plugins`, Bun's place, as Tailwind's docs show) run after fk's in `fk build` and `fk dev`; Tailwind imported with no plugin stops the build, naming what to add. Any Bun plugin, no case for Tailwind in fk. |
| A site with no server: none (`prerender()` wrote numbered files only fk's server read; a navigation's data asked for with a header a static host ignores; links blind to the path a project site is served under) | 2, 4, 7 | **Done:** `fk build --static` (every page and its data as files at their paths, 404.html; what needs a server a build error naming it) and `--base` (every absolute URL the app writes under it, at compile time or as set); a navigation's data asked for by path, the same with a server. 0 B without a base. |
| A sitemap: none (an endpoint listing the pages by hand, refused by `fk build --static`; a page's noindex and redirects known only to a static build, so the same file differed by where it ran) | 2, 5, 8 | **Done:** `sitemap(site)` from what fk knows, `pages()` to add the app's own; noindex and a redirecting load read from the page's own file, the same list everywhere, what the file does not say an error or a warning. An endpoint's GET a file with `--static`, or with a server when it exports `paths = prerender()` (0 B without). |
| A route's data in another form (`/posts/x.json`, `/docs/x.md`): none (`[slug].json.ts` read wrong, without a word: every path under its folder, its parameter undefined) | 2, 7 | **Done:** a parameter with an extension after it, `[slug].json`, `[...path].md`, its value without it, ranked before the same parameter without one; links, `ParamsOf` and `prerender()` take it. Any other name with a `[` is an error naming the ones fk reads. +0.1 kB gzip in an app with `routes/`. |
| `robots.txt`: no API (Next.js has `app/robots.ts`, an object fk would turn into the same text) | 2, 1 | **Done:** kept as the platform's file. A fixed one is `public/robots.txt`; one that depends on something (staging blocks all) is an endpoint, `routes/robots.txt.ts` answering text, written as a file by `fk build --static` as any endpoint's GET. No `robots()`: its format is a few lines of text, and fk knows nothing about it the app does not (unlike a sitemap: the pages, the base, the locales). |
| Fonts: `@font-face` only, the font base64 in every page's CSS, the text jumping when it arrived | 2, 3, 4 | **Done:** the platform's `@font-face` as written, nothing to import (no `font()`): `fk build` makes each font a file of its own, writes fallbacks fitted from the file's metrics (kerning included; a system font of its kind and its metric twins, Roboto for Android) after it in every stylesheet's font lists, and preloads its regular face. 0 B without fonts. |
| Server functions' input and errors: arguments unchecked (a public endpoint), an `error()` a rejection to catch (`unknown`, `await e.json()`), a File in an object lost, a form parsed whole in memory with no limit but the server's | 1, 5, 7 | **Done:** `server(schema, fn)` (any Standard Schema, no package), a call resolving `{ data }` or `{ error, status }` typed by the function, a form's fields made the schema's object by four rules, files anywhere in a call, the body read as it comes within the function's `maxSize`, `progress(fn)`. +146 B for a page that calls one. |

### Tooling

| Today | Rule | Verdict |
|---|---|---|
| CLI errors | 7 | Done for the routes layout. Every new failure gets the same "expected, found, fix" message. |
| A server error in fk dev: in the terminal only, the browser a bare "500 Internal Server Error" | 7 | **Done:** an overlay over the page with fk's message, the file and line, the code around it and the app's frames, for every server error (a page's, a navigation's data, a call, a fetch, a save that does not load). Bun's overlay keeps the browser's errors. 0 B in a build. |
| An AI assistant could read the code and the terminal, never what the running app showed (its route, its loads' data, its state) | 7, 9 | **Done:** `fk dev` answers four tools over MCP (`/__fk/mcp`) and as JSON (`GET /__fk/dev/<tool>`): `errors` (server's and browser's, at the app's file and line), `logs`, `routes` (files, exports, server functions) and `page` (the open tab's URL, routes with params and loads' data, signals by name, file and line, its text). Next.js's MCP has errors and logs, no page state; the compiler names the signals in fk dev only (56–120 ns a signal), 0 B in a build. Reading only. |
| Runtime errors: some named the problem without the fix (`a memo is read-only`), guessed at it (`invalid nesting?`) or pointed to an undocumented API (`h()`) | 7 | **Done:** each says what fk expected, what it found and the fix (a lazy module's missing default export, a template HTML restructures, a region hydration cannot close, a memo assigned, two copies of fk). The full message in development, a short one in production (the table app 6 B smaller). |
| Compiler helpers (`$tpl`, `$if`… 24 of them), `h`, `FkElement`; the server's own functions in `fk/routes` (`pageResponse`, `FileRouter`…), path parsing in `fk/router`, the CLI's `serverFiles` in `fk/plugin`; `fk/fn`, `fk/hot`, `fk/server-dom`: all importable as API, offered by the editor | 5, 6 | **Done:** `fk`, `fk/router` and `fk/routes` export their documented names only (`FkElement` and `FkTemplate` as types). What compiled code, fk's server and the code fk writes import is at `fk/internal` (the helpers), `fk/internal/routes`, `fk/internal/fn`, `fk/internal/hot` and `fk/internal/server-dom`, never documented as API. The same modules: 0 B (the table app byte-identical). |
| fk runs only on Bun | 8 | **Done:** kept. fk is a Bun framework, and the docs say so first: its dev server, builds and production server are Bun's, which is where its numbers come from. The choice was "Bun only, said plainly". |
| JSX types: attributes are `any`, `JSX.Element` is `any` | 7 | **Done:** attributes per tag from the DOM under HTML's names, `data-*`/`aria-*` everywhere, SVG and custom elements open; `JSX.Element` is `FkTemplate \| FkElement`; `Children` and `CustomEvents` exported. Types only, 0 B. |
| A file of many components (icons, a `ui.tsx`): a page loaded every one some page used (chunks by module, as every bundler makes them), and an `index.ts` re-exporting a folder pulled in all of it (Bun, esbuild) | 3, 4 | **Done:** `fk build` splits the app's modules by export: a page loads the exports it imports, an import through a barrel goes to the file that has it. What a module runs when imported runs once, as before, its state is one, its exports are the file's; a file fk cannot read for sure stays whole. Nothing to write or configure: the docs' guides with a diagram −3.6 to −6.0 kB gzip, the other pages 0 B. |

### Components

| Today | Rule | Verdict |
|---|---|---|
| A tab or an option gave its list role to the element right around it: a `<li>` around each became a list of one, and the arrow keys stopped | 2, 7 | **Done:** the list is the element the app wrote the role on, or the one that holds all of a signal's items; a `<li>`, `<ul>` or `<ol>` between gets `role="none"`. Found with the platform's `closest` and `contains`: tabs 1,244 B, listbox 949 B (`bench/meta/components.ts`, a component's `value` kept off the element). |
| Before it hydrated, a page's tabs had no list and named no panel | 8 | **Done:** the compiler writes the list's role where the items are in the same template, the server ties each tab to its panel with ids made from the signal and the value, and the browser keeps them. Items in a list's rows (`For`) get theirs as the page hydrates. |
| A toast's time read from its value (`value.duration`) | Components, 4 | **Done:** `data-duration` on the element; the value is what it stands for, of any type. One that is no number warns in development. |
| Settings with no place: tabs selected only as the arrows move (the APG's manual activation needs another), a tooltip's waits, a list's orientation, a popover that stays open on a click outside (`popover` given a signal cannot also be `"manual"`) | 1, 2 | **Done:** what HTML or ARIA has, where it has it (`aria-orientation` on the list: a listbox's `"horizontal"` takes ← →); else a `data-*` on the element, as a toast's `data-duration`: `data-activation="manual"` on a tablist, `data-delay` on a tooltip (its wait on hover; one that is no number warns in development), `data-popover="manual"` on a popover or a menu (`popover` holds the signal, so HTML's `"manual"` is written beside it, and the server writes `popover="manual"`). Their values are typed; one fk does not read, or a setting on an element where it does nothing (`data-delay` on the `shows` button, `data-activation` on a tab), is a build error naming where it goes; one above the list (a wrapper around it) warns in development (the types, the errors and the warnings: 0 B in production; reading the settings: tooltip +52 B, tabs +23, popover +16, menu +15, a select +51; `bench/meta/components.ts`). |
| `value` and its signal not tied in the types: `tab={view} value="cdoe"` type-checks | 7 | **Kept** (decided 2026-12-12): `value` stays its own attribute, written as HTML writes it. One attribute holding both (`tab={view.is("code")}`) would type it, but it changes rule 4 and adds a second way to read a signal. |
| A listbox needed an input (no select of its own); no toolbar | 1, 2 | **Done:** `listbox={choice}` on a list with `option`s (in a popover with its button, a select: 2,309 B with the popover); a toolbar is ARIA's `role="toolbar"` written as is, with no signal since it has no state (519 B). The browser's `<select>` stays the select for what it does; a listbox is for a list in the page or one that looks the same everywhere. |
| A menu has no submenu, menubar or context menu | 2 | **Done:** on the same pattern, no new way to write a menu: a `menu` written in a menu and opened by one of its items is a submenu; a menubar is ARIA's `role="menubar"` written as is, as a toolbar; a context menu is `contextmenu={signal}` on its area, HTML's old attribute. Menu 1,643 → 1,912 B (2,119 with the exit on Esc below): a submenu's keys, its pointer and its focus in every menu, since one from data (a `For` in a menu) or in a component of its own is out of the compiler's sight; a menubar +376 B, a context menu +391 B (opened once the pointer is released where `contextmenu` fires as it is pressed: Firefox, macOS, Linux, a long press, #129), only where written (`bench/meta/components.ts`). Checked in Edge: Esc in a submenu loses the focus there, so fk gives it back to its item (#124). |
| A popover's exit skipped on Esc and a click outside: the platform's light dismiss hides it at once, with no event that can wait | 3, 5 | **Done** (#98): hidden by the platform, it is shown again before the page is drawn (with `data-closing`, so it is not opened again), plays its exit (its CSS or `leave`), then is hidden, shown from where it was (its anchor, ToggleEvent's `source`) and the focus left where it went (an `autofocus` in it takes none); opened again meanwhile, `data-closing` goes at once, so Esc and a click outside close it again; once the browser has hidden it, since in a user's event it runs the microtasks before (then in the frame's callbacks). Not when another popover opening closed it, which showing it again would close. Popover 1,160 → 1,357 B, a menu and a select about the same, for every popover: the app's CSS, not known ahead, may have an exit. Checked in Edge: Esc and a click outside, its CSS and `leave`, a menu, a context menu placed where the pointer was. |
| Measured in Edge only | 9 | **Done (Chrome and Firefox):** `bun run test:browsers` drives the /components pages in both (`bench/browser/components.ts`: clicks, keys, the pointer resting; each demo's signal, the focus, where a popover is drawn, whether an exit played), Chrome through the DevTools Protocol, Firefox through WebDriver BiDi, no package. Both at the versions of `bench/browser/browsers.json`, downloaded once from their makers and checked by SHA-256 before anything is extracted: nothing to install, the same builds for everyone. 43 checks, every demo of every page and every exit (dialog, menu, popover, toast; a leave in JavaScript): all the same (the context menu closed at once in Firefox, #129, fixed), the keys and the focus too (Space in a menu and a select, a toast held by the focus, the focus ring on Tab): Firefox's window is focused from the browser's side, as a user's click would. With every page of the docs (`pages.ts`: each button, the router, the header; an error in a page a failure), in CI on each pull request and push to main, the deploy waiting for it. Safari: no machine to measure it on (2026-12-12); a macOS runner's `safaridriver` is the way; its gaps are handled where known (`closedby`, #94). |
