import { onMount } from "fk";

export const load = () => ({ n: 1 });

export default () => {
  onMount(() => {
    console.warn("TERMINAL_MARKER");
  });
  return <h1>Home</h1>;
};
