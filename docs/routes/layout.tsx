// The site's frame, around every page.
import { A } from "fk/router";

export default (p: { children?: any }) => (
  <div class="site">
    <link rel="stylesheet" href="/style.css" />
    <header class="top">
      <A href="/" end class="logo">
        fk
      </A>
      <nav>
        <A href="/docs/introduction">Docs</A>
        <A href="/architecture">Architecture</A>
        <A href="/benchmarks">Benchmarks</A>
        <A href="/lab">Lab</A>
        <a href="https://github.com/KaikSelhorst/fk" rel="external">
          GitHub
        </a>
      </nav>
    </header>
    {p.children}
  </div>
);
