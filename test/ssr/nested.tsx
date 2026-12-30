// A page that renders something else while it renders (#663), for test/ssr.test.tsx: `render` is fk/server's renderToString.
import { ErrorBoundary, resource, Status, Suspense } from "fk";

type Render = (code: () => unknown) => Promise<string>;

const Card = (p: { name: string }) => {
  const role = resource("role", async (r) => `${r} of ${p.name}`);
  return (
    <article>
      <title>Card</title>
      <Status code={404} />
      <h2>{p.name}</h2>
      {role.value}
    </article>
  );
};

/** Its load renders the card before anything is waited for, and what comes after it is the page's own. */
export const Page = (p: { render: Render }) => {
  const embed = resource(() => p.render(() => <Card name="Ada" />));
  const after = resource(async () => "after");
  return (
    <main>
      <title>Page</title>
      <pre>{embed.value}</pre>
      <p>{after.value}</p>
      <Suspense fallback="wait">
        <Late render={p.render} />
      </Suspense>
    </main>
  );
};
const Late = (p: { render: Render }) => {
  const own = resource(() => p.render(() => <i>late</i>));
  const last = resource(async () => "last");
  return <b>{own.value} {last.value}</b>;
};

const Drawing = (p: { render: Render }) => {
  const logo = resource(() => p.render(() => <><title>Logo</title><style>{"a > b {}"}</style></>));
  return <text>{logo.value}</text>;
};
export const Svg = (p: { render: Render }) => <svg><Drawing render={p.render} /><title>mine</title></svg>;

const Slow = (p: { ms: number }) => {
  const r = resource("x", (x) => new Promise<string>((ok) => setTimeout(ok, p.ms, x)));
  return <i>{r.value}</i>;
};
export const Caught = () => (
  <main>
    <ErrorBoundary fallback={() => "failed"}>
      <Suspense fallback="wait">
        <Slow ms={5} />
      </Suspense>
    </ErrorBoundary>
  </main>
);
export const Plain = () => <main>plain</main>;
