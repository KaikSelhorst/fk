// /docs/hot-components: the Hot components guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Hot components in fk dev: a saved component updates in place, the rest of the page and its state stay, with no reload.";

export default () => <GuidePage slug="hot-components" description={description} Page={Hot} />;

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
          <td>what made a page fail (its error page shows)</td>
          <td>the page in its place, the layouts around it kept; with no error page, the page loaded again</td>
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
