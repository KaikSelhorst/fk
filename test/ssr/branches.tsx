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

// a component that returns a branch: a region on both sides
const Badge = () => (n.value > 2 ? <strong>many</strong> : <small>few</small>);

export const Branches = () => (
  <div>
    {user.value ? <Name name={user.value.name} /> : <i>sign in</i>}
    <p class={{ count: true, some: n.value > 0 }}>{n.value && <em>{n.value}</em>}</p>
    <ul>{tags.value.map((t) => <li>{t}</li>)}</ul>
    <ol>{[1, 2].map((i) => (n.value > i ? <b>{i}</b> : <i>{i}</i>))}</ol>
    <Badge />
  </div>
);

// the same with comments, and in two pairs of parentheses (#421)
export const open = signal(false);
const Commented = (p: { open: boolean }) => {
  return (
    // the details, once open
    p.open ? <b>on</b> : <i>off</i>
  );
};
const Before = (p: { open: boolean }) => /* the details */ (p.open ? <b>on</b> : <i>off</i>); // it
const Pairs = (p: { open: boolean }) => {
  return ((p.open ? <b>on</b> : <i>off</i>));
};
export const Details = () => (
  <div>
    <Commented open={open.value} />
    <Before open={open.value} />
    <Pairs open={open.value} />
  </div>
);

// branches in parentheses whose value is read: the fallback shows, on both sides
export const signedIn = signal(false);
const Panel = (p: { open: boolean }) => (p.open ? <b>open</b> : null) ?? <i>shut</i>;

export const Fallbacks = () => (
  <div>
    <p>{(signedIn.value && <b>in</b>) || <i>out</i>}</p>
    <p>{(signedIn.value && <b />) ? "yes" : "no"}</p>
    <p>{(signedIn.value && <b />) && <em>both</em>}</p>
    <ul>{[1, 2].map((i) => (signedIn.value && <li>{i}</li>) || <li>-</li>)}</ul>
    <Panel open={signedIn.value} />
  </div>
);
