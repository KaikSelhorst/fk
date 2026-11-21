// Fixtures for test/ssr.test.tsx (compiled only): ternaries and `&&` with
// JSX, which the compiler turns into $if in the browser
import { signal } from "fk";

export const user = signal<{ name: string } | null>({ name: "Ada" });
export const n = signal(0);
export const tags = signal(["a", "b"]);
export let made = 0;

const Name = (p: { name: string }) => {
  made++;
  return <b>{p.name}</b>;
};

export const Branches = () => (
  <div>
    {user.value ? <Name name={user.value.name} /> : <i>sign in</i>}
    <p class={{ count: true, some: n.value > 0 }}>{n.value && <em>{n.value}</em>}</p>
    <ul>{tags.value.map((t) => <li>{t}</li>)}</ul>
  </div>
);
