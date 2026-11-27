// The guides: each a page of the docs, listed in order (the sidebar and the
// routes come from GUIDES).
import { Code } from "../code";
import { AnimationDemo, CounterDemo, NavigationFlow, ServerFunctionFlow, SignalFlow, StreamingFlow } from "./diagrams";

const Intro = () => (
  <>
    <h1>Introduction</h1>
    <p class="lead">
      fk is a reactive web framework for Bun. Components run once; every expression in their JSX keeps up with the signals it reads, and only
      that text, attribute or branch changes. There is no virtual DOM to diff.
    </p>
    <p>It aims at three things at once, each measured against Solid, Svelte, Vue and React:</p>
    <ul class="points">
      <li>
        <b>Light.</b> A whole app of 1,000 rows is 8 kB gzip, framework included. What an app does not use is not in its bundle: the router, the
        server, stores and head tags are each paid only when used.
      </li>
      <li>
        <b>Fast.</b> The fastest in most of what we measure: lists, signals, async data, routing, rendering on the server and hydrating.
      </li>
      <li>
        <b>Simple.</b> Plain JSX, plain HTML tags (a <code>&lt;title&gt;</code> anywhere goes to the head), one CLI with nothing to configure.
      </li>
    </ul>
    <Code>{`
      import { render, signal } from "fk";

      const count = signal(0);

      render(
        <button onClick={() => count.value++}>clicked {count.value} times</button>,
        document.getElementById("app")!,
      );
    `}</Code>
    <p>
      The component above never runs again: a click writes the signal, and fk updates the one text node that shows it. Here it is, live:
    </p>
    <CounterDemo />
    <h2>Where to go</h2>
    <ul class="points">
      <li>
        <b>Start an app:</b> <a href="/docs/installation">Installation</a>, then the <a href="/docs/quick-start">Quick start</a>.
      </li>
      <li>
        <b>How components work:</b> <a href="/docs/reactivity">Reactivity</a>, <a href="/docs/components">Components</a>,{" "}
        <a href="/docs/control-flow">Control flow</a>, <a href="/docs/lists">Lists</a>.
      </li>
      <li>
        <b>A site with pages and data:</b> <a href="/docs/file-routing">File routing</a>,{" "}
        <a href="/docs/server-functions">Server functions</a>, <a href="/docs/forms">Forms</a>, <a href="/docs/middleware">Middleware</a>,{" "}
        <a href="/docs/sessions">Sessions</a>.
      </li>
      <li>
        <b>How it compares:</b> the <a href="/benchmarks">benchmarks</a>, every number measured in the repository; and what is being
        designed next, in the <a href="/lab">Lab</a>.
      </li>
    </ul>
  </>
);

const Install = () => (
  <>
    <h1>Installation</h1>
    <p>
      fk runs on <a href="https://bun.sh">Bun</a> (tested with 1.4.4), and on Bun only: its dev server, its builds and its production
      server are Bun's. That is where its numbers come from (a build in ~50 ms, a save in 56 ms) and why it has no other dependency: Bun
      transpiles, serves and bundles the app. Node, Deno and other bundlers are not supported. It is not on npm (the name <code>fk</code> there is another package): add it from its Git repository, at a release tag.
    </p>
    <Code lang="sh">{`
      bun add git+ssh://git@github.com/KaikSelhorst/fk.git#v0.45.0
    `}</Code>
    <p>
      To upgrade, add it again with the new tag. The <code>fk</code> command comes with it: <code>bunx fk</code>, or from the
      project's scripts.
    </p>
    <h2>TypeScript</h2>
    <p>
      JSX goes through fk's runtime and types, and fk's sources use the DOM's types (the <code>tsconfig.json</code> of{" "}
      <code>bun init</code> has only <code>ESNext</code>):
    </p>
    <Code title="tsconfig.json">{`
      {
        "compilerOptions": {
          "lib": ["ESNext", "DOM", "DOM.Iterable"],
          "jsx": "react-jsx",
          "jsxImportSource": "fk",
          "module": "Preserve",
          "moduleResolution": "bundler",
          "types": ["bun"]
        }
      }
    `}</Code>
    <h2>A first page</h2>
    <Code title="index.html">{`
      <!doctype html>
      <html>
        <head><meta charset="utf-8" /><title>App</title></head>
        <body>
          <div id="app"></div>
          <script type="module" src="./main.tsx"></script>
        </body>
      </html>
    `}</Code>
    <Code title="main.tsx">{`
      import { render, signal } from "fk";

      const count = signal(0);

      render(<button onClick={() => count.value++}>clicked {count.value} times</button>, document.getElementById("app")!);
    `}</Code>
    <Code title="package.json">{`
      "scripts": {
        "dev": "fk dev index.html",
        "build": "fk build index.html"
      }
    `}</Code>
    <p>
      <code>bun run dev</code> serves it with hot components; <code>bun run build</code> writes the minified app to <code>dist/</code>. With no
      entry, <code>fk dev</code> and <code>fk build</code> look for a <code>routes/</code> folder or an <code>index.html</code> in the current
      folder. For pages rendered on the server (a <code>routes/</code> folder at the app's root, each file a page), see the{" "}
      <a href="/docs/quick-start">Quick start</a>.
    </p>
    <h2>Tests</h2>
    <p>
      <code>bun test</code> compiles JSX with fk's compiler, as <code>fk dev</code> and <code>fk build</code> do, once the plugin is
      loaded first. With no DOM in the tests, load the server's: the logic runs as it does anywhere, and a component is tested by the HTML
      the server writes for it.
    </p>
    <Code title="bunfig.toml">{`
      [test]
      preload = ["fk/ssr-plugin"]
    `}</Code>
    <Code title="cart.test.tsx">{`
      import { expect, test } from "bun:test";
      import { memo, signal } from "fk";
      import { renderToString } from "fk/server";
      import { Price } from "./Price";

      test("the total follows the items", () => {
        const items = signal([{ cents: 250 }, { cents: 199 }]);
        const total = memo(() => items.value.reduce((sum, i) => sum + i.cents, 0));
        expect(total.value).toBe(449);
        items.value = [...items.value, { cents: 1 }];
        expect(total.value).toBe(450);
      });

      test("Price renders its markup", async () => {
        expect(await renderToString(() => <Price cents={1999} />)).toContain('<b class="price">19.99</b>');
      });
    `}</Code>
    <Code lang="sh">{`
      $ bun test
       2 pass
       0 fail
    `}</Code>
    <p>
      Tests that click and type need a DOM, which Bun has not: with a DOM library of the app's choice loaded first, load the browser's
      plugin instead (one or the other: both at once compile a module twice).
    </p>
    <Code title="fk-preload.ts">{`
      import { plugin } from "bun";
      import { fk } from "fk/plugin";

      plugin(fk()); // bunfig.toml: [test] preload = ["<the DOM library's setup>", "./fk-preload.ts"]
    `}</Code>
  </>
);

const QuickStart = () => (
  <>
    <h1>Quick start</h1>
    <p>
      fk runs on Bun. An app is a <code>routes/</code> folder: each file a page, rendered on the server and hydrated in the browser, with
      nothing to configure.
    </p>
    <Code title="routes/index.tsx">{`
      export const load = () => db.posts(); // on the server only

      export default (p) => (
        <ul>
          <For each={p.data}>{(post) => <li>{post.title}</li>}</For>
        </ul>
      );
    `}</Code>
    <Code lang="sh">{`
      fk dev                             # in the folder with routes/: pages on the server, hot components
      fk build && bun dist/server.js     # production
    `}</Code>
    <p>A single-page app (rendered in the browser only) is an <code>index.html</code> and a module:</p>
    <Code lang="sh">{`
      fk dev index.html      # development server, hot components
      fk build index.html    # minified production build in dist/
    `}</Code>
    <p>Without routes/, a page rendered on the server is a server entry and a client entry:</p>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App";

      export default (request: Request) => renderToResponse(() => <App url={request.url} />, { request });
    `}</Code>
    <Code title="client.tsx">{`
      import { hydrate } from "fk";
      import { App } from "./App";

      hydrate(() => <App />);
    `}</Code>
    <Code lang="sh">{`
      fk dev server.tsx                           # rendered on the server, hot components
      fk build server.tsx && bun dist/server.js   # production
    `}</Code>
    <p>
      To add fk to a project and set up TypeScript and tests, see <a href="/docs/installation">Installation</a>.
    </p>
  </>
);

const Reactivity = () => (
  <>
    <h1>Reactivity</h1>
    <p>
      A <b>signal</b> holds a value; reading <code>.value</code> inside JSX, a memo or an effect subscribes to it, writing it updates what
      read it. A <b>memo</b> is a value computed from signals, recomputed only when they change and only if something reads it.
    </p>
    <Code>{`
      import { effect, memo, signal } from "fk";

      const first = signal("Ada");
      const last = signal("Lovelace");
      const full = memo(() => \`\${first.value} \${last.value}\`);

      effect(() => console.log(full.value)); // "Ada Lovelace"
      first.value = "Augusta";                // "Augusta Lovelace"
    `}</Code>
    <SignalFlow />
    <h2>In JSX</h2>
    <p>
      Every expression in JSX is live: a text, an attribute, a class, or a whole branch. The component itself runs once; only what an
      expression reads makes it run again, and only that expression.
    </p>
    <Code title="Counter.tsx">{`
      import { signal } from "fk";

      export const Counter = () => {
        const count = signal(0);
        const on = signal(false);
        console.log("runs once");                        // not on every click
        return (
          <div class={on.value ? "card on" : "card"}>    {/* the class follows on */}
            <button onClick={() => count.value++}>{count.value}</button>
            {count.value > 9 ? <b>ten or more</b> : null} {/* a branch: built when it changes side */}
            <input type="checkbox" checked={on.value} onChange={() => (on.value = !on.value)} />
          </div>
        );
      };
    `}</Code>
    <h2>Signals</h2>
    <p>
      <code>.value</code> reads (and subscribes, inside a memo, an effect or JSX) and writes. <code>.peek()</code> reads without
      subscribing. A write of an equal value (<code>===</code>) changes nothing; <code>equals</code> says what equal means, and{" "}
      <code>false</code> makes every write count.
    </p>
    <Code>{`
      const user = signal({ id: 1, name: "Ada" }, { equals: (a, b) => a.id === b.id });
      user.value = { id: 1, name: "Ada" };   // the same id: nothing runs
      user.value = { id: 2, name: "Grace" }; // its readers run

      const tick = signal(0, { equals: false });
      tick.value = 0;                         // runs its readers, the value the same

      effect(() => console.log(user.peek().name)); // logs once: peek() does not subscribe
    `}</Code>
    <h2>Memos</h2>
    <p>
      A memo computes only when something reads it, and once per change of what it read: written to and read again, it computes once more;
      written to and not read, never.
    </p>
    <Code>{`
      const side = signal(2);
      const area = memo(() => side.value ** 2); // nothing computed yet

      area.value; // 4: computed
      area.value; // 4: the same, not computed again
      side.value = 3;
      side.value = 4; // nothing read it: still not computed
      area.value; // 16: computed once, for the last value
    `}</Code>
    <p>
      Its function gets the value it returned before, for a value that builds on the last one:{" "}
      <code>{"memo((prev = 0) => prev + clicks.value)"}</code>.
    </p>
    <h2>Effects</h2>
    <p>
      An effect runs at once, then after each change of what it read, synchronously with the write (inside a <code>batch</code>, once at
      its end). It gets what it returned the time before, cleans up with <code>onCleanup</code> before each run, and the function{" "}
      <code>effect()</code> returns stops it. On the server, effects do not run: a page is written once.
    </p>
    <Code>{`
      const room = signal("lobby");

      const stop = effect((previous?: string) => {
        const socket = new WebSocket(\`/chat/\${room.value}/socket\`);
        onCleanup(() => socket.close()); // before the next run, and when stopped
        if (previous) console.log(\`left \${previous}\`);
        return room.value;               // the next run's previous
      });

      room.value = "games"; // closes the lobby's socket, opens the games' one: "left lobby"
      stop();               // closes it; writes to room no longer run it
    `}</Code>
    <p>
      An effect made in a component stops with it: <code>stop()</code> is for one made elsewhere, or stopped earlier.
    </p>
    <h2>Batching</h2>
    <p>
      Each write runs its readers at once. <code>batch()</code> groups writes: the readers run once, at its end, seeing all of them. An
      event handler (<code>onClick</code>, <code>onInput</code>…) is already a batch.
    </p>
    <Code>{`
      const first = signal("Ada"), last = signal("Lovelace");
      effect(() => console.log(\`\${first.value} \${last.value}\`));

      first.value = "Grace"; last.value = "Hopper"; // logs "Grace Lovelace", then "Grace Hopper"
      batch(() => {
        first.value = "Alan";
        last.value = "Turing";
      });                                           // logs "Alan Turing" once
    `}</Code>
    <h2>Reading without subscribing</h2>
    <p>
      <code>untrack(fn)</code> runs <code>fn</code> without subscribing to what it reads: a computation that depends on one signal and only
      looks at another. For a single signal, <code>.peek()</code> does the same.
    </p>
    <Code>{`
      const query = signal("");
      const page = signal(1);

      effect(() => {
        // a new query searches again; a page change alone does not
        search(query.value, untrack(() => page.value));
      });
    `}</Code>
    <h2>Selecting one of many</h2>
    <p>
      In a list where one row is selected, each row reading <code>{"selected.value === row.id"}</code> runs again on every selection: a
      thousand rows, a thousand runs. <code>selector(selected)</code> gives a function whose readers for a key run only when that key
      becomes, or stops being, the selected one: two rows.
    </p>
    <Code>{`
      const selected = signal(1);
      const isSelected = selector(selected);

      <For each={rows.value}>
        {(row) => <tr class={isSelected(row.id) ? "selected" : ""} onClick={() => (selected.value = row.id)}>…</tr>}
      </For>
      // selected 1 → 2: row 1 and row 2 update, the other 998 do not run
    `}</Code>
    <h2>Owners: what stops with what</h2>
    <p>
      What a component creates (its effects, memos, <code>onCleanup</code>s) belongs to it and stops with it. <code>root(fn)</code> makes an
      owner of its own, stopped by the <code>dispose</code> it gives <code>fn</code>: for something that lives outside any component.
    </p>
    <Code>{`
      const dispose = root((dispose) => {
        effect(() => document.title = \`\${unread.value} unread\`);
        onCleanup(() => console.log("stopped"));
        return dispose;
      });
      dispose(); // "stopped": its effect no longer runs
    `}</Code>
    <p>
      After an <code>await</code> the owner is gone (the code runs later, outside the component). <code>owner()</code> keeps it, and{" "}
      <code>withOwner(owner, fn)</code> runs code under it: what that code creates stops with the component and sees its context.
    </p>
    <Code>{`
      const Live = () => {
        const mine = owner();
        onMount(async () => {
          const feed = await connect();
          withOwner(mine, () => {
            onCleanup(() => feed.close()); // closed when Live goes, though made after the await
          });
        });
        return <p>…</p>;
      };
    `}</Code>
    <h2>At a glance</h2>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>signal(v)</code>
          </td>
          <td>a value; <code>.value</code> reads and writes, <code>.peek()</code> reads without subscribing</td>
        </tr>
        <tr>
          <td>
            <code>memo(fn)</code>
          </td>
          <td>a derived value, lazy and cached</td>
        </tr>
        <tr>
          <td>
            <code>effect(fn)</code>
          </td>
          <td>runs now and after each change of what it read (not on the server)</td>
        </tr>
        <tr>
          <td>
            <code>selector(source)</code>
          </td>
          <td>one subscription per key: selecting a row updates two rows, not all of them</td>
        </tr>
        <tr>
          <td>
            <code>batch</code>, <code>untrack</code>, <code>onCleanup</code>
          </td>
          <td>group writes, read without subscribing, run when the owner is disposed</td>
        </tr>
        <tr>
          <td>
            <code>root(fn)</code>
          </td>
          <td>an owner of its own for what <code>fn</code> creates, disposed by the function it is given</td>
        </tr>
        <tr>
          <td>
            <code>owner()</code>, <code>withOwner(owner, fn)</code>
          </td>
          <td>keep the current owner and run code under it later (after an <code>await</code>): what it creates is disposed with it and sees its context</td>
        </tr>
      </tbody>
    </table>
  </>
);

const Components = () => (
  <>
    <h1>Components</h1>
    <p>
      A component is a function of its props that runs once. Its props stay live: <code>{"{props.name}"}</code> follows whatever the parent
      passed, even destructured (<code>{"({ name }) =>"}</code> is rewritten by the compiler to read the prop).
    </p>
    <Code>{`
      const Greeting = (p: { name: string }) => <p>Hello, {p.name}!</p>;

      const name = signal("Ada");
      <Greeting name={name.value} />; // updates when name changes; Greeting does not run again
    `}</Code>
    <h2>Props</h2>
    <p>
      A default goes where the prop is destructured. It stays live: the default while the parent passes nothing, the parent's value once
      it does. <code>...rest</code> keeps the props not named, still live, to spread on an element or another component.
    </p>
    <Code title="Field.tsx">{`
      const Field = ({ label, size = "md", ...rest }: { label: string; size?: "sm" | "md"; name: string; placeholder?: string }) => (
        <label class={\`field \${size}\`}>
          {label}
          <input {...rest} />  {/* name and placeholder, live */}
        </label>
      );

      <Field label="E-mail" name="email" placeholder={hint.value} />;
    `}</Code>
    <p>
      <code>children</code> may be a function the component calls with what it has: a list that leaves each item's markup to its caller.
    </p>
    <Code>{`
      const Each = <T,>(p: { items: T[]; children: (item: T) => Children }) => <ul>{p.items.map((item) => <li>{p.children(item)}</li>)}</ul>;

      <Each items={users.value}>{(user) => <a href={\`/users/\${user.id}\`}>{user.name}</a>}</Each>;
    `}</Code>
    <h2>Context</h2>
    <p>
      A context passes a value down without props. <code>context(defaultValue)</code> makes one. As a component, it gives its{" "}
      <code>value</code> to what is inside. <code>.value</code> reads the nearest one around, or the default outside any. The value is live:
      pass a signal's value, and its readers follow it.
    </p>
    <Code>{`
      import { context, signal } from "fk";

      const Theme = context("light");
      const Button = () => <button class={Theme.value}>Save</button>;

      const theme = signal("dark");
      <>
        <Button />                       {/* "light": no provider around */}
        <Theme value={theme.value}>
          <Button />                     {/* "dark", then whatever theme becomes */}
          <Theme value="blue">
            <Button />                   {/* "blue": the nearest one */}
          </Theme>
        </Theme>
      </>;
    `}</Code>
    <h2>When it comes and goes</h2>
    <p>
      <code>onMount</code> runs once the component is in the page; it does not run on the server. <code>onCleanup</code> runs when the
      component leaves the page: a branch switched, a row removed, a page left. What the component started, it stops there.
    </p>
    <Code>{`
      import { onCleanup, onMount, signal } from "fk";

      const Clock = () => {
        const now = signal(new Date());
        const id = setInterval(() => (now.value = new Date()), 1000);
        onCleanup(() => clearInterval(id));            // shown again later: a new interval, the old one gone
        onMount(() => console.log("in the page"));
        return <time>{now.value.toLocaleTimeString()}</time>;
      };

      {open.value ? <Clock /> : null}                  // closed: its interval is cleared
    `}</Code>
    <h2>Events</h2>
    <p>
      Events are <code>onClick</code>, <code>onInput</code>, <code>onFocus</code>, and so on. A handler's event is typed by its name, with
      the element as <code>currentTarget</code>.
    </p>
    <Code>{`
      <input onInput={(e) => (query.value = e.currentTarget.value)} onFocus={() => (focused.value = true)} />
    `}</Code>
    <ul class="points">
      <li>
        <b>Events that bubble are delegated:</b> one listener per type, on the document. The others go on the element.
      </li>
      <li>
        <b>
          <code>on:</code>
        </b>{" "}
        is only for a custom event whose name <code>onX</code> cannot spell: <code>on:my-event</code> (typed in{" "}
        <a href="#types">Types</a>).
      </li>
      <li>
        <b>A listener that must run before the delegated ones</b> (to stop a click from reaching them, or on the capture phase) goes on the
        element itself, through <code>ref</code>:
      </li>
    </ul>
    <Code>{`
      const Menu = () => (
        <nav
          ref={(el) => {
            const outside = (e: PointerEvent) => !el.contains(e.target as Node) && (open.value = false);
            document.addEventListener("pointerdown", outside, { capture: true });
            onCleanup(() => document.removeEventListener("pointerdown", outside, { capture: true }));
          }}
        >
          …
        </nav>
      );
    `}</Code>
    <h2>class and style</h2>
    <p>
      <code>class</code> takes a string or an object of classes. <code>style</code> takes a string or an object of properties. In an
      object, each key is live on its own.
    </p>
    <Code>{`
      <input class={{ search: true, empty: query.value === "" }} style={{ color: color.value }} />
    `}</Code>
    <p>
      Attributes have HTML's names only: <code>class</code> and <code>for</code>, not <code>className</code> or <code>htmlFor</code>.
    </p>
    <h2>ref</h2>
    <p>
      <code>ref</code> gets the element when it is created. Use it with <code>onMount</code> for what needs the element in the page, such
      as focus.
    </p>
    <Code>{`
      import { onMount } from "fk";

      const Search = () => {
        let input!: HTMLInputElement;
        onMount(() => input.focus());
        return <input ref={(el) => (input = el)} />;
      };
    `}</Code>
    <h2 id="types">Types</h2>
    <p>
      Each tag takes its own attributes, typed from the DOM, under HTML's names. <code>{"<input maxlength={3} readonly />"}</code>{" "}
      type-checks; a misspelled attribute, or another tag's, does not.
    </p>
    <ul class="points">
      <li>
        <code>data-*</code> and <code>aria-*</code> go on any element.
      </li>
      <li>
        SVG elements and custom elements (<code>my-widget</code>) take any attribute.
      </li>
      <li>
        A tag gives a <code>JSX.Element</code>. A component types what it shows with <code>Children</code>.
      </li>
      <li>
        The events an app fires itself are typed with <code>CustomEvents</code>.
      </li>
    </ul>
    <Code>{`
      import type { Children } from "fk";

      const Card = (p: { title: string; children?: Children }) => (
        <section>
          <h2>{p.title}</h2>
          {p.children}
        </section>
      );

      declare module "fk" {
        interface CustomEvents {
          "cart-add": CustomEvent<{ id: string }>;
        }
      }

      <div on:cart-add={(e) => console.log(e.detail.id)} />;
    `}</Code>
    <h2>Outside JSX</h2>
    <p>
      For code that is handed a node, such as a dialog filled by other code or a third-party widget.{" "}
      <code>insert(parent, value, before?)</code> puts anything JSX can show into a node, live: nodes, text, signals, arrays, components.{" "}
      <code>resolve(value)</code> turns it into DOM nodes right away, as a <code>DocumentFragment</code>.
    </p>
    <Code>{`
      import { insert, resolve } from "fk";

      insert(document.getElementById("status")!, () => <b>{online.value ? "online" : "offline"}</b>); // live
      dialog.replaceChildren(resolve(<PlaceCard place={place} />));                                 // nodes, now
    `}</Code>
  </>
);

const ControlFlow = () => (
  <>
    <h1>Control flow</h1>
    <p>
      A ternary or <code>&&</code> shows a branch. Only the branch that shows is created, and it is kept while the condition stays truthy
      (or falsy): a new <code>user.value</code> updates the name in place, it does not make the paragraph again. The same holds inside an
      arrow function (a row of <code>For</code> or <code>.map()</code>, a fallback, even a block with <code>return</code>), and for what a
      component returns: <code>{"const Gate = () => (session.value ? <App /> : <Login />)"}</code> follows the session.
    </p>
    <Code>{`
      {user.value ? <p>Signed in as {user.value.name}</p> : <SignIn />}
      {cart.value.length > 0 && <Checkout />}
      <For each={users.value}>{(u) => (u.online.value ? <Online user={u} /> : <Offline />)}</For>

      // a component that returns a branch: live too
      const Gate = () => (session.value ? <App /> : <Login />);

      <Switch fallback={<NotFound />}>
        <Match when={tab.value === "posts"}><Posts /></Match>
        <Match when={tab.value === "about"}><About /></Match>
      </Switch>
    `}</Code>
    <h2>Several cases</h2>
    <p>
      <code>Switch</code> shows its first <code>Match</code> whose <code>when</code> is truthy, else its <code>fallback</code>. A{" "}
      <code>Match</code> whose children are a function gets that value, narrowed: no <code>!</code>, no second read.
    </p>
    <Code>{`
      <Switch fallback={<p>Signed out</p>}>
        <Match when={session.value?.admin}>{(admin) => <AdminBar since={admin.since} />}</Match>
        <Match when={session.value?.user}>{(user) => <p>Hello, {user.name}</p>}</Match>
      </Switch>
      // session.value = null: "Signed out"; a user: "Hello, Ada"; an admin: the bar
    `}</Code>
    <h2>Errors</h2>
    <p>
      An error thrown while rendering, or in an effect, goes to the nearest <code>ErrorBoundary</code>: it shows its fallback, and{" "}
      <code>reset</code> renders the children again.
    </p>
    <Code>{`
      <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Retry: {error.message}</button>}>
        <Chart />
      </ErrorBoundary>
    `}</Code>
    <p>
      <code>reset</code> renders the children as they are now: fix what broke them first, or they fail again. Boundaries nest, and an
      error goes to the nearest one: a broken widget takes its own corner, not the page.
    </p>
    <Code>{`
      <ErrorBoundary fallback={() => <p>The page could not be shown.</p>}>
        <Header />
        <ErrorBoundary fallback={(e, reset) => <button onClick={() => { points.value = []; reset(); }}>Chart failed: reset it</button>}>
          <Chart data={points.value} />     {/* its error stays here; the header keeps working */}
        </ErrorBoundary>
      </ErrorBoundary>
    `}</Code>
    <p>
      An error in an event handler is not rendering: it goes to the browser as any thrown error, past every boundary. Catch it where it
      happens, and show what you need with a signal.
    </p>
    <Code>{`
      const failed = signal("");
      <button onClick={async () => {
        try {
          await save();
        } catch (e) {
          failed.value = (e as Error).message;  // shown below; no boundary sees it
        }
      }}>Save</button>
      {failed.value && <p class="error">{failed.value}</p>}
    `}</Code>
    <h2>Chosen at runtime, rendered elsewhere</h2>
    <p>
      <code>Dynamic</code> renders a component, or a tag, chosen at runtime; <code>Portal</code> renders its children into another node (the
      body by default), with the context of where it is written.
    </p>
    <Code>{`
      <Dynamic component={editing.value ? Editor : Viewer} post={post.value} />
      <Dynamic component={level.value === 1 ? "h1" : "h2"}>{title.value}</Dynamic>

      <Portal>                                {/* the body, by default */}
        <dialog open>…</dialog>
      </Portal>
      <Portal mount={document.getElementById("toasts")!}>
        <Toast />                             {/* reads the contexts around the Portal, not around #toasts */}
      </Portal>
    `}</Code>
    <h2 id="code-splitting">Code splitting</h2>
    <p>
      <code>lazy()</code> loads a component on first use, in a chunk of its own; a <code>Suspense</code> around shows its fallback meanwhile.{" "}
      <code>Chart.preload()</code> starts loading it early (on hover, say).
    </p>
    <Code>{`
      import { lazy, Suspense } from "fk";

      const Chart = lazy(() => import("./Chart"));

      <button onPointerEnter={() => Chart.preload()} onClick={() => (open.value = true)}>Show the chart</button>
      {open.value && (
        <Suspense fallback={<p>Loading the chart…</p>}>
          <Chart data={points.value} />       {/* loaded on hover: often no fallback at all */}
        </Suspense>
      )}
    `}</Code>
  </>
);

const Lists = () => (
  <>
    <h1>Lists</h1>
    <p>
      A list is a <code>.map()</code>. Over something live (a signal's <code>.value</code>, or props), the compiler makes it a{" "}
      <code>For</code>: one row per item. When the list changes, rows are moved instead of made again, with the fewest moves, so they keep
      their state. Over a fixed array it stays a plain <code>.map()</code>, and costs nothing.
    </p>
    <Code>{`
      <ul>{todos.value.map((todo) => <Todo todo={todo} />)}</ul>

      // a fixed array: a plain map
      <nav>{LINKS.map((l) => <a href={l.href}>{l.label}</a>)}</nav>
    `}</Code>
    <p>
      Write <code>For</code> when the list needs what a <code>.map()</code> has no place for: a <code>fallback</code> while it is empty, the
      row's position as a signal, or <code>by</code>, how rows are matched to items. By default a row is its item; <code>by</code> takes a key
      (<code>{"by={(r) => r.id}"}</code>, for data refetched as new objects) or <code>"index"</code>: a row per position, which keeps its
      elements while the value there changes. With <code>by</code>, a row's item is a signal (<code>row.value</code>).
    </p>
    <Code>{`
      <For each={todos.value} fallback={<p>Nothing to do</p>}>
        {(todo, i) => <li>{i.value + 1}. {todo.text}</li>}
      </For>

      // data refetched as new objects: match rows by id
      <For each={rows.value} by={(r) => r.id}>{(row) => <Row row={row.value} />}</For>

      // rows by position: an input keeps its focus while you type (i is a number)
      <For each={names.value} by="index">
        {(name, i) => <input value={name.value} onInput={(e) => rename(i, e.currentTarget.value)} />}
      </For>
    `}</Code>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>use it when</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>.map()</code>
          </td>
          <td>a list: kept by item when it is live, plain when it is fixed</td>
        </tr>
        <tr>
          <td>
            <code>For</code>
          </td>
          <td>the same, with a fallback or the row's index as a signal</td>
        </tr>
        <tr>
          <td>
            <code>For by</code>
          </td>
          <td>data arrives as new objects with stable ids</td>
        </tr>
        <tr>
          <td>
            <code>For by="index"</code>
          </td>
          <td>rows tied to a position: primitives, inputs editing a list</td>
        </tr>
        <tr>
          <td>
            <code>VirtualList</code>
          </td>
          <td>thousands of rows of one height, in a scrolling box</td>
        </tr>
      </tbody>
    </table>
    <h2>Virtual lists</h2>
    <p>
      <code>VirtualList</code>, from <code>fk/virtual</code>, renders only the rows in view and <code>overscan</code> rows (3) on each side. They
      come from a fixed pool: scrolling moves rows and changes what they show, it creates none. Only bundled when imported.
    </p>
    <Code>{`
      import { VirtualList } from "fk/virtual";

      <VirtualList each={users} rowHeight={40} height={600}>
        {(user, index) => <div class="user">{index.value + 1}. {user.value.name}</div>}
      </VirtualList>
    `}</Code>
    <ul>
      <li>
        Rows have one height, <code>rowHeight</code> (px). Without <code>height</code>, the element's own height (from CSS) is measured, and
        measured again when it changes.
      </li>
      <li>
        <code>item</code> and <code>index</code> are signals: a row of the pool shows another item as the list scrolls. <code>each</code> takes an
        array, a signal or a store array.
      </li>
      <li>
        <code>class</code>, <code>style</code> and other props (<code>id</code>, <code>onScroll</code>…) go to the scrolling element.
      </li>
      <li>On the server, the first rows are rendered; hydration takes them over.</li>
    </ul>
    <Code title="Inbox.tsx">{`
      import { store } from "fk";
      import { VirtualList } from "fk/virtual";

      const inbox = store({ messages: [] as { subject: string; read: boolean }[] });

      // no height: the box's own, from the CSS (.inbox { height: calc(100vh - 4rem) }), measured again when it changes
      <VirtualList class="inbox" each={inbox.messages} rowHeight={56}>
        {(m) => (
          <article class={m.value.read ? "read" : ""} onClick={() => (m.value.read = true)}>
            {m.value.subject}
          </article>
        )}
      </VirtualList>
    `}</Code>
    <p>
      100,000 rows, CPU 4×: mounted in 11.2 ms and scrolled at 280 µs per row step; Solid with TanStack Virtual takes 22.7 ms and 968 µs.
    </p>
  </>
);

const Store = () => (
  <>
    <h1>Stores</h1>
    <p>
      <code>store()</code> makes a plain object or array reactive per property: write it as usual, and only what read that property updates.
      Only bundled when used.
    </p>
    <Code>{`
      import { store } from "fk";

      const state = store({ todos: [{ text: "Write docs", done: false }] });

      state.todos.push({ text: "Ship", done: false }); // the list adds one row
      state.todos[0].done = true;                       // one checkbox updates
    `}</Code>
    <h2>In a list</h2>
    <p>
      <code>{"<For each={state.todos}>"}</code> follows <code>push</code>, <code>splice</code>, <code>sort</code>, index writes and the other
      array methods, each one notifying once; each row reads its own item, so a change to one item updates that row alone.
    </p>
    <Code title="Todos.tsx">{`
      import { For, store } from "fk";

      const state = store({ todos: [{ text: "Write docs", done: false }], filter: "all" });

      export const Todos = () => (
        <ul>
          <For each={state.todos}>
            {(todo) => (
              <li class={todo.done ? "done" : ""}>
                <input type="checkbox" checked={todo.done} onChange={() => (todo.done = !todo.done)} />
                {todo.text}
              </li>
            )}
          </For>
          <button onClick={() => state.todos.push({ text: "New", done: false })}>Add</button>
          <button onClick={() => state.todos.sort((a, b) => Number(a.done) - Number(b.done))}>Done last</button>
        </ul>
      );
    `}</Code>
    <h2>Writing it</h2>
    <p>
      A property added or deleted notifies its readers, and so does an object replaced whole: what read <code>state.user.name</code> reads
      the new object's. A change of several steps (a swap: two writes) is two updates, unless it is inside <code>batch()</code>, as an event
      handler already is.
    </p>
    <Code>{`
      state.user.nickname = "ada";      // a new property: what read it updates
      delete state.user.nickname;       // and again
      state.user = { name: "Grace" };   // a new object: every reader of state.user.* sees it

      batch(() => {                     // a swap: one update, not two
        const first = state.todos[0];
        state.todos[0] = state.todos[2];
        state.todos[2] = first;
      });
    `}</Code>
    <h2>What stays as it is</h2>
    <p>
      Plain objects and arrays become reactive, all the way down. Class instances, dates, maps, sets and frozen objects are kept as they
      are: their own methods change them without telling anyone. Replace them instead.
    </p>
    <Code>{`
      const state = store({ when: new Date(), seen: new Map<string, number>() });

      state.when.setTime(0);                                // nothing updates: a Date is kept as it is
      state.when = new Date(0);                              // its readers update
      state.seen = new Map(state.seen).set("post-1", Date.now()); // a new Map: its readers update
    `}</Code>
    <h2>Sending it elsewhere</h2>
    <p>
      A store is a Proxy, which <code>structuredClone</code>, <code>postMessage</code> and IndexedDB cannot clone (a{" "}
      <code>DataCloneError</code>). <code>unwrap(state)</code> gives the plain object inside: not a copy, and its reads are not tracked.
    </p>
    <Code>{`
      import { store, unwrap } from "fk";

      worker.postMessage(unwrap(state.todos));           // the plain array
      await db.put("draft", structuredClone(unwrap(state))); // a copy for IndexedDB
      localStorage.setItem("todos", JSON.stringify(state.todos)); // JSON reads through the Proxy: fine as it is
    `}</Code>
    <h2>A store or signals</h2>
    <p>
      Signals are the clearest for separate values: a count, a selected id, an open menu. A store is the simplest for nested data you change
      in place: a form, a document, a list of objects with their own fields. A store is only bundled when an app imports it.
    </p>
    <Code>{`
      // separate values: a signal each
      const open = signal(false);
      const selected = signal<string | null>(null);

      // nested data changed in place: a store
      const order = store({ customer: { name: "", email: "" }, items: [] as { sku: string; qty: number }[] });
      order.customer.email = "ada@site.test";   // only what reads the e-mail updates
      order.items.push({ sku: "pen", qty: 2 });
    `}</Code>
  </>
);

const Compiler = () => (
  <>
    <h1>Compiler</h1>
    <p>
      <code>fk dev</code> and <code>fk build</code> run a small JSX compiler (a Bun plugin). It keeps every expression live and turns the
      static parts of the JSX into templates: the HTML is parsed once and cloned, and only the dynamic parts are wired.
    </p>
    <table>
      <thead>
        <tr>
          <th>You write</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>{"{count.value}"}</code>, <code>{"{format(user.value)}"}</code>
          </td>
          <td>live: updates when what it reads changes</td>
        </tr>
        <tr>
          <td>
            <code>{"{row.id}"}</code>
          </td>
          <td>static (it reads no signal): costs nothing</td>
        </tr>
        <tr>
          <td>
            <code>{"{count.peek()}"}</code>
          </td>
          <td>read once, on purpose</td>
        </tr>
        <tr>
          <td>
            <code>{"function User({ name })"}</code>
          </td>
          <td>still live: destructured props are read from the props object</td>
        </tr>
      </tbody>
    </table>
    <h2>What it makes</h2>
    <p>A component as written, and as the compiler gives it to Bun (its output, trimmed):</p>
    <Code title="Greeting.tsx">{`
      export const Greeting = (p: { name: string }) => {
        const count = signal(0);
        return <button class="greet" onClick={() => count.value++}>Hello, {p.name}! {count.value}</button>;
      };
    `}</Code>
    <Code title="what runs">{`
      // the static HTML, parsed once by the browser and cloned for each Greeting
      var _tmpl$1 = _$template("<button class=greet>Hello, <!>! <!>", 0, 1);
      _$delegate("click");                       // one listener on the document for every button's click

      export const Greeting = (p) => {
        const count = signal(0);
        // the three dynamic parts, by position: the handler, p.name, count
        return _$tpl(_tmpl$1, _wire$1, (i) => i === 0 ? (() => count.value++) : i === 1 ? p.name : count);
      };

      // wired once per instance: each live part updates only its own text node
      function _wire$1(root, v) {
        const n1 = root.firstChild, n2 = _$m(n1.nextSibling), n3 = n2.nextSibling, n4 = _$m(n3.nextSibling);
        _$on(root, "$$click", v(0));
        _$insert(root, v, n2, false, 2, 1);      // p.name
        _$insert(root, v, n4, false, 1, 2);      // count
      }
    `}</Code>
    <p>
      A click writes <code>count</code>; the text node after <code>"! "</code> changes, nothing else runs: not the component, not the
      button's other text.
    </p>
    <p>
      Code in a component's body runs once, as in any function: the compiler warns about a destructured prop read there, with the line and
      the fix:
    </p>
    <Code title="User.tsx">{`
      export function User({ name }: { name: string }) {
        const upper = name.toUpperCase(); // read once: a new name would not show
        return <p>{upper}</p>;
      }
      // fk: User reads the prop \`name\` once, outside JSX and functions, so this read does not update (line 2).
      // Read it where it is used, or in a function (\`() => name\`, memo); to read it once on purpose, use untrack(() => name).
    `}</Code>
    <p>With your own build or tests, add the plugin:</p>
    <Code>{`
      import { fk } from "fk/plugin";

      await Bun.build({ entrypoints: ["index.html"], outdir: "dist", plugins: [fk()] });
    `}</Code>
    <Code lang="sh">{`
      # bunfig.toml, for Bun's dev server and tests
      [serve.static]
      plugins = ["fk/plugin"]
    `}</Code>
    <p>
      The compiler is part of fk: every app is compiled, and the docs describe compiled JSX. What it leaves as written (<code>&lt;html&gt;</code>
      , <code>&lt;script&gt;</code>, JSX in <code>node_modules</code>) goes through fk's JSX runtime as plain JavaScript.
    </p>
    <p>
      Another tool can call the compiler itself: <code>compile(source, {"{ ssr, warn }"})</code> from <code>fk/compiler</code> returns the
      module's code with its JSX compiled.
    </p>
  </>
);

const Data = () => (
  <>
    <h1>Loading data</h1>
    <p>Four ways to get data, one job each. Pick by who asks for it and when.</p>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>When</th>
          <th>Runs</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>load</code> (<code>fk/routes</code>)
          </td>
          <td>the data a page needs to show itself; its failure is the page's status</td>
          <td>on the server, before the page; on a navigation, when the mouse rests on the link</td>
        </tr>
        <tr>
          <td>
            <code>server(fn)</code> (<code>fk/routes</code>)
          </td>
          <td>what the UI asks after the page shows: a click, a form, a search as you type</td>
          <td>on the server, called from the browser as a plain function</td>
        </tr>
        <tr>
          <td>
            an endpoint + <code>api</code> (<code>fk/api</code>)
          </td>
          <td>HTTP for any client: another app, a webhook, curl, a URL to share</td>
          <td>on the server, at a path of its own, any method</td>
        </tr>
        <tr>
          <td>
            <code>resource(source, fetcher)</code> (<code>fk</code>)
          </td>
          <td>async data in a component, loaded again when its source changes</td>
          <td>where the component renders; with routes, its value goes with the server's page</td>
        </tr>
      </tbody>
    </table>
    <p>
      They combine: a <code>resource</code> calling a server function is a page's data after it shows, and a server function or a{" "}
      <code>load</code> calls the database directly. How <code>load</code> and a resource differ on a navigation:{" "}
      <a href="/docs/file-routing#where-a-pages-data-goes">File routing</a>. Nothing of it is cached unless you say so.
    </p>
    <p>The four in one page, each for its own part:</p>
    <Code title="lib/posts.ts">{`
      import { server } from "fk/routes";

      // what the UI asks after the page shows: a click
      export const like = server(async (slug: string) => ({ likes: await db.like(slug) }));
      export const comments = server(async (slug: string, page: number) => db.comments(slug, page));
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { resource, signal } from "fk";
      import type { LoadArgs, PageProps } from "fk/routes";
      import { comments, like } from "../../lib/posts";

      // what the page needs to show itself: before the click, its 404 the page's
      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => (await db.post(params.slug)) ?? error({ message: "No such post" }, 404);

      export default (p: PageProps<typeof load>) => {
        const likes = signal(p.data.likes);
        const page = signal(1);
        const thread = resource(() => page.value, (n) => comments(p.data.slug, n)); // after it shows, page by page
        return (
          <article>
            <h1>{p.data.title}</h1>
            <button onClick={async () => { const { data } = await like(p.data.slug); if (data) likes.value = data.likes; }}>♥ {likes.value}</button>
            <ul>{thread.value?.map((c) => <li>{c.text}</li>)}</ul>
            <button onClick={() => page.value++}>More comments</button>
          </article>
        );
      };
    `}</Code>
    <Code title="routes/api/posts/[slug].ts">{`
      // the same post for any other client (a mobile app, a partner, curl): a path and a method
      export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug);
    `}</Code>
  </>
);

const Async = () => (
  <>
    <h1>Async data</h1>
    <p>
      A <b>resource</b> is async data as a signal. It loads when created and again when its source changes; <code>loading</code> and{" "}
      <code>error</code> are live too (read as they are, without <code>.value</code>). A <code>Suspense</code> around shows its fallback while
      a resource read inside waits for its first value.
    </p>
    <Code>{`
      import { resource, Suspense } from "fk";

      const User = (p: { id: number }) => {
        const user = resource(() => p.id, (id, { signal }) => fetch(\`/api/users/\${id}\`, { signal }).then((r) => r.json()));
        return <h2>{user.value?.name}</h2>;
      };

      <Suspense fallback={<p>Loading…</p>}>
        <User id={id.value} />
      </Suspense>
    `}</Code>
    <h2>Loading and failing</h2>
    <p>
      Without a <code>Suspense</code>, the component shows its own states. <code>loading</code> is true while a load is in flight, the
      first or one after a change. <code>error</code> is what the last load threw, cleared by the next that succeeds. Meanwhile, the value
      stays the last good one: a search keeps its results while it looks again.
    </p>
    <Code>{`
      const results = resource(() => query.value, (q, { signal }) => search(q, { signal }));

      <>
        {results.loading && <span class="spinner" />}
        {results.error ? <p class="error">Search failed: {(results.error as Error).message}</p> : null}
        <ul>{results.value?.map((r) => <li>{r.title}</li>)}</ul>
      </>
    `}</Code>
    <h2>Its source</h2>
    <p>
      The source is what it loads for: a signal, a getter or a value. A new source starts a new load and aborts the one in flight (through
      its <code>signal</code>), so an answer for an old query never lands after the new one. <code>null</code>, <code>undefined</code> or{" "}
      <code>false</code> loads nothing and keeps the last value: a resource that waits for something to be chosen.
    </p>
    <Code>{`
      // nothing loads until a user is picked; picking another aborts the previous fetch
      const profile = resource(
        () => selectedId.value,                       // null until a row is clicked
        (id, { signal }) => fetch(\`/api/users/\${id}\`, { signal }).then((r) => r.json()),
      );

      // no source: loads once
      const me = resource(() => fetch("/api/me").then((r) => r.json()));
    `}</Code>
    <h2>Again, and before the server answers</h2>
    <p>
      <code>refetch()</code> loads again with the same source (a refresh button, a poll). <code>mutate(value)</code> sets the value now,
      before the server answers: an optimistic update, which the load in flight (or the next) replaces with the truth.
    </p>
    <Code>{`
      const todos = resource(() => getTodos());     // a server function: the resource holds its data

      const add = async (text: string) => {
        todos.mutate([...(todos.value ?? []), { text, done: false }]); // shown at once
        await addTodo(text);                                            // the server
        todos.refetch();                                                // then its answer
      };

      setInterval(() => todos.refetch(), 30_000);   // a poll (in a component: clear it with onCleanup)
    `}</Code>
    <h2>A first value</h2>
    <p>
      <code>initial</code> is the value until the first load ends: the component renders with it at once, and a resource with one does not
      suspend. The fetcher's <code>value</code> is the one it has now, for a load that builds on the last (more items).
    </p>
    <Code>{`
      // getFeed(page): the page's items, an array
      const feed = resource(() => page.value, async (page, { value }) => [...(value ?? []), ...(await getFeed(page))], { initial: [] });
      // feed.value is [] at once, then grows by a page each time page changes
    `}</Code>
    <p>
      Components loaded on first use (<code>lazy</code>) wait in a <code>Suspense</code> too: see{" "}
      <a href="/docs/control-flow#code-splitting">Control flow</a>.
    </p>
    <h2>From a server function</h2>
    <p>
      A resource whose fetcher calls a <a href="/docs/server-functions">server function</a> holds the call's data, not its{" "}
      <code>{"{ data }"}</code>. An <code>error()</code> the function gives is the resource's error: an <code>ErrorBoundary</code>{" "}
      around it and the error page get it, with its status and body, as an endpoint's.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { resource } from "fk";
      import { countLikes } from "../../lib/posts"; // export const countLikes = server(async (slug: string) => …)

      export default (p: PageProps<typeof load>) => {
        const likes = resource(() => p.data.slug, countLikes); // a number: the call's data
        return <p>{likes.value ?? "…"} likes</p>;
      };
    `}</Code>
    <p>
      What the fetcher makes of the call is its own: <code>{"async (slug) => (await countLikes(slug)).data ?? 0"}</code> holds that value,
      and handles the error itself. Called from code (a click), the call is <code>{"{ data, error }"}</code>, as always.
    </p>
  </>
);

const FileRouting = () => (
  <>
    <h1>File routing</h1>
    <p>
      In a <code>routes/</code> folder each file is a page (or an endpoint, see <a href="/docs/api-routes">API routes</a>), and{" "}
      <code>fk dev</code> / <code>fk build</code> make the server and the client from it.
    </p>
    <table>
      <thead>
        <tr>
          <th>file</th>
          <th>route</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>routes/index.tsx</code>
          </td>
          <td>
            <code>/</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/about.tsx</code>
          </td>
          <td>
            <code>/about</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/posts/[slug].tsx</code>
          </td>
          <td>
            <code>/posts/signals</code>, <code>/posts/hello</code>…
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/docs/[...path].tsx</code>
          </td>
          <td>
            <code>/docs/a</code>, <code>/docs/a/b</code>…: the rest of the path, a page of its own
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/layout.tsx</code>
          </td>
          <td>a layout (a reserved name): wraps its folder's pages</td>
        </tr>
        <tr>
          <td>
            <code>routes/error.tsx</code>
          </td>
          <td>
            the error page (a reserved name): what shows when a route below fails, or no page takes the path. See{" "}
            <a href="/docs/error-pages">Error pages</a>
          </td>
        </tr>
        <tr>
          <td>
            <code>routes/api/likes.ts</code>
          </td>
          <td>an endpoint: no default export, <code>GET</code>, <code>POST</code>…</td>
        </tr>
        <tr>
          <td>
            <code>routes/api/[...rest].ts</code>
          </td>
          <td>a router mounted: exports <code>fetch</code>, gets the rest of <code>/api</code></td>
        </tr>
      </tbody>
    </table>
    <Code title="routes/docs/[...path].tsx">{`
      // /docs/guides/install: path is "guides/install", the rest of the path as one string
      export const load = ({ params }: LoadArgs<"/docs/[...path]">) => docs.page(params.path.split("/"));
    `}</Code>
    <p>
      A page or a layout may export <code>load</code>. It runs on the server only: the browser's build drops it, with what only it imports (a
      database, a secret). Its result is the component's <code>data</code>.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import type { LoadArgs, PageProps } from "fk/routes";
      import { db } from "../../lib/db";

      // the file's own key types its parameters: see Typed routes
      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);

      export default (p: PageProps<typeof load>) => (
        <article>
          <title>{p.data.title}</title>
          <h1>{p.data.title}</h1>
        </article>
      );
    `}</Code>
    <ul class="points">
      <li>
        <b>On the server</b> the page waits for its data and sends it with the page: hydration does not load it again.
      </li>
      <li>
        <b>A navigation</b> fetches the next route's data and code, and keeps the page it leaves until both are there: one request per route
        and visit. The pointer over a link loads the route's code. The mouse resting on it (65 ms), or pressing it, asks for the data
        before the click: on a slow 4G network, click to page shown goes from 77 to 16 ms. An answer no click takes within 3 s is dropped:
        nothing is kept for later.
      </li>
    </ul>
    <NavigationFlow />
    <ul class="points">
      <li>
        <b>A layout's load</b> runs again only when its folder's part of the path changes (the site's root layout: once).
      </li>
      <li>
        <b>A layout's data, below it,</b> by the layout file's key. In any component of a page under it,{" "}
        <code>layoutData("/posts/layout")</code> is a signal of the same data, with no second request. In a page's load,{" "}
        <code>await parent("/posts/layout")</code> gives it: the layout's load runs once for the request, and a redirect it gives is the
        page's too. Both are typed by the layout's load.
      </li>
      <li>
        <b>A layout's load does not guard the pages under it.</b> A navigation asks for each route's data on its own, as Remix and
        SvelteKit do: a page's data request runs the page's load only. Guard a folder with its <a href="/docs/middleware">middleware</a>. A data request names
        only a file that renders its path.
      </li>
      <li>
        <b>A redirect returned</b> is the answer instead of the page: <code>return redirect("/login")</code> sends a 302 when the page
        is opened, and in a navigation the router goes there.
      </li>
      <li>
        <b>A failure shows the nearest error page.</b> <code>return error({"{ message: \"No such post\" }"}, 404)</code> answers with that
        status, and the folder's <code>error.tsx</code> shows inside the layouts around it. It works the same when the page is opened and
        in a navigation. An <code>Error</code> thrown is a 500, with its message in the server's log. A load that failed fails its page,
        even if the page never reads <code>data</code>. See <a href="/docs/error-pages">Error pages</a>.
      </li>
      <li id="return-or-throw">
        <b>Returned, or thrown from a helper.</b> <code>redirect()</code> and <code>error()</code> are <code>Response</code>s: in the
        load itself (or a middleware, an endpoint, a server function), return them, as any answer: TypeScript sees them, and a
        page's <code>data</code> leaves them out. A function it calls throws them instead: returned there, a redirect would only
        go back to the load. Thrown, fk answers with them the same, but TypeScript does not type what a function throws.
      </li>
    </ul>
    <Code title="lib/auth.ts">{`
      // a helper many loads call: it throws, so the load that called it stops
      export const requireUser = () => {
        const user = locals().user;
        if (!user) throw redirect("/login");
        return user;
      };
    `}</Code>
    <Code title="routes/account.tsx">{`
      // the load returns its own answers, the helper's are thrown
      export const load = async () => {
        const account = await db.account(requireUser().id);
        if (!account) return error({ message: "No account" }, 404);
        return account;
      };
    `}</Code>
    <h2>Layouts</h2>
    <p>
      A <code>layout.tsx</code> wraps every page of its folder and the folders below, around its <code>children</code>: the site's frame in{" "}
      <code>routes/</code>, a section's in a folder. Layouts nest; navigating between two pages of a folder keeps its layout as it is (its
      state, its scroll), only the page changes.
    </p>
    <Code title="routes/layout.tsx">{`
      import "./global.css";

      export default (p: PageProps) => (
        <>
          <header><a href="/">Blog</a> <a href="/posts">Posts</a></header>
          <main>{p.children}</main>
        </>
      );
    `}</Code>
    <Code title="routes/posts/layout.tsx">{`
      // the section's frame and data: loaded once while the reader stays under /posts
      export const load = () => db.categories();

      export default (p: PageProps<typeof load>) => (
        <div class="with-aside">
          <aside>
            {p.data.map((c) => <a href={\`/posts?category=\${c.slug}\`}>{c.name}</a>)}
          </aside>
          {p.children}
        </div>
      );
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { layoutData, redirect, type LoadArgs, type PageProps } from "fk/routes";

      export const load = async ({ params, parent }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (post?.movedTo) return redirect(\`/posts/\${post.movedTo}\`);  // returned: the answer, typed
        const categories = await parent("/posts/layout");                // the layout's data: its load ran once
        return { post, category: categories.find((c) => c.slug === post?.category) };
      };

      // any component under the layout, however deep: the same data, no request
      const Breadcrumb = () => {
        const categories = layoutData("/posts/layout");
        return <nav>{categories.value.length} categories</nav>;
      };
    `}</Code>
    <h2 id="where-a-pages-data-goes">Where a page's data goes</h2>
    <p>
      The data a page needs to show itself goes in its <code>load</code>. What it fetches after it shows (a search as you type, more items,
      a refresh) is a <code>resource</code> calling a <a href="/docs/server-functions">server function</a>. Both render on the server on the
      first visit; a navigation tells them apart:
    </p>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>
            <code>load</code>
          </th>
          <th>
            <code>resource(() =&gt; serverFn())</code> in the page
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>asked for</td>
          <td>when the mouse rests on the link, before the click</td>
          <td>once the page shows, after the click</td>
        </tr>
        <tr>
          <td>the page while it comes</td>
          <td>the page it leaves stays until it is there</td>
          <td>the new page, with its loading state</td>
        </tr>
        <tr>
          <td>its failure</td>
          <td>the error page, with its status</td>
          <td>
            the resource's <code>error</code>
          </td>
        </tr>
        <tr>
          <td>in a static page</td>
          <td>written into the file</td>
          <td>fetched by the browser</td>
        </tr>
      </tbody>
    </table>
    <Code title="routes/search.tsx">{`
      import { resource, signal } from "fk";
      import { search } from "../lib/search"; // a server function

      export const load = () => db.popularQueries(); // what the page needs to show: before the click

      export default (p: PageProps<typeof load>) => {
        const query = signal("");
        const results = resource(() => query.value, (q) => (q ? search(q) : [])); // after it shows: as the reader types
        return (
          <>
            <input placeholder={p.data[0]} onInput={(e) => (query.value = e.currentTarget.value)} />
            {results.loading ? <p>Searching…</p> : <ul>{results.value?.map((r) => <li>{r.title}</li>)}</ul>}
          </>
        );
      };
    `}</Code>
    <p>
      In <code>fk dev</code>, a server function called while a page renders on the server, not from a load, is said once in the terminal:
      if it is the page's own data, move the call into the <code>load</code>.
    </p>
    <p>
      A page whose content changes with a deploy, not with each visitor, can be written to files by the build:{" "}
      <code>export const paths = prerender(…)</code> beside its <code>load</code>, see <a href="/docs/static-pages">Static pages</a>.
    </p>
    <p>
      To check something once for a whole folder (a signed-in user, a header) before its pages, their data and its endpoints, see{" "}
      <a href="/docs/middleware">Middleware</a>.
    </p>
    <p>
      How a page reaches the browser: <a href="/docs/server">Server rendering</a>. Links between pages and the location:{" "}
      <a href="/docs/navigation">Navigation</a>. A file with no default export is an endpoint instead: see{" "}
      <a href="/docs/api-routes">API routes</a>.
    </p>
  </>
);

const ErrorPages = () => (
  <>
    <h1>Error pages</h1>
    <p>
      An <code>error.tsx</code> in a folder is what shows when a route below it fails. It renders in place of what failed, inside the
      layouts around it, with the response's status. It works the same when the page is opened and in a navigation.
    </p>
    <h2>What counts as a failure</h2>
    <ul class="points">
      <li>
        A load that returns or throws <code>error(body, status)</code>.
      </li>
      <li>
        An <code>Error</code> thrown: a 500, with its message in the server's log.
      </li>
      <li>A path that no page takes: a 404.</li>
    </ul>
    <Code title="routes/posts/[slug].tsx">{`
      import { error, type LoadArgs, type PageProps } from "fk/routes";

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (!post) return error({ message: "No such post" }, 404);
        return post;
      };

      export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
    `}</Code>
    <h2>The error page</h2>
    <p>
      Its props are <code>status</code> and <code>body</code>, what <code>error()</code> was given. <code>body</code> is{" "}
      <code>undefined</code> for a path's 404 and for an <code>Error</code>. An error page has no load of its own, but it can read its
      layouts' data with <code>layoutData</code>.
    </p>
    <Code title="routes/error.tsx">{`
      import type { ErrorProps } from "fk/routes";

      export default ({ status, body }: ErrorProps<{ message: string }>) => (
        <>
          <title>{status === 404 ? "Not found" : "Error"}</title>
          <h1>{status === 404 ? (body?.message ?? "Page not found") : "Something went wrong"}</h1>
        </>
      );
    `}</Code>
    <h2>Which one shows</h2>
    <p>
      The nearest one above what failed. <code>routes/admin/error.tsx</code> shows what fails under <code>/admin</code>, inside the admin
      layout. The rest of the site gets <code>routes/error.tsx</code>.
    </p>
    <Code title="routes/admin/error.tsx">{`
      import { layoutData, type ErrorProps } from "fk/routes";

      // under /admin, inside its layout: the admin's menu stays, the failure takes the page's place
      export default ({ status, body }: ErrorProps<{ message: string }>) => {
        const admin = layoutData("/admin/layout"); // the layout's data: it ran
        if (status === 403) return <p>{admin.value.name}, your role cannot open this page.</p>;
        if (status === 404) return <p>{body?.message ?? "No such page under /admin."}</p>;
        return <p>Something failed. It is in the server's log; try again in a moment.</p>; // a 500: no message shown
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Only inside layouts that ran.</b> When a layout's load fails, that layout is not rendered, nor any below it. The error page
        above it shows the failure.
      </li>
      <li>
        <b>A middleware that refuses the request</b> (a 401) guards its folder's layout too. The error page above the folder shows it, so
        the layout's data never reaches the page.
      </li>
      <li>
        <b>No error page</b> above what failed: the server answers a plain page with the status, and a navigation loads it. It never shows
        the load's JSON.
      </li>
      <li>
        <b>A navigation away</b> renders the next page as usual, once its data and code are in.
      </li>
    </ul>
    <h2>Setting a page's status</h2>
    <p>
      A page's status comes from its load, and only from there. A <code>&lt;Status&gt;</code> component inside <code>routes/</code> answers
      500, with a message that says where the status goes. <code>&lt;Status&gt;</code> is for{" "}
      <a href="/docs/own-server">your own server</a>.
    </p>
    <p>
      An app without <code>error.tsx</code> carries none of its code. Inside a page, an <code>ErrorBoundary</code> still catches what fails
      in one part of it (a chart, a widget): see <a href="/docs/control-flow">Control flow</a>.
    </p>
  </>
);

const Middleware = () => (
  <>
    <h1>Middleware</h1>
    <p>
      <code>middleware.ts</code> in a folder runs before every request under it: its pages, their navigation's data, its endpoints. The
      outermost folder's runs first, each once per request, on the server only.
    </p>
    <Code title="routes/admin/middleware.ts">{`
      import { redirect, session } from "fk/routes";

      export default async () => {
        const signedIn = session().value; // see /docs/sessions
        if (!signedIn) return redirect("/login");
        return { user: await db.user(signedIn.userId) }; // the locals of everything below
      };
    `}</Code>
    <Code title="routes/middleware.ts">{`
      // every answer: a header, the time it took, an error handled
      export default async ({ onResponse }: MiddlewareArgs<"/middleware">) => {
        const signedIn = session().value;
        const user = signedIn ? await db.user(signedIn.userId) : null;
        const start = performance.now();
        onResponse((response, error) => {
          response.headers.set("server-timing", \`app;dur=\${performance.now() - start}\`);
          if (error) return new Response("Something went wrong", { status: 500 }); // the error handled
        });
        return { user };
      };
    `}</Code>
    <Code title="routes/admin/secrets.tsx">{`
      // no check of its own: it is in the folder
      export const load = ({ locals }: LoadArgs<"/admin/secrets">) => db.secrets(locals.user.id); // user: User
    `}</Code>
    <ul class="points">
      <li>
        <b>A Response it throws or returns</b> is the answer, and nothing under it runs. A redirect is a 302 when the page is opened; in a
        navigation, the router goes there. <code>error(body, 401)</code> is its endpoints' answer as it is. For a page, the{" "}
        <a href="/docs/error-pages">error page</a> above its folder shows it, since the folder's layout is behind the middleware.
      </li>
      <li>
        <b>An object it returns</b> is in <code>locals</code>: every load, endpoint and middleware below gets it, typed by what the
        middleware above it return (the inner one wins a name both give).
      </li>
      <li>
        <b>
          <code>onResponse(fn)</code>
        </b>{" "}
        runs <code>fn</code> on the way out with the answer, the innermost middleware's first: set a cookie or a header on it (a redirect's
        too), time the request, or return another Response to replace it. When the route threw, <code>fn</code> gets a 500 and the error; the
        error goes on (to the log) unless it returns a Response. A streamed page's answer is given before its body is sent.
      </li>
      <li>
        <b>
          <code>cookies()</code>
        </b>{" "}
        (fk/routes), here and in any load, endpoint or server function of the request: <code>cookies().get("session")</code>, and{" "}
        <code>cookies().set("session", id)</code> on its answer, HttpOnly, <code>SameSite=Lax</code>, <code>Path=/</code> and Secure (but
        on localhost) unless told otherwise; <code>cookies().delete(name)</code>. A set once a streamed page has gone (a load under{" "}
        <code>Suspense</code>) is an error, not a cookie lost.
      </li>
      <li>
        <b>By folder, not by path:</b> <code>routes/admin.tsx</code> is not under <code>routes/admin/middleware.ts</code>, and fk warns about
        it: move it to <code>routes/admin/index.tsx</code>. A router mounted under the folder (<code>export const fetch</code>) gets the
        request once the middleware has let it through.
      </li>
    </ul>
    <h2>Nested, with parameters</h2>
    <p>
      A middleware in a folder with parameters gets them, and the <code>locals</code> of the ones above: the root's finds the user, the
      team's checks that user is in that team, and every page and endpoint under <code>/teams/[team]</code> gets both.
    </p>
    <Code title="routes/teams/[team]/middleware.ts">{`
      import { error, redirect, type MiddlewareArgs } from "fk/routes";

      export default async ({ params, locals, url }: MiddlewareArgs<"/teams/[team]/middleware">) => {
        if (!locals.user) return redirect(\`/login?next=\${encodeURIComponent(url.pathname)}\`); // user: from routes/middleware.ts
        const team = await db.team(params.team);
        if (!team) return error({ message: "No such team" }, 404);
        if (!team.members.includes(locals.user.id)) return error({ message: "Not a member" }, 403);
        return { team };                                       // locals below: { user, team }
      };
    `}</Code>
    <Code title="routes/teams/[team]/settings.tsx">{`
      export const load = ({ locals }: LoadArgs<"/teams/[team]/settings">) => db.settings(locals.team.id); // team: Team, checked
    `}</Code>
    <h2>Cookies</h2>
    <Code title="routes/middleware.ts">{`
      import { cookies } from "fk/routes";

      export default () => {
        // an A/B test: chosen once, kept a month; read by any load below as a cookie or a local
        let variant = cookies().get("variant");
        if (variant !== "a" && variant !== "b") {
          variant = Math.random() < 0.5 ? "a" : "b";
          cookies().set("variant", variant, { maxAge: 60 * 60 * 24 * 30 });  // HttpOnly, Lax, Path=/, Secure: the defaults
        }
        cookies().set("theme-seen", "1", { httpOnly: false, sameSite: "strict" }); // read by the page's script too
        return { variant };
      };
    `}</Code>
    <h2>On the way out</h2>
    <Code title="routes/middleware.ts">{`
      export default ({ onResponse, url }: MiddlewareArgs<"/middleware">) => {
        onResponse((response) => {
          response.headers.set("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'");
          // a page gone for good: another answer in its place
          if (response.status === 404 && url.pathname.startsWith("/blog/")) return Response.redirect(new URL(url.pathname.slice(5), url), 301);
        });
      };
    `}</Code>
    <p>
      Every load and endpoint under the folder gets the <code>locals</code>; their types come from the files, see{" "}
      <a href="/docs/typed-routes">Typed routes</a>.
    </p>
  </>
);

const ApiRoutes = () => (
  <>
    <h1>API routes</h1>
    <p>
      A file in <code>routes/</code> with no default export, exporting <code>GET</code>, <code>POST</code>, <code>PUT</code>,{" "}
      <code>PATCH</code> or <code>DELETE</code>, answers its path. A handler gets what <code>load</code> gets but <code>parent</code> (an
      endpoint has no layout) and returns a <code>Response</code>, or data sent as JSON. Nothing of it reaches the browser. For a function
      only your pages call, a <a href="/docs/server-functions">server function</a> needs no path nor <code>fetch</code>.
    </p>
    <Code title="routes/api/posts/[slug].ts">{`
      import { session, type HandlerArgs } from "fk/routes";

      export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug); // JSON

      export const POST = async ({ params }: HandlerArgs<"/api/posts/[slug]">) => {
        const userId = session().value?.userId;
        if (!userId) return new Response(null, { status: 401 });
        return Response.json(await db.like(params.slug, userId), { status: 201 });
      };
    `}</Code>
    <p>
      An API that grows, or that will become a project of its own, can live in a router: a catch-all file that exports <code>fetch</code>{" "}
      hands it every request under its path, of any method, unchanged. Hono, or any function from a <code>Request</code> to a{" "}
      <code>Response</code>. The router's code imports nothing of fk, so it moves to its own server as it is.
    </p>
    <Code title="routes/api/[...rest].ts">{`
      import { app } from "../../api/app"; // new Hono().basePath("/api"), its routes and middleware

      export const fetch = app.fetch;
    `}</Code>
    <ul class="points">
      <li>
        <b>The most specific file wins,</b> as for pages: <code>routes/api/health.ts</code> answers <code>/api/health</code> next to the
        router. The router's middleware runs for the router's routes only.
      </li>
      <li>
        <b>A method a file does not export</b> gets 405 with an <code>Allow</code> header; <code>HEAD</code> comes from <code>GET</code>,{" "}
        <code>OPTIONS</code> is answered. Data returned is JSON; <code>undefined</code> is 204. Nothing is cached unless the response says so.
      </li>
      <li>
        <b>Errors are Responses:</b> <code>return error({"{ code: \"AUTH\" }"}, 401)</code> is <code>Response.json</code> with a status, its
        body typed for the caller (<a href="/docs/typed-routes">Typed routes</a>); <code>redirect("/login")</code> is a 302. Returned
        in the handler, thrown from a helper it calls (<a href="/docs/file-routing#return-or-throw">Returned, or thrown</a>): thrown, either is
        sent too, but untyped.
      </li>
      <li>
        <b>A write from another site</b> (<code>POST</code>, <code>PUT</code>, <code>PATCH</code>, <code>DELETE</code> whose{" "}
        <code>Origin</code> is not the site's) gets 403; <code>export const origins = ["https://app.example.com"]</code> (or{" "}
        <code>"*"</code>) allows others. Requests with no <code>Origin</code> (a server, curl) pass. A router does its own checks.
      </li>
      <li>
        <b>A page that also exports</b> <code>GET</code> or <code>POST</code> stays a page, and <code>fk dev</code> says so: an endpoint is a
        file of its own.
      </li>
    </ul>
    <h2>A resource, every method</h2>
    <Code title="routes/api/notes/[id].ts">{`
      import { error, type HandlerArgs } from "fk/routes";

      type Args = HandlerArgs<"/api/notes/[id]">;

      // GET /api/notes/7?fields=title: data returned is JSON
      export const GET = async ({ params, url }: Args) => {
        const note = await db.note(params.id);
        if (!note) return error({ message: "No such note" }, 404);
        return url.searchParams.get("fields") === "title" ? { title: note.title } : note;
      };

      export const PUT = async ({ params, request, locals }: Args) => {
        const body = await request.json();
        if (typeof body?.text !== "string") return error({ message: "text: a string" }, 400); // check what comes in
        return db.updateNote(params.id, locals.user.id, body.text);
      };

      export const DELETE = async ({ params, locals }: Args) => {
        await db.deleteNote(params.id, locals.user.id);  // undefined returned: 204 No Content
      };
      // PATCH /api/notes/7: 405, Allow: GET, HEAD, PUT, DELETE, OPTIONS
    `}</Code>
    <h2>A webhook</h2>
    <p>
      A service calling the app (a payment, a deploy) sends no <code>Origin</code>, so the write passes; the endpoint checks who it is
      itself, here by the signature over the raw body. A page of another site that may write (a widget on a partner's site) is named in{" "}
      <code>origins</code>.
    </p>
    <Code title="routes/api/webhooks/payments.ts">{`
      import { timingSafeEqual } from "node:crypto";
      import { error, type HandlerArgs } from "fk/routes";

      export const POST = async ({ request }: HandlerArgs<"/api/webhooks/payments">) => {
        const raw = await request.text();                        // the body as sent: the signature is over these bytes
        const sig = Buffer.from(request.headers.get("x-signature") ?? "", "hex");
        const expected = new Bun.CryptoHasher("sha256", process.env.WEBHOOK_SECRET!).update(raw).digest(); // an HMAC
        if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) return error({ message: "bad signature" }, 401);
        await db.markPaid(JSON.parse(raw).orderId);
      };
    `}</Code>
    <Code title="routes/api/subscribe.ts">{`
      export const origins = ["https://partner.example"]; // their page may POST here from the browser; any other site gets 403
      export const POST = async ({ request }: HandlerArgs<"/api/subscribe">) => db.subscribe((await request.formData()).get("email"));
    `}</Code>
    <p>
      What fk guards on the server (a write or a call from another site, a folder's middleware, redirects) and what is left to the app
      (input from the network, who is calling):{" "}
      <a href="/docs/security">Security</a>.
    </p>
  </>
);

const StaticPages = () => (
  <>
    <h1>Static pages</h1>
    <p>
      Some pages change with a deploy, not with each visitor: a post, an about page, the docs. <code>fk build</code> can render them once
      and write them to files. The server then sends the file instead of rendering the page on each request.
    </p>
    <h2>Making a page static</h2>
    <p>
      Export <code>paths = prerender()</code> from the route file. A page with parameters gives the list of its parameters.
    </p>
    <Code title="routes/about.tsx">{`
      import { prerender } from "fk/routes";

      export const paths = prerender(); // a page without parameters: its one path
      export default () => <h1>About</h1>;
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";

      export const paths = prerender<"/posts/[slug]">(async () => (await db.posts()).map((p) => ({ slug: p.slug })));

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug);
        if (!post) return error({ message: "No such post" }, 404);
        return post;
      };

      export default (p: PageProps<typeof load>) => <h1>{p.data.title}</h1>;
    `}</Code>
    <ul class="points">
      <li>
        <b>The list is typed</b> by the file's key: with <code>{"prerender<\"/posts/[slug]\">"}</code>, each item is{" "}
        <code>{"{ slug: string }"}</code>. The build checks it too, and an item without the page's parameters is an error.
      </li>
      <li>
        <b>The export is named <code>paths</code>.</b> Under another name the build would write nothing, and fk says so.
      </li>
      <li>
        <b>The build renders each path as a request would:</b> its middleware, its loads and its resources. It writes the HTML and the loads'
        data.
      </li>
    </ul>
    <p class="note">
      Measured: a page of 300 items serves twice the requests per second (10,456/s against 5,084), and sends 0.9 kB instead of 19. A
      browser that has the page gets a 304. 1,000 static pages build in 0.7 s.
    </p>
    <h2>Paths outside the list</h2>
    <p>
      A path that is not in the list is rendered on each request, like any page. A post published after the build is there before the next
      one, and a slug that does not exist is the load's 404. <code>fk dev</code> renders every page, and says once which path is outside a
      list.
    </p>
    <p>
      For a closed set, <code>{"{ only: true }"}</code> makes the list every path there is: any other is a 404.
    </p>
    <Code title="routes/[lang]/about.tsx">{`
      // these three and no other: /fr/about is a 404, not a render
      export const paths = prerender<"/[lang]/about">([{ lang: "en" }, { lang: "pt" }, { lang: "es" }], { only: true });
    `}</Code>
    <h2>What runs when</h2>
    <p>
      The build renders the page once. What <code>load</code> and <code>resource()</code> fetch is in the file, the same for everyone. The
      build has no visitor: no cookies and no query string.
    </p>
    <p>
      <code>onMount</code>, <code>effect()</code> and a resource created in the browser run on each visit. That is how a static page keeps
      something live:
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export default (p: PageProps<typeof load>) => {
        // the likes, fetched in the browser on each visit (a server function)
        const likes = resource(() => p.data.slug, countLikes);
        return (
          <article>
            <h1>{p.data.title}</h1>
            <p>{likes.value ?? "…"} likes</p>
          </article>
        );
      };
    `}</Code>
    <p>
      A navigation reads the page's data from the file the build wrote, with the same request as before. A form's result (
      <a href="/docs/forms">
        <code>formResult</code>
      </a>
      ) renders the page again for that visitor.
    </p>
    <h2>Middleware and guards</h2>
    <p>
      The server sends a static page after the middleware of its folders, so <code>onResponse</code> headers and guards still hold. A page
      behind a guard cannot be static: the build renders it with no user, and a middleware that answers then (a redirect to the login, a
      401) stops the build. Otherwise the file would be a page anyone could get.
    </p>
    <h2>When the data changes</h2>
    <p>
      fk never renews a static page by itself: there is no regeneration on a timer. For data that changes more often, choose one:
    </p>
    <ul class="points">
      <li>
        <b>Build again</b> when it changes, from a CMS's webhook.
      </li>
      <li>
        <b>Render it on each request,</b> and let a CDN keep it with a <code>Cache-Control</code> header that a middleware sets:
      </li>
    </ul>
    <Code title="routes/posts/middleware.ts">{`
      // kept by a CDN for 5 minutes, then served stale while it renews
      export default ({ onResponse }: MiddlewareArgs<"/posts/middleware">) => {
        onResponse((response) => response.headers.set("cache-control", "public, s-maxage=300, stale-while-revalidate=3600"));
      };
    `}</Code>
    <p>
      With <code>fk build --static</code>, every page is static and no server runs: see <a href="/docs/cli">CLI</a>.
    </p>
  </>
);

const ServerFunctions = () => (
  <>
    <h1>Server functions</h1>
    <p>
      A function the browser calls that runs on the server: <code>server(fn)</code> from <code>fk/routes</code>, a <code>const</code> at a
      module's top level. It is called as written, typed end to end; the browser's build keeps none of its code, nor what only it imports (a
      database, a secret), and calls it over the network instead. No directive, nothing generated, nothing to wire.
    </p>
    <Code title="lib/posts.ts">{`
      import { error, locals, server } from "fk/routes";
      import { db } from "./db";

      export const like = server(async (slug: string) => {
        const { user } = locals(); // what the middleware returned for this call
        if (!user) return error({ code: "AUTH" }, 401);
        return { slug, likes: await db.like(slug, user.id) };
      });
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      import { like } from "../../lib/posts";

      export default (p: PageProps<typeof load>) => {
        const likes = signal(p.data.likes);
        const problem = signal("");
        const click = async () => {
          const { data, error } = await like(p.data.slug);
          if (error) problem.value = error.code === "AUTH" ? "Sign in to like" : "Try again";
          else likes.value = data.likes;
        };
        return <button onClick={click}>♥ {likes.value} {problem.value}</button>;
      };
    `}</Code>
    <ServerFunctionFlow />
    <h2>What a call gives</h2>
    <ul class="points">
      <li>
        <b>
          <code>{"{ data }"}</code> or <code>{"{ error, status }"}</code>.
        </b>{" "}
        <code>data</code> is what the function returned, through JSON: a <code>Date</code> arrives as a <code>string</code>, and nothing
        returned is <code>undefined</code>. <code>error</code> is the body of an <code>error()</code> it returned or threw, typed by those it
        returns (<code>error.code</code> is <code>"AUTH"</code> above).
      </li>
      <li>
        <b>Check <code>error</code> first,</b> and <code>data</code> is typed. What the function expects needs no <code>try/catch</code>.
      </li>
      <li>
        <b>What it does not expect rejects:</b> an <code>Error</code> it throws (a 500, logged by the server) and a network failure.
      </li>
      <li>
        <b>
          <code>redirect("/login")</code>
        </b>{" "}
        sends the browser there, through the router; the call never resolves.
      </li>
      <li>
        <b>Nothing happens by itself after it:</b> nothing is cached and no page's data loads again. Use what it returns, or ask again.
      </li>
      <li>
        <b>In a resource,</b> <code>resource(() =&gt; slug, countLikes)</code> holds the call's data, and an <code>error()</code> is the
        resource's error: see <a href="/docs/async">Async data</a>.
      </li>
    </ul>
    <h2>Where it is written</h2>
    <p>
      Anywhere: a page's file, a <code>_name.ts</code> beside the pages, or a module outside <code>routes/</code>. A module can have several,
      and any file can import them. Each is a <code>const</code> at the module's top level, with <code>server</code> imported by name.
    </p>
    <Code title="lib/posts.ts">{`
      import { server } from "fk/routes";

      export const like = server(async (slug: string) => …);   // ✓ a const at the top level

      export function makeLike() {
        return server(async () => …);                           // ✗ fk dev and fk build stop here
      }
    `}</Code>
    <p>
      A <code>server()</code> inside a function would close over its variables, and one under another name could not be found: its code
      would reach the browser. The build stops at both and says where.
    </p>
    <p>
      Its arguments are typed as written. One that JSON cannot carry (a <code>Date</code>, a <code>Map</code>, a function) is a type error.
      A <code>File</code> or a <code>Blob</code> goes as it is: see <a href="/docs/uploads">File uploads</a>.
    </p>
    <h2>Called on the server</h2>
    <p>
      A <code>load</code>, an endpoint or another server function can call it too. It gives what the browser would get:{" "}
      <code>{"{ data }"}</code> or <code>{"{ error, status }"}</code>, after the same checks. A redirect is thrown, so it becomes the answer
      of what called it. Its <code>locals()</code> are the request's.
    </p>
    <Code title="routes/cart.tsx">{`
      import { getCart } from "../lib/cart"; // export const getCart = server(async () => db.cart(locals().user!.id))

      // the page's load calls it as the browser would; the page's buttons call it again after a change
      export const load = async () => (await getCart()).data;
    `}</Code>
    <h2>Cookies</h2>
    <p>
      <code>cookies()</code> reads the request's and sets them on the answer, the call's or the form's (its 303 too): a sign-in that works
      without JavaScript. Safe by default: HttpOnly, <code>SameSite=Lax</code>, <code>Path=/</code>, Secure but on localhost. The
      middleware reads them on the next request.
    </p>
    <Code title="lib/auth.ts">{`
      import { cookies, error, server } from "fk/routes";

      export const login = server(async (form: FormData) => {
        const user = await db.check(String(form.get("email")), String(form.get("password")));
        if (!user) return error({ code: "WRONG" }, 401);
        cookies().set("session", await sessions.create(user.id), { maxAge: 60 * 60 * 24 * 30 });
        return { name: user.name };
      });

      export const logout = server(async () => cookies().delete("session"));
    `}</Code>
    <h2>Each one is a public endpoint</h2>
    <p>
      Anyone can call it, with any arguments, as they would an API route. Check what it takes (a schema: see{" "}
      <a href="/docs/forms">Forms and validation</a>) and who is calling.
    </p>
    <Code title="routes/admin/_actions.ts">{`
      import { error, locals, server } from "fk/routes";

      // routes/admin/middleware.ts runs first: it returns { user } or redirects to the login
      export const removePost = server(async (id: string) => {
        const { user } = locals<"/admin">();              // typed by that middleware
        if (user.role !== "editor") return error({ code: "FORBIDDEN" }, 403);
        await db.posts.remove(id);
      });
    `}</Code>
    <p>What stands in front of it:</p>
    <ul class="points">
      <li>
        <b>The middleware of its file's folder runs first,</b> with that of the folders above. A function in{" "}
        <code>routes/admin/_actions.ts</code>, or in a page under <code>routes/admin/</code>, is guarded by{" "}
        <code>routes/admin/middleware.ts</code>, and <code>locals&lt;"/admin"&gt;()</code> is typed by it. The build checks that the folder
        is the file's own, or one above. A module outside <code>routes/</code> gets the root's middleware only: <code>locals()</code>.
      </li>
      <li>
        <b>A folder with parameters</b> (<code>routes/posts/[slug]/</code>): its middleware gets them from the page the call comes from (a
        form's, its <code>Referer</code>). From a page outside the folder, the call gets 400.
      </li>
      <li>
        <b>A call from another site</b> (its <code>Origin</code>) gets 403, a form posted from it too.
      </li>
      <li>
        <b>Only <code>server()</code> functions</b> can be called, by their id (their file and their name): no other export of a module, no
        other file. Every one of them, whether a page calls it or not: one only a <code>load</code> uses is public too.
      </li>
    </ul>
    <p>
      With a <a href="/docs/own-server">server of your own</a> (no <code>routes/</code>), <code>renderToResponse</code> answers the calls:
      nothing to add, and no middleware. With <code>renderToString</code> or <code>renderToStream</code>, answer them first:{" "}
      <code>{"(await fnResponse([], request)) ?? …"}</code>. For an API that other clients call (a mobile app, a webhook), with its own
      paths and methods, see <a href="/docs/api-routes">API routes</a>.
    </p>
    <p>
      What fk guards on the server (a write or a call from another site, a folder's middleware, redirects) and what is left to the app
      (input from the network, who is calling):{" "}
      <a href="/docs/security">Security</a>.
    </p>
  </>
);

const Forms = () => (
  <>
    <h1>Forms and validation</h1>
    <p>
      A <a href="/docs/server-functions">server function</a> receives a form the same way with or without JavaScript, from a native{" "}
      <code>{"<form>"}</code>, an <code>onSubmit</code> or any form library. A schema checks what it takes, and the page shows what it gave.
    </p>
    <h2>Its input, checked: a schema</h2>
    <p>
      Each server function is a public endpoint: anything can arrive. Give it a schema first, <code>server(schema, fn)</code>, and its
      argument is checked before the function runs. The function gets the schema's output (coerced, with defaults), typed by it. A call
      that does not match gets <code>{"{ error: { issues }, status: 422 }"}</code>, each issue with its message and its path, and the
      function is not called. Zod, Valibot, ArkType or any library that implements{" "}
      <a href="https://standardschema.dev" rel="external">
        Standard Schema
      </a>
      : fk adds no package.
    </p>
    <Code title="lib/auth.ts">{`
      import { cookies, error, redirect, server } from "fk/routes";
      import { z } from "zod";

      const SignIn = z.object({ email: z.email("Invalid e-mail"), password: z.string().min(8, "8 characters or more") });

      export const signIn = server(SignIn, async ({ email, password }) => {
        const r = await auth.signIn(email, password);
        if (r === "busy") return error({ tag: "BUSY" }, 503, { headers: { "retry-after": "5" } });
        if (r === null) return error({ tag: "WRONG" }, 401);
        cookies().set("session", r.session);
        return redirect("/");
      });
    `}</Code>
    <Code title="any form library's onSubmit (TanStack Form, React Hook Form, your own)">{`
      const { error } = await signIn(values);        // the form's values, an object
      if (error?.tag === "BUSY") busy.start();       // typed: "BUSY" | "WRONG", or the schema's issues
      else if (error?.tag === "WRONG") form.setError("password", "Wrong e-mail or password");
      else if (error && "issues" in error) for (const i of error.issues) form.setError(i.path.join("."), i.message);
    `}</Code>
    <ul class="points">
      <li>
        <b>The schema is the function's,</b> not a form's: what it takes (a DTO). A form library keeps its own state and its own schema for
        the fields, if it has one; fk owns no form state.
      </li>
      <li>
        <b>The same function for a form posted without JavaScript</b> (below): its fields become the schema's object first.
      </li>
      <li>
        <b>Its types cost nothing more</b> than the library's own: tsc over 500 functions takes the same time with the input inferred as
        written by hand in Zod and Valibot (ArkType's types +17%).
      </li>
    </ul>
    <h2>Forms, with or without JavaScript</h2>
    <p>
      <code>signIn.url</code> is where a function is called: a form's action. The browser posts the form itself, before the page is
      hydrated or with JavaScript off. After it, the browser shows the page again (a <code>303</code> to the page it came from, so its{" "}
      <code>load</code> runs again), or goes to the <code>redirect()</code> the function gave.
    </p>
    <Code title="routes/signup.tsx">{`
      const SignUp = z.object({
        name: z.string().min(2, "Too short"),
        age: z.coerce.number().int().min(18, "18 or more"),       // a form's fields are text: coerced
        address: z.object({ city: z.string() }),
        tags: z.array(z.string()).default([]),
        terms: z.stringbool().default(false),                     // a checkbox: "on", or absent
      });
      export const signUp = server(SignUp, async (input) => db.signUp(input));

      export default () => (
        <form method="post" action={signUp.url}>
          <input name="name" />
          <input name="age" type="number" />
          <input name="address.city" />                            {/* nested: { address: { city } } */}
          <input type="checkbox" name="tags[]" value="news" />     {/* a list, even of one */}
          <input type="checkbox" name="terms" />
          <button>Sign up</button>
        </form>
      );
    `}</Code>
    <p>A form's fields become the schema's object by four rules, the same with or without JavaScript:</p>
    <ul class="points">
      <li>
        <b>A name with dots is nested:</b> <code>address.city</code>; a number is an index: <code>items.0.name</code>.
      </li>
      <li>
        <b>A name sent twice, or ending in <code>[]</code>, is a list:</b> <code>tags[]</code> with one box checked is{" "}
        <code>["news"]</code>, not <code>"news"</code>.
      </li>
      <li>
        <b>An empty field is absent:</b> a required one says so, an optional one passes; an empty number field is not <code>0</code> (
        <code>z.coerce.number()</code> of <code>""</code> would be).
      </li>
      <li>
        <b>The rest as the browser sent it:</b> text and files; converting them is the schema's (<code>z.coerce</code>,{" "}
        <code>v.toNumber()</code>, <code>string.numeric.parse</code>). Checked with Zod, Valibot and ArkType.
      </li>
    </ul>
    <p>
      Without a schema, a function that takes a <code>FormData</code> gets the form as it came: <code>{"server(async (form: FormData) => …)"}</code>.
      To stay on the page, call the function from the form's submit, with the form's values or a <code>FormData</code>:{" "}
      <code>{"onSubmit={(e) => { e.preventDefault(); signUp(new FormData(e.currentTarget)); }}"}</code>. Without JavaScript the same form
      still posts.
    </p>
    <h2>Its result on the page</h2>
    <p>
      <code>formResult(fn)</code> is what the function last gave this page, as a signal: what a call resolves (<code>{"{ data }"}</code>{" "}
      or <code>{"{ error, status }"}</code>, the schema's issues among them), or <code>undefined</code>. The same signal for a form the
      browser posted and a call from code on the page.
    </p>
    <Code title="routes/signup.tsx">{`
      import { error, formResult, redirect, server } from "fk/routes";

      const SignUp = z.object({ name: z.string().min(2, "Too short"), email: z.email("Invalid e-mail") });

      export const signUp = server(SignUp, async (input) => {
        if (await db.taken(input.email)) return error({ tag: "TAKEN", email: input.email }, 409);
        await db.signUp(input);
        return redirect("/welcome");
      });

      export default function SignUp() {
        const r = formResult(signUp);
        const error = () => r.value?.error;
        // the schema's message for a field (its 422), if any
        const issue = (field: string) => error()?.issues?.find((i) => i.path[0] === field)?.message;
        return (
          <form method="post" action={signUp.url}>
            <input name="name" />
            {issue("name") && <small>{issue("name")}</small>}
            <input name="email" />
            {issue("email") && <small>{issue("email")}</small>}
            {error()?.tag === "TAKEN" && <p>{error()!.email} has an account: sign in</p>}
            <button>Sign up</button>
          </form>
        );
      }
    `}</Code>
    <p>
      The browser keeps nothing of a form it posted. To show the values again after a post without JavaScript, the function sends back
      what it wants shown, in its own <code>error()</code>. Never a password: it would travel in a cookie.
    </p>
    <ul class="points">
      <li>
        <b>Posted without JavaScript,</b> the result goes back with the <code>303</code>, in a cookie for that page alone (
        <code>HttpOnly</code>, a minute at most). The page reads and deletes it when it renders, so a refresh or the back button shows the
        page without posting again. A function that returns nothing sets no cookie.
      </li>
      <li>
        <b>A cookie holds 4 kB</b>, a browser's limit (it drops a larger one without a word): an error and a few fields fit, a long text
        does not. One too large is an error that says so (the post gets 500), not a result lost. Called from JavaScript, nothing limits it.
      </li>
      <li>
        <b>Called from code on the page</b> (<code>onSubmit</code>), it is what that call gave: the same signal, the same page for both
        ways.
      </li>
      <li>
        <b>Nothing kept</b>: another visit of the page starts with none.
      </li>
    </ul>
    <h2>While it is on its way</h2>
    <p>
      <code>pending(fn)</code> says whether a call is on its way, as a signal. It is true from the call until its answer. A form whose
      action is the function counts too: from its submit until the next page shows.
    </p>
    <Code title="routes/news.tsx">{`
      import { pending, server } from "fk/routes";

      export const subscribe = server(async (form: FormData) => db.subscribe(String(form.get("email"))));

      export default function News() {
        const busy = pending(subscribe);
        return (
          <form method="post" action={subscribe.url}>
            <input name="email" />
            <button disabled={busy.value}>{busy.value ? "Subscribing…" : "Subscribe"}</button>
          </form>
        );
      }
    `}</Code>
    <ul class="points">
      <li>
        <b>Several calls at once</b>: true until the last one ends; another function's calls do not count. A failed network ends it too
        (the call rejects).
      </li>
      <li>
        <b>A form sent by code</b> (<code>preventDefault</code>, then the call) is counted once, by its call. The back button bringing the
        page back from the browser's cache finds it false. On the server it is false. 26 B gzip more on a page that calls a server
        function, for its call's start.
      </li>
    </ul>
  </>
);

const Uploads = () => (
  <>
    <h1>File uploads</h1>
    <p>
      A <a href="/docs/server-functions">server function</a> takes files as it takes anything else: in its arguments, or in a form. The
      function gets a <code>File</code>, with its name, its type and its bytes.
    </p>
    <h2>In a call</h2>
    <p>
      A <code>File</code> or a <code>Blob</code> can be anywhere in a call's arguments. fk sends it as it is, beside the JSON, and the
      function finds it in the same place. A schema checks it like any other field.
    </p>
    <Code title="lib/profile.ts">{`
      import { locals, server } from "fk/routes";
      import { z } from "zod";

      const Profile = z.object({ name: z.string(), avatar: z.instanceof(File) });

      export const saveProfile = server(Profile, async ({ name, avatar }) => {
        // the file's bytes, as they came
        await Bun.write(\`avatars/\${locals().user!.id}.png\`, avatar);
        return { name, size: avatar.size };
      });
    `}</Code>
    <Code title="routes/profile.tsx">{`
      import { saveProfile } from "../lib/profile";

      export default () => {
        const send = async (e: SubmitEvent) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget as HTMLFormElement);
          await saveProfile({ name: String(form.get("name")), avatar: form.get("avatar") as File });
        };
        return (
          <form onSubmit={send}>
            <input name="name" />
            <input name="avatar" type="file" accept="image/*" />
            <button>Save</button>
          </form>
        );
      };
    `}</Code>
    <h2>In a form</h2>
    <p>
      A form the browser posts itself needs <code>enctype="multipart/form-data"</code>. Without it, the browser sends the file's name and
      not its bytes. <code>fk dev</code> and <code>fk build</code> warn about a form like that.
    </p>
    <Code title="routes/profile.tsx">{`
      <form method="post" action={saveProfile.url} enctype="multipart/form-data">
        <input name="name" />
        <input name="avatar" type="file" />
        <button>Save</button>
      </form>
    `}</Code>
    <h2>The size limit</h2>
    <p>
      A call's body is 10 MB at most: its arguments, its form and its files together. <code>maxSize</code> sets another limit, in bytes.
      A larger body is refused with a 413 as it arrives, before the function runs, and the message names the function and the option.
      Bun's server takes 128 MB at most.
    </p>
    <Code title="lib/videos.ts">{`
      export const upload = server(
        async (video: File) => { await Bun.write(\`videos/\${video.name}\`, video); },
        { maxSize: 100 * 1024 * 1024 }, // 100 MB
      );
    `}</Code>
    <p>
      The body is read as it arrives. A file over 1 MB goes to a temporary file, never whole in memory: a 100 MB upload takes about 27 MB of
      the server's memory. The function gets a <code>File</code> either way. The temporary file is deleted once the call has answered, so
      write it somewhere to keep it (<code>Bun.write</code>, as above).
    </p>
    <h2>Its progress</h2>
    <p>
      <code>progress(fn)</code> is how much of a call's body has gone up, as a signal: <code>{"{ loaded, total }"}</code> in bytes while
      it uploads, and <code>undefined</code> before and after.
    </p>
    <Code title="routes/videos.tsx">{`
      import { progress } from "fk/routes";
      import { upload } from "../lib/videos";

      export default () => {
        const up = progress(upload);
        return (
          <>
            <input type="file" onChange={(e) => upload(e.currentTarget.files![0]!)} />
            {up.value && <progress value={up.value.loaded} max={up.value.total} />}
          </>
        );
      };
    `}</Code>
    <p>
      <code>fetch</code> reports nothing about an upload, so fk sends the calls of a function a page watches with{" "}
      <code>XMLHttpRequest</code>. That code is only in the pages that call <code>progress()</code>.
    </p>
  </>
);

const TypedRoutes = () => (
  <>
    <h1>Typed routes</h1>
    <p>
      Links, <code>navigate</code>, loads and API calls are checked against the files in <code>routes/</code>. Rename a file, change a
      parameter or what an endpoint returns, and every place that depends on it becomes a type error.
    </p>
    <h2>How it works</h2>
    <p>
      Each file in <code>routes/</code> has a key: its path without the extension. <code>"/posts/[slug]"</code>, <code>"/api/likes"</code>,
      and <code>"/"</code> for the index.
    </p>
    <p>
      <code>fk dev</code> and <code>fk build</code> write the keys, kinds and modules into <code>.fk/routes.d.ts</code>. The file{" "}
      <code>fk-env.d.ts</code>, next to <code>routes/</code>, brings them into TypeScript: commit it.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug); // slug: string
    `}</Code>
    <h2>Links and navigation</h2>
    <Code title="anywhere">{`
      import { href, Navigate, navigate, params } from "fk/router";
      import { layoutData } from "fk/routes";

      <a href={href("/posts/[slug]", { params: { slug } })}>read</a>; // "/posts/signals"
      navigate("/posts/[slug]", { params: { slug } });
      <Navigate href="/login" />;          // in the browser (on the server: return redirect() from the load)
      params<"/posts/[slug]">();           // in any component of the page: { slug: string }
      layoutData("/posts/layout").value;   // the layout's load, typed by it

      // routes/posts/[slug].tsx renamed to [id].tsx:
      // error TS2322: Type '"/posts/[slug]"' is not assignable to type '"/" | "/posts/[id]" | …'
    `}</Code>
    <ul class="points">
      <li>
        <b>Paths are checked too.</b> <code>{'href("/posts/signals")'}</code> and <code>{"navigate(`/posts/${slug}`)"}</code> are matched
        against the pages' patterns. So are a URL's own forms (<code>"?tab=2"</code>, <code>"https://…"</code>). A string built at runtime is
        not.
      </li>
      <li>
        <b>These are errors:</b> a key no file has, a parameter missing or misnamed, a method an endpoint does not export.
      </li>
      <li>
        <b>An <code>&lt;a href&gt;</code> takes any URL,</b> and the editor suggests the app's pages for it.
      </li>
    </ul>
    <h2>API calls</h2>
    <p>
      <code>api</code> from <code>fk/api</code> calls an endpoint by its key. Each status an endpoint returns with <code>error()</code> is
      typed: checking <code>res.status</code> narrows <code>res.json()</code> to that status's body.
    </p>
    <Code title="routes/api/likes.ts">{`
      export const POST = async ({ request }: HandlerArgs<"/api/likes">) => {
        const user = session().value;
        if (!user) return error({ login: "/login" }, 401);
        const { slug } = await request.json();
        if (!(await db.post(slug))) return error({ message: "No such post" }, 404);
        return { likes: await db.like(slug, user.userId) }; // data, not a Response: sent as JSON, and typed
      };
    `}</Code>
    <Code title="a component">{`
      import { api } from "fk/api";

      const res = await api.post("/api/likes", { json: { slug } });
      if (res.status === 401) location.href = (await res.json()).login;     // { login: string }
      else if (res.status === 404) alert((await res.json()).message);       // { message: string }
      else likes.value = (await res.json()).likes;                         // the rest: { likes: number }
      // res.status === 409: a type error, a status the endpoint never answers
    `}</Code>
    <ul class="points">
      <li>
        <b>A call is a fetch.</b> It gives the <code>Response</code> whatever its status: nothing is thrown or cached for you.
      </li>
      <li>
        <b>What is not typed:</b> a plain <code>Response</code> the endpoint returns, and anything thrown.
      </li>
      <li>
        <code>fk/api</code> is its own entry point: 0.4 kB.
      </li>
    </ul>
    <h2>In CI</h2>
    <p>
      The types come from the build, so run it first: <code>fk build && tsc --noEmit</code>. Without them, any key is accepted and
      parameters are untyped.
    </p>
  </>
);

const Navigation = () => (
  <>
    <h1>Navigation</h1>
    <p>
      Links and the location, the same with <code>routes/</code> or with a <a href="/docs/router">router of your own</a>.{" "}
      <code>fk/router</code> is its own entry point: apps that do not import it carry none of it.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { href, match, navigate, params } from "fk/router";

      export default () => {
        const p = params<"/posts/[slug]">(); // { slug: string }
        const posts = match("/posts", false); // every page under /posts
        return (
          <>
            <nav>
              <a href="/">Home</a> {/* aria-current="page" while on / */}
              <a href="/posts" class={{ active: posts.value }}>Posts</a>
            </nav>
            <h1>{p.value.slug}</h1>
            <a href={href("/posts/[slug]", { params: { slug: "hello" } })}>Next</a>
            <button onClick={() => navigate("/")}>Home</button>
          </>
        );
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Links.</b> A link is an <code>&lt;a href&gt;</code>: it navigates without a page load. For a page's key with its parameters, use{" "}
        <code>{'href("/posts/[slug]", { params: { slug } })'}</code>. It is checked by the <a href="/docs/typed-routes">routes' types</a> and
        adds the router's base. A link outside the Router writes the base out, as its real URL.
      </li>
      <li>
        <b>The current page.</b> The router gives the link to the page shown <code>aria-current="page"</code>, on the server too: style it
        with <code>{'a[aria-current="page"]'}</code>. A section, active on every page under it, reads <code>{'match("/posts", false)'}</code>{" "}
        in its <code>class</code>. A link whose <code>href</code> changes is checked again at once.
      </li>
      <li>
        <b>Ahead of the click.</b> The pointer over a link loads the route's code; a lazy route keeps the page it leaves until it has loaded.
      </li>
      <li>
        <b>The scroll.</b> A navigation goes to the top, or to the <code>#hash</code> target; <code>scroll: false</code> keeps it.
      </li>
    </ul>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>navigate(to, {"{ params, replace, state, scroll }"})</code>
          </td>
          <td>
            goes to a path of the app, or a page's key with its <code>params</code>; <code>&lt;Navigate href&gt;</code> does it when rendered (a
            redirect; with file routing, in the browser: on the server, a page's load throws <code>redirect()</code>)
          </td>
        </tr>
        <tr>
          <td>
            <code>{"href(key, { params })"}</code>
          </td>
          <td>
            a page's path from its key: <code>{'href("/posts/[slug]", { params: { slug } })'}</code> is <code>/posts/signals</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>params()</code>, <code>url()</code>
          </td>
          <td>the route's parameters and the location (with the history entry's <code>state</code>), as signals</td>
        </tr>
        <tr>
          <td>
            <code>search()</code>, <code>{"setSearch({ q })"}</code>
          </td>
          <td>
            the query string as a signal, and a change to some of its keys (<code>null</code> removes one)
          </td>
        </tr>
        <tr>
          <td>
            <code>match(path, end?)</code>
          </td>
          <td>the parameters when the location matches <code>path</code>, else <code>null</code></td>
        </tr>
        <tr>
          <td>
            <code>navigating()</code>
          </td>
          <td>true while the next route loads: for a progress bar</td>
        </tr>
      </tbody>
    </table>
    <h2>The query string as state</h2>
    <p>
      Filters, a tab, a page number: kept in the URL, they survive a reload and can be shared. <code>search()</code> reads them as a
      signal. <code>setSearch()</code> changes some keys and keeps the others; <code>null</code> or <code>false</code> removes one. With{" "}
      <code>replace</code>, the back button goes through real pages, not every keystroke.
    </p>
    <Code title="routes/products.tsx">{`
      import { search, setSearch } from "fk/router";

      export default () => {
        const q = search<"q" | "sort" | "page">();   // /products?q=chair&sort=price
        return (
          <>
            <input value={q.value.q ?? ""} onInput={(e) => setSearch({ q: e.currentTarget.value || null, page: null }, { replace: true })} />
            <select value={q.value.sort ?? "new"} onChange={(e) => setSearch({ sort: e.currentTarget.value })}>
              <option value="new">Newest</option>
              <option value="price">Price</option>
            </select>
            <button onClick={() => setSearch({ page: Number(q.value.page ?? 1) + 1 })}>Next page</button>
          </>
        );
      };
    `}</Code>
    <h2>Navigating from code</h2>
    <p>
      <code>navigate()</code> after an action (a saved form, a deleted item): to a path, or a page's key with its parameters, typed.{" "}
      <code>state</code> travels with the history entry, not in the URL; <code>scroll: false</code> stays where the reader is.
    </p>
    <Code>{`
      import { navigate, url } from "fk/router";

      const { data, error } = await save(draft);
      if (error === undefined) navigate("/posts/[slug]", { params: { slug: data.slug }, state: { justSaved: true } });

      // on the post's page: the state of the entry it was reached with
      const justSaved = () => (url().value.state as { justSaved?: boolean } | undefined)?.justSaved;
      {justSaved() && <p class="notice">Saved.</p>}

      navigate("/inbox", { replace: true });          // a redirect the back button skips
      navigate("?tab=2", { scroll: false });          // the same page, the scroll kept
    `}</Code>
    <p>
      <code>&lt;Navigate href&gt;</code> does the same when it renders, replacing the history entry unless <code>replace={"{false}"}</code>: a
      branch that sends the reader elsewhere. With file routing, a
      redirect a page always needs belongs in its load (<code>return redirect("/login")</code>), so the server answers with it too.
    </p>
    <Code>{`
      {cart.value.length === 0 ? <Navigate href="/shop" /> : <Checkout />}  // replaces the entry: back does not return here
    `}</Code>
    <h2>Where the reader is</h2>
    <p>
      <code>match(path)</code> is the parameters while the location matches, else <code>null</code>; <code>end: false</code> matches the pages
      under it too. <code>navigating()</code> is true while the next page loads: a progress bar for slow ones.
    </p>
    <Code title="routes/layout.tsx">{`
      import { match, navigating } from "fk/router";

      export default (p: PageProps) => {
        const post = match("/posts/[slug]");        // { slug } on a post, null elsewhere
        const loading = navigating();
        return (
          <>
            <div class={{ progress: true, on: loading.value }} />
            <header>
              <a href="/posts" class={{ active: match("/posts", false).value !== null }}>Posts</a>
              {post.value && <span>Reading: {post.value.slug}</span>}
            </header>
            {p.children}
          </>
        );
      };
    `}</Code>
    <h2 id="page-transitions">Page transitions</h2>
    <p>
      The platform's rule for a page load's view transitions turns them on for the router's navigations too: with it in the app's CSS, each
      new page shows in a <a href="https://developer.mozilla.org/docs/Web/API/View_Transition_API">view transition</a>. The browser cross-fades
      the old page into the new one; the rest is CSS.
    </p>
    <Code title="routes/global.css">{`
      @view-transition {
        navigation: auto;
      }

      /* a part that moves on its own: the same name on both pages */
      .post-title {
        view-transition-name: title;
      }

      /* into or out of another layout: the old page leaves before the new one comes */
      :active-view-transition-type(layout)::view-transition-old(root) {
        animation-duration: 120ms;
      }
      :active-view-transition-type(layout)::view-transition-new(root) {
        animation-delay: 120ms;
      }

      /* the reader asked for less motion */
      @media (prefers-reduced-motion: reduce) {
        ::view-transition-group(*),
        ::view-transition-old(*),
        ::view-transition-new(*) {
          animation: none;
        }
      }
    `}</Code>
    <ul class="points">
      <li>
        <b>When.</b> On a navigation to another page (a link, <code>navigate()</code>, back and forward), once its code and data have loaded: the
        old page stays until then, and the transition takes one frame to capture it. A query or a hash changed on the same page shows at once,
        as does the first page.
      </li>
      <li>
        <b>The scroll</b> goes with the new page, inside the transition: the old one is captured where it was.
      </li>
      <li>
        <b>Another layout.</b> When the new page has other layouts around it than the one it leaves (a guide with a sidebar, a Lab page
        without), the transition has the type <code>layout</code>. The CSS can animate that change apart, with{" "}
        <code>:active-view-transition-type(layout)</code>. These docs fade one page out before the other comes in there, so a sidebar is
        never drawn across the other page's text.
      </li>
      <li>
        <b>What it costs.</b> <code>fk build</code> and <code>fk dev</code> look for the rule in the app's CSS, imported or in{" "}
        <code>public/</code>. Only an app with the rule carries the code (~120 B gzip). The layouts' comparison is only in an app whose CSS
        reads the type <code>layout</code> (~65 B more). These docs have both: follow a link in the sidebar.
      </li>
      <li>
        <b>Where it works.</b> With <code>routes/</code> and with <a href="/docs/router">fk/router</a>. A browser without view transitions
        shows the page at once, as without the rule.
      </li>
    </ul>
  </>
);

const Routing = () => (
  <>
    <h1>Router</h1>
    <p>
      Without <code>routes/</code>, the routes are declared in the app. The most specific route wins, nested routes are layouts that stay
      mounted, and a route stays mounted while only its parameters change. Links, <code>navigate</code> and the hooks are the same as with
      files: see <a href="/docs/navigation">Navigation</a>.
    </p>
    <Code>{`
      import { Route, Router, params } from "fk/router";

      const User = () => {
        const p = params<"/users/[id]">(); // { id: string }
        return <h1>User {p.value.id}</h1>;
      };

      <Router>
        <Route path="/" component={Home} />
        <Route path="/users" component={UsersLayout}>
          <Route path="/[id]" component={User} />
        </Route>
        <Route path="/[...rest]" component={NotFound} />
      </Router>
    `}</Code>
    <p>
      A route with routes inside it is their layout: its <code>children</code> are the matched one, and it stays mounted (its state, its
      scroll) while the reader moves between them.
    </p>
    <Code>{`
      import { lazy } from "fk";
      import { Route, Router } from "fk/router";

      const UsersLayout = (p: { children?: Children }) => (
        <section class="split">
          <UserList />          {/* mounted once for every /users/… page */}
          <main>{p.children}</main>
        </section>
      );

      const Settings = lazy(() => import("./Settings")); // its own chunk, loaded on hover or first visit

      // the app served under /app (a page of a larger site): links and navigate() add the base
      <Router base="/app">
        <Route path="/users" component={UsersLayout}>
          <Route path="/" component={() => <p>Pick a user</p>} />
          <Route path="/[id]" component={User} />
        </Route>
        <Route path="/settings" component={Settings} />
      </Router>;
    `}</Code>
    <p>
      A route's <code>component</code> may be a <code>lazy()</code> one: its code loads on the first visit, or when the pointer gets over a
      link to it.
    </p>
    <table>
      <thead>
        <tr>
          <th>API</th>
          <th>What it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>{"<Route path component>"}</code>
          </td>
          <td>
            a route; <code>[name]</code> is a parameter, <code>[...name]</code> the rest of the path; children are routes inside it
          </td>
        </tr>
        <tr>
          <td>
            <code>{"<Router base=\"/app\">"}</code>
          </td>
          <td>the path the app is served under: routes, links and <code>navigate()</code> leave it out</td>
        </tr>
        <tr>
          <td>
            <code>{"<Router url={request.url} onRedirect>"}</code>
          </td>
          <td>
            on the server: renders that URL with a state of its own; a <code>&lt;Navigate&gt;</code> calls <code>onRedirect(href)</code> (see{" "}
            <a href="/docs/own-server">Your own server</a>)
          </td>
        </tr>
      </tbody>
    </table>
  </>
);

const Server = () => (
  <>
    <h1>Server rendering</h1>
    <p>
      With <code>routes/</code> (or a <a href="/docs/own-server">server of your own</a>) the same components render on the server: each
      template is compiled to a string builder, there is no DOM on the server. The browser then <b>hydrates</b>: it takes over the server's
      nodes, creating none again, and only then runs the app's code that needs the page.
    </p>
    <ul class="points">
      <li>
        <b>Streaming.</b> The page is sent as soon as what it loads outside any <code>Suspense</code> has loaded; each boundary's content follows
        when its data does, put in place by a small script.
      </li>
      <li>
        <b>Data once.</b> A page's <code>load</code> and the resources load on the server; their values go with the page, and the browser starts
        with them instead of asking again.
      </li>
      <li>
        <b>Search engines.</b> A crawler gets the whole page at once, with its complete head (see <a href="/docs/head">Head and status</a>).
      </li>
      <li>
        <b>Mismatches.</b> In development, what the browser renders differently from the server is reported in the console.
      </li>
    </ul>
    <StreamingFlow />
    <Code title="routes/posts/[slug].tsx">{`
      import { resource, Suspense } from "fk";
      import { comments } from "../../lib/posts"; // a server function

      export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug); // fast: in the first bytes

      const Comments = (p: { slug: string }) => {
        const list = resource(() => p.slug, comments);                // slow: streamed after
        return <ul>{list.value?.map((c) => <li>{c.text}</li>)}</ul>;
      };

      export default (p: PageProps<typeof load>) => (
        <article>
          <h1>{p.data.title}</h1>
          <div innerHTML={p.data.html} />
          <Suspense fallback={<p>Loading comments…</p>}>
            <Comments slug={p.data.slug} />
          </Suspense>
        </article>
      );
    `}</Code>
    <p>
      Without the <code>Suspense</code>, the page would wait for the comments before sending a byte. With it, the reader sees the post after
      the load's 20 ms, not the comments' 1.4 s; a crawler still gets everything, in the same response.
    </p>
    <Code>{`
      const Clock = () => {
        const now = signal(""); // the server sends it empty
        onMount(() => {
          // the browser only: window, timers, the DOM
          const id = setInterval(() => (now.value = new Date().toLocaleTimeString()), 1000);
          onCleanup(() => clearInterval(id));
        });
        return <time>{now.value}</time>;
      };
    `}</Code>
    <p>
      On the server <code>effect()</code> and <code>onMount()</code> do not run, and a <code>Portal</code> renders when hydrated: code that
      needs the browser goes in them.
    </p>
  </>
);

const Sessions = () => (
  <>
    <h1>Sessions</h1>
    <p>
      <code>session()</code> is who a request is, kept between requests. It works like <code>cookies()</code>: in a middleware, a load, an
      endpoint or a server function. Its data is read before any of them runs, and what they set is written as the request answers. There
      is nothing to save by hand.
    </p>
    <h2>Defining a session</h2>
    <p>
      <code>routes/session.ts</code> says what a session holds. Every <code>session()</code> in the app is typed by it.
    </p>
    <Code title="routes/session.ts">{`
      import { sessions } from "fk/routes";

      export default sessions<{ userId: string; theme?: "light" | "dark" }>();
    `}</Code>
    <h2>Reading and writing</h2>
    <Code title="routes/login.ts">{`
      import { error, redirect, session } from "fk/routes";

      export const POST = async ({ request }) => {
        const form = await request.formData();
        const user = await signIn(form);
        if (!user) return error({ message: "Wrong e-mail or password" }, 401);
        // "remember me": a month; otherwise the app's lifetime
        session().set({ userId: user.id }, form.has("remember") ? { maxAge: 60 * 60 * 24 * 30 } : undefined);
        return redirect("/");
      };
    `}</Code>
    <Code>{`
      const userId = session().value?.userId; // any load, endpoint, server function or middleware: typed
      session().update({ theme: "dark" });     // a field changed, the others kept
      session().clear();                       // signed out
    `}</Code>
    <h2>Where it is kept</h2>
    <p>
      By default, in the cookie, encrypted with AES-GCM: unreadable, and a cookie changed by hand no longer opens. The cookie is HttpOnly
      and SameSite=Lax, and Secure except on localhost.
    </p>
    <ul class="points">
      <li>
        <b>Each <code>set</code> seals it anew,</b> so a sign-in never keeps the session the request came with.
      </li>
      <li>
        <b>A cookie holds about 4 kB.</b> More is an error at <code>set</code>, not a session the browser silently drops. Keep an id there,
        and the rest in your database or in a <a href="#store">store</a>.
      </li>
    </ul>
    <h2>How long it lasts</h2>
    <p>
      7 days, renewed while it is used. A session past half its lifetime is renewed for all of it by the next request that reads it: one
      write per half-life, not one per request. With <code>rolling: false</code>, it ends 7 days after <code>set</code>, used or not.
    </p>
    <h2>The secret</h2>
    <p>
      <code>SESSION_SECRET</code> seals the cookie: a long random string, the same on every server (
      <code>openssl rand -base64 32</code>).
    </p>
    <ul class="points">
      <li>
        <b>In development,</b> without it, fk makes one for the run: sessions end when the server restarts.
      </li>
      <li>
        <b>In production,</b> the built server does not start without it, and says what to set.
      </li>
    </ul>
    <h2 id="config">Options</h2>
    <Code title="routes/session.ts">{`
      export default sessions<{ userId: string }>({
        secret: [process.env.SESSION_KEY, process.env.SESSION_KEY_OLD], // the first seals, each opens: rotation
        maxAge: 60 * 60 * 24,                                          // a day, unless set says otherwise
        cookie: { name: "sid", domain: ".example.com" },               // app. and admin. share it
        store: "sessions.sqlite",                                      // the data on the server
      });
    `}</Code>
    <h2 id="store">A store</h2>
    <p>
      With a store, the data stays on the server and the cookie holds a random id. That changes three things:
    </p>
    <ul class="points">
      <li>
        <b><code>clear()</code> ends the session at once.</b> Its cookie, replayed from anywhere, opens nothing, so a stolen one is worth
        nothing. The user's sessions on other devices go on.
      </li>
      <li>
        <b>No size limit.</b>
      </li>
      <li>
        <b>No secret needed.</b> If one is given, the id is sealed too.
      </li>
    </ul>
    <p>
      A path is a SQLite file (Bun's own), on this server, relative to where it runs. For several servers, give the app's own store, sync
      or async (Redis, Postgres):
    </p>
    <Code title="routes/session.ts">{`
      export default sessions<{ userId: string }>({
        store: {
          // the session as a string (fk serializes it), and when it expires (a Date)
          get: (id) => redis.get(\`session:\${id}\`),
          set: (id, value, expires) => redis.set(\`session:\${id}\`, value, "PXAT", expires.getTime()),
          delete: (id) => redis.del(\`session:\${id}\`),
        },
      });
    `}</Code>
    <h2>Fields that changed between deploys</h2>
    <p>
      <code>data</code> checks what is read from older sessions. It returns the data, typed as the session, or throws to drop the session.
    </p>
    <Code>{`
      export default sessions({
        data: (stored) => ({ userId: String((stored as { userId: unknown }).userId) }),
      });
    `}</Code>
    <h2 id="external">A sign-in made elsewhere</h2>
    <p>
      When your own API signs users in, it answers with its <code>Set-Cookie</code>. fk's server signs in on the user's behalf and keeps
      that cookie in its session. Each call to the API carries it, and the browser only ever holds fk's cookie. With a store, the API's
      cookie never leaves the server, and fk needs no secret.
    </p>
    <Code title="routes/session.ts">{`
      export default sessions<{ apiCookie: string }>({ store: "sessions.sqlite" });
    `}</Code>
    <Code title="routes/login.ts">{`
      export const POST = async ({ request }) => {
        const res = await fetch("https://api.example.com/login", { method: "POST", body: await request.formData() });
        if (!res.ok) return error({ message: "Wrong e-mail or password" }, 401);
        const c = Bun.Cookie.parse(res.headers.getSetCookie()[0]!);
        session().set({ apiCookie: \`\${c.name}=\${c.value}\` }, { maxAge: c.maxAge });
        return redirect("/");
      };
    `}</Code>
    <Code title="lib/api.ts">{`
      export const api = async (path: string) => {
        const res = await fetch("https://api.example.com" + path, { headers: { cookie: session().value?.apiCookie ?? "" } });
        if (res.status === 401) session().clear(); // the API ended it first
        return res;
      };
    `}</Code>
    <h2>WebSockets</h2>
    <p>
      A WebSocket keeps the session its handshake had: its middleware reads it and passes it on in <code>locals</code>. A sign-out does
      not reach a connection already open. To end those too, the sign-out publishes to the user's topic, and the socket closes on it.
    </p>
    <Code title="routes/logout.ts">{`
      export const POST = () => {
        publish(\`user:\${session().value?.userId}\`, "signed-out");
        session().clear();
        return redirect("/");
      };
    `}</Code>
    <Code title="routes/live/socket.ts">{`
      export const socket: Socket<"/live/socket"> = {
        // each connection on its user's topic (its middleware passed the session's user in locals)
        open(ws) {
          ws.subscribe(\`user:\${ws.data.locals.userId}\`);
        },
      };
    `}</Code>
    <Code title="in the browser">{`
      ws.addEventListener("message", (e) => {
        if (e.data === "signed-out") ws.close();
      });
    `}</Code>
    <h2>What a session is not for</h2>
    <ul class="points">
      <li>Signing in itself: passwords, OAuth.</li>
      <li>
        A token for a mobile app or an API: that is an <code>Authorization</code> header, not a cookie.
      </li>
      <li>A static page: it is built before anyone visits.</li>
    </ul>
    <p class="note">
      Cost: nothing in the browser. On the server, a request without a session cookie reads one header; with one, ~1 µs to open it
      (AES-GCM), or the store's read.
    </p>
    <p>
      What fk guards on the server and what is left to the app: <a href="/docs/security">Security</a>.
    </p>
  </>
);

const I18n = () => (
  <>
    <h1>Internationalization</h1>
    <p>
      <code>routes/i18n.ts</code> names the app's languages, with <code>fk/i18n</code>'s <code>locales()</code>. Each has its messages, <code>messages/&lt;locale&gt;.ts</code> (<code>.tsx</code> with JSX in a message), and its pages
      under its prefix: <code>/pt/posts/x</code> is <code>routes/posts/[slug].tsx</code> in Portuguese, the default with none. Links,{" "}
      <code>href()</code> and <code>navigate()</code> keep a page's locale.
    </p>
    <Code title="routes/i18n.ts">{`
      import { locales } from "fk/i18n";

      export default locales({ default: "en", others: ["pt", "es"], timeZone: "America/Sao_Paulo" });
    `}</Code>
    <Code title="messages/en.tsx">{`
      import { plural } from "fk/i18n";

      export const hello = (name: string) => \`Hello, \${name}\`;
      export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} items\` });
      export const terms = (link: (text: string) => JSX.Element) => <>I agree to the {link("terms")}</>;
    `}</Code>
    <Code title="messages/pt.tsx">{`
      import { plural } from "fk/i18n";

      export const hello = (name: string) => \`Olá, \${name}\`;
      export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} itens\` });
      export const terms = (link: (text: string) => JSX.Element) => <>Aceito os {link("termos")}</>;
    `}</Code>
    <Code title="a component">{`
      import { href } from "fk/router";
      import { alternate, format, messages } from "fk/i18n";

      const t = messages(); // the page's locale's, typed by messages/en.ts
      <p>{t.hello(user.name)} · {t.items(cart.length)}</p>
      <p>{format.number(total, { style: "currency", currency: "BRL" })} · {format.date(post.date, { dateStyle: "long" })}</p>
      <a href={href("/posts/[slug]", { params: { slug } })}>…</a> // "/pt/posts/x" on a Portuguese page
      <a href={alternate("en")} hreflang="en">English</a>        // this page in English (a full load, its messages)
    `}</Code>
    <ul class="points">
      <li>
        <b>Messages are functions</b>, each an export of its own: a parameter typed, a plural through <code>plural()</code> (
        <code>Intl.PluralRules</code>: the forms each language has), a link or bold inside a sentence as JSX. The default locale's file
        types every <code>messages()</code>. The build compares each other locale's file with it: a key missing, added or with other
        parameters stops the build, naming the key and the file. In <code>fk dev</code> it is a warning, for a translation under way.
      </li>
      <li>
        <b>
          <code>format.number</code> and <code>format.date</code>
        </b>{" "}
        are <code>Intl</code>'s, in the page's locale, each formatter made once. Dates use the app's <code>timeZone</code>, so the server
        and the browser write the same text; in each one's own time zone, hydration would show a mismatch.
      </li>
      <li>
        <b>The reader's language.</b> The root (<code>/</code>) sends them to theirs: the one they chose last (a page in a locale is
        remembered, the <code>locale</code> cookie), or <code>Accept-Language</code>'s. The default's prefix (<code>/en/posts/x</code>)
        redirects to the page without it. Every page's head has its hreflang links, and <code>&lt;html lang&gt;</code> its locale.
      </li>
      <li>
        <b>Switching language</b> is a link to <code>alternate(locale)</code>. The router knows the app's locales, so a link to another
        locale's page loads it whole, with its messages. <code>hreflang</code> on the link is for search engines and screen readers; the link
        works without it. A path is the same in every locale (<code>/pt/posts/x</code>); a slug per locale is the app's data.
      </li>
      <li>
        <code>locale()</code> and <code>messages()</code> work in components, loads, endpoints, server functions and middleware: a call or
        a navigation's data is in its page's locale.
      </li>
      <li>
        <b>Each page gets its own messages</b>, in its locale only: the build follows a route's imports (its layouts, the app's
        components) and sends the messages it reads, with its code, announced in the page's head. A message no page reads reaches no
        browser; a page reading them by a computed key (<code>t[key]</code>) gets them all.
      </li>
      <li>
        <b>Static pages</b> (<code>prerender()</code>) are written once per locale: <code>/about</code> and <code>/pt/about</code>.
      </li>
      <li>
        <b>Variants</b> (<code>pt-BR</code>, <code>pt-PT</code>): set <code>fallback: {"{ \"pt-PT\": \"pt-BR\" }"}</code> in{" "}
        <code>routes/i18n.ts</code>, and <code>messages/pt-PT.ts</code> holds only what differs. The rest comes from the first locale in
        the chain that has it, both in the build's check and in each page's messages.
      </li>
      <li>
        <b>Typed</b>: <code>locale()</code> is one of the names in <code>routes/i18n.ts</code>, and <code>alternate("br")</code> a type
        error. A language written right to left (Arabic, Hebrew) gets <code>&lt;html dir="rtl"&gt;</code>.
      </li>
      <li>
        <b>Translators.</b> <code>fk messages export</code> writes <code>translations/&lt;locale&gt;.json</code>: each locale's messages
        as text (<code>"Olá, {"{name}"}"</code>, and "" for one not yet translated), the flat JSON that translation tools read.{" "}
        <code>fk messages import translations/pt.json</code> writes a translator's texts back into <code>messages/pt.ts</code>, with the
        default locale's parameters, and checks the locales as the build does. A message with logic (a <code>plural()</code>, JSX) is
        listed, to edit in its file.
      </li>
      <li>
        <b>What it costs</b>, against the same page writing its texts and <code>Intl</code> by hand: <code>messages()</code> +174 B
        gzip, <code>plural()</code> +147 B, <code>format</code> +172 B. An app without <code>routes/i18n.ts</code> +15 B. Against the
        others (2 locales × 500 messages, a page showing 3): fk 466 B, Paraglide 4,284 B, next-intl 15,432 B.
      </li>
    </ul>
    <h2>A language switcher</h2>
    <Code title="components/Languages.tsx">{`
      import { alternate, locale, type Locale } from "fk/i18n";
      import i18n from "../routes/i18n";

      const all = [i18n.config.default, ...i18n.config.others] as Locale[];

      export const Languages = () => (
        <nav aria-label="Language">
          {all.map((l) => (
            <a href={alternate(l)} hreflang={l} aria-current={l === locale() ? "true" : undefined}>
              {new Intl.DisplayNames([l], { type: "language" }).of(l)}  {/* "English", "Português", "Español" */}
            </a>
          ))}
        </nav>
      );
      // on /pt/posts/x: links to /posts/x, /pt/posts/x (current) and /es/posts/x
    `}</Code>
    <h2>The locale in the data</h2>
    <p>
      <code>locale()</code> works where data is read: a load, a server function, an endpoint. A navigation's data request and a call from a
      page are in that page's locale.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { locale, messages } from "fk/i18n";

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug, locale());           // "pt" under /pt: the Portuguese version
        if (!post) return error({ message: messages().notFound() }, 404); // the error page's text, translated too
        return post;
      };

      export default (p: PageProps<typeof load>) => {
        const t = messages();
        return (
          <article>
            <h1>{p.data.title}</h1>
            <p>{t.terms((text) => <a href="/terms">{text}</a>)}</p> {/* "I agree to the terms", the link inside */}
          </article>
        );
      };
    `}</Code>
    <h2>Variants</h2>
    <Code title="routes/i18n.ts">{`
      export default locales({ default: "en", others: ["pt-BR", "pt-PT"], fallback: { "pt-PT": "pt-BR" } });
    `}</Code>
    <Code title="messages/pt-PT.ts">{`
      // only what differs from pt-BR: every other message comes from messages/pt-BR.ts
      export const cart = () => "Carrinho de compras";
      export const phone = () => "Telemóvel";
    `}</Code>
    <h2>For translators</h2>
    <Code title="terminal">{`
      $ fk messages export
        translations/en.json  42 messages
        translations/pt.json  42 messages, 3 to translate
        with logic, edited in messages/<locale>.ts: items, terms

      # translations/pt.json, as a translation tool reads it:
      # { "hello": "Olá, {name}", "cart": "", "phone": "" }

      $ fk messages import translations/pt.json
        messages/pt.ts: 42 messages written
    `}</Code>
  </>
);

const Env = () => (
  <>
    <h1>Environment variables</h1>
    <p>
      Read them with <code>process.env</code>, as in any Bun program. Bun loads the <code>.env</code> file of the folder a command runs in:{" "}
      <code>fk dev</code>, <code>fk build</code> or the built server. The name decides what reaches the browser: only variables named{" "}
      <code>PUBLIC_…</code>.
    </p>
    <Code title=".env">{`
      PUBLIC_SITE_NAME=My blog
      DATABASE_URL=postgres://user:secret@db/blog
    `}</Code>
    <Code title="routes/index.tsx">{`
      import { db } from "../lib/db"; // reads process.env.DATABASE_URL

      export const load = () => db.posts(); // on the server: any variable

      export default (p: { data: Post[] }) => (
        <>
          <h1>{process.env.PUBLIC_SITE_NAME}</h1> {/* on the server and in the browser */}
          {p.data.map((post) => <a href={\`/posts/\${post.slug}\`}>{post.title}</a>)}
        </>
      );
    `}</Code>
    <h2>On the server</h2>
    <p>
      A page's <code>load</code>, a <code>server()</code> function, an endpoint and a middleware read every variable. They read them when
      the server runs, so the same build moves between machines with its secrets.
    </p>
    <h2>In the browser</h2>
    <p>
      Only <code>process.env.PUBLIC_NAME</code>, written out in full. <code>fk build</code> and <code>fk dev</code> write its value into
      the bundle when they build it; a variable that is not set is <code>undefined</code>.
    </p>
    <p>
      The server built alongside has the same value, so a page and its hydration agree. Changing the value means building again.
    </p>
    <p>
      <code>process.env.NODE_ENV</code> is <code>"production"</code> in a build, on the server and in the browser, whatever the shell
      had.
    </p>
    <h2>A mistake stops the build</h2>
    <p>
      Code that reaches the browser (a component, or a module it imports) can only read <code>PUBLIC_</code> variables. Any other stops
      the build, with the file, the line and the fix.
    </p>
    <Code title="routes/index.tsx">{`
      export default () => <p>{process.env.DATABASE_URL}</p>; // a secret, in code the browser gets
    `}</Code>
    <Code title="terminal">{`
      $ fk build
      error: routes/index.tsx:1: process.env.DATABASE_URL in code that runs in the browser. fk expected only
      PUBLIC_ variables there: they are written into the browser's bundle when it is built, so a secret would
      be public. Read DATABASE_URL on the server, in the page's load or a server() function, and pass the page
      what it needs; or name it PUBLIC_DATABASE_URL if its value may be public.
    `}</Code>
    <p>The fix keeps the secret on the server:</p>
    <Code title="routes/index.tsx">{`
      export const load = async () => ({ posts: await db.posts() }); // db reads DATABASE_URL, on the server

      export default (p: PageProps<typeof load>) => <ul>{p.data.posts.map((post) => <li>{post.title}</li>)}</ul>;
    `}</Code>
    <ul class="points">
      <li>
        <b>One way, written out.</b> The build also stops at <code>process.env</code> read whole (<code>{"const { A } = process.env"}</code>
        , <code>process.env[name]</code>), at <code>import.meta.env</code> and at <code>Bun.env</code> in browser code.
      </li>
      <li>
        <b>Not checked:</b> a page's <code>load</code> and a <code>server()</code> function's body. They are not in the browser's code.
      </li>
    </ul>
  </>
);

const WebSockets = () => (
  <>
    <h1>WebSockets</h1>
    <p>
      A route file that exports <code>socket</code> takes WebSocket connections at its path. <code>socket</code> is Bun's WebSocket handler
      (<code>open</code>, <code>message</code>, <code>close</code>, <code>drain</code>), and <code>ws</code> is Bun's: <code>ws.send</code>,{" "}
      <code>ws.subscribe</code>, <code>ws.publish</code>. The browser connects with the platform's <code>WebSocket</code>: nothing of fk in
      its bundle.
    </p>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe(\`chat:\${ws.data.params.room}\`);
        },
        message(ws, text) {
          // to every other connection on the topic
          ws.publish(\`chat:\${ws.data.params.room}\`, \`\${ws.data.locals.user}: \${text}\`);
        },
      };
    `}</Code>
    <Code title="the browser">{`
      const ws = new WebSocket("/chat/lobby/socket");
      ws.onmessage = (e) => (last.value = e.data);
      ws.send("hello");
    `}</Code>
    <ul class="points">
      <li>
        <b>The handshake is a request like the others:</b> the folder's <a href="/docs/middleware">middleware</a> runs first (its cookies, a
        redirect or a 401 refuses the connection), and <code>ws.data</code> has the path's <code>params</code> and the middleware's{" "}
        <code>locals</code>, typed by the file's key.
      </li>
      <li>
        <b>Topics, not routes.</b> <code>ws.subscribe(topic)</code> puts a connection on a topic; a message published to it reaches every
        connection on it, whichever file opened it. Topics are the server's: give them a prefix (<code>chat:</code> + the room).
      </li>
      <li>
        <b>From anywhere on the server</b> (a <code>load</code>, an endpoint, a <code>server()</code> function, a middleware),{" "}
        <code>publish(topic, message)</code> from <code>fk/routes</code> sends to the browsers on a topic. It is Bun's{" "}
        <code>server.publish</code>. A socket's <code>message</code> runs only for what a browser sends.
      </li>
      <li>
        A file can export <code>socket</code> beside <code>GET</code>, <code>POST</code>…; with <code>socket</code> only, its path asked without
        a handshake answers 426.
      </li>
    </ul>
    <h2>A chat, both sides</h2>
    <Code title="routes/chat/[room]/socket.ts">{`
      import type { Socket } from "fk/routes";

      const topic = (room: string) => \`chat:\${room}\`;

      export const socket: Socket<"/chat/[room]/socket"> = {
        open(ws) {
          ws.subscribe(topic(ws.data.params.room));
          ws.publish(topic(ws.data.params.room), JSON.stringify({ kind: "joined", user: ws.data.locals.user.name }));
        },
        message(ws, raw) {
          const text = String(raw).slice(0, 500);                       // what a browser sends: check it
          const msg = JSON.stringify({ kind: "message", user: ws.data.locals.user.name, text });
          ws.publish(topic(ws.data.params.room), msg);                  // the others
          ws.send(msg);                                                 // and the sender
        },
        close(ws) {
          ws.publish(topic(ws.data.params.room), JSON.stringify({ kind: "left", user: ws.data.locals.user.name }));
        },
      };
    `}</Code>
    <Code title="routes/chat/[room]/index.tsx">{`
      import { onCleanup, onMount, signal } from "fk";
      import { params } from "fk/router";

      type Line = { kind: "joined" | "left" | "message"; user: string; text?: string };

      export default () => {
        const room = params<"/chat/[room]">();
        const lines = signal<Line[]>([]);
        const draft = signal("");
        let ws: WebSocket | undefined;
        onMount(() => {
          ws = new WebSocket(\`/chat/\${room.value.room}/socket\`);     // the page's own origin, ws: or wss:
          ws.onmessage = (e) => (lines.value = [...lines.value, JSON.parse(e.data)]);
          onCleanup(() => ws?.close());                                  // the page left: the connection closed
        });
        return (
          <>
            <ul>{lines.value.map((l) => <li>{l.kind === "message" ? \`\${l.user}: \${l.text}\` : \`\${l.user} \${l.kind}\`}</li>)}</ul>
            <form onSubmit={(e) => { e.preventDefault(); ws?.send(draft.value); draft.value = ""; }}>
              <input value={draft.value} onInput={(e) => (draft.value = e.currentTarget.value)} />
            </form>
          </>
        );
      };
    `}</Code>
    <h2>From the rest of the server</h2>
    <Code title="routes/chat/[room]/index.tsx">{`
      import { publish, type LoadArgs } from "fk/routes";

      export const load = async ({ params }: LoadArgs<"/chat/[room]">) => {
        publish(\`chat:\${params.room}\`, "someone is reading");
        return db.messages(params.room);
      };
    `}</Code>
    <h2 id="routers">A router's WebSockets (Hono)</h2>
    <p>
      A <a href="/docs/api-routes">router file</a> gets Bun's server as its <code>fetch</code>'s second argument, as <code>Bun.serve</code>{" "}
      gives it, and exports its WebSocket handler as <code>websocket</code>: fk sends it the events of the connections its{" "}
      <code>fetch</code> opened. Its code is the one it would have on a server of its own.
    </p>
    <Code title="routes/api/[...rest].ts">{`
      import { app } from "../../api/app"; // uses upgradeWebSocket from hono/bun
      export { websocket } from "hono/bun";

      export const fetch = app.fetch;
    `}</Code>
    <ul class="points">
      <li>
        A router that opens a WebSocket and exports no <code>websocket</code> is an error naming the export, not a connection whose events go
        nowhere.
      </li>
      <li>
        <b>What it costs:</b> nothing in the browser; on the server, one look-up per event: an echo at 100 connections runs at the speed of{" "}
        <code>Bun.serve</code> alone (about 150,000 messages a second on both). A server without a socket has no WebSocket handler.
      </li>
    </ul>
  </>
);

const OwnServer = () => (
  <>
    <h1>Your own server</h1>
    <p>
      Without <code>routes/</code>, a page rendered on the server is a server entry, exporting a <code>fetch</code> handler, and a client
      entry that hydrates. <code>fk dev server.tsx</code> and <code>fk build server.tsx</code> make both (see{" "}
      <a href="/docs/quick-start">Quick start</a>); what it renders is described in <a href="/docs/server">Server rendering</a>.
    </p>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App"; // its <Router url={props.url}> renders the request's path

      export default (request: Request) => renderToResponse(() => <App url={request.url} />, { request });
    `}</Code>
    <p>
      <code>renderToResponse</code> writes the whole document, with the client's script and <a href="/docs/styles">stylesheet</a> in it.
      Its options change that: <code>stream: false</code>, <code>head</code>, <code>lang</code>, <code>headers</code>, <code>client</code>,{" "}
      <code>styles</code>, <code>prefix</code> and <code>suffix</code>. <code>renderToString</code> and{" "}
      <code>renderToStream</code> give the app's markup alone, to place yourself. <code>renderToResponse</code> also answers the calls
      to <a href="/docs/server-functions">server functions</a>.
    </p>
    <h2>The app, both sides</h2>
    <Code title="App.tsx">{`
      import { Navigate, Route, Router } from "fk/router";

      // on the server: the request's URL, and a <Navigate> there becomes a 302 (a Response thrown is sent in place of the page)
      // in the browser: no url, the location
      export const App = (p: { url?: string }) => (
        <Router url={p.url} onRedirect={(href) => { throw new Response(null, { status: 302, headers: { location: href } }); }}>
          <Route path="/" component={Home} />
          <Route path="/old-home" component={() => <Navigate href="/" />} />
          <Route path="/[...rest]" component={NotFound} />   {/* its <Status code={404} /> sets the response's */}
        </Router>
      );
    `}</Code>
    <Code title="client.tsx">{`
      import { hydrate } from "fk";
      import { App } from "./App";

      hydrate(() => <App />); // takes over the server's nodes
    `}</Code>
    <Code title="server.tsx">{`
      import { renderToResponse } from "fk/server";
      import { App } from "./App";

      export default (request: Request) =>
        renderToResponse(() => <App url={request.url} />, {
          request,                                   // and the calls to server functions answered
          lang: "en",
          head: '<link rel="icon" href="/icon.svg">',
          headers: { "cache-control": "no-store" },
        });
    `}</Code>
    <h2>Inside a server you have</h2>
    <p>
      <code>renderToString</code> gives the app's markup alone, for a page an existing server writes around it (a Hono route, an Express
      template):
    </p>
    <Code>{`
      import { renderToString } from "fk/server";

      app.get("/widgets/:id", async (c) => {
        const html = await renderToString(() => <Widget id={c.req.param("id")} />);
        return c.html(\`<!doctype html><title>Widget</title><div id="w">\${html}</div><script type="module" src="/widget.js"></script>\`);
      });
    `}</Code>
    <p>
      Without the CLI, compile the server's modules with the plugin's <code>ssr</code> option: <code>preload = ["fk/ssr-plugin"]</code> in{" "}
      <code>bunfig.toml</code>, or <code>{"Bun.build({ plugins: [fk({ ssr: true })] })"}</code>.
    </p>
  </>
);

const Head = () => (
  <>
    <h1>Head and status</h1>
    <p>
      <code>&lt;title&gt;</code>, <code>&lt;meta&gt;</code> and <code>&lt;link&gt;</code> written in any component go to the document's head,
      on the server and in the browser. One per key; the latest rendered wins and the one before is back when it goes. Nothing to import.
    </p>
    <Code>{`
      const Post = () => (
        <article>
          <title>{post.value.title} · Blog</title>
          <meta name="description" content={post.value.summary} />
          <h1>{post.value.title}</h1>
        </article>
      );

      // a server of your own: the status of the response
      const NotFound = () => (
        <>
          <title>Not found</title>
          <Status code={404} />
        </>
      );
    `}</Code>
    <h2>One per key</h2>
    <p>
      Two elements with the same key are one: the one rendered last is in the head, and when it goes (its page left, its branch closed) the
      one before is back. What makes the key:
    </p>
    <table>
      <thead>
        <tr>
          <th>element</th>
          <th>its key</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>&lt;title&gt;</code>
          </td>
          <td>one for the document</td>
        </tr>
        <tr>
          <td>
            <code>&lt;meta&gt;</code>
          </td>
          <td>
            its <code>name</code>, <code>property</code> (Open Graph), <code>http-equiv</code>, or <code>charset</code>
          </td>
        </tr>
        <tr>
          <td>
            <code>&lt;link&gt;</code>
          </td>
          <td>
            its <code>rel</code> and <code>href</code>; <code>rel</code> alone for <code>canonical</code> and <code>icon</code>
          </td>
        </tr>
      </tbody>
    </table>
    <p>So a layout sets the defaults and a page under it overrides what it needs, the rest kept:</p>
    <Code title="routes/layout.tsx">{`
      export default (p: { children: Children }) => (
        <>
          <title>Blog</title>
          <meta name="description" content="Notes on building fast web apps" />
          <meta property="og:site_name" content="Blog" />
          <link rel="icon" href="/favicon.svg" />
          {p.children}
        </>
      );
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      export default (p: PageProps<typeof load>) => (
        <article>
          <title>{p.data.title} · Blog</title>                       {/* replaces "Blog" while the post shows */}
          <meta name="description" content={p.data.summary} />       {/* replaces the layout's */}
          <meta property="og:image" content={p.data.cover} />        {/* added: no other og:image */}
          <link rel="canonical" href={\`https://blog.example/posts/\${p.data.slug}\`} />
          <h1>{p.data.title}</h1>
        </article>
      );
      // back on the home page: "Blog" and the layout's description again, og:image and the canonical gone
    `}</Code>
    <p>A title follows its text, and attributes their signals: the head is as live as the page.</p>
    <Code>{`
      <title>{unread.value > 0 ? \`(\${unread.value}) Inbox\` : "Inbox"}</title>
      <meta name="theme-color" content={dark.value ? "#09090b" : "#ffffff"} />
    `}</Code>
    <h2>Status</h2>
    <p>
      With <code>routes/</code>, a page's status comes from its load, and the folder's <a href="/docs/error-pages">error page</a> shows it.
      A <code>&lt;Status&gt;</code> there is an error that says so.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => (await db.post(params.slug)) ?? error({ message: "No such post" }, 404);
    `}</Code>
    <p>
      In <a href="/docs/own-server">your own server</a>, <code>&lt;Status code&gt;</code> sets the response's status from the page:
    </p>
    <Code>{`
      import { Status } from "fk";

      const NotFound = () => (
        <>
          <Status code={404} />
          <h1>Not found</h1>
        </>
      );
    `}</Code>
  </>
);

const Animations = () => (
  <>
    <h1>Animations</h1>
    <p>
      An element animates as it comes and as it goes with <code>enter</code> and <code>leave</code>. Each takes a function that animates
      the element: a preset of <code>fk/animate</code>, or any library's call. fk runs <code>enter</code> once the element is in the page,
      and keeps an element written with <code>leave</code> in the page until its animation ends.
    </p>
    <Code title="components/Toasts.tsx">{`
      import { fade, fly } from "fk/animate";

      export const Toasts = () => (
        <For each={toasts.value}>
          {(t) => (
            <div class="toast" enter={fly({ y: 8 })} leave={fade}>
              {t.text}
            </div>
          )}
        </For>
      );
    `}</Code>
    <AnimationDemo />
    <ul class="points">
      <li>
        <b>The presets</b>: <code>fade</code>, <code>fly</code> (<code>x</code>, <code>y</code>), <code>scale</code> (<code>start</code>
        ), <code>slide</code> (the height), with <code>duration</code>, <code>delay</code> and <code>easing</code>:{" "}
        <code>{"fade({ duration: 300 })"}</code>. As <code>leave</code> they play backwards. They are the browser's Web Animations, and a
        reader who asked for less motion gets none. Only those imported are in the bundle.
      </li>
      <li>
        <b>Any library</b>: <code>enter</code> and <code>leave</code> get the element; fk waits for what <code>leave</code> returns, a
        promise, an <code>Animation</code> or a library's tween.
      </li>
    </ul>
    <Code>{`
      import { fade, fly, scale, slide } from "fk/animate";

      {open.value && <div class="panel" enter={slide} leave={slide}>…</div>}                    // an accordion: its height
      {dialog.value && <dialog open enter={scale({ start: 0.95, duration: 150 })} leave={fade}>…</dialog>}
      <li enter={fly({ x: -16, delay: i.value * 30 })}>…</li>                                    // rows one after another
      {saved.value ? <p enter={fade({ duration: 300 })}>Saved</p> : <p>Saving…</p>}            // a branch: each side its own
    `}</Code>
    <Code>{`
      <div enter={(el) => gsap.from(el, { opacity: 0, y: 8 })} leave={(el) => gsap.to(el, { opacity: 0 })}>…</div>
      <div leave={(el) => el.animate([{ opacity: 1 }, { opacity: 0 }], 200)}>…</div>
    `}</Code>
    <h2 id="css">In the CSS</h2>
    <p>
      An animation written in the app's CSS (or Tailwind's classes) needs <code>leave</code> alone: fk sets <code>data-leaving</code> on the
      element and removes it once its CSS transitions and animations end. The enter is the platform's <code>@starting-style</code>: nothing
      of fk's.
    </p>
    <Code title="styles.css">{`
      .toast { transition: opacity 200ms, translate 200ms; }
      @starting-style { .toast { opacity: 0; translate: 0 8px; } }
      .toast[data-leaving] { opacity: 0; translate: 0 8px; }
    `}</Code>
    <Code>{`
      <div class="toast" leave>…</div>
      {/* Tailwind: transition starting:opacity-0 data-leaving:opacity-0 */}
    `}</Code>
    <ul class="points">
      <li>
        <b>Where the animation is written decides</b>: in the CSS, <code>leave</code> alone; in JavaScript, its function. A CSS animation
        needs no <code>enter</code>.
      </li>
      <li>
        <b>What leaves</b> is what fk removes itself: a branch of a ternary or <code>&&</code>, a list's row. Elements inside it go with it,
        without their own exits; a page change waits for none (<a href="/docs/navigation#page-transitions">page transitions</a> are the
        page's).
      </li>
      <li>
        While it leaves, the element has <code>data-leaving</code> (whatever animates it) and keeps its place: the new content goes in beside it
        at once. Shown again meanwhile, a new element enters. Not to be clicked meanwhile: <code>{"[data-leaving] { pointer-events: none; }"}</code>.
      </li>
      <li>
        An element hydrated (sent by the server) does not play its <code>enter</code>: it is already shown.
      </li>
      <li>
        <b>What it costs</b>: <code>leave</code> ~250 B gzip, <code>enter</code> ~40 B, a preset ~80 B (the first ~190 B, with what they
        share); only what an app writes and imports. An app without them: 9 B (the check where fk removes nodes), its lists as fast. 1,000 rows
        leave as fast as by hand (the <a href="/benchmarks">benchmarks</a>' animations).
      </li>
    </ul>
  </>
);

const Styles = () => (
  <>
    <h1>Styles</h1>
    <p class="lead">
      A component imports its CSS. A file named <code>*.module.css</code> is a CSS module: its classes get names unique to the file, so two
      components can both have a <code>.title</code>.
    </p>
    <Code title="components/card.module.css">{`
      .card { padding: 1rem; border-radius: 8px }
      .title { composes: heading from "./type.module.css"; color: var(--accent) }
      :global(.dark) .card { background: #222 }
    `}</Code>
    <Code title="components/card.tsx">{`
      import s from "./card.module.css";

      export const Card = (p: { title: string; children?: unknown }) => (
        <div class={s.card}>
          <h2 class={s.title}>{p.title}</h2>
          {p.children}
        </div>
      );
      // <div class="card_x7Kq2a"><h2 class="heading_Pq81Lm title_x7Kq2a">…
    `}</Code>
    <p>
      Bun bundles them: there is nothing to install or configure. <code>composes</code> takes the classes of another one (from the same file
      or another), and <code>:global(…)</code> names a class as it is. A class's name comes from its file's path: the same on the server and in
      the browser, in <code>fk dev</code> and in the build.
    </p>
    <h2>Classes and values that change</h2>
    <p>
      A module's class is a string like any other: an object of classes turns them on and off, live. A value the CSS needs from a signal goes
      through a custom property in <code>style</code>, the rule itself staying in the CSS.
    </p>
    <Code title="components/progress.module.css">{`
      .bar { width: calc(var(--done) * 100%); transition: width 0.2s }
      .bar.late { background: var(--warning) }
    `}</Code>
    <Code title="components/progress.tsx">{`
      import s from "./progress.module.css";

      export const Progress = (p: { done: number; late: boolean }) => (
        <div class={{ [s.bar]: true, [s.late]: p.late }} style={{ "--done": p.done }} />
      );
      // p.done 0.4 → 0.7: one property set; the width animates in CSS
    `}</Code>
    <h2>Global CSS</h2>
    <p>
      Any other <code>.css</code> file is global, as written: import it once, from the root layout (<code>routes/layout.tsx</code>) or the
      client's entry.
    </p>
    <Code title="routes/layout.tsx">{`
      import "./global.css";

      export default (p: { children?: unknown }) => <main>{p.children}</main>;
    `}</Code>
    <h2>How it reaches the page</h2>
    <ul class="points">
      <li>
        <b>With <code>routes/</code>, built:</b> each page's head has its own CSS and its layouts' (<code>&lt;style&gt;</code>), and nothing
        else. It arrives with the HTML, so the page paints without waiting for a stylesheet. No page gets the CSS of the others. A route
        file's CSS is its own file, named by its content: a navigation fetches it with the page's code and data, and applies it as the page
        shows. Static pages work the same.
        <p class="note">On a slow 4G network, the benchmarks' blog paints at 200 ms; Nuxt at 240, Next.js at 364.</p>
      </li>
      <li>
        <b>The cascade:</b> a CSS module's classes are the page's alone, in any order. Global CSS imported by a page (not by a layout) is
        added when that page is first shown and stays: keep global CSS in the root layout, where every page has it first.
      </li>
      <li>
        <b>A server of your own</b> (a server entry): the client's CSS as one stylesheet, written into each page when small (4 kB gzip at most),
        else a file each page links.
      </li>
      <li>
        A Content-Security-Policy with <code>style-src</code> must allow the CSS written in the page (<code>'unsafe-inline'</code>, or its hash).
      </li>
      <li>
        <b>In <code>fk dev</code></b>, a save updates the styles on the page without a reload, and a class added to a module has its name on
        the server at once.
      </li>
      <li>
        <b>Without a server</b> (<code>index.html</code>), Bun links it from the HTML.
      </li>
    </ul>
    <p>
      A file in <code>public/</code> is still served as it is, for a stylesheet you link yourself (
      <code>{'<link rel="stylesheet" href="/style.css" />'}</code>).
    </p>
    <h2>Types</h2>
    <p>
      With <code>routes/</code>, the <code>fk-env.d.ts</code> that <code>fk dev</code> and <code>fk build</code> write declares CSS imports. A
      module's classes are strings, read-only (as in Vite and Next.js, each name may be <code>undefined</code> with{" "}
      <code>noUncheckedIndexedAccess</code>). Other apps add the same to a <code>.d.ts</code> of their own, the module's declaration first:
    </p>
    <Code>{`
      declare module "*.module.css" {
        const classes: { readonly [name: string]: string };
        export default classes;
      }
      declare module "*.css" {}
    `}</Code>
    <h2>Tailwind</h2>
    <p>
      Tailwind's classes come from its Bun plugin, which reads the app's files. <code>fk build</code> and <code>fk dev</code> run the
      plugins listed in the app's <code>bunfig.toml</code>, after fk's own. That file is Bun's place for plugins (<code>bun ./index.html</code>{" "}
      reads it too):
    </p>
    <Code title="terminal">{`
      bun add -d tailwindcss bun-plugin-tailwind
    `}</Code>
    <Code title="bunfig.toml">{`
      [serve.static]
      plugins = ["bun-plugin-tailwind"]
    `}</Code>
    <Code title="routes/app.css">{`
      @import "tailwindcss";
    `}</Code>
    <Code title="routes/layout.tsx">{`
      import type { Children } from "fk";
      import "./app.css";

      export default (props: { children: Children }) => <main class="mx-auto max-w-2xl p-4">{props.children}</main>;
    `}</Code>
    <ul class="points">
      <li>
        <b>Only the classes the app uses</b>, as Tailwind makes them: a page with a few classes gets ~7 kB of CSS, inlined in its head
        like any route's. In <code>fk dev</code>, a class added in a save is there without a restart.
      </li>
      <li>
        <b>Without the plugin</b>, Tailwind's import would give its base and none of the classes, the page unstyled and nothing said:{" "}
        <code>fk build</code> stops and <code>fk dev</code> warns, each saying what to add.
      </li>
      <li>
        <b>Any Bun plugin</b> works the same way (an app's own file: <code>"./my-plugin.ts"</code>). An app with{" "}
        <code>index.html</code> and no <code>routes/</code> lists <code>"fk/plugin"</code> first: Bun's dev server reads that{" "}
        <code>bunfig.toml</code> as it is, and <code>fk dev</code> warns when it is missing.
      </li>
    </ul>
  </>
);

const Security = () => (
  <>
    <h1>Security</h1>
    <p>What fk does with values an attacker may control, and what is left to the app.</p>
    <h2>Escaped for you</h2>
    <ul class="points">
      <li>
        <b>Text and attribute values</b> are always text: <code>{"<p title={x}>{x}</p>"}</code> never becomes markup, on the server or in the
        browser. The same goes for <code>&lt;title&gt;</code> and <code>&lt;meta&gt;</code> values.
      </li>
      <li>
        <b>Data sent with the page</b> (loads, resources) cannot close its script tag: <code>&lt;</code> and line separators are escaped.
      </li>
      <li>
        <b>An object spread from data</b> (<code>{"<div {...props}>"}</code>). A key that is not an attribute name is left out of the
        server's HTML. An event prop that is not a function (<code>onclick: "…"</code>) is ignored, never an inline handler. Both warn in
        development.
      </li>
      <li>
        <b>
          <code>innerHTML</code>
        </b>{" "}
        is the one way to insert markup, and it inserts it as it is. Never pass it what a user wrote without a sanitizer.
      </li>
    </ul>
    <h2>URLs are not checked</h2>
    <p>
      A link's <code>href</code> (or a <code>src</code>, or a form's <code>action</code>) is escaped, not checked. A{" "}
      <code>javascript:</code> URL from a user runs their code when the link is clicked. fk leaves it as written, as Solid, Svelte and Vue do
      (React 19 and Angular block it). Check URLs that come from users, best when they are saved:
    </p>
    <Code>{`
      // allows http(s), mailto and paths; anything else becomes "#"
      const safeUrl = (url: string) => {
        try {
          const { protocol } = new URL(url, "https://x.invalid");
          return ["http:", "https:", "mailto:"].includes(protocol) ? url : "#";
        } catch {
          return "#";
        }
      };

      <a href={safeUrl(user.website)}>{user.name}</a>;
    `}</Code>
    <h2>Secrets</h2>
    <p>
      Only <code>PUBLIC_</code> environment variables reach the browser's bundle. Any other, read by code the browser gets, is a build
      error: see <a href="/docs/environment">Environment variables</a>.
    </p>
    <h2>Guarding pages</h2>
    <p>
      Guard a folder with its middleware, not with a layout's load. A navigation asks for each route's data on its own, so a page's data
      request does not run its layout's load. A folder's <code>middleware.ts</code> runs for the page, for its data and for its endpoints:
      see <a href="/docs/middleware">Middleware</a>.
    </p>
    <h2>Input from the network</h2>
    <p>
      A load's <code>params</code> and query, an endpoint's body and a server function's arguments all come from the network. Check them
      before they reach a database. A function typed <code>(slug: string)</code> gets whatever was posted: a number, an object, a{" "}
      <code>FormData</code>. Then check that the caller may touch what they ask for.
    </p>
    <Code title="lib/notes.ts">{`
      import { error, locals, server } from "fk/routes";
      import { z } from "zod";

      const Rename = z.object({ id: z.string(), title: z.string().max(200) });

      // a server function is a public endpoint: its input checked by the schema, the caller checked here
      export const renameNote = server(Rename, async ({ id, title }) => {
        const user = locals().user;
        if (!user) return error({ message: "Sign in" }, 401);
        const note = await db.note(id);
        if (note?.ownerId !== user.id) return error({ message: "Not yours" }, 404); // 404, not 403: do not say it exists
        return db.renameNote(id, title);
      });
    `}</Code>
    <ul class="points">
      <li>
        <b>Endpoints refuse writes from another site.</b> A <code>POST</code>, <code>PUT</code>, <code>PATCH</code> or{" "}
        <code>DELETE</code> whose <code>Origin</code> is another host gets 403, unless the file lists it (<code>export const origins</code>).
        Each endpoint still checks who is calling: see <a href="/docs/api-routes">API routes</a>.
      </li>
      <li>
        <b>A server function is a public endpoint too.</b> The middleware of its file's folder guards it; a module outside{" "}
        <code>routes/</code> gets the root's only. A call from another site gets 403. Only <code>server()</code> functions can be called,
        and every one can, whether a page calls it or not. See <a href="/docs/server-functions">Server functions</a>.
      </li>
      <li>
        <b>A server function's body is 10 MB at most,</b> or its <code>maxSize</code>: see{" "}
        <a href="/docs/uploads">File uploads</a>.
      </li>
    </ul>
    <h2>Redirects</h2>
    <p>
      A redirect leaves the app only for a page. <code>navigate()</code>, and a load's or a server function's <code>redirect()</code>{" "}
      followed in the browser, go to <code>http(s)</code> URLs only. A <code>javascript:</code> or <code>data:</code> URL, such as a{" "}
      <code>?next=</code> from a user, goes nowhere.
    </p>
    <p>
      Another site's URL is still followed. Check a <code>next</code> you did not write, and keep it a path: one that starts with one{" "}
      <code>/</code>, not two.
    </p>
    <Code title="routes/login.ts">{`
      // after the sign-in, back where the reader was: a path of this site, never another site's URL
      const safeNext = (next: string | null) => (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\\\") ? next : "/");

      export const POST = async ({ request, url }: HandlerArgs<"/login">) => {
        // … the password checked, session().set({ userId })
        return redirect(safeNext(url.searchParams.get("next")));
      };
    `}</Code>
    <h2>Cookies</h2>
    <ul class="points">
      <li>
        <b>
          <code>cookies().set</code>
        </b>{" "}
        refuses a <code>path</code> or a <code>domain</code> with a <code>;</code>, so one taken from a request cannot add attributes. For a
        session, a name that starts with <code>__Host-</code> keeps other subdomains from setting it.
      </li>
      <li>
        <b>A form's result is shown, not trusted.</b> <a href="/docs/forms"><code>formResult()</code></a> reads a cookie the browser sends
        back, and a page on a sibling subdomain can set that cookie too. fk escapes it as any text, and its page is <code>no-store</code>.
        Grant nothing on what it says (a "paid", a role): read that from your own data.
      </li>
      <li>
        <b>Behind a proxy,</b> have it pass on the site's host (<code>Host</code> or <code>X-Forwarded-Host</code>) and{" "}
        <code>X-Forwarded-Proto</code>. fk reads them to tell the site's own forms from another site's, and to set cookies{" "}
        <code>Secure</code>. A request that looks local (<code>localhost</code>, and no such header) gets cookies without it, as in
        development; <code>{"{ secure: true }"}</code> forces it.
      </li>
    </ul>
    <h2>Errors</h2>
    <p>
      A build never shows an error's details. <code>dist/server.js</code> answers a bare 500 whatever <code>NODE_ENV</code> is, and the
      stack goes to the server's log. <code>fk dev</code> shows it, and listens on this machine only unless given <code>--host</code>.
    </p>
    <h2>Left to the app</h2>
    <p>
      <b>Security headers</b> (<code>Content-Security-Policy</code>, <code>X-Content-Type-Options</code>, <code>X-Frame-Options</code>,{" "}
      <code>Strict-Transport-Security</code>): fk sets none. The root's <code>middleware.ts</code> adds them to every answer with{" "}
      <code>onResponse</code>:
    </p>
    <Code title="routes/middleware.ts">{`
      // the headers fk does not set, on every answer
      export default ({ onResponse }: MiddlewareArgs<"/middleware">) => {
        onResponse((response) => {
          const h = response.headers;
          h.set("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'");
          h.set("x-content-type-options", "nosniff");
          h.set("referrer-policy", "strict-origin-when-cross-origin");
          h.set("strict-transport-security", "max-age=63072000; includeSubDomains");
        });
      };
    `}</Code>
    <p>
      <b>Limits</b> other than a server function's body are a proxy's or the app's to set: how large an endpoint's body is (Bun takes
      128 MB by default), and how often one client may call.
    </p>
  </>
);

const Cli = () => (
  <>
    <h1>CLI</h1>
    <table>
      <thead>
        <tr>
          <th>command</th>
          <th>what it does</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>fk dev</code>
          </td>
          <td>in a folder with routes/ (or given it): pages rendered on the server and hydrated, with hot components</td>
        </tr>
        <tr>
          <td>
            <code>fk build</code>
          </td>
          <td>
            the same app: dist/server.js (run it with Bun), dist/client/, and dist/static/ for the pages with{" "}
            <a href="/docs/static-pages">prerender()</a> (listed by route, with their size)
          </td>
        </tr>
        <tr>
          <td>
            <code>fk dev index.html</code>
          </td>
          <td>a single-page app, with hot components</td>
        </tr>
        <tr>
          <td>
            <code>fk build index.html</code>
          </td>
          <td>its minified build in dist/</td>
        </tr>
        <tr>
          <td>
            <code>fk dev server.tsx</code>
          </td>
          <td>rendered on the server and hydrated, with hot components (the app's modules load again in place)</td>
        </tr>
        <tr>
          <td>
            <code>fk build server.tsx</code>
          </td>
          <td>dist/server.js (run it with Bun) and dist/client/</td>
        </tr>
        <tr>
          <td>
            <code>fk messages export</code> / <code>import</code>
          </td>
          <td>
            with locales: each one's messages as JSON for translators, and their texts written back (see{" "}
            <a href="/docs/i18n">Internationalization</a>)
          </td>
        </tr>
      </tbody>
    </table>
    <h2>Running and building</h2>
    <Code title="terminal">{`
      $ fk dev
      fk dev → http://localhost:3000/ (server rendering .fk/server.ts, hydrating .fk/client.ts, hot components)

      $ fk dev --port 4000 --host          # another port, reachable from a phone on the same network

      $ fk build
        dist/client/client-zg8bmwwz.js           24.17 kB  (gzip 8.97 kB)
        dist/client/[slug]-dbd15w54.js            0.44 kB  (gzip 0.33 kB)
        dist/client/layout-xkekgvvd.js            0.55 kB  (gzip 0.38 kB)
        …
        dist/server.js                           60.16 kB  (gzip 22.27 kB)
      fk build in 49ms: run it with bun dist/server.js

      $ PORT=8080 HOST=127.0.0.1 bun dist/server.js   # 3000 and 0.0.0.0 by default
    `}</Code>
    <ul class="points">
      <li>
        <b>Options:</b> <code>--port</code>, <code>--host</code> (reachable from the network), <code>--outdir</code>, and{" "}
        <code>--client</code> for a server entry's client (by default, <code>client.tsx</code> next to it).
      </li>
      <li>
        <b>
          <code>public/</code>
        </b>{" "}
        is served as it is. CSS imported from code becomes one stylesheet that each page links (see <a href="/docs/styles">Styles</a>).
      </li>
      <li>
        <b>
          <code>fk build</code> empties its output folder first.
        </b>{" "}
        It takes a new or empty folder, or one it built before. Never the app's folder, <code>routes/</code> or <code>public/</code>.
      </li>
      <li>
        <b>Types:</b> with <code>routes/</code>, both commands write the routes' types into <code>.fk/routes.d.ts</code>.{" "}
        <code>fk-env.d.ts</code> brings them into TypeScript: commit it. In CI, run <code>fk build && tsc --noEmit</code>.
      </li>
    </ul>
    <h2>Deploying</h2>
    <p>
      Ship <code>dist/</code> and the app's <code>.env</code> (or set its variables). The server bundles the app and its packages, so the
      machine needs Bun and nothing else. The exception is a package with native code (a <code>.node</code> file): it still needs its{" "}
      <code>node_modules</code> beside it.
    </p>
    <Code title="Dockerfile">{`
      FROM oven/bun:1.4 AS build
      WORKDIR /app
      COPY . .
      RUN bun install --frozen-lockfile && bunx fk build

      FROM oven/bun:1.4
      WORKDIR /app
      COPY --from=build /app/dist ./dist
      ENV NODE_ENV=production PORT=3000
      EXPOSE 3000
      CMD ["bun", "dist/server.js"]
    `}</Code>
    <h2>A site with no server (GitHub Pages)</h2>
    <p>
      <code>fk build --static</code> writes the app as a folder of files that any static host serves: GitHub Pages, Netlify, Cloudflare
      Pages, S3. Every page is a file, each route's data is the file a navigation asks for, and the error page is <code>404.html</code>. No
      server runs: navigations, the back button and every link work from the files.
    </p>
    <p>
      <code>--base /repo/</code> is the path the site is served under, as in a project's GitHub Pages site (
      <code>https://user.github.io/repo/</code>). Every absolute URL the app writes gets it, including the ones written by hand.
    </p>
    <Code title="terminal">{`
      $ fk build --static --base /fk/
        dist/  56 pages, 53 data files, 1 redirect, 404.html
      fk build --static in 310ms: dist/ for any static host, served under /fk/
    `}</Code>
    <Code title=".github/workflows/pages.yml">{`
      name: Pages
      on:
        push:
          branches: [main]
      permissions:
        contents: read
        pages: write
        id-token: write
      jobs:
        deploy:
          runs-on: ubuntu-latest
          environment: github-pages
          steps:
            - uses: actions/checkout@v4
            - uses: oven-sh/setup-bun@v2
            - run: bun install --frozen-lockfile
            - run: bunx fk build --static --base /\${{ github.event.repository.name }}/
            - uses: actions/upload-pages-artifact@v3
              with:
                path: dist
            - uses: actions/deploy-pages@v4
    `}</Code>
    <ul class="points">
      <li>
        <b>Every page is a file,</b> such as <code>docs/x.html</code>, served at <code>/docs/x</code> with no redirect. A page with
        parameters lists its paths (<code>{"export const paths = prerender(() => …)"}</code>, see{" "}
        <a href="/docs/static-pages">Static pages</a>); without the list, the build stops and says so. On S3, set the host to serve{" "}
        <code>.html</code> for a path without one.
      </li>
      <li>
        <b>What needs a server stops the build,</b> and the error names it: a server function, an endpoint, WebSockets, sessions, or a
        middleware that answers (a guard).
      </li>
      <li>
        <b>Headers the app sets</b> (<code>onResponse</code>) are a warning: a static host sends none of them.
      </li>
      <li>
        <b>With locales,</b> each locale's pages are files under its prefix, and the root shows the default locale.
      </li>
      <li>
        <b>A <code>redirect()</code> in a load</b> becomes a file that sends the reader on, since a static host sends no 302. It works when
        opened and when followed from a link in the app.
      </li>
      <li>
        <b>
          <code>.nojekyll</code>
        </b>{" "}
        is written, because GitHub Pages' Jekyll would leave out the data's <code>__fk/</code> folders. There are no brotli or gzip copies:
        the host compresses.
      </li>
    </ul>
    <p>
      <b>The base reaches</b> links, <code>&lt;link&gt;</code>, <code>&lt;img&gt;</code>, <code>&lt;script&gt;</code> and a form's{" "}
      <code>action</code>, written in the JSX or set later, and also <code>href()</code>, <code>navigate()</code> and{" "}
      <code>redirect()</code>. A URL your own code builds does not: call an endpoint with <code>api</code> from <code>fk/api</code>, which
      adds it, and build any other URL with <code>href</code>.
    </p>
    <Code>{`
      import { api } from "fk/api";
      import { href } from "fk/router";

      await api.get("/api/likes");                 // fetches /fk/api/likes under --base /fk/
      new WebSocket(href<string>("/live"));        // /fk/live (href's types know pages only: <string> takes any path)
    `}</Code>
    <p>
      <code>--base</code> also works with a server: <code>fk build --base /app/</code>, behind a proxy that serves the app under a path.
    </p>
    <h2>What the build does for speed</h2>
    <p>Nothing to configure: each of these is on in every build.</p>
    <ul class="points">
      <li>
        <b>Caching.</b> The files <code>fk build</code> makes are named by their content (<code>client-k0jt0544.js</code>) and sent as
        immutable, so a second visit downloads no JavaScript. Files in <code>public/</code> keep their names: the browser asks again with an{" "}
        <code>ETag</code> and gets a 304 when nothing changed. Static pages do the same, with a tag that changes at each build. Pages
        rendered per request, and their data, are never cached.
      </li>
      <li>
        <b>Compression.</b> Scripts, styles and other text files are compressed at build time, in brotli and gzip, and each browser gets the
        one it accepts. A page rendered per request is gzipped as it is sent, once it is larger than a network packet (1,400 bytes). Its
        start, the same on every request (the head with its CSS), is compressed once per route.
      </li>
      <li>
        <b>Scripts.</b> Each page names the scripts it will run in its head (<code>&lt;link rel="preload" as="script"&gt;</code>): the
        client's, and with <code>routes/</code> its layouts' and its own. The browser fetches them side by side, instead of each one after
        the one that imports it, and before a streamed page ends. It is a preload and not a <code>modulepreload</code>, which would compile
        each script as it arrives and delay the first paint on a fast network.
      </li>
    </ul>
    <p class="note">
      Measured on the benchmarks' blog. Caching: a second visit to the home page downloads 1.5 kB instead of 37 kB. Compression: the home
      downloads 16.5 kB instead of 37.6 kB, and loads in 583 ms instead of 684 on a slow mobile network. A static page of 19 kB is 0.9 kB.
      A rendered page of 13 kB is 2.5 kB, for ~14 µs of the server's time; gzip at level 1 paints as fast as brotli there, for half the
      CPU. Scripts: on a slow 4G network, the last script arrives at 444 ms instead of 803. A <code>modulepreload</code> would paint 8 ms
      later at CPU 4× slower.
    </p>
  </>
);

const Hot = () => (
  <>
    <h1>Hot components</h1>
    <p>
      In <code>fk dev</code> a saved component updates in place: each of its instances renders the new code, the rest of the page stays, and
      signals and stores made outside it keep their values (its own signals start again). No reload, nothing to write: 10 ms from the save to
      the page updated in the browser (SvelteKit 21; Nuxt 24, SolidStart 59, Next.js 119). With a server, the app's modules load again in the
      same process, and only them: its packages and fk stay loaded, so a save costs what the app's own code costs. A changed{" "}
      <code>load</code> shows at once, the page keeps its state; a module with an error leaves the last good code serving until it is fixed. Nothing of it is in a production build.
    </p>
    <Code title="store.ts">{`
      // keeps its value across saves of Counter.tsx
      export const count = signal(0);
    `}</Code>
    <Code title="Counter.tsx">{`
      // save it: every <Counter /> shows the new markup, the count stays
      export const Counter = () => <button onClick={() => count.value++}>clicked {count.value}</button>;
    `}</Code>
    <p>
      A module that exports anything but components (a store, a helper) takes its update through the modules that import it, up to a reload:
      keep stores in their own files.
    </p>
    <table>
      <thead>
        <tr>
          <th>you save</th>
          <th>what happens</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>a component's markup or code</td>
          <td>each of its instances renders the new code in place; state made outside it kept, its own signals start again</td>
        </tr>
        <tr>
          <td>a page's <code>load</code></td>
          <td>its data loaded again and shown, the page's state kept</td>
        </tr>
        <tr>
          <td>a CSS file or module</td>
          <td>the styles replaced, nothing rendered again</td>
        </tr>
        <tr>
          <td>a store or a helper</td>
          <td>the components that import it update; a module nobody can take it up to: the page reloads</td>
        </tr>
        <tr>
          <td>a file added or removed in <code>routes/</code></td>
          <td>the routes written again, the server started again, the page reloaded</td>
        </tr>
        <tr>
          <td>a module with an error</td>
          <td>the error shown, the last good code still serving until the next save</td>
        </tr>
      </tbody>
    </table>
  </>
);

export interface Guide {
  slug: string;
  title: string;
  section: string;
  Page: () => any;
}

export const GUIDES: Guide[] = [
  { slug: "introduction", title: "Introduction", section: "Start", Page: Intro },
  { slug: "installation", title: "Installation", section: "Start", Page: Install },
  { slug: "quick-start", title: "Quick start", section: "Start", Page: QuickStart },
  { slug: "reactivity", title: "Reactivity", section: "Core", Page: Reactivity },
  { slug: "stores", title: "Stores", section: "Core", Page: Store },
  { slug: "components", title: "Components", section: "Core", Page: Components },
  { slug: "control-flow", title: "Control flow", section: "Core", Page: ControlFlow },
  { slug: "lists", title: "Lists", section: "Core", Page: Lists },
  { slug: "head", title: "Head and status", section: "Core", Page: Head },
  { slug: "styles", title: "Styles", section: "Styling", Page: Styles },
  { slug: "animations", title: "Animations", section: "Styling", Page: Animations },
  { slug: "file-routing", title: "File routing", section: "Routing", Page: FileRouting },
  { slug: "navigation", title: "Navigation", section: "Routing", Page: Navigation },
  { slug: "typed-routes", title: "Typed routes", section: "Routing", Page: TypedRoutes },
  { slug: "error-pages", title: "Error pages", section: "Routing", Page: ErrorPages },
  { slug: "static-pages", title: "Static pages", section: "Routing", Page: StaticPages },
  { slug: "async", title: "Async data", section: "Data", Page: Async },
  { slug: "data", title: "Loading data", section: "Data", Page: Data },
  { slug: "server-functions", title: "Server functions", section: "Data", Page: ServerFunctions },
  { slug: "forms", title: "Forms and validation", section: "Data", Page: Forms },
  { slug: "uploads", title: "File uploads", section: "Data", Page: Uploads },
  { slug: "server", title: "Server rendering", section: "Server", Page: Server },
  { slug: "middleware", title: "Middleware", section: "Server", Page: Middleware },
  { slug: "sessions", title: "Sessions", section: "Server", Page: Sessions },
  { slug: "api-routes", title: "API routes", section: "Server", Page: ApiRoutes },
  { slug: "websockets", title: "WebSockets", section: "Server", Page: WebSockets },
  { slug: "environment", title: "Environment variables", section: "Server", Page: Env },
  { slug: "i18n", title: "Internationalization", section: "App-wide", Page: I18n },
  { slug: "router", title: "Router", section: "Without routes/", Page: Routing },
  { slug: "own-server", title: "Your own server", section: "Without routes/", Page: OwnServer },
  { slug: "cli", title: "CLI", section: "Tools", Page: Cli },
  { slug: "hot-components", title: "Hot components", section: "Tools", Page: Hot },
  { slug: "compiler", title: "Compiler", section: "Going further", Page: Compiler },
  { slug: "security", title: "Security", section: "Going further", Page: Security },
];
