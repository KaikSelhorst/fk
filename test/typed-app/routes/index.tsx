import { A } from "fk/router";

export default () => (
  <main>
    <A href="/posts/[slug]" params={{ slug: "signals" }}>
      signals
    </A>
    <A href="/dashboard">dashboard</A>
  </main>
);
