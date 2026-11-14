import { A } from "fk/router";

export default () => (
  <main>
    <A to="/posts/[slug]" params={{ slug: "signals" }}>
      signals
    </A>
    <A to="/dashboard">dashboard</A>
  </main>
);
