// fk's documentation, made with fk: rendered on the server, streamed and
// hydrated (fk dev docs/server.tsx).
import { For, Status } from "fk";
import { A, Route, Router, useParams } from "fk/router";
import { Benchmarks } from "./pages/benchmarks";
import { GUIDES, type Guide } from "./pages/guides";
import { Home } from "./pages/home";
import { LabFeature, LabIndex } from "./pages/lab";

const Layout = (p: { children?: any }) => (
  <div class="site">
    <header class="top">
      <A href="/" end class="logo">
        fk
      </A>
      <nav>
        <A href="/docs/introduction">Docs</A>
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

const SECTIONS = [...new Set(GUIDES.map((g) => g.section))];

const Docs = (p: { children?: any }) => (
  <div class="docs">
    <aside class="sidebar">
      <For each={SECTIONS}>
        {(section: string) => (
          <>
            <h4>{section}</h4>
            <For each={GUIDES.filter((g) => g.section === section)}>{(g: Guide) => <A href={`/docs/${g.slug}`}>{g.title}</A>}</For>
          </>
        )}
      </For>
    </aside>
    <article class="content">{p.children}</article>
  </div>
);

const GuidePage = () => {
  const params = useParams<"/docs/:slug">();
  const guide = () => GUIDES.find((g) => g.slug === params.value.slug) ?? GUIDES[0]!;
  const at = () => GUIDES.indexOf(guide());
  return (
    <>
      <title>{guide().title} · fk</title>
      {/* live: the route stays mounted from one guide to the next */}
      {() => {
        const Page = guide().Page;
        return <Page />;
      }}
      <nav class="pager">
        {at() > 0 ? <A href={`/docs/${GUIDES[at() - 1]!.slug}`}>← {GUIDES[at() - 1]!.title}</A> : <span />}
        {at() < GUIDES.length - 1 ? <A href={`/docs/${GUIDES[at() + 1]!.slug}`}>{GUIDES[at() + 1]!.title} →</A> : <span />}
      </nav>
    </>
  );
};

const Page = (p: { children?: any }) => <main class="page-body">{p.children}</main>;

const NotFound = () => (
  <>
    <title>Not found · fk</title>
    <Status code={404} />
    <h1>Not found</h1>
    <p>
      <A href="/">Back home</A>
    </p>
  </>
);

/** `url`: the request's on the server; in the browser, the page's own. */
export const App = (p: { url?: string }) => (
  <Router url={p.url}>
    <Route component={Layout}>
      <Route path="/" component={Home} />
      <Route path="/docs" component={Docs}>
        <Route path="/:slug" component={GuidePage} />
      </Route>
      <Route component={Page}>
        <Route path="/benchmarks" component={Benchmarks} />
        <Route path="/lab" component={LabIndex} />
        <Route path="/lab/:feature" component={LabFeature} />
        <Route path="*" component={NotFound} />
      </Route>
    </Route>
  </Router>
);
