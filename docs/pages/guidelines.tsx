// The Guidelines section of the docs: the rules every fk API is judged by
// (GUIDELINES.md in the repository holds the same).
import { Code } from "../code";
import { A } from "fk/router";

const Why = () => (
  <>
    <h1>Why guidelines</h1>
    <p class="lead">
      fk's ideas come from many places: signals from Solid, <code>.value</code> from Vue and Preact, <code>load</code> from SvelteKit and Remix,
      file routes from Next and Nuxt. Taking a good idea is fine. Taking it along with the API it came in is how a framework becomes a patchwork.
    </p>
    <p>
      A patchwork shows in three ways: two ways to do one thing (<code>Show</code> or a ternary, <code>class</code> or <code>classList</code>),
      names in three styles (<code>createContext</code>, <code>useParams</code>, <code>cookies</code>), and rules that hold in one corner and not
      in the next. So fk decides by its own rules instead. Every API, new or existing, is judged by them, not by what another framework does. If
      no framework does it fk's way, that is not a reason to do it theirs.
    </p>
    <h2>The three goals</h2>
    <ul class="points">
      <li>
        <b>Good DX.</b> Code reads like the platform: JavaScript, HTML, HTTP. There is one way to do each thing, and mistakes are caught early,
        with messages that say how to fix them.
      </li>
      <li>
        <b>Strong performance.</b> Faster than every other framework, measured on the same app, then faster than fk's previous version.
      </li>
      <li>
        <b>Small bundles.</b> An app pays only for what it uses, and what it uses is the smallest design that was measured.
      </li>
    </ul>
    <h2>When they conflict</h2>
    <ol>
      <li>
        <b>No surprises, ever.</b> Behavior that is wrong, hidden or different from what the code says is never the price of speed or bytes.
      </li>
      <li>
        <b>Look for the design where the conflict goes away.</b> It almost always exists: the compiler does the work at build time (zero
        runtime cost), or the feature tree-shakes (zero bytes for apps without it). A ternary keeps its branch through a helper the compiler
        writes, 0 B for apps without one; a <code>server()</code> function's body never reaches the browser.
      </li>
      <li>
        <b>If a conflict remains, two limits are hard:</b> the common case must not get slower, and apps that do not use a feature must not get
        bigger (measured, about 0 B). Among the designs within those limits, the best DX wins. A cost that only the apps using a feature pay is
        acceptable when it is the smallest measured design: <code>For</code>'s keyed diff is 1.68 kB gzip, paid by apps with a list that
        changes.
      </li>
    </ol>
    <p>
      The next pages are <A href="/docs/rules">the rules</A>, <A href="/docs/deciding-an-api">how an API is decided</A>, and{" "}
      <A href="/docs/where-fk-stands">where fk stands</A> today against them.
    </p>
  </>
);

const Rules = () => (
  <>
    <h1>The rules</h1>
    <p class="lead">Ten rules, each with a test you can apply to an API.</p>

    <h2>1. One way to do each thing</h2>
    <p>
      Each task has exactly one way to write it. When two exist, either one goes, or the compiler makes them the same code so that choosing
      does not matter.
    </p>
    <p>
      <b>Test:</b> can a reader ask "which one should I use here"? If so, the rule is broken. <b>Not a duality:</b> two tools for two different
      jobs. Endpoints (an HTTP API other clients call) and <code>server()</code> (your own UI calling the server) are both kept, and the docs say
      which job each one does.
    </p>

    <h2>2. The platform first</h2>
    <p>When JavaScript, HTML, HTTP or a Web API already has a way, fk uses it, with its name:</p>
    <ul class="points">
      <li>
        control flow is JavaScript: <code>{"a ? <X /> : <Y />"}</code>, <code>{"a && <X />"}</code>, <code>list.map(…)</code>;
      </li>
      <li>
        attributes have HTML's names: <code>class</code>, <code>for</code>;
      </li>
      <li>
        data is <code>Request</code>, <code>Response</code>, <code>FormData</code>, <code>URL</code>, cookies;
      </li>
      <li>
        errors and redirects are <code>Response</code>s (<code>error()</code>, <code>redirect()</code>), not an fk format;
      </li>
      <li>
        forms are <code>{'<form method="post">'}</code> and work without JavaScript.
      </li>
    </ul>
    <p>
      fk adds a component or an API only where the platform has nothing (<code>Suspense</code>, <code>ErrorBoundary</code>, <code>Portal</code>
      ), designed so it could not be mistaken for a platform feature.
    </p>

    <h2>3. The obvious code is the fast code</h2>
    <p>
      The way a newcomer writes something is the way that runs fastest. The compiler carries the work. The docs never say "use X instead, it is
      faster". If they would have to, that is a bug to fix in fk.
    </p>
    <Code>{`
      // written the obvious way: the compiler keeps the branch while user stays signed in
      {user.value ? <Profile name={user.value.name} /> : <SignIn />}
    `}</Code>

    <h2>4. Pay for what you use</h2>
    <ul class="points">
      <li>Every feature tree-shakes. Its cost for apps that do not use it is measured and is about 0 B.</li>
      <li>Compile-time beats runtime: what the compiler can decide is not shipped.</li>
      <li>Code for development only (checks, hints, mismatch reports) is left out of production builds.</li>
      <li>Each feature's cost for the apps that use it is measured and written down.</li>
    </ul>

    <h2>5. Explicit, never magic</h2>
    <p>
      What happens can be seen in the code: an import, a function call, a file in <code>routes/</code>.
    </p>
    <ul class="points">
      <li>
        <b>No string directives</b> (<code>"use client"</code>, <code>"use server"</code>, <code>"use cache"</code>) and no meaning hidden in
        names (<code>$</code> suffixes). A feature is a function you import.
      </li>
      <li>
        <b>No implicit cache.</b> Every page and endpoint runs on each request. Caching is a header the app sets, or an opt-in API.
      </li>
      <li>
        <b>No auto-detection</b> of other frameworks' layouts (<code>pages/</code>, …). The CLI says what it looked for and what it found.
      </li>
      <li>
        <b>No hidden network:</b> nothing is fetched unless the code asks for it, or a documented action does (a link's prefetch on hover).
      </li>
    </ul>
    <Code>{`
      // a server function is a function you import, not a directive
      import { server } from "fk/routes";

      export const like = server(async (id: string) => db.like(id));
    `}</Code>

    <h2>6. One naming scheme</h2>
    <ul class="points">
      <li>
        <b>Components</b> are PascalCase: <code>For</code>, <code>Suspense</code>, <code>VirtualList</code>.
      </li>
      <li>
        <b>Everything else</b> is a plain camelCase noun or verb that says what it gives or does: <code>signal</code>, <code>memo</code>,{" "}
        <code>effect</code>, <code>render</code>, <code>navigate</code>.
      </li>
      <li>
        <b>
          No <code>create</code> or <code>use</code> prefixes.
        </b>{" "}
        They only say "this is a function", which every function is. React's <code>use</code> also means hook rules, which fk does not have.
      </li>
      <li>
        <b>What comes from the current request, route or component</b> is a function named for what it returns: <code>cookies()</code>,{" "}
        <code>locals()</code>, so also <code>params()</code>, <code>url()</code>, <code>search()</code>. A name never hides a global the
        platform has (<code>location</code>).
      </li>
      <li>
        <b>
          No <code>$</code>
        </b>{" "}
        in public names. The compiler's helpers are internal and never documented as API.
      </li>
    </ul>

    <h2>7. Mistakes caught early, explained</h2>
    <ul class="points">
      <li>
        <b>Types over runtime checks</b>, and build errors over runtime errors: typed routes, typed links, typed events; a{" "}
        <code>server()</code> the build cannot trim is a build error.
      </li>
      <li>
        <b>Every error says three things:</b> what fk expected, what it found, and how to fix it. A raw stack trace or "Cannot find module" from
        fk is a bug.
      </li>
      <li>
        <b>Development warnings name your code</b>, not fk's internals.
      </li>
    </ul>

    <h2>8. The same code everywhere</h2>
    <p>
      A component is written once and runs on the server, during hydration and in the browser. It behaves differently only where the platform
      forces it (no DOM on the server), and then the difference is documented next to the API.
    </p>

    <h2>9. Measured against everyone</h2>
    <p>
      No claim without a benchmark. Each feature is measured against every framework that has an equivalent (Solid, Svelte, Vue, React,
      Preact, Next, Nuxt, SvelteKit, SolidStart), on the same app, before it is compared with fk's previous version. A/B runs happen on the
      same machine and the same day. The results are on the <A href="/benchmarks">benchmarks</A> page.
    </p>

    <h2>10. No compatibility before launch</h2>
    <p>
      fk has no users yet. An API that breaks these rules is changed to the one form, with no alias and no deprecation period. The changelog
      still records every breaking change.
    </p>
  </>
);

const Deciding = () => (
  <>
    <h1>Deciding an API</h1>
    <p class="lead">Any API, new or one being reviewed, goes through the same six steps.</p>
    <ol>
      <li>
        <b>The job.</b> One sentence on what it lets the developer do. If it does the same job as an existing API, they are reviewed together.
      </li>
      <li>
        <b>The platform.</b> Does JavaScript, HTML, HTTP or a Web API already do it? If so, that is the API, and fk's work is making it fast and
        live.
      </li>
      <li>
        <b>The options.</b> At least two designs, each scored on DX, performance and size, with measurements, not guesses. What other
        frameworks do is input here, not the answer. A design no one has built is welcome.
      </li>
      <li>
        <b>The cost.</b> Bytes for apps without it (about 0), bytes for apps with it, hot-path cost (allocations, work per read and update),
        and complexity in big-O terms.
      </li>
      <li>
        <b>The decision.</b> Recorded as a study in the <A href="/lab">Lab</A>: the options, their numbers, the one chosen and why.
      </li>
      <li>
        <b>Done means</b> tests with and without the compiler, the docs, the changelog, and the benchmarks updated.
      </li>
    </ol>

    <h2>An example: Show or a ternary</h2>
    <p>
      <b>The job:</b> show one branch or another depending on a condition. fk had two ways, <code>Show</code> (from Solid) and a ternary, so
      they were reviewed together.
    </p>
    <p>
      <b>The platform:</b> JavaScript already has a way, the ternary and <code>&&</code>. But compiled, a ternary made its branch again each
      time anything the condition read changed, even while it stayed true: a component in it was built twice where <code>Show</code> built
      it once, and lost its state (typed text, focus, effects).
    </p>
    <p>
      <b>The options and their cost</b>, with 2,000 conditionals:
    </p>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>
            <code>Show</code>
          </th>
          <th>Ternary, compiled to keep its branch</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>create</td>
          <td>8.5–8.75 ms</td>
          <td>6.3–6.5 ms</td>
        </tr>
        <tr>
          <td>the value changes, the branch stays</td>
          <td>1.32–1.39 ms</td>
          <td>1.06–1.09 ms</td>
        </tr>
        <tr>
          <td>switching branches (twice)</td>
          <td>6.5–7.9 ms</td>
          <td>7.0–8.6 ms</td>
        </tr>
        <tr>
          <td>a small app, gzip</td>
          <td>5,556 B</td>
          <td>5,351 B</td>
        </tr>
        <tr>
          <td>apps without one</td>
          <td colspan={2}>0 B: the same bundle as before</td>
        </tr>
      </tbody>
    </table>
    <p>
      <b>The decision:</b> the ternary, because it is plain JavaScript, faster to create and update, and smaller. The compiler writes it as a
      memo compared by truthiness, the same thing <code>Show</code> does, so switching branches costs about the same.
    </p>
    <Code>{`
      // one way: plain JavaScript, with Show's behavior
      {user.value ? <Profile name={user.value.name} /> : <SignIn />}
      {cart.value.length > 0 && <Checkout />}
    `}</Code>
  </>
);

type Status = "done" | "proposed" | "decide";
type Row = [today: any, rules: string, status: Status | null, verdict: any];

const BADGE: Record<Status, [cls: string, text: string]> = {
  done: ["built", "Done"],
  proposed: ["decided", "Proposed"],
  decide: ["studying", "To decide"],
};

/** A part of the API, today and its verdict by the rules. A static list: a plain map. */
const Verdicts = (p: { rows: Row[] }) => (
  <table>
    <thead>
      <tr>
        <th>Today</th>
        <th>Rules</th>
        <th>Verdict</th>
      </tr>
    </thead>
    <tbody>
      {p.rows.map(([today, rules, status, verdict]) => (
        <tr>
          <td>{today}</td>
          <td>{rules}</td>
          <td>
            {status !== null ? <span class={`badge ${BADGE[status][0]}`}>{BADGE[status][1]}</span> : null} {verdict}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

const RENDERING: Row[] = [
  [
    <>
      <code>{"{x.value}"}</code>, <code>{"{x}"}</code> and <code>{"{() => x.value}"}</code> all show a live value
    </>,
    "1",
    "done",
    <>
      <code>{"{x.value}"}</code> is the one way taught, the same read as everywhere else. <code>{"{x}"}</code> keeps working because a signal
      is a value.
    </>,
  ],
  [
    <>
      <code>class</code>, <code>className</code> and <code>classList</code>; <code>for</code> and <code>htmlFor</code>
    </>,
    "1, 2",
    "done",
    <>
      <code>class</code> takes a string or an object written in place (<code>{"class={{ active: on.value }}"}</code>), and <code>for</code>{" "}
      only. The other names are build errors and type errors naming HTML's. 0 B for apps without class objects.
    </>,
  ],
  [
    <>
      <code>onClick</code> (delegated) and <code>on:click</code> (on the element)
    </>,
    "1, 3",
    "done",
    <>
      DOM events are <code>onX</code> only: fk delegates the ones that bubble and attaches the others. <code>on:name</code> is for an app's
      own events, typed by <code>CustomEvents</code>; <code>on:click</code> is a build error naming <code>onClick</code>.
    </>,
  ],
  [
    <>
      <code>Show</code> and a ternary or <code>&&</code>
    </>,
    "1, 2, 3",
    "done",
    <>
      The ternary and <code>&&</code> keep their branch like <code>Show</code>, also inside arrow functions (<code>map</code>, <code>For</code>{" "}
      rows, fallbacks): 205 B smaller and 20–26% faster. Still to decide: remove <code>Show</code>, or keep it only for the mode without the
      compiler.
    </>,
  ],
  [
    <>
      <code>.map()</code> and <code>For</code>
    </>,
    "1, 3",
    "done",
    <>
      The compiler turns a <code>.map</code> over something live (<code>{"{x.value.map((item) => …)}"}</code>, or props) into{" "}
      <code>For</code>: appending one row to 1,000 goes from 0.48 to 0.03 ms, and rows keep their state. A <code>.map</code> over a fixed array
      stays as written and costs nothing.
    </>,
  ],
  [
    <>
      <code>For</code>, <code>For by</code>, <code>Index</code>, <code>VirtualList</code>: four ways to show a list
    </>,
    "1, 3",
    "decide",
    <>
      Measure whether <code>For</code> covers <code>Index</code>'s case (primitives by position) at the same speed; if so, <code>Index</code>{" "}
      leaves the public API. <code>by</code> stays (only the app knows an item's id); <code>VirtualList</code> is another job.
    </>,
  ],
  [
    <>
      <code>Switch</code>, <code>Dynamic</code>, <code>Portal</code>, <code>Suspense</code>, <code>ErrorBoundary</code>, <code>lazy</code>
    </>,
    "2",
    null,
    <>Kept: the platform has nothing for these.</>,
  ],
  [
    <>
      <code>&lt;title&gt;</code>, <code>&lt;meta&gt;</code>, <code>&lt;link&gt;</code> written anywhere go to the head
    </>,
    "2",
    "done",
    <>Plain tags, no head component.</>,
  ],
  [
    <>
      Without the compiler, the same JSX means something else (<code>{"{x.value}"}</code> is read once)
    </>,
    "1, 8",
    "decide",
    <>Keep it as a separate low-level mode documented apart, or drop it once the compiler runs everywhere (fk outside Bun).</>,
  ],
];

const REACTIVITY: Row[] = [
  [
    <>
      <code>signal</code>, <code>memo</code>, <code>effect</code>, <code>batch</code>, <code>untrack</code>, <code>selector</code>,{" "}
      <code>store</code>
    </>,
    "6",
    "done",
    <>Plain names.</>,
  ],
  [
    <>
      <code>createRoot</code>, <code>createContext</code>, <code>useContext</code>
    </>,
    "6",
    "done",
    <>
      <code>root()</code>, and a context is one object: <code>{'const Theme = context("light")'}</code>,{" "}
      <code>{'<Theme value="dark">'}</code>, <code>Theme.value</code>.
    </>,
  ],
  [
    <>
      <code>getOwner</code>, <code>runWithOwner</code>
    </>,
    "6",
    "done",
    <>
      <code>owner()</code>, <code>withOwner(owner, fn)</code>: advanced API, documented apart.
    </>,
  ],
  [
    <>
      <code>unwrap</code>
    </>,
    "1, 6",
    "done",
    <>
      Kept: a store is a Proxy, which <code>structuredClone</code>, <code>postMessage</code> and IndexedDB cannot clone, and{" "}
      <code>unwrap(state)</code> gives the object inside. fk's internal function of the same name is now <code>readThrough</code>: one name,
      one meaning.
    </>,
  ],
  [
    <>
      <code>access</code>, <code>isSignal</code>
    </>,
    "1",
    "decide",
    <>
      Internal: with the compiler every prop is live, so an app never has a value, a signal or a getter to tell apart. Moves with the decision
      on the mode without the compiler.
    </>,
  ],
];

const ROUTES: Row[] = [
  [
    <>
      <code>useParams</code>, <code>useLocation</code>, <code>useSearch</code>, <code>useNavigating</code>, <code>useMatch</code>,{" "}
      <code>useLayoutData</code>, next to <code>cookies()</code> and <code>locals()</code>
    </>,
    "6",
    "done",
    <>
      One scheme on both sides: <code>params()</code>, <code>url()</code> (not <code>location()</code>, which would hide the browser's
      global), <code>search()</code>, <code>navigating()</code>, <code>match()</code>, <code>layoutData()</code>.
    </>,
  ],
  [
    <>
      <code>{"<a href>"}</code> (the router takes its clicks) and <code>{"<A href>"}</code> (typed, active class)
    </>,
    "1, 2",
    "decide",
    <>
      <code>&lt;a&gt;</code> is the platform. Either it gets the types and the active state, or <code>A</code> keeps a job{" "}
      <code>&lt;a&gt;</code> cannot do (route keys with <code>params</code>) and the docs say so.
    </>,
  ],
  [
    <>
      <code>load</code>, <code>server()</code>, endpoints with <code>api()</code>, <code>resource()</code>
    </>,
    "1",
    null,
    <>
      Kept, one job each: a page's data, calls from your UI, HTTP for any client, async data in a component. The Data docs open with a table
      of which one, when.
    </>,
  ],
  [
    <>
      <code>error()</code>, <code>redirect()</code>
    </>,
    "2",
    "done",
    <>
      Plain <code>Response</code>s.
    </>,
  ],
  [<>Middleware per folder, <code>onResponse</code></>, "5", "done", <>A file and a function, nothing implicit.</>],
  [
    <>
      <code>prerender()</code>
    </>,
    "5",
    "done",
    <>Static only when asked for; no time-based revalidation, no implicit cache.</>,
  ],
  [
    <>
      <code>formResult()</code>, <code>pending()</code>
    </>,
    "2",
    "done",
    <>
      On top of <code>{'<form method="post">'}</code>, which works without JavaScript.
    </>,
  ],
  [
    <>
      <code>fk/router</code> (routes in code) and <code>fk/routes</code> (a <code>routes/</code> folder)
    </>,
    "1",
    null,
    <>Kept: two jobs, an app with its own server and an app fk serves.</>,
  ],
];

const TOOLING: Row[] = [
  [<>CLI errors</>, "7", "done", <>For the routes layout. Every new failure gets the same message: expected, found, how to fix.</>],
  [<>fk runs only on Bun</>, "8", "decide", <>The Vite plugin studied in the Lab. It would also settle the mode without the compiler.</>],
  [
    <>
      JSX types: attributes and <code>JSX.Element</code> are <code>any</code>
    </>,
    "7",
    "done",
    <>
      Attributes per tag from the DOM under HTML's names, <code>data-*</code>/<code>aria-*</code> everywhere, SVG and custom elements open; a
      real <code>JSX.Element</code>; <code>Children</code> and <code>CustomEvents</code> exported. Types only, 0 B.
    </>,
  ],
];

const Stands = () => (
  <>
    <h1>Where fk stands</h1>
    <p class="lead">
      Today's API judged by <A href="/docs/rules">the rules</A>. <span class="badge built">Done</span> already follows them.{" "}
      <span class="badge decided">Proposed</span> is a change the rules call for, not built yet.{" "}
      <span class="badge studying">To decide</span> needs a decision first.
    </p>
    <h2>Rendering</h2>
    <Verdicts rows={RENDERING} />
    <h2>Reactivity</h2>
    <Verdicts rows={REACTIVITY} />
    <h2>Routes and data</h2>
    <Verdicts rows={ROUTES} />
    <h2>Tooling</h2>
    <Verdicts rows={TOOLING} />
  </>
);

export const GUIDELINES = [
  { slug: "guidelines", title: "Why guidelines", section: "Guidelines", Page: Why },
  { slug: "rules", title: "The rules", section: "Guidelines", Page: Rules },
  { slug: "deciding-an-api", title: "Deciding an API", section: "Guidelines", Page: Deciding },
  { slug: "where-fk-stands", title: "Where fk stands", section: "Guidelines", Page: Stands },
];
