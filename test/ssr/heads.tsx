// The head and the status, for test/ssr.test.tsx.
import { resource, signal, Status, Suspense } from "fk";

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
