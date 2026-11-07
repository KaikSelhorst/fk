/** @jsxImportSource react */
// Idiomatic React: react-router (declarative mode).
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Outlet, Route, Routes, useNavigate, useParams } from "react-router";
import { items, type RouterApp } from "../shared";

const Home = () => (
  <ul className="home">
    {items.map((i) => (
      <li key={i}>home {i}</li>
    ))}
  </ul>
);
const About = () => (
  <ul className="about">
    {items.map((i) => (
      <li key={i}>about {i}</li>
    ))}
  </ul>
);
const Users = () => (
  <section className="users">
    <Outlet />
  </section>
);
const UserList = () => <p className="list">users</p>;
const User = () => {
  const { id } = useParams();
  return <p className="user">{id}</p>;
};
function Layout() {
  const nav = useNavigate();
  const app: RouterApp = { go: (path) => nav(path) };
  Object.assign(window, { app });
  return (
    <>
      <nav>
        <NavLink to="/" id="l-home" end>
          home
        </NavLink>
        <NavLink to="/about" id="l-about">
          about
        </NavLink>
      </nav>
      <Outlet />
    </>
  );
}

createRoot(document.getElementById("main")!).render(
  <BrowserRouter basename="/react">
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/users" element={<Users />}>
          <Route index element={<UserList />} />
          <Route path=":id" element={<User />} />
        </Route>
      </Route>
    </Routes>
  </BrowserRouter>,
);
