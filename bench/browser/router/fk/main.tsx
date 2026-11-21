// Idiomatic fk: fk/router.
import { render } from "fk";
import { navigate, Route, Router, params } from "fk/router";
import { items, type RouterApp } from "../shared";

const Home = () => (
  <ul class="home">
    {items.map((i) => (
      <li>home {i}</li>
    ))}
  </ul>
);
const About = () => (
  <ul class="about">
    {items.map((i) => (
      <li>about {i}</li>
    ))}
  </ul>
);
const Users = (props: { children?: any }) => <section class="users">{props.children}</section>;
const UserList = () => <p class="list">users</p>;
const User = () => {
  const p = params();
  return <p class="user">{p.value.id}</p>;
};

render(
  <>
    <nav>
      {/* outside the Router, a link is its real URL: the base written out */}
      <a href="/fk" id="l-home">
        home
      </a>
      <a href="/fk/about" id="l-about">
        about
      </a>
    </nav>
    <Router base="/fk">
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
      <Route path="/users" component={Users}>
        <Route path="/" component={UserList} />
        <Route path="/[id]" component={User} />
      </Route>
    </Router>
  </>,
  document.getElementById("main")!,
);

const app: RouterApp = { go: (path) => navigate(path) };
Object.assign(window, { app });
