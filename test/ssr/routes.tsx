// fk/router for test/ssr.test.tsx: rendered for a URL on the server, hydrated at it.
import { For } from "fk";
import { Route, Router, params, search, setSearch, url } from "fk/router";

const Home = () => {
  const q = search();
  const u = url();
  return <p>home {() => q.value.q ?? "-"} {() => u.value.hash || "-"}</p>;
};
const User = () => {
  const p = params();
  return <p>user {() => p.value.id}</p>;
};
// the links inside the Router: on the server, its URL says which one is the page's
const Layout = (p: { children?: any }) => (
  <div>
    <nav>
      <a href="/">home</a>
      <a href="/users/1">one</a>
    </nav>
    <ul>
      <For each={["a", "b"]}>
        {(x: string) => (
          <a href={`/items/${x}`} class="card">
            <b>{x}</b>
            <i>item</i>
          </a>
        )}
      </For>
    </ul>
    {p.children}
  </div>
);

export const App = (props: { url?: string }) => (
  <Router url={props.url}>
    <Route component={Layout}>
      <Route path="/" component={Home} />
      <Route path="/users/[id]" component={User} />
    </Route>
  </Router>
);

// a page that navigates while it renders, in the browser only (the test says when) (#227)
export const paging = { on: false };
const Paged = () => {
  const q = search();
  if (paging.on && q.peek().page === undefined) setSearch({ page: "1" });
  return <p>docs {() => q.value.page ?? "-"}</p>;
};
export const Docs = (props: { url?: string }) => (
  <Router url={props.url}>
    <Route path="/docs" component={Paged} />
  </Router>
);
