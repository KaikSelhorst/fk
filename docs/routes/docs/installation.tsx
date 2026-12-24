// /docs/installation: the Installation guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Install fk with Bun, set up TypeScript's JSX for it, and start an app in a routes/ folder: each file a page, rendered on the server.";

export default () => <GuidePage slug="installation" description={description} Page={Install} />;

const Install = () => (
  <>
    <h1>Installation</h1>
    <p>
      fk runs on <a href="https://bun.sh">Bun</a> (tested with 1.5.0), and on Bun only: its dev server, its builds and its production
      server are Bun's. That is where its numbers come from (a build in ~50 ms, a save in 56 ms) and why it has no other dependency: Bun
      transpiles, serves and bundles the app. Node, Deno and other bundlers are not supported. It is not on npm (the name <code>fk</code> there is another package): add it from its Git repository, at a release tag.
    </p>
    <Code lang="sh">{`
      bun add git+ssh://git@github.com/KaikSelhorst/fk.git#v0.57.4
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
    <p>
      The recommended start is an app folder: a <code>routes/</code> folder at the app's root, each file a page, rendered on the server and
      hydrated in the browser. It is the one setup with every feature (pages, data, server functions, middleware, static builds, deploy),
      and it needs nothing else: no HTML file, no entry module, no configuration.
    </p>
    <Code lang="sh">{`
      my-app/
        routes/
          index.tsx      # the page at /
        package.json
        tsconfig.json
    `}</Code>
    <Code title="routes/index.tsx">{`
      import { signal } from "fk";

      export default () => {
        const count = signal(0);
        return (
          <>
            <title>App</title>
            <button onClick={() => count.value++}>clicked {count.value} times</button>
          </>
        );
      };
    `}</Code>
    <Code title="package.json">{`
      "scripts": {
        "dev": "fk dev",
        "build": "fk build",
        "start": "bun dist/server.js"
      }
    `}</Code>
    <p>
      <code>bun run dev</code> serves it with hot components; <code>bun run build</code> writes the server and the minified client to{" "}
      <code>dist/</code>, and <code>bun run start</code> runs it. With no entry, <code>fk dev</code> and <code>fk build</code> take the{" "}
      <code>routes/</code> folder of the current folder. The <a href="/docs/quick-start">Quick start</a> goes on from here.
    </p>
    <p>
      An app rendered in the browser only (an <code>index.html</code> and a module, <code>fk dev index.html</code>) or a server entry of
      its own are covered there too, for when an app folder does not fit.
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
      Tests that click and type need a DOM. Bun sets one up for each test file: add <code>jsdom</code> to the app (or{" "}
      <code>happy-dom</code>, twice as fast, further from a browser), name it in <code>bunfig.toml</code>, and load the browser's
      plugin in place of <code>fk/ssr-plugin</code> (one or the other: both at once compile a module twice). A signal's write
      updates the DOM before it returns: the test reads the page right after the click, nothing to await.
    </p>
    <Code title="bunfig.toml">{`
      [test]
      environment = "jsdom" # bun add -d jsdom
      preload = ["./fk-preload.ts"]
    `}</Code>
    <Code title="fk-preload.ts">{`
      import { plugin } from "bun";
      import { fk } from "fk/plugin";

      plugin(fk());
    `}</Code>
    <Code title="Counter.tsx">{`
      import { signal } from "fk";

      export function Counter() {
        const count = signal(0);
        return (
          <div>
            <p>Clicks: {count.value}</p>
            <button onClick={() => count.value++}>+1</button>
          </div>
        );
      }
    `}</Code>
    <Code title="counter.test.tsx">{`
      import { expect, test } from "bun:test";
      import { render } from "fk";
      import { Counter } from "./Counter";

      test("counts", () => {
        // in the document: fk listens for events there
        const root = document.body.appendChild(document.createElement("div"));
        const dispose = render(() => <Counter />, root);
        root.querySelector("button")!.click();
        expect(root.querySelector("p")!.textContent).toBe("Clicks: 1");
        dispose();
        root.remove();
      });
    `}</Code>
  </>
);
