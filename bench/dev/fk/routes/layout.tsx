export default (p: { children?: any }) => (
  <div class="page">
    <header>
      <a href="/">blog</a>
    </header>
    <main>{p.children}</main>
  </div>
);
