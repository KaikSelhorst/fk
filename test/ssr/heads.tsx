// The head and the status, for test/ssr.test.tsx.
import { ErrorBoundary, resource, signal, Status, Suspense } from "fk";

export const title = signal("Post");
export const control = { gated: false, open: () => {} };

const Late = () => {
  const v = resource(() => new Promise<string>((r) => (control.gated ? (control.open = () => r("late")) : r("late"))));
  return (
    <aside>
      <meta name="late" content={() => v.value} />
      <i>{() => v.value}</i>
    </aside>
  );
};

export const Page = (p: { missing?: boolean }) => (
  <article>
    <title>{() => title.value} & co</title>
    <meta name="description" content="a post" />
    {p.missing ? <Status code={404} /> : null}
    <h1>{() => title.value}</h1>
    <Suspense fallback={<p>…</p>}>
      <Late />
    </Suspense>
  </article>
);

// a page whose first part waits for its data, then has its status, throws, or redirects (#298)
export const Slow = (p: { then: "missing" | "throws" | "redirects" }) => {
  const v = resource(() => new Promise<string>((r) => setTimeout(() => r("here"), 5)));
  return (
    <p>
      {() => {
        if (v.value === undefined) return "";
        if (p.then === "throws") throw new Error("broke");
        if (p.then === "redirects") throw new Response(null, { status: 303, headers: { location: "/login" } });
        return <Status code={404} />;
      }}
      {v}
    </p>
  );
};

// a <title> a component puts in an <svg>: the SVG element's own, its tooltip (#192)
const Inner = () => <title>Inner</title>;
const Icon = (p: { children?: any }) => <svg>{p.children}</svg>;
export const Svg = () => (
  <div>
    <svg>
      <Inner />
    </svg>
    <Icon>
      <title>Close</title>
    </Icon>
  </div>
);

export const tip = signal<string | null>("Close");
export const SvgLive = () => (
  <Icon>
    <title id={tip.value} aria-hidden={tip.value === null}>
      {tip} it
    </title>
  </Icon>
);

// content that fails after its head tags, its <html> and its status: its ErrorBoundary's fallback in its place (#423)
const Boom = (): any => {
  throw new Error("broke");
};
const Order = (p: { children?: any }) => (
  <div>
    <title>Order 42</title>
    <meta name="robots" content="noindex" />
    <meta name="order" content="42" />
    <meta data-item="order" content="42" />
    <link rel="canonical" href="/orders/42" />
    <html lang="fr" class="order" />
    <Status code={404} />
    {p.children}
  </div>
);
const Shop = (p: { children?: any }) => (
  <main>
    <title>Shop</title>
    <meta name="robots" content="index" />
    <meta data-item="shop" content="1" />
    <link rel="canonical" href="/shop" />
    <html lang="en" />
    <Status code={203} />
    {p.children}
    <meta name="after" content="1" />
  </main>
);
export const Fails = () => (
  <Shop>
    <ErrorBoundary fallback={<p>failed</p>}>
      <Order>
        <Boom />
      </Order>
    </ErrorBoundary>
  </Shop>
);
// the same page with nothing that failed
export const Failed = () => (
  <Shop>
    <p>failed</p>
  </Shop>
);
export const FailsInSuspense = () => (
  <Shop>
    <ErrorBoundary fallback={<p>failed</p>}>
      <Suspense fallback={<p>…</p>}>
        <Order>
          <Boom />
        </Order>
      </Suspense>
    </ErrorBoundary>
  </Shop>
);
export const SuspenseFails = () => (
  <Shop>
    <Suspense fallback={<p>…</p>}>
      <ErrorBoundary fallback={<p>failed</p>}>
        <Order>
          <Boom />
        </Order>
      </ErrorBoundary>
    </Suspense>
  </Shop>
);
// the inner fallback fails too: the outer one's
export const FailsTwice = () => (
  <Shop>
    <ErrorBoundary fallback={<p>failed</p>}>
      <meta name="outer" content="1" />
      <ErrorBoundary
        fallback={() => (
          <Order>
            <Boom />
          </Order>
        )}
      >
        <Order>
          <Boom />
        </Order>
      </ErrorBoundary>
    </ErrorBoundary>
  </Shop>
);
// the inner one shows its fallback, with tags and a status of its own: they stay, and the outer content's
export const FallbackTags = () => (
  <main>
    <title>Shop</title>
    <ErrorBoundary fallback={<p>outer</p>}>
      <meta name="outer" content="1" />
      <ErrorBoundary
        fallback={(e: Error) => (
          <p>
            <title>Failed: {e.message}</title>
            <html lang="pt" />
            <Status code={503} />
            failed
          </p>
        )}
      >
        <Order>
          <Boom />
        </Order>
      </ErrorBoundary>
    </ErrorBoundary>
  </main>
);
// nothing fails: what the content collects is the page's
export const Holds = () => (
  <Shop>
    <ErrorBoundary fallback={<p>failed</p>}>
      <Order />
    </ErrorBoundary>
  </Shop>
);

// head tags without a key (`<meta itemprop>`), in the page and its boundaries (#428)
// (spread: the JSX types have no itemprop)
const Item = (p: { name: string }) => <meta {...{ itemprop: p.name }} content="x" />;
const Waits = (p: { children?: any }) => {
  const v = resource(() => new Promise<string>((r) => (control.gated ? (control.open = () => r("late")) : r("late"))));
  return (
    <p>
      {() => v.value}
      {p.children}
    </p>
  );
};
export const One = () => (
  <main>
    <Item name="name" />
    <Suspense fallback="…">
      <Item name="price" />
    </Suspense>
  </main>
);
export const Items = () => (
  <main>
    <title>Outside</title>
    <Item name="a" />
    <Suspense fallback="…">
      <title>Inside</title>
      <Item name="b" />
      <Suspense fallback="…">
        <Item name="c" />
        <Item name="d" />
      </Suspense>
    </Suspense>
    <Suspense fallback="…">
      <meta name="description" content="first" />
      <Item name="e" />
    </Suspense>
    <Suspense fallback="…">
      <meta name="description" content="latest" />
      <Item name="f" />
    </Suspense>
    <Item name="g" />
  </main>
);
export const LateItems = () => (
  <main>
    <Item name="a" />
    <Suspense fallback="…">
      <Waits>
        <Item name="b" />
        <Suspense fallback="…">
          <Item name="c" />
        </Suspense>
        <Suspense fallback="…">
          <Item name="d" />
        </Suspense>
        <Item name="e" />
      </Waits>
    </Suspense>
  </main>
);
