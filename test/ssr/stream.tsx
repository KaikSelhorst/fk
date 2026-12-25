// Streaming for test/ssr.test.tsx: a resource outside any Suspense (the
// shell waits for it), a slow Suspense, and a slower one inside it. On the
// server, each load waits for its gate (the test opens them); in the
// browser, the values come from the server.
import { ErrorBoundary, onCleanup, resource, Suspense } from "fk";

export const gates: Record<string, () => void> = {};
/** set on the server's build by the test: its loads wait for their gate */
export const control = { gated: false };
const later = (name: string, value: string) => () =>
  new Promise<string>((r) => {
    if (!control.gated) return r(value);
    gates[name] = () => r(value);
  });

const Slow = (p: { name: string; children?: any }) => {
  const v = resource(later(p.name, `${p.name} data`));
  return (
    <div>
      <b>{() => v.value}</b>
      {p.children}
    </div>
  );
};

export const Page = () => {
  const head = resource(later("head", "head data"));
  return (
    <main>
      <h1>{() => head.value}</h1>
      <Suspense fallback={<p>loading outer</p>}>
        <Slow name="outer">
          <Suspense fallback={<p>loading inner</p>}>
            <Slow name="inner" />
          </Suspense>
        </Slow>
      </Suspense>
    </main>
  );
};

// a boundary that throws once its data is there (#212): an error, or a redirect
export const breaking = { mode: "error" as "error" | "redirect" | "script" | "missing" | "load" | "none" };
const Breaks = () => {
  const v = resource(() =>
    later("breaks", "x")().then((x) => {
      if (breaking.mode === "load") throw new Error("broke");
      return x;
    }),
  );
  const shown = () => {
    if (v.error !== undefined) throw v.error;
    if (v.value === undefined || breaking.mode === "none") return v.value ?? "";
    if (breaking.mode === "redirect") throw new Response(null, { status: 302, headers: { location: "/login" } });
    if (breaking.mode === "script") throw new Response(null, { status: 302, headers: { location: " java\tscript:alert(1)" } });
    if (breaking.mode === "missing") throw Response.json({ message: "No such post" }, { status: 404 });
    throw new Error("broke");
  };
  return <p>{shown}</p>;
};
export const Broken = () => (
  <main>
    <ErrorBoundary fallback={(e: Error) => <p>failed: {e.message}</p>}>
      <h2>kept until it fails</h2>
      <Suspense fallback={<p>loading</p>}>
        <Breaks />
      </Suspense>
    </ErrorBoundary>
  </main>
);

// its ErrorBoundary shows its fallback before the data comes (#354)
const AtOnce = (): any => {
  throw new Error("at once");
};
export const BrokenTwice = () => (
  <main>
    <ErrorBoundary fallback={(e: Error) => <p>failed: {e.message}</p>}>
      <Suspense fallback={<p>loading</p>}>
        <Breaks />
      </Suspense>
      <AtOnce />
    </ErrorBoundary>
  </main>
);

// nothing around the boundary that fails, one beside it that does not (#437)
export const Unguarded = () => (
  <main>
    <Suspense fallback={<p>loading</p>}>
      <Breaks />
    </Suspense>
    <Suspense fallback={<p>loading beside</p>}>
      <Slow name="beside" />
    </Suspense>
  </main>
);
// the fallback of the ErrorBoundary around it fails too: the next one's
const NoFallback = (): any => {
  throw new Error("the fallback broke");
};
export const FallbackFails = () => (
  <main>
    <ErrorBoundary fallback={(e: Error) => <p>outer: {e.message}</p>}>
      <ErrorBoundary fallback={<NoFallback />}>
        <Suspense fallback={<p>loading</p>}>
          <Breaks />
        </Suspense>
      </ErrorBoundary>
    </ErrorBoundary>
  </main>
);
// its load fails with nothing to wait for
export const FailsNow = () => {
  const Now = () => {
    const v = resource(async (): Promise<string> => {
      throw new Error("at once");
    });
    return <p>{() => { if (v.error !== undefined) throw v.error; return v.value; }}</p>;
  };
  return (
    <Suspense fallback={<p>loading</p>}>
      <Now />
    </Suspense>
  );
};

// a boundary whose client goes before its data comes (#222): what ran of it, and whether its owner went
export const gone = { rendered: 0, cleaned: 0 };
const Counted = () => {
  const v = resource(later("gone", "x"));
  onCleanup(() => gone.cleaned++);
  return <p>{() => (v.value === undefined ? "" : (gone.rendered++, v.value))}</p>;
};
export const Left = () => (
  <main>
    <Suspense fallback={<p>loading</p>}>
      <Counted />
    </Suspense>
  </main>
);
