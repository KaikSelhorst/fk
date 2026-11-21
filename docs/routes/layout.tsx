// The site's frame, around every page.
import { match } from "fk/router";

export default (p: { children?: any }) => {
  // the sections: active on every page under them (a single page gets aria-current from the router)
  const docs = match("/docs", false);
  const lab = match("/lab", false);
  return (
    <div class="site">
      <link rel="stylesheet" href="/style.css" />
      <header class="top">
        <a href="/" class="logo">
          fk
        </a>
        <nav>
          <a href="/docs/introduction" class={{ active: docs.value }}>Docs</a>
          <a href="/architecture">Architecture</a>
          <a href="/benchmarks">Benchmarks</a>
          <a href="/lab" class={{ active: lab.value }}>Lab</a>
          <a href="https://github.com/KaikSelhorst/fk" rel="external">
            GitHub
          </a>
        </nav>
      </header>
      {p.children}
    </div>
  );
};
