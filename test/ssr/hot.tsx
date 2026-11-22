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
$register("/app/hot.tsx", { Badge, Page });
