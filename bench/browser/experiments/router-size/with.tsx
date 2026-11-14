import { signal, render } from "fk";
import { A, Route, Router, useParams } from "fk/router";
const Home = () => <p>home</p>;
const User = () => <p>user {useParams().value.id}</p>;
const t = signal("x");
render(<div><p title={t.value}>{t.value}</p><nav><A href="/">home</A><A href="/users/1">user</A></nav><Router><Route path="/" component={Home} /><Route path="/users/[id]" component={User} /></Router></div>, document.body);
