// fk/router for test/ssr.test.tsx: rendered for a URL on the server, hydrated at it.
import { A, Route, Router, useParams } from "fk/router";

const Home = () => <p>home</p>;
const User = () => {
  const params = useParams();
  return <p>user {() => params.value.id}</p>;
};
// the links inside the Router: on the server, they need its URL
const Layout = (p: { children?: any }) => (
  <div>
    <nav>
      <A href="/" end>
        home
      </A>
      <A href="/users/1">one</A>
    </nav>
    {p.children}
  </div>
);

export const App = (props: { url?: string }) => (
  <Router url={props.url}>
    <Route component={Layout}>
      <Route path="/" component={Home} />
      <Route path="/users/:id" component={User} />
    </Route>
  </Router>
);
