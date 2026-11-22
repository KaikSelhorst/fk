// Lazy instances whose load fails, or that throw, with no ErrorBoundary: the
// error goes out (as an unhandled rejection), and the other instances and
// their Suspense still arrive. Run in a process of its own by
// dynamic.test.tsx (the test runner fails a test on an unhandled error).
import { container } from "../dom-shim";
import { lazy, render, Suspense } from "fk";

const html = (r: Element) => r.innerHTML.replace(/<!---->/g, "");
const tick = () => new Promise((r) => setTimeout(r, 0));
const out: string[] = [];
process.on("unhandledRejection", (e) => void out.push((e as Error).message));

let reject!: (e: unknown) => void;
const Failed = lazy(() => new Promise<() => null>((_, b) => (reject = b)));
const a = container();
render(<Suspense fallback={<p>wait</p>}><Failed /><Failed /><b>x</b></Suspense>, a);
reject(new Error("load"));

let resolve!: (c: (p: { n: number }) => any) => void;
const Some = lazy(() => new Promise<(p: { n: number }) => any>((r) => (resolve = r)));
const b = container();
render(<Suspense fallback={<p>wait</p>}><Some n={0} /><Some n={1} /></Suspense>, b);
resolve((p) => {
  if (p.n === 0) throw new Error("render");
  return <b>{p.n}</b>;
});

await tick();
await tick();
out.push(html(a), html(b));
console.log(JSON.stringify(out));
