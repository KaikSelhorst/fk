// How fk works: one component followed from its .tsx file to the page, in
// the browser and on the server. The compiled code shown is the compiler's
// real output for the Counter below (only laid out on more lines).
import { onMount, signal } from "fk";
import { Code } from "../code";

const STEPS = [
  { id: "write", n: "1", title: "You write", where: "Counter.tsx" },
  { id: "compile", n: "2", title: "The compiler", where: "src/compiler/" },
  { id: "bundle", n: "3", title: "The bundle", where: "fk dev · fk build" },
  { id: "render", n: "4", title: "First render", where: "src/dom.ts" },
  { id: "update", n: "5", title: "An update", where: "src/reactive.ts" },
  { id: "server", n: "6", title: "On the server", where: "fk/server" },
  { id: "hydrate", n: "7", title: "Hydration", where: "hydrate()" },
];

const Step = (p: { id: string; children?: any }) => {
  const s = STEPS.find((x) => x.id === p.id)!;
  return (
    <section class="arch-step" id={s.id}>
      <div class="arch-num">{s.n}</div>
      <div class="arch-body">
        <p class="eyebrow">{s.where}</p>
        <h2>{s.title}</h2>
        {p.children}
      </div>
    </section>
  );
};

/** The same Counter, live: every change fk makes to its DOM is counted. */
const LiveCounter = () => {
  const count = signal(0);
  const changes = signal(0);
  const last = signal("none yet");
  let box!: HTMLDivElement;
  onMount(() => {
    new MutationObserver((records) => {
      changes.value += records.length;
      const r = records[records.length - 1]!;
      last.value =
        r.type === "characterData"
          ? `text node: "${r.oldValue}" → "${(r.target as Text).data}"`
          : r.type === "childList"
            ? "nodes added or removed"
            : `attribute ${r.attributeName}`;
    }).observe(box, { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true });
  });
  return (
    <div class="arch-demo">
      <div class="arch-demo-app" ref={(el) => (box = el)}>
        <div class="counter">
          <p>Clicks: {count.value}</p>
          <button onClick={() => count.value++}>+1</button>
        </div>
      </div>
      <dl class="arch-demo-log">
        <dt>DOM changes so far</dt>
        <dd>{changes.value}</dd>
        <dt>the last one</dt>
        <dd>{last.value}</dd>
      </dl>
    </div>
  );
};

export const Architecture = () => (
  <>
    <title>Architecture · fk</title>
    <meta name="description" content="How fk works: one component from its .tsx file to the page, in the browser and on the server." />
    <header class="arch-head">
      <p class="eyebrow">Architecture</p>
      <h1>From a .tsx file to the page</h1>
      <p class="lead">
        One small component, followed through every step: what the compiler makes of it, what goes in the bundle, what the browser does the
        first time, what a click costs, and the same component rendered on the server and taken over in the browser.
      </p>
    </header>

    <nav class="arch-flow" aria-label="Steps">
      <div class="arch-lane">
        <span class="arch-lane-name">build</span>
        <a href="#write">1 · You write</a>
        <a href="#compile">2 · Compiler</a>
        <a href="#bundle">3 · Bundle</a>
      </div>
      <div class="arch-lane">
        <span class="arch-lane-name">browser</span>
        <a href="#render">4 · First render</a>
        <a href="#update">5 · An update</a>
      </div>
      <div class="arch-lane">
        <span class="arch-lane-name">server</span>
        <a href="#server">6 · HTML</a>
        <a href="#hydrate">7 · Hydration</a>
      </div>
    </nav>

    <Step id="write">
      <p>
        A component is a function that runs <b>once</b>. Its JSX reads a prop and a signal; nothing here says which parts are dynamic: the
        compiler works it out.
      </p>
      <Code title="Counter.tsx">{`
        import { signal } from "fk";

        export const Counter = (p: { label: string }) => {
          const count = signal(0);
          return (
            <div class="counter">
              <p>{p.label}: {count.value}</p>
              <button onClick={() => count.value++}>+1</button>
            </div>
          );
        };
      `}</Code>
    </Step>

    <Step id="compile">
      <p>
        <code>fk dev</code> and <code>fk build</code> run the fk plugin on every <code>.tsx</code> file. Bun compiles JSX but exposes no syntax
        tree, so the compiler scans the source itself: <code>scanner.ts</code> finds where JSX starts and ends and parses it,{" "}
        <code>codegen.ts</code> writes JavaScript, <code>live.ts</code> decides which expressions can change. This is its real output:
      </p>
      <Code title="Counter.tsx, compiled for the browser">{`
        _$delegate("click"); // one listener on document for every click
        import { signal } from "fk";

        export const Counter = (p: { label: string }) => {
          const count = signal(0);
          return _$tpl(_tmpl$1, _wire$1, (_$i) =>
            _$i === 0 ? (p.label) : _$i === 1 ? (count) : (() => count.value++));
        };

        // the static HTML, parsed once; <!> marks where each expression goes
        var _c$1; function _tmpl$1() {
          return (_c$1 || (_c$1 = _$template(
            '<div class="counter"><p><!>: <!></p><button>+1</button></div>', 0, 3)))();
        }

        // finds the dynamic nodes in a clone and wires each expression to its place
        function _wire$1(r, v) {
          const n1 = r.firstChild, n2 = _$m(n1.firstChild), n3 = n2.nextSibling,
                n4 = _$m(n3.nextSibling), n5 = n1.nextSibling;
          _$insert(n1, v, n2, false, 2, 0); // {p.label}
          _$insert(n1, v, n4, false, 1, 1); // {count.value}
          _$on(n5, "$$click", v(2));        // onClick
        }
      `}</Code>
      <ul class="points">
        <li>
          <b>A template.</b> Everything that never changes (the <code>div</code>, the <code>p</code>, the button and its text) becomes one HTML
          string, parsed once and cloned for each instance with <code>cloneNode</code>.
        </li>
        <li>
          <b>One getter per instance.</b> The expressions become the branches of <code>(_$i) =&gt; …</code>: no closure per expression.
        </li>
        <li>
          <b>
            <code>count.value</code> is passed as <code>count</code>
          </b>{" "}
          (the <code>1</code> before its index says so): the runtime gets the signal itself and can bind it directly.
        </li>
        <li>
          <b>Events are resolved now.</b> <code>onClick</code> is a delegated event: the element only stores its handler (<code>$$click</code>
          ).
        </li>
      </ul>
    </Step>

    <Step id="bundle">
      <p>
        Bun bundles the compiled modules: <code>Bun.build</code> for <code>fk build</code>, Bun's dev server for <code>fk dev</code>. There is
        no other tool in between.
      </p>
      <ul class="points">
        <li>
          <b>Only what is used.</b> The helpers are plain exports, so the bundler keeps only those the compiled code calls. The router (
          <code>fk/router</code>), the virtual list (<code>fk/virtual</code>), the server, stores, resources and head tags are each in the bundle only when the app uses them: a whole app
          of 1,000 rows is 8 kB gzip, framework included.
        </li>
        <li>
          <b>In development</b> the plugin also ends each module that defines components with{" "}
          <code>$register(file, {"{ Counter }"})</code>: a save runs the module again, and every <code>Counter</code> on the page renders the
          new code in place (hot components). A production build has none of it.
        </li>
        <li>
          <b>With a server</b> the same files are compiled twice: for the browser (above) and for the server (step 6). With{" "}
          <code>routes/</code>, the browser's build also drops each route's <code>load</code> and what only it imports.
        </li>
      </ul>
    </Step>

    <Step id="render">
      <p>
        <code>{"render(<Counter label=\"Clicks\" />, el)"}</code> calls <code>Counter</code> once. It returns a template descriptor, which{" "}
        <code>insert()</code> turns into DOM:
      </p>
      <ol class="points arch-ol">
        <li>
          <code>_tmpl$1()</code> clones the parsed HTML (the first call parses it into a <code>&lt;template&gt;</code>).
        </li>
        <li>
          <code>_wire$1</code> walks the clone with <code>firstChild</code> / <code>nextSibling</code> to the three dynamic places.
        </li>
        <li>
          Each <code>$insert</code> <b>probes</b> its expression: evaluates it once and records which signals it read.
          <ul>
            <li>
              <code>p.label</code> reads no signal (the parent passed a string): it becomes plain text, with nothing kept to update it.
            </li>
            <li>
              <code>count</code> is a signal holding text: a text node is made and becomes the signal's <b>sink</b>, a node the signal writes
              itself. No effect, no closure.
            </li>
          </ul>
        </li>
        <li>
          <code>$on</code> stores the click handler on the button; the listener on <code>document</code> was added once, when the module
          loaded.
        </li>
      </ol>
      <p>
        That is all: the component has run and will not run again. What is left in memory is the DOM, the signal, and the link from the signal
        to its text node.
      </p>
    </Step>

    <Step id="update">
      <p>A click, from the event to the screen:</p>
      <ol class="points arch-ol">
        <li>
          The listener on <code>document</code> walks up from the target to the button and calls its <code>$$click</code>, inside a batch.
        </li>
        <li>
          <code>count.value++</code> writes the signal: <code>1</code> is not <code>0</code>, so its sinks are written:{" "}
          <code>text.data = "1"</code>.
        </li>
        <li>Nothing else runs: no component, no diff, no virtual DOM. One text node changes.</li>
      </ol>
      <p>Try it: this is the same component, with every change fk makes to its DOM counted as it happens.</p>
      <LiveCounter />
      <p>
        An expression that computes something (<code>{"{count.value * 2}"}</code>, <code>{"class={on.value ? \"on\" : \"\"}"}</code>) becomes a{" "}
        <b>binding</b> instead: the write marks it dirty, and the flush runs it and writes its node only if the value changed. Memos are lazy
        and stop the update where a value stays the same; parents run before their children, so no binding ever sees a half-updated state.
      </p>
    </Step>

    <Step id="server">
      <p>
        For the server, the same file is compiled with the plugin's <code>ssr</code> option. There is no DOM there: the template becomes a
        function that concatenates strings, with the same slots as the browser's.
      </p>
      <Code title="Counter.tsx, compiled for the server">{`
        export const Counter = (p: { label: string }) => {
          const count = signal(0);
          return _$tpl(_tmpl$1, null, (_$i) =>
            _$i === 0 ? (p.label) : ((count).value)); // no click handler on the server
        };

        function _tmpl$1(v) {
          return '<div class="counter"><p>' + _$sh(v(0)) + ": " + _$sh(v(1)) + "</p><button>+1</button></div>";
        }
      `}</Code>
      <p>
        <code>renderToResponse</code> renders the app, waits for what it started loading (resources, lazy components), and streams the page:
        first what loads outside any <code>Suspense</code>, then each boundary's content when its data arrives. The Counter becomes:
      </p>
      <Code lang="sh" title="the HTML">{`
        <div class="counter"><p><!--[-->Clicks<!---->: <!--[-->0<!----></p><button>+1</button></div>
      `}</Code>
      <p>
        The comments mark where each expression's content begins and ends, so the browser can find it again. Resources' values go after the
        markup in a <code>&lt;script type="fk/data"&gt;</code>: the browser does not load them a second time.
      </p>
    </Step>

    <Step id="hydrate">
      <p>
        In the browser, <code>{"hydrate(() => <App />)"}</code> runs the components once, as <code>render</code> would, but takes over the
        nodes the server wrote instead of creating them:
      </p>
      <ol class="points arch-ol">
        <li>
          Nodes are created in document order, so a cursor over the server's markup hands over the node in place wherever one would be
          created.
        </li>
        <li>
          The same <code>_wire$1</code> runs; <code>_$m</code> skips each expression's server content up to its marker, and the text{" "}
          <code>"0"</code> becomes the signal's sink, as in step 4.
        </li>
        <li>
          The button gets its handler. No node is created again: focus, scroll and what was typed stay as they are.
        </li>
      </ol>
      <p>
        In development, what the browser renders differently from the server is reported in the console; a production build trusts the
        server's markup and skips the checks. From here on, an update is step 5.
      </p>
    </Step>

    <section class="arch-more">
      <h2>Going further</h2>
      <p>
        <code>ARCHITECTURE.md</code> in the repository describes each part in more depth (the reactive core's push-pull propagation, lists,
        the router, streaming), and <code>OPTIMIZATIONS.md</code> records every optimization measured, kept or dropped, and why.
      </p>
    </section>
  </>
);
