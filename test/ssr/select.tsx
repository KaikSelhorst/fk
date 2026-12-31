// A <select value> rendered on the server, for test/ssr.test.tsx (#4): its
// option is selected in the HTML, a list's, a spread's and one by its text too.
import { For, signal } from "fk";

export const size = signal("m");
export const Written = () => (
  <select name="size" value={size.value}>
    <option value="s" selected>Small</option>
    <option value="m">Medium</option>
  </select>
);
export const Listed = (p: { options: string[] }) => (
  <select value="y">
    <For each={p.options}>{(o: string) => <option value={o}>{o}</option>}</For>
  </select>
);
export const Spread = (p: { props: Record<string, unknown> }) => (
  <select {...p.props}>
    <option>a &amp; b</option>
    <option>c</option>
  </select>
);

// no value given: a disabled option of "", one written `selected` (#769)
export const Unset = (p: { value?: string; props: Record<string, unknown> }) => (
  <div>
    <select value={p.value}>
      <option value="" disabled>Choose a plan</option>
      <option title="none selected=yet">Free</option>
    </select>
    <select value={p.value}>
      <option value="" disabled>Choose a plan</option>
      <option selected>Team</option>
    </select>
    <select {...p.props}>
      <option value="" disabled>Choose a plan</option>
      <option>Free</option>
    </select>
  </div>
);
// all of it in a spread, the options too
const Passed = (p: Record<string, unknown>) => <select {...p} />;
export const Wrapped = (p: { value?: string }) => (
  <Passed value={p.value}>
    <option value="" disabled>Choose a plan</option>
    <option>Free</option>
  </Passed>
);

// an option's value with > in it, written or from data (#215)
export const Arrows = (p: { v: string }) => (
  <select value={p.v}>
    <option value="a">a</option>
    <option value="a>b">a&gt;b</option>
    <option value={'b">a>b'}>quote</option>
  </select>
);

// an option's value, and its text, with a carriage return (#420)
export const Breaks = (p: { v: string }) => (
  <div>
    <select value={p.v}>
      <option value="x">x</option>
      <option value={p.v}>{p.v}</option>
    </select>
    <select value={p.v}>
      <option>x</option>
      <option>{p.v}</option>
    </select>
  </div>
);
