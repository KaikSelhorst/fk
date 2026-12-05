// /docs/router: the Router guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk's router without routes/: routes declared in the app, the most specific wins, nested routes as layouts that stay mounted.";

export default () => <GuidePage slug="router" description={description} Page={Routing} />;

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
