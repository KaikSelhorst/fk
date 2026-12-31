// /docs/introduction: the Introduction guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { CounterDemo } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk is a reactive web framework for Bun: components run once, only what a signal changes is updated, no virtual DOM. Light, fast and simple, measured.";

export default () => <GuidePage slug="introduction" description={description} Page={Intro} />;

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
        <b>Light.</b> A whole app of 1,000 rows is 10.5 kB gzip, framework included. What an app does not use is not in its bundle: the router, the
        server, stores and head tags are each paid only when used.
      </li>
      <li>
        <b>Fast.</b> The fastest in most of what we measure: lists, signals, async data, routing, rendering on the server and hydrating.
      </li>
      <li>
        <b>Simple.</b> Plain JSX, plain HTML tags (a <code>&lt;title&gt;</code> anywhere goes to the head), one CLI with nothing to configure.
      </li>
    </ul>
    <Code title="routes/index.tsx">{`
      import { signal } from "fk";

      export default () => {
        const count = signal(0);
        return <button onClick={() => count.value++}>clicked {count.value} times</button>;
      };
    `}</Code>
    <p>
      The component above runs once, on the server and then in the browser to take over its HTML; never again after that: a click writes the signal, and fk updates the one text node that shows it. Here it is, live:
    </p>
    <CounterDemo />
    <h2>Where to go</h2>
    <ul class="points">
      <li>
        <b>Start an app:</b> <a href="/docs/installation">Installation</a>, then the <a href="/docs/quick-start">Quick start</a>. The
        recommended start is an app folder: a <code>routes/</code> folder where each file is a page, rendered on the server, nothing to
        configure.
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
        <b>How it compares:</b> the <a href="/benchmarks">benchmarks</a>, every number measured in the repository.
      </li>
    </ul>
  </>
);
