// /docs/compiler: the Compiler guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk's JSX compiler: static HTML parsed once and cloned as templates, only the dynamic parts wired, every expression kept live.";

export default () => <GuidePage slug="compiler" description={description} Page={Compiler} />;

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
        <tr>
          <td>
            <code>{"{...(on.value ? { title } : {})}"}</code>, <code>{"{...p.attrs}"}</code>
          </td>
          <td>
            live: a key that comes is set, one that goes is removed (or is again what was written before the spread). A handler in it is
            the one it has as the event comes; a <code>ref</code> is called once
          </td>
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
