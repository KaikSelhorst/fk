// Head tags without a key (`<meta itemprop>`), for test/ssr.test.tsx.
import { lazy, resource, signal, Suspense } from "fk";

/** what the browser renders otherwise than the server (which has these) */
export const price = signal("42");
export const extra = signal(false);
export const server = signal(true);
export const shown = signal(true);

// (spread: the JSX types have no itemprop)
const Item = (p: { name: string; content: string | (() => string) }) => <meta {...{ itemprop: p.name }} content={p.content} />;

export const Page = () => (
  <article>
    <Item name="name" content="Chair" />
    <Item name="image" content="/a.png" />
    <Item name="image" content="/a.png" />
    {() => extra.value ? <Item name="extra" content="x" /> : null}
    <Item name="price" content={() => price.value} />
    {() => server.value ? <Item name="server" content="x" /> : null}
    <h1>Chair</h1>
  </article>
);

let arrive: (() => void) | null = null;
/** the browser's load waits for `release()` (the server's does not wait) */
export const hold = { on: false };
export const release = () => arrive?.();
const Offer = lazy(async () => {
  if (hold.on) await new Promise<void>((r) => (arrive = r));
  return {
    default: () => (
      <p>
        <Item name="offer" content="1" />
        <Item name="price" content={() => price.value} />
        offer
      </p>
    ),
  };
});
export const Lazy = () => (
  <article>
    <Item name="name" content="Chair" />
    {() => shown.value ? (
      <section>
        <Offer />
      </section>
    ) : null}
  </article>
);

const Waits = () => {
  const v = resource(() => new Promise<string>((r) => setTimeout(() => r("late"), 5)));
  return (
    <p>
      <Item name="late" content={() => v.value ?? ""} />
      {() => v.value}
    </p>
  );
};
export const Streamed = () => (
  <article>
    <Suspense fallback="…">
      <Waits />
    </Suspense>
  </article>
);
