# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- `toast`: one that changes while it is shown ("Uploading…", then "Uploaded") is read out again,
  once its text stays, and a new `data-duration` starts its time. It stayed for good, and
  who listens to the page heard the first text only. (#793)
- `toast`: a title and the line under it are read as two ("Upload failed The file is over
  10 MB", not "failedThe"), an image is its `alt`, and what is hidden (`aria-hidden="true"`,
  `hidden`) is left out. Each toast is read alone, not with the one before. (#794)
- `toast`: "Saved" said again while a first one is shown starts its time again: in a list of
  strings, the second went with the first's time. The two go together, as they are one
  value; `fk dev` says so, and to give each an object. (#792)

## [0.58.0] - 2026-12-31

186 issues (#400–#803), most of them in three places. What is for the server stays
there: `fk build` leaves a connection, a key or a password that only a `load` or
a server function uses out of the browser's files in many ways of writing it
that it did not see, and warns of a text that looks like a secret. The
components keep the focus, the keys and what is open where the reader left them:
one in another, in a list's row, in a shadow root, or as they animate out. And a
page reached by a link has what the same page has when it is loaded, in Firefox
too: the values of its fields, its errors, its scroll. Two XSS are fixed (#617,
#632).

An A/B of the table against 0.57.4 (Chrome, CPU 4×, 6 rounds, then 40 samples
each of the three that seemed slower) has nothing slower past the noise. The
bundles grew: that of its app is 10,510 B gzip, from 9,394.

What an app may have to change:

- `publish()` takes a socket file's key and its parameters,
  `publish("/chat/[room]/socket", { params: { room } }, topic, message)`, not a path;
  the type `SocketPath` is `SocketKey`. (#520, #530)
- Sessions kept in a store by an earlier version end: their readers sign in
  again. (#479)
- A page that calls its own `load` or `paths` stops the build, and so does a
  statement at a module's top that mixes the server's code and the browser's.
  (#565, #571, #488)
- An image, a font, a sound or a video that the server's code reads from the
  disk is imported `with { type: "file" }`. (#456)
- A WebSocket message over 1 MB, or the file's `maxSize`, closes its connection. (#483)
- `href()` and the others throw for a `[param]` that is empty. (#415)

### Fixed

- Components: a `value` that reads a prop follows it (`<button opens={edit} value={p.user.id}>`), as the
  text beside it does: a tab, an option, a menu, a dialog given another item stands for that one from
  then on, and the signal stays as it was. It kept the first one with no word: in a `<VirtualList>`,
  "Edit 57" opened user 9. (#640)
- `shows`: a list's row that goes with the focus on its button, and its tip with it, turns the tip's
  signal off. It stayed on, and the tip opened by itself once the row was back. (#787)
- `enter` and `leave` given to a component that spreads its props
  (`<Card leave={fade}>`), or to `<Dynamic>`, animate its element. The page was a 500
  on the server, and in a built app the browser threw. In an object spread on an element
  they are left out, on the server and in the browser; they do not animate there, and
  `fk dev` says so. (#643)
- A `ref` that comes in a spread beside a component's attribute
  (`<Base {...p} opens={open} />`) is called; it was dropped. (#643)
- `toggle`, `opens`, `tab` and the others given to a component work when its element has a
  `ref` of its own (`<button {...p} ref={own}>`), and when it adds one itself (`shows`, for a
  tip): only the last of them was tied, and nothing said so. They are tied once the
  element has its other props, as an `id` written after the spread. (#698)
- `open={signal}` given to a component (`<Section open={faq} value="returns">`) works once it
  spreads its props on a `<details>`: every section was open, and the signal never
  followed. On `<Dynamic component="details">` too; with a tag that is not written there
  (`component={tag}`) it does not, and `fk dev` says so. (#699)
- Types: the attributes that name another element by its id (`<button form="profile">`,
  `<input list="cities">`, `popovertarget`, `commandfor`), microdata (`itemscope`, `itemprop`…),
  `blocking`, `is` and `<meta charset>` are typed: they were type errors, though the page was
  right. (#803)
- `href()`, `redirect()`, `navigate()`, `<Navigate>` and `api`: a `[...rest]` that
  starts with `/` no longer goes to another site (`//evil.com`, from a request's
  `/%2Fevil.com`): its leading slashes are dropped. An empty `[param]`, which made
  one too or another route's path, is an error. (#415)
- Server: a value in an object style (`style={{ color: user.color }}`) sets its own
  property or none, as in the browser: `red;position:fixed` set the others too, and
  a quote or a bracket not closed took the properties after it. Left out of the HTML,
  with a warning in development; `!important` too, which only the server applied. (#416)
- `menu`, `option`: an item or an option on a `<button>` does not send the form its list is in.
  Choosing one sent it, and Enter in a field chose the first one, with the menu or the list
  closed. One with a `type`, a `name`, a `form`, a `formaction`, or a form of its own in the
  list, stays as written. (#654, #695)
- Sessions: with two processes on one `sqliteStore()` file (two instances, a new
  version starting while the old one stops), each waits its turn, 5 s at most; a
  request that met the other's write was a 500, `database is locked`. (#417)
- `modal`: a dialog open inside another, or in a popover, closes with it. It stayed open
  unseen, its signal on: the page did not answer the next click, or any, with
  `closedby="none"`. (#703)
- `store()`: a setter runs on every write, as on a plain object; it did not when
  its getter already gave the value written. Such a write to a property with only
  a getter is now a TypeError, as any other. (#418)
- `popover`, `listbox`: one inside another (a select in a panel of filters), or one with
  `data-popover="manual"`, gives the focus back to its button as it closes; it was left on
  `<body>`. (#683)
- `menu`: Esc with a submenu that the pointer opened, or a tip on an item, closes that and
  leaves the focus in the menu; it went to the menu's button, and ↓ and ↑ did nothing. (#666)
- Components: in a right-to-left page ← and → follow the screen in a horizontal
  listbox too. (#419)
- `menu`: of several buttons for one menu, the focus goes back to the one that opened it,
  not to the last one written, with the page scrolled to it. Opened by a right click or by
  your code, to what had the focus. (#605)
- `menu`: a submenu that covers its item, as near the window's edge, stays closed after ←
  or Esc with the pointer there: it opened again 150 ms later. (#684)
- `menu`: a submenu stays open once the pointer is in it, whatever items it crossed on its
  way: it closed under the pointer. (#685)
- `modal`: a dialog opened from a submenu, a context menu, an item's `onClick` or a dialog
  that it takes the place of gives the focus back to what that was opened from; it was left
  on `<body>`. (#606)
- Lists: a row that moves keeps the dialog, the menu or the popover open in it, and the
  focus. The dialog stayed open but was not modal any more, a menu closed, and the focus was
  lost on `<body>`. In a browser with no `moveBefore()`, it is as it was. (#602)
- Components: a menu, a dialog, a popover, a context menu, a toast or a tab in a list's
  row goes with its row. Each was kept in memory, the menu's and the dialog's elements
  with it, for as long as the page was open: 5000 rows with a menu left 40,000 nodes. (#603)
- `role="toolbar"`: a text field or a select in it is a stop of its own in the Tab order, and
  the arrow keys go between the other controls; from the field, the keyboard could not get
  to them. (#716)
- `role="toolbar"`, `role="menubar"`: the controls of a dialog written in one (and of a popover,
  in a menubar) are the dialog's: Tab goes through them. (#717)
- Server: a carriage return in a text or an attribute (a `<textarea>`'s line
  breaks, sent as CRLF) is in the page as `&#13;`: the HTML parser dropped it,
  and hydration warned of a mismatch in `fk dev`. (#420)
- Compiler: a spread of an expression (`{...(on.value ? { title } : {})}`,
  `{...{ title: p.label }}`, `{...p.attrs}`) is live, on an element, a component
  and `<Dynamic>`; it was read once, and nothing said so. A key that goes is
  removed, or is again what was written before the spread; a handler is the one
  the spread has as the event comes; a `ref` is called once. A spread that reads
  no signal is set as before. ~850 B gzip for an app with a live one, 15 B at most
  with plain ones only, 0 B with none. (#422)
- `fk/virtual`: the focus stays on its item as the list scrolls. It went to the item that
  took its place: on "Delete 3", a few Page Down and Enter deleted 27. The row with the
  focus keeps its item, and what is typed in it, until the focus leaves it. (#639)
- `fk/virtual`: the rows are in the document in the list's order. Tab left the list after
  the first 12 rows of 200, and a screen reader read them mixed. (#638)
- `fk/virtual`: a handler given to `VirtualList` as a live prop
  (`onClick={p.onClick}`) is attached; it was left out. (#422)
- `fk build`: an app that imports CSS, or an image, builds again over its own
  `dist/`; the second build refused it for files the first one wrote
  (`server.css.map`, the server's copy of the image), no longer written. A
  `dist/` that has them from an earlier version is accepted. (#430)
- `menu`: an item disabled while it has the focus (a toggle being saved) leaves it in the
  menu, where the keys go on from that item. It went to `<body>`: no key did anything, and
  Esc did not give it back to the menu's button. (#706)
- An item that is not on the screen is no item for the keys: one with `hidden`, or left out by
  the CSS. A menu whose first item was hidden opened with no focus in it, Tab
  skipped such a toolbar, and the arrows chose a hidden tab or option. (#609)
- Nor is one on its way out (`leave`): in a combobox whose options fade as they are filtered,
  ↓ then Enter sent the form, and in tabs the arrows selected the one
  just closed. (#736)
- `fk/i18n`: from `/pt`, a link to `alternate("en")` shows the home page in the
  default language, and it is remembered; the reader was sent back to `/pt`. The
  link is now `/en/`, which sets the `locale` cookie and redirects to `/`. (#435)
- Router: a link clicked as soon as the mouse is over it asks for its data once; a
  load that redirected or failed was asked again after the click, and that answer,
  kept 3 s, sent a reader who had just signed in back to the sign-in page. (#457)
- `listbox`: a select in a `<label>` with its button closes once an option is clicked; the
  browser clicked the button too, and it opened again. (#694)
- `listbox`, `combobox`: a `disabled` option (a `<button>`) is passed over by the keys; it was
  chosen. (#705)
- `listbox`: the ContextMenu key and Shift+F10 open the menu of the chosen option's
  `contextmenu`, under it; the browser's own showed. (#708)
- An image, a font, a sound or a video only a `load` imports (or any code of the
  server's) is sent to the browser: with `fk build` its URL was a 404 (`--static`,
  `--compile` and `--target cloudflare` too), and in `fk dev` the file's path on
  the disk. One imported `with { type: "file" }` stays on the server, and so does
  any other type of file, with a warning in the build. The next `fk build` accepts
  the `dist/` that has them. In `fk dev`, code that reads such an image from the
  disk now needs `with { type: "file" }`. (#456)
- `--target cloudflare`: an image a component imports has its URL on a prerendered
  page, and on every page with `--base`. (#460)
- `leave`: an exit plays when a text takes the element's place and the branch is all its
  parent holds (`{saved.value ? <b leave={out}>Saved</b> : "Save"}`); it was skipped. (#644)
- `leave`: an element that is leaving is left to its exit when its branch changes again; the
  exit started over, and `leave` ran once more. (#636)
- Compiler: a returned ternary or `&&` with a `//` comment in it, a comment
  before its parentheses, or two pairs of them (`return ((…) as any)`), is live;
  it was read once. The same in a concise arrow component and a `<For>`'s row,
  and a `.map()` with a `//` comment in it keeps its rows. (#421)
- `combobox`: a press on its list leaves the focus in the input; it went to `<body>`, and a list
  shown while the input has the focus was gone before the click chose anything. (#667)
- `combobox`: with its list in a popover that is closed, Enter sends the form and ↓ opens the
  list; Enter chose an option that was not on the screen. (#649)
- `combobox`: an input made after its options, or made again, has its `aria-activedescendant` at
  once. (#724)
- Compiler: `(cond && <A />) || <B />` shows `B` when `cond` is falsy; a branch in
  parentheses was always true to the `||`, `??`, `===` or `?` after it. (#424)
- Server: content that fails in an `<ErrorBoundary>` leaves none of its head tags,
  `<html>` attributes or `<Status>` on the page its fallback is shown in: those from
  before it are back. (#423)
- Server: a head tag without a key (`<meta itemprop>`) in a `<Suspense>` no
  longer replaces another of the page's. (#428)
- Streaming: what fails under a `<Suspense>` once the page's start is sent, with no
  `ErrorBoundary` to show it (a route's load, a resource, an `error()`), no longer
  resets the connection. The error page takes the place of the page sent, in the
  same response (a 200 by then), and hydrates; with no error page, a plain page with
  the status. On a server of one's own, the boundary says the status, the rest of
  the page goes on, and the browser renders that boundary again. An `async` load
  that fails with nothing to wait for gives the page its status. A fallback that
  fails shows the `ErrorBoundary` around it. +92 B gzip in an app with a
  `<Suspense>` that hydrates. (#437)
- `menu`: items that come after it opens, or are made again while it is open, take the focus: the
  first, or the one in the place of the item that had it. It was lost, and no key worked. (#648)
- Hydration: an `ErrorBoundary` whose content fails (on the server too, or in the
  browser only) shows its fallback alone; what the content had taken over stayed
  beside it, and in production the content's click could run from the fallback's
  button. A page that throws in the browser shows its `error.tsx` in its place, not
  below it. (#427)
- Hydration: a component that writes a signal already shown (`effect(() => {
  saved.value = localStorage.getItem("saved") === "1"; })`) updates it as `render()`
  does: the branch, the list or the text took the next component's nodes, so it
  showed twice or the page stopped. The update comes at the end of the hydration,
  before `hydrate()` returns. (#455)
- Head: hydrating takes over the server's tags without a key (`<meta
  itemprop>`): each was added a second time, and the server's stayed after a
  navigation. (#431)
- Head: the title and the tags of a `lazy()` component the server rendered go
  with it: they stayed on the pages after, also when it was left before its
  code arrived, or its load failed. The server's `<title>` has `data-fk`, as
  its other tags. (#433)
- Routes: in a navigation, a page or a layout whose load failed (a guard's 403)
  shows the error page when it does not read its `data` too, as when it is
  opened; it showed as if the load had passed. (#425)
- Router: a navigation to a page that fails (a 404) while a layout above it still
  loads shows its error page, once the layout is there; it showed a 500. (#426)
- `leave`: a page change waits for no exit, also not for that of an element at the page's root: the
  two pages showed one above the other until it ended. (#637)
- Routes: a page left before it showed (its data still on its way, its layout
  slow, its layout failed) no longer shows that visit's data, or its failure, on
  a later one: each visit asks the server. (#429)
- Routes: a layout that hides its `children` and shows them again, changes what
  wraps them, or starts with them hidden shows the page with its data (kept, or
  loaded before it shows); it rendered with `data` undefined. The same for an
  `<ErrorBoundary>`'s `reset` around them, and a layout saved in `fk dev`. (#432)
- Middleware: a navigation to a page without a load runs its folder's
  middleware: a guard's redirect is followed, its `error()` shows, as when the
  page is opened. The page showed as if it had been let through. Such a page now
  makes one request per navigation, and an app without middleware none. (#436)
- `fk dev`: a page that failed (its load, a layout's, a middleware, a module they
  import, its render) shows again at the save that fixes it, without a reload by
  hand: in place of its error page, the layouts around it keeping their state;
  with no error page, the page is loaded again. 0 B in a build. (#434)
- Routes: a load that throws under a layout's `ErrorBoundary` no longer reloads the
  page in a loop in an app with no `error.tsx`, nor changes the fallback's message in
  one that has it. The fallback the server sent stays, and nothing is loaded until a
  `reset` or a later visit; the error the browser gives it is a generic one, the
  server's is in the server's log. What the page loaded before it failed is not taken
  for the data of what follows, and a streamed fallback waits for what it loads. A
  fallback that needs what only the server's error has stays as sent, and the rest of
  the page works. +0.24 kB gzip in a `routes/` app, +0.46 kB in one with an
  `ErrorBoundary`, +0.18 kB in any that hydrates. (#458)
- Router: a page that failed under a layout's `<ErrorBoundary>` no longer leaves its
  fallback on the layout's other pages. Another page there, another parameter or
  another query takes it away once its code and data are in, with no `reset` to
  call; a boundary around anything else in the layout stays as it is. `navigating()`
  is true meanwhile, for another query too. (#471)
- Reactivity: the text of a getter that reads a store's property (`{view.percent}`,
  with `get percent() { return Math.min(state.n, 100); }`) shows the getter's value;
  after a write it showed the property's own when both were the same at first. (#400)
- `fk check`: an import `fk/router` or `fk/routes` does not have is said with that
  name, not with a path in fk's source (`src/public/router.ts`).
- `contextmenu`: of areas one in another, the innermost one's menu opens, not the outer
  one's; an `onContextMenu` that calls `preventDefault()` keeps the menu closed. (#608)
- `contextmenu`: a menu taller than the window scrolls, one open as the window changes size
  stays in it, and under a CSS `zoom` it opens where the pointer is. (#652)
- Sessions: with a store, a server function that returns right after
  `session().set()` or `update()` sends its cookie; it answered 500, and no one
  could sign in. (#481)
- `listbox`: Tab closes a select, its list in a popover, and goes on to the next field; the list
  stayed open over it. (#668)
- `listbox`: a select whose options come after it opens shows the chosen one, not the top of its
  list. (#655)
- Uploads: a file's name never has a path: `../dist/server.js`, sent by a client
  that is no browser, is `server.js`. The docs' example wrote with the name as
  sent. (#474)
- Server functions: a call with many files no longer holds the server: each file
  was looked for from the start of the form (40,000 empty files, 3.5 MB: 1.4 s).
  (#475)
- Server functions: `maxFields` (1000) is checked before the form is made, and for
  a `server(fn)` without a schema and a call's files too: 10 MB of `a&a&…` took 410
  MB of memory, refused or not. (#485)
- Server functions: the folder's middleware runs before the call's body is read.
  What it refused was read whole first, up to `maxSize` (3 calls of 95 MB answered
  401: 494 MB of memory). (#477)
- Sessions: with a store, a request that calls `update()` (or renews the session)
  while another signs out no longer brings the session back, nor signs the browser
  in again; what another request changed meanwhile is kept. A store of the app's
  own may have a `replace()`. (#476)
- Sessions: one past half its lifetime is renewed by a request that reads it, as
  documented. Any request did, a page marked `public` for a CDN too, whose answer
  then had the reader's `Set-Cookie`; `fk dev` now says when an answer has both.
  (#484)
- `tabpanel`: a link to what is in a panel not shown (`#api-keys`), or the page opened at that
  address, selects its tab, as the browser opens a `<details>`; nothing happened. (#707)
- Forms: the cookie that brings a form's result back is `__Host-fk-form`, which a
  browser refuses from a sibling subdomain, and the minute it lasts is signed with
  it. One the server had signed for someone else was taken from anyone, for ever.
  (#480)
- i18n: the root reads an `Accept-Language`'s first 20 tags, and works each
  locale's script out once: a header of 15 kB cost up to 35 ms of CPU for each `GET
  /`. (#478)
- `modal`: a dialog whose heading is behind a condition (`{person.value && <h2>…</h2>}`) has
  its name each time it opens, not only the first. (#612)
- WebSockets: a message has a limit, 1 MB or the file's `maxSize`, and a browser
  that stops reading is closed once more than 1 MB waits for it, or the file's
  `maxQueue`. Both were Bun's 16 MB: one message to 80 such connections took 1.3
  GB. (#483)
- `<form action={fn}>`, a server function where a value goes: its URL is written,
  as with `fn.url` (a button's `formaction` too). It was called each time the page
  was shown, by the server and by the browser. In any other attribute, or as text,
  the server's render is an error that names it. (#490)
- A promise the app does not wait for (a mail sent without `await`) that fails is
  logged, and the server goes on, in `fk build`'s server and in `fk dev`. It ended
  the process, for every reader. (#489)
- `fk dev`: an error saved twice and then corrected, while the error was tried in a
  new process, no longer starts the server again, its connections refused.
- `fk build` that fails with no build there before removes what it wrote: the
  `dist` left half done stopped the next build (#519)
- `prerender()` and `fk build --static`: a page with a `Suspense` is written whole,
  its content in place. It was written as it streams: the fallback, then inline
  scripts with the build's nonce, which the Security page's policy refuses, and a
  crawler got the fallback (#523)
- `fk build`: a function called at a module's top that uses an import (`function
  boot() { start() }`, `boot()`) no longer stops the build with `No matching
  export` (since #519), and a constant of a call on what only the server uses
  (`const off = db.on(…)`) goes with it: it stayed, and threw in the browser (#531)
- `fk build` stopped with "No matching export" where the test for the server is
  written `typeof(window)`, or with a comment or a line break after `typeof` (#544)
- `fk build`: `if (typeof window === "undefined") a(); else b();` at a module's
  top, without braces, stopped the build, and inside another `if` ran `b()` when
  that one was false (#547)
- Docs: what the components compare a `value` by: the item itself will do while it is the same
  object, and its id where a load makes new ones. (#712)
- A name with a letter outside ASCII (`ação`, `Título`) is read as any other. `fk
  build` stopped with "No matching export", or left out what `import configuração
  from` names; a component given `({ ação })`, or called `Índice`, read its props
  once and did not update; and what only the server uses was sent where such a name
  was beside it (#551)
- A page that reads a data file by name (`config.title`, #548) has the right value
  where two files' names join the same way (`menu.en_title`, `menu_en.title`: it
  showed the other file's), where a key has an accent (`config.título`: a
  ReferenceError), and where another module writes to it (`config.theme = "dark"`:
  it had the file's) (#551)
- `fk build`: a type with a comma in it no longer hides a declaration's names. With
  `export const a = 1, b: Map<string, number> = new Map()` and only `b` imported, it
  stopped with "No matching export"; with a type in the value
  (`new Foo<string, number, boolean>()`) or a pattern (`a = 1, { b } = c`) too. And
  `const title = "Shop", re = /x/`, with `re` for `load` only, builds: the regex was
  left in the page's code without its name (#558)
- `fk build`: in code with no semicolons, a line that ends in a regex (`re = /x/`), a
  type's `>` (`let seen: Map<string, number>`), `a!` or `a++` no longer hides the
  declaration on the next one: an import of it stopped with "No matching export".
  And a line that starts with a name such as `importância` or `import$` is not read
  as an `import` (#561)
- `export const { load } = blog(url), size = 10`, with `size` on the page: the page
  has it. It was taken out with `load`, and the page's script failed with "size is
  not defined" (#560)
- A page's lines are the file's in the browser's code (DevTools, a stack) when its
  `load` is in a list (`load = () => 1, size = 10`) too, or it imports a default and
  a namespace together (`import d, * as ns`). And a page with
  `export const { load } = blog(url)` that reads a member by the name of an import
  only the server uses (`site.db`), or whose `blog` is of a module that reads
  `process.env`, builds: it stopped with "No matching export", or with the
  variable's name (#560)
- A statement on an export only the server uses (`export const db = connect(url)`,
  then `db.on("error", …)`), or on a route's `load`, goes with it. It stayed, and the
  page's script stopped in the browser with "db is not defined". One that names what
  the page uses too stops the build, as it does for a name that is not exported; but
  not for a text's or a number's (`db.on(String(pageSize), …)`), which is no side's (#566)
- `if (isServer) db.on(…); else start()` keeps its `else` in the browser when only the
  server uses `db`, in a ternary too, and however it asks which side it is on:
  `typeof window`, a constant, a function, an import of the app's. The statement was
  taken out, or stopped the build. With another question (`if (config.verbose)`) it
  goes whole. And a statement after a block (`if (dev) { … }`, then `start()`) is no
  longer taken out with it (#566)
- A page's own function called `load` or `paths`, not exported by that name, is the
  page's: what it uses of a module the page has too stopped the build ("No matching
  export"), and one exported by another name (`export { load as again }`) was not there
  in the browser (#564)
- `menu`: a dialog written in it, beside the item that opens it, is shown, behind a condition too
  (`{about.value && <dialog modal={about}>}`): the menu stays open under it and closes with
  it; it closed at once, with the dialog in it. The dialog's buttons
  are no items of the menu's, and its keys are its own. (#718)
- A comment between the names of an `import { … }` or an `export { … }`
  (`posts, // for load`): the name after it was not known, so the page's script stopped
  in the browser (`site is not defined`), or the build did (#572)
- In code with no semicolons, the statement on the line after `load`, or after a constant
  only `load` uses (`start()`), is no longer taken out of the page with it (#568)
- In code with no semicolons, a line that starts with a bracket (`;["scroll"].forEach(on)`,
  `(() => start())()`) below something only `load` uses, or below `load`: the line above
  took it as its own once that was out (`"Posts"["scroll"]`), so the page's script stopped
  in the browser. After a `load` that ends with `}`, the line itself was taken out (#576)
- A statement at the top of a page or a module is no longer taken out of the browser's
  code for a text, a number or a function that `load` uses too: `if (typeof window !==
  "undefined") setInterval(refresh, EVERY)` was, with nothing said (#569)
- What is made from something only `load` uses is no longer sent to the browser when a
  statement at the top of the file uses it: `const posts = db.table("posts")`, then
  `posts.on("change", report)`, sent the connection, with what it is given. The same for
  a function called there that uses the connection and the page's own: the build stops,
  and says which. One with a part for each side (`if (isServer) db.on("error", report);
  else start()`) keeps the page's: it was taken out whole, or left whole (#582)
- What is inside `if (isServer)` is no longer sent to the browser with the module it
  imports: with `import { db } from "./db"`, `if (isServer) db.on("error", report)` sent
  the connection, unless `typeof window === "undefined"` was written in its place. The
  same for a function, an object's key or an import that says it, in an `if`, a ternary,
  a function, a class or a component (#585)
- A function that nothing calls yet no longer stops the build with "No matching export"
  for what it imports, when the page uses another export of that module (#584)
- An export that nothing imports yet no longer takes the page's own code with it: with
  `export const pause = () => keys.pause()`, `keys.on("k", open)` was not in the
  browser's code, with nothing said, or stopped the build. A connection that only such
  an export and a statement name is sent then, as it is without the export (#587)
- In a `.js` or `.jsx` module with an export only `load` uses, an import that nothing
  names loads its module in the browser again, for what it does then
  (`customElements.define(…)`), as it does in one with nothing of the server's (#590)
- Docs: the example of a dialog open on an item keeps its text while its exit plays, with a
  `memo` of the last item. (#719)
- What is for the server is no longer sent when the side is asked inside a function by a
  constant of its own (`const isServer = typeof window === "undefined"`), by
  `!globalThis.window` or `"window" in globalThis`, by a `let` that nothing writes to, or
  by a name taken from an object (`const { isServer } = env`) (#589)
- A module's `if (env.server) start(); else track()` no longer loses the arm that runs when
  the app's code changes that key: in a function given the object (`setup(env)`), by
  `Object.assign(env, { server: true })`, `env.set("server", true)` or a pattern (#591)
- `globalThis.window || db.a || db.b`, or `start(globalThis.window || db.a)`, no longer sends
  `db`'s connection: a page has a window, and never reads it. The same in a call, an object, a
  template, a function and an assignment, with `??`, and with a constant that says the side
  (`NAME || db.a`) (#626)
- `if (track("open")) { if (isServer) log.info("up") }` calls `track` in the page again: with
  nothing but the server's in its arms, the test went with them, and nothing said so (#596)
- `import { close } from "./db.js"` left in a `.js` or `.jsx` module that nothing there
  names no longer sends the connection `close` uses to the browser: `db.js` loads, and
  what is forgotten of it is not there (#590)
- A block with a `for`, a `try` or a line with no `;`, then `typeof window === "undefined"
  && log.info("up")` as its last statement, no longer stops the build ("a statement of it
  is not whole as fk reads it") (#585)
- In code with no semicolons, a comment that starts on a statement's line and ends on
  another (`const db = connect(url) /* the pool:`, `one for all */`) no longer stops the
  build, below an `import` too (#580)
- In code with no semicolons, a line that starts with a regex (`;/beta/.test(version) && on()`)
  in a module that is split by export keeps its regex: the page's script stopped in the
  browser without it (#578)
- A page with elements in a `<noscript>`, an `<iframe>` or a `<template>`, and a `void
  track;` or a `namespace` beside its `load`, no longer stops in the browser with
  `jsx_w77yafs4 is not defined` (#645)
- A page that calls its own `load` or `paths` (`onClick={() => load()}`), or uses a name
  declared with it (`export const { load, title } = blog("news")`), stops the build, with
  the line and the way out: the page's script failed in the browser, `load is not defined`,
  with nothing said (#565, #571)
- `toast`: once a toast with `leave` was dismissed and the pointer moved off it while its
  exit played, the pointer held no toast of that signal any more; one that the pointer
  came onto as it left kept the next ones for good. A toast that leaves counts no more. (#622)
- `modal`: a file picker cancelled in a dialog (`<input type="file">`) no longer closes the
  dialog. (#604)
- `listbox`: a select closed by a click in a field no longer takes the focus back while its
  exit plays: what was typed then changed the choice, and was not in the field. Opened again
  while its exit plays, it has the focus. (#611)
- `<input type="range" value={150} max={200}>` made in the browser shows 150, as when the page
  is loaded; it showed 100. So does one whose `max`, `min` or `step` changes after its value,
  unless the reader has moved it (#623)
- A form's reset goes back to the values its fields came with when the page was reached by a
  link too; it emptied them. A field made in the browser has its first `value`, `checked` or
  `selected` as its default (the attribute), as the server's HTML does (#624)
- `<select value={city}>{() => options.value.map(…)}</select>` shows the option of its value
  when the options change; it showed the first one (#624)
- What the reader does before the page's script runs stays: a text typed, a box checked, an
  option chosen, a `<details>` opened or closed. Hydration put back what the server wrote.
  Once the page is hydrated the app's handlers get the `input` and the `change` they missed
  (a `<details>`'s, `toggle`), so the signals follow (#625)
- Components: a dialog, a popover, a menu or an element with `leave` that has a spinner in
  it (or a paused animation, or one that follows the scroll) closes: it waited for an end
  that never comes, a dialog's page out of reach meanwhile. One with a bar that counts 5 s
  down waited 5 s. An exit now waits for the animations that start with it, and plays once
  when the signal goes on to another dialog's value meanwhile. (#600)
- `tabpanel`: a form stopped by a field in a panel not shown shows that panel, with the focus on
  the field and the browser's message; the button seemed to do nothing. (#650)
- Tabs in two pages of `renderToString` put in one: each panel has the name of its own tab, not of
  the first page's (they had the same ids). (#662)
- `tab`, `tabpanel`: a `value` with half an emoji (a text cut with `slice`) no longer answers the
  page with a 500. (#618)
- Two copies of fk on a page (two apps built apart, a widget in a page made with fk): each
  delegated handler runs once (it ran once per copy: a message sent twice, a toggle that did
  nothing), and their components' ids are not the same. (#659)
- `<Portal mount={popup.document.body}>`, `render()` in an iframe's document: `onClick`,
  `onInput`, `onSubmit` and the others run there, and so do the components' clicks. They
  did nothing. The components act too in a Portal whose `mount` goes to a closed shadow root
  after it is made. (#657)
- What is in the `<slot>` of a shadow root fk renders in: its handlers run once (they ran once for
  each shadow root on the way), then those around the slot, which did not run. (#677)
- A dialog, a popover or a menu whose `leave` holds its end (a preset of `fk/animate`, `el.animate()` with
  `fill: "forwards"`, a tween of anime.js or GSAP) is seen each time it opens. It was at `opacity: 0`
  from the second time on, with the page behind a dialog out of reach. (#682)
- `renderToString()` or `renderToStream()` in a route's `load`, before its first `await`: the
  page answers when it is loaded, as by a link. It was a 500, `null is not an object
  (evaluating 'data[k] = v')`. (#663)
- Two pages streamed at the same time: one with a `<Suspense>` in an `<ErrorBoundary>` could
  be left with the comments that mark it, which the end of its stream takes out. (#663)
- `fk dev`: a page with a component that only its `load` renders hydrates again. It stopped
  at `ReferenceError: Card is not defined`, and no button of it worked. (#663)
- `shows`: a tap or a click on a text field, on its label, or on a button that gives it the focus no
  longer shows its tip. The tip showed at once, and stayed while one typed. (#651)
- `shows`: an `aria-describedby` that the app writes (a field's error) stays, with the tip's id
  after it. The first hover or focus put the tip in its place. (#607)
- `toast`: with a modal dialog open, a toast is read out by a screen reader (the page around the
  dialog is inert, and the live region was in it). One made as the dialog closes is read out once
  it is closed. (#615)
- `fk build`: a side asked through an object of names, `env.isServer` with `env = { isServer }`, is
  read as `{ isServer: isServer }` is: what only the server uses of it is not sent. So are a key
  written as a text, and an object in `Object.freeze()`, `as Env` or `satisfies Env`. (#675)
- A `tooltip` of several buttons goes to the one the pointer or the focus is on now. It stayed at
  the first while it was shown. One that your code opens as a button is tapped ("Copied!") is at that
  button too, and not in the window's corner. (#693)
- A `tooltip` shown by the keyboard's focus stays as the pointer passes over the button and leaves.
  (#702)
- In Firefox, Back and Forward go to the page of the address at an entry the browser has lost
  (`navigation.currentEntry` is `null`), scrolled as it was left. The address changed and the page
  did not, and no link worked after it. (#709)
- A field with a tip (`shows`) or a `contextmenu` keeps its `value`: an `<input>`, a `<select>`, a
  `<textarea>`, a `<progress>`, a `<meter>` or a `<button name>`, also one a component spreads its
  props on. It was empty, saving the form erased it, and its tip never showed. A `value` read from
  a signal builds there too. (#692)
- `value={c.value}`, of an item `{ value, label }` of a `.map()` or a `<For>`, or of a prop named
  `value`, is no build error on an `option`, a `tab` or a `<details>`. (#697)
- `fk dev` warns of a button with a tip and a `toggle`, `opens` or `closes` that share one `value`,
  where the signal of one holds a boolean: it is never that value. (#691)
- The same of an object in another (`config.side.isServer`), of a key asked as a text
  (`env["isServer"]`), of one that is a function or a getter (`env.onServer()`), and of an object with
  any type after it, or with a `...` before the key. A key given again by a name that is worked out
  (`[name]: true`) no longer leaves out what the page asks for. (#678)
- And of one with a type, a `!` or parentheses on it: `(env as any).isServer`, `env!.side!.isServer`.
  `fk build` stopped at them with `No matching export in "lib/env.ts" for import "env"`. (#690)
- A name right after `...` is seen. `{ ...plans.pro }`, of an `import * as plans`, was `undefined` in
  a built page; a `.map()` whose rows read `[...props.names]` or `{ ...item }` before their JSX did not
  update as those changed; and `[...process.env.SECRET]` in the page's code was no build error. (#720)
- And of one with another name: `const config = { side, api }`, `const config = env`, `const { side } = config`,
  `const side = config.side`, in a function too. What is done by one name counts for all. (#687)
- `Suspense`: what is scrolled in it (a list, a `VirtualList`, a `<textarea>`, a drawer in a `Portal`)
  is where it was once it has waited again. It was at its top, and a `VirtualList` empty. (#752)
- `listbox`: in a dialog written in a popover, choosing an option leaves both open. It closed the
  popover, and the dialog with it. (#734)
- `tooltip`: a tip closes when a list in another order (a poll, a sort) takes its row from under
  the pointer. It stayed shown over the page. (#732)
- `VirtualList`: the row with the focus keeps its item as the list changes: one added or removed
  above it put the focus, what was typed and an open dialog on another item. A row with a dialog
  or a popover open in it keeps its item too, as the list changes and as it scrolls. (#733)
- Router: Back after a link to a `#section`, on a page reached by a link and not scrolled yet, goes
  back to its top. The page stayed at the section. (#753)
- Forms: what is typed in a field tied to a signal stays while it is no number or date yet. `-5` typed
  over `10` became `5`, `1e3` became `3`, and in Chrome a date was erased as its month was typed. (#767)
- Forms: a `value` of `undefined` or `null` is none, as in the server's HTML: a checkbox sends `on`, a
  `<select>` shows the option written `selected`, else its one of `""` ("Choose a plan"), else its first, a
  `<progress>` is not known yet. It was `""`: the checkbox sent that, and the select was blank and not sent.
  The server's HTML has the option of `""` selected too, a disabled one, which the browser passes over. (#769)
- A `<select>` with a computed `multiple` or `size`, made in the browser, has the options written `selected`,
  or none, as the server's: it had one of them, or its first. (#769)
- `<select {...props} />` with its options in the props has the `value` they give, in the server's HTML and by a
  link. It had its first option. (#769)
- `fk dev`: an element where HTML does not keep it, through a component (a `<Card>` that is a `<div>`, in
  a `<p>`; a link in a link), is named on the page and in the terminal, with what to write. The page
  loaded was dead, with an error about a proxy. In one file the build says it, as before. (#771)
- `modal`, `popover`, `menu`: one behind a condition on its own signal
  (`{open.value && <dialog modal={open} leave={fade}>}`) plays its `leave` as it closes, in
  JavaScript or in the CSS. It was gone at once, and Esc or a click outside threw. (#735)
- `popover`, `menu`: one open in a list's row that goes turns its signal off. It opened by
  itself once the row was back, and a menu took the focus. (#737)
- `VirtualList` takes `by`, the key of an item, as `<For>` does (`by={(user) => user.id}`): the row with
  the focus, or with a dialog open in it, keeps its item in a list fetched again too. (#759)
- Router: a link to a `#section` of another page goes to that page's, when the page it leaves has an
  element of the same `id` too and the next one loads something first. It stopped at the old one's place. (#766)
- Router: a link to a `#section` of another page clicked twice, as in a double click, goes to it as with
  one click. While that page was loading, the second click left it at its top. (#773)
- Router: a link to a `#section` of the page, followed again once the reader has scrolled away, goes to it
  in Firefox too. It did nothing. And the app's `scroll-behavior: smooth` slides to it: in Chrome the page
  jumped. (#791)
- An `enter` or a `leave` that throws (what it looks for is not in the element yet) is one with no
  animation: the element comes, closes and goes, and the error is in the console. A dialog stayed open,
  its Close and the page with no answer. (#786)
- Forms: a `<select>` with a list, or a component's option, before one written in it (countries, then "Another
  country"), or with a computed `disabled` on an option, has the option the server's HTML has when its page is
  reached by a link. It had the written one, which nobody chose, and sent it. (#789)
- Components: `tab`, `toggle`, `opens` and the others in an object spread on an element
  (`<button {...tabOf("log")}>`) do nothing in the browser, and `fk dev` says so. (#701)
- Docs: the select's button is named by its label and what is chosen ("Fruit, Apple"); a screen reader
  said the value alone, or the label alone. (#686)
- Docs: a `<Suspense>` goes around what loads, not around the page: while it waits again its content is
  out of the page, which is then at its top. (#762)

### Changed

- The browser's code is larger than 0.57.4's, by what the fixes of this version add
  (gzip): the benchmarks' blog 20.8 → 22.2 kB, a page with a counter 15.1 → 16.9, one
  with a form 15.4 → 17.5, one with a dialog and a menu 17.0 → 20.1. fk's code for the
  server is left out of it now, and a `<title>` no longer brings what sets a spread's
  attributes: 1.8 kB less in that blog.
- A component's `<title>` in an `<svg>` takes text and attributes: a `ref` or an
  event handler on it is ignored, as on the document's.

### Security

- `fk dev`: what a page logs is refused (400) when its level is not one of the
  console's or its arguments are not text: with `--host`, a level from the network
  could write escape sequences to the terminal. (#491)
- The browser's bundle leaves out what only `load` or a server function uses when
  it is a call too: `const mailer = connect(key)` stayed in it, with the key and
  the file it came from, and ran in the reader's browser. What an export names as
  well is there only for a page that uses that export. A statement of a module's
  top level that mixes the server's and the browser's stops the build, naming both.
  (#488)
- Docs: three examples that were unsafe as copied. The middleware's redirect of a
  gone page sent `/blog//evil.com` to evil.com; `safeNext` compares the origin of
  the URL, not its text (a tab passed); the webhook refuses to start without
  `WEBHOOK_SECRET`, where it took a signature anyone can make. (#486, #487)
- Sessions: `sqliteStore`'s file is made for its user only (0600), and every store
  keeps a session by the SHA-256 of its id, which only the cookie has: a copy of
  the store signs in as no one. Sessions kept by an earlier version end. (#479)
- `fk build` leaves out of the browser's bundle what only the server uses in any
  module of the app, not only in a file with `load` or `server()`: a constant
  behind an exported helper (`export const inbox = () => mailer.posts()`) that only
  a `load`, a server function or a middleware calls was sent with the key it was
  given. A private key in the browser's code now stops `fk build` and `fk check`,
  naming the file (#519)
- `publish()` takes a socket file's key and its parameters apart, as `href()` does
  (`publish("/chat/[room]/socket", { params: { room } }, "chat", text)`), no longer
  a path: a parameter from a request is decoded, and written in a path it was read
  again (`board/` or `%62oard` as `board`), so who a middleware refused in a room
  could write in it, and a room with a `/` in its name got nothing. A value no
  connection can have is an error. The type `SocketPath` is `SocketKey` (#520)
- `session().update()` of many requests of one session at once is a write each:
  with a store that has `replace()`, each tried again after every other's, without
  a limit (500 at once: 100,000 calls to the store; now 1,000). Between processes
  fk tries 10 times, then the request fails with an error that names the store's
  `replace()` (#522)
- `pages()` and `sitemap()`: the built server runs the middleware of the pages
  behind one once an hour, one pass that the requests at once share, not once per
  path on each request (1,000 pages were 1,000 runs for whoever asks for
  `/sitemap.xml`) (#521)
- Sessions with a store: a session written while the answer waits for an earlier
  write (a load under a `Suspense` beside a middleware, a renewal), or as the
  answer goes, no longer sends an empty cookie, which signed the reader out (two
  requests at once were enough). The cookie is the session's from the start, and
  the answer waits for the writes made meanwhile (#529)
- `publish()` given a path instead of a socket file's key is an error on a built
  server too, not only in `fk dev`: an app deployed without a type check kept the
  hole of #520. `fk check` finds one with a value in it, at its line (#530)
- `fk build` leaves out of the browser's bundle what only the server uses through a
  function called at a module's top (`setup()`, which sets `db`), and in a module
  with a `namespace`, whose whole server code stayed. What fk cannot tell whose it
  is stays (`globalThis.db ??= connect(key)`, an export nothing imports), and `fk
  build` and `fk check` warn, with the line, when a text there looks like a secret
  (#531)
- `fk build` and `fk check`: an option, a local or a parameter called `location`,
  `history`, `document` or `navigator` beside a secret (`connect({ key, location:
  "eu" })`) no longer makes the code the browser's: the secret stayed in the
  bundle, with no warning. A text called `pass` is one that looks like a secret,
  and a short one called `key` too (#536)
- `fk build`: what is inside `if (typeof window === "undefined")` (or `document`;
  with `&&`, `? :` or an early `return` too) is no longer in the browser's files:
  it was sent, a secret in it too, with no warning. A short secret set with `??=`
  or `||=` has its warning (#540)
- `fk build` and `fk check` warn again of a secret in a template with a value in it
  (`` `postgres://app:hunter2@${HOST}/app` ``) or beside an emoji, and now of one
  another module holds, named by code that runs as the page loads (#543)
- `fk build`: a page that names a value of a `.json`, `.toml` or `.yaml`
  (`config.title`) is sent that value, not the whole file with what `load` reads of
  it. Where a file is sent whole, or an object of a module is, with a URL with a
  password in it, there is a warning (#548)
- `fk build` and `fk check` warn of a token known by its start (Stripe's
  `sk_live_`, GitHub's `ghp_`, AWS's `AKIA`…) or a private key in a data file or an
  object sent to the browser, whatever its name; of a data file's `password` with
  no digit beside a `host` or a `port`; and of a file imported without its
  extension (`"../lib/config"`). `const { title } = config` sends that value only,
  as `config.title` does: it sent the whole file (#552)
- `fk build` and `fk check` warn of a token known by its start wherever it is in
  what the page's code uses: in an object with a function, a list, a constant the
  object names, a longer text (`"Bearer sk_live_…"`), a component or a function it
  calls; and of a `password` or a `secret` beside a `host` or a `port` in a
  module's object, as in a data file. `export const { title, url } = config` of a
  data file sends what the browser's code imports only, with no warning of the
  rest (#556)
- `const title = "Shop", db: Map<string, Post> = connect(url)`, with `db` for `load`
  only: `db` and its URL are no longer sent to the browser. With a comma in the type
  they were, with no warning (#558)
- In code with no semicolons, what only `load` uses is no longer sent to the browser
  when it is beside a line that ends in a regex, a type's `>`, `a!` or `a++`: a
  secret in it was, with no warning (#561)
- `const { title } = site, db = connect(url)`, with `db` for `load` only: `db` and its
  URL are no longer sent to the browser. A declaration with a destructured name in it
  was sent whole, with no warning (#560)
- `export let db`, given its value on a line of its own (`db = connect(url)`), with `db`
  for `load` only: the value is no longer sent to the browser. Nor is a connection
  that the module names where there is no window only
  (`if (typeof window === "undefined") client.on(…)`, or `if (isServer)`) (#566)
- A `load` or `paths` exported in a list (`export { load }`, `export { getData as load }`)
  is no longer sent to the browser. It was, with what is written in it, and with no
  warning; and one that used `bun:sqlite` or `process.env` stopped the build (#564)
- In a `.tsx`, a shift with no spaces (`1<<n`) was read as a tag, and what was below it
  was not read: a `db` only `load` uses was sent to the browser (#568)
- In code with no semicolons, `db.on("error", …)` on the line after a constant the page
  uses no longer keeps `db` and its URL in what is sent to the browser (#568)
- A route or a module with a statement that starts with a regex and names something of the
  file's (`/^P/.test(title) && open()`), or with an `if` whose arm does, was sent to the
  browser whole: what only `load` or a `server()` function uses, a password in it too, with
  no warning. So was one with a `let` given no value whose type has a name of the file's
  (`let last: { title: string } | undefined`, below a `const title`) (#578)
- With such a comment beside `import site from "./site.json"`, in code with no semicolons,
  only the names the page uses of the file are sent to the browser, not all of it (#580)
- A file with code for the server that fk reads in another way than Bun does stops the
  build, and says which statement it is: it was sent whole, with nothing said (#578)
- In code with no semicolons, `export const { load } = blog(url)` above a line that starts
  with a regex (`;/^#/.test(location.hash) && open()`) is no longer sent to the browser,
  `url` with it (#576)
- `export { /* server */ db, title }` in a module, with `db` for `load` only: `db` and
  its URL are no longer sent to the browser for the comment beside it (#572)
- In a file with `require(…)`, `eval(…)`, `module.exports` or a method called `with`,
  what only `load` or a `server()` function uses is no longer sent to the browser: one
  of them, in any function, sent all of the file's, a `db` and its password too, with no
  warning. And a secret in a CommonJS file the browser's code imports is a warning, as
  in any other (#573)
- A page or a layout written in a `.ts` or `.js` file (`export { default } from
  "../lib/Posts"`): its `load`, and the connection and password only that uses, are no
  longer sent to the browser, with nothing said. A `load` exported beside the pages, in
  `routes/_data.tsx`, no longer stops the build (#635)
- XSS: a `<style>`'s or a `<script>`'s text in an `<svg>` or a `<math>` is escaped in
  the server's HTML. The parser reads tags there, unlike outside, and a value from
  data (`.badge { fill: ${color} }`) could write an `<img onerror>` that ran (#617)
- XSS: a `<style>`'s or a `<script>`'s text from data in a `<noscript>` no longer closes
  the `<noscript>` in the server's HTML: the browser reads all of one as text, and what
  came after `</noscript>` in the text was the page's markup (#632)
- `<p {...attrs}>`, a `<meta>` or a `<link>` with a key from data that is no attribute's
  name (`"seat height"`) no longer stops the page in the browser: the key is left out, as
  the server does, with its warning in development (#619)
- `style={theme}` from data: a `cssText` key no longer writes any property it likes, and
  `length`, `0`, `setProperty` and the other members of `style` that are no CSS property no
  longer stop the page. They are left out, on both sides, with a warning in development
  (#620)

### Added

- `fk dev` warns, with its file and line, of a module's signal or store written
  while a request is answered: the server has one for every reader, who are sent
  what it was given for another. The Server rendering guide says where a request's
  data goes. (#492)
- `nonce()` from `fk/routes`: the request's, for a Content-Security-Policy's
  `script-src`. fk writes it on the inline scripts a streamed page puts its content
  in place with, which the policy in the guides refused; `renderToResponse` and
  `renderToStream` take a `nonce`. An `onResponse` callback runs in its request's
  scope: `nonce()`, `locals()` and `cookies().get()` work in it. (#494)

## [0.57.4] - 2026-12-24

Forty-four fixes (#326–#413) from a sweep of the whole framework: props that
stopped updating (a default with JSX in it, a component inside another, text
right inside a provider or a `<Suspense>`), a store's list that made every row
again, tabs with no tab to reach by keyboard, and what the server and the
browser wrote differently. #411 can show new type errors in an app: where it
read, as always there, data that may be undefined. An A/B of the table against
0.57.3 (Chrome, CPU 4×, 6 rounds) has nothing slower past the noise; the bundle
of its app is 9.2 kB gzip, from 9.0.

### Fixed

- Compiler: a function in a component, with a return type and a parameter named
  as a destructured prop, no longer breaks the build. (#326)
- Reactivity: an effect that reads a memo whose value is an error, and another
  that catches it, no longer stops updating. (#327)
- Compiler: a component typed with a function type (`Component<{ onX: () => void;
  title: string }>`), or generic over one, has its destructured props live; they
  were read once, and no warning. (#328)
- Sockets: in `fk dev`, a middleware that gives an undefined value, or one object
  under two keys, no longer has the handshake refused. (#329)
- Head: `<link rel="alternate">` of two `hreflang` to one URL (a site's default
  language and its `x-default`) are both in the page. (#330)
- `href()`, `navigate()` and `api`: a parameter of `.` or `..`, which a URL reads
  as another path, is an error; from a user, it picked another endpoint. (#331)
- `server()`: a type annotation with a `;` in it (`ServerFn<[{ a: string; b: number
  }], void>`) no longer fails the build. (#332)
- `store()`: `Object.freeze()` and `Object.seal()` on an object of a store no
  longer throw. (#333)
- `store()`: a write to a property with only a getter is a TypeError, as on a
  plain object; it did nothing, without a word. (#334)
- `search()`: a key named as one of Object's own (`?toString=1`) is there. (#335)
- Forms: a line of a field or a file that only starts as the multipart boundary
  no longer ends it. (#336)
- `session()`: the error for data too big for a cookie names a store fk takes,
  `sqliteStore(…)`. (#337)
- Compiler: a handler with an `await` in it (`onClick={async () => { await save();
  }}`) no longer stops the JSX around it from updating, nor loses the variable of
  the row it is in. (#350)
- Compiler: two `await` in one JSX, one's text the start of the other's (`{await a}
  <Card x={await ab} />`), are no longer mixed up; one in the props of a component
  with no element around it builds. (#351)
- `fk build`: a call right after a function (`(async () => …)()`, `[…].forEach(…)`)
  runs on every page that imports its module; one that did not use the function
  left it out. (#352)
- `modal` and `popover`: a dialog or a popover that takes the place of an open one
  of the same signal stays open; it closed at once. (#353)
- Streaming: a boundary that fails after its ErrorBoundary already shows its
  fallback no longer throws in the page. (#354)
- Head: of several `<html lang>` on a page, the latest one there has each
  attribute, whichever goes first; taking one out dropped the other's. (#355)
- Server: `<textarea defaultValue="…">` has its text in the HTML, and an input's
  `value` wins over its `defaultValue` there. (#356)
- `<textarea>` and `<style>`: a list or `true` as the only child is written on the
  server as in the browser (`a,b` and `true` before), and a function or a signal
  among several children is read, not shown as its code. (#357)
- Fonts: a family of several weights has its fallback fitted to its first face, not
  its last: the text no longer moves as the font arrives. (#358)
- Routes: a file with `export const { GET, POST } = handlers` is an endpoint, as an
  auth library's documentation writes it; it answered 500. (#359)
- Hydration: a value that shows nothing at first (`{user.value}`, null) no longer
  warns in development of a mismatch. (#370)
- Server functions: an argument that is `undefined` arrives as `undefined`, not
  `null`: a parameter's default applies. (#371)
- Sessions and sitemaps: `sqliteStore()`, `d1Store()` and a `prerender()` list that
  fail the first time are tried again by the next request, not failed until the
  server restarts. (#372)
- `VirtualList`: its `ref` gets the scroller; it was called with `undefined`.
  (#373)
- `render()`: unmounting takes out the app's own nodes; it emptied the container,
  another app's nodes and the page's with it. (#374)
- `fk build --target cloudflare`: a text in wrangler.jsonc with `,]` or `,}` in it is
  kept as written. (#375)
- `fk build`'s server: an encoding the client refuses (`accept-encoding: gzip;q=0`)
  is not sent. (#376)
- Compiler: JSX in a destructured prop's default (`{ icon = <Icon /> }`) is compiled,
  its reads live. (#384)
- Compiler: an element as an attribute's value without braces (`icon=<b>new</b>`)
  no longer breaks the build. (#385)
- Compiler: a component declared inside another reads the outer one's destructured
  props; it looked for them in its own, and found `undefined`. (#386)
- Compiler: a prop's default with another prop's name in its text (`{ open, state =
  "open" }`) no longer turns off the component's live props. (#390)
- Components: ↓ and ↑ in a `listbox` whose chosen option is disabled go on from it,
  no longer from the start. (#391)
- Reactivity: a prop computed from a store's property (`percent={Math.min(state.n,
  100)}`) no longer shows the property itself once it changes. (#392)
- Compiler: an element beside a live expression in a component's children
  (`<Card><input />{n.value}</Card>`) is no longer made again at each change. (#397)
- Components: text and expressions written right inside a context provider,
  `<ErrorBoundary>` or `<Suspense>` update; they kept their first value. (#396)
- DX: a tag's name used as a component (`<T>` with `T = "h2"`) throws an error that
  says to write `<Dynamic component={T}>`. (#401)
- i18n: the root finds a reader's language when the app names it with a region or
  a script: `pt` and `pt-PT` go to `pt-BR`, `zh-TW` to `zh-Hant`. (#404)
- Lists: a `.map()` over a store made in the same file keeps its rows (what was
  typed in them, the focus) when the list changes, as over a signal. (#403)
- Components: with the selected tab disabled, the first tab not disabled is in
  the Tab order: Tab skipped the whole list. (#407)
- Components: in a right-to-left page ← and → follow the screen in tabs, a
  toolbar, a menubar and submenus. (#408)
- Types: data that may be undefined is typed as possibly missing once sent
  (`name?: string`), in a load's data, an endpoint's and a server function's
  answer; a type that holds itself is no longer "excessively deep". (#411)
- Animations: `slide` ends at the panel's own height when it has padding or a
  border: it grew past it, then snapped back. (#413)

## [0.57.3] - 2026-12-22

Four fixes (#318–#321), most of them of what failed without a word. A memo
that changes what it reads no longer leaves the page behind its signals, a
page's `load` is found after any valid TSX before it, and destructured props
with a comment in them are live. No new benchmark: an A/B of the reactivity
and of `store()` shows no difference past the noise.

### Fixed

- Reactivity: a memo that changes what it reads and keeps its value no longer
  leaves its readers stale from then on. (#318)
- Pages: a `load` or a `server()` after `n! / 2`, `if (…) /re/`, a generic
  function type (`<T>(x: T) => T`), a comment in a tag or `<List<Item> …>` is
  found; the page was served without its data, and no error. (#319)
- Compiler: destructured props with a comment in them, or in their type, are
  live. (#320)
- `store()`: an object with a getter that gives a store's item no longer
  throws. (#321)

## [0.57.2] - 2026-12-22

Fourteen fixes (#281, #291–#303), the rest of the code review v0.57.1 began.
Destructured props are live in generic components and with a default object,
where they were read once without a word. `fk build` writes into an outdir
that is a link or a mounted volume, and `--compile` finds its executable on
Windows (not yet run there). A page's status, error or redirect is no longer
lost with a prefix of one's own, and a POST no longer empties the sitemap. No
new benchmark: an A/B of the reactivity shows no difference past the noise.

### Fixed

- `fk build --compile` on Windows finds the executable Bun writes
  (`server.exe`) and builds over it; the command to run it is quoted when
  its path has a space. (#281)
- Reactivity: a memo's cleanup that throws no longer leaves its readers dead:
  they run with its new value, the error thrown after. (#291)
- `toast`: one held just as its time was up (its timer late, the page busy)
  goes once it is let go, instead of staying for good. (#292)
- Compiler: a type's key on a line of its own (no `;` before it) or
  `readonly`, inside a component, is no read of the prop it is named as. (#293)
- Compiler: destructured props are live in a generic component
  (`function Card<T>({ title })`, `<T,>({ items }) =>`) and with a default
  object (`({ title } = {})`), as in any other. (#294)
- Compiler: `<search>`, `<center>`, `<dir>`, `<summary>` and `<listing>` in
  a `<p>` are a build error, as a `<div>`: HTML ends the `<p>` there. (#295)
- Compiler: `&#13;` in static text or an attribute stays a carriage return,
  where HTML read a line break. (#296)
- Compiler: a string with the private-use characters fk marks positions with
  stays as written. (#297)
- `renderToResponse`: a `prefix` with no `</head>` no longer sends a 200
  before the page's first part gives its status, an error or a redirect. (#298)
- Server: a POST through `renderToResponse` no longer empties what `pages()`
  and the sitemap list. (#299)
- Forms: a multipart body's boundary is read by that name only, and a part's
  name and file name without quotes are read, as `formData()` does. (#300)
- `fk build`: an outdir that is a link keeps it, its folder gets the build,
  and one mounted there (a Docker volume) builds instead of failing. (#301)
- `fk build`: one that fails (a static page that throws) leaves none of its
  own files in `.fk/` or the temporary folder. (#302)
- Compiler: a prop read in a returned ternary or `&&` of JSX is no longer
  said to be read once: it is live. (#303)

## [0.57.1] - 2026-12-22

Eight fixes from a code review (#273–#280). `fk build` no longer empties a
folder of yours that only looks like a build's. Two are for security: a
redirect to a `javascript:` URL inside a streamed Suspense, and pages made
from a session on a shared cache. A child's write as it is made is no longer
lost to its parent, components written without semicolons compile as
written, and so do a generic's `<T>`, a `<noscript>` at a component's root
and, in `fk dev`, a page that shows code. No new benchmark: an A/B of the
reactivity shows no difference past the noise.

### Security

- A redirect to a `javascript:` URL thrown inside a streamed Suspense is
  an error (its ErrorBoundary's fallback), never a script the page runs.
  (#274)
- An answer made from `session().value` is `Cache-Control: private` with
  `Vary: Cookie`, as one made from `cookies()` is. (#280)

### Fixed

- `fk build` no longer empties a folder of yours whose entries only share
  names with a build's (a monorepo's `packages/` with `server/` and
  `client/`): it takes a folder for its own by what every build has, files
  as files and folders as folders. (#273)
- A signal written by a child's effect as it is made, which its parent read
  before in its first run, runs the parent again: the page no longer keeps
  the old value. (#275)
- Compiler: without semicolons, an arrow component's expression ends at its
  line: the code after it is no longer read as its body (`console.log(label)`
  became `_$p.label`, a call after a ternary went into its branch). (#276)
- Compiler: a root left as JSX (`<noscript>`, `<template>`) with an
  expression inside it compiles, no position mark left in it. (#277)
- `fk dev`: a component's name inside a comment or a template (a page that
  shows code) is no longer registered as one, a ReferenceError as the page
  loaded. (#278)
- Compiler: a generic's `<T>` tried as an element no longer fails the build
  for a `className` or a `<label htmlFor>` further on, in a comment or a
  string, nor says a warning twice. (#279)

## [0.57.0] - 2026-12-18

fk on Bun 1.5.0, and what it brings: `fk build --compile` makes the
server one executable that starts in 11 ms instead of 30, with no Bun in
its image; static pages in brotli 11, 13.5% smaller; a page rendered per
request ~21% smaller from Bun's gzip alone; a component tested with a
click in Bun's own DOM setup, with no dependency of fk's. 120 fixes
(#145–#268, #271): 17 for security (markup and `javascript:` URLs from
data, a session's renewal, writes from another site, a form's fields,
`fk dev`'s tools and terminal, cookies on a shared cache, uploads), the
rest across the reactivity (memos, stores, cleanups, `batch()`), the
compiler, hydration, the router, routes under a base or a locale, the
components' keys, the CLI's builds, `fk check` and `fk dev`. No benchmark
measured for this release: the latest are v0.56.0's (on Bun 1.4.5).

### Security

- Server rendering: `Dynamic` with a spread leaves `innerHTML` and
  `srcdoc` out on the server, as in the browser. (#149)
- Server rendering: a script's text escapes `<!--` and `<script`, so data
  cannot swallow the rest of the page. (#150)
- Server rendering: a session's renewal no longer outlives a `clear()` or
  a sign-in in the same request. (#151)
- Routes: another site's write is refused by its scheme too where it is
  known, without an `Origin` when it says it is cross-site, and before a
  server function's id is looked up. (#219)
- A `javascript:` URL that is not a string (an array, a URL object) is
  left out as one that is, on the server, in the browser and in the head.
  (#254)
- A spread's `__proto__` key on the server is a property, never a
  prototype bringing back innerHTML. (#255)
- A form sent to a server function is read in one pass, with at most
  `maxFields` fields (1000) and names of 32 parts, not quadratic. (#256)
- `fk dev` takes a browser log or state only with its page's `Origin`, and
  shows code only from the app's files. (#257)
- A server function in a folder linked into `routes/` gets its id through
  the link, and that folder's middleware. (#258)
- `fk dev` escapes control characters from requests, browser logs and
  errors before they reach the terminal. (#259)
- `Dynamic`'s tag from data is never a `base`, `meta`, `link`, `style`,
  `plaintext`, `iframe`, `object` or the like, as it is never a `script`.
  (#260)
- A mounted router refuses a write from another site as an endpoint does,
  its file's origins letting some in. (#262)
- `fk dev`'s assistant tools answer this machine only, even with `--host`,
  and no page of another site, its `<img>` included. (#263)
- A build's server sets cookies `Secure` on localhost too, as behind a
  proxy on this machine. (#264)
- An answer made from the visitor's cookies is `Cache-Control: private`
  with `Vary: Cookie`, unless the app set its own. (#265)
- `redirect()` to a `javascript:` URL is an error, and a static build
  never writes one as a link. (#266)
- Uploads go in a folder only their user opens, and the session stores
  delete the expired by an index, a minute apart at most. (#267)

### Added

- `fk build --compile`: the server as one executable, `dist/server`,
  compiled ahead of time with Bun's runtime, the client's files and the
  static pages in it. It starts in 11 ms instead of 30 (the benchmarks'
  blog) and answers as fast; an image needs no Bun. ~90 MB, a second more
  to build. Docker's guide shows it.

### Changed

- fk runs on Bun 1.5.0 (the Docker and GitLab guides' images too). Its
  gzip makes a page rendered per request ~21% smaller at the same level,
  faster.
- `fk build` compresses static pages in brotli 11 (was 5), several at
  once: 1,000 pages of 8 kB are 13.5% smaller, the build 1.0 → 1.1 s.
  Scripts and styles in brotli 11 (was 10), 0.8% smaller.
- The README is short: the rest is in the documentation. The
  `prerender({ only: true })` example passes its list as a function
  (#211).
- Docs: the installation guide tests a component that is clicked, with
  Bun's own DOM setup (`environment = "jsdom"` in `bunfig.toml`, the app's
  package, none of fk's).

### Fixed

- Reactivity: an array's length as text updates from 0, the contents' node
  no text's. (#168)
- Reactivity: a memo that recovers from an error to its old value notifies
  its readers. (#169)
- Reactivity: a cleanup that throws no longer leaves its owner half
  disposed: the rest run, the error after. (#170)
- Reactivity: `resource()`: a load stopped before its fetcher reads signal
  gets an aborted one; disposed, it stops loading. (#171)
- Reactivity: `store()`: the items `splice()` removes are the store's,
  writes to them seen. (#172)
- Reactivity: `store()`: a function it holds is tracked as any value; only
  inherited methods are not. (#173)
- Reactivity: cleanups run untracked, so a memo's cleanup is no dependency
  of the reader that re-ran it. (#174)
- Reactivity: an effect's write to what it read re-runs it on its first
  run even after a memo read it too, or inside `untrack()`. (#175)
- Reactivity: `batch(fn)` throws `fn`'s error, an effect's error in the
  flush after it reported on its own. (#176)
- Reactivity: `store()`: a new key the prototype also has (`constructor`)
  notifies its keys' readers. (#177)
- Reactivity: `store()`: its hidden proxy key is left out of its keys and
  descriptors, so a copy is not the original. (#178)
- Reactivity: a computation disposed during its run keeps no sources it
  read after. (#179)
- Reactivity: `selector()`: the reader whose read updates it is not staled
  again, so it runs once. (#180)
- Reactivity: a memo that throws keeps its error for the rest of the
  write's pass, so a chain of readers runs it once. (#181)
- Reactivity: an untracked read of a memo does not re-run the effect
  reading it; `NaN` over `NaN` is no change. (#182)
- Compiler: `{items?.map(…)}` becomes a `For` over the list or none, not a
  syntax error. (#154)
- Compiler: position marks a string cannot hold, so `/*@` in JSX neither
  breaks the code nor hangs the compiler. (#155)
- Compiler: a destructured prop used as a tag (`<Icon />`, `<Tag.Item />`)
  is read as the prop. (#153)
- Compiler: a ternary or `&&` with JSX in a handler (`onClick`, `ref`)
  stays as written, not a branch that never runs. (#152)
- Compiler: a component's type arguments (`<List<Item>>`) are skipped, its
  children compiled, not shown as code. (#156)
- Compiler: a `.map` whose row reads a signal or a prop outside its JSX
  stays a `.map`, not a `For` that never updates it. (#157)
- Compiler: invalid nesting past the direct parent (`<p><span><div>`,
  `<li><div><li>`, `<h1><h2>`) is a build error. (#158)
- Compiler: a type's optional key (`name?:`, `name!:`) in a component is a
  key, not a prop read. (#160)
- Compiler: a `<textarea>`'s or a `<style>`'s several children drop
  `false`, `true`, `null` and `undefined` as children do. (#161)
- Compiler: a spread child keeps its code as written, a `//` or `/*`
  inside a string no longer cut. (#162)
- Compiler: a capitalized const in parentheses with no arrow is no
  component header, so nothing after it is taken for one. (#163)
- Compiler: the early-return warning is for a row's function in a child,
  not a handler or a function given to a prop. (#165)
- Compiler: a member name after a dot with spaces or a comment (`obj.
  title`) is not rewritten as a prop. (#164)
- Compiler: JSX text trims and splits on the whitespace and line breaks
  Bun's JSX does (no-break space, `\v`, U+2028). (#166)
- DOM: a signal given to `style` is bound and set as it changes, not
  written as the signal's fields. (#185)
- DOM: `class={false}` (or `true`, `null`, `undefined`) is no `class`
  attribute, as the server writes. (#186)
- DOM: a live `class` or `style` object removes the keys the last one set
  and it has not. (#187)
- DOM: a `Portal` whose child is a live region keeps it between markers,
  so what it shows leaves on dispose and moves with the mount. (#188)
- DOM: a delegated event's `currentTarget` is the event's own again after
  the walk, for `window`'s listeners. (#189)
- DOM: a `<select>`'s value is set again when its options are made again,
  and follows the reader's pick. (#190)
- DOM: children spread on an SVG element are made in its namespace, not
  the one being rendered. (#191)
- DOM: a `class` object's key with spaces toggles each of its classes, as
  the server writes them, instead of throwing. (#198)
- DOM: hydrating, an element made because the server wrote another
  replaces the server's, not left beside it. (#194)
- DOM: a `Suspense` waiting on its first run while hydrating keeps the
  server's content until ready, no fallback beside it. (#193)
- Head: a `<title>` a component renders inside an `<svg>` is the SVG's
  own, on the server and in the browser, not the document's. (#192)
- Head: icons are keyed by size, type and media, metas by media too, and a
  link's key follows its live href. (#195)
- Server rendering: streamed, a boundary that throws once its data is
  there shows its `ErrorBoundary`'s fallback, and a redirect then sends
  the browser there, not a broken stream. (#212)
- Server rendering: `style`'s `cssFloat` is written as `float`, and a
  vendor's key in lowercase gets its leading dash, as the browser sets
  them. (#220)
- Server rendering: an attribute's `>` is escaped, so a `<select value>`
  marks the option whose value has one, its markup whole. (#215)
- Server rendering: a prefix's `<html>` attributes are kept as written
  (escaped once, either quotes) when the page sets its own. (#217)
- Server rendering: `If-None-Match` with a list of tags, compared weakly,
  or `*` gets its 304. (#223)
- Server rendering: a streamed page whose client goes stops rendering: its
  boundaries not rendered, its owner disposed. (#222)
- Routes: under `--base` or a locale, a form posted without JavaScript
  goes back to its page and finds its result, and a call from a folder
  with parameters is in it. (#199, #200, #201)
- Routes: a slow data answer for a page the reader has left neither
  redirects nor reloads where they are now. (#202)
- Routes: `HEAD` on the default locale's prefix is redirected as `GET` is,
  not a 404. (#208)
- Routes: a data request for a page outside its `prerender({ only: true
  })` list is a 404, its loads not run. (#203)
- Routes: an `x-fk-data` header is a data request only at a data path;
  elsewhere it is dropped, the page or endpoint answers as without. (#206)
- Routes: a `redirect()` on a page in a locale goes to the page in that
  locale, with the deploy base once, loaded or navigated. (#207)
- Routes: an export list's load or handler is read by the name it is
  exported as, not its local name. (#210)
- Routes: a route file that answers nothing, and two files for one path,
  are reported by `fk dev`, `fk build` and `fk check`. (#209)
- Routes: a server function's content type is read in any case, as media
  types are. (#218)
- Routes: the routes' warnings and `fk check` name files with `/` on every
  platform, Windows' too. (#253)
- `fk/router`: a parameter followed by more segments ranks before a rest
  with an extension. (#205)
- `fk/router`: a link whose `href` no URL can be is the browser's: not
  current, not taken, never the server render's error. (#224)
- `fk/router`: with a base, a protocol-relative URL (`//host`) is another
  site's, left as it is. (#225)
- `fk/router`: `href()` fills `[name]` in the path only, a query's and a
  hash's brackets kept. (#226)
- `fk/router`: a click on a link in an open shadow root is taken, found on
  the event's path. (#229)
- `fk/router`: an SVG `<a>` is taken as a link, by its `localName`. (#230)
- `fk/router`: `params()` and `navigating()` read above the `Router`
  follow it once it is there. (#228)
- `fk/router`: a page that navigates while it hydrates keeps that
  location, not the one read before. (#227)
- `fk/router`: back from the back/forward cache, the scroll of each entry
  is fk's again, not the browser's too. (#231)
- Components: a toast gone before it was made starts no time, which took a
  later toast's value out. (#232)
- Components: a tooltip made with its signal on is shown once it is in the
  page. (#233)
- Components: from a menu's disabled item focused by a tap, the arrow keys
  go to its neighbours. (#234)
- Components: a menu's typeahead leaves a letter with Ctrl, Meta or Alt to
  the page. (#235)
- Components: a combobox's arrow keys skip its disabled options, and Enter
  does not click one. (#236)
- Components: a combobox leaves Enter to an IME composing, no option
  clicked. (#237)
- Components: with no active option, a list's input or listbox points at
  none. (#238)
- Components: a context menu made only while open opens again where the
  pointer is, not on its gone element. (#239)
- `fk build`: the split by export keeps a written-to function or class
  with what writes it, and a module with a namespace whole. (#167)
- `fk build`: `--base` reads `srcset` candidates as HTML does, and keeps a
  URL with the base followed by `?` or `#`. (#197)
- `fk build`: a locale's static layout data under a folder with parameters
  is keyed by its page, not shared. (#204)
- `fk build`: a `data:` URL in CSS with a bad `%` is left as it is, not
  the build's crash. (#221)
- CLI: a `.nojekyll` no longer lets `fk build` empty a folder: the static
  build lists what it wrote in it. (#145)
- CLI: `fk build` refuses an outdir that is the app's folder or holds it.
  (#146)
- CLI: a failed `fk build` puts the previous build back in its folder.
  (#147)
- CLI: `fk build index.html` checks and empties its outdir as the routes
  build does. (#148)
- CLI: an app run from another folder reads its own `.env` files, as Bun
  reads the current folder's. (#244)
- CLI: `--base //host` is refused: another site's, not a path from the
  site's root. (#248)
- CLI: an option a command does not take, a value that is an option and a
  short option are errors naming them; `--help` and `-h` on a command give
  the usage. (#247)
- `fk dev`: a bad `%` in a server function's URL is logged as it is, not
  thrown out of `fk dev`'s handler. (#240)
- `fk dev`: `fk dev server.tsx` whose server stops with an error exits
  with its code, its temporary config removed. (#242)
- `fk dev`: files in a folder `fk build` wrote inside the app (`--outdir
  build`) and in dot folders reload nothing. (#252)
- `fk dev`: `fk dev sub/index.html` reads `sub/bunfig.toml`'s plugins, as
  `fk build` does. (#251)
- `fk dev`: renaming or removing a route no longer prints Bun's `ENOENT`
  for it before the server starts again. (#250)
- `fk dev`: a component whose output is one live expression
  (`<>{open.value && <p>…</p>}</>`) is no longer mounted again each time
  that expression changes, losing its state. (#271)
- `fk check`: an error on the line of a warning is kept, so `fk check`
  fails. (#241)
- `fk check`: a hook's name as a method or a parameter is the app's own,
  and a call with type arguments, a re-export, a bare import, `import()`
  and `require()` are seen. (#243)
- `fk check`: a message is placed at its file when the app's folder has a
  space, and fk's own modules are named as the app imports them. (#249)
- `fk messages`: `fk messages import` refuses a locale `routes/i18n.ts`
  does not name, and the default one. (#245)
- `fk messages`: `fk messages export` reads a quoted text's escapes as
  JavaScript does. (#246)
- Cloudflare: a static page whose asset fetch fails answers that failure,
  not a 200 with the build's `ETag`. (#213)
- `resource()`: on the server a resource's value is rendered as its JSON,
  as the browser hydrates it; a `BigInt` is the resource's error, not a
  500. (#214)
- `fk/api`: `json` keeps the caller's headers in any form, their content
  type wins, and `json` and `params` stay out of `fetch`'s options. (#216)
- `fk/virtual`: an `on:name` prop listens for the event of that name,
  without the colon. (#196)
- `fk/animate`: with reduced motion a preset's delay is 0 too, so a
  staggered row is not held hidden. (#183)
- `fk/sound`: a note's attack is at most 4/5 of its length, so it decays
  instead of being cut at its peak. (#184)
- Types: `sizes`, `sandbox` and `part` are typed attributes, though their
  DOM properties are token lists. (#268)

## [0.56.0] - 2026-12-16

fk for AI assistants: `fk check` says what is wrong in an app without
running it (the build's errors, the compiler's warnings, other frameworks'
habits), each at its file and line with the fix; `fk dev` answers an
assistant over MCP and HTTP (its errors, its terminal, its routes, what the
open page shows with its signals by name); its terminal shows what the
browser logs and throws at the app's file and line, and each request; and
`/llms-small.txt` holds the whole API in short. The docs' AI guide is a
section of its own. An error in a WebSocket handler no longer stops the
server (#142).

### Added

- `/llms-small.txt` in the docs: the whole API in short (about 5,500 tokens,
  a tenth of `/llms-full.txt`), the rules assistants get wrong first, for an
  assistant to keep in context in every session. `/llms.txt` and the AI
  assistants guide point to it, and the guide's `CLAUDE.md` snippet now reads
  it first. Written by hand; a test checks that every name its code imports
  is one fk exports, that its code parses, and that the reserved files of
  `routes/` it lists are the ones fk looks for.
- `fk dev`'s terminal says what the browser says (#137): `console.log`,
  `info`, `warn`, `error` and `debug`, an uncaught error and a rejected
  promise, each at the app's file and line (the dev bundle's stack mapped
  back through its source map), an error with the code around it. Before,
  only `console.log` and `console.error` reached it, with the bundle's
  lines, and every warning fk gives in development (`console.warn`) never
  did. For whoever reads only the terminal: an AI assistant, mostly.
- `fk dev` writes a server error in the terminal as its overlay shows it:
  the request, fk's message, the app's file and line with the code around
  it, the app's frames (fk's and the packages' counted, not listed); an
  `after()` callback that fails once the response is sent, then, with its
  request. Before, Bun's print of the error, with every fk frame.
- `fk dev` writes each request on a line: `· GET /posts/x 200 3.2 ms`, a
  navigation's data as `(data)`, a server function's call as `fn` and its
  id, a WebSocket's handshake as `WS`, the status colored.
- An AI assistant can ask the running app: `fk dev` answers four tools over
  MCP at `/__fk/mcp` (`claude mcp add --transport http fk
  http://localhost:3000/__fk/mcp`) and as JSON with a GET at
  `/__fk/dev/errors`, `logs`, `routes` and `page`. `errors`: every error so
  far, the server's and the browser's, at the app's file and line with the
  code around it. `logs`: the terminal's last lines. `routes`: each route's
  pattern, file and exports, the server functions. `page`: what the open tab
  shows, asked of it: its URL, the layouts and page rendering it with their
  params and each load's data, the signals alive on it by name, file and
  line with their values (the compiler names them in `fk dev` only; 0 B in a
  build), its text. Reading only; a page of another site is refused.
- `fk check [--json]`: what is wrong in an app, found without running it,
  each problem at its file and line with the fix, for an assistant after an
  edit and for CI (exit 1 on an error). It builds the app as `fk build` does,
  writing no build (only the routes' types, as `fk dev` does): the
  compiler's errors and warnings (`className`, a prop read once, an `if`
  decided once), the routes', the server functions', an import that is not
  there. And it reads the app's files for other
  frameworks' habits: an import from React, Next.js, Solid, Vue or Svelte,
  `useState` or `useEffect` called when nothing declares them, `<Show>`,
  `<Link>`, `<Index>`, `<Head>`, `"use client"`, `"use server"`, `"use
  cache"`, an import from `fk/internal`. 0.5 s for the docs' 85 files. In
  `fk dev`, the same answer is a fifth tool, `check`.

### Changed

- The docs' AI assistants guide is a section of its own, as Deploy is: an
  overview, Set up a project (CLAUDE.md or AGENTS.md, `fk dev` registered as
  an MCP server in Claude Code and Cursor), Docs for assistants (which file
  when, how they stay true), Debugging (the terminal, each tool with what it
  answers, signals by name, what the tools do not do) and Common mistakes
  (each habit with the code an assistant writes and fk's).

### Fixed

- An error thrown in a WebSocket handler (`open`, `message`, `close`), or a
  promise it returned that rejected, stopped the whole server, `bun
  dist/server.js` and `fk dev` alike: one client's message could take the app
  down (#142). It is logged now (`fk: socket message: …`; in `fk dev`, as the
  overlay shows it, with where), the connection and the server kept.
- In `fk dev`, a page whose default export is on its file's first line
  (`export default () => <p>…</p>;`) hydrated with a mismatch inside a layout,
  and was not a hot component (#143).
- `fk dev` in an app with locales (`routes/i18n.ts`) rendered every page as
  `[object Object]`, and a save then stopped it (#140): it read the locales
  and messages in its own process, which loaded fk's runtime for the browser
  before its plugin compiled it for the server. They are read in a child
  process now (22 ms, again only when one of their files changes).
- In the browser, a route file with a `load` (or `paths`, or a call to a
  server function) had its lines moved up in `fk dev`: in DevTools, in a
  stack, in Bun's source map (#138). fk now blanks what the browser does not
  get in the file's own text, its lines and columns kept.

## [0.55.2] - 2026-12-13

Back and forward put each page where the reader left it, a long page from
a short one too (#133); a context menu opens where it was asked for on
Firefox, macOS, Linux and a long press too (#129). The docs and their
components are now checked in Chrome and Firefox before each deploy. No new
benchmark: nothing measured changed.

### Fixed

- A context menu opened by a pointer that `contextmenu` fires for as it is
  pressed (Firefox; every browser on macOS and Linux; a long press) closed
  at once: that pointer's release was a click outside it. It now opens once
  the pointer is released, where it was asked for, as in Chrome and Edge on
  Windows. +96 B gzip with a context menu. (#129)
- Back and forward put each page where the reader left it, once that page
  is drawn: the browser restored the scroll at popstate, over the page still
  showing, cut to its height (back from a short page to 3000 px of a long one
  landed at 964 px, in Chrome and Firefox). The router keeps each history
  entry's scroll by the Navigation API's key, in the tab across a reload too;
  without the API, the browser's as before (#133). +189 B gzip with the router.

## [0.55.1] - 2026-12-13

A popover's exit plays on a click outside in Firefox too (#127). No new
benchmark: nothing measured changed (the browser's runtime 8.44 kB gzip).

### Fixed

- A popover's exit on a click outside, in Firefox: Firefox styles it
  hidden while it hit-tests the click, and shown again for its exit it
  started from its `@starting-style` (opacity 0 → 0), hidden at once. Its
  exit now plays from its open look, as on Esc and in Chromium. (#127)

## [0.55.0] - 2026-12-12

Submenus (a menu in a menu, opened by one of its items), a menubar
(`role="menubar"` as written) and a context menu (`contextmenu={signal}`,
where the pointer is). A popover's exit plays on Esc and a click outside
too, not only when its signal closes it, keeping its anchor and the focus
where it went (#98). Tabs looked at their signal's tabs once per tab:
with 1000 tabs, a change 36.9 → 0.7 ms (#126). What each component does
once it is in the page runs in one microtask for all: 1000 rows with a
menu, 18.6 → 2.8 ms of script after the render. The browser's runtime
unchanged (8.44 kB gzip). fk first in 95 of 120 benchmarks, 17 tied, 8
behind.

### Added

- Submenus, a menubar and a context menu, on the menu's pattern. A
  `menu` written in a menu and opened by one of its items (`opens`) is a
  submenu: → opens it, ← and Esc close it with the focus back on its item,
  the pointer resting on its item opens it, and an item chosen in it closes
  every menu it is in. `role="menubar"`, ARIA's attribute written as is:
  its buttons one stop in the Tab order, ← → Home End between them, ↓
  opening one's menu, and with a menu open ← → and the pointer going to
  the next one's. `contextmenu={signal}` on an element: a right click, a
  long press, the ContextMenu key or Shift+F10 in it opens the menu of the
  same signal where the pointer is, kept on the screen. Menu 1,643 →
  1,912 B (every menu: a submenu's keys and pointer, since one from data
  is out of the compiler's sight); a menubar +376 B, a context menu
  +295 B, only where written.

### Changed

- A popover's exit (`[data-closing]`, `leave`) plays on Esc and a click
  outside too, as on its buttons: the browser hides it at once, so fk
  shows it again before the page is drawn, plays its exit, then hides it.
  Another popover opening still hides it at once. A menu's, a select's and
  a context menu's too; Esc in a menu gives the focus back to its button
  first, and a click outside leaves the focus where it went. Shown again,
  it stays where it was (its anchor) and an `autofocus` in it takes no
  focus. Opened again while its exit plays, it is open at once:
  `data-closing` goes, so Esc and a click outside close it again, and a
  menu's focus goes to its first item. Popover 1,160 → 1,357 B. (#98)
- A list of components is made faster: what each one does once it is in
  the page (its button's `aria-haspopup`, a shadow root it is in, a
  tooltip's `aria-describedby`, a toast's time) runs in one microtask for
  all, not one each. 1000 rows with a menu: 18.6 → 2.8 ms of script after
  the render; +22 to +36 B per component.

### Fixed

- Tabs: a change looked at the signal's tabs once per tab, O(n²): with
  1000 tabs, a change 36.9 → 0.7 ms, making them 50 → 24.5 ms. (#126)

## [0.54.0] - 2026-12-12

Unstyled components: attributes on the platform's elements, each tied to a
signal the app owns (a dialog, a popover, a menu, a tooltip, a toast,
`<details>`, tabs, a toggle, a combobox, a listbox or a select, a
toolbar). fk gives the roles, the `aria-*`, the keys and the focus, and
the HTML of their state from the server; their settings are HTML's or
ARIA's where those have one, else a `data-*`, typed and checked at build.
HTML the browser would nest another way is a build error naming what to
write (#36). Security and correctness fixes across the server, the
build and the compiler. Bun 1.4.5. The tests run in parallel (67 s →
15 s), the components' with a DOM that follows Edge (focus, keys,
popovers, dialogs). The browser's runtime +0.15 kB gzip (8.29 → 8.44).
fk first in 94 of 120 benchmarks, 20 tied, 6 behind. The server's memory
(+9 MB) and its start (30 → 40 ms) moved with Bun 1.4.5, not fk: an A/B
on one commit gives the same to Bun alone (+8 to +13 MB).

### Added

- Unstyled components, as attributes on the platform's elements, each tied
  to a signal the app owns (GUIDELINES.md, "Components"): `modal` on a
  `<dialog>` and `popover={signal}`, with `opens` and `closes` on their
  buttons; `menu`; `tooltip` and `shows`; `toast`; `open={signal}` on a
  `<details>` (an accordion); `tab` and `tabpanel`; `toggle`; `combobox`
  and `option`; `listbox` and `option` (a list to choose from: ↑ ↓ Home
  End and letters typed, the disabled skipped; in a popover with its
  button, a select); `role="toolbar"` as ARIA writes it, its controls one
  stop in the Tab order with the arrow keys between them. `value` says what an element stands for in its signal
  (which tab, which dialog of several, which toast); a signal holding a
  list has several on at once. fk gives the roles, the `aria-*`, the ids,
  the keys (arrows, Home, End, a letter in a menu, Enter), the exit before a
  dialog closes (`data-closing`), a tooltip's waits, a toast's time
  (`data-duration` on it) and its reading out. Their settings are HTML's
  or ARIA's where those have one, else a `data-*` on the element:
  `data-activation="manual"` on a list of tabs (the arrows move the focus,
  Enter or Space selects), `aria-orientation="horizontal"` on a listbox,
  `data-delay` on a tooltip (its wait on hover, 600 ms), and
  `data-popover="manual"` on a popover or a menu (HTML's
  `popover="manual"`: a click outside and Esc leave it open). Their
  values are typed, and one on the wrong element is a build error naming
  where it goes. The list of tabs or options
  is the element that holds them all (a `<li>` around each is fine), or the
  one the app wrote the role on. The server writes the same state into the
  HTML: the list's role, each tab tied to its panel by ids, so a page is
  right before it hydrates. Styled
  by HTML's and ARIA's state (`[aria-selected="true"]`). Given to a
  component, they reach the element it spreads its props on; a component's
  own prop of the same name stays its own. A `value` read from a signal (a
  row's index) is a build error: it is read once, so it names the item.
  Each its module in `src/components/`, gzip over the same app without
  (`bench/meta/components.ts`, each with its buttons): dialog 1,362 B,
  popover 1,160 B, menu 1,643 B (the popover's included), tooltip 895 B,
  toast 747 B, details 263 B, tabs 1,244 B, toggle 516 B, combobox
  949 B, a select (listbox, its popover included) 2,309 B, toolbar
  519 B; 0 B for an app without them. A button's own `onClick` runs
  before its component's change, with the state the click was on (the
  item a dialog asks about), and `preventDefault()` there keeps it.
  `enter` and `leave` on a dialog or a popover play as it opens and
  closes, any library's call (anime.js, GSAP, `el.animate()`), fk closing
  it once what `leave` returns has ended; a popover's buttons close it
  through its signal, so its exit plays (Esc and a click outside, the
  browser's, hide it at once). The docs give each its page under
  /components: it live with its code and its CSS, its anatomy and
  examples, its keys, the HTML the page has as it changes, its selectors,
  the server's HTML and its attributes; an overview shows a signal and the
  HTML it keeps in step. The docs' search, the Lab's options and the
  benchmarks' groups use them.

### Changed

- Nesting HTML does not keep is a build error naming what to write: a
  `<tr>` right in a `<table>` ("put the rows in a `<tbody>`"), a `<div>` in
  a `<p>`, a link in a link, an `<li>` in an `<li>`, a cell outside a row.
  Rendered on the server, the browser's parser built another tree (a
  `<tbody>` around the rows, the `<p>` closed), and hydration showed the
  content twice: the server's copy, never updated, beside the browser's.
  A compile error now names its file. Rows a component or a list puts
  right in a `<table>`, which the build does not see, get a hydration
  warning that names the parser and the fix. (#36)

### Fixed

- `fk dev` reloaded the page on every save, where a component's new code
  used to show in place (10 ms, the page's state kept; 97 ms with a reload).
  The hook #68 added for a stylesheet's `url(/…)` took every module's
  path too, and Bun's dev server then loaded each page as a module its hot
  updates never reach. The hook takes no module's path. (#79)

- Security: a session secret of any length was taken (`SESSION_SECRET=abc`):
  its key is one SHA-256, so a short one is guessed from a cookie, offline,
  and with it any session written. In production one shorter than 32
  characters (each of a rotation's, a store's too) stops the built server
  at its start, saying how long one is; in development, a warning. (#78)

- Security: `<Dynamic component={tag}>` with a tag from data of
  `"script"` (any case) made a `<script>` whose text ran, on the server's
  page and in the browser. It is an error, as a tag that is no name is.
  (#77)

- Security: the `javascript:` URL and markup guards read an attribute's
  name as written, where HTML ignores its case: a spread from data with
  `HREF`, `SRC`, `ACTION` or `SRCDOC` (or `srcDoc`) set a link that ran on
  click, or a frame of this origin that ran its script. Names are read in
  any case. (#76)

- Security: a `javascript:` URL from data in an SVG animation
  (`<set attributeName="href" to={url}>`, `<animate values={url}>`, `from`,
  `by`) was written as it is: the animation set it as the link's href, and
  a click ran it. It is left out, as in a link's `href`; an object's `data`
  too. (#75)

- A symlink in `public/` was copied as a link, naming the build machine's
  path: a linked folder's files were sent and a linked file was not, and a
  link to nothing stopped the build with Node's raw error. What a link
  names is copied as files; a link to nothing is fk's error. (#74)

- A file of `public/` whose name starts with a dot (`.env`, `.git/`,
  `.DS_Store`) was copied into the build and sent to anyone who asked: a
  secret left there leaked. They are left out, in `fk dev` too;
  `.well-known/` is still sent. (#73)

- A link to another page's anchor (`/about#team`) landed at the top when
  the route loads lazily, as every page of `routes/` does: the anchor was
  not there yet. It is scrolled to once the page shows. (#72)

- A file the code imports (`import logo from "./logo.svg"`) had Bun's
  relative URL (`./logo-1a2b.svg`): a 404 on any page below the root, and
  outside the deploy base. Every build names it from the site's root, under
  the base, the same in the HTML and the browser's code. (#71)

- With locales and a deploy base (`--base`), `locale()` was the base's
  name while a page rendered: `messages()` was undefined and every page
  failed, with a server and in a static build. (#70)

- With locales, a route importing a stylesheet, a CSS module, an image or
  JSON stopped the build: fk read it as TypeScript, looking for the
  messages the route uses. Only code is read now. (#69)

- A stylesheet the app imports naming a file of `public/` by its absolute
  URL (`url(/img/bg.svg)`) stopped the build with Bun's "Could not resolve",
  and a CSS module so was a 500 in `fk dev`. It stays a URL, under the
  deploy base; one `public/` lacks is a build error naming it. (#68)

- A page the build wrote once (`prerender()`, `fk build --static`) opened
  with a query showed `search()` as the build had it, with no query, after
  hydrating; any page opened with a hash showed `url().hash` empty. The
  router hydrates at the location the HTML was rendered at, then moves to
  the browser's. (#67)

- With sessions in a store, any value of the session cookie was asked of
  the store as an id: with `kvStore()`, one past 512 bytes (KV's largest
  key) was a 1101 on every request. Only an id of fk's shape reaches the
  store now. (#66)

- A page whose HTML was from the build before (a deploy spreading over
  Cloudflare's network, an entry script from the browser's cache) did not
  hydrate: its route's chunk was a 404. It now loads again once, the new
  build's. (#65)

- On a Cloudflare Worker, an upload's file was 3 to 4 copies in memory
  while its form was read: 70 to 90 MB crashed the Worker (1102). It is
  now made from its chunks, one copy. A 413's message names the
  platform's own limit (Cloudflare's 100 MB), not Bun's. (#64)

- After a deploy, a page opened before it showed the error page on a
  navigation to a route whose code changed (the old build's chunk gone:
  a 404). A route's code that fails to load in a navigation now loads
  the page whole, the new build's. (#63)

- `redirect()` to a path with letters past ASCII answered a 500 (`/日本`)
  or sent `é` as one Latin-1 byte, which browsers read as broken UTF-8.
  Its `Location` is now percent-encoded as a browser encodes a link. (#62)

- A link to the page shown got no `aria-current` when its path was written
  another way than the page's (`/tags/c++` and `href()`'s
  `/tags/c%2B%2B`): links now compare decoded segments, as the routes
  match them. (#61)

- `fk build --static` wrote a page whose parameter a URL encodes (`c++`,
  `café`, a space) under the encoded name (`posts/c%2B%2B.html`), which
  a host, decoding the path, never finds: a 404. Files are now named as
  the host looks for them; a `/` in a value is a build error. (#60)

- A path listed by `prerender()` was found only as `href()` writes it:
  asked as a browser writes it (`/tags/c++`, `/tags/a:b`), it was not its
  built file, and with `only: true` it was a 404. The build and the
  server now key static pages, their data and endpoint files by one form
  of the path. (#59)

- A socket's room was its path decoded whole, and `publish()` took its path
  as given: published to the encoded path (as the browser opens it,
  `/chat/caf%C3%A9/socket`) it reached no one, and a room with `%2F` in a
  segment was another socket file's room. Both now use one form: the
  segments as the routes match them. (#58)

- JSX with a letter past ASCII in a tag or attribute name (`<Ñandú />`,
  `data-ü`) was left uncompiled, element and all, for the runtime's
  slower path without live props or animations. Such names now compile.
  (#57)

- `fk build` crashed with an unnamed `RangeError` on a damaged font, one
  whose kerning or `head` pointed past its table's end. Such a font now
  gets no fitted fallback, and damaged kerning is left out of the widths.
  (#56)

- A component or a row's function that returned early on a signal or its
  props (`if (session.value) return <App />`) was decided once, silently:
  it runs once. The compiler now warns, naming the line and the
  expression to write instead (`return session.value ? <App /> : …`); the
  control-flow guide says so. (#55)

- A store kept proxies in its raw data when a value written into it was
  made from its own items: after `state.todos = state.todos.filter(…)`
  every row of a `For` over it was made again (an input lost what was
  typed), and `structuredClone(unwrap(state))` threw after a spread of an
  item. A value written into a store is now raw all the way down. (#54)

- The async guide said a server function's `error()` in a resource
  reaches the `ErrorBoundary` around it and the error page; it is the
  resource's `error` (a `Response`), never thrown. The guide says so, and
  its example reads it. (#53)

- An error thrown in `onMount` passed the `ErrorBoundary` around it (an
  uncaught error, the content left as it was), where an effect's goes to
  it. It goes to the boundary now; with none, it is thrown as before. (#52)

- An app rendered in a shadow root (a web component's) got none of its
  delegated events: `onClick`, `onInput`, `onChange`, `onSubmit`… never
  ran, since `document`'s listener sees an event from inside retargeted to
  the host (and `change`, `submit` not at all). `render`, `hydrate` and a
  `Portal` that mount in a shadow root now delegate there too, each
  listener walking up to its own root. (#51)

- A `/` after a postfix `++` or `--` (`i++ / 2`) was taken for a regex
  when fk read a module (a route's exports, its server functions, the
  split by export), and the rest of its line was not read: a route's
  `load` on that line was not seen. (#50)

- With locales, the root read `Accept-Language`'s weights wrong: `q=0`
  ("not this language") sent a reader to it, and an entry with a space
  before its weight (`pt; q=0.5`, which RFC 9110 allows) or a `Q` was
  never matched. (#49)

- The compiler made a tab in JSX text a space (Babel's rule), where Bun's
  transform, fk's without the compiler, keeps one inside a line: the two
  modes rendered different text, and a `<pre>` lost its tabs. A tab inside
  a line is kept now; lines are trimmed of spaces and tabs where they
  break, as before. (#48)

- `fk build`'s split by export broke on a name that is a string (ES2022:
  `export { a as "a-b" }`, `import { "x-y" as xy } from "./m"`): the
  lists were read with their strings blanked, the import's first quote
  taken for its module, and the names written unquoted. (#47)

- `fk build`'s split by export broke on a destructured export: a key
  (`b` in `export const { b: bee } = obj`) was taken for an export, which
  its part did not have (the build failed), and a pattern cut at a
  default's `=` lost what came after it (`...rest`: no export). The split
  reads the pattern's bindings now. (#46)

- `cookies().set` wrote a `maxAge` or an `expires` that is no time as it
  was (`Max-Age=NaN`, `Expires=Invalid Date`, from an environment variable
  unset), and the browser ignored it: a cookie kept until it closes, with
  no word. It now throws, as for a name, saying what it was given. (#45)

- A `VirtualList` taller than a browser's tallest element (Chromium caps
  one at 33,554,428 px, Firefox at about 17.9M: a million rows of 32 px)
  could not be scrolled to its end. Past 15,000,000 px its content is
  that tall, a scroll position is the same fraction of the list, and the
  rows are placed from there, each as tall as written. (#44)

- A route added while `fk dev` runs, importing a file whose import is
  wrong (a named import the module does not export), left every page a 500
  that no save fixed: Bun's loader keeps a module whose first load failed
  as another's import failed, whatever `require.cache` holds. When a save
  gives the same error again, `fk dev` now loads the code in a process of
  its own, and if it loads there, starts its server again; the last good
  code still serves otherwise. (#43)

- Destructured props were kept live only in `function Name({…})` and
  `const Name = ({…}) =>`: a page's `export default function ({ params })`,
  `export default ({ data }) =>`, `const Item = function ({ n })` and an
  `async` component read them once, with no warning. A class's field or an
  enum's member named as a prop (`n = 5`, `private n: number`, `#n`) was
  taken for an assignment, and the component's props were read once with a
  warning about it. (#42)

- A component's destructured props were rewritten where a name was not a
  read of the prop, and missed where it was: a label of the same name
  (`break n`, `continue n`) and a method or accessor (`{ close() {…} }`,
  `get n()`, a class's method) became `_$p.n`, a syntax error that failed
  the build; a spread (`{ ...style }`, `f(...list)`) was left as written,
  a `ReferenceError` once the component rendered. (#41)

- The i18n guide's Portuguese messages showed "1 item" for no items:
  `Intl.PluralRules("pt")` puts 0 (and 1.5) in `one`, unlike English. The
  guide's `one` now says `${n} item`, and says a form is a category, not a
  number. `plural()`'s `zero`, given, is now an exact 0 in every language
  (it was a category only Arabic, Latvian and a few have: `zero: "No
  items"` never showed in English or Portuguese); a language's own `zero`
  category still takes it. (#40)

- The head's `<title>`, `<meta>` and `<link>` kept what was there when each
  rendered and put it back when it went: right only when they went in the
  reverse order they came. A layout's and its page's meta of one key left
  the layout's in the head once both were gone (a description no page
  renders any more); a title that went while a later one was shown set
  the head's to the one before it, and the later one then brought back
  one that was gone. Each key is now a stack: the latest rendered shown,
  one that goes taken out wherever it is, and with none left the head as
  it was before the first (the page's own, or nothing). (#39)

- A form's list indexes that skip (rows removed in the page, the others
  keeping their names: `items.3.name` alone) gave a 400 ("an index past
  the form's fields"), or a list with holes a schema's array refused. A
  list's indexes are now its items' order, packed: `items.3` and `items.7`
  are `[0]` and `[1]`. A large index is one item, so the guard against a
  huge list is no longer needed. (#38)

- `fk dev` answered a path with an encoded NUL (`/posts/a%00b`) with a
  500 and a stack trace: looking for it in `public/`, `Bun.file` throws on
  a `\0`. Such a path names no file; the routes answer it, as the built
  server does. (#37)

- `pending(fn)` stayed true for good after a call from code that
  redirects: the navigation is in the app, and what stays on screen (a
  layout's sign-out button) kept showing the call as on its way. The
  call's end is now told before the redirect is followed. (#32)

- A server function that returns a `Response` of its own with a body that
  is not JSON (a CSV, a text) made the call reject with a `SyntaxError`,
  and `pending(fn)` stayed true. It now rejects with the `Response`, as
  any other answer that is not its data or an `error()`; its end is told
  whatever comes. (#33)

- A navigation to a hash with a `%` that starts no escape
  (`navigate("/docs#100%")`, a link to it) threw `URIError` after the page
  was shown, and did not scroll. The hash is now the element's id as
  written when it is not valid percent-encoding. (#34)

- A `<pre>`'s or a `<textarea>`'s content that starts with a line feed
  lost it in the browser: the HTML parser drops a line feed right after
  `<pre>`, `<listing>` and `<textarea>`. fk now writes one more before
  such content, on the server (a page without JS posted the text without
  its first line) and in a template (`<pre>&#10;x</pre>`). (#35)

## [0.53.0] - 2026-12-07

`<html lang>` written in the root layout sets the document's language,
and a route's parameter can have an extension after it
(`[slug].json.ts`). Eleven fixes (#21–#31): enumerated attributes,
`<Dynamic>`'s text after hydration, CSS modules in `fk dev`, regular
expressions after `x!` and `i++`, `style` and `defaultValue` on the
server, errors and writes inside effects, the CLI's unknown commands and
taken ports. The docs gained an AI section (`/llms.txt`, every guide as
Markdown). The browser's runtime +0.17 kB gzip (8.12 → 8.29). fk first in
96 of 120 benchmarks, 19 tied, 5 behind (the first run of the signals:
98, 18, 4; both within this machine's noise, near the 5% tie).

### Added

- `<html lang="en" />` written in a component (the root layout) sets the
  document's language: on the server, written on its `<html>` (over the
  `lang` option, and an i18n app's locale); in the browser, live on
  `document.documentElement`, and what was there is back when it goes. A
  language written right to left gets `dir="rtl"` with it. `<html>` with
  children is an error that says fk writes the document. Until now an app
  with one language had no way to set it. The browser's code the same
  for an app that does not write it; the server +0.2 kB gzip.

- A parameter with an extension after it in a route's name:
  `routes/posts/[slug].json.ts` answers `/posts/signals.json` with `slug`
  "signals", `routes/docs/[...path].md.ts` `/docs/a/b.md` with `path`
  "a/b"; ranked before the same parameter without one, so `[slug].tsx`
  beside it keeps every other path. Links, `ParamsOf`, `prerender()`'s
  list and `fk/router`'s `<Route path>` take it too. +0.1 kB gzip in an
  app with `routes/`.

### Changed

- The docs: an AI section, with `/llms.txt`, `/llms-full.txt` and every
  guide as Markdown at its address with `.md` (Copy as Markdown on each
  guide), written by the build from the guides themselves.
- The docs: each page has a description, a canonical URL and a link preview (Open
  Graph, a picture of its own), its `<html lang>`; `/docs` sends the
  reader to `/docs/introduction`, its one URL; the deploy overview's title
  is "Deploy", each host's "Deploy to …".

### Fixed

- A route's name with a `[` that is not a whole parameter
  (`[...path]x.ts`, `post-[slug].tsx`, a folder `[...rest]/` or
  `[id].json/`) was read wrong without a word (`[...path].md.ts` took
  every path under its folder, its parameter undefined). Now `fk dev` and
  `fk build` stop on it, naming the names fk reads.

- `true` or `false` on an enumerated attribute is its word, not `""` or
  nothing: `draggable={true}` is `draggable="true"` (it was `""`, not
  draggable), `aria-hidden={true}` is `aria-hidden="true"` (assistive
  tech read `""` as not hidden), `spellcheck={false}` is
  `spellcheck="false"`; `translate` is `yes`/`no`, `autocorrect` `on`/`off`.
  On the server, in the browser and in a template (`<div draggable>`). A
  boolean attribute (`disabled`, `hidden`) is as before. The browser's
  code +0.1 kB gzip. (#23)

- `<Dynamic component="h1">{title.value}</Dynamic>` rendered on the
  server took over its element but not its text: a change wrote the new
  text before the server's, which stayed (`afterbefore`). Its children are
  now the element's own, as a written `<h1>`'s are. (#22)

- A CSS module imported in `fk dev` was not defined in the browser
  (`ReferenceError: import_x_module is not defined`): Bun's dev server
  drops a CSS module's JavaScript and keeps its stylesheet. fk writes its
  names into the browser's module, the server's, so they match; a class
  added to the module has its name before the component is saved
  again. (#21)

- A non-null assertion or a postfix `++`/`--` before a division (`x! / y`,
  `i++ / 2`) was read by the compiler as the start of a regex: inside a
  template's `${…}` the module broke (`unterminated expression`, or the
  rest of the file left uncompiled). It is a division now. (#24, #27)

- An object `style` with camelCase keys (`style={{ fontSize: "20px" }}`),
  which the browser takes, was written as is by the server
  (`fontSize:20px`): the browser dropped it, and the page was unstyled
  until it hydrated. Its keys are written as CSS names (`font-size`,
  `-webkit-line-clamp`); a key with a `-` (`--x`) as written. (#25)

- `defaultValue` and `defaultChecked` from a spread were written on the
  server as attributes of their own name, which HTML ignores: they are
  `value` and `checked`, as when written in the JSX (a textarea's, its
  text). (#28)

- A memo that threw on an update was thrown at the signal's write, past
  the `try/catch` of the effect reading it (which caught it on its first
  run): the effect gets it now, on every run. An effect that writes a
  signal it read runs again on its first run too, as it did on later
  ones (one that always writes a new value is stopped as an update loop
  at once). The browser's code +0.1 kB gzip. (#26, #29)

- `fk biuld` (a command fk does not have) printed the usage and exited 0:
  a typo in a CI step passed. It is an error naming the command; `fk`,
  `fk help` and `fk --help` print the usage. (#30)

- A port fk dev cannot listen on gave Bun's error with a stack trace, and
  with routes/ or a server entry `fk dev` kept running, serving nothing.
  `--port abc` is an error with the other options; a port in use says so
  and how to give another (`fk dev --port 3001`), and fk dev stops. The
  built server checks `PORT` likewise. (#31)

## [0.52.0] - 2026-12-04

A page loads the exports it imports: `fk build` splits the app's modules
by export, and an import through a barrel goes to the file that has it
(the docs' guides with a diagram −3.6 to −6.0 kB gzip, every other page
the same). A comment between a tag's attributes compiles. fk first in 100
of 120 benchmarks, 15 tied, 5 behind (the benchmark apps' files have one
export each: their JavaScript the same bytes).

### Changed

- `fk build` splits the app's modules by export (Lab: split-by-export): a
  page loads the exports it imports, not every one some page uses (Bun,
  like every bundler, splits shared code by module), and an import through
  an `index.ts` that re-exports a folder goes to the file that has it. A
  module does what its file says: what it runs when imported runs once, as
  before, its state is one, its exports are the file's; a file fk cannot
  read for sure stays whole, and so does one where a part fails Bun's
  parser. Nothing to write or configure; `fk dev` unchanged. The docs'
  guides with a diagram −3.6 to −6.0 kB gzip, every other page the same.

### Fixed

- A comment between a tag's attributes (`// …` or `/* … */`, on a line
  of its own between two props) left the whole element uncompiled, and
  the build failed on it with Bun's parse error. The compiler skips it as
  it skips spaces.

## [0.51.1] - 2026-12-04

The rows v0.51.0 had fk behind, measured again and worked on: a link's
click 14.4 → 4.8 ms (SolidStart 7), a sound file's first sound 18.1 →
0.2 ms (Howler 9.5), a WebSocket connection's memory 11.1 → 9.5 KB
(Nuxt 13). fk first in 100 of 120 benchmarks, 14 tied, 6 behind
(`bench/results/v0.51.1/`).

### Changed

- A link's data asked for ahead of its click (the mouse over it, pressed)
  is read as it arrives, and the click renders the page in its own task:
  click to a post's title styled 14 → 5 ms (CPU 4×, slow 4G; SolidStart 7).
  +85 B gzip in a `routes/` app.
- fk/sound: the reader's first press or key, the setting on, readies the
  audio (the context made and running, the sets' files fetched) for the
  sound its click asks for: a file's first sound 18.1 → 0.3 ms (Howler 10),
  notes' 17.1 → 3.1 ms. +56–59 B gzip.
- WebSockets on Bun: one object per connection (its peer is what Bun keeps
  with it): memory per connection ~11.1 → ~9.8 KB.

### Fixed

- An element from a compiled template is the page's as soon as it is made,
  as one from `createElement` is: a ref reads its resolved URLs (an `<a>`'s
  `pathname` was `""` before it was in the page) and a custom element is
  upgraded before it is in the page. Measured against v0.51.0 alternated
  (tables, control flow, dashboard, startup, router): no difference past
  the noise.

## [0.51.0] - 2026-12-03

Servers outside Bun (Lab: deploy-targets, sockets-anywhere, socket-rooms,
session-stores, after-response): fk/routes knows no platform, and
`fk build --target cloudflare` builds the same app as a Cloudflare Worker,
its sockets' rooms and its sessions in Durable Objects (tested in workerd
and on Cloudflare). `after(fn)` for work past the response, and the Bun
server stops gracefully on SIGTERM. Breaking: fk's own socket types, the
path as the room, `store` as an object, `ws.data` under 1.5 kB. The Bun
server the same size. Every benchmark measured again: fk first in 99 of
120, 11 tied (`bench/results/v0.51.0/`).

### Changed

- WebSockets: `Socket`, `SocketPeer` and `SocketData` are fk's types, not
  Bun's (`open`, `message`, `close`; `ws.send`, `subscribe`, `unsubscribe`,
  `publish`, `close`, `data`); `drain` is gone. A binary message is an
  `ArrayBuffer`.
- The path is the room: a socket's topics are its path's
  (`ws.subscribe("chat")` in `/chat/lobby/socket` never hears
  `/chat/other/socket`'s "chat"), and `publish(path, topic, message)` names
  the room, its path typed against the app's socket files. It returns a
  promise that need not be awaited.
- A router file's `fetch` gets the request only, no Bun server; a router's
  own WebSocket handler (`export { websocket } from "hono/bun"`) is no
  longer taken: fk dev and fk build say to use a socket file instead.
- Sessions: `store` is an object, no longer a string. `sqliteStore(file)`
  from `fk/routes` keeps them in a SQLite file (what `store: "file"` did),
  imported only by an app that uses it; `store: "sessions.sqlite"` is an
  error that names it (Lab: session-stores).
- An upload past 1 MB goes to a temporary file through the platform's disk
  (Bun's, as before); a platform with none keeps it in memory. A test
  fails when the code a built server runs uses a Bun API outside
  src/platform/.
- A connection's `ws.data` is checked in fk dev against 1.5 kB, not 2 kB:
  a Durable Object keeps 2 kB with a connection, its topics' names too.
- The built server's code is a module of its own (src/platform/bun.ts), not
  a template in the CLI: the same server, +174 B (0.2%).

### Added

- `fk build --target cloudflare`: the app as a Cloudflare Worker in dist/
  (worker.js, assets/, wrangler.json), deployed with `wrangler deploy -c
  dist/wrangler.json`. Every feature but Bun's own APIs: Cloudflare serves
  the client's files and public/ (its compression, the hashed files
  immutable through `_headers`), a static page is fetched from the assets
  after its middleware, `after()` runs through `waitUntil`, a socket's room
  is a Durable Object (hibernating, topics in each connection's
  attachment). The worker is named after package.json; the app's
  wrangler.jsonc (bindings, routes, vars) is merged in, fk's keys refused
  there. The build refuses `bun:*` modules, `Bun.*` and `sqliteStore()`
  with the file and the fix, and checks the Worker's size against the
  plans' limits. Tested in workerd through `wrangler dev`
  (`FK_TEST_WRANGLER=1`, on Node), and on Cloudflare: a static page 0–2 ms
  of CPU, a rendered page 1–4 ms once warm. A static page's ETag is made at
  the build (the binding gives none: a 304 with nothing fetched), and a
  build again after a deploy takes the `dist/.wrangler/` wrangler wrote.
- Session stores for Workers: `objectStore()` (a Durable Object per
  session, consistent, deleted when it expires), `d1Store(binding)` and
  `kvStore(binding)`; each kept in memory in fk dev, 0 B in an app that
  does not import it.
- `after(fn)` from `fk/routes`: work that runs once the response is sent,
  whole (a streamed page's last part too), kept alive by the platform.
  Called in a middleware, a load, an endpoint or a server function; its
  locals and cookies to read, an error logged, 0 B in an app that never
  imports it (Lab: after-response).
- The built Bun server stops gracefully on SIGTERM (and Ctrl-C): no new
  connection, the requests being answered and their after() work
  finished, then out; a second signal stops it at once.
- The deploy guide: GitLab Pages (`pages.publish: dist`) and Codeberg
  Pages (a `pages` branch) beside GitHub Pages, for `fk build --static`;
  what a container's SIGTERM does.
- fk dev refuses a socket whose `ws.data` (its params and its middleware's
  locals) is not plain data under 2 kB, with what to keep instead: what a
  Cloudflare Durable Object keeps with a connection.

## [0.50.0] - 2026-12-03

Security: what data reaches is kept from running as code (on… props in any
case, javascript: URLs, markup from a spread, a tag that is no tag name),
and from leaving its place (a form's list, a redirect, a static build's
files, a translation's line breaks); fk dev and sockets refuse other sites;
hreflang links on `locales({ origin })`; no source maps served to the
browser. Fixed: a `<select value>` on both sides, a void element's ref and
animations, aria-current on links made later, a style's text rendered on
the server. No benchmark measured for this release: the latest are
v0.48.0's.

### Security

- `fk build` writes no source map for the browser: each script's `.map`
  was served beside it, with the build machine's paths (its `sources`) and
  the code unminified (the server's code was never in it). The browser's
  scripts no longer ask for one either (`sourceMappingURL`), which a static
  build answered with a 404. The server keeps its own `server.js.map`, for
  its stack traces: it is not served. `fk dev` keeps its inline maps.
- An `on…` prop spread from data in capitals (`ONCLICK`, `Onerror`) is no
  longer an inline handler: HTML names are case-insensitive, and only the
  lowercase spelling was kept out. On the server, in the browser, in head
  tags and on a `VirtualList` (#6).
- A form's field that names a part of a list that is no index
  (`tags.length=4294967295`) is a 400: it set the list's length, and a
  validator looping over it blocked the server (#7).
- `fk messages import` writes a translation's line breaks as `\n`: a text
  with one became a template over two lines, and the next import replaced
  only its first, leaving the rest as code that ran with the app. A message
  written over lines is replaced whole (#8).
- `/<default locale>//evil.com` redirects to `/evil.com`, not to another
  site's `//evil.com` (#9).
- `fk dev` with a server refuses a request whose `Host` is not localhost, a
  name under `.localhost` or an IP address (another site's name pointed at
  this machine, a DNS rebinding), and a WebSocket from another site's page
  (#10).
- A `javascript:` URL from data is left out of `href`, `src`, `action`,
  `formaction` and `xlink:href` (any case, with spaces or control
  characters before it, tabs or line breaks inside), on the server, in the
  browser and in head tags, with a warning in development: a click ran it.
  One written in the JSX itself stays (#11).
- `innerHTML` and an iframe's `srcdoc` from a spread (`{...props}`, an
  object from data) are left out, with a warning in development: they wrote
  their markup as it is. Written on the element they stay, beside a spread
  too (#12).
- A `prerender()` list whose parameters make a `.` or `..` part
  (`{ rest: "../../x" }`, a slug from a CMS) is the build's error, naming
  the item: `fk build --static` wrote its page out of the site's folder.
  And no file of it is written out of that folder whatever its path (#13).
- A route's `socket` refuses a handshake from another site's page (403),
  as an endpoint's write does, before its middleware: it ran with the
  reader's cookies. The file's `origins` let others in (#14).
- A multipart form's every byte counts toward its function's `maxSize`, its
  parts' headers and boundaries too: sent in chunks, empty parts with long
  names got past it, up to Bun's own limit (#15).
- A page's hreflang links no longer take their host from the request
  (`X-Forwarded-Host`, `Host`): a cache kept them for everyone, pointing to
  whatever host one request named. `locales({ origin: "https://acme.com" })`
  makes them full URLs on the site's origin; without it they go from the
  site's root, as a static build's already did (#16).
- A tag from data that is no tag name (`Dynamic`'s `component`, `h()`) is
  an error on the server, as `createElement` throws in the browser: it was
  written into the HTML as it was, attributes and all (#17).
- A form's result on its way back to the page (the `fk-form` cookie) is
  signed with the sessions' secret when there is one (`SESSION_SECRET`, or
  routes/session.ts's): a page on a sibling subdomain could set one that
  `formResult()` read as the function's (#18).
- With locales, a call whose page header (`x-fk-page`, `Referer`) is no
  path nor URL is as one without it, not a 500 (#19).

### Fixed

- A `<select value>` made in the browser selects its option: the compiler
  set the select's value before its options had theirs, so none matched and
  nothing was selected (an option's text was its value until then) (#1).
- A `ref` on a void element (`<input>`, `<img>`…) runs: the compiler
  dropped it (#2).
- `enter` and `leave` on a void element animate it: the compiler dropped
  them too (#3).
- A `<select value>` rendered on the server shows its option from the first
  paint (and posts it without JavaScript): the server wrote `value` as an
  attribute of the select, which HTML does not have, and selected no option;
  it now marks the option with that value (or that text) `selected` (#4).
- A link made after the page's first render (a branch that turns true, a
  menu that opens, a list's) to the current page gets `aria-current="page"`:
  the router read the link's resolved pathname while it still belonged to
  the template it was cloned from, which has no URL, so it was `""` and the
  link never matched; such a link's href is now resolved against the page's
  URL (#5).
- A `<style>`'s text rendered on the server is written as it is: `&`, `<`
  and `>` were escaped, and a browser does not decode them there, so a
  selector such as `a>b` never matched. Only a `</style` in it is written
  `<\/style`, so it cannot end the element (#20).

## [0.49.0] - 2026-12-02

Back and forward put the page where it was at once, with an app's smooth
scrolling too; a font's faces for other scripts at each page's end with a
server of its own too. No benchmark measured for this release: the latest
are v0.48.0's.

### Changed

- A font's faces for other scripts (a Chinese font's slices) at each page's
  end with a server of its own too (no routes/), as with routes/: the
  client's CSS without them, written in the head or past 4 kB gzip linked,
  the Latin face and the fallbacks in it. 0 B for an app without such
  fonts.

### Fixed

- Back and forward put the page where it was at once: with an app's
  `scroll-behavior: smooth` (for its anchors), the browser slid it there
  from the top, ~1 s for a long page. The router holds it instant while the
  browser restores the scroll (a navigation forward already scrolled at
  once). +48 B gzip with the router.

## [0.48.0] - 2026-12-01

Fonts from the app's own `@font-face`, fitted and preloaded, a page's first
paint on slow 4G 560 → 296 ms (a page of Chinese text 820 → 300 ms);
`fk/sound`, a UI's sounds in Web Audio, 1.26 kB gzip; images and large CSS
out of the page's HTML; media properties set as properties; JSX errors at
their own line. Every benchmark measured again (`bench/results/v0.48.0/`):
fk first in 100 of 120 metrics, 12 tied.

### Added

- Fonts from the app's own `@font-face`, nothing new to write: `fk build`
  makes each font a file of its own (`/_fk/font/<family>-<hash>.woff2`,
  kept for good), writes fallbacks fitted to it (a system font of its kind,
  Arial, Times New Roman or Courier New, and their metric twins on Linux,
  plus Roboto for Android; with the font's width, kerning included, ascent
  and descent, read from the file: woff2, woff, ttf, otf) named after it in
  every built stylesheet's font lists, and preloads its regular face in
  each page that uses it (a font split by unicode-range, as a package's: its
  Latin face alone; a Fontsource Inter preloaded 7 files, now 1); `fk build`
  prints each font and its fallbacks. A page with two
  fonts: 60.9 kB → 0.8 kB on the wire, first paint 560 → 296 ms, layout
  shift 0. 0 B for an app without fonts.
- `fk/sound`: a UI's sounds, named once as data (`sounds({ like: { notes:
  "scale" }, land: { notes: "chord" }, sent: file("/sent.mp3") })`), each
  played by calling it (`ui.like()`). Notes of one pentatonic scale, so any
  together sound right; `"chord"` makes one chord of the cues within 100 ms;
  the same cue twice within 60 ms plays once. `soundSetting` (`"off"` as it
  starts, `"on"`, `"system"`: on unless the reader asked for less motion).
  Nothing before the reader's first click or key, nor on the server; the
  audio suspended after 30 s of silence (a sound asked for while a browser
  will not run it again, outside a click, is dropped, not played late). A
  `key` for a set's scale and chords; a timbre of the app's own, written
  as harmonics (`wave: [1, 0, 0, 0.42]`), and an `attack`; a sound of the
  app's own is a function of the Web Audio context. Web Audio, no package:
  1.26 kB gzip (1.46 kB with `file()`), 0 B for an app without it. Against Tone.js as
  Effect's site uses it (62.9 kB): the first sound 15.3 ms against 40.2, a
  call 0.8 ms against 3.5 (Edge, CPU 4×; Web Audio by hand: 15.3, 0.8;
  bench/sound). Rendered offline, no cue clicks or clips. These docs'
  sounds use it, a sound of their own: in F, wood for taps and glass for
  what lands.

### Changed

- A font's faces for other scripts (unicode-range without Latin letters: a
  Chinese font's hundred slices) are a stylesheet at the end of the page's
  body, no longer in its head where they held the first paint back; the
  Latin face and the fallbacks stay in the head (the line's height from the
  start: no shift). A page of Chinese text (Noto Sans SC, Edge, slow 4G):
  first paint 820 → 300 ms, its text in its font as soon as before, CLS 0.
  Choosing the faces by the page's text was measured too (13 µs a page) and
  left out: its head would wait for the whole page (no streaming), for
  ideographs 280 ms sooner. 0 B for an app without such fonts.
- A route file's CSS larger than 4 kB gzip is linked to its file instead of
  written into each page, as an app without `routes/` already had it: a
  font with a hundred `@font-face` slices (Noto Sans SC: 61 kB gzip) went
  into every page's HTML. Measured with a Chinese font (Edge, slow 4G): a
  page's HTML 58.5 → 0.76 kB, the next page's first paint 504 → 216 ms, the
  first visit's 1,024 → 1,100 ms (its stylesheet's round trip). 0 B for an
  app whose CSS is small.

### Fixed

- A media element's `volume`, `playbackRate`, `defaultPlaybackRate`,
  `preservesPitch` and `currentTime` in JSX are set as properties: they
  were attributes HTML does not have (`<audio volume={0.3}>` played at
  volume 1, saying nothing). Typed under those names; `null` gives the
  element's start (volume and rates 1), and `currentTime` is a seek, not
  sought again by `null`. The server writes no attribute for them, nor for
  a spread's `srcObject`. 0 B gzip in the browser.
- An image a stylesheet names, up to 128 kB, was written into the CSS as
  base64 by Bun (a third larger, in a stylesheet that holds the first paint
  back, cached with it only): past 4 kB (Vite's default) it is a file of
  its own (`/_fk/asset/image-<hash>.jpg`, kept for good); a smaller one
  stays, saving a request. A page with a 100 kB background: 516 B of HTML.
- An image (any file) a route's CSS names was not found from a page out of
  the root: the CSS is written in the page, where its relative URL
  (`url(./hero-1a2b.jpg)`, as Bun writes it) is read from the page's
  address (/blog/post asked for /blog/hero-1a2b.jpg, a 404). Its URLs are
  now absolute there, under the deploy base.
- A font an app's CSS named was written into the CSS as base64, and so into
  every page's head (a route's CSS is inlined): each page carried it again,
  uncached.

- An error in a JSX expression names its own line and column, in the
  terminal and in fk dev's overlay: the compiler writes each expression
  where it is in the source (a multi-line JSX's expressions all went on its
  first line, so `{p.data.author.name}` on line 9 was reported on line 5;
  Bun takes no source map from a plugin, so lines and columns are kept
  instead). The first expression on a line is at its column; a later one on
  the same line, on its line. 0 B in a build (spaces and comments the
  minifier drops), compiling about 20 µs more per file.

## [0.47.0] - 2026-11-30

A sitemap from the pages fk knows, endpoints written once at the build, an
error overlay in `fk dev`, and server functions back to their speed. Every
benchmark measured again (`bench/results/v0.47.0/`): fk first in 104 of
111 metrics.

### Added

- An error overlay in `fk dev`: when the server fails (a page's load or
  render, a middleware, a navigation's data, a server function, an
  endpoint, a file saved with an error), the browser shows fk's message, the
  file and line, the code around it and the app's frames, over the page.
  Esc closes it; a save that loads takes it away. Errors in the browser keep
  Bun's overlay. 0 B in a build; on screen 8 ms after a click whose data
  fails, 11 ms after a broken save.

- `sitemap(site, urls?)` and `pages()` from fk/routes: the XML search
  engines read, from the pages fk already knows (each page without
  parameters, each `prerender()` list's path), absolute under the deploy
  base, escaped, each page once per locale with its alternates; an entry a
  path or `{ path, lastmod }`, typed by the app's pages (`"/abuot"` a type
  error, a string built at runtime accepted). A page whose own file asks not to be indexed
  (`<meta name="robots" content="noindex">` in its JSX) or whose load only
  redirects is left out, the same with a server and without; what its file
  does not say (a meta from a layout or a component, a redirect that
  depends) is a static build's error and, with a server, a warning in fk dev
  when it renders the page. A page
  behind a guard is left out: its middleware run once per path as a search
  engine asks (a GET, no cookie), and one that answers keeps it out. 50,000
  URLs in 3.4–4.1 ms (Next's own: 5.4–6.1 ms, `&` unescaped). Paths
  percent-encoded, a lastmod checked as a W3C date, 50 MB at most, gzipped
  by fk's server. In production (bench/sitemap), fk first against Next.js
  and Nuxt in all four cases: 50,000 URLs on each request 44 req/s (Next.js
  40, Nuxt 8), built once 524 (96, 403). 0 B in the browser, +987 B gzip
  for a server that uses it (its alternates' code only with routes/i18n.ts,
  its errors in full in fk dev and in a build, short in a server).
- An endpoint written once: `export const paths = prerender()` in it, and
  `fk build` runs its GET per path and the server sends the file with the
  headers it answered, after its middleware, with an ETag; `{ only: true }`
  as for a page. `fk build --static` writes every endpoint's GET as a file at
  its path (`routes/sitemap.xml.ts`: `sitemap.xml`): feeds, sitemaps and
  JSON for a site with no server. `prerender()`'s list typed by an
  endpoint's key. 0 B for an app without one.

### Fixed

- Server functions answer at their speed again: v0.46.0 read every call's
  body through its stream (to count it against `maxSize`), which halved
  them (23,554 → 11,123 calls a second; Nuxt's API route 21,035). A body
  whose size is declared and within the limit (a browser's call) is now
  read at once, without touching `request.body` (reading it made a stream
  the JSON was then read through); only a body sent in chunks is counted as
  it comes. 24,397 calls a second (Nuxt 23,434), p99 5.33 ms (6.81).
- `fk dev` no longer stays down when a route file is added with an error:
  it starts with the error on every page, and the save that fixes it serves
  the app (before, it had to be started again by hand).
- `fk build --static` builds again into the folder it built (refused since
  0.46.0: "has files fk build did not write").

### Changed

- fk/animate's presets parse their keyframes and timing once, each element
  getting a copy (`new KeyframeEffect(parsed)`), not an `element.animate()`
  that parses them again: 1,000 rows leaving start in 209 ms instead of
  vanilla's 251 (was equal to it), their longest frame 211 ms against 236,
  CPU 4×. `slide`, whose keyframes are each element's height, as before.
  +66 B gzip for an app that animates.

## [0.46.0] - 2026-11-27

Server functions with a schema, a `{ data, error }` result and files; a
site with no server, for GitHub Pages and any static host; Tailwind and
any Bun plugin. No benchmark measured for this release: the latest are
v0.45.0's.

### Added

- Server functions take a schema: `server(schema, fn)` (Zod, Valibot,
  ArkType or any Standard Schema; fk adds no package) checks the input
  before `fn` runs, `fn` getting the schema's output, typed by it; a call
  that does not match gets `{ error: { issues }, status: 422 }`, each issue
  with its message and path. A form posted to it becomes the schema's
  object by four rules (dots nested, `[]` or repeated a list, empty absent,
  the rest as sent): one function for a form without JavaScript, an
  `onSubmit` and any form library. 0 B in the browser.
- Files in a server function's call: a `File` or `Blob` anywhere in its
  arguments goes as it is (multipart), the function getting it in its
  place. A form's body is read as it comes: a file past 1 MB on disk while
  it arrives, deleted once the call has answered (a 100 MB upload: ~27 MB
  of memory, not 222 MB). A limit per function, `server(fn, { maxSize })`,
  10 MB by default: a larger body a 413 naming the function and the option.
- `progress(fn)`: how much of a call's body has gone up, as a signal
  (`{ loaded, total }`), sent by XMLHttpRequest only for a function a page
  watches.
- `error(body, status, { headers })`: a `retry-after` with a 503.
- `fk dev` and `fk build` say when a `<form method="post">` has a file
  input and no `enctype` (the browser would send the file's name only).
- A site with no server: `fk build --static` writes the app as a folder any
  static host serves (GitHub Pages, Netlify, S3): every page a file
  (`docs/x.html`; a page with parameters, its `prerender()` list), each
  route's data the file a navigation asks for, the error page as
  `404.html`, `.nojekyll` for GitHub Pages' Jekyll. What needs a server
  (server functions, endpoints, WebSockets, sessions, a guard) stops the
  build, naming it; headers the app sets are a warning. A load's
  `redirect()` is a file that sends the reader on (opened, or followed from
  a link in the app). The docs, 56 pages and a redirect,
  in ~310 ms.
- `--base /repo/` (fk build, with `--static` or a server): the path the
  site is served under. Every absolute URL the app writes gets it, in the
  JSX (at compile time) or set later, the head's `<link>` too; `href()`,
  `navigate()`, `redirect()` and server functions' calls too. 0 B for an
  app without a base.
- Tailwind, and any Bun plugin: `fk build` and `fk dev` run the plugins in
  the app's `bunfig.toml` (`[serve.static] plugins`, Bun's place for them,
  as Tailwind's docs show: `["bun-plugin-tailwind"]`) after fk's own. CSS
  importing Tailwind with no plugin to make its classes (the page unstyled,
  nothing said) stops `fk build` and warns in `fk dev`, saying what to
  add; a plugin not installed, or not a plugin, is the build's error. With
  `index.html` and its own `bunfig.toml`, `fk dev` warns when `fk/plugin`
  is not listed (Tailwind's alone left JSX uncompiled).

### Changed

- `href` is imported from `fk/router` only (with `navigate`, `params`,
  `match`): `fk/routes` exported the same function too, and the docs
  imported it from each.
- The CLI prints its usage only for a command written wrong (an unknown
  option, a value missing); a folder, a file, a config or a build that
  stops fk says what it expected, what it found and the fix, without 40
  lines of usage after it. `cookies()`, `session()`, `locals()` called
  outside a request, a static page that redirects and a `prerender()` list
  that is no array say the fix too.
- A server function's call resolves `{ data }`, or `{ error, status }` for
  an `error()` it returned or threw, typed by those it returns: no
  try/catch for what it expects (`const { data, error } = await like(slug)`).
  A bug (500), the network and any other Response reject, as before; a
  redirect still navigates. Called on the server (a load), the same.
  `formResult()` and the call give one shape. +146 B gzip for a page that
  calls one (the result and files in a call).
- A resource fetching a server function (`resource(() => slug, countLikes)`)
  holds the call's data, and an `error()` the function gives is the
  resource's error (a Response with its status and body: ErrorBoundary and
  the error page read it), as before the call resolved `{ data, error }`.
  +10 B for an app with a resource; +119 B for a page that calls a server
  function (see the Lab: a resource fetching a server function).
- A navigation asks for a route's data at a path of its own
  (`/posts/x/__fk/2.json`), not with a header: fk's server answers it, a
  static host finds a file there, a CDN can keep it by URL. +88 B gzip for
  an app with routes/; the server's throughput the same (a page 9,244/s
  against 9,130, a data request 25,834/s against 26,277: noise).

### Fixed

- A navigation scrolled the new page with the app's `scroll-behavior`: with
  `smooth` (common, for anchors), the page appeared where the old one was
  and slid up during its view transition. The router scrolls at once now,
  as a page load does; a link within the page keeps its smooth scroll.
- Under `fk dev` opened by the machine's IP (a phone on the network), every
  cookie went out `Secure` over plain HTTP and the browser dropped it: a
  sign-in, a session, a form's result lost without a word. Under `fk dev`,
  plain HTTP is local; HTTPS (or a proxy saying so) still `Secure`;
  production unchanged.
- `fk dev` fetched the page's shell again for each navigation's data, since
  the data is asked for by path.
- `enter` and `leave` through the JSX runtime (a module not compiled) were
  set as attributes (`leave="[object Object]"`): in development, a warning
  naming the element and the fix; 0 B in production.
- A layout's data was asked for again on every navigation in its folder
  under a router's base (a locale's prefix): its key was the path with the
  base in one place, without in another (+76 B gzip).
- Under a locale's prefix, the server did not mark the link to the page
  shown (`aria-current`): the router got the URL without the prefix.
- A static page's hreflang links named `http://localhost` (the build's
  host): written from the site's root.
- A context's value was read once, when its provider rendered:
  `<Theme value={theme.value}>` kept the first theme, unlike every other
  JSX expression. Its readers now follow it (+41 B gzip for an app that
  uses `context()`).
- A route's exports were found in its whole text, strings too: a guide
  showing `export const paths = prerender()` in a code sample was taken
  for a static route. The scanner reads the code only. And one
  `prerender()` exported by two routes (re-exported) gave both the first
  one's paths: each route gets its own.
- In `fk dev`, a page whose browser code read one of fk's own variables (a
  `<script>` going through the JSX runtime, an app with locales) threw
  `process is not defined` as it hydrated: Bun's dev server takes no
  `define`. The plugin writes them into fk's modules for the browser, as
  `fk build` does.

## [0.45.0] - 2026-11-24

A built server without the features an app does not use; internationalized
pages nearly as fast as without locales.

### Changed

- The built server carries sessions only for an app with routes/session.ts
  or a `session()` call, and WebSocket handshakes only for an app with a
  `socket` or a router's `websocket`: a one-page app's `dist/server.js`
  60.8 → 55.6 kB (gzip 22.6 → 20.5). Without routes/session.ts, `session()`
  opens its cookie at its first call; nothing to change in an app.
- With locales, a page answers −4.9% against an app without them on the
  default locale and −5.9% under another's prefix (was −21.8% and −21.4%),
  with the `locale` cookie a browser keeps; a first visit −10.7% / −18.0%
  (was −27% / −36%). The hreflang links built from the URL's text and
  escaped only when needed, the `locale` cookie read alone, a request's
  cookies parsed once.
- `format.number` and `format.date` with the same options object as the
  last call (a constant, a loop) cost what `Intl` costs: 483 → 257 ns.

## [0.44.0] - 2026-11-24

Environment variables, page transitions, element animations, sessions,
WebSockets and internationalization; an app using none of them +6 B gzip
(+67 B with routes/).

### Added

- Environment variables: `process.env`, as in any Bun program. On the server
  every variable is read when it runs; in the browser only
  `process.env.PUBLIC_NAME`, which `fk build` and `fk dev` write into the
  bundle (and into the built server, so a page and its hydration agree; a
  variable not set is `undefined`). Any other read by code that reaches the
  browser is a build error naming the variable, its file and line, and the
  fix; so are `process.env` read whole, `import.meta.env` and `Bun.env`.
  Nothing in any bundle (0 B).
- Page transitions: with `@view-transition { navigation: auto; }` in the
  app's CSS (the platform's rule for a page load's view transitions), each
  navigation's new page shows in `document.startViewTransition`, once its
  code and data have loaded, the scroll with it; a query or hash change
  shows at once. Found in the app's CSS (imported, or in `public/`) by `fk
  build` and `fk dev`; the docs site has it: ~120 B
  gzip for an app with the rule, +35 B for router apps without it. A
  transition between pages with other layouts around them has the type
  `layout`, for `:active-view-transition-type(layout)` in the CSS (~65 B
  more, only for an app whose CSS reads it).
- Internationalization, `fk/i18n`: `routes/i18n.ts` (`locales({ default, others,
  timeZone })`) puts each other locale's pages under its prefix (`/pt/…`),
  kept by links, `href()` and `navigate()`; `messages()` is the page's
  locale's `messages/<locale>.ts` (one export per message; a page gets the
  ones it and its imports read, in its locale only), typed by the default's, the build
  comparing every locale's with it (a key or parameters missing or added:
  an error naming them); `plural()` (Intl.PluralRules), `format.number` and
  `format.date` (Intl, cached, in the app's time zone), `locale()` and
  `alternate(locale)` typed by the locales routes/i18n.ts names (another
  name a type error); a link to another locale's page loads it whole, with
  its messages, `hreflang` on it or not. The root sends a reader to their
  language (their last one, or Accept-Language); the default's prefix
  redirects; hreflang links, `<html lang>` and, for a language written
  right to left, `dir="rtl"` on every page. `fallback` (`{ "pt-PT":
  "pt-BR" }`): a variant's file holds only what differs, the rest from the
  chain. `prerender()` writes each page once per locale. `fk messages
  export` writes each locale's messages as flat JSON for translators
  (`translations/<locale>.json`), `fk messages import <file>` writes their
  texts back with the default's parameters (a message with logic listed,
  to edit in its file). A page sends 466 B gzip for its translations,
  against 4,284 B for Paraglide and 15,432 B for next-intl (500 messages,
  `bench/i18n/size.ts`); an app without it +15 B gzip.
- Sessions: `session()` in fk/routes (`.value`, `.set(data, { maxAge })`,
  `.clear()`), read before a request's middleware, loads, handlers and
  server functions run, written as it answers: nothing to commit;
  `.update(fields)` changes some, keeping the others. By default the data
  in an AES-GCM encrypted cookie (`SESSION_SECRET`; in development one per
  run, in production none is an error naming it, as the built server starts
  when routes/session.ts keeps the data in the cookie), HttpOnly,
  SameSite=Lax, 7 days renewed while in use (past half its lifetime,
  `rolling`), a new seal at each `set`. `routes/session.ts`
  (`export default sessions<Data>({ … })`, optional) sets the secret (several
  to rotate), the lifetime, the cookie's name and domain, a store (a SQLite
  file, or the app's own `{ get, set, delete }`: sessions ended at once, no
  size limit, no secret needed) and a `data` function checking what is read;
  its type is every `session()`'s, through `.fk/routes.d.ts`. No dependency,
  nothing in the browser; ~1 µs to open a session.
- Element animations: `enter` and `leave` on an element take a function
  that animates it: a preset of the new `fk/animate` (`fade`, `fly`,
  `scale`, `slide`; options, played backwards as `leave`, none for reduced
  motion) or any library's call; fk runs `enter` once the element is in the
  page (not when hydrating) and keeps an element written with `leave`, marked
  `data-leaving`, until what it returns (or its CSS animations) ends. `leave` alone: its CSS
  animates it (`[data-leaving]`; the enter is `@starting-style`). Only what
  fk removes itself leaves (a branch, a list's row), and a page change waits
  for none. Costs: `leave` ~250 B gzip, `enter` ~40 B, presets ~80 B each
  (the first ~190 B); an app without them +9 B, its lists as fast (A/B).
  1,000 rows leave as fast as by hand (`bench/browser/animate.ts`).
- WebSockets: a route file exporting `socket` (Bun's handler: `open`,
  `message`, `close`, `drain`) takes connections at its path, after its
  folder's middleware; `ws.data` has the params and the locals, typed by
  `Socket<"/key">`. `publish(topic, message)` from `fk/routes` is Bun's
  `server.publish`, for loads, endpoints and server functions. A router
  file's `fetch` gets Bun's server as its second argument and its exported
  `websocket` gets its connections' events (Hono's `hono/bun`, unchanged);
  one that upgrades without it is an error naming the export. A socket's
  path asked without a handshake answers 426. 0 B in the browser; a server
  without a socket has no WebSocket handler.

### Fixed

- A route file with a `load` had `process.env.NODE_ENV` written into the
  browser's bundle from the shell that ran `fk build`, not `"production"`:
  `"development"` when the shell had none set, so its development-only code
  shipped. The transpiler that drops the `load` replaced it before the
  build's define; it now leaves it to the build.

## [0.43.0] - 2026-11-23

Each page with only its own CSS; the next page's fetched with its code and
data.

### Changed

- With `routes/`, no page gets the CSS of the others: each route file's CSS
  is a file of its own, fetched with the page's code and data when a link
  to it is pointed at or followed, and applied as the page shows (the
  styled blog's home: 4.9 → 1.8 kB of CSS, gzip; Next.js 1.8). The file
  with the whole app's CSS after the page is gone. The router's code for it
  (+260 B gzip) only in apps with CSS; +40 B in the others.

## [0.42.0] - 2026-11-22

The API held to GUIDELINES.md: one way to redirect on the server, only the
documented names importable, errors that say the fix. Bundles the same.

### Changed

- **Breaking:** a `<Navigate>` rendered on the server of a `routes/` app is
  a 500 whose message names the `throw redirect(…)` to write in the page's
  load, as a `<Status>` there already was: a page redirects on the server
  from its load only (GUIDELINES, rule 1). In the browser it still redirects
  after a change on the page, and a server of one's own still gets it
  through the Router's `onRedirect`.
- **Breaking:** `fk`, `fk/router` and `fk/routes` export their documented
  API only. The compiler's helpers (`$tpl`, `$if`…), `h` and `Fragment`
  moved to `fk/internal`; `FkElement` and `FkTemplate` are types in `fk`;
  the server's functions (`pageResponse`, `FileRouter`, `fnResponse`…) to
  `fk/internal/routes`; `parse`, `segments`, `matchPattern`, `specific`
  and `linkRoute` left `fk/router`, and the CLI's `serverFiles` left
  `fk/plugin`; `fk/fn`, `fk/hot` and `fk/server-dom` are `fk/internal/fn`, `fk/internal/hot` and `fk/internal/server-dom`.
  None of them is API. Bundles the same (the table app byte-identical
  before the messages below).
- Runtime errors say what fk expected, what it found and how to fix it: a
  lazy module without a default export, a memo assigned, a template the
  HTML parser restructures, a region hydration cannot close, two copies of
  fk. The full message in development, a short one in production (the
  table app 8,045 → 8,039 B gzip).

## [0.41.2] - 2026-11-22

User effects and `Dynamic` lighter, a `lazy` error fixed. Every benchmark
measured again (`bench/results/v0.41.2/`): fk first in 76 of 90.

### Changed

- A user effect (`effect()`) marked by a write goes straight to the queue
  run after the DOM, not through the DOM's queue first: selection in 10k
  rows (a memo and an effect per row) −9%, now ahead of Preact.
- `Dynamic` given a signal as is (`component={view}`) reads it without a
  memo over it: 600 → 407 B per slot, mount 13.3 → 11.6 ms for 1,000 slots
  (CPU 4×), switch −7%.

### Fixed

- A lazy component whose load failed, or whose instance threw, with no
  ErrorBoundary around it, left its other instances empty and its Suspense
  on the fallback (since 0.41.1): they arrive, and the first error is thrown
  after them.

## [0.41.1] - 2026-11-22

Faster `lazy` and router links, the API the same. Every benchmark measured
again (`bench/results/40bb8a6/`): fk first in 76 of 90.

### Changed

- A lazy component's waiting instances hold their place with one empty
  text and no effect, which its content replaces when it arrives: lazy
  mount 17.7 → 13.2 ms for 1,000 rows (CPU 4×; Solid 14.6), unmount −18%.
- The router compares a link by the path its anchor resolved (no URL
  parsed per link, per navigation), and watches only a link whose `href`
  may change: navigation to a post 11.3 → 10.7 ms.

## [0.41.0] - 2026-11-22

One way to write each thing, by the rules in GUIDELINES.md: HTML's names,
plain JavaScript for branches and lists, and one naming scheme. Every
benchmark measured again (`bench/results/v0.41.0/`): fk first in 74 of 90.

### Breaking

- `class` takes a string or an object of classes written in place
  (`class={{ active: on.value }}`); `className`, `classList` and `htmlFor`
  on an element are build errors naming `class` or `for`.
- DOM events are `onX` only (`onClick`, `onFocus`): fk delegates the ones
  that bubble and attaches the others. `on:name` is for an app's own
  events; `on:click` and the like are build errors naming `onClick`.
- Contexts are one object: `const Theme = context("light")`,
  `<Theme value="dark">`, `Theme.value` (were `createContext`,
  `<Ctx.Provider>`, `useContext`).
- `Show` is removed: a ternary or `&&` in JSX keeps its branch the same
  way (`{user.value ? <Profile /> : <SignIn />}`), and an fk app is always
  compiled. `access` and `isSignal` are no longer exported: with the
  compiler every prop is the live value, so an app has nothing to read
  through or tell apart. The JSX runtime stays for what the compiler leaves
  as written (`<html>`, `<script>`, JSX in `node_modules`); `FK_COMPILE=0`
  is a switch for fk's own tests, not an app mode.
- `Index` is removed from the public API: `<For by="index">` is the list by
  position (a row's item is a signal, its position a number; a row keeps
  its elements while the value there changes). The compiler writes it as
  the same code `<Index>` was (same output, same bundle, measured at the
  same speed), so `For` keeps one question, how rows match items: by the
  item (the default), a key (`by={(r) => r.id}`) or the position
  (`by="index"`).
- `<A>` is removed: a link is an `<a href>`. A page's key with its
  parameters goes through `href("/posts/[slug]", { params: { slug } })`,
  which now adds the router's base (once: `navigate(href(…))` keeps one).
  The router gives the link to the current page `aria-current="page"`, on
  each navigation and in the HTML rendered on the server; a section reads
  `match("/posts", false)` in its `class` (was `<A end>` / `activeClass`).
  A link outside the Router is its real URL, with the base written out.
  Router apps are 316 B gzip smaller.
- Renamed, without `create`/`use`: `createRoot` → `root`, `getOwner` →
  `owner`, `runWithOwner` → `withOwner`, `useParams` → `params`,
  `useLocation` → `url`, `useSearch` → `search`, `useNavigating` →
  `navigating`, `useMatch` → `match`, `useLayoutData` → `layoutData`.
- JSX is typed per tag: each element's attributes from the DOM, under
  HTML's names (`maxlength`, `readonly`, `tabindex`); a misspelled or
  another tag's attribute is a type error. `JSX.Element` is `FkTemplate |
  FkElement`, not `any`. An unknown `onX` is a type error (an app's own
  events are `on:name`).

### Added

- A component that returns a ternary or `&&` is live:
  `const Gate = () => (session.value ? <App /> : <Login />)`, a `return
  cond ? <A /> : <B />` in a component (or a route's page), and a `return`
  in a block-bodied arrow inside JSX keep their branch like any JSX child.
  Before, the condition was read once.
- `p.items.map(…)` in a component whose props are `p` is compiled to a
  `For` too, as `props.items` and destructured props already were.
- In development, JSX that skipped the compiler (a test without the
  preload) says so once: its live reads would be read once.
- A link whose `href` changes on the same page is marked again at once
  (`aria-current`).
- An app without the router gets no link code: `fk build` sees it has no
  `routes/` folder and no import of fk/router or fk/routes (the plugin's
  `links` option; development always marks links).
- The docs say plainly that fk runs on Bun only (its dev server, builds and
  production server are Bun's): the Lab's "fk outside Bun" study is decided
  that way.

- `{todos.value.map((t) => <Todo todo={t} />)}` over something live (a
  `.value`, or props) is compiled to a `For`: rows are kept and moved, not
  made again on each change (appending one row to 1,000: 0.48 → 0.03 ms).
  A `.map` over a fixed array stays as written.
- `Children` (what JSX can show), `CustomEvents` (typing `on:name` events)
  and `JSX` are exported from `fk`.

### Fixed

- A ternary in a `.map` row (or any branch inside a list) no longer makes
  hydration re-create the row: the server build rewrites branches as the
  browser's does, so both find a region there.

### Changed

- A ternary or `&&` with JSX in a branch (`{user.value ? <Profile /> :
  <SignIn />}`, `{n.value && <Badge />}`) keeps its branch while the
  condition stays truthy or falsy, as `Show` did: before, the branch was made
  again each time something the condition read changed, and components in
  it lost their state. The compiler writes it as `$if` (0 B for apps
  without one); on the server it renders as before.
- The same for one returned by an arrow function inside JSX
  (`users.map((u) => (u.online.value ? <Online /> : <Offline />))`, a
  `For` row (by key or by index), a `Match` row, an `ErrorBoundary`'s
  fallback, a `VirtualList` row). In a `map`, a change to one item made
  every row again; in a row callback, the condition was read once and the
  branch never switched.

- Smaller bundles (−2.2% gzip over the benchmarks' apps): compiled
  templates are declared once on the module's first line and their HTML is
  shorter (unquoted values, no closing tags at the end); the check for a
  restructured template and the hydration mismatch messages are left out
  of production builds.

## [0.40.0] - 2026-11-21

Error pages: `error.tsx` in a `routes/` folder shows what fails below it,
inside the layouts around it, with the status the load gave, the same on
the first visit and in a navigation; an app without one carries none of
its code. A page's status comes from its load alone, and `fk dev` says
when a page calls a server function while rendering. A link's data is
asked for when the mouse stays over it: click to the post's title styled
on slow 4G 77 → 17 ms. Fixed: a failed navigation showed its route before
its code, a layout's children stopped following the route after a reset,
a hydrated title came back. Every benchmark measured again
(`bench/results/v0.40.0/`): fk first in 76 of 90.

### Added

- Error pages: `error.tsx` in a `routes/` folder shows what fails below it,
  in the place of what failed, inside the layouts around it, with the
  response's status: a load's `throw error(body, 404)`, an `Error` (a 500,
  its message in the server's log only), a path no page takes (a 404). The
  same on the first visit (rendered by the server, hydrated with it) and in
  a navigation; the next navigation renders the page there. The nearest
  shows it; a layout whose load failed, or behind the middleware that
  refused the request, is not rendered (the error page above shows it, the
  layout's data never reaches the page). Its props: `status`, and `body`,
  what `error()` was given (`ErrorProps<{ message: string }>`). An app
  without one carries none of its code; with one, ~0.6 kB gzip.
- `fk dev` says once which server function a page called while rendering
  on the server, not from its load: the page's own data belongs in the
  load (fetched before the click, no loading state on a navigation).

### Changed

- One way to fail a page: a load's `error()` (or a middleware's, for a
  page) is no longer sent as its JSON when the page is opened; the nearest
  error page shows it, else a plain page with the status. In a navigation
  it no longer goes to an `ErrorBoundary` around the app. A `<Status>` in
  `routes/` answers 500 with a message that says to give the status from
  the load (`<Status>` is for a server of one's own). A path outside a
  `prerender(…, { only: true })` list is the error page's 404.
- `routes/[...rest].tsx` is a page like any other (a 200): a path no page
  takes is the error page's 404.
- A link's data (fk/routes) is asked for when the mouse stays over it (65
  ms; one passing over asks for nothing), not only when it is pressed:
  pressed alone, the data left ~100 ms before the click, under a round trip
  on a slow network. The styled blog on slow 4G, with the mouse, click to
  the post's title styled: 77 → 16 ms (SolidStart 6, Nuxt 41, SvelteKit
  215). An answer is taken by a click within 3 s of being asked for, else
  asked again; dropped when the pointer is released. A touch asks at the
  press, as before; the focus loads the code alone. +89 B gzip.

### Fixed

- A navigation whose data failed showed its route before the route's code
  had loaded (the page threw reading it): the route now waits for both. The
  router's own load of a clicked link left the failure unhandled (an
  "Uncaught (in promise)" in the console).
- A layout's `children` stopped following the route after an
  `ErrorBoundary` around them was reset (what first showed them went with
  the fallback): they are made again.
- A page's server-rendered `<title>` came back when its page went (the
  title it found on hydrating was its own): none is.

## [0.39.0] - 2026-11-20

Styles: CSS modules and global CSS imported from code, applied with a
server. Each page's head has its own CSS and its layouts', the whole app's
stylesheet follows the page; on a slow 4G network the styled blog paints
first in 208 ms (Nuxt 236, Next.js 380). Pages rendered per request are
gzipped past a packet, their shared start compressed once per route, and
name in their head the scripts they run, fetched side by side. Fixed: a
page inside a layout showed twice once hydrated, in every routes/ app with
a layout. Every benchmark measured again (`bench/results/v0.39.0/`): fk
first in 76 of 89.

### Added

- CSS imported from code is applied with a server (`routes/` or a server
  entry): CSS modules (`import s from "./card.module.css"`, `s.card` a
  class unique to the file, `composes` and `:global` as Bun bundles them)
  and global CSS (`import "./global.css"` in a layout). With `routes/`,
  built, each page's head has its own CSS and its layouts' (`<style>`:
  no round trip before the first paint), and the whole app's CSS follows
  the page as one file, immutable and compressed (a navigation never
  waits for CSS; the cascade the same whatever page came first); static
  pages too. A server of its own: the client's CSS written in the page
  when small (4 kB gzip at most), else linked. In `fk dev`, Bun's dev
  server's link tags, updated in place on a save (8 ms, no reload).
  The blog of `bench/meta/css.ts` on a slow 4G network: first paint 208
  ms (Nuxt 236, Next.js 380, SvelteKit 580, SolidStart 672). A CSS module
  run unbundled (fk dev's server, tests, `fk/ssr-plugin`) gets the names a
  bundle gives it, so the server's markup and the browser's match.
  `renderToResponse` takes `styles` (the stylesheets to link; default, the
  CLI's). `fk-env.d.ts` declares `*.module.css` and `*.css`. 0 B in the
  browser's bundle.
- Pages rendered per request are gzipped by `fk build`'s server (level 1,
  past a packet: 1,400 bytes; a smaller page is one packet either way): a
  page rendered whole in one call, its start shared by every request (the
  head, its CSS) compressed once per route and the rest per request (a
  page of 13 kB: 2.5 kB, ~14 µs); a streamed one part by part (its shell
  not held back). A page whose render waits for nothing is now sent whole
  rather than streamed.
- Each page built by `fk build` names in its head the scripts it runs
  (`<link rel="preload" as="script">`: the client's and the chunks it
  imports, and with `routes/` its layouts' and its own): fetched side by
  side, not each after the one importing it, and before a streamed page
  ends. The blog on a slow 4G network: its last script at 444 ms instead
  of 803. Not a `modulepreload`: it compiles each script as it arrives,
  on a fast network before the first paint (8 ms later at CPU 4×).

### Removed

- The warning about CSS imported from code with a server (it is applied
  now), and the plugin's `warnCss` option.

### Fixed

- A page inside a layout (fk/routes) showed twice once hydrated: the
  layout's slot took over the server's nodes at the layout's start, not
  where the layout puts its children, and the page was created again there.
  Every routes/ app with a layout had it since layouts were added; the
  server's nodes are now taken over in place.
- A test of `pending()` read the signal once without the compiler
  (`disabled={busy.value}`): it failed with `FK_COMPILE=0`.

## [0.38.0] - 2026-11-20

Static pages: `export const paths = prerender(…)` in a page's file, and
`fk build` writes it with its loads' data, compressed; fk's server sends it
after the page's middleware (its guards and headers hold), with an ETag,
twice the requests per second of rendering it. `pending(fn)` tells whether
a server function's call is on its way, from code or a form the browser
posts. A load that failed now fails its page even when the page does not
read its data. Every benchmark measured again (`bench/results/v0.38.0/`):
fk first in 74 of 85, the API route back to 41,685 GETs per second.

### Added

- `pending(fn)` (fk/routes): whether a call to a server function is on its
  way, as a signal (`<button disabled={busy.value}>`): true from the call,
  or from the submit of a form whose action is the function's (the browser
  posts it), to its answer; several calls at once until the last ends,
  another function's not counted, a failed network ending it, false again
  when the back button brings the page back. +26 B gzip on a page that
  calls a server function (its call's start told to the page).
- `prerender()` (fk/routes): static pages. `export const paths =
  prerender()` in a page's route file, or with the list of its parameters
  (`prerender<"/posts/[slug]">(() => …)`, typed by the file's key and
  checked by the build), and `fk build` renders each path as a request
  would (its middleware, its loads, its resources) and writes its HTML and
  its loads' data into `dist/static/`, compressed (brotli and gzip: a page
  of 19 kB is 0.9 kB on the wire), about 0.6 ms a page (1,000 pages of 300
  items in 0.68 s); the build's summary lists each route's pages and their
  size, as written and in brotli. Pages render 16 at a time, each load run
  once (1,000 pages whose load waits 5 ms: 0.55 s). fk's server sends the
  file after the
  page's middleware, so guards and `onResponse` headers hold as for a
  rendered page, with an ETag (a 304 when the browser has it), and a
  navigation reads the data as written: 10,456
  requests per second against 5,084 rendering a page of 300 items. A path
  outside the list is rendered on each request (`{ only: true }`: a 404);
  `fk dev` renders every page and says once which path is outside a list. A
  page behind a guard (a middleware that answers with no user), a page or a
  load that does not answer 200, or a list that does not fit the route is a
  build error, and `prerender()` exported under another name than `paths` is
  warned about. The browser's bundle is the same; nothing renews a page
  before the next build.

### Fixed

- A page whose load failed answered 200 when its component did not read its
  data: a load's `error({…}, 404)` or `redirect()` was lost, and an `Error`
  rendered the page. On the server the load's failure is now the page's,
  read or not: its Response is the answer, an Error the nearest
  ErrorBoundary's.

## [0.37.0] - 2026-11-19

Server functions: `server(fn)` runs on the server and is called from the
browser as written, typed end to end, a form's action without JavaScript;
`cookies()` reads and sets them, `formResult(fn)` gives the page what the
function answered (a form's errors, without JavaScript too). A security
review of the whole library, eight fixes. Every benchmark measured again
(`bench/results/v0.37.0/`, server functions' four metrics new): fk first in
71 of 85; 25,343 calls per second against Nuxt's 22,562, and 417 B gzip for
the page that calls one (Nuxt 29, Next.js 219). The machine was slower in
this run for every framework (v0.36.0 measured on it gives 37,000 to 39,000
API GETs per second, where it had given 44,491; a GET costs the same 3 µs
in both).

### Added

- Server functions: `const like = server(async (slug: string) => …)` from
  `fk/routes`, at a module's top level (any module, several per module,
  imported from anywhere). Called in the browser as written, typed end to
  end; the browser's build keeps none of its code nor what only it imports,
  and calls it over the network (`POST /__fk/fn/<id>`, the id its file and
  name). The middleware of its file's folder runs first: `locals()` gives
  what it returned (`locals<"/admin">()`, typed by it; the build checks the
  folder). A call from another site gets 403, the arguments and the result
  are JSON, a Response thrown or returned is the answer (a redirect followed
  in the app), and nothing is cached nor run again after it. A `server(`
  anywhere else is a build error with its file and line, and so is `server`
  used another way (a variable holding it, `import * as`): its code would
  reach the browser. A last check by Bun's parser refuses a browser's module
  that still uses it. Called on the server (a load, an endpoint), a server
  function gives what the browser would (its result through JSON, a
  Response it returns thrown), and `locals()` there is the request's.
- `cookies()` (fk/routes): in a middleware, a load, an endpoint or a server
  function, `get` reads the request's cookies and `set`/`delete` put them on
  its answer (a server function's, a form's 303, a page's), HttpOnly,
  `SameSite=Lax`, `Path=/` and Secure (but on localhost) unless told
  otherwise. A set once a streamed page's answer has gone is an error, not
  a cookie lost. A form's action
  (`<form method="post" action={subscribe.url}>`, its FormData the
  argument) works without JavaScript: the page shown again after it (a 303),
  or the redirect it gave. A folder with parameters gives them to its
  middleware from the page the call comes from. With a server of one's own,
  `renderToResponse` answers the calls. 417 B gzip for the
  page that calls one, 0 B for an app without; 25,343 calls/s against Nuxt's
  22,562 (an API route), SvelteKit 7,388, SolidStart 5,622, Next.js 1,395
  (`bench/meta/fn.ts`, new).
- `formResult(fn)` (fk/routes): what a server function last gave the page,
  as a signal: `{ data }`, `{ error, status }` (an `error()`, typed by those
  it returns), or undefined. A form posted without JavaScript gets it back
  with its 303, in a cookie for that page alone (HttpOnly, a minute at
  most) read and deleted when the page renders, and sent with the page for
  its hydration: a refresh posts nothing again. More than a browser keeps
  in a cookie (4 kB) is an error that says so, not a result dropped.
  Called from code on the page, it is what that call gave. ~50 B gzip on a
  page that calls a server function, ~20 B on the router; the rest only in
  a page that uses it.

### Changed

- `PageProps` and `useLayoutData`/`DataOf` type a load's data as the browser
  gets it, JSON: a `Date` is a `string` (it was typed a `Date`, and was a
  string after a navigation). `parent()`, on the server, still gives the
  load's own value.
- fk's plugin looks for server functions in the app's `.ts` modules, not in
  fk's own when fk is not an installed package (a build of the benchmark's
  blog 88 → 60 ms; v0.36.0's, without server functions, 55).

### Security

- A build's server showed Bun's development error page for a failure unless
  `NODE_ENV=production` was set where it ran: the stack, the files' paths
  and their code around the line, to anyone. `dist/server.js` now answers a
  bare 500 whatever the environment says.
- `navigate()` with a `javascript:` or `data:` URL (a `?next=` from a user,
  a load's `redirect()` followed in a navigation, a server function's) ran
  it as the page's code: on the server the same redirect is a `Location`
  the browser refuses, in the browser it was `location.assign`. Only
  `http(s)` leaves the app now; anything else goes nowhere.
- A form posted without JavaScript from a page at `//evil.test/…` (a path
  the site answers) was sent back with `Location: //evil.test/…`, another
  site: an open redirect behind a link that starts with the site's own
  host. The page's path is now kept with one slash.
- `cookies().set` refuses a `path` or a `domain` with a `;` or a control
  character: one built from a request added attributes of its own (a
  `Domain`, `SameSite=None`).
- Cookies are `Secure` by the host the browser asked for, not the request's
  own URL: behind a proxy on the same machine (`http://localhost:3000`)
  they were set without it. `X-Forwarded-Host`, `Host`, or
  `X-Forwarded-Proto: https` says it is no local request.
- `fk dev` asks itself for the client's script tags, not the host the
  request names: with `--host`, a request with another `Host` made it fetch
  that host and put its answer's scripts in the next page.
- A server function's id is its file's path from the app, through a link
  too, and never the machine's path for a file outside it; a folder whose
  name only starts as the app's is not taken for it.
- A page rendered with a form's result (what its user typed) is
  `Cache-Control: no-store`, whatever the page or an `onResponse` set: no
  shared cache keeps it for another visitor.

## [0.36.0] - 2026-11-17

A save in `fk dev` with a server loads again only the app's own modules, in
place of `bun --hot`: the server answers with it in 56 ms (SvelteKit 63) and
the browser shows a saved component in 7 ms (SvelteKit 20). Every benchmark
measured again (`bench/results/v0.36.0/`): fk first in 73 of 81, the save
answered by the development server and the mount of a `lazy` now fk's. The
browser's bundles are v0.35.0's.

### Changed

- `fk dev` with a server loads again only the app's modules on a save (its
  files, and those it imports from outside its folder), not its packages nor
  fk, in place of `bun --hot`, which evaluated every module again: a save
  answered by the server 67 → 56 ms (SvelteKit 63), the browser's hot
  update 18 → 7 ms (SvelteKit 20), `bench/dev`. A module with an error
  leaves the last good code serving until it is fixed.

## [0.35.0] - 2026-11-17

Middleware after the route: `onResponse(fn)` sets a cookie or a header on
the answer, times the request, or replaces an error with another response.
The docs' guides in the order an app is learned (Core, Data, Routes, Without
routes/, Tools, Going further), with a page of their own for middleware.
The browser's bundles are v0.34.0's; the benchmarks are v0.34.0's
(`bench/results/v0.34.0/`), the server's requests per second measured the
same against it.

### Added

- `onResponse(fn)` in a middleware: `fn` runs on the way out with the
  request's answer, the innermost middleware's first, for its pages, their
  navigation's data and its endpoints: set a cookie or a header on it (a
  redirect's too; fk hands a copy whose headers can change), time the
  request, or return a Response to replace it. When the route threw, `fn`
  gets a 500 and the error, which goes on unless a Response is returned.
  Server only: the browser's bundle the same; requests per second the same
  (A/B: home 9,977 and 10,200/s before, 10,666 and 9,777/s after; API GET
  39,778 and 42,739/s before, 40,623 and 40,378/s after).

## [0.34.0] - 2026-11-17

Middleware per folder: `routes/**/middleware.ts` runs before the pages, the
navigation's data and the endpoints under it, and passes typed `locals`
down. Two security fixes: a navigation's data request answers only a file
that renders its path, and an object spread from data writes no bad
attribute name nor a string as an event handler. A Security guide says what
fk escapes and what it leaves to the app (`javascript:` URLs among them).
Every benchmark measured again (`bench/results/v0.34.0/`): fk comes first in
72 of 81 metrics; the table with the CPU 4× slower is fk's again in every
operation.

### Added

- Middleware: `middleware.ts` in a folder of `routes/` (a reserved name,
  server only) runs before every request under it: its pages, their
  navigation's data and its endpoints (a mounted router too), the
  outermost first, each once per request. A Response it throws or returns
  is the answer (a redirect: a 302, or the router goes there); an object it
  returns is the `locals` of every load, endpoint and middleware below,
  typed from the files (`MiddlewareArgs<key>`, `LocalsOf<key>`). A file
  beside a guarded folder and named as it (`routes/admin.tsx`), which the
  folder's middleware does not cover, is reported. The browser's bundle of
  a file-routing app +10 B gzip; the server's requests per second the same
  (measured: home 10,841 → 11,307/s, API GET 39,541 → 39,515/s).

### Security

- A navigation's data request (`x-fk-data`) ran the load of any route file
  it named, whatever the path: the data of `/admin/secrets` could be asked
  for from `/`, its load run with another path's parameters. It now answers
  only a file that renders the path (its page or a layout around it), 404
  otherwise. A layout's load still does not guard the pages under it (as in
  Remix and SvelteKit): the docs now say so, and show `parent()` for a page
  that needs the layout's check.
- An object from data spread on an element (`<div {...props}>`) could run
  code. On the server, a key that is no attribute name
  (`x" onfocus="…`, `a><img onerror=…>`) was written into the HTML as it
  was; it is now left out (named in a warning in development), in head
  tags too. In the browser, an event prop that is not a function
  (`onclick: "alert(1)"`) became an inline handler; it is now ignored,
  with a warning in development. The browser's bundle is the same size.
  `test/security.test.tsx` gathers these cases with the escaping of text,
  attribute values, the head and the page's data script.

## [0.33.0] - 2026-11-16

A layout's data below it: `parent(key)` in a page's load and
`useLayoutData(key)` in its components, typed by the layout's load, which
runs once per request. CSS imported from code with a server is warned about
instead of dropped silently. Every benchmark measured again
(`bench/results/v0.33.0/`): fk comes first in 64 of 81 metrics; Solid's table
measured faster than ever this run, while fk's is v0.32.0's code and times.

### Changed

- fk's own code has no `any` left but its public props (`children`,
  `fallback`, an element's attributes, `JSX.Element`): unknown values are
  `unknown`, any component `(props: never) => unknown`, expandos and
  proxies typed. The bundles are the same code (compared with names
  normalized: the table app, the router, the blog's client and server).

### Added

- `parent("/posts/layout")` in a load (`LoadArgs`): a layout's data in a
  page's or a nested layout's load, typed by that layout's load, which runs
  once per request (shared with the layout's own data, across render passes
  and in a navigation's data request); a redirect it gives is followed by
  the page too; a key that is no layout above the route throws, naming the
  ones that are. Server only: the browser's bundle +33 B.
- `useLayoutData("/posts/layout")` (fk/routes): a layout's data in any
  component of a page under it, by the layout file's key, as a signal of
  what its load returned (the same data, no second request). Typed by that
  load (`DataOf<key>` gives it for any route file); a key that is no
  layout is a type error, and a layout that is not around the component
  throws, naming the ones that are.

- With a server (`routes/` or a server entry), `fk dev` and `fk build` warn
  about a CSS file imported from code (`import "./page.css"`), once per
  file: the page links no CSS from the client's bundle, so it was not
  applied, silently. The warning names the file and says to put it in
  `public/` and link it from a layout. A single-page app (`index.html`)
  is unchanged: Bun links what its code imports.

## [0.32.3] - 2026-11-15

A fix for `fk build`, which emptied its `--outdir` without looking
(`--outdir .` deleted the app): upgrade. Its files are now compressed at
build time (brotli and gzip), a first visit downloading less than half.

### Fixed

- `fk build` (with a server or `routes/`) emptied its `--outdir` without
  looking: `--outdir .` deleted the whole app, `routes` or `public` their
  files. It now empties only a new or empty folder or one it built
  (`server.js`, `client/`), and refuses a folder inside `public/` (copied
  into the build: the build crashed) or `routes/` (its files would be
  routes), saying what it found.
- The size `fk build` prints took the gzip copies it had made by a path
  they never matched, and compressed every file again.

### Added

- `fk build` compresses the client's text files (scripts, styles, svg,
  json…) with brotli and gzip once, at build time, and its
  server sends the copy the browser accepts (`Content-Encoding`,
  `Vary: accept-encoding`; `public/`'s files with an ETag per encoding). The
  blog's home, first visit: 37.6 → 16.5 kB over the network, loaded in
  583 ms instead of 684 on a slow mobile network (1.6 Mbps, 150 ms; CPU
  4×; gzip: browsers ask for brotli over HTTPS only). The build takes
  ~16 ms more (35 → 51 ms for the blog: compressed in parallel, while the
  server builds).

## [0.32.2] - 2026-11-15

`fk build`'s files are cached by the browser: every built file is named by
its content and sent as immutable, `public/` is revalidated with an `ETag`.
A second visit downloads no JavaScript. Pages and data are still never
cached.

### Added

- `fk build`'s server sends the built files (all named by their content,
  the client's entry too: `client-k0jt0544.js`) with
  `Cache-Control: public, max-age=31536000, immutable`, and `public/`'s
  with `no-cache` and an `ETag`, answering 304 when the browser's matches.
  A second visit of the blog's home downloads 1.5 kB instead of 37 kB (the
  HTML alone) and loads in 33.9 ms instead of 41.7 (CPU 4×). Pages and data
  are not cached.

## [0.32.1] - 2026-11-15

A security fix for `fk dev`, which served files outside `public/` for an
encoded `../` (upgrade if you run it with `--host`). A click on a link
starts its route's loading sooner (the navigation to a post, 11.1 → 10.2 ms),
and the server and the browser match routes with one matcher.

### Fixed

- `fk dev` served files outside `public/` for a path with an encoded `../`
  (`/%2e%2e%2fserver.tsx` gave the server's source; with `--host`, to the
  network): the path is checked once decoded. A path that is not valid
  percent-encoding (`/a%zz`) answered 500; it names no file, and the page
  answers. `fk build`'s server was not affected (it serves a list of files).

### Changed

- A click on a link starts its route's loading before the history entry is
  written, with the data asked for before the code, which is imported once:
  the navigation to a post in `bench/meta` goes from 11.1 to 10.2 ms (CPU 4×).
- `fk/routes` matches paths with `fk/router`'s matcher: the server (pages,
  data, endpoints) and the browser rank routes by one rule; file routing is
  91 B smaller.

## [0.32.0] - 2026-11-14

One way to write a route: `[id]` and `[...rest]` in `fk/router` as in route
files, and a key's parameters always in `params` (breaking: `:id`, `*rest`
and `href(key, params)` are gone). A link's data is asked for when it is
pressed, never kept from a hover. Every benchmark measured again
(`bench/results/v0.32.0/`): fk comes first in 71 of 81 metrics.

### Changed

- One way to write a parameter: `<Route path="/users/[id]">` and a final
  `[...rest]`, as route files are named, in `fk/router` too (it took `:id`
  and `*rest`); `useParams<"/users/[id]">()` and `useMatch` read the same.
  A bare `*` route is `/[...rest]`.
- A key's parameters always go in `params`: `href(key, { params })` and
  `redirect(key, { params })`, as `navigate`, `api` and `<A params>` take
  them (they were the second argument).

### Fixed

- The pointer over a link loaded the route's data too and kept it until the
  route showed: a click minutes later showed that old data, with no request.
  The pointer over a link now loads the route's code only; pressing it asks
  for the data (about 100 ms ahead of the click), and an answer no click uses
  is dropped when the pointer is released.
- A link to another host with the page's scheme (`<A href="//cdn.example.com">`)
  was a type error: it is a URL, accepted as `https://…` is.
- A `<Navigate>` rendered on the server answered a 302 with the full URL in
  `Location`; it is the path now, as `redirect()` gives.

## [0.31.0] - 2026-11-14

Typed routes: a file renamed, a parameter changed or what an endpoint
returns changed is a type error at every link, navigation, load and call
that uses it. Redirects and errors are plain Responses. Every benchmark
measured again (`bench/results/v0.31.0/`): fk comes first in 71 of 81
metrics.

### Added

- Event props are typed: `onClick`, `onKeyDown` and the other camel-case
  names, `onkeydown`-like ones and `on:name` give their event, with the
  element as `currentTarget` (`onInput={(e) => e.currentTarget.value}`, an
  `InputEvent`). A handler with no type on its event was an implicit `any`,
  an error in a strict project. Types only.
- `useParams<"/posts/[slug]">()` types a component's parameters from its
  route file's key (an unknown key: `never`), and `<Navigate href params>`
  takes a page's key, as `<A>` does.
- `bun run typecheck` checks the docs too (built first, for their routes'
  types).
- Typed routes. Each file in `routes/` has a key, its path without the
  extension (`"/posts/[slug]"`); `fk dev` and `fk build` write the files'
  types into `.fk/routes.d.ts`, brought in by `fk-env.d.ts` (written next to
  `routes/`, to commit). `LoadArgs<"/posts/[slug]">` and
  `HandlerArgs<key>` type the parameters, `PageProps<typeof load>` the
  page's; `<A href="/posts/[slug]" params={{ slug }}>`, `navigate(key, {
  params })` and `href(key, params)` are checked against the pages (a path
  too, against their patterns); `fk/api` (`api.get(key, { params })`, 0.39
  kB gzip, its own entry point) gives the endpoint's Response, typed per
  status from what the handler returns. A file renamed, a parameter changed
  or a return changed is a type error at every place that uses it. Without
  the types, any key is accepted. `fk/router` +79 B gzip (a key's
  parameters filled); the core the same.
- `redirect(to)` (a 302) and `error(body, status)` (`Response.json` with a
  status, its body typed for the caller when returned) in `fk/routes`: a
  Response a load or an endpoint throws or returns is the answer. In a
  navigation, a load's redirect takes the router there, and another status
  goes to the nearest `ErrorBoundary` as the Response.

### Fixed

- A page whose `load` is async and that reads its data at once
  (`<h1>{p.data.title}</h1>`, no `data ?` guard) answered 500: the server's
  first pass, made to find what the page loads, rendered it before the data
  and failed. A pass that still waits for data may now fail: the page
  renders again once the data is there (in a streamed `Suspense`, its
  fallback meanwhile); only an error with nothing left to wait for fails it.
- With file routing, a `<Navigate>` rendered on the server did nothing: the
  page was sent, and the browser went away once hydrated. It is now a 302.
- A route's `load` that failed on the server rendered the page without its
  data, answered 200, and logged nothing; one that failed later (a rejected
  promise) also ran again on each of the render's passes, up to 10 times. The
  page now fails: the server answers 500 with the error in its log, and in
  the browser the nearest `ErrorBoundary` gets it. On the server, any
  resource whose load failed starts failed on the next pass instead of
  loading again (+47 B gzip for apps using `resource`).

## [0.30.0] - 2026-11-13

API routes. Every benchmark measured again (`bench/results/v0.30.0/`): fk
comes first in 72 of 81 metrics, API routes included.

### Added

- API routes in `fk/routes`: a file with no default export that exports
  `GET`, `POST`, `PUT`, `PATCH` or `DELETE` answers its path, with what
  `load` gets; it returns a `Response`, or data sent as JSON. 405 with
  `Allow` for other methods, `HEAD` from `GET`, `OPTIONS` answered; a write
  from another site's `Origin` gets 403 unless the file lists it
  (`export const origins`). A catch-all that exports `fetch` mounts a router
  (Hono's `app.fetch`): every request under its path, unchanged, while a
  more specific file answers its own. Never in the browser's bundle, and
  nothing in it for apps without them. Measured against the others' API
  routes in production (`bench/meta/api.ts`): `GET` 39,453 requests per
  second (SolidStart 24,607, Nuxt 20,860, SvelteKit 10,787, Next.js 1,787;
  Bun alone 52,933), `POST` 32,479 (SolidStart 22,104, Nuxt 19,942).

### Changed

- `fk build`'s server lists its static files once at start instead of
  asking the disk on every request.

## [0.29.3] - 2026-11-13

Every benchmark measured again (`bench/results/v0.29.3/`): fk comes first in
65 of 76 metrics (64 in v0.29.0); the runtime is v0.29.0's.

### Changed

- `bun run bench` runs `bench/core/` (fk against Solid, Preact,
  alien-signals and Vue) instead of the old fk-only `bench/reactive.ts`.
  Scripts that `bench/all.sh` and `bench/core/` replaced are gone, and the
  benchmarks' outputs are no longer in git.

## [0.29.2] - 2026-11-13

### Fixed

- `fk dev <folder>` with no `routes/` in the folder said `Cannot find
  module`: it now says so, and names a `pages/` folder found there.

## [0.29.1] - 2026-11-12

### Fixed

- `fk dev` and `fk build` with nothing to run (no `routes/`, no
  `index.html`, or a missing entry) said `Cannot find module …/index.html`:
  they now say what they look for, and name a `pages/` or `src/pages/` folder
  found instead of `routes/`.
- An app type-checked with `bun init`'s `tsconfig.json` got two errors in
  fk's sources (`noImplicitOverride`): fk is now checked with those options.

## [0.29.0] - 2026-11-12

`fk/virtual`: a list that renders only the rows in view, from a fixed pool
of rows. 100,000 rows mounted in 11.7 ms and scrolled at 268 µs per row step
(Solid with TanStack Virtual: 22.7 ms and 963 µs), in 6.2 kB of JavaScript
for the page (17.7). Every benchmark measured again without the browser's
back/forward cache: fk comes first in 64 of 76 metrics.

### Added

- `fk/virtual`: `<VirtualList each rowHeight height?>` renders only the rows
  in view and `overscan` (3) around them, from a fixed pool of rows:
  scrolling moves rows and changes what they show, it creates none. Rows
  have one height; without `height` the element's own is measured (and
  again when it changes). `item` and `index` are signals; `each` takes an
  array, a signal or a store array; other props go to the scrolling element.
  Rendered on the server and hydrated. 100,000 rows (CPU 4x): mounted in
  11.7 ms and scrolled at 268 µs per row step, against 22.7 ms and 963 µs
  for Solid with TanStack Virtual; 6.2 kB of JavaScript for the page (17.7).
  Its own entry point: apps that do not import it carry none of it.

### Fixed

- A memo's `peek()` returned its last value without bringing it up to date
  (or `undefined` before its first read): it now computes it as `.value`
  does. Hydrating, a memo shown next to other content (`<p><b>n</b> {m}</p>`,
  compiled) that nothing had read yet was taken for an empty text: a
  mismatch, and its updates added text instead of replacing it.
- Benchmarks: the browser keeps no back/forward cache. A page left for
  `about:blank` went into it, and loading its URL again then painted ~55 ms
  later; only pages that can be cached paid for it (Next.js sends
  `Cache-Control: no-store`). fk's first paint in production is 40 ms (was
  84; SolidStart 48, Next.js 60). Every benchmark measured again: fk comes
  first in 64 of 76 metrics (60 of 72 before; the 4 new are fk/virtual's).

## [0.28.0] - 2026-11-11

Hot components: a saved component updates in place in `fk dev`, the page
keeps its state, in 12 ms (SvelteKit 20, Next.js 117). Benchmarks against
Next.js, SvelteKit, Nuxt and SolidStart in production: 11,587 requests per
second (SvelteKit 4,946, Next.js 596) and 13.5 kB of JavaScript for a page
(Next.js 136); fk comes first in 60 of 72 metrics.

### Added

- Hot components in `fk dev` (every mode: a page, `server.tsx`, `routes/`):
  a saved component's instances render its new code in place, the rest of
  the page stays and signals and stores made outside it keep their values;
  no reload. 12 ms from the save to the page updated in the browser, against
  SvelteKit 20, Nuxt 23, SolidStart 67 and Next.js 117 ms
  (`bench/dev/hmr.ts`). Nothing in production (a development-only branch).

- Benchmarks in production against Next.js, SvelteKit, Nuxt and SolidStart
  (`bench/meta/run.ts`): the same blog built and served by Bun; requests per
  second (fk 11,587, SvelteKit 4,946, Next.js 596), latency, server memory,
  JavaScript per page (13.5 kB; Next.js 136), script time, first paint and a
  navigation in the browser. `bash bench/all.sh` runs every benchmark of the
  repository against every framework and `bench/collect.ts` gathers them for
  the docs' Benchmarks page, rewritten: every result, grouped, with fk's
  place in each (first in 60 of 72).

### Changed

- `fk dev` with a server (`server.tsx`, `routes/`) runs it with `bun --hot`:
  its modules load again in the same process on a save, instead of the
  server starting again and the page reloading (a save answered with the new
  page in 66 ms, was 141). A route's `load` changed: the page loads its
  routes' data again and keeps its state. The client is bundled by Bun's dev
  server (with its hot module replacement): its script tags go into each
  page. A route added or removed still starts the server again.
- `fk dev` with a server: a stylesheet in `public/` is loaded again in place
  when saved; another file there reloads the page.
- The package's `sideEffects` lists `src/index.ts` (was `false`): with
  `false`, Bun's dev server sent fk's index again with an importer's update,
  and the page reloaded.

### Fixed

- `fk dev` with a server: once the client's code changed, pages named the
  bundle Bun had built at the start, and Bun's client reloaded the page over
  and over. Each page now names the bundle as it is.
- Hydration: an element a component makes itself (fk/router's `<A>`) with
  elements inside, at the root of a list's row, left the next row looking for
  its nodes inside it (a mismatch, then "The new child element contains the
  parent"). The Lab's index page broke on it, in production too.
- `fk dev` with a server: the file watcher, made once, kept the code of fk
  dev it started with; it now runs the latest (a stylesheet in `public/`
  was not loaded again on a server started before that change).

## [0.27.0] - 2026-11-11

File-based routing: a `routes/` folder is the app, `load` runs on the
server only and its data goes with the page and with each navigation. The
same app is no bigger than with fk/router by hand; `fk dev` starts in 108 ms
and builds in 31 ms against 1.3–4.4 s for Next.js, SvelteKit, Nuxt and
SolidStart.

### Added

- File-based routing (`fk/routes`): a `routes/` folder is the app, with
  nothing to configure (`fk dev`, `fk build`). Each file is a page
  (`[slug]`, `[...rest]`), `layout.tsx` (a reserved name) its folder's
  layout, and `export const load` runs on the server only (dropped from the
  browser's build with what only it imports): its result is the page's
  `data`, sent with the page, fetched for a navigation (the page left stays
  until the next one's data and code are there; one request per route and
  visit). The same app is no bigger than with fk/router by hand (9,357
  against 9,400 B gzip); a page request takes 0.27 ms; the dev server
  starts in 108 ms and builds in 31 ms (Next.js, SvelteKit, Nuxt and
  SolidStart: 1.3–3.3 s and 1.3–4.4 s).

### Changed

- A resource with a reactive source loads only when the source's value
  changes, as documented (a re-run for something else it read loaded again).
- fk/router: a component's `preload(path)` gets the URL it is loaded for,
  and `ready(path)` tells whether it is (for routes whose data depends on
  the URL); `lazy` ignores both.

## [0.26.0] - 2026-11-10

Server rendering with nothing to configure: `fk dev server.tsx` (the page
reloads on each save) and `fk build server.tsx` (`bun dist/server.js`). A
lazy component that arrives after the page hydrated takes over the server's
nodes in place. `example-ssr/`, a blog rendered on the server, and the
examples styled with the Trigger.dark palette. Apps that do not hydrate:
+2 B gzip.

### Added

- `fk dev server.tsx` and `fk build server.tsx`: server rendering with
  nothing to configure. The server entry's default export is the request
  handler (`renderToResponse`, which finds the client's script by itself),
  its client is `client.tsx` next to it; `public/` is served. In
  development, a save starts the server again (~150 ms) and reloads the
  page; the build makes `dist/server.js` (`bun dist/server.js`) and
  `dist/client/`.
- A lazy component whose module arrives after the page hydrated takes over
  the server's nodes in place, instead of creating them again (what the user
  did there stays). +2 B gzip for apps that do not hydrate.
- `example-ssr/`: a blog rendered on the server and hydrated (router, posts
  streamed in, a head per page, a 404), and both examples styled with the
  Trigger.dark palette.

## [0.25.0] - 2026-11-10

The document's head from anywhere (plain `<title>`, `<meta>` and `<link>`),
`renderToResponse` with `<Status>`, complete pages for search engines'
crawlers, and hydration mismatches reported in development. Hydration is as
fast as in v0.23.0 (the checks are for development only); the table and
control benchmarks are the same speed as v0.24.0 (A/B, CPU 4x); apps that
do not hydrate are +24 B gzip.

### Added

- The document's head from anywhere: `<title>`, `<meta>` and `<link>`
  written in a component go to the head, on the server and in the browser,
  one per key (the latest rendered wins, the one before is back when it
  goes), live, taken over when hydrating. Nothing to import; an app carries
  only the tags it writes (`<title>` +111 B gzip, `<meta>`/`<link>` +386 B).
- `<Status code={404} />` and `renderToResponse(() => <App />, { request,
  client })` (fk/server): the whole document (head included) as a Response
  with that status, streamed, and whole at once for search engines'
  crawlers so their head and content are complete; a streamed Suspense's
  head tags reach the head with its content. `hydrate(() => <App />)`
  defaults to `#app`.
- Hydration mismatches are reported in development (what was expected, what
  was found, where) and the browser's is used: text set, elements created,
  what the server wrote and the browser does not render removed. In a
  production build, hydration trusts the server's markup and checks nothing
  (hydration as fast as in v0.23.0). +24 B gzip for apps that do not
  hydrate.

## [0.24.0] - 2026-11-10

Streaming. `renderToStream` (fk/server) sends the page at once, each
Suspense's content when its data loads, and the page hydrates when the
stream ends. The whole 1,000-row page streamed in 0.39 ms against 1.67–2.87
for Vue, Solid and React. Apps that do not use resources with Suspense are
unchanged; those that do are +89 B gzip.

### Added

- Streaming: `renderToStream(() => <App />, { prefix, suffix })` from
  `fk/server` sends the page as soon as what it loads outside any Suspense
  has loaded (a boundary still waiting shows its fallback), then each
  boundary's content when its loads end, put in place by a small script;
  once the stream ends, `hydrate()` takes the page over as usual. The whole
  1,000-row page streamed: 0.39 ms against 1.67–2.87 for Vue, Solid and
  React. Resources are known by their Suspense boundary, not their order:
  +89 B gzip for apps with a resource and a Suspense.

## [0.23.0] - 2026-11-10

Server rendering and hydration. `renderToString` (fk/server) writes the page
with the same components, each template compiled to a string; `hydrate()`
takes over the server's nodes in the browser. Against Solid, Svelte, Vue and
React (a page of 1,000 rows): the fastest server render (0.24 ms against
0.31–1.65) and the fastest hydration (19.9 ms against 41.6–87.2, CPU 4x).
The table and control benchmarks are the same speed as v0.22.0 (A/B, CPU
4x); apps that do not hydrate are +88 B gzip (8,088 → 8,176 B).

### Added

- Server rendering: `renderToString(() => <App />)` from `fk/server`, and
  `hydrate(() => <App />, container)` in the browser, which takes over the
  server's nodes (none is created again). Templates are compiled to strings
  for the server (the plugin's `ssr` option, `fk/ssr-plugin` as a Bun
  preload); resources load on the server and the browser starts with their
  values; lazy components, Suspense, the router (`<Router url>`), stores
  and every control flow component render on both sides. Against Solid,
  Svelte, Vue and React (1,000 rows): fk renders on the server in 0.24 ms
  against 0.31–1.65, and hydrates in 19.9 ms against 41.6–87.2 (CPU 4x).
  Apps that do not hydrate: +88 B gzip, the same speed (A/B).

## [0.22.0] - 2026-11-10

Router DX: the query string as a signal, typed parameters, lazy routes that
keep the page on screen while they load, and links that start loading them
on hover. Lazy components mount 6.6% faster, and `Dynamic`, `Switch`,
`Portal` and lazy components unmount 9–19% faster (A/B, CPU 4x). The table
benchmark is the same speed as v0.21.0 (A/B, CPU 4x); its app is +85 B gzip
(8,003 → 8,088 B). The control benchmark now times its operations on a page
no forced GC went through: fk's dynamic switch is a tie with Solid's there
(13.7 against 13.6 ms), which the GC had made look 30% behind.

### Added

- `fk/router`: `useSearch()` (the query string as a signal, keys typed with
  `useSearch<"tab" | "q">()`) and `setSearch(values, options?)`, which
  changes some keys and keeps the others.
- `fk/router`: typed parameters. `useParams<"/users/:id">()` is
  `{ id: string }`, and `useMatch("/posts/:slug")` infers its parameters
  from the pattern (`PathParams<P>` is exported).
- `fk/router`: `useNavigating()`, true while a navigation waits for a lazy
  route.
- `fk/router`: a link to a lazy route starts loading it when the pointer gets
  over it or it gets the focus (plain `<a>` links too).

### Changed

- Lazy components mount 6.6% faster and unmount 14.6% faster; `Dynamic`,
  `Switch` and `Portal` unmount 9–19% faster (`bench/browser/control.ts`,
  CPU 4x, A/B). A region that was empty keeps its empty text when content
  arrives, and clearing a range with only a few text nodes around it is
  one `textContent` write. +87 B gzip.
- `fk/router`: going to a lazy route that has not loaded keeps the page it
  leaves on screen until it has, instead of showing the `Suspense` fallback
  (the first page of the app still shows it). A load that fails shows the
  route, which throws to the `ErrorBoundary`. Navigation speed is the same
  (`bench/browser/router.ts`, CPU 4x, two interleaved runs); +298 B gzip.

## [0.21.0] - 2026-11-07

`fk/router`, and regions without a marker node. Against @solidjs/router,
vue-router and react-router (`bench/browser/router.ts`, CPU 4x), fk
navigates 2–4× faster, at 7.07 kB gzip for the whole app against
15.9–80.4 kB; apps that do not import the router carry none of it. Rows of
`Dynamic` and `Switch` are one node instead of two. The table benchmark is
the same speed as v0.20.1 (A/B, CPU 4x); the signals app is +191 B gzip
(7,858 → 8,049 B).

### Added

- `fk/router`, its own entry point (apps that do not import it carry none
  of it): `<Router base?>` with `<Route path component>` (`:param`,
  `*splat`, nested routes as layouts that stay mounted), the most specific
  route winning whatever the order; plain `<a href>` links navigate without
  a page load; `navigate()`, `<Navigate>`, `<A>` (base, active class,
  `aria-current`), `useParams()`, `useLocation()`, `useMatch()`. Ready for
  the server: `<Router url>` renders a URL with a state of its own, without
  touching `window`, and `<Navigate>` calls `onRedirect`. Against
  @solidjs/router, vue-router and react-router (`bench/browser/router.ts`,
  CPU 4x, 100 navigations): page changes 253 ms against 1,091–1,246 ms,
  parameter changes 120 ms against 268–430 ms; ~1.5 kB gzip, `<A>` ~0.4 kB.

### Changed

- Regions (a `<Show>`, a `<Switch>`, a `<Dynamic>`, a ternary) have no
  marker node: a region keeps where its content ends as it keeps where it
  begins, and an empty text node holds its place only while it shows
  nothing. 1,000 rows of `Dynamic` or `Switch` are 2,000 nodes instead of
  3,000: they mount 13–18% faster and unmount 8–11% faster, with 17 B less
  per component; a lazy component's rows mount 10% slower (the empty node
  is removed when it arrives). The table benchmark is the same speed (A/B,
  CPU 4x); +191 B gzip.

## [0.20.1] - 2026-11-07

Faster control flow components in compiled code and less memory per
component. 1,000 `Switch`es mount 23% faster (CPU 4x: 18.5 → 14.2 ms);
a table row takes 490 B of JS heap instead of 518 B. The table benchmark
is the same speed (A/B, CPU 4x); the signals app is +57 B gzip
(7,801 → 7,858 B).

### Changed

- The compiler passes the live props of `Show`, `Match`, `Switch`, `For`
  and `Index` (imported from fk, without a spread) as functions instead of
  getters, which V8 creates ~14× slower in an object literal. They are read
  exactly when the getter would have been: nothing changes for the app.
- An owner with a single child (a list row and its binding) keeps it
  without an array: −28 B per row.

## [0.20.0] - 2026-11-07

`Switch`/`Match`, and regions with one marker node instead of two (list
rows with none of their own). Against Solid, Svelte, Vue and React
(`bench/browser/control.ts`), fk's switches change fastest and mount faster
than Solid's and Svelte's; dynamic components, portals and lazy components
unmount ~15% faster than in v0.19.0 with 11 B less per component. The table
benchmark is the same speed as v0.19.0 (A/B, CPU 4x); the signals app is
+8 B gzip (7,793 → 7,801 B).

### Added

- `<Switch fallback>` and `<Match when>`: the first case whose `when` is
  truthy renders, or the fallback. Conditions after the winner are not read;
  the same winner keeps its content; a case may be a function of its value.

### Changed

- A region (a `<Show>`, a `<Switch>`, a ternary) has one marker node
  instead of two, and a list row has none of its own: a row that is a
  `<Switch>` or a `<Dynamic>` is 2 nodes instead of 3, a row that is
  several nodes no longer gets two more. What it begins with is kept as a
  reference to that region or list, read when it is cleared or moved. A
  region also takes less memory (one object instead of a closure):
  1,000 dynamic components unmount ~15% faster, switches change ~8% faster,
  with 11 B less per component; +33 B gzip.
- Clearing a range of nodes (a region, a list's rows, a Portal) uses one
  `Range.deleteContents()` call when it holds more than 8 nodes; region
  clearing shares that code: −25 B gzip (7,793 → 7,768 B before the
  change above).

## [0.19.0] - 2026-11-06

`Dynamic`, `Portal` and `lazy`, and a fix for regions that begin with
another region (a `<Show>` at the start of a `<Show>`). Against each
framework's equivalent (1,000 of each, CPU 4x), fk is the fastest to mount
dynamic components and portals and uses half Solid's memory per dynamic
slot. The full suite matches v0.18.2/v0.18.6 (table, core, dashboard, async,
startup, memory); apps that do not use the new exports carry +96 B gzip
(7,697 → 7,793 B: the region fix and its Range clearing; first reported
here as +8 B, measured before those were final).

### Added

- `<Dynamic component={…}>`: renders a component or a tag name chosen at run
  time, with the other props; a change of `component` disposes the old
  content and creates the new one.
- `<Portal mount={el}>`: renders its children at the end of `el` (default
  `document.body`), keeping their owner (context, cleanup, error
  boundaries); the nodes leave `el` when the Portal is disposed. A changing
  `mount` (a live prop, or a signal) moves the same nodes; inside a waiting
  `Suspense` the content stays out of `el` until the `Suspense` shows its
  own. A single element goes in without markers.
- `lazy(() => import("./X"))`: a component loaded on first use, with
  `preload()`. While it loads, the nearest `Suspense` shows its fallback; a
  failed load throws to the nearest `ErrorBoundary`, and the next use (its
  `reset`) loads again. Once loaded it is a plain component call.
- `fk build` splits the bundle at each `import()` (`splitting: true`), so a
  lazy component's module is its own chunk.

### Fixed

- A region (a `<Show>`, a ternary, an `ErrorBoundary`) whose content begins
  with another region lost track of its nodes: content the inner one added
  later stayed on the page when the outer one changed, and content it removed
  made the outer one throw (`removeChild`) on its next change. The same
  happened with a list at the start of a region and with a list's fallback
  that begins with a region. A region now keeps a start marker as well as its
  end marker.

### Performance

- A region with many nodes (a `<Show>` around a list) clears them with one
  `Range.deleteContents()` call instead of one `removeChild` each.
- `lazy` makes a boundary wait once for all the instances inside it (one
  write to it instead of one per instance), and an instance disposed early
  stops waiting without a closure.
- A list row made of one region (`<For>{(x) => <Dynamic …/>}</For>`, a row
  that is a `<Show>`) uses the region's markers as its bounds instead of
  adding two more.

## [0.18.6] - 2026-11-06

`<select value>` shows its value when the options come from a list or load
later, and compiled components evaluate a prop's default once. The signals
app is the same speed as v0.18.5 (A/B, CPU 4x) and carries +45 B gzip
(7,652 → 7,697 B).

### Fixed

- `<select value={…}>` showed its first option when the value was set
  before the options existed: always through the JSX runtime, and with a
  list of options (`<For>`) or options that load later when compiled. A value
  no option has yet is kept and set once its option is added; a choice the
  user made is not overridden.
- Compiled components evaluated a destructured prop's default on every read:
  `({ opts = {} })` gave a new object each time (`opts.x = 1` was lost) and
  `({ id = uniqueId() })` a different id in `<label for={id}>` and
  `<input id={id}>`. A default that is not a constant is now evaluated once
  per component, on the first read that needs it, as in JavaScript.

## [0.18.5] - 2026-11-06

An update loop stops with an error instead of freezing the page, and
compiled modules set up event delegation before their own code runs. The
core benchmark is the same speed; the benchmark app carries +62 B gzip
(7,590 → 7,652 B).

### Fixed

- An effect or binding that writes a signal it reads (or two that update
  each other) ran forever and froze the page. An update now stops after
  1,000,000 runs with an error that says why, and what it had not run yet
  runs again on the next change. +62 B gzip, no measurable cost per update.
- In compiled code, event delegation was set up at the end of each module:
  an event fired while the module itself ran, after its render
  (`render(…); input.focus()`), did not reach the handlers. It is now set up
  where the module's code starts, after a hashbang and `"use client"`-style
  directives.

## [0.18.4] - 2026-11-05

Compiled JSX reads character references (`&amp;`, `&rarr;`, `&#60;`) as
Bun's JSX does. The runtime is the same as in v0.18.3.

### Fixed

- Compiled JSX read character references differently from Bun's JSX:
  - in component children and props, `<textarea>`, `<title>`, `<style>`,
    fragments and text after an expression, `&amp;` showed as `&amp;` and
    `&rarr;` as `&rarr;` (they were never decoded);
  - in static markup the browser decoded what JSX leaves as written:
    `&copy 2024` (no `;`) showed `© 2024`, a URL with `&notify=1` showed
    `¬ify=1`, and HTML-only names (`&check;`) decoded too.

  The compiler now decodes references as JSX does (the 253 named ones,
  decimal and hex) and escapes `&`, `<` and `"` in template HTML. The runtime
  is unchanged.

## [0.18.3] - 2026-11-05

Fixes to the `fk` command and the plugin. The runtime is the same as in
v0.18.2: same bundle, same speed.

### Fixed

- `fk dev` and `fk build` read the first option as the entry file:
  `fk build --outdir out` failed with `ModuleNotFound resolving "--outdir"`.
  Options may now come before or after the entry, and a missing value or an
  unknown option prints the usage.
- `fk dev` listened on every network interface, though it printed
  `localhost`: any machine on the same network could open the app. It now
  serves this machine only; `--host` makes it reachable from the network.
- Stopping `fk dev` with `SIGTERM` (or `SIGHUP`) left the server running with
  its port taken; only Ctrl+C reached it. `SIGINT`, `SIGTERM` and `SIGHUP`
  now all stop it.
- `fk dev` left a temporary folder behind on each run (`fk-dev-*`, its
  bunfig.toml); it is removed on exit.
- The plugin skipped `node_modules` only in paths with `/`, so a path with
  `\` (Windows) had its dependencies compiled too. Both separators are
  checked now.

## [0.18.2] - 2026-11-05

Fixes from a review of edge cases (memos, selectors, stores, spreads,
resources, the compiler) and three algorithmic fixes. The signals app is the
same speed as v0.18.1 (A/B, CPU 4x), and so is the store app, apart from
two short operations the A/B left unclear (select row, swap 2 rows). The
benchmark app carries +185 B gzip (7,405 → 7,590 B), the store app +253 B.

### Fixed

- A memo's custom `equals` was called on its first run with `undefined` as
  the previous value, so `(a, b) => a.id === b.id` threw. It is no longer
  called when the previous value is `undefined`.
- Spreading a store (`<div {...attrs}>`, `<Comp {...attrs}>`, `...rest`) read
  its keys once: they are live now, as getters are.
- A memo that threw stayed up to date with its old value, and what read it
  could stay stuck (an effect or a memo in between was never scheduled again,
  and lost its dependency on the memo). Now the next read runs it again and
  the next change reaches everything that read it.
- A selector read right after its source was written (in a batch or a
  handler) compared with the old key.
- Stores: `lastIndexOf(x)` without a start searched from index 0; getters and
  setters ran on the plain object, so their reads and writes were not seen;
  `"k" in state` missed a key added or deleted with the value `undefined`;
  a sealed or non-extensible object inside a store threw. A store write now
  looks up the property's descriptor to find a setter (about 0.2 µs per
  write in V8).
- `refetch()` on a disposed resource still loaded.
- Compiler: a regex right after `if (…)`, `while (…)`, `for (…)` or
  `with (…)` (`if (x) /"/.test(s)`) was read as a division, and the JSX after
  it in the file was left uncompiled.

The fixes add 56 B gzip to the benchmark app (A/B against the previous
commit: the same on every operation; core benchmark the same).

### Performance

- Removing rows that show the same signal was quadratic: disposing 40,000
  rows that show one signal took 186 ms, now 10.8 ms (10,000: 11.7 → 0.8
  ms). Signals shown once are unchanged. +132 B gzip.
- `Index` over a store array reads its items raw, as `For` does: 200 pushes
  onto 10,000 rows 230.8 → 11.2 ms.

### Tests

- Edge cases across the framework (`test/edge.test.tsx`, 60 tests): reactive
  corner cases, DOM values and lifecycles, stores with lists, Show, selector,
  spreads and boundaries, plus randomized store lists checked against a plain
  model and random memo graphs checked against recomputing from scratch.

## [0.18.1] - 2026-11-05

Stores create list rows faster. Apps without stores are the same speed (A/B
against v0.18.0) and carry +30 B gzip.

### Performance

- Stores create list rows faster: lists read a store array's items raw, with
  no proxy trap per index (create 10,000 rows −9.8%, append −9.3% at 4x).
  Apps without stores carry +30 B gzip.

## [0.18.0] - 2026-11-04

Stores: plain objects and arrays you mutate in place, updated per property,
faster than Solid's signals in the benchmark. Memos propagate faster. Apps
without stores are the same speed (A/B against v0.17.0) and carry +79 B gzip.

### Added

- `store(obj)`: plain objects and arrays, reactive per property, mutated in
  place (`state.todos[3].done = true`, `state.todos.push(…)`). Lists diff a
  store array raw, and `{todo.title}` is written by the store directly, with
  no binding. Faster than Solid's signals in the benchmark (script 1.33 vs
  1.68 at 4x, 1.37 vs 1.63 at 1x), 2.8 vs 4.2 MB for 1,000 rows. It is only
  bundled when used; apps without stores carry +79 B gzip for its hooks.

### Performance

- Memos propagate changes faster: chains of memos 5–20% faster in the core
  benchmark (OPTIMIZATIONS 23.2); core benchmark 1.04 → 1.01, dashboard tick
  at 4x 11.8 → 11.0 ms.

## [0.17.0] - 2026-11-03

One rule for all JSX and a way to catch errors: the compiler now covers what
it used to leave to the runtime (spread props, `...rest`, text-only tags),
and `<ErrorBoundary>` shows a fallback when its children throw. Apps that use
none of it are unchanged (the benchmark app's code is the same).

### Added

- The compiler covers what it used to leave to the runtime, so every JSX
  expression follows the same rule: spread props on elements and components
  (`<button {...props}>`) stay live and use templates; `...rest` in
  destructured props holds the other props, live; `{...items}` children;
  text-only tags (`<title>App - {page}</title>`, `<textarea>`, `<style>`) and
  an empty `<iframe>`. Apps that do not use them carry none of it.
- `<ErrorBoundary fallback>`: shows `fallback` instead of its children when
  they throw, while being created or in a later update, and disposes them.
  `fallback` may be `(err, reset) => ...`. +10 B gzip for apps that do not
  use it.
- A warning in development when 100 writes outside `batch()` each update the
  DOM in the same task (a loop in a timer or a fetch callback). Production
  builds do not contain it.

## [0.16.0] - 2026-11-03

Signals write their own text: a signal shown as text updates its text node
with no binding or flush (see `OPTIMIZATIONS.md`, priorities 19 to 21).

### Fixed

- A signal shown as text that starts holding something else (an element, a
  function) no longer renders the new content twice.

### Performance

- Smaller: the library is 8,588 → 8,252 B gzip and the benchmark app 7.2 →
  7.0 kB (OPTIMIZATIONS 19.1). Creating elements and rows is 3–7% faster
  (classes no longer define their fields before the constructor sets them).
- A signal shown as text writes its text node itself, with no binding or
  flush (OPTIMIZATIONS 20.4): half the memory per cell in the dashboard
  benchmark, updates up to 21% faster, +239 B gzip.
- A signal that is an element's only child makes its text node with one DOM
  call: creating rows is 3–5% faster (OPTIMIZATIONS 21.2).

## [0.15.0] - 2026-11-02

Base release: no new features. Types that match the runtime, effects that run
after the DOM, a linear compiler, `await` in JSX, and a faster reactive core
(see `OPTIMIZATIONS.md`, priorities 17 and 18).

### Fixed

- An expression that renders a template right away (`resolve(…)` inside
  `{…}`) no longer stops the expression around it from tracking what it
  reads after it, or from keeping a selector it read before it.

- `effect()` runs after the DOM is updated: an effect that reads the DOM
  (measures an element, scrolls to it) sees the new content. Before, an
  effect queued before the bindings saw the previous one.

- A live expression among static siblings (`<p>Total: {n.value} items</p>`)
  ran twice when created; it now runs once.
- JSX with `await` or `yield` in an expression stays compiled: the waiting
  expression is evaluated first, the others stay live. Before, the compiler
  left that JSX as is, which could render compiled code as text when JSX was
  nested after it, and `{bond.yield}` or a string containing "await" did the
  same.

- Types: `Show`'s `when`, `For`'s and `Index`'s `each`, and the reactive JSX
  attributes (`class`, `classList`, `style`) now accept signals, as they
  always did at runtime (`<For each={todos}>` was a type error). A
  `<Show>` callback gets the truthy value's type. The type is exported as
  `Reactive<T>` (a value, a signal or a getter).

### Added

- `bun run typecheck`, with type-level tests of the public API
  (`test/types.test.tsx`).

### Performance

- Marking computations stale is iterative (as alien-signals does): reactive
  core 5–10% faster on chains and broad graphs, and no stack overflow on
  very deep ones.

- The compiler is linear in file size: it was quadratic (a 694 KB file
  compiled in 2.2 s, now 0.17 s; 43 KB 15 → 6 ms).

- Templates that are a single empty element (`<td></td>`) are created
  instead of cloned: dashboard grid creation −5% (OPTIMIZATIONS 17.1).
- Live text among static siblings (`Item {i} of {total.value}`) gets a text
  node and a closure-free binding instead of a region: −19% heap per row in a
  list of such rows, same or faster to create and update (17.2).

## [0.14.0] - 2026-10-31

Async data release: `resource` and `Suspense`, in their own module (apps that
do not use them do not include them), faster and lighter than Solid, Vue and
React in the same benchmark (see `OPTIMIZATIONS.md`, priority 16).

### Added

- `resource(fetcher)` and `resource(source, fetcher, { initial })`: async data
  as a signal, with `loading`, `error`, `refetch()` and `mutate()`. Loads are
  aborted (`AbortSignal`) when a newer one starts or the owner is disposed, and
  only the latest is applied; a `null`/`undefined`/`false` source loads
  nothing.
- `<Suspense fallback>`: shows the fallback while a resource read inside waits
  for its first value; later loads keep the content.
- The compiler warns when a component reads a destructured prop once, in its
  body outside JSX and functions (`const upper = name.toUpperCase()`).

### Fixed

- A live text expression whose first value is empty (`null`, `undefined`,
  a boolean) now gets the closure-free text binding, like text does.
- Arrow components with a block body were tracked by the props rewriter as if
  their body were an expression (the output was the same).

### Performance

- Removing a region that fills its parent (`<Show>` around a page, an app's
  root) empties the parent at once instead of one node at a time: unmounting
  1,000 async cards at CPU 4x 12.5–13.6 → 11.2–11.7 ms.

- Apps that do not use `resource` or `Suspense` do not include them (the
  table and dashboard benchmark bundles only gain the empty-value binding,
  +73 B minified, same speed in an A/B checked by an A/A); using both adds
  ~1.0 kB gzip (Solid's `createResource` + `Suspense`: ~1.5 kB).
- `resource` vs Solid's `createResource` (`bench/core/resource.ts`, 10,000
  resources): 8× faster to create, 4.7× faster to reload, 5.6× less memory
  (511 vs 2,867 B per resource).
- Async data in the browser (`bench/browser/async.ts`, 1,000 cards in one
  Suspense) against Solid, Vue and React: fk is the fastest to mount and
  refetch (CPU 4x: 30.7 / 13.1 ms; Solid 51.5 / 29.9, Vue 136 / 28.9, React
  443 / 358) and to unmount (11.2 ms; Vue 12.1, Solid 13.0), and retains
  the least JS heap per card (769 B; React 820, Vue 2,734, Solid 3,083).

## [0.13.0] - 2026-10-30

Size release: compiled apps no longer carry the code that builds elements at
runtime (see `OPTIMIZATIONS.md`, priority 15).

### Changed

- `insert()` no longer references `createElement`: the JSX runtime and `h()`
  install it when they build their first element. A compiled app that never
  goes through them does not include it. Creating an `FkElement` for an
  element directly (without the JSX runtime or `h()`) now throws a clear
  error.
- Compiled event handlers (`$on`, `$listen`) ignore values that are not
  functions instead of falling back to the generic prop path (they registered
  nothing either way).
- `package.json` declares `"sideEffects": false`, so bundlers other than Bun
  can drop the modules an app does not use.

### Fixed

- The `fk/compiler` export pointed to a file that no longer exists since the
  compiler was split into modules in 0.12.0.

### Performance

- Table benchmark app: 7.40 → 6.68 kB gzip (Solid: 7.28 kB). Same speed (A/B,
  CPU 4x, 4 rounds alternating the order).

## [0.12.0] - 2026-10-29

DX release: every JSX expression stays live. `{count.value}`,
`class={on.value ? "a" : "b"}` and `<Show when={n.value > 5}>` update on
their own, without `() =>`, at no runtime cost (see `OPTIMIZATIONS.md`,
priority 14).

### Changed (breaking)

- Compiled JSX: an expression that reads a signal is live. Before, `{x.value}`
  was read once; now it updates when `x` changes. To read once on purpose,
  use `x.peek()` (or `untrack`).
- Component props written as expressions (`<User name={user.value.name} />`)
  are getters on `props`: the component reads them where it uses them, so
  they stay live, and a prop that is never shown is never evaluated.
- Destructured props (`function User({ name, size = 2 })`) are rewritten as
  reads of the props object, so they stay live too. Patterns that cannot be
  kept live (`...rest`, nested patterns, a name the component redeclares or
  assigns to) are left as written, with a compiler warning.
- Compiled templates take their values from one getter per instance instead
  of an array (`FkTemplate.values` is now a function).

### Added

- `<Show>` reads its children only when shown: `{user.value.name}` inside
  `<Show when={user.value}>` never runs while `user` is empty.
- Fragments (`<>…</>`) keep their live children live.
- `style={{ … }}` and `classList={{ … }}` objects are live as a whole.
- Compiler warnings (printed by `fk dev` / `fk build`) for destructured props
  it cannot keep live.
- `ARCHITECTURE.md`: how fk works inside, and why.

### Fixed

- Whitespace between two expressions on one line (`{a} {b}`) was doubled in
  compiled templates.

### Performance

- Same speed and memory as 0.11.0 (A/B in one session, CPU 4x): creating rows
  −2% to +2%, 598 B of JS heap per row. Expressions that read nothing
  (`{row.id}`) are not kept as bindings; `{x.value}` binds the signal
  directly, the fastest update path.
- Costs: the runtime is 0.6 kB larger (gzip), and creating rows allocates
  ~5–7% more short-lived memory (retained memory and GC pauses unchanged).

### Migration

Code written for 0.11 keeps working, except reads meant to happen once:

| 0.11 | 0.12 |
|---|---|
| `{count}` | `{count.value}` (both work) |
| `{() => count.value * 2}` | `{count.value * 2}` (both work) |
| `class={() => (on.value ? "a" : "b")}` | `class={on.value ? "a" : "b"}` |
| `when={() => n.value > 5}` | `when={n.value > 5}` |
| `{count.value}` meant as a snapshot | `{count.peek()}` |
| a component storing a prop once (`const x = props.x`) | read `props.x` where it is used, or keep the snapshot on purpose |

Without the compiler (`FK_COMPILE=0`), JSX keeps the 0.11 semantics.

## [0.11.0] - 2026-10-29

Creation and ticks release: two small fast paths, chosen by a study that
measured every candidate first (see `OPTIMIZATIONS.md`, priority 13).

### Changed

- `For` places a row built from a compiled template without reading the DOM
  back: the template is always one element, so the row is the clone itself.
  Creating 1,000 rows is ~7% faster (~24% less time in fk itself).
- A direct text update (a binding on a signal holding a primitive) reads the
  value with `peek()` instead of going through `unwrap()`: ~3.5% less CPU per
  dashboard tick.

## [0.10.0] - 2026-10-28

Updates release: bindings that change often got cheaper.

### Changed

- A binding that owns its element's text keeps its text node once it has found
  it (on its first update, not on creation), so text updates write `data`
  directly instead of reading the DOM back (`firstChild`, `lastChild`, `nodeType`).
- Bindings that read a signal directly (`<td>{cell}</td>`) are re-run without
  the full computation machinery (dependency reconciliation, owner switch,
  owner walk) when the signal holds a primitive and the binding owns nothing.
  Any other case (getters, memos, non-primitive values, bindings that rendered
  components) still takes the full path.
- Types: bindings are typed by their target, and a computation's function
  must be called as a method (enforced by the compiler). Runtime unchanged:
  the bundles are byte-for-byte identical to before this refactor.

### Added

- `bench/browser/dashboard.ts`: live dashboard, 10,000 reactive cells, 300 ticks
  of 1,000 changes; `dashboard-prof.ts` profiles it.
- `bench/browser/gc.ts`: GC pauses (tracing) and bytes allocated per operation.
- `bench/browser/full.sh`: every benchmark in one go, with retries.
- README: "Performance tips".

### Performance

- Dashboard (CPU 1x): tick 1.70 → **1.30 ms** (plain JS 0.90 ms, Solid 2.50 ms).
  CPU 4x: 12.8 ms vs Solid 19.4 ms, Svelte 18.9 ms, Vue 28.7 ms, React 38.4 ms.
- CPU profile of a dashboard tick: the text update went from 60% of the time
  to the DOM write itself; signal-to-DOM bindings skip `run()`/`runTop()`.
- Finding the text node on the first update instead of on creation: creating
  the dashboard grid ~10% faster at 4x (A/B, measured after the full run).
- Table benchmark: no change beyond noise (same-session A/B against v0.9.0).
- Memory: +4 bytes per binding (598 vs 590 bytes per table row; Solid 866).
- GC pauses: fk adds the least GC time on top of plain JS in the dashboard
  (+3.8 ms over 300 ticks; Svelte +6.1, Solid +10.0, Vue +16.0, React +41.1).
- Tried and dropped: inserting arrays of templates through a fragment (slower).
- Raw numbers in `bench/browser/results/v0.10.0/` (measured before the
  "first update" change above).

## [0.9.0] - 2026-10-28

Breaking: signals and memos are objects with `.value`.

### Changed

- `signal(v)` returns the reactive node itself: `count.value` reads (and
  tracks), `count.value = x` writes, `count.peek()` reads without tracking.
  One object per signal, instead of a function with lazily created methods.
- `memo(fn)` returns a read-only signal: `double.value`.
- In JSX, passing a signal (`{count}`) stays reactive; bindings read the node
  directly.
- `For` passes `index` as a signal (`index.value`); with `by`, and in `Index`,
  `item` is a signal (`item.value`).

### Added

- `isSignal(v)`.

### Removed

- Calling a signal as a function, `.set()` and `.update()`.

### Migration

| before | now |
|---|---|
| `count()` | `count.value` |
| `count.set(x)` | `count.value = x` |
| `count.update((n) => n + 1)` | `count.value++` or `count.value = f(count.value)` |
| `double()` (memo) | `double.value` |
| `item()` / `index()` in lists | `item.value` / `index.value` |
| `{() => count() * 2}` | `{() => count.value * 2}` |

### Performance

- JS heap retained per row: 638 → **590 bytes** (Solid 866).
- Reactive core (`bench/core`): fk wins all six scenarios, including the long
  memo chain where Preact used to lead (37.6 vs 38.0 ms). Geometric mean: fk
  1.00, Preact 1.35, Solid 2.72. A/B against v0.8.0 (Bun): creating signals
  −21%, selection −16%, fan-out −14%, wide diamond −13%.
- Script time, geometric mean × the fastest: 1x fk **1.16** (Solid 1.69,
  Svelte 1.99), 4x fk **1.42** (Solid 2.17, Svelte 2.62). fk is level with
  Solid on creating 1,000 rows at 1x (3.6 ms each) and ahead at 4x (17.3 vs
  23.5 ms).
- `For by` creates rows almost as fast as plain `For` (1.7 vs 1.5 ms for 1,000
  rows; 3.6 ms in v0.8.0).
- Raw numbers in `bench/browser/results/v0.9.0/`.

## [0.8.0] - 2026-10-27

Lists release: two new ways to render lists.

### Added

- `<For each by={(item) => item.id}>`: rows are matched by key instead of by
  object identity. When a row gets a new object with the same key, it is kept
  and its `item` (a getter in this mode) updates. The prop is not called `key`
  because JSX reserves that name.
- `<Index each>{(item, i) => ...}</Index>`: a list by position. Rows never move;
  when the item at a position changes, only that row's `item` signal updates.
- `bench/browser/lists.ts`: For vs For by vs Index on refetch-like updates.
- README: "Choosing a list".

### Performance

- Refetching 1,000 rows as new objects (CPU 4x): `For` 26.0 ms (recreates every
  row), `For by` 7.6 ms, `Index` 7.7 ms. Reordered refetch: `Index` 14.9 ms,
  `For` 21.2 ms, `For by` 25.7 ms (it moves the rows, keeping their state).
  Creating rows costs more with `by`/`Index` (15–16 ms vs 11 ms): each row has
  a signal for its item.
- Plain `For` is unchanged (A/B against v0.7.0).
- Script time, geometric mean × the fastest: 1x fk 1.34 (Solid 1.45, Svelte
  2.10), 4x fk 1.29 (Solid 1.81, Svelte 1.90).
- Tried and removed before release: a proxy-based `store()`. It was 10–50%
  slower than signals in every benchmark operation and used 25% more memory per
  row, so it did not ship.
- Raw numbers in `bench/browser/results/v0.8.0/`.

## [0.7.0] - 2026-10-27

### Changed

- Dependency tracking builds its list directly in the final interleaved shape,
  and a first run adopts it as is: no throwaway array per computation.
- Text updates compare with the last written value instead of reading `.data`
  back from the DOM.

### Performance

- Reactive core (`bench/core`, A/B): selection in 10k rows −15%, deep memo chain
  −11%, chain of 10 memos −6%. Geometric mean: fk 1.01, Preact 1.31, Solid 2.73.
- "Update every 10th row": ~18% faster (A/B, CPU profile).
- Script time, geometric mean × the fastest: 1x fk 1.37 (Solid 1.63), 4x fk 1.44
  (Solid 2.00, Svelte 2.67).
- Measured and dropped: template values in fields (no gain), a cheaper signal
  creation without changing the API (none found: `setPrototypeOf` costs 165 ns
  per signal in V8, but the alternatives cost memory or the API), and forcing a
  GC before each benchmark measurement (it slows down the next operation for
  every framework).
- Raw numbers in `bench/browser/results/v0.7.0/`.

## [0.6.0] - 2026-10-26

Memory release: 16% less memory per row, and two new benchmark tools.

### Changed

- Dependencies and their slots live in one interleaved array (`[source, slot, …]`)
  instead of two, on both sides of each subscription.
- `selector` readers unsubscribe through a (selector, key) pair stored in their
  cleanups instead of a closure each.
- `For` builds rows without allocating a closure per row.

### Added

- `bench/browser/startup.ts`: cold-load first paint and script time.
- `bench/browser/prof.ts` profiles all nine operations, splits the time into
  native / framework / benchmark / GC and reports inclusive time per function.

### Performance

- JS heap retained per row: 750 → **630 bytes** (Solid 866, Svelte 884).
- Reactive core (`bench/core`): selection in 10k rows −15%, deep memo chain
  −7%; geometric mean fk 1.04, Preact 1.27, Solid 2.61.
- Startup (4x CPU, cold load): first paint 104 ms, level with plain JS
  (Solid 112, Svelte 128, Vue 124, React 164); 2.7 ms of script.
- Tried and dropped: a placeholder text node in templates (creation unchanged,
  replacing rows ~9% slower in A/B).
- Raw numbers in `bench/browser/results/v0.6.0/`.

## [0.5.0] - 2026-10-25

Bindings release: less runtime work and memory per element.

### Changed

- The compiler resolves the kind of each prop at build time: delegated events
  become a direct assignment, `class` writes `className`, attributes and DOM
  properties go straight to the DOM. Delegation is registered once per module.
- DOM bindings (text, attributes, classes, styles) share their update functions
  and keep their target on the node itself: no closure per binding.
- `className` is only written when it changes (writing it invalidates styles
  even when the value is the same).
- Computations no longer carry fields they never use, and skip cleanup when
  they own nothing.

### Added

- `bench/core`: reactive core comparison with Solid and Preact signals.

### Performance

| script time, geometric mean, × the fastest (4x CPU) | v0.4.0 | v0.5.0 |
|---|---|---|
| **fk** | 1.37 | **1.33** |
| Solid | 1.56 | 1.49 |
| Svelte | 2.00 | 1.69 |

- fk relative to plain JS in the same run (4x CPU): create 1,000 rows
  1.25× → 1.06×, create 10,000 rows 1.35× → 1.20×, append 1.36× → 1.06×.
  fk is now level with Solid on creating 10,000 rows (310 vs 303 ms) and
  ahead on append and clear; Solid still leads on creating 1,000 rows.
- CPU profile of "create 1,000 rows": 6.15 → 4.87 ms.
- JS heap retained per row: 875 → **750 bytes** (Solid 866, Svelte 884).
- Reactive core (`bench/core`, geometric mean): fk 1.06, Preact 1.25, Solid
  2.60. Preact still leads on long memo chains.
- Raw numbers in `bench/browser/results/v0.5.0/`.

## [0.4.0] - 2026-10-25

Compiler release: static JSX is now cloned from templates instead of being
built element by element.

### Added

- JSX compiler (`fk/compiler`) and Bun plugin (`fk/plugin`): static markup
  becomes a template parsed once and cloned with `cloneNode`; only the dynamic
  parts are wired. Same semantics as the JSX runtime: expressions are
  evaluated where they are written.
- Anything the compiler cannot handle safely (spread props, nesting the HTML
  parser would restructure, parse errors) is left as plain JSX for the
  runtime. `FK_COMPILE=0` turns the compiler off.
- `fk dev` and `fk build` use the compiler automatically.
- The test suite runs twice, compiled and uncompiled (`bun run test`).

### Performance (script time, same-run geometric mean, × the fastest)

| | 1x CPU | 4x CPU |
|---|---|---|
| vanilla | 1.00 | 1.00 |
| **fk** | **1.60** | **1.37** |
| Solid | 1.76 | 1.56 |
| Svelte | 2.44 | 2.00 |
| Vue | 3.85 | 3.34 |
| React | 6.04 | 4.90 |

- Creating rows, relative to plain JS (4x CPU): create 1,000 rows 1.69× → 1.25×
  (Solid 1.04×), create 10,000 rows 1.79× → 1.35× (Solid 1.18×), append
  1.87× → 1.36× (Solid 1.24×). fk now beats Solid on replacing rows.
- Memory per row unchanged (875 bytes): JSX descriptors were short-lived, so
  templates cut allocation and garbage, not retained memory.
- Bundle: 6.1 kB gzip (was 5.5 kB), template runtime and wiring included.
- Raw numbers in `bench/browser/results/v0.4.0/`.

## [0.3.0] - 2026-10-25

Memory release: each rendered list row now retains 35% less JavaScript memory.

### Changed

- Dependency, owner and cleanup arrays are allocated at their exact size (a
  growing array reserves room for 17 items, and most hold one or two).
- Signals use a lean node type instead of the full computation class.
- `selector` stores a single reader per key without allocating a `Set`.
- Signal methods (`set`, `update`, `peek`) are created on first use; detached
  use such as `onClick={count.set}` keeps working.

### Added

- `bench/browser/memory.ts`: per-row memory breakdown from heap snapshots,
  split into framework JS objects and native DOM/layout objects.

### Performance

- JS heap retained per row (1,000 rows): **1,347 → 875 bytes** (Solid 866,
  Svelte 884, React 1,452, Vue 1,671). Total heap with 1,000 rows: 2.67 → 2.2 MB.
- Controlled A/B against v0.2.0 (same session, 3 alternated runs): create
  1,000 rows −10%, append −8%, create 10,000 rows −8%; updates unchanged.
- Bundle: 5.5 kB gzip (was 5.2 kB).
- Raw numbers in `bench/browser/results/v0.3.0/`.

## [0.2.0] - 2026-10-25

### Added

- `selector(source)`: O(1) "is this key selected?" checks. Only the readers of
  the previous and the next key re-run, instead of every reader of `source`.

### Changed

- `For` clears and recreates rows in bulk when no item is reused (no more one
  `removeChild` per row when the whole list is replaced).
- `For` resolves rows that swapped ends without building a map or running LIS.
- `For` only updates the `index` of rows whose position changed.
- `For` rows are their own owners instead of allocating a separate root.
- Reactive regions and event handlers no longer allocate closures on every
  run; non-delegated events share a single listener.

### Performance (script time, same-run geometric mean, × the fastest)

| | 1x CPU | 4x CPU |
|---|---|---|
| vanilla | 1.08 | 1.05 |
| **fk** | **1.35** (was 2.13) | **1.40** (was 2.07) |
| Solid | 1.60 | 1.31 |
| Svelte | 2.15 | 1.78 |

- fk is now on par with Solid overall: ahead on select, swap, remove and
  update; still behind on creating rows (create 10,000 rows: 62 ms vs 39 ms).
- Memory with 1,000 rows: 2.7 MB. Bundle: 5.2 kB gzip (was 4.8 kB).
- Raw numbers in `bench/browser/results/v0.2.0/`.

## [0.1.0] - 2026-10-24

First version.

### Added

- Reactive core: `signal`, `memo`, `effect`, `batch`, `untrack`, `createRoot`,
  `onCleanup`, context. Glitch-free push-pull propagation with O(1)
  dependency removal.
- Virtual DOM-free renderer with Bun's native JSX runtime
  (`jsxImportSource: "fk"`), event delegation, `classList`, `style` and `ref`.
- Control flow: `Show` and keyed `For` with LIS-based diffing.
- CLI: `fk dev` (Bun.serve with HMR) and `fk build` (Bun.build).
- Example app, test suite with a custom minimal DOM.
- Benchmarks: reactive core, and a browser benchmark against vanilla JS,
  Solid, React, Svelte and Vue, plus a CPU profiler.
- Optimization analysis in `OPTIMIZATIONS.md`.

### Performance (baseline, script time, 1x CPU)

- Geometric mean vs plain JS: vanilla 1.00, Solid 1.41, Svelte 2.05,
  **fk 2.13**, Vue 3.42, React 5.51.
- Memory with 1,000 rows: **2.6 MB** (lowest among the frameworks).
- Bundle: **4.8 kB** gzip (smallest among the frameworks).

[Unreleased]: https://github.com/KaikSelhorst/fk/compare/v0.58.0...HEAD
[0.58.0]: https://github.com/KaikSelhorst/fk/compare/v0.57.4...v0.58.0
[0.57.4]: https://github.com/KaikSelhorst/fk/compare/v0.57.3...v0.57.4
[0.57.3]: https://github.com/KaikSelhorst/fk/compare/v0.57.2...v0.57.3
[0.57.2]: https://github.com/KaikSelhorst/fk/compare/v0.57.1...v0.57.2
[0.57.1]: https://github.com/KaikSelhorst/fk/compare/v0.57.0...v0.57.1
[0.57.0]: https://github.com/KaikSelhorst/fk/compare/v0.56.0...v0.57.0
[0.56.0]: https://github.com/KaikSelhorst/fk/compare/v0.55.2...v0.56.0
[0.55.2]: https://github.com/KaikSelhorst/fk/compare/v0.55.1...v0.55.2
[0.55.1]: https://github.com/KaikSelhorst/fk/compare/v0.55.0...v0.55.1
[0.55.0]: https://github.com/KaikSelhorst/fk/compare/v0.54.0...v0.55.0
[0.54.0]: https://github.com/KaikSelhorst/fk/compare/v0.53.0...v0.54.0
[0.53.0]: https://github.com/KaikSelhorst/fk/compare/v0.52.0...v0.53.0
[0.52.0]: https://github.com/KaikSelhorst/fk/compare/v0.51.1...v0.52.0
[0.51.1]: https://github.com/KaikSelhorst/fk/compare/v0.51.0...v0.51.1
[0.51.0]: https://github.com/KaikSelhorst/fk/compare/v0.50.0...v0.51.0
[0.50.0]: https://github.com/KaikSelhorst/fk/compare/v0.49.0...v0.50.0
[0.49.0]: https://github.com/KaikSelhorst/fk/compare/v0.48.0...v0.49.0
[0.48.0]: https://github.com/KaikSelhorst/fk/compare/v0.47.0...v0.48.0
[0.47.0]: https://github.com/KaikSelhorst/fk/compare/v0.46.0...v0.47.0
[0.46.0]: https://github.com/KaikSelhorst/fk/compare/v0.45.0...v0.46.0
[0.45.0]: https://github.com/KaikSelhorst/fk/compare/v0.44.0...v0.45.0
[0.44.0]: https://github.com/KaikSelhorst/fk/compare/v0.43.0...v0.44.0
[0.43.0]: https://github.com/KaikSelhorst/fk/compare/v0.42.0...v0.43.0
[0.42.0]: https://github.com/KaikSelhorst/fk/compare/v0.41.2...v0.42.0
[0.41.2]: https://github.com/KaikSelhorst/fk/compare/v0.41.1...v0.41.2
[0.41.1]: https://github.com/KaikSelhorst/fk/compare/v0.41.0...v0.41.1
[0.41.0]: https://github.com/KaikSelhorst/fk/compare/v0.40.0...v0.41.0
[0.40.0]: https://github.com/KaikSelhorst/fk/compare/v0.39.0...v0.40.0
[0.39.0]: https://github.com/KaikSelhorst/fk/compare/v0.38.0...v0.39.0
[0.38.0]: https://github.com/KaikSelhorst/fk/compare/v0.37.0...v0.38.0
[0.37.0]: https://github.com/KaikSelhorst/fk/compare/v0.36.0...v0.37.0
[0.36.0]: https://github.com/KaikSelhorst/fk/compare/v0.35.0...v0.36.0
[0.35.0]: https://github.com/KaikSelhorst/fk/compare/v0.34.0...v0.35.0
[0.34.0]: https://github.com/KaikSelhorst/fk/compare/v0.33.0...v0.34.0
[0.33.0]: https://github.com/KaikSelhorst/fk/compare/v0.32.3...v0.33.0
[0.32.3]: https://github.com/KaikSelhorst/fk/compare/v0.32.2...v0.32.3
[0.32.2]: https://github.com/KaikSelhorst/fk/compare/v0.32.1...v0.32.2
[0.32.1]: https://github.com/KaikSelhorst/fk/compare/v0.32.0...v0.32.1
[0.32.0]: https://github.com/KaikSelhorst/fk/compare/v0.31.0...v0.32.0
[0.31.0]: https://github.com/KaikSelhorst/fk/compare/v0.30.0...v0.31.0
[0.30.0]: https://github.com/KaikSelhorst/fk/compare/v0.29.3...v0.30.0
[0.29.3]: https://github.com/KaikSelhorst/fk/compare/v0.29.2...v0.29.3
[0.29.2]: https://github.com/KaikSelhorst/fk/compare/v0.29.1...v0.29.2
[0.29.1]: https://github.com/KaikSelhorst/fk/compare/v0.29.0...v0.29.1
[0.29.0]: https://github.com/KaikSelhorst/fk/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/KaikSelhorst/fk/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/KaikSelhorst/fk/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/KaikSelhorst/fk/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/KaikSelhorst/fk/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/KaikSelhorst/fk/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/KaikSelhorst/fk/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/KaikSelhorst/fk/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/KaikSelhorst/fk/compare/v0.20.1...v0.21.0
[0.20.1]: https://github.com/KaikSelhorst/fk/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/KaikSelhorst/fk/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/KaikSelhorst/fk/compare/v0.18.6...v0.19.0
[0.18.6]: https://github.com/KaikSelhorst/fk/compare/v0.18.5...v0.18.6
[0.18.5]: https://github.com/KaikSelhorst/fk/compare/v0.18.4...v0.18.5
[0.18.4]: https://github.com/KaikSelhorst/fk/compare/v0.18.3...v0.18.4
[0.18.3]: https://github.com/KaikSelhorst/fk/compare/v0.18.2...v0.18.3
[0.18.2]: https://github.com/KaikSelhorst/fk/compare/v0.18.1...v0.18.2
[0.18.1]: https://github.com/KaikSelhorst/fk/compare/v0.18.0...v0.18.1
[0.18.0]: https://github.com/KaikSelhorst/fk/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/KaikSelhorst/fk/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/KaikSelhorst/fk/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/KaikSelhorst/fk/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/KaikSelhorst/fk/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/KaikSelhorst/fk/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/KaikSelhorst/fk/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/KaikSelhorst/fk/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/KaikSelhorst/fk/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/KaikSelhorst/fk/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/KaikSelhorst/fk/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/KaikSelhorst/fk/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/KaikSelhorst/fk/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/KaikSelhorst/fk/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/KaikSelhorst/fk/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/KaikSelhorst/fk/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/KaikSelhorst/fk/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/KaikSelhorst/fk/releases/tag/v0.1.0
