import { render, signal } from "fk";
const page = signal("/");
const Home = () => <p>home</p>;
const User = () => <p>user {page.value}</p>;
const t = signal("x");
render(<div><p title={t.value}>{t.value}</p><nav><a href="/">home</a><a href="/users/1">user</a></nav>{page.value === "/" ? <><Home /></> : <User />}</div>, document.body);
