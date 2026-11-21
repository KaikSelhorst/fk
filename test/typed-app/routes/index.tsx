import { href } from "fk/router";

export default () => (
  <main>
    <a href={href("/posts/[slug]", { params: { slug: "signals" } })}>signals</a>
    <a href="/dashboard">dashboard</a>
  </main>
);
