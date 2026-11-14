// a router app by hand: the same pages, data in resources
import { hydrate, resource } from "fk";
import { Route, Router, useParams } from "fk/router";
const Layout = (p: { children?: any }) => <div>{p.children}</div>;
const Home = () => { const d = resource(() => fetch("/api").then((r) => r.json())); return <h1>{d.value?.title}</h1>; };
const Post = () => { const params = useParams(); const d = resource(() => params.value.slug, (s) => fetch("/api/" + s).then((r) => r.json())); return <h1>{d.value?.title}</h1>; };
hydrate(() => (
  <Router>
    <Route component={Layout}>
      <Route path="/" component={Home} />
      <Route path="/posts/[slug]" component={Post} />
    </Route>
  </Router>
));
