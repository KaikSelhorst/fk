// Idiomatic fk: fk/router.
import { render } from "fk";
import { A, navigate, Route, Router, useParams } from "fk/router";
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
  const params = useParams();
  return <p class="user">{params.value.id}</p>;
};

render(
  <>
    <nav>
      <A href="/" id="l-home" end>
        home
      </A>
      <A href="/about" id="l-about">
        about
      </A>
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
