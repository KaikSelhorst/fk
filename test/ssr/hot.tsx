// Fixture for test/hot.test.tsx: hot components rendered on the server and
// hydrated in the browser shim (fk dev registers them as the plugin's hot
// option does).
import { signal } from "fk";
import { $register } from "fk/internal/hot";

export const count = signal(1);
export const Badge = (p: { n: number }) => <b>{p.n}</b>;
export const Page = () => (
  <main>
    <h1>hot</h1>
    <Badge n={7} />
    <button onClick={() => count.value++}>{() => count.value}</button>
  </main>
);
// a component whose output is one live expression, its state its own (#271)
export const lone = { mounts: 0, toggle: () => {} };
export const Lone = () => {
  lone.mounts++;
  const open = signal(false);
  lone.toggle = () => (open.value = !open.value);
  return <>{() => (open.value ? <p>open</p> : <i>closed</i>)}</>;
};
export const LonePage = () => (
  <main>
    <Lone />
    <b>after</b>
  </main>
);
$register("/app/hot.tsx", { Badge, Page, Lone, LonePage });
