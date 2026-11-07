// Idiomatic Solid: @solidjs/router.
import { render } from "solid-js/web";
import { For } from "solid-js";
import { A, Route, Router, useNavigate, useParams } from "@solidjs/router";
import { items, type RouterApp } from "../shared";

const Home = () => (
  <ul class="home">
    <For each={items}>{(i) => <li>home {i}</li>}</For>
  </ul>
);
const About = () => (
  <ul class="about">
    <For each={items}>{(i) => <li>about {i}</li>}</For>
  </ul>
);
const Users = (props: { children?: any }) => <section class="users">{props.children}</section>;
const UserList = () => <p class="list">users</p>;
const User = () => {
  const params = useParams();
  return <p class="user">{params.id}</p>;
};
const Layout = (props: { children?: any }) => {
  const nav = useNavigate();
  const app: RouterApp = { go: (path) => nav(path) };
  Object.assign(window, { app });
  return (
    <>
      <nav>
        <A href="/" id="l-home" end>
          home
        </A>
        <A href="/about" id="l-about">
          about
        </A>
      </nav>
      {props.children}
    </>
  );
};

render(
  () => (
    <Router base="/solid" root={Layout}>
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
      <Route path="/users" component={Users}>
        <Route path="/" component={UserList} />
        <Route path="/:id" component={User} />
      </Route>
    </Router>
  ),
  document.getElementById("main")!,
);
