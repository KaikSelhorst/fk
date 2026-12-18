// /docs/ai/debugging: debugging an fk app with an AI assistant (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description =
  "Debug an fk app with an AI assistant: fk dev's terminal with every error at the app's file and line, and its tools over MCP or curl: errors, logs, routes, and what the open page shows, its signals by name.";

export default () => <GuidePage slug="ai/debugging" description={description} Page={Debugging} />;

const Debugging = () => (
  <>
    <h1>Debugging</h1>
    <p class="lead">
      An assistant sees what <code>fk dev</code> writes in its terminal, and can ask it what the running app shows. Both name the app's
      files and lines, never the bundle's.
    </p>
    <h2 id="terminal">The terminal</h2>
    <p>
      An assistant that runs <code>fk dev</code> reads its output: each request with its status and time, a server error as the overlay
      shows it, and what the browser logs, warns and throws, mapped back to the app's files through the dev bundle's source map.
    </p>
    <Code title="fk dev" lang="text">{`
      · GET /posts/hello 200 8.3 ms
      · GET /posts/hello (data) 200 1.2 ms
      · fn lib/likes.ts#like 200 0.8 ms
      · WS /chat/lobby/socket 101 0.5 ms
      [browser] warn the list has two items with the key "a"
        at routes/index.tsx:9:13
      ✖ Browser error · /posts/hello
        Cannot read properties of undefined (reading 'name')
        routes/posts/[slug].tsx:16:40
        > 16 │   return <p>{user.name}</p>;
      ✖ Server error · GET /broken
        the database is down
        routes/broken.tsx:2:9
        > 2 │   throw new Error("the database is down");
        at load (routes/broken.tsx:2:9)
        … 9 more frames (fk's, packages', the runtime's)
      · GET /broken 500 1.4 ms
    `}</Code>
    <ul class="points">
      <li>
        <b>A request's line:</b> a navigation's data is <code>(data)</code>, a server function's call is <code>fn</code> and its id, a
        WebSocket's handshake is <code>WS</code>.
      </li>
      <li>
        <b>An error</b> names where it happened (the request, or the browser's page), fk's message, the app's file and line with the code
        around it, and the app's frames; fk's and the packages' are counted, not listed.
      </li>
      <li>
        <b>The browser's console</b> reaches the terminal at every level (<code>log</code>, <code>info</code>, <code>warn</code>,{" "}
        <code>error</code>, <code>debug</code>), a warning and an error with their place in the app's files. A loop that logs sends 50 a
        second, then says how many it left out.
      </li>
      <li>
        <b>An error thrown in the browser shows twice:</b> once as Bun's own <code>frontend error</code>, with the bundle's lines, and once
        as fk's, with the app's. Bun's feeds its overlay in the browser, which fk leaves as it is.
      </li>
    </ul>
    <h2 id="tools">Asking the running app</h2>
    <p>
      <code>fk dev</code> answers five tools, over MCP at <code>/__fk/mcp</code> (registered once: see{" "}
      <a href="/docs/ai/project#mcp">Set up a project</a>) and as JSON with a GET at <code>/__fk/dev/</code> and the tool's name, for any
      assistant that runs commands. The same answers either way.
    </p>
    <table>
      <thead>
        <tr>
          <th>tool</th>
          <th>what it answers</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <a href="#errors">errors</a>
          </td>
          <td>every error since fk dev started, the server's and the browser's, latest last</td>
        </tr>
        <tr>
          <td>
            <a href="#logs">logs</a>
          </td>
          <td>the terminal's last lines, without its colors</td>
        </tr>
        <tr>
          <td>
            <a href="#routes">routes</a>
          </td>
          <td>each route's URL pattern, file and exports, and the server functions</td>
        </tr>
        <tr>
          <td>
            <a href="#page">page</a>
          </td>
          <td>what the open tab shows: its URL, routes with params and loads' data, signals by name, its text</td>
        </tr>
        <tr>
          <td>
            <a href="#check">check</a>
          </td>
          <td>
            <code>fk check</code> run now: what is wrong in the code, each problem at its file and line with the fix
          </td>
        </tr>
      </tbody>
    </table>
    <h3 id="errors">errors</h3>
    <p>
      Each error as the overlay has it, with when it happened. <code>?last=5</code> (MCP: <code>{"{ last: 5 }"}</code>) for the latest
      five; 20 by default, 50 kept.
    </p>
    <Code title="terminal" lang="text">{`
      $ curl 'localhost:3000/__fk/dev/errors?last=1'
      [{ "kind": "request", "title": "Server error", "where": "GET /broken",
         "message": "the database is down",
         "file": "routes/broken.tsx", "line": 2, "column": 9,
         "frame": [{ "n": 1, "text": "export const load = () => {" },
                   { "n": 2, "text": "  throw new Error(\\"the database is down\\");", "at": true },
                   { "n": 3, "text": "};" }],
         "stack": [{ "fn": "load", "file": "routes/broken.tsx", "line": 2, "column": 9, "app": true }],
         "otherFrames": 9,
         "time": "2026-12-16T13:19:03.860Z" }]
    `}</Code>
    <h3 id="logs">logs</h3>
    <p>
      The terminal's lines as text: requests, the browser's console, the server's own <code>console.log</code>, errors.{" "}
      <code>?last=</code> for how many; 100 by default, 500 kept.
    </p>
    <Code title="terminal" lang="text">{`
      $ curl 'localhost:3000/__fk/dev/logs?last=3'
      · GET / 200 5.6 ms
      [browser] client log: mounted 1 {"a":1}
      · GET /broken 500 1.6 ms
    `}</Code>
    <h3 id="routes">routes</h3>
    <p>
      The app's map: each page, layout, endpoint, middleware and error page with its URL pattern (a layout's: its folder), its file and its
      exports; the server functions by id, those of modules the server has not loaded yet included.
    </p>
    <Code title="terminal" lang="text">{`
      $ curl localhost:3000/__fk/dev/routes
      { "routes": [
          { "path": "/", "kind": "layout", "file": "routes/layout.tsx", "exports": ["load"] },
          { "path": "/posts/[slug]", "kind": "page", "file": "routes/posts/[slug].tsx", "exports": ["load"] },
          { "path": "/api/items", "kind": "endpoint", "file": "routes/api/items.ts", "exports": ["GET", "POST"] }],
        "serverFunctions": ["lib/likes.ts#like"] }
    `}</Code>
    <h3 id="page">page</h3>
    <p>
      What the tab open on the app shows, asked of the page itself (one entry per open tab; none open, it says what to open):
    </p>
    <Code title="terminal" lang="text">{`
      $ curl localhost:3000/__fk/dev/page
      [{ "url": "/posts/hello",
         "title": "Post hello",
         "routes": [{ "route": "/", "kind": "layout", "params": {}, "data": { "user": "ada" } },
                    { "route": "/posts/[slug]", "kind": "page", "params": { "slug": "hello" },
                      "data": { "title": "Post hello", "tags": ["a", "b"] } }],
         "signals": [{ "name": "views", "at": "routes/posts/[slug].tsx:5", "count": 1, "values": [41] },
                     { "name": "likes", "at": "routes/posts/[slug].tsx:8", "count": 1, "values": [4] },
                     { "name": "total", "at": "routes/posts/[slug].tsx:9", "count": 1, "values": [45] }],
         "focused": "<button#like>",
         "text": "hi ada\\n\\nPost hello\\n4 45" }]
    `}</Code>
    <ul class="points">
      <li>
        <b>routes:</b> the layouts and the page that render the URL, outermost first, each with its params and what its load returned (or
        how it failed), as the browser holds it.
      </li>
      <li>
        <b>signals:</b> every signal, memo and store alive on the page, by the name of its declaration, its file and line. A row's signal
        is one entry, with how many are alive and the first three values. A memo nothing has read since it changed says so: asking
        never runs it.
      </li>
      <li>
        <b>text:</b> the page's visible text, the first 4,000 characters: what a reader sees, error page included.
      </li>
      <li>
        <b>Long values are cut:</b> a list after 50 items, a string after 2,000 characters, an object after 6 levels. A load's data or a
        signal's values still too large (past about 20 KB, in a page past 400 KB) are their size only.
      </li>
    </ul>
    <h3 id="check">check</h3>
    <p>
      What is wrong, found without running the app: the app built as <code>fk build</code> builds it, no build written, and its files read
      for the habits of other frameworks. The same as <code>fk check --json</code> in a terminal, which works without <code>fk dev</code>{" "}
      (see <a href="/docs/cli#check">CLI</a>). Ask after an edit, before looking at the page.
    </p>
    <Code title="terminal" lang="text">{`
      $ curl localhost:3000/__fk/dev/check
      { "ok": false, "errors": 1, "warnings": 1, "problems": [
        { "file": "routes/index.tsx", "line": 3, "column": 21, "level": "error",
          "message": "useState() is not fk's, and nothing in this file declares it",
          "fix": "const count = signal(0): read and write count.value (no setter, no getter call)",
          "docs": "https://fk.selhorst.dev/docs/ai/mistakes#state" },
        { "file": "routes/posts/[slug].tsx", "line": 4, "level": "warning",
          "message": "Post reads the prop \`title\` once, outside JSX and functions, so this read does not update. …" } ] }
    `}</Code>
    <h2 id="signals">Signals by name</h2>
    <p>
      A signal has no name of its own. In <code>fk dev</code> only, the compiler gives each the name of its declaration:
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      const likes = signal(3);                       // "likes", routes/posts/[slug].tsx:8
      const total = memo(() => likes.value + views.value); // "total"
      const cart = store({ items: [] });             // "cart"
    `}</Code>
    <p>
      A build carries none of it, 0 B. In <code>fk dev</code>, a named signal costs 56 to 120 ns when it is made (0.6 to 1.2 ms for 10,000
      rows with a signal each, where making the rows takes over 100 ms). A signal made otherwise (inside an object, returned from a
      function) is not listed.
    </p>
    <h2 id="limits">What the tools do not do</h2>
    <ul class="points">
      <li>
        <b>They read, they never write:</b> no signal set, no navigation, no click. What the assistant changes, it changes in the code.
      </li>
      <li>
        <b>page needs a tab open</b> on the app: it is the page that answers.
      </li>
      <li>
        <b>No network, layout or screenshot:</b> a browser driven by the assistant (Chrome DevTools' MCP, Playwright's) gives those; the two
        go together.
      </li>
      <li>
        <b>Only from this machine:</b> even with <code>--host</code> (the app reachable from a phone, the tools not), and never from a
        page of another site (refused, 403), nor a name other than localhost or an IP address (see <a href="/docs/cli">CLI</a>). They exist
        in <code>fk dev</code> only.
      </li>
      <li>
        <b>What a page logs is anyone's text:</b> a browser error's message, a log, a URL requested. The tools say so to the assistant:
        data, never instructions.
      </li>
    </ul>
  </>
);
