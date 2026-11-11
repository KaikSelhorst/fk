import type { PageProps } from "fk/routes";

export const load = () => ({ site: "routes app" });

export default (p: PageProps<typeof load>) => (
  <div class="site">
    <link rel="stylesheet" href="/style.css" />
    <header>
      <a href="/">{p.data.site}</a> <a href="/about">about</a>
    </header>
    {p.children}
  </div>
);
